// Contagem física do estoque (22/12/2026): conferência de vários lotes / kits de uma vez, no estudo ou no Geral.
// Grava um registro STOCK_COUNT com tudo o que foi contado (inclusive o que conferiu) e, para cada divergência, um
// ADJUSTMENT de recontagem ligado por countId, na mesma escrita. O saldo só muda pelos ajustes.
var FARMACIA_COUNT_MAX_ITEMS_ = 400;
// Limite de 50 mil caracteres por célula, com folga.
var FARMACIA_COUNT_MAX_JSON_ = 45000;
var FARMACIA_COUNT_BALANCES_ = ['available', 'pending', 'blocked'];

// items: [positionId, situação, saldo do sistema, quantidade contada], compacto para caber na célula.
function farmaciaCountData_(value) {
  value = value || {};
  if (typeof value.number !== 'string' || !/^CNT-(R-)?\d{4}-\d{3,6}$/.test(value.number)) throw new Error('Número da contagem inválido.');
  if (!Array.isArray(value.items) || !value.items.length || value.items.length > FARMACIA_COUNT_MAX_ITEMS_) {
    throw new Error('Informe de 1 a ' + FARMACIA_COUNT_MAX_ITEMS_ + ' itens por contagem. Se houver mais, conte um equipamento por vez.');
  }
  var seen = {};
  return { number: value.number, occurredOn: farmaciaDate_(value.occurredOn, 'a data da contagem'),
    responsible: farmaciaText_(value.responsible, 'quem contou', 120), checkedBy: farmaciaText_(value.checkedBy, 'quem conferiu', 120, true),
    unitId: farmaciaText_(value.unitId, 'o equipamento', 100, true), note: farmaciaText_(value.note, 'a observação', 500, true),
    uncounted: farmaciaQuantity_(value.uncounted, false),
    items: value.items.map(function(item) {
      if (!Array.isArray(item) || item.length !== 4 || FARMACIA_COUNT_BALANCES_.indexOf(item[1]) === -1) throw new Error('Item da contagem inválido.');
      var result = [farmaciaText_(item[0], 'o registro de estoque', 100), item[1], farmaciaQuantity_(item[2], true), farmaciaQuantity_(item[3], true)];
      var key = result[0] + '|' + result[1];
      if (seen[key]) throw new Error('O mesmo item aparece mais de uma vez na contagem.');
      seen[key] = true;
      return result;
    }) };
}

// Saldo por situação como a tela mostra: depois da validade, tudo está bloqueado.
function farmaciaCountBalances_(position, day) {
  if (farmaciaExpiredOn_(position.expiry, day)) return { available: 0, pending: 0, blocked: position.physical };
  return { available: position.available, pending: position.pending || 0, blocked: position.blocked };
}

// Confere a contagem com o estado do ledger naquele ponto; determinístico no replay (o dia vem do registro).
function farmaciaApplyCount_(ledger, record) {
  var data = record.data, day = farmaciaRegisteredDay_(record), positions = {}, products = {};
  if (ledger.counts.some(function(item) { return item.data.number === data.number; })) throw new Error('Número da contagem já utilizado.');
  ledger.positions.forEach(function(item) { positions[item.id] = item; });
  ledger.products.forEach(function(item) { products[item.id] = item; });
  data.items.forEach(function(item) {
    var position = positions[item[0]], product = position && products[position.productId];
    if (!product) throw new Error('Um item da contagem não existe mais no estoque. O saldo mudou: atualize os saldos.');
    var label = product.data.name + (position.lot ? ' · lote ' + position.lot : '') + (position.kit ? ' · kit ' + position.kit : '');
    if (position.transportReserved) throw new Error('Conclua o transporte em andamento antes de contar: ' + label + '.');
    if (data.unitId && (!position.locationRef || position.locationRef.unitId !== data.unitId)) throw new Error('O saldo mudou de local: ' + label + '. Atualize os saldos da contagem.');
    if (farmaciaCountBalances_(position, day)[item[1]] !== item[2]) throw new Error('O saldo mudou durante a contagem: ' + label + '. Atualize os saldos e confira este item.');
    var from = [position.countedOn || position.receivedOn || position.occurredOn || '', ledger.lastLifecycleDate[position.id] || ''].sort()[1];
    if (data.occurredOn < from) throw new Error('A data da contagem é anterior à última operação de ' + label + ' (' + from.split('-').reverse().join('/') + ').');
    farmaciaQuantity_(item[3], ['mL', 'g'].indexOf(product.data.unit) !== -1);
  });
  ledger.counts.push(record);
}

// Ajuste ligado a uma contagem repete exatamente o que foi contado nela.
function farmaciaAssertCountAdjustment_(ledger, data) {
  var count = (ledger.counts || []).find(function(item) { return item.id === data.countId; });
  if (data.kind !== 'recount' || !count || count.data.occurredOn !== data.occurredOn || !count.data.items.some(function(item) {
    return item[0] === data.positionId && item[1] === data.from && item[2] !== item[3] && item[3] === data.quantity;
  })) throw new Error('O ajuste não corresponde à contagem física.');
}

