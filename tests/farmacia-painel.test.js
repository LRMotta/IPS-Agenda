'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runFiles } = require('./helpers/load-app-script');
const { FakeSheet, FakeSpreadsheet } = require('./helpers/fake-spreadsheet');
const { fakeDocumentLock } = require('./helpers/fake-document-lock');

// Farmácia › Painel (21/12/2026): visão somente leitura entre os estudos autorizados, o Geral e as sondas.
const COMMON = '@IPS_COMMON';
const TODAY = '2026-10-21';
const plain = value => JSON.parse(JSON.stringify(value));
const day = offset => new Date(Date.parse(TODAY + 'T12:00:00Z') + offset * 86400000).toISOString().slice(0, 10);
const EVERY_STUDY = '[{"studyId":"P1","restricted":true},{"studyId":"P2","restricted":true}]';

function fixture() {
  const users = new FakeSheet('Users', [
    ['Email', 'Nome', 'Perfil', 'Ativo', 'Aniversário (MM-DD)', 'Formação', 'Registro no Conselho Profissional', 'Pode solicitar exames', 'Acesso à Farmácia', 'Estudos da Farmácia (JSON)', 'Acesso ao estoque comum da Farmácia', 'Escopo dos estudos da Farmácia'],
    ['farm@example.invalid', 'Farmácia', 'user', 'Sim', '', '', '', 'Sim', 'manage', EVERY_STUDY, 'manage', 'todos']
  ]);
  const app = new FakeSpreadsheet({ Users:users,
    Projetos:new FakeSheet('Projetos', [['ID', 'Nome', 'Código'], ['P1', 'Estudo A', 'A'], ['P2', 'Estudo B', 'B']]),
    Participantes:new FakeSheet('Participantes', [['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto'], ['CAD-1', 'Nome nunca exposto', '', '', 'EST-014', 'Estudo A']]) });
  app.getId = () => 'principal-00000000000000001';
  const lock = fakeDocumentLock(), state = { uuid:0, today:TODAY };
  const server = runFiles(['WebApp.gs', 'FarmaciaEstoque.gs', 'FarmaciaLocais.gs', 'FarmaciaLocationActions.gs', 'MedicamentosNotasFiscais.gs', 'FarmaciaCatalogActions.gs', 'FarmaciaAjustes.gs', 'FarmaciaCompras.gs', 'FarmaciaCiclo.gs', 'FarmaciaPainel.gs'], {
    LockService:lock.LockService,
    PropertiesService:{ getScriptProperties:() => ({ getProperty:() => '' }) },
    SpreadsheetApp:{ openById:() => { throw new Error('Arquivo desconhecido'); } },
    Utilities:{ getUuid:() => 'uuid-' + (++state.uuid) }
  });
  server.getCodexSpreadsheet_ = () => app;
  server.codexGetActiveUserEmail_ = () => 'farm@example.invalid';
  server.codexWriteAuditLog_ = () => {};
  server.farmaciaToday_ = () => state.today;
  server.farmaciaRegisteredDay_ = () => state.today;
  let request = 0;
  const id = prefix => prefix + '-request-' + String(++request).padStart(4, '0');
  const unit = server.cadastrarLocalFarmacia({ requestId:id('location'),
    data:{ code:'IPS RB-04', type:'refrigerator', model:'Modelo', room:'Farmácia', min:2, max:8, sensor:'', status:'active', positions:['Prateleira 1', 'Prateleira 2'] } }).id;
  const product = (studyId, restricted, name, extra = {}) => server.cadastrarProdutoFarmacia({ studyId, restricted, requestId:id('product'),
    data:{ name, presentation:'Frasco', category:'medicine', productCode:'', barcode:'', dosageForm:'', strength:'', route:'', unit:'frasco', control:'quantity',
      storage:{ min:2, max:8, instructions:'Refrigerar' }, supplySource:studyId === COMMON ? 'site' : 'sponsor', ...extra } }).id;
  const inventory = (studyId, restricted, productId, lot, extra = {}) => server.registrarInventarioInicialFarmacia({ studyId, restricted, requestId:id('initial'),
    data:{ productId, lot, expiry:'2027-12-31', location:'Catálogo', locationRef:{ unitId:unit, position:'Prateleira 1' }, kit:'', physical:5, blocked:0, countedOn:TODAY, confirmed:true, note:'Contagem', ...extra } }).id;
  const stock = (studyId = 'P1', restricted = false) => server.getFarmaciaEstoque(studyId, restricted);
  const revision = (positionId, studyId, restricted) => stock(studyId, restricted).positions.find(item => item.id === positionId).revision;
  const release = (positionId, quantity = 5, studyId = 'P1') => server.registrarMovimentacaoFarmacia({ studyId, restricted:false, requestId:id('movement'),
    data:{ positionId, revision:revision(positionId, studyId), action:'release', from:'pending', quantity, reason:'Conferência', document:'CONF-1' } });
  const cycle = data => server.registrarCicloFarmacia({ studyId:'P1', restricted:false, requestId:id('lifecycle'),
    data:{ revision:revision(data.positionId), occurredOn:TODAY, document:'DOC-1', reason:'', confirmed:true, ...data } }).id;
  const ledger = studyId => app.getSheetByName(server.farmaciaLedgerSheetName_(studyId));
  const access = values => Object.entries(values).forEach(([column, value]) => { users.rows[1][Number(column)] = value; });
  // O cadastro atual concede a Farmácia inteira; o perfil parcial é simulado na saída da validação do servidor.
  const canRead = server.codexAssertCanRead_;
  const profile = values => { server.codexAssertCanRead_ = () => Object.assign({}, canRead(), values); };
  const panel = () => plain(server.getFarmaciaPainel());
  const of = (result, category) => result.items.filter(item => item.category === category);
  return { server, app, state, unit, product, inventory, release, cycle, stock, ledger, access, profile, panel, of };
}

