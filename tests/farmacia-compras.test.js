'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {runFiles} = require('./helpers/load-app-script');
const {FakeSpreadsheet} = require('./helpers/fake-spreadsheet');

// Estoque mínimo e pedidos de compra do estoque Geral (18/12/2026): substituem as abas de compra da planilha da Farmácia.
const COMMON = '@IPS_COMMON';

function fixture() {
  const ss = new FakeSpreadsheet({}), state = {uuid:0, today:'2026-12-18', access:'operate'};
  const server = runFiles(['FarmaciaEstoque.gs', 'FarmaciaLocais.gs', 'FarmaciaCatalogActions.gs', 'FarmaciaAjustes.gs', 'FarmaciaCompras.gs'], {
    Utilities:{getUuid:() => 'test-' + (++state.uuid)}, FARMACIA_COMMON_SCOPE_:COMMON
  });
  server.farmaciaToday_ = () => state.today;
  server.codexWithDocumentLock_ = (name, fn) => fn();
  const contexts = {};
  server.farmaciaContext_ = (studyId, restricted, permission) => {
    if (restricted !== false) throw new Error('Sem permissão');
    if (permission === 'manage' && state.access !== 'manage' && !state.setup) throw new Error('Sem permissão de gestão.');
    contexts[studyId] = contexts[studyId] || {ss, studyId, restricted:false, access:{userEmail:'farm@example.invalid', farmaciaAccess:state.access}};
    return contexts[studyId];
  };
  server.farmaciaReadLocations_ = () => ({units:[{id:'U1',code:'Armário',positions:['A','B']}]});
  const base = {presentation:'Caixa',category:'medicine',dosageForm:'Comprimido',unit:'comprimido',control:'quantity',supplySource:'site',storage:{min:null,max:null,instructions:'Temperatura ambiente'}};
  state.setup = true;
  const product = server.cadastrarProdutoFarmacia({studyId:COMMON,restricted:false,requestId:'product-request-0001',data:{...base,name:'Dexametasona',minimumStock:30}});
  const other = server.cadastrarProdutoFarmacia({studyId:COMMON,restricted:false,requestId:'product-request-0002',data:{...base,name:'Cimetidina'}});
  state.setup = false;
  let seq = 0;
  const order = (data, extra) => server.registrarPedidoCompraFarmacia({studyId:COMMON,restricted:false,requestId:'order-request-' + String(++seq).padStart(4, '0'),action:'create',
    data:{productId:product.id,quantity:60,orderedOn:'2026-12-01',orderNumber:'19269',studies:'Talisman e Trilogy-4',note:'',...data},...extra});
  const cancel = (orderId, reason) => server.registrarPedidoCompraFarmacia({studyId:COMMON,restricted:false,requestId:'cancel-request-' + String(++seq).padStart(4, '0'),action:'cancel',data:{orderId,reason:reason || 'Fornecedor sem estoque'}});
  const receive = (data) => server.registrarRecebimentoFarmacia({studyId:COMMON,restricted:false,requestId:'receipt-request-' + String(++seq).padStart(4, '0'),
    data:{productId:product.id,lot:'L' + seq,expiry:'2027-08-31',locationRef:{unitId:'U1',position:'A'},kit:'',physical:20,receivedOn:'2026-12-10',document:'NF ' + seq,location:'Catálogo',note:'',...data}});
  const stock = () => server.getFarmaciaEstoque(COMMON, false);
  const orders = () => stock().purchaseOrders;
  return {server,state,product,other,order,cancel,receive,stock,orders};
}

test('estoque mínimo é gravado no produto do Geral, preservado quando omitido e limpo com valor vazio', () => {
  const f = fixture();
  const produto = () => f.stock().products.find(item => item.id === f.product.id);
  assert.equal(produto().minimumStock, 30);
  assert.equal(f.stock().products.find(item => item.id === f.other.id).minimumStock, undefined);
  f.state.access = 'manage';
  const editar = (data, requestId) => f.server.alterarRegistroFarmacia({studyId:COMMON,restricted:false,requestId,type:'PRODUCT_EDIT',
    data:{entityId:f.product.id,revision:produto().revision,reason:'Ajuste do mínimo',data:{name:'Dexametasona',presentation:'Caixa',category:'medicine',unit:'comprimido',control:'quantity',...data}}});
  editar({brand:'Genérico'}, 'edit-request-0001');
  assert.equal(produto().minimumStock, 30, 'chave omitida preserva o mínimo');
  editar({minimumStock:45}, 'edit-request-0002');
  assert.equal(produto().minimumStock, 45);
  editar({minimumStock:null}, 'edit-request-0003');
  assert.equal(produto().minimumStock, null);
  assert.throws(() => editar({minimumStock:2.5}, 'edit-request-0004'), /Quantidade inválida/);
});

