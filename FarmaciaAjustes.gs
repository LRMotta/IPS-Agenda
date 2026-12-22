// Saída / ajuste de quantidade do estoque: o ledger permanece append-only.
// Consumo e perda retiram quantidade; recontagem informa o novo saldo contado da situação escolhida.
// Desde 22/12/2026 os estudos também registram perda e recontagem, com regras próprias (farmaciaStudyAdjustmentRules_),
// e consumo apenas de material com uso "Consumido no centro" (materialUse 'site').
var FARMACIA_ADJUSTMENT_KINDS_ = ['consumption', 'loss', 'recount'];

function farmaciaAdjustmentData_(value) {
  value = value || {};
  if (FARMACIA_ADJUSTMENT_KINDS_.indexOf(value.kind) === -1) throw new Error('Selecione o motivo do ajuste: consumo, perda ou recontagem.');
  if (['available', 'pending', 'blocked'].indexOf(value.from) === -1 || (value.kind === 'consumption' && value.from !== 'available')) {
    throw new Error('Selecione a situação do saldo ajustado. Consumo sai somente do saldo disponível.');
  }
  var result = { positionId: farmaciaText_(value.positionId, 'o registro de estoque', 100),
    revision: farmaciaText_(value.revision, 'a revisão do saldo', 100), kind: value.kind, from: value.from,
    quantity: farmaciaQuantity_(value.quantity, true),
    occurredOn: farmaciaDate_(value.occurredOn, 'a data do ajuste'),
    responsible: farmaciaText_(value.responsible, 'o responsável', 120),
    reason: farmaciaText_(value.reason, 'a justificativa do ajuste', 500),
    document: farmaciaText_(value.document, 'a referência documental', 200, true) };
  // Divergência apurada numa contagem física (FarmaciaContagem.gs); ajustes avulsos não têm a chave.
  if (value.countId) result.countId = farmaciaText_(value.countId, 'a contagem física', 100);
  if (value.kind !== 'recount' && !result.quantity) throw new Error('A quantidade deve ser positiva.');
  return result;
}

// Regras do estudo: a contabilidade do produto precisa continuar explicada pelas entradas e dispensações.
function farmaciaStudyAdjustmentRules_(ledger, data, position, product, delta) {
  var last = (ledger.lastLifecycleDate || {})[position.id] || '';
  if (last && data.occurredOn < last) throw new Error('A data do ajuste não pode ser anterior à última operação registrada nesta entrada.');
  if (delta <= 0) return;
  if (position.returned) throw new Error('A quantidade devolvida pelo participante não aumenta por recontagem. Registre outro retorno.');
  if (product.data.control !== 'kit') return;
  // Kit individualizado só reaparece se tinha saído por um ajuste anterior: o dispensado ou devolvido não volta por contagem.
  var adjusted = ledger.movements.reduce(function(total, item) { return total + (item.type === 'ADJUSTMENT' && item.data.positionId === position.id ? item.adjustmentDelta : 0); }, 0);
  if (adjusted + delta > 0) throw new Error('Este kit não pode aumentar por recontagem. Confira a dispensação, o retorno ou a destinação registrada.');
}