test('painel é negado sem acesso à Farmácia e a usuário inativo, antes de ler qualquer ledger', () => {
  const f = fixture();
  f.inventory('P1', false, f.product('P1', false, 'Produto A'), 'L1');
  f.server.medNfLerLedgers_ = () => { throw new Error('não deveria ler'); };
  f.access({ 8:'none', 9:'[]', 10:'none', 11:'' });
  assert.throws(() => f.server.getFarmaciaPainel(), /não tem acesso à Farmácia/);
  f.access({ 3:'Não' });
  assert.throws(() => f.server.getFarmaciaPainel(), /inativo/);
});

test('cegamento: classe restrita e estudo sem concessão não aparecem em contagem, linha nem aviso', () => {
  const f = fixture();
  f.inventory('P1', false, f.product('P1', false, 'Produto aberto'), 'L-ABERTO', { expiry:day(10) });
  f.inventory('P1', true, f.product('P1', true, 'Produto secreto'), 'L-SEGREDO', { expiry:day(10) });
  f.inventory('P2', false, f.product('P2', false, 'Produto do outro'), 'L-OUTRO', { expiry:day(10) });
  f.inventory(COMMON, false, f.product(COMMON, false, 'Soro'), 'L-GERAL', { expiry:day(10) });
  const full = f.panel();
  assert.deepEqual(full.scopes.map(scope => scope.code || ''), ['', 'A', 'A', 'B', 'B']);
  assert.deepEqual(full.scopes.map(scope => [scope.studyId, scope.restricted]), [[COMMON, false], ['P1', false], ['P1', true], ['P2', false], ['P2', true]]);
  assert.deepEqual(f.of(full, 'expiring').map(item => item.lot).sort(), ['L-ABERTO', 'L-GERAL', 'L-OUTRO', 'L-SEGREDO']);

  // Farmacêutico sem nenhuma concessão restrita, pela própria linha de Users.
  f.access({ 9:'[]' });
  const open = f.panel();
  assert.deepEqual(open.scopes.map(scope => [scope.studyId, scope.restricted]), [[COMMON, false], ['P1', false], ['P2', false]]);
  assert.doesNotMatch(JSON.stringify(open), /SEGREDO|secreto/);
  f.access({ 9:EVERY_STUDY });

  // Só P1, sem a concessão restrita e sem o Geral.
  f.profile({ farmaciaAccess:'read', farmaciaCommonAccess:'none', farmaciaAllStudies:false, farmaciaStudies:[{ studyId:'P1', restricted:false }] });
  const limited = f.panel(), json = JSON.stringify(limited);
  assert.deepEqual(limited.scopes.map(scope => [scope.studyId, scope.restricted]), [['P1', false]]);
  assert.equal(limited.scopes[0].summary.lots, 1);
  for (const secret of ['SEGREDO', 'secreto', 'P2', 'Estudo B', 'L-OUTRO', 'Soro', COMMON]) assert.equal(json.includes(secret), false, secret);

  // Classe restrita corrompida: quem não a abre não recebe nem o aviso; quem a abre recebe.
  const sheet = f.ledger('P1');
  sheet.rows.filter(row => row[3] === true).forEach(row => { row[7] = '{quebrado'; });
  assert.equal(f.panel().incomplete, false);
  f.profile({});
  const broken = f.panel();
  assert.equal(broken.incomplete, true);
  assert.deepEqual(broken.scopes.filter(scope => scope.unreadable).map(scope => [scope.studyId, scope.restricted]), [['P1', true]]);
});

