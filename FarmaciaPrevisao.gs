// Farmácia › Previsão de dispensações (23/12/2026): regra por medicamento do estudo e ajustes por participante, gravados
// no ledger (DISPENSE_FORECAST), cruzados com as visitas já marcadas na Agenda. É só previsão: não reserva lote, não
// indica kit, não registra dispensação, não faz pedido e não envia e-mail. O estoque Geral não tem.
var FARMACIA_FORECAST_MODES_ = ['interval', 'use_end', 'none'];
// horizon: dias calculados; agendaDays: distância máxima entre a data estimada e a visita da Agenda;
// staleDays: atraso mínimo para a pessoa sair do cálculo (vale o intervalo da regra, quando maior).
var FARMACIA_FORECAST_LIMITS_ = { horizon: 90, agendaDays: 7, staleDays: 30 };
// Situações do cadastro que encerram o tratamento. As demais continuam na previsão.
var FARMACIA_FORECAST_ENDED_ = ['descontinuado', 'concluido', 'obito', 'em acompanhamento de seguranca', 'falha de triagem', 'falha de pre-triagem'];

function farmaciaForecastDays_(value, label, min, max) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new Error('Informe ' + label + ' em dias inteiros, de ' + min + ' a ' + max + '.');
  return value;
}

// Normalização única para a gravação e para o replay: chaves em ordem fixa e o que não se aplica zerado.
function farmaciaForecastData_(value) {
  value = value || {};
  var result = { kind: value.kind, productId: farmaciaText_(value.productId, 'o medicamento', 100), revision: farmaciaText_(value.revision, 'a revisão da previsão', 100, true) };
  if (value.kind === 'rule') {
    if (FARMACIA_FORECAST_MODES_.indexOf(value.mode) === -1) throw new Error('Selecione como prever a próxima dispensação.');
    var none = value.mode === 'none';
    result.mode = value.mode;
    result.intervalDays = value.mode === 'interval' ? farmaciaForecastDays_(value.intervalDays, 'o intervalo entre dispensações', 1, 365) : 0;
    result.quantity = none ? 0 : farmaciaQuantity_(value.quantity, true);
    result.leadDays = none ? 0 : farmaciaForecastDays_(value.leadDays, 'o prazo de reposição', 0, FARMACIA_FORECAST_LIMITS_.horizon);
    if (!none && !result.quantity) throw new Error('Informe a quantidade habitual por dispensação.');
    return result;
  }
  if (value.kind !== 'participant' || ['adjust', 'suspend', 'resume'].indexOf(value.action) === -1) throw new Error('Alteração da previsão inválida.');
  var adjust = value.action === 'adjust';
  result.participantId = farmaciaText_(value.participantId, 'o participante', 120);
  result.participantLabel = farmaciaText_(value.participantLabel, 'o código do participante no estudo', 120, true);
  result.action = value.action;
  // Última dispensação na data do ajuste: uma dispensação mais nova encerra o ajuste ou a suspensão. Vazia para quem ainda não recebeu.
  result.basisId = farmaciaText_(value.basisId, 'a última dispensação', 100, true);
  result.nextDate = adjust && value.nextDate ? farmaciaDate_(value.nextDate, 'a data prevista') : '';
  result.quantity = adjust && value.quantity ? farmaciaQuantity_(value.quantity, true) : 0;
  result.reason = farmaciaText_(value.reason, 'o motivo', 300, value.action !== 'suspend');
  if (adjust && !result.nextDate && !result.quantity) throw new Error('Informe a data ou a quantidade prevista.');
  if (adjust && !result.basisId && !result.nextDate) throw new Error('Informe a data da primeira dispensação prevista.');
  return result;
}

function farmaciaForecastKey_(data) {
  return JSON.stringify(data.kind === 'rule' ? ['rule', data.productId] : ['participant', data.productId, data.participantId]);
}

function farmaciaForecastProductAllowed_(product) {
  return product.category !== 'material' || product.materialUse === 'participant';
}

// Vale o último registro de cada medicamento e de cada par medicamento/participante.
function farmaciaForecastState_(records) {
  var state = {};
  (records || []).forEach(function(record) { state[farmaciaForecastKey_(record.data)] = record; });
  return state;
}