test('estoque mínimo é recusado nos estudos', () => {
  const f = fixture();
  f.state.access = 'manage';
  assert.throws(() => f.server.cadastrarProdutoFarmacia({studyId:'P1',restricted:false,requestId:'product-study-0001',
    data:{name:'Kit do estudo',presentation:'Caixa',category:'medicine',unit:'caixa',control:'quantity',supplySource:'sponsor',storage:{min:2,max:8,instructions:''},minimumStock:5}}), /exclusivos do estoque Geral/);
});

test('aquisição sob demanda é gravada no produto do Geral, limpa o mínimo e é recusada nos estudos', () => {
  const f = fixture();
  const produto = () => f.stock().products.find(item => item.id === f.product.id);
  f.state.access = 'manage';
  const editar = (data, requestId) => f.server.alterarRegistroFarmacia({studyId:COMMON,restricted:false,requestId,type:'PRODUCT_EDIT',
    data:{entityId:f.product.id,revision:produto().revision,reason:'Aquisição sob demanda',data:{name:'Dexametasona',presentation:'Caixa',category:'medicine',unit:'comprimido',control:'quantity',...data}}});
  assert.throws(() => editar({onDemand:true}, 'demand-request-0001'), /sob demanda não tem estoque mínimo/, 'mínimo preservado conflita com sob demanda');
  editar({onDemand:true, minimumStock:null}, 'demand-request-0002');
  assert.deepEqual([produto().onDemand, produto().minimumStock], [true, null]);
  editar({brand:'Genérico'}, 'demand-request-0003');
  assert.equal(produto().onDemand, true, 'chave omitida preserva sob demanda');
  editar({onDemand:false, minimumStock:10}, 'demand-request-0004');
  assert.deepEqual([produto().onDemand, produto().minimumStock], [false, 10]);
  assert.throws(() => editar({onDemand:'sim'}, 'demand-request-0005'), /sob demanda/);
  const novo = f.server.cadastrarProdutoFarmacia({studyId:COMMON,restricted:false,requestId:'product-demand-0001',
    data:{name:'Hialuronidase',presentation:'Ampola 150 UTR',category:'medicine',unit:'ampola',control:'quantity',supplySource:'site',storage:{min:2,max:8,instructions:''},onDemand:true,minimumStock:null}});
  assert.equal(f.stock().products.find(item => item.id === novo.id).onDemand, true);
  assert.throws(() => f.server.cadastrarProdutoFarmacia({studyId:'P1',restricted:false,requestId:'product-study-demand-01',
    data:{name:'Kit do estudo',presentation:'Caixa',category:'medicine',unit:'caixa',control:'quantity',supplySource:'sponsor',storage:{min:2,max:8,instructions:''},onDemand:true}}), /exclusivos do estoque Geral/);
});

test('recebimento vinculado abate o pedido até recebido e aceita receber a mais', () => {
  const f = fixture();
  const pedido = f.order({});
  assert.equal(f.orders().length, 1);
  assert.deepEqual([f.orders()[0].received, f.orders()[0].cancelled, f.orders()[0].orderNumber], [0, false, '000019269'], 'movimento RM com 9 dígitos');
  f.receive({purchaseOrderId:pedido.id, physical:20, receivedOn:'2026-12-05'});
  assert.deepEqual([f.orders()[0].received, f.orders()[0].lastReceivedOn], [20, '2026-12-05']);
  const ultimo = f.receive({purchaseOrderId:pedido.id, physical:40, receivedOn:'2026-12-12'});
  assert.equal(f.orders()[0].received, 60);
  assert.equal(f.orders()[0].receipts.length, 2);
  assert.equal(f.stock().movements.find(item => item.id === ultimo.id).data.purchaseOrderId, pedido.id);
  // Recebido por completo não pode ser cancelado. Receber a mais é aceito (a tela mostra "Recebido a mais: conferir").
  assert.throws(() => f.cancel(pedido.id), /recebido por completo/);
  f.receive({purchaseOrderId:pedido.id, physical:5});
  assert.equal(f.orders()[0].received, 65);
});

test('recebimento sem pedido continua igual e não grava a chave', () => {
  const f = fixture();
  const recebido = f.receive({purchaseOrderId:''});
  assert.equal(Object.prototype.hasOwnProperty.call(f.stock().movements.find(item => item.id === recebido.id).data, 'purchaseOrderId'), false);
  const semChave = f.receive({});
  assert.ok(semChave.id);
});