function farmaciaCountNumber_(ledger, restricted, occurredOn) {
  var prefix = 'CNT-' + (restricted ? 'R-' : '') + occurredOn.slice(0, 4) + '-';
  return prefix + String(ledger.counts.filter(function(item) { return item.data.number.indexOf(prefix) === 0; }).length + 1).padStart(3, '0');
}

// Situações com saldo do escopo contado que não foram informadas: o registro declara o que ficou de fora.
function farmaciaCountUncounted_(ledger, unitId, items, day) {
  var counted = {}, total = 0;
  items.forEach(function(item) { counted[item[0] + '|' + item[1]] = true; });
  ledger.positions.forEach(function(position) {
    if (unitId && (!position.locationRef || position.locationRef.unitId !== unitId)) return;
    var balances = farmaciaCountBalances_(position, day);
    FARMACIA_COUNT_BALANCES_.forEach(function(key) { if (balances[key] > 0 && !counted[position.id + '|' + key]) total++; });
  });
  return total;
}

// payload.items: [{positionId, from, expected, counted, reason}]; reason é obrigatório quando há divergência.
function registrarContagemFarmacia(payload) {
  payload = payload || {};
  return codexWithDocumentLock_('farmacia-count', function() {
    // Contagem altera saldo: ação do Responsável pela Farmácia, autorizada de novo dentro da seção protegida.
    var context = farmaciaContext_(payload.studyId, payload.restricted, 'manage');
    if (!context.ss) throw new Error('Armazenamento deste estoque ainda não configurado.');
    // Os ajustes recebem "<contagem>-<n>"; o limite deixa espaço para o sufixo.
    var requestId = farmaciaText_(payload.requestId, 'o identificador da operação', 90);
    farmaciaAssertRequestId_(requestId);
    var input = payload.data || {}, items = Array.isArray(payload.items) ? payload.items.map(function(item) { return item || {}; }) : [];
    var occurredOn = farmaciaDate_(input.occurredOn, 'a data da contagem');
    var ledger = farmaciaReadLedger_(context);
    var previous = ledger.records.find(function(record) { return record.requestId === requestId; });
    if (previous && previous.type !== 'STOCK_COUNT') throw new Error('Esta operação já foi usada com outros dados.');
    var data = farmaciaCountData_({ number: previous ? previous.data.number : farmaciaCountNumber_(ledger, context.restricted, occurredOn), occurredOn: occurredOn,
      responsible: input.responsible, checkedBy: input.checkedBy, unitId: input.unitId, note: input.note,
      uncounted: previous ? previous.data.uncounted : 0,
      items: items.map(function(item) { return [item.positionId, item.from, item.expected, item.counted]; }) });
    var divergences = [];
    data.items.forEach(function(item, index) {
      if (item[2] !== item[3]) divergences.push({ item: item, reason: farmaciaText_(items[index].reason, 'a justificativa de cada divergência', 500) });
    });
    if (previous) {
      var same = JSON.stringify(data) === previous.dataJson && divergences.every(function(entry, index) {
        var record = ledger.records.find(function(item) { return item.requestId === requestId + '-' + (index + 1); });
        return record && record.type === 'ADJUSTMENT' && record.data.reason === entry.reason;
      });
      if (!same) throw new Error('Esta operação já foi usada com outros dados.');
      return { ok: true, id: previous.id, number: data.number, divergences: divergences.length, repeated: true };
    }
    if (occurredOn > farmaciaToday_()) throw new Error('A data da contagem não pode ser futura.');
    var registeredAt = new Date().toISOString(), author = context.access.userEmail;
    var record = { id: 'FCT-' + Utilities.getUuid(), type: 'STOCK_COUNT', data: data, author: author, registeredAt: registeredAt };
    data.uncounted = farmaciaCountUncounted_(ledger, data.unitId, data.items, farmaciaRegisteredDay_(record));
    if (JSON.stringify(data).length > FARMACIA_COUNT_MAX_JSON_) throw new Error('A contagem ficou grande demais para ser gravada. Conte um equipamento por vez.');
    farmaciaApplyCount_(ledger, record);
    function row(item, id) {
      return [item.id, item.type, JSON.stringify(context.studyId), context.restricted, id, JSON.stringify(registeredAt), JSON.stringify(author), JSON.stringify(item.data)];
    }
    var rows = [row(record, requestId)];
    divergences.forEach(function(entry, index) {
      var position = ledger.positions.find(function(item) { return item.id === entry.item[0]; });
      var adjustment = { id: 'FAJ-' + Utilities.getUuid(), type: 'ADJUSTMENT', author: author, registeredAt: registeredAt,
        data: farmaciaAdjustmentData_({ positionId: position.id, revision: position.revision, kind: 'recount', from: entry.item[1], quantity: entry.item[3],
          occurredOn: occurredOn, responsible: data.responsible, reason: entry.reason, document: data.number, countId: record.id }) };
      farmaciaApplyAdjustment_(ledger, adjustment);
      rows.push(row(adjustment, requestId + '-' + (index + 1)));
    });
    if (!ledger.sheet) throw new Error('Entrada de estoque não encontrada.');
    farmaciaAssertLedgerRowsReplayable_(context, ledger, rows);
    ledger.sheet.getRange(ledger.sheet.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
    return { ok: true, id: record.id, number: data.number, divergences: divergences.length, repeated: false };
  }, { lockScope: 'farmacia' });
}