// Determinístico no replay: depende só dos registros anteriores do mesmo escopo.
function farmaciaApplyForecast_(ledger, record) {
  var data = record.data;
  if (ledger.common) throw new Error('A previsão de dispensações é do estudo; o estoque Geral não tem.');
  var product = ledger.products.find(function(item) { return item.id === data.productId; });
  if (!product || !farmaciaForecastProductAllowed_(product.data)) throw new Error('Selecione um medicamento cadastrado neste estudo.');
  if (data.quantity) farmaciaQuantity_(data.quantity, ['mL', 'g'].indexOf(product.data.unit) !== -1);
  var current = farmaciaForecastState_(ledger.forecasts)[farmaciaForecastKey_(data)];
  if (data.revision !== (current ? current.id : '')) throw new Error('A previsão mudou. Atualize a tela e confira antes de salvar.');
  if (data.basisId) {
    var dispense = ledger.movements.find(function(item) { return item.id === data.basisId && item.type === 'LIFECYCLE' && item.data.action === 'dispense'; });
    var position = dispense && ledger.positions.find(function(item) { return item.id === dispense.data.positionId; });
    if (!position || position.productId !== data.productId || dispense.data.participantId !== data.participantId) throw new Error('A dispensação de referência não é deste participante e medicamento.');
  }
  ledger.forecasts.push(record);
}

// Última data de dispensação de cada participante por medicamento. Itens do mesmo dia se somam (vários lotes ou kits);
// o que voltou como não administrado não conta.
function farmaciaForecastLast_(ledger) {
  var products = {}, back = {}, last = {};
  ledger.positions.forEach(function(position) { products[position.id] = position.productId; });
  ledger.movements.forEach(function(record) {
    if (record.type === 'LIFECYCLE' && record.data.action === 'return' && record.data.returnKind === 'not_administered') back[record.data.dispenseId] = (back[record.data.dispenseId] || 0) + record.data.quantity;
  });
  ledger.movements.forEach(function(record) {
    var data = record.data;
    if (record.type !== 'LIFECYCLE' || data.action !== 'dispense') return;
    var productId = products[data.positionId], quantity = farmaciaPainelRound_(data.quantity - (back[record.id] || 0));
    if (!productId || !(quantity > 0)) return;
    var byParticipant = last[productId] || (last[productId] = {}), item = byParticipant[data.participantId];
    if (item && item.date > data.occurredOn) return;
    if (!item || item.date < data.occurredOn) item = byParticipant[data.participantId] = { date: data.occurredOn, quantity: 0, ids: [], validThrough: '', label: '' };
    item.quantity = farmaciaPainelRound_(item.quantity + quantity);
    item.ids.push(record.id);
    if ((data.validThrough || '') > item.validThrough) item.validThrough = data.validThrough;
    item.label = data.participantLabel || item.label;
  });
  return last;
}

function farmaciaForecastAddDays_(date, days) {
  return new Date(Date.parse(date + 'T12:00:00Z') + days * 86400000).toISOString().slice(0, 10);
}

// Visita marcada mais próxima da data estimada. A janela encolhe em intervalos curtos, para uma visita não servir a duas
// dispensações; no empate vale a mais cedo.
function farmaciaForecastVisit_(visits, due, after, today, step) {
  var limit = Math.min(FARMACIA_FORECAST_LIMITS_.agendaDays, step ? Math.floor((step - 1) / 2) : FARMACIA_FORECAST_LIMITS_.agendaDays), best = null, bestDistance = limit + 1;
  (visits || []).forEach(function(visit) {
    var distance = Math.abs(farmaciaPainelDias_(due, visit.date));
    if (visit.date < today || visit.date <= after || distance > limit) return;
    if (distance < bestDistance || (distance === bestDistance && visit.date < best.date)) { best = visit; bestDistance = distance; }
  });
  return best;
}

