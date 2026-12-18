// Pedidos de compra do estoque Geral (Farmácia): substituem a aba "Solicitações de compra" da planilha da Farmácia.
// Um pedido é uma linha por produto, com o nº da OC; o recebimento do Geral pode apontar para ele (purchaseOrderId),
// e a quantidade recebida abate o pendente. O ledger continua append-only: cancelar grava um registro novo.

function farmaciaPurchaseOrderData_(value) {
  value = value || {};
  var result = { productId: farmaciaText_(value.productId, 'o produto', 100),
    quantity: farmaciaQuantity_(value.quantity, true),
    orderedOn: farmaciaDate_(value.orderedOn, 'a data do pedido'),
    orderNumber: farmaciaText_(value.orderNumber, 'o Nº do Movimento RM', 30),
    studies: farmaciaText_(value.studies, 'os protocolos', 300, true),
    note: farmaciaText_(value.note, 'a observação', 500, true) };
  if (!result.quantity) throw new Error('A quantidade pedida deve ser positiva.');
  return result;
}

function farmaciaPurchaseOrderCancelData_(value) {
  value = value || {};
  return { orderId: farmaciaText_(value.orderId, 'o pedido', 100), reason: farmaciaText_(value.reason, 'o motivo do cancelamento', 500) };
}

// Determinístico no replay: depende só dos registros anteriores do mesmo escopo.
function farmaciaApplyPurchaseOrder_(ledger, record) {
  var data = record.data;
  if (!ledger.common) throw new Error('Pedidos de compra são exclusivos do estoque Geral.');
  if (record.type === 'PURCHASE_ORDER') {
    var product = ledger.products.find(function(item) { return item.id === data.productId; });
    if (!product || product.data.supplySource === 'sponsor') throw new Error('Produto não encontrado no estoque Geral.');
    var number = data.orderNumber.toLowerCase();
    if (ledger.purchaseOrders.some(function(order) { return !order.cancelled && order.productId === data.productId && order.orderNumber.toLowerCase() === number; })) {
      throw new Error('Este produto já tem um pedido aberto com este movimento RM.');
    }
    ledger.purchaseOrders.push(Object.assign({}, data, { id: record.id, registeredAt: record.registeredAt, author: record.author,
      received: 0, receipts: [], lastReceivedOn: '', cancelled: false }));
    return;
  }
  var order = ledger.purchaseOrders.find(function(item) { return item.id === data.orderId; });
  if (!order) throw new Error('Pedido de compra não encontrado.');
  if (order.cancelled) throw new Error('Este pedido já foi cancelado.');
  if (order.received >= order.quantity) throw new Error('Este pedido já foi recebido por completo.');
  order.cancelled = true;
  order.cancelReason = data.reason;
  order.cancelledAt = record.registeredAt;
  order.cancelledBy = record.author;
}

// Recebimento vinculado: mesmo produto, pedido ainda aberto. Receber acima do pedido é aceito (a tela pede conferência).
function farmaciaApplyReceiptOrder_(ledger, record) {
  var data = record.data;
  if (!data.purchaseOrderId) return;
  var order = ledger.purchaseOrders.find(function(item) { return item.id === data.purchaseOrderId; });
  if (!order || order.cancelled || order.productId !== data.productId) throw new Error('Pedido de compra indisponível para este produto.');
  order.received = Math.round((order.received + data.physical) * 1000) / 1000;
  order.receipts.push(record.id);
  if (data.receivedOn > order.lastReceivedOn) order.lastReceivedOn = data.receivedOn;
}

function registrarPedidoCompraFarmacia(payload) {
  payload = payload || {};
  return codexWithDocumentLock_('farmacia-purchase-order', function() {
    // Rotina de compra: mesmo nível do recebimento (Operação), revalidado dentro da seção protegida.
    var context = farmaciaContext_(payload.studyId, payload.restricted, 'operate');
    if (context.studyId !== FARMACIA_COMMON_SCOPE_) throw new Error('Pedidos de compra são exclusivos do estoque Geral (Farmácia).');
    if (!context.ss) throw new Error('Armazenamento deste estoque ainda não configurado.');
    var type = payload.action === 'cancel' ? 'PURCHASE_ORDER_CANCEL' : payload.action === 'create' ? 'PURCHASE_ORDER' : '';
    if (!type) throw new Error('Selecione uma ação válida para o pedido de compra.');
    var requestId = farmaciaText_(payload.requestId, 'o identificador da operação', 100);
    farmaciaAssertRequestId_(requestId);
    // O pedido é identificado pelo Nº do Movimento no TOTVS RM (18/12/2026): só números, gravado com 9 dígitos
    // (790 → 000000790). A regra vale só na entrada: o replay aceita os pedidos gravados antes dela.
    if (type === 'PURCHASE_ORDER') {
      var movimento = String((payload.data || {}).orderNumber == null ? '' : payload.data.orderNumber).trim();
      if (!/^\d{1,9}$/.test(movimento)) throw new Error('Informe o Nº do Movimento RM: só números, até 9 dígitos.');
      payload.data = Object.assign({}, payload.data, { orderNumber: ('000000000' + movimento).slice(-9) });
    }
    var data = type === 'PURCHASE_ORDER' ? farmaciaPurchaseOrderData_(payload.data) : farmaciaPurchaseOrderCancelData_(payload.data);
    var dataJson = JSON.stringify(data);
    var ledger = farmaciaReadLedger_(context);
    var previous = ledger.records.find(function(record) { return record.requestId === requestId; });
    if (previous) {
      if (previous.type !== type || previous.dataJson !== dataJson) throw new Error('Esta operação já foi usada com outros dados.');
      return { ok: true, id: previous.id, repeated: true };
    }
    if (type === 'PURCHASE_ORDER' && data.orderedOn > farmaciaToday_()) throw new Error('A data do pedido não pode ser futura.');
    var record = { id: 'FPC-' + Utilities.getUuid(), type: type, data: data, registeredAt: new Date().toISOString(), author: context.access.userEmail };
    if (ledger.records.some(function(item) { return item.id === record.id; })) throw new Error('Não foi possível gerar um identificador único. Tente novamente.');
    farmaciaApplyPurchaseOrder_(ledger, record);
    var row = [record.id, type, JSON.stringify(context.studyId), context.restricted, requestId,
      JSON.stringify(record.registeredAt), JSON.stringify(context.access.userEmail), dataJson];
    farmaciaAssertLedgerRowReplayable_(context, ledger, row);
    var sheet = ledger.sheet || context.ss.insertSheet(farmaciaLedgerSheetName_(context.studyId));
    if (!sheet.getLastRow()) sheet.getRange(1, 1, 2, row.length).setValues([FARMACIA_LEDGER_HEADERS_.slice(), row]);
    else sheet.getRange(sheet.getLastRow() + 1, 1, 1, row.length).setValues([row]);
    return { ok: true, id: record.id, repeated: false };
  }, { lockScope: 'farmacia' });
}