// Determinístico no replay: depende apenas do registro e do estado anterior da posição.
function farmaciaApplyAdjustment_(ledger, record) {
  var data = record.data;
  var position = ledger.positions.find(function(item) { return item.id === data.positionId; });
  var product = position && ledger.products.find(function(item) { return item.id === position.productId; });
  var common = ledger.common === true;
  if (!position || !product || (common && product.data.supplySource === 'sponsor')) throw new Error('Registro de estoque não encontrado para o ajuste.');
  if (!common && data.kind === 'consumption' && !(product.data.category === 'material' && product.data.materialUse === 'site')) {
    throw new Error('Nos estudos, o consumo vale só para material consumido no centro. O que vai para o participante sai pela dispensação.');
  }
  if (common && data.from === 'pending') throw new Error('Selecione a situação do saldo ajustado.');
  if (data.countId) farmaciaAssertCountAdjustment_(ledger, data);
  if (data.revision !== position.revision) throw new Error('O saldo mudou. Atualize o estoque antes de ajustar.');
  if (position.transportReserved) throw new Error('Conclua o transporte em andamento antes de ajustar esta entrada.');
  if (data.occurredOn < (position.countedOn || position.receivedOn || (common ? '' : position.occurredOn || ''))) throw new Error('A data do ajuste não pode ser anterior à entrada do lote.');
  var quantity = farmaciaQuantity_(data.quantity, ['mL', 'g'].indexOf(product.data.unit) !== -1);
  // Nos estudos e na contagem vale também o dia do registro (vem do ledger): é o saldo que a tela mostrava.
  if (farmaciaExpiredOn_(position.expiry, data.occurredOn) || ((!common || data.countId) && farmaciaExpiredOn_(position.expiry, farmaciaRegisteredDay_(record)))) {
    // Após a validade todo o saldo já é exibido como bloqueado; o ajuste parte desse mesmo estado.
    if (data.kind === 'consumption') throw new Error('Material vencido não pode ser registrado como consumo.');
    position.blocked = Math.round((position.blocked + position.available + (position.pending || 0)) * 1000) / 1000;
    position.available = 0;
    position.pending = 0;
  }
  var current = position[data.from] || 0;
  var delta = data.kind === 'recount' ? Math.round((quantity - current) * 1000) / 1000 : -quantity;
  if (data.kind === 'recount' && !delta) throw new Error('A recontagem confere com o saldo registrado. Nenhum ajuste é necessário.');
  if (current + delta < 0) throw new Error('A quantidade excede o saldo na situação selecionada.');
  if (!common) farmaciaStudyAdjustmentRules_(ledger, data, position, product, delta);
  position[data.from] = Math.round((current + delta) * 1000) / 1000;
  position.physical = Math.round((position.physical + delta) * 1000) / 1000;
  position.revision = record.id;
  record.adjustmentDelta = delta;
  ledger.movements.push(record);
}

function registrarAjusteFarmacia(payload) {
  payload = payload || {};
  return codexWithDocumentLock_('farmacia-adjustment', function() {
    // Autorização fresca dentro da seção protegida: ajuste de saldo é ação do Responsável pela Farmácia.
    var context = farmaciaContext_(payload.studyId, payload.restricted, 'manage');
    if (!context.ss) throw new Error('Armazenamento deste estoque ainda não configurado.');
    var requestId = farmaciaText_(payload.requestId, 'o identificador da operação', 100);
    farmaciaAssertRequestId_(requestId);
    var data = farmaciaAdjustmentData_(payload.data);
    if (data.countId) throw new Error('Use a contagem física para registrar as divergências da contagem.');
    var dataJson = JSON.stringify(data);
    var ledger = farmaciaReadLedger_(context);
    var previous = ledger.records.find(function(record) { return record.requestId === requestId; });
    if (previous) {
      if (previous.type !== 'ADJUSTMENT' || previous.dataJson !== dataJson) throw new Error('Esta operação já foi usada com outros dados.');
      return { ok: true, id: previous.id, repeated: true };
    }
    if (data.occurredOn > farmaciaToday_()) throw new Error('A data do ajuste não pode ser futura.');
    var position = ledger.positions.find(function(item) { return item.id === data.positionId; });
    if (position && data.kind === 'consumption' && farmaciaExpiredOn_(position.expiry, farmaciaToday_())) throw new Error('Material vencido não pode ser registrado como consumo.');
    var record = { id: 'FAJ-' + Utilities.getUuid(), type: 'ADJUSTMENT', data: data, author: context.access.userEmail, registeredAt: new Date().toISOString() };
    if (ledger.records.some(function(item) { return item.id === record.id; })) throw new Error('Não foi possível gerar um identificador único. Tente novamente.');
    farmaciaApplyAdjustment_(ledger, record);
    var row = [record.id, 'ADJUSTMENT', JSON.stringify(context.studyId), context.restricted, requestId,
      JSON.stringify(record.registeredAt), JSON.stringify(record.author), dataJson];
    farmaciaAssertLedgerRowReplayable_(context, ledger, row);
    ledger.sheet.getRange(ledger.sheet.getLastRow() + 1, 1, 1, row.length).setValues([row]);
    return { ok: true, id: record.id, repeated: false };
  }, { lockScope: 'farmacia' });
}
