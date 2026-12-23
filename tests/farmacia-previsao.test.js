'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runFiles } = require('./helpers/load-app-script');
const { FakeSheet, FakeSpreadsheet } = require('./helpers/fake-spreadsheet');
const { fakeDocumentLock } = require('./helpers/fake-document-lock');

// Farmácia › Previsão de dispensações (23/12/2026): regra por medicamento + Agenda, sem depender do SoA.
const COMMON = '@IPS_COMMON', TODAY = '2026-12-23', EMAIL = 'farm@example.invalid';
const plain = value => JSON.parse(JSON.stringify(value));
const day = offset => new Date(Date.parse(TODAY + 'T12:00:00Z') + offset * 86400000).toISOString().slice(0, 10);

function fixture({ agenda = [] } = {}) {
  const users = new FakeSheet('Users', [
    ['Email', 'Nome', 'Perfil', 'Ativo', 'Aniversário (MM-DD)', 'Formação', 'Registro no Conselho Profissional', 'Pode solicitar exames', 'Acesso à Farmácia', 'Estudos da Farmácia (JSON)', 'Acesso ao estoque comum da Farmácia', 'Escopo dos estudos da Farmácia'],
    [EMAIL, 'Farmácia', 'user', 'Sim', '', '', '', 'Sim', 'manage', '[{"studyId":"P1","restricted":true},{"studyId":"P2","restricted":true}]', 'manage', 'todos']
  ]);
  const people = new FakeSheet('Participantes', [['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braço', 'Última visita', 'Status'],
    ...[1, 2, 3, 4].map(n => ['CAD-' + n, 'Nome nunca exposto ' + n, '', '', 'P-00' + n, 'Estudo A', '', '', 'Ativo'])]);
  const header = Array(53).fill('').map((_, i) => 'Coluna ' + (i + 1));
  header[52] = 'ID Cadastro Participante';
  const visit = item => {
    const row = Array(53).fill('');
    Object.assign(row, { 0: 'AG-' + item.date, 1: item.date, 3: item.type || 'Visita', 4: item.status || 'Agendado', 5: 'Nome nunca exposto', 7: item.code || '', 8: item.project || 'Estudo A', 10: item.name || 'C2D1', 52: item.id || '' });
    return row;
  };
  const app = new FakeSpreadsheet({ Users: users, Participantes: people, Agenda: new FakeSheet('Agenda', [header, ...agenda.map(visit)]),
    Projetos: new FakeSheet('Projetos', [['ID', 'Nome', 'Código'], ['P1', 'Estudo A', 'A'], ['P2', 'Estudo B', 'B']]) });
  app.getId = () => 'principal-00000000000000001';
  const lock = fakeDocumentLock(), state = { uuid: 0 };
  const server = runFiles(['WebApp.gs', 'AgendaServerRules.gs', 'FarmaciaEstoque.gs', 'FarmaciaLocais.gs', 'FarmaciaLocationActions.gs', 'MedicamentosNotasFiscais.gs', 'FarmaciaCatalogActions.gs', 'FarmaciaAjustes.gs', 'FarmaciaCompras.gs', 'FarmaciaCiclo.gs', 'FarmaciaPainel.gs', 'FarmaciaPrevisao.gs'], {
    LockService: lock.LockService, PropertiesService: { getScriptProperties: () => ({ getProperty: () => '' }) },
    SpreadsheetApp: { openById: () => { throw new Error('Arquivo desconhecido'); } }, Utilities: { getUuid: () => 'uuid-' + (++state.uuid) }
  });
  Object.assign(server, { getCodexSpreadsheet_: () => app, codexGetActiveUserEmail_: () => EMAIL, codexWriteAuditLog_: () => {}, farmaciaToday_: () => TODAY, farmaciaRegisteredDay_: () => TODAY });
  let request = 0;
  const id = () => 'forecast-request-' + String(++request).padStart(4, '0');
  const unit = server.cadastrarLocalFarmacia({ requestId: id(), data: { code: 'IPS RB-04', type: 'refrigerator', model: 'Modelo', room: 'Farmácia', min: 2, max: 8, sensor: '', status: 'active', positions: ['Prateleira 1'] } }).id;
  const product = (name = 'Produto X', extra = {}, studyId = 'P1', restricted = false) => server.cadastrarProdutoFarmacia({ studyId, restricted, requestId: id(),
    data: { name, presentation: '100 mg', category: 'medicine', productCode: '', barcode: '', dosageForm: '', strength: '', route: '', unit: 'frasco', control: 'quantity', storage: { min: 2, max: 8, instructions: 'Refrigerar' }, supplySource: 'sponsor', ...extra } }).id;
  const stock = (studyId = 'P1', restricted = false) => server.getFarmaciaEstoque(studyId, restricted);
  const inventory = (productId, quantity, lot = 'L1', expiry = '2027-12-31', studyId = 'P1', restricted = false) => {
    const position = server.registrarInventarioInicialFarmacia({ studyId, restricted, requestId: id(), data: { productId, lot, expiry, location: 'Catálogo', locationRef: { unitId: unit, position: 'Prateleira 1' }, kit: '', physical: quantity, blocked: 0, countedOn: '2026-10-01', confirmed: true, note: 'Contagem' } }).id;
    server.registrarMovimentacaoFarmacia({ studyId, restricted, requestId: id(), data: { positionId: position, revision: stock(studyId, restricted).positions.find(p => p.id === position).revision, action: 'release', from: 'pending', quantity, reason: 'Conferência', document: 'CONF-1' } });
    return position;
  };
  const dispense = (positionId, participantId, occurredOn, quantity = 2, validThrough = occurredOn) => server.registrarDispensacaoFarmacia({ studyId: 'P1', restricted: false, requestId: id(),
    data: { occurredOn, document: 'DOC', reason: '', participantId, participantLabel: '', visit: 'C1D1', prescription: '', platformReference: '', validThrough, confirmed: true },
    items: [{ positionId, revision: stock().positions.find(p => p.id === positionId).revision, quantity }] }).ids[0];
  const save = (data, extra = {}) => server.salvarPrevisaoFarmacia({ studyId: 'P1', restricted: false, requestId: id(), data, ...extra });
  const rule = (productId, extra = {}) => save({ kind: 'rule', productId, revision: '', mode: 'interval', intervalDays: 21, quantity: 2, leadDays: 14, ...extra });
  const change = (productId, participantId, extra) => save({ kind: 'participant', productId, participantId, revision: '', action: 'adjust', basisId: '', nextDate: '', quantity: 0, reason: '', ...extra });
  const forecast = () => plain(server.getFarmaciaPrevisao('P1', false)), one = productId => forecast().products.find(p => p.productId === productId);
  return { server, app, users, people, product, inventory, dispense, stock, save, rule, change, forecast, one };
}