test('acesso só ao estoque comum traz o Geral e nenhum estudo', () => {
  const f = fixture();
  f.inventory('P1', false, f.product('P1', false, 'Produto A'), 'L1');
  f.inventory(COMMON, false, f.product(COMMON, false, 'Soro'), 'L2');
  f.profile({ farmaciaAccess:'none', farmaciaCommonAccess:'read', farmaciaAllStudies:false, farmaciaStudies:[] });
  assert.deepEqual(f.panel().scopes.map(scope => scope.studyId), [COMMON]);
});

test('validade: vencido, até 30 dias e de 31 a 90 dias, contando lotes e não quantidades', () => {
  const f = fixture(), productId = f.product('P1', false, 'Produto A');
  for (const offset of [0, 30, 31, 90, 91]) f.inventory('P1', false, productId, 'D' + offset, { expiry:day(offset) });
  // Mesmo lote em dois locais é um lote só, com a quantidade somada.
  f.inventory('P1', false, productId, 'D30', { expiry:day(30), locationRef:{ unitId:f.unit, position:'Prateleira 2' }, physical:2 });
  const today = f.panel(), expiring = f.of(today, 'expiring');
  assert.deepEqual(expiring.map(item => [item.lot, item.severity, item.days, item.quantity]), [['D0', 'critical', 0, 5], ['D30', 'critical', 30, 7], ['D31', 'attention', 31, 5], ['D90', 'attention', 90, 5]]);
  assert.equal(f.of(today, 'expired').length, 0);
  const summary = today.scopes.find(scope => scope.studyId === 'P1' && !scope.restricted).summary;
  assert.deepEqual([summary.lots, summary.expired, summary.expiringCritical, summary.expiringAttention, summary.nextExpiry], [5, 0, 2, 2, day(0)]);
  // No dia seguinte o D0 vence: sai de "A vencer" e de "Aguardando avaliação" e abre a lista.
  f.state.today = day(1);
  const tomorrow = f.panel();
  assert.deepEqual(f.of(tomorrow, 'expired').map(item => [item.lot, item.severity, item.days]), [['D0', 'expired', 1]]);
  assert.equal(tomorrow.items[0].category, 'expired');
  assert.equal(f.of(tomorrow, 'pending').some(item => item.lot === 'D0'), false);
  assert.deepEqual(f.of(tomorrow, 'expiring').map(item => item.lot), ['D30', 'D31', 'D90', 'D91']);
});

test('avaliação pendente e bloqueio são pendências distintas', () => {
  const f = fixture(), productId = f.product('P1', false, 'Produto A');
  const open = f.inventory('P1', false, productId, 'LIVRE');
  f.inventory('P1', false, productId, 'PENDENTE');
  f.inventory('P1', false, productId, 'MISTO', { blocked:2 });
  f.release(open);
  const result = f.panel(), summary = result.scopes.find(scope => scope.studyId === 'P1' && !scope.restricted).summary;
  assert.deepEqual(f.of(result, 'pending').map(item => [item.lot, item.quantity]).sort(), [['MISTO', 3], ['PENDENTE', 5]]);
  assert.deepEqual(f.of(result, 'quarantine').map(item => [item.lot, item.quantity]), [['MISTO', 2]]);
  assert.deepEqual([summary.available, summary.pending, summary.blocked], [1, 2, 1]);
});

test('retorno atrasa depois do último dia previsto de uso e não expõe o nome do participante', () => {
  const f = fixture(), position = f.inventory('P1', false, f.product('P1', false, 'Produto A'), 'L1');
  f.release(position);
  const dispense = f.cycle({ action:'dispense', positionId:position, quantity:3, participantId:'CAD-1', visit:'C1D1', prescription:'', platformReference:'', validThrough:day(5) });
  f.state.today = day(5);
  assert.equal(f.of(f.panel(), 'returns').length, 0, 'no último dia ainda não atrasou');
  f.state.today = day(6);
  const result = f.panel(), [item] = f.of(result, 'returns');
  assert.deepEqual([item.severity, item.participant, item.participantId, item.quantity, item.days, item.visit], ['late', 'EST-014', 'CAD-1', 3, 1, 'C1D1']);
  assert.equal(JSON.stringify(result).includes('Nome nunca exposto'), false);
  // O kit utilizado devolvido encerra a pendência e o saldo retornado entra em quarentena.
  f.cycle({ action:'return', positionId:position, dispenseId:dispense, quantity:1, occurredOn:day(6), document:'RET-1', locationRef:{ unitId:f.unit, position:'Prateleira 2' }, kitStatus:'used' });
  const after = f.panel();
  assert.equal(f.of(after, 'returns').length, 0);
  assert.deepEqual(f.of(after, 'quarantine').map(entry => [entry.quantity, entry.returned]), [[1, true]]);
});