// Datas previstas de um participante para um medicamento, em ordem, até o fim do horizonte.
function farmaciaForecastDates_(entry, visits, today, end) {
  var dates = [], due = entry.firstDue, after = entry.lastDate, pinned = entry.adjustedDate, limit = farmaciaForecastAddDays_(end, FARMACIA_FORECAST_LIMITS_.agendaDays);
  while (due <= limit && dates.length < 100) {
    var visit = pinned ? null : farmaciaForecastVisit_(visits, due, after, today, entry.step), date = visit ? visit.date : due;
    if (date <= end) dates.push({ date: date, source: pinned ? 'adjusted' : visit ? 'agenda' : 'estimated', visit: visit ? visit.name : '', late: date < today, from: after });
    if (!entry.step) break;
    after = date;
    // Dispensação atrasada empurra as seguintes: elas contam de hoje, não da data perdida.
    due = farmaciaForecastAddDays_(date < today ? today : date, entry.step);
    pinned = false;
  }
  return dates;
}

// Previsão de um estudo/classe já autorizado. external: situação do cadastro e visitas por participante.
function farmaciaForecastScope_(ledger, scope, external, today) {
  var state = farmaciaForecastState_(ledger.forecasts), last = farmaciaForecastLast_(ledger), end = farmaciaForecastAddDays_(today, FARMACIA_FORECAST_LIMITS_.horizon);
  return ledger.products.filter(function(product) { return farmaciaForecastProductAllowed_(product.data); }).map(function(product) {
    var ruleRecord = state[JSON.stringify(['rule', product.id])], rule = ruleRecord ? ruleRecord.data : null, active = !!rule && rule.mode !== 'none';
    var lots = [], pending = 0, physical = 0, rows = [], byParticipant = Object.assign({}, last[product.id]);
    ledger.positions.forEach(function(position) {
      if (position.productId !== product.id) return;
      physical += position.physical;
      if (farmaciaExpiredOn_(position.expiry, today)) return;
      pending = farmaciaPainelRound_(pending + position.pending);
      var available = farmaciaPainelRound_(position.available - (position.transportReserved || 0));
      if (available > 0) lots.push({ expiry: position.expiry || '9999-12-31', quantity: available });
    });
    lots.sort(function(a, b) { return a.expiry.localeCompare(b.expiry); });
    // Incluídos antes da primeira dispensação.
    Object.keys(state).forEach(function(key) {
      var data = state[key].data;
      if (data.kind === 'participant' && data.productId === product.id && !byParticipant[data.participantId] && !data.basisId && data.action !== 'resume') byParticipant[data.participantId] = null;
    });
    var participants = Object.keys(byParticipant).map(function(id) {
      var item = byParticipant[id], record = state[JSON.stringify(['participant', product.id, id])], change = record ? record.data : null, person = external.people[id] || {};
      if (change && (change.action === 'resume' || (item ? item.ids.indexOf(change.basisId) === -1 : !!change.basisId))) change = null;
      var useDays = item && item.validThrough ? farmaciaPainelDias_(item.date, item.validThrough) : 0;
      var entry = { participantId: id, participant: person.label || (item ? item.label : record.data.participantLabel) || id, revision: record ? record.id : '', basisId: item ? item.ids[item.ids.length - 1] : '',
        lastDate: item ? item.date : '', lastQuantity: item ? item.quantity : 0, useDays: useDays, state: 'active', reason: '', adjusted: !!change && change.action === 'adjust',
        quantity: (change && change.quantity) || (item && item.quantity) || (rule && rule.quantity) || 0 };
      entry.step = !active ? 0 : rule.mode === 'interval' ? rule.intervalDays : item ? useDays + 1 : 0;
      entry.adjustedDate = !!change && !!change.nextDate;
      entry.firstDue = entry.adjustedDate ? change.nextDate : item && entry.step ? farmaciaForecastAddDays_(item.date, entry.step) : '';
      if (FARMACIA_FORECAST_ENDED_.indexOf(normText_(person.status)) !== -1) { entry.state = 'ended'; entry.reason = person.status; }
      else if (change && change.action === 'suspend') { entry.state = 'suspended'; entry.reason = change.reason; }
      else if (active && rule.mode === 'use_end' && item && entry.step < 2) { entry.state = 'same_day'; entry.firstDue = ''; }
      else if (entry.firstDue && farmaciaPainelDias_(entry.firstDue, today) > Math.max(entry.step, FARMACIA_FORECAST_LIMITS_.staleDays)) entry.state = 'stale';
      if (active && entry.state === 'active' && entry.firstDue) {
        farmaciaForecastDates_(entry, external.visits[id], today, end).forEach(function(date) {
          rows.push(Object.assign(date, { participantId: id, participant: entry.participant, quantity: entry.quantity, useDays: useDays }));
        });
      }
      return entry;
    });
    rows.sort(function(a, b) { return a.date.localeCompare(b.date) || a.participant.localeCompare(b.participant, 'pt-BR', { numeric: true }); });
    // Saldo em ordem de data, pelo lote que vence primeiro, desde que cubra o período de uso (mesma exigência da dispensação).
    rows.forEach(function(row) {
      var until = farmaciaForecastAddDays_(row.late ? today : row.date, row.useDays), need = row.quantity, short = 0, balance = 0;
      lots.forEach(function(lot) {
        if (lot.expiry < until) { short = farmaciaPainelRound_(short + lot.quantity); return; }
        var take = Math.min(lot.quantity, need);
        lot.quantity = farmaciaPainelRound_(lot.quantity - take);
        need = farmaciaPainelRound_(need - take);
        balance = farmaciaPainelRound_(balance + lot.quantity);
      });
      row.missing = need;
      row.balance = balance;
      row.expiring = short;
      delete row.useDays;
    });
    return { studyId: scope.studyId, restricted: scope.restricted, productId: product.id, title: product.data.name, presentation: product.data.presentation || '', unit: product.data.unit,
      relevant: product.data.category !== 'material' && (physical > 0 || participants.length > 0), pending: pending,
      usable: farmaciaPainelRound_(ledger.positions.reduce(function(sum, p) { return p.productId !== product.id || farmaciaExpiredOn_(p.expiry, today) ? sum : sum + Math.max(0, p.available - (p.transportReserved || 0)); }, 0)),
      rule: rule && { id: ruleRecord.id, mode: rule.mode, intervalDays: rule.intervalDays, quantity: rule.quantity, leadDays: rule.leadDays }, rows: rows,
      participants: participants.map(function(entry) { delete entry.step; delete entry.adjustedDate; return entry; }) };
  });
}