// O exemplo da maquete: 6 frascos utilizáveis e quatro pessoas com 2 frascos a cada 21 dias.
function demo(options) {
  const f = fixture(options), productId = f.product(), positionId = f.inventory(productId, 14);
  const ids = ['2026-12-15', '2026-12-17', '2026-12-21', '2026-12-23'].map((date, i) => f.dispense(positionId, 'CAD-' + (i + 1), date));
  return Object.assign(f, { productId, positionId, ids });
}
const within = (item, days) => item.rows.filter(row => row.date <= day(days));

test('previsão: intervalo fixo com visitas da Agenda, saldo após cada dispensação e primeira falta', () => {
  const f = demo({ agenda: [{ date: '2027-01-06', id: 'CAD-1', name: 'C4D1' }, { date: '2027-01-07', id: 'CAD-2', name: 'C3D1' }, { date: '2027-01-11', id: 'CAD-3', status: 'Cancelado' }, { date: '2027-01-20', id: 'CAD-4' }, { date: '2027-01-13', id: 'CAD-4', type: 'Monitoria' }] });
  assert.equal(f.one(f.productId).rule, null);
  f.rule(f.productId);
  const item = f.one(f.productId);
  assert.equal(item.usable, 6);
  assert.deepEqual(within(item, 29).map(r => [r.date, r.participant, r.source, r.visit, r.balance, r.missing]), [
    ['2027-01-06', 'P-001', 'agenda', 'C4D1', 4, 0], ['2027-01-07', 'P-002', 'agenda', 'C3D1', 2, 0], ['2027-01-11', 'P-003', 'estimated', '', 0, 0], ['2027-01-20', 'P-004', 'agenda', 'C2D1', 0, 2]]);
  assert.equal(item.rows.find(r => r.participant === 'P-001' && r.date > '2027-01-06').date, '2027-01-27', 'a seguinte conta da visita marcada');
  assert.doesNotMatch(JSON.stringify(f.forecast()), /Nome nunca exposto/);
});