test('embalagem devolvida vazia encerra o retorno pendente sem entrar em quarentena', () => {
  const f = fixture(), position = f.inventory('P1', false, f.product('P1', false, 'Produto A', { unit:'comprimido' }), 'L1', { physical:30 });
  f.release(position, 30);
  const dispense = f.cycle({ action:'dispense', positionId:position, quantity:30, participantId:'CAD-1', visit:'C1D1', prescription:'', platformReference:'', validThrough:day(5) });
  f.state.today = day(6);
  assert.equal(f.of(f.panel(), 'returns').length, 1);
  f.cycle({ action:'return', positionId:position, dispenseId:dispense, quantity:0, emptyContainer:true, occurredOn:day(6), document:'RET-1', locationRef:{ unitId:f.unit, position:'Prateleira 2' } });
  const after = f.panel();
  assert.equal(f.of(after, 'returns').length, 0);
  assert.equal(f.of(after, 'quarantine').length, 0);
});

test('transporte em aberto alerta depois de 3 dias ou com excursão, e some com a chegada', () => {
  const f = fixture(), position = f.inventory('P1', false, f.product('P1', false, 'Produto A'), 'L1', { physical:20 });
  f.release(position, 20);
  const departure = extra => f.cycle({ action:'transport_departure', positionId:position, quantity:5, departureTime:'10:00', operation:'storage', locationRef:{ unitId:f.unit, position:'Prateleira 2' },
    thermometer:'TERM-1', min:2, max:8, departureTemperature:5, ...extra });
  const normal = departure();
  f.state.today = day(3);
  let result = f.panel();
  assert.equal(f.of(result, 'transports').length, 0, 'três dias ainda não alerta');
  assert.equal(result.scopes.find(scope => scope.studyId === 'P1' && !scope.restricted).summary.transportsOpen, 1);
  f.state.today = day(4);
  assert.deepEqual(f.of(f.panel(), 'transports').map(item => [item.days, item.late, item.excursion]), [[4, true, false]]);
  f.cycle({ action:'transport_arrival', positionId:position, departureId:normal, occurredOn:day(4), arrivalTime:'11:00', currentTemperature:5, minTemperature:4, maxTemperature:6 });
  assert.equal(f.of(f.panel(), 'transports').length, 0);
  // Excursão na saída só é aceita na dispensação ao participante; alerta no mesmo dia.
  const dispense = f.cycle({ action:'dispense', positionId:position, quantity:5, occurredOn:day(4), participantId:'CAD-1', visit:'C1D1', prescription:'', platformReference:'', validThrough:day(30) });
  departure({ occurredOn:day(4), operation:'administration', dispenseId:dispense, origin:'Farmácia', destination:'Infusão', locationRef:undefined, departureTemperature:12 });
  result = f.panel();
  assert.deepEqual(f.of(result, 'transports').map(item => [item.days, item.late, item.excursion]), [[0, false, true]]);
});

test('sondas: só em operação, vencidas ou a vencer em até 60 dias', () => {
  const f = fixture();
  const probe = (code, validUntil, operation = 'in_use', extra = {}) => ({ id:code, code, serial:'S-' + code, calibration:{ validUntil, operation }, ...extra });
  f.server.farmaciaReadLocations_ = () => ({ configured:true, units:[
    { id:'U1', code:'IPS RB-04', room:'Farmácia', probes:[probe('VENCIDA', day(-1)), probe('HOJE', day(0)), probe('D60', day(60)), probe('D61', day(61)), probe('GUARDADA', day(-10), 'reserve'), probe('SEM', ''), probe('EXCLUIDA', day(-1), 'in_use', { deleted:true })] },
    { id:'U2', code:'IPS RB-99', room:'', deleted:true, probes:[probe('ORFA', day(-1))] }] });
  const result = f.panel();
  assert.deepEqual(f.of(result, 'calibration').map(item => [item.title, item.severity, item.days]), [['VENCIDA', 'expired', 1], ['HOJE', 'attention', 0], ['D60', 'attention', 60]]);
  assert.deepEqual(result.probes, { inUse:5, withoutExpiry:1 });
  f.server.farmaciaReadLocations_ = () => { throw new Error('catálogo ilegível'); };
  const broken = f.panel();
  assert.equal(broken.incomplete, true);
  assert.equal(broken.probes, null);
});

