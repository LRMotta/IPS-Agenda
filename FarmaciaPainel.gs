// Farmácia › Painel: visão gerencial entre estudos, estoque Geral e sondas. Somente leitura: não grava, não cria
// abas nem cabeçalhos, não envia e-mails e não cruza Agenda ou SoA (a previsão, em FarmaciaPrevisao.gs, tem leitura própria). Uma leitura em lote traz todos os ledgers
// (como nas notas fiscais) e o replay é o mesmo do estoque.
// Cegamento: só entram os estudos e classes que o usuário pode abrir. Uma classe restrita sem concessão não é
// sequer desserializada, e por isso não aparece em contagem, linha, aviso de leitura incompleta ou erro.
var FARMACIA_PAINEL_LIMITES_ = { expiryCritical: 30, expiryAttention: 90, calibration: 60, transportDays: 3, orderAttention: 10, orderLate: 15 };
// Ordem da lista: vencido, atrasado, crítico (validade em até 30 dias ou produto zerado) e atenção.
var FARMACIA_PAINEL_URGENCIA_ = { expired: 0, late: 1, critical: 2, attention: 3 };

function farmaciaPainelDias_(from, to) {
  return Math.round((Date.parse(to + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / 86400000);
}

function farmaciaPainelRound_(value) {
  return Math.round(value * 1000) / 1000;
}

// Um escopo por estudo e classe autorizados, com o catálogo lido uma única vez.
function farmaciaPainelEscopos_(access, catalog) {
  var scopes = medNfPodeVerEscopo_(access, FARMACIA_COMMON_SCOPE_, false)
    ? [{ studyId: FARMACIA_COMMON_SCOPE_, label: 'Geral (Farmácia)', common: true, restricted: false }] : [];
  catalog.map(function(study) { return { id: study.id, label: String(study.nome || study.codigo || study.id), code: String(study.codigo || '') }; })
    .sort(function(a, b) { return a.label.localeCompare(b.label, 'pt-BR', { sensitivity: 'base', numeric: true }); })
    .forEach(function(study) {
      [false, true].forEach(function(restricted) {
        if (medNfPodeVerEscopo_(access, study.id, restricted)) scopes.push({ studyId: study.id, label: study.label, code: study.code, common: false, restricted: restricted });
      });
    });
  return scopes;
}

// Mesma pessoa que abre o estoque: acesso relido em Users a cada consulta, nunca do cliente ou de cache.
function getFarmaciaPainel() {
  var operacao = 'getFarmaciaPainel';
  var access = codexAssertCanRead_();
  if (codexNormalizeFarmaciaAccess_(access.farmaciaAccess) === 'none' && codexNormalizeFarmaciaAccess_(access.farmaciaCommonAccess) === 'none') {
    throw new Error('Seu usuário não tem acesso à Farmácia.');
  }
  var ss = farmaciaStorage_(), today = farmaciaToday_(), items = [], incomplete = false;
  var scopes = farmaciaPainelEscopos_(access, codexMeasurePerformance_(operacao, 'catalogo_estudos', {}, function() { return codexFarmaciaStudyCatalog_(); }));
  var wanted = {};
  scopes.forEach(function(scope) { wanted[farmaciaLedgerSheetName_(scope.studyId)] = true; });
  var names = ss.getSheets().map(function(sheet) { return sheet.getName(); }).filter(function(name) { return Object.prototype.hasOwnProperty.call(wanted, name); });
  var ledgers = codexMeasurePerformance_(operacao, 'ledgers_farmacia', { rowCount: names.length }, function() { return medNfLerLedgers_(ss, names); });
  var rowsByName = {};
  names.forEach(function(name, index) { rowsByName[name] = ledgers[index] || []; });
  codexMeasurePerformance_(operacao, 'replay', { rowCount: scopes.length }, function() {
    scopes.forEach(function(scope) {
      var rows = rowsByName[farmaciaLedgerSheetName_(scope.studyId)] || [], scopeJson = JSON.stringify(scope.studyId);
      scope.empty = !rows.some(function(row, i) { return i > 0 && row[2] === scopeJson && row[3] === scope.restricted; });
      scope.unreadable = false;
      scope.summary = null;
      if (scope.empty) return;
      try {
        var result = farmaciaPainelEscopo_(farmaciaParseLedgerRows_({ studyId: scope.studyId, restricted: scope.restricted }, null, rows), scope, today);
        scope.summary = result.summary;
        items = items.concat(result.items);
      } catch (error) {
        // Um estoque inconsistente não derruba os demais; a tela avisa e não mostra zeros no lugar dele.
        scope.unreadable = true;
        incomplete = true;
      }
    });
  });
  var probes = null;
  try {
    probes = farmaciaPainelSondas_(codexMeasurePerformance_(operacao, 'catalogo_locais', {}, function() { return farmaciaReadLocations_(); }).units, today);
    items = items.concat(probes.items);
  } catch (error) {
    incomplete = true;
  }
  items.sort(function(a, b) {
    return FARMACIA_PAINEL_URGENCIA_[a.severity] - FARMACIA_PAINEL_URGENCIA_[b.severity] ||
      (a.date || '9999').localeCompare(b.date || '9999') || a.title.localeCompare(b.title, 'pt-BR', { numeric: true });
  });
  return { today: today, limits: Object.assign({}, FARMACIA_PAINEL_LIMITES_), incomplete: incomplete, scopes: scopes, items: items,
    probes: probes && { inUse: probes.inUse, withoutExpiry: probes.withoutExpiry } };
}

// Pendências e contagens de um estudo/classe. Lotes e kits contam por produto + lote + kit, como nos cartões do
// estoque: o mesmo lote em dois locais é um só, e a quantidade somada é sempre do mesmo produto e unidade.
function farmaciaPainelEscopo_(ledger, scope, today) {
  var items = [], products = {}, positions = {}, limits = FARMACIA_PAINEL_LIMITES_;
  ledger.products.forEach(function(record) { products[record.id] = record.data; });
  ledger.positions.forEach(function(position) { positions[position.id] = position; });
  function add(category, severity, data) {
    items.push(Object.assign({ category: category, severity: severity, studyId: scope.studyId, restricted: scope.restricted }, data));
  }
  function productFields(id) {
    var product = products[id] || {};
    return { title: String(product.name || 'Produto'), presentation: String(product.presentation || ''), unit: String(product.unit || '') };
  }
  // quantity(position) devolve o saldo da situação; zero deixa a posição fora do grupo.
  function lots(quantity) {
    var groups = {};
    ledger.positions.forEach(function(position) {
      var amount = quantity(position);
      if (!(amount > 0)) return;
      var key = JSON.stringify([position.productId, position.lot, position.kit]), entry = position.receivedOn || position.countedOn || position.occurredOn || '';
      var group = groups[key];
      if (!group) group = groups[key] = Object.assign(productFields(position.productId), { lot: position.lot, kit: position.kit || '', quantity: 0, expiry: '', since: '', returned: false, locations: [] });
      group.quantity = farmaciaPainelRound_(group.quantity + amount);
      if (position.expiry && (!group.expiry || position.expiry < group.expiry)) group.expiry = position.expiry;
      if (entry && (!group.since || entry < group.since)) group.since = entry;
      if (position.returned) group.returned = true;
      if (position.location && group.locations.indexOf(position.location) === -1) group.locations.push(position.location);
    });
    return Object.keys(groups).map(function(key) { return groups[key]; });
  }
  function addLot(category, severity, group, date, days) {
    add(category, severity, { title: group.title, presentation: group.presentation, unit: group.unit, lot: group.lot, kit: group.kit, quantity: group.quantity,
      location: group.locations.join('; '), returned: group.returned, date: date, days: days });
  }
  function expired(position) { return farmaciaExpiredOn_(position.expiry, today); }

  var summary = { lots: lots(function(p) { return p.physical; }).length,
    available: lots(function(p) { return expired(p) ? 0 : farmaciaPainelRound_(p.available - (p.transportReserved || 0)); }).length,
    expired: 0, expiringCritical: 0, expiringAttention: 0, pending: 0, blocked: 0, nextExpiry: '', returnsLate: 0, loans: 0, transportsOpen: 0 };
  lots(function(p) { return expired(p) ? p.physical : 0; }).forEach(function(group) {
    summary.expired++;
    addLot('expired', 'expired', group, group.expiry, farmaciaPainelDias_(group.expiry, today));
  });
  lots(function(p) { return p.expiry && !expired(p) ? p.physical : 0; }).forEach(function(group) {
    var days = farmaciaPainelDias_(today, group.expiry);
    if (!summary.nextExpiry || group.expiry < summary.nextExpiry) summary.nextExpiry = group.expiry;
    if (days > limits.expiryAttention) return;
    summary[days <= limits.expiryCritical ? 'expiringCritical' : 'expiringAttention']++;
    addLot('expiring', days <= limits.expiryCritical ? 'critical' : 'attention', group, group.expiry, days);
  });
  // Vencido sai destas duas situações: já está todo bloqueado, aguardando destinação.
  lots(function(p) { return expired(p) ? 0 : p.pending; }).forEach(function(group) {
    summary.pending++;
    addLot('pending', 'attention', group, group.since, group.since ? farmaciaPainelDias_(group.since, today) : null);
  });
  lots(function(p) { return expired(p) ? 0 : p.blocked; }).forEach(function(group) {
    summary.blocked++;
    addLot('quarantine', 'attention', group, group.since, group.since ? farmaciaPainelDias_(group.since, today) : null);
  });
  farmaciaPainelCiclo_(ledger, positions, products, productFields, add, summary, today);
  if (scope.common) farmaciaPainelGeral_(ledger, productFields, add, today);
  return { items: items, summary: summary };
}

// Retornos e transportes. A regra do retorno pendente é a da aba Participantes (farmaciaParticipantReturnState):
// o kit utilizado devolvido encerra a pendência, material entregue não retorna e no Geral a sobra é opcional.
function farmaciaPainelCiclo_(ledger, positions, products, productFields, add, summary, today) {
  var returns = {}, arrived = {}, events = ledger.movements.filter(function(record) { return record.type === 'LIFECYCLE'; });
  events.forEach(function(record) {
    var data = record.data;
    if (data.action === 'transport_arrival') arrived[data.departureId] = true;
    if (data.action !== 'return') return;
    var item = returns[data.dispenseId] || (returns[data.dispenseId] = { quantity: 0, used: false });
    item.quantity += data.quantity;
    if (data.returnTo !== 'stock') item.used = true;
  });
  events.forEach(function(record) {
    var data = record.data, position = positions[data.positionId] || {};
    var base = Object.assign(productFields(position.productId), { lot: position.lot || '', kit: position.kit || '' });
    if (data.action === 'dispense') {
      var product = products[position.productId] || {}, back = returns[record.id] || { quantity: 0, used: false };
      var loan = product.category === 'material' && product.materialUse === 'loan';
      var outstanding = farmaciaPainelRound_(data.quantity - back.quantity);
      if (!(outstanding > 0) || (product.category === 'material' && !loan) || (!loan && (ledger.common || back.used))) return;
      var late = !!data.validThrough && data.validThrough < today;
      if (!late && !loan) return;
      if (late) summary.returnsLate++;
      if (loan) summary.loans++;
      // Só o código do participante no estudo; nome e dados pessoais não estão no ledger nem são consultados.
      add('returns', late ? 'late' : 'attention', Object.assign(base, { quantity: outstanding, loan: loan, late: late, participantId: data.participantId,
        participant: data.participantLabel || '', participantStudy: data.participantStudyLabel || '', visit: data.visit || '',
        date: late ? data.validThrough : data.occurredOn, days: farmaciaPainelDias_(late ? data.validThrough : data.occurredOn, today) }));
    } else if (data.action === 'transport_departure' && !arrived[record.id]) {
      var days = farmaciaPainelDias_(data.occurredOn, today);
      summary.transportsOpen++;
      if (!(days > FARMACIA_PAINEL_LIMITES_.transportDays) && record.excursion !== true) return;
      add('transports', 'late', Object.assign(base, { quantity: data.quantity, operation: data.operation, route: [data.origin, data.destination].filter(Boolean).join(' → '),
        excursion: record.excursion === true, late: days > FARMACIA_PAINEL_LIMITES_.transportDays, date: data.occurredOn, days: days }));
    }
  });
}

// Estoque Geral: mínimo (farmaciaBelowMinimum) e pedidos em aberto (farmaciaOrderStatus), as regras de
// IndexFarmaciaCompras. Aquisição sob demanda nunca alerta por mínimo; o pedido já feito continua acompanhado.
function farmaciaPainelGeral_(ledger, productFields, add, today) {
  var available = {};
  ledger.positions.forEach(function(position) {
    if (farmaciaExpiredOn_(position.expiry, today)) return;
    available[position.productId] = farmaciaPainelRound_((available[position.productId] || 0) + position.available - (position.transportReserved || 0));
  });
  ledger.products.forEach(function(record) {
    var minimum = Number(record.data.minimumStock) || 0, quantity = available[record.id] || 0;
    if (record.data.onDemand === true || !(minimum > 0) || quantity > minimum) return;
    add('common', quantity > 0 ? 'attention' : 'critical', Object.assign(productFields(record.id), { kind: 'minimum', quantity: quantity, minimum: minimum, date: '', days: null }));
  });
  ledger.purchaseOrders.forEach(function(order) {
    var pending = farmaciaPainelRound_(order.quantity - order.received), days = Math.max(0, farmaciaPainelDias_(order.orderedOn, today));
    if (order.cancelled || !(pending > 0) || days < FARMACIA_PAINEL_LIMITES_.orderAttention) return;
    add('common', days > FARMACIA_PAINEL_LIMITES_.orderLate ? 'late' : 'attention', Object.assign(productFields(order.productId), { kind: 'order',
      quantity: pending, orderNumber: order.orderNumber, date: order.orderedOn, days: days }));
  });
}

// Só sondas em operação de equipamentos ainda cadastrados. Sem validade informada não há prazo a calcular: elas
// não viram pendência, mas são contadas para o cartão não sugerir que tudo está em dia.
function farmaciaPainelSondas_(units, today) {
  var result = { items: [], inUse: 0, withoutExpiry: 0 };
  units.forEach(function(unit) {
    if (unit.deleted) return;
    unit.probes.forEach(function(probe) {
      if (probe.deleted || farmaciaProbeOperation_(probe.calibration) !== 'in_use') return;
      result.inUse++;
      var validUntil = probe.calibration && probe.calibration.validUntil || '';
      if (!validUntil) { result.withoutExpiry++; return; }
      var days = farmaciaPainelDias_(today, validUntil);
      if (days > FARMACIA_PAINEL_LIMITES_.calibration) return;
      result.items.push({ category: 'calibration', severity: days < 0 ? 'expired' : 'attention', studyId: '', restricted: false,
        title: probe.code, unitCode: unit.code, serial: probe.serial, room: unit.room, date: validUntil, days: Math.abs(days) });
    });
  });
  return result;
}