test('previsão: visita distante não substitui a estimativa; sem ID do cadastro vale só o código no próprio estudo', () => {
  const f = demo({ agenda: [{ date: '2026-12-27', id: 'CAD-1' }, { date: '2027-01-08', code: 'P-002' }, { date: '2027-01-12', code: 'P-003', project: 'Estudo B' }] });
  f.rule(f.productId);
  assert.deepEqual(within(f.one(f.productId), 29).map(r => [r.date, r.source]), [['2027-01-05', 'estimated'], ['2027-01-08', 'agenda'], ['2027-01-11', 'estimated'], ['2027-01-13', 'estimated']]);
});

test('previsão: intervalo semanal não usa a mesma visita duas vezes', () => {
  const f = fixture({ agenda: [{ date: '2026-12-29', id: 'CAD-1' }, { date: '2027-01-05', id: 'CAD-1' }] }), productId = f.product(), positionId = f.inventory(productId, 50);
  f.dispense(positionId, 'CAD-1', '2026-12-21');
  f.rule(productId, { intervalDays: 7 });
  assert.deepEqual(f.one(productId).rows.slice(0, 3).map(r => [r.date, r.source]), [['2026-12-29', 'agenda'], ['2027-01-05', 'agenda'], ['2027-01-12', 'estimated']]);
});

test('previsão: falha na Agenda mantém as datas estimadas e avisa', () => {
  const f = demo({ agenda: [{ date: '2027-01-06', id: 'CAD-1' }] });
  f.rule(f.productId);
  f.server.getAgendaSheetForRead_ = () => { throw new Error('Agenda fora do ar'); };
  const result = f.forecast();
  assert.equal(result.agendaUnavailable, true);
  assert.equal(result.products[0].rows[0].source, 'estimated');
});

test('previsão: lote que vence antes da data e material em avaliação ou bloqueado não cobrem a visita', () => {
  const f = fixture(), productId = f.product(), first = f.inventory(productId, 4, 'L1', '2027-01-04');
  f.dispense(first, 'CAD-1', '2026-12-15');
  f.rule(productId);
  let row = f.one(productId).rows[0];
  assert.deepEqual([row.date, row.missing, row.balance, row.expiring], ['2027-01-05', 2, 0, 2]);
  f.inventory(productId, 3, 'L2');
  row = f.one(productId).rows[0];
  assert.deepEqual([row.missing, row.balance, row.expiring], [0, 1, 2]);
});

test('previsão: fim do uso conta do dia seguinte ao último dia previsto e exige período maior que um dia', () => {
  const f = fixture(), productId = f.product('Comprimido X', { unit: 'comprimido' }), positionId = f.inventory(productId, 200);
  f.dispense(positionId, 'CAD-1', '2026-12-20', 28, '2027-01-16');
  f.dispense(positionId, 'CAD-2', '2026-12-20', 28);
  f.rule(productId, { mode: 'use_end', intervalDays: 0, quantity: 28 });
  const item = f.one(productId);
  assert.deepEqual(item.rows.map(r => [r.participant, r.date, r.quantity]), [['P-001', '2027-01-17', 28], ['P-001', '2027-02-14', 28], ['P-001', '2027-03-14', 28]]);
  assert.equal(item.participants.find(p => p.participant === 'P-002').state, 'same_day');
});