test('Geral: mínimo respeita aquisição sob demanda e pedidos alertam de 10 a 15 dias e depois de 15', () => {
  const f = fixture();
  const low = f.product(COMMON, false, 'Abaixo', { minimumStock:10 });
  f.product(COMMON, false, 'Zerado', { minimumStock:4 });
  f.product(COMMON, false, 'Sob demanda', { onDemand:true });
  const enough = f.product(COMMON, false, 'Suficiente', { minimumStock:4 });
  f.inventory(COMMON, false, low, 'G1');
  f.inventory(COMMON, false, enough, 'G2');
  let seq = 0;
  const order = offset => f.server.registrarPedidoCompraFarmacia({ studyId:COMMON, restricted:false, requestId:'order-request-' + String(++seq).padStart(4, '0'), action:'create',
    data:{ productId:enough, quantity:60, orderedOn:day(offset), orderNumber:String(100 - offset), studies:'', note:'' } }).id;
  for (const offset of [-9, -10, -15, -16]) order(offset);
  f.server.registrarPedidoCompraFarmacia({ studyId:COMMON, restricted:false, requestId:'cancel-request-0001', action:'cancel', data:{ orderId:order(-40), reason:'Fornecedor sem estoque' } });
  const items = f.of(f.panel(), 'common');
  assert.deepEqual(items.filter(item => item.kind === 'minimum').map(item => [item.title, item.severity, item.quantity, item.minimum]), [['Zerado', 'critical', 0, 4], ['Abaixo', 'attention', 5, 10]]);
  assert.deepEqual(items.filter(item => item.kind === 'order').map(item => [item.days, item.severity]), [[16, 'late'], [15, 'attention'], [10, 'attention']]);
  // Registro antigo com mínimo gravado e depois marcado como sob demanda também não alerta.
  const alerts = [], legacy = { positions:[], purchaseOrders:[], products:[{ id:'X', data:{ minimumStock:4, onDemand:true } }] };
  f.server.farmaciaPainelGeral_(legacy, () => ({}), (...args) => alerts.push(args), TODAY);
  assert.deepEqual(alerts, []);
});

test('ledger ilegível marca o painel como incompleto e mantém os demais estoques', () => {
  const f = fixture();
  f.inventory('P1', false, f.product('P1', false, 'Produto A'), 'LA', { expiry:day(5) });
  f.inventory('P2', false, f.product('P2', false, 'Produto B'), 'LB', { expiry:day(5) });
  f.ledger('P2').rows.at(-1)[7] = '{quebrado';
  const result = f.panel(), broken = result.scopes.find(scope => scope.studyId === 'P2' && !scope.restricted);
  assert.equal(result.incomplete, true);
  assert.deepEqual([broken.unreadable, broken.summary], [true, null]);
  assert.deepEqual(f.of(result, 'expiring').map(item => item.lot), ['LA']);
});

test('uma única leitura em lote traz todos os ledgers e nada é gravado ou criado', () => {
  const f = fixture();
  f.inventory('P1', false, f.product('P1', false, 'Produto A'), 'LA', { expiry:day(5) });
  f.inventory('P2', true, f.product('P2', true, 'Produto B'), 'LB', { expiry:day(5) });
  f.inventory(COMMON, false, f.product(COMMON, false, 'Soro'), 'LG', { expiry:day(5) });
  const calls = [], individual = [], names = f.app.getSheets().map(sheet => sheet.getName()), writes = f.app.getSheets().map(sheet => sheet.writes);
  f.server.Sheets = { Spreadsheets:{ Values:{ batchGet:(spreadsheetId, options) => {
    calls.push(options.ranges.length);
    return { valueRanges:options.ranges.map(range => ({ values:f.app.getSheetByName(range.slice(1, range.indexOf("'!"))).rows })) };
  } } } };
  ['P1', 'P2', COMMON].forEach(studyId => {
    const sheet = f.ledger(studyId), original = sheet.getDataRange;
    sheet.getDataRange = function() { individual.push(studyId); return original.apply(this, arguments); };
  });
  const result = f.panel();
  assert.deepEqual(calls, [3]);
  assert.deepEqual(individual, []);
  assert.deepEqual(f.of(result, 'expiring').map(item => item.lot).sort(), ['LA', 'LB', 'LG']);
  assert.deepEqual(f.app.getSheets().map(sheet => sheet.getName()), names);
  assert.deepEqual(f.app.getSheets().map(sheet => sheet.writes), writes);
});