test('pedido de outro produto, cancelado ou inexistente é recusado no recebimento, sem gravar', () => {
  const f = fixture();
  const pedido = f.order({});
  const antes = f.stock().movements.length;
  assert.throws(() => f.receive({purchaseOrderId:pedido.id, productId:f.other.id}), /indisponível para este produto/);
  assert.throws(() => f.receive({purchaseOrderId:'FPC-nao-existe'}), /indisponível para este produto/);
  f.cancel(pedido.id);
  assert.equal(f.orders()[0].cancelled, true);
  assert.equal(f.orders()[0].cancelReason, 'Fornecedor sem estoque');
  assert.throws(() => f.receive({purchaseOrderId:pedido.id}), /indisponível para este produto/);
  assert.throws(() => f.cancel(pedido.id), /já foi cancelado/);
  assert.equal(f.stock().movements.length, antes);
});

test('mesmo movimento RM aberto para o mesmo produto é recusada; outro produto ou depois de cancelar, aceita', () => {
  const f = fixture();
  const pedido = f.order({});
  assert.throws(() => f.order({}), /já tem um pedido aberto com este movimento RM/);
  f.order({productId:f.other.id});
  f.cancel(pedido.id);
  f.order({});
  assert.equal(f.orders().length, 3);
});

test('pedido valida dados, data futura e escopo; repetição idêntica não duplica', () => {
  const f = fixture();
  assert.throws(() => f.order({quantity:0}), /positiva/);
  assert.throws(() => f.order({orderNumber:''}), /Movimento RM/);
  assert.throws(() => f.order({orderNumber:'OC 19269'}), /só números, até 9 dígitos/);
  assert.throws(() => f.order({orderNumber:'1234567890'}), /até 9 dígitos/);
  // Pedido gravado antes da regra (texto livre) continua válido no replay.
  f.server.farmaciaApplyPurchaseOrder_({common:true, products:[{id:f.product.id, data:{supplySource:'site'}}], purchaseOrders:[]},
    {id:'FPC-legado', type:'PURCHASE_ORDER', data:f.server.farmaciaPurchaseOrderData_({productId:f.product.id,quantity:5,orderedOn:'2026-11-01',orderNumber:'OC 17647'})});
  assert.throws(() => f.order({orderedOn:'2026-12-19'}), /futura/);
  assert.throws(() => f.order({productId:'FPR-nao-existe'}), /validação do histórico|não encontrado/);
  assert.throws(() => f.server.registrarPedidoCompraFarmacia({studyId:'P1',restricted:false,requestId:'order-study-0001',action:'create',data:{productId:f.product.id,quantity:1,orderedOn:'2026-12-01',orderNumber:'1'}}), /exclusivos do estoque Geral/);
  assert.throws(() => f.server.registrarPedidoCompraFarmacia({studyId:COMMON,restricted:false,requestId:'order-bad-action-01',action:'edit',data:{}}), /ação válida/);
  const payload = {studyId:COMMON,restricted:false,requestId:'order-repeat-0001',action:'create',data:{productId:f.product.id,quantity:10,orderedOn:'2026-12-02',orderNumber:'555',studies:'',note:''}};
  const first = f.server.registrarPedidoCompraFarmacia(payload);
  const again = f.server.registrarPedidoCompraFarmacia(payload);
  assert.deepEqual([again.repeated, again.id], [true, first.id]);
  assert.throws(() => f.server.registrarPedidoCompraFarmacia({...payload,data:{...payload.data,quantity:11}}), /outros dados/);
  assert.equal(f.orders().filter(item => item.orderNumber === '000000555').length, 1);
});

test('produto com pedido de compra não pode ser excluído', () => {
  const f = fixture();
  f.order({productId:f.other.id});
  f.state.access = 'manage';
  const produto = f.stock().products.find(item => item.id === f.other.id);
  assert.throws(() => f.server.alterarRegistroFarmacia({studyId:COMMON,restricted:false,requestId:'delete-request-0001',type:'PRODUCT_DELETE',
    data:{entityId:f.other.id,revision:produto.revision,reason:'Cadastro duplicado'}}), /pedidos de compra/);
});

test('recebimento do estudo não aceita pedido de compra', () => {
  const f = fixture();
  assert.throws(() => f.server.farmaciaReceiptData_({productId:'FPR-1',lot:'L1',expiry:'2027-01-01',location:'X',kit:'',physical:1,receivedOn:'2026-12-01',document:'R1',note:'',purchaseOrderId:'FPC-1'},
    {id:'FPR-1',data:{unit:'caixa',control:'quantity',supplySource:'sponsor',category:'medicine'}}, false), /exclusivos do estoque Geral/);
});