test('previsão: atrasada continua reservando saldo; muito atrasada ou com tratamento encerrado sai do cálculo', () => {
  const f = fixture(), productId = f.product(), positionId = f.inventory(productId, 20);
  f.dispense(positionId, 'CAD-2', '2026-10-10');
  f.dispense(positionId, 'CAD-1', '2026-11-27');
  f.dispense(positionId, 'CAD-3', '2026-12-20');
  f.people.rows[3][8] = 'Descontinuado';
  f.rule(productId);
  const item = f.one(productId), states = Object.fromEntries(item.participants.map(p => [p.participant, p.state]));
  assert.deepEqual(states, { 'P-001': 'active', 'P-002': 'stale', 'P-003': 'ended' });
  assert.deepEqual(item.rows.slice(0, 2).map(r => [r.participant, r.date, r.late]), [['P-001', '2026-12-18', true], ['P-001', '2027-01-13', false]], 'a seguinte conta de hoje');
});

test('previsão: ajuste e suspensão valem só para o participante e até a próxima dispensação', () => {
  const f = demo();
  f.rule(f.productId);
  const adjusted = f.change(f.productId, 'CAD-1', { basisId: f.ids[0], nextDate: '2027-01-02', quantity: 3 });
  let row = f.one(f.productId).rows[0];
  assert.deepEqual([row.participant, row.date, row.source, row.quantity], ['P-001', '2027-01-02', 'adjusted', 3]);
  assert.throws(() => f.change(f.productId, 'CAD-1', { action: 'suspend', basisId: f.ids[0], reason: 'Pausa' }), /mudou\. Atualize/);
  assert.throws(() => f.change(f.productId, 'CAD-1', { action: 'suspend', basisId: f.ids[0], revision: adjusted.id }), /motivo/);
  f.change(f.productId, 'CAD-1', { action: 'suspend', basisId: f.ids[0], revision: adjusted.id, reason: 'Pausa por toxicidade' });
  let person = f.one(f.productId).participants.find(p => p.participant === 'P-001');
  assert.deepEqual([person.state, person.reason], ['suspended', 'Pausa por toxicidade']);
  assert.equal(f.one(f.productId).rows.some(r => r.participant === 'P-001'), false);
  f.dispense(f.positionId, 'CAD-1', TODAY);
  person = f.one(f.productId).participants.find(p => p.participant === 'P-001');
  assert.equal(person.state, 'active', 'nova dispensação encerra a suspensão');
  assert.throws(() => f.change(f.productId, 'CAD-1', { action: 'resume', basisId: f.ids[0], revision: person.revision }), /dispensação mais recente/);
});

test('previsão: participante sem histórico entra com a data informada e a quantidade habitual', () => {
  const f = fixture(), productId = f.product();
  f.inventory(productId, 5);
  f.rule(productId);
  assert.throws(() => f.change(productId, 'CAD-1', { quantity: 2 }), /data da primeira/);
  assert.throws(() => f.change(productId, 'CAD-1', { nextDate: '2026-12-22' }), /de hoje até/);
  assert.throws(() => f.change(productId, 'CAD-9', { nextDate: '2027-01-04' }), /não encontrado/);
  const included = f.change(productId, 'CAD-1', { nextDate: '2027-01-04' });
  assert.deepEqual(f.one(productId).rows.slice(0, 2).map(r => [r.participant, r.date, r.quantity]), [['P-001', '2027-01-04', 2], ['P-001', '2027-01-25', 2]]);
  f.change(productId, 'CAD-1', { action: 'resume', revision: included.id });
  assert.deepEqual(f.one(productId).participants, [], 'retirar encerra a inclusão');
});