// Código e situação atuais do cadastro e visitas marcadas, só dos participantes pedidos. Nome e dados pessoais não saem daqui.
// Falha na Agenda não derruba a previsão: as datas ficam todas estimadas e a tela avisa.
function farmaciaForecastExternal_(ss, ids, scopes, today, operacao) {
  var result = { people: {}, visits: {}, agendaUnavailable: false }, wanted = {}, byCode = {}, studies = {};
  ids.forEach(function(item) { wanted[item.id] = item.studyId; });
  if (!ids.length) return result;
  scopes.forEach(function(scope) { studies[scope.studyId] = [scope.label, scope.code].map(normText_).filter(Boolean); });
  var sheet = ss.getSheetByName('Participantes');
  if (sheet && sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, 9).getValues().forEach(function(row) {
    var id = String(row[0] || '').trim();
    if (!wanted[id]) return;
    result.people[id] = { label: String(row[4] || '').trim().slice(0, 120), status: String(row[8] || '').trim() };
    // Visita antiga sem o ID do cadastro: só o código no próprio estudo identifica; código repetido não identifica ninguém.
    if (result.people[id].label) studies[wanted[id]].forEach(function(name) {
      var key = JSON.stringify([name, normText_(result.people[id].label)]);
      byCode[key] = byCode[key] === undefined || byCode[key] === id ? id : '';
    });
  });
  try {
    var agenda = getAgendaSheetForRead_(), lastRow = agenda.getLastRow(), idx = AGENDA_CFG.idx;
    if (lastRow < 2) return result;
    var limit = new Date(today + 'T00:00:00'), start = limit.getTime();
    limit.setDate(limit.getDate() + FARMACIA_FORECAST_LIMITS_.horizon + FARMACIA_FORECAST_LIMITS_.agendaDays + 1);
    var entries = agendaDateIndexEntries_(agenda, lastRow, true);
    var offsets = entries.slice(agendaDateIndexLowerBound_(entries, start), agendaDateIndexLowerBound_(entries, limit.getTime())).map(function(entry) { return entry[1]; });
    if (!offsets.length) return result;
    // Uma leitura só, da primeira à última linha do período; o que estiver fora dele é descartado abaixo.
    var first = offsets.reduce(function(a, b) { return Math.min(a, b); }), final = offsets.reduce(function(a, b) { return Math.max(a, b); }), selected = {};
    offsets.forEach(function(offset) { selected[offset] = true; });
    codexMeasurePerformance_(operacao, 'agenda_visitas', { rowCount: final - first + 1 }, function() {
      return agenda.getRange(first + 2, 1, final - first + 1, AGENDA_CFG.lastCol).getValues();
    }).forEach(function(row, index) {
      if (!selected[first + index] || !AgendaServerRules_.isVisit(row[idx.tipo]) || AgendaServerRules_.isCancelled(row[idx.status])) return;
      var id = idx.participanteCadastroId >= 0 ? String(row[idx.participanteCadastroId] || '').trim() : '';
      if (!id) id = byCode[JSON.stringify([normText_(row[idx.projeto]), normText_(row[idx.idParticipante])])] || '';
      var date = formatarDataIsoAgenda_(row[idx.data]);
      if (!wanted[id] || !date) return;
      (result.visits[id] || (result.visits[id] = [])).push({ date: date, name: String(row[idx.visita] || '').trim().slice(0, 120) });
    });
  } catch (error) {
    result.visits = {};
    result.agendaUnavailable = true;
  }
  return result;
}