test('previsão: medicamento não administrado não conta como dispensado', () => {
  const f = demo();
  f.rule(f.productId);
  f.server.registrarCicloFarmacia({ studyId: 'P1', restricted: false, requestId: 'return-request-0001', data: { action: 'return', positionId: f.positionId, dispenseId: f.ids[0], quantity: 2, returnTo: 'stock', returnKind: 'not_administered', occurredOn: TODAY, document: 'DOC', reason: 'x', confirmed: true, revision: f.stock().positions.find(p => p.id === f.positionId).revision } });
  assert.equal(f.one(f.productId).participants.some(p => p.participant === 'P-001'), false);
});

test('previsão: só o Responsável grava; Geral, regra inválida, repetição e revisão são conferidos', () => {
  const f = demo(), before = f.app.getSheetByName(f.server.farmaciaLedgerSheetName_('P1')).rows.length;
  assert.throws(() => f.rule(f.productId, { intervalDays: 0 }), /intervalo/);
  assert.throws(() => f.rule(f.productId, { quantity: 0 }), /quantidade habitual/);
  assert.throws(() => f.rule(f.productId, { quantity: 1.5 }), /Quantidade inválida/);
  assert.throws(() => f.rule(f.productId, { leadDays: 91 }), /reposição/);
  assert.throws(() => f.rule('FPR-outro'), /medicamento cadastrado/);
  assert.throws(() => f.save({ kind: 'rule', productId: f.productId, mode: 'none' }, { studyId: COMMON }), /Geral não tem/);
  assert.throws(() => f.server.getFarmaciaPrevisao(COMMON, false), /Geral não tem/);
  assert.equal(f.app.getSheetByName(f.server.farmaciaLedgerSheetName_('P1')).rows.length, before);
  const data = { kind: 'rule', productId: f.productId, revision: '', mode: 'interval', intervalDays: 21, quantity: 2, leadDays: 14 }, same = { requestId: 'forecast-repeat-0001' };
  const saved = f.save(data, same);
  assert.deepEqual(plain(f.save(data, same)), { ok: true, id: saved.id, repeated: true });
  assert.throws(() => f.save({ ...data, leadDays: 7 }, same), /outros dados/);
  assert.throws(() => f.rule(f.productId, { leadDays: 7 }), /mudou\. Atualize/);
  f.rule(f.productId, { revision: saved.id, mode: 'none' });
  assert.deepEqual([f.one(f.productId).rule.mode, f.one(f.productId).rows], ['none', []]);
  assert.equal(f.stock().positions.length, 1, 'o estoque continua legível');
  const canRead = f.server.codexAssertCanRead_;
  f.server.codexAssertCanRead_ = () => Object.assign({}, canRead(), { farmaciaAccess: 'read' });
  assert.throws(() => f.rule(f.productId, { revision: 'x' }), /permiss|acesso/i);
});

test('previsão no Painel: vários estudos, sem a classe restrita não concedida e sem parar em um estoque ilegível', () => {
  const f = demo();
  f.rule(f.productId);
  const secret = f.product('Produto secreto', {}, 'P1', true);
  f.inventory(secret, 3, 'LS', '2027-12-31', 'P1', true);
  const all = () => plain(f.server.getFarmaciaPrevisao());
  assert.deepEqual(all().products.map(p => p.title), ['Produto X', 'Produto secreto']);
  const canRead = f.server.codexAssertCanRead_;
  f.server.codexAssertCanRead_ = () => Object.assign({}, canRead(), { farmaciaStudies: [{ studyId: 'P1', restricted: false }] });
  assert.doesNotMatch(JSON.stringify(all()), /secreto/);
  f.server.codexAssertCanRead_ = canRead;
  f.product('Produto B', {}, 'P2');
  f.app.getSheetByName(f.server.farmaciaLedgerSheetName_('P2')).rows[1][7] = '{';
  assert.deepEqual([all().incomplete, all().products.length], [['Estudo B'], 2]);
  f.users.rows[1][8] = 'none'; f.users.rows[1][9] = '[]'; f.users.rows[1][10] = 'none'; f.users.rows[1][11] = '';
  assert.throws(all, /não tem acesso/);
});