// Sem estudo: todos os que a pessoa pode abrir (Painel). Com estudo e classe: só aquele (Preparo e Participantes). Somente leitura.
function getFarmaciaPrevisao(studyId, restricted) {
  var operacao = 'getFarmaciaPrevisao', today = farmaciaToday_(), scopes, ledgers = [], incomplete = [], ss;
  if (studyId) {
    if (studyId === FARMACIA_COMMON_SCOPE_) throw new Error('A previsão de dispensações é do estudo; o estoque Geral não tem.');
    var context = farmaciaContext_(studyId, restricted, 'read'), study = context.access.farmaciaStudy;
    ss = context.ss;
    scopes = [{ studyId: studyId, label: String(study.nome || study.codigo || studyId), code: String(study.codigo || ''), restricted: restricted }];
    ledgers = [{ scope: scopes[0], ledger: farmaciaReadLedger_(context) }];
  } else {
    var access = codexAssertCanRead_();
    if (codexNormalizeFarmaciaAccess_(access.farmaciaAccess) === 'none') throw new Error('Seu usuário não tem acesso aos estudos da Farmácia.');
    ss = farmaciaStorage_();
    scopes = farmaciaPainelEscopos_(access, codexFarmaciaStudyCatalog_()).filter(function(scope) { return !scope.common; });
    var wanted = {};
    scopes.forEach(function(scope) { wanted[farmaciaLedgerSheetName_(scope.studyId)] = true; });
    var names = ss.getSheets().map(function(sheet) { return sheet.getName(); }).filter(function(name) { return Object.prototype.hasOwnProperty.call(wanted, name); });
    var read = codexMeasurePerformance_(operacao, 'ledgers_farmacia', { rowCount: names.length }, function() { return medNfLerLedgers_(ss, names); });
    scopes.forEach(function(scope) {
      var rows = read[names.indexOf(farmaciaLedgerSheetName_(scope.studyId))] || [], scopeJson = JSON.stringify(scope.studyId);
      if (!rows.some(function(row, i) { return i > 0 && row[2] === scopeJson && row[3] === scope.restricted; })) return;
      try { ledgers.push({ scope: scope, ledger: farmaciaParseLedgerRows_({ studyId: scope.studyId, restricted: scope.restricted }, null, rows) }); }
      catch (error) { incomplete.push(scope.label + (scope.restricted ? ' (restrito)' : '')); }
    });
  }
  var ids = [], seen = {};
  function want(id, scope) { if (!seen[id]) { seen[id] = true; ids.push({ id: id, studyId: scope.studyId }); } }
  ledgers.forEach(function(item) {
    var last = farmaciaForecastLast_(item.ledger);
    Object.keys(last).forEach(function(productId) { Object.keys(last[productId]).forEach(function(id) { want(id, item.scope); }); });
    (item.ledger.forecasts || []).forEach(function(record) { if (record.data.kind === 'participant') want(record.data.participantId, item.scope); });
  });
  var external = farmaciaForecastExternal_(ss, ids, scopes, today, operacao), products = [];
  ledgers.forEach(function(item) {
    products = products.concat(farmaciaForecastScope_(item.ledger, item.scope, external, today).map(function(product) {
      return Object.assign(product, { studyLabel: item.scope.label, studyCode: item.scope.code });
    }));
  });
  return { today: today, limits: Object.assign({}, FARMACIA_FORECAST_LIMITS_), agendaUnavailable: external.agendaUnavailable, incomplete: incomplete, products: products };
}

function salvarPrevisaoFarmacia(payload) {
  payload = payload || {};
  return codexWithDocumentLock_('farmacia-forecast', function() {
    // Regra e ajuste só pelo Responsável pela Farmácia; autorização revalidada dentro da seção protegida.
    var context = farmaciaContext_(payload.studyId, payload.restricted, 'manage');
    if (context.studyId === FARMACIA_COMMON_SCOPE_) throw new Error('A previsão de dispensações é do estudo; o estoque Geral não tem.');
    if (!context.ss) throw new Error('Armazenamento deste estudo e classe ainda não configurado.');
    var requestId = farmaciaText_(payload.requestId, 'o identificador da operação', 100);
    farmaciaAssertRequestId_(requestId);
    var data = farmaciaForecastData_(payload.data), ledger = farmaciaReadLedger_(context);
    var previous = ledger.records.find(function(record) { return record.requestId === requestId; });
    if (previous) {
      // O código do participante é preenchido pelo servidor: a repetição compara com o que foi gravado.
      if (data.kind === 'participant' && previous.type === 'DISPENSE_FORECAST') data.participantLabel = previous.data.participantLabel || '';
      if (previous.type !== 'DISPENSE_FORECAST' || previous.dataJson !== JSON.stringify(data)) throw new Error('Esta operação já foi usada com outros dados.');
      return { ok: true, id: previous.id, repeated: true };
    }
    if (data.kind === 'participant') {
      var today = farmaciaToday_(), last = (farmaciaForecastLast_(ledger)[data.productId] || {})[data.participantId];
      if (last ? last.ids.indexOf(data.basisId) === -1 : !!data.basisId) throw new Error('Há uma dispensação mais recente para este participante. Atualize a tela e confira a previsão.');
      if (data.nextDate && (data.nextDate < today || data.nextDate > farmaciaForecastAddDays_(today, 365))) throw new Error('A data prevista deve ser de hoje até um ano à frente.');
      data.participantLabel = last && last.label ? last.label : farmaciaDispenseParticipantLabel_(context, data.participantId);
    }
    var record = { id: 'FPD-' + Utilities.getUuid(), type: 'DISPENSE_FORECAST', data: data, registeredAt: new Date().toISOString(), author: context.access.userEmail };
    if (ledger.records.some(function(item) { return item.id === record.id; })) throw new Error('Não foi possível gerar um identificador único. Tente novamente.');
    farmaciaApplyForecast_(ledger, record);
    // Produto e, quando houver, dispensação já existem: a aba do estudo também.
    var row = [record.id, record.type, JSON.stringify(context.studyId), context.restricted, requestId, JSON.stringify(record.registeredAt), JSON.stringify(record.author), JSON.stringify(data)];
    farmaciaAssertLedgerRowReplayable_(context, ledger, row);
    ledger.sheet.getRange(ledger.sheet.getLastRow() + 1, 1, 1, row.length).setValues([row]);
    return { ok: true, id: record.id, repeated: false };
  }, { lockScope: 'farmacia' });
}
