'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runFiles } = require('./helpers/load-app-script');
const { FakeSpreadsheet } = require('./helpers/fake-spreadsheet');

const COMMON = '@IPS_COMMON';

function fixture(studyId = 'P1') {
  const ss = new FakeSpreadsheet({}), state = { uuid: 0, access: 'manage', today: '2026-12-22' };
  const server = runFiles(['FarmaciaEstoque.gs', 'FarmaciaLocais.gs', 'FarmaciaCatalogActions.gs', 'FarmaciaCiclo.gs', 'FarmaciaAjustes.gs', 'FarmaciaContagem.gs'], {
    Utilities: { getUuid: () => 'test-' + (++state.uuid) }, FARMACIA_COMMON_SCOPE_: COMMON, getCodexSpreadsheet_: () => ss
  });
  server.farmaciaToday_ = () => state.today;
  server.farmaciaRegisteredDay_ = () => state.today;
  server.codexWithDocumentLock_ = (name, fn) => fn();
  server.farmaciaLifecycleParticipantRows_ = () => [{ id: 'CAD-1', label: 'A-001' }];
  server.farmaciaContext_ = (id, restricted, permission) => {
    if (permission === 'manage' && state.access !== 'manage') throw new Error('Sem permissão');
    return { ss, studyId: id, restricted: restricted === true, access: { userEmail: 'farm@example.invalid', farmaciaAccess: state.access } };
  };
  server.farmaciaReadLocations_ = () => ({ units: [{ id: 'U1', code: 'AF-01', status: 'active', positions: ['A', 'B', 'S'] }, { id: 'U2', code: 'AF-02', status: 'active', positions: ['A'] }] });
  const scope = { studyId, restricted: false };
  const id = (name) => name + '-request-' + String(++state.uuid).padStart(6, '0');
  const product = (control, name) => server.cadastrarProdutoFarmacia({ ...scope, requestId: id('product'), data: { name, presentation: 'Fictícia', category: 'medicine', unit: control === 'kit' ? 'kit' : 'frasco', control,
    supplySource: studyId === COMMON ? 'site' : 'sponsor', storage: { min: 2, max: 8, instructions: '' } } }).id;
  const entry = (productId, data) => server.registrarInventarioInicialFarmacia({ ...scope, requestId: id('initial'), data: { productId, lot: 'L1', expiry: '2027-06-30', location: 'x', locationRef: { unitId: 'U1', position: 'A' }, kit: '', physical: 10, blocked: 0, countedOn: '2026-12-01', confirmed: true, note: '', ...data } }).id;
  const stock = () => server.getFarmaciaEstoque(studyId, false);
  const pos = (positionId) => stock().positions.find((item) => item.id === positionId);
  const release = (positionId, quantity) => server.registrarMovimentacaoFarmacia({ ...scope, requestId: id('movement'), data: { positionId, revision: pos(positionId).revision, action: 'release', from: 'pending', quantity, reason: 'Liberado', document: 'DOC' } });
  const dispense = (positionId, quantity, occurredOn) => server.registrarCicloFarmacia({ ...scope, requestId: id('lifecycle'), data: { action: 'dispense', positionId, revision: pos(positionId).revision, quantity, occurredOn, document: '', reason: '', participantId: 'CAD-1', visit: 'V1', prescription: '', platformReference: '', validThrough: '2027-01-15', confirmed: true } }).id;
  const adjust = (positionId, data) => server.registrarAjusteFarmacia({ ...scope, requestId: id('adjust'), data: { positionId, revision: pos(positionId).revision, kind: 'loss', from: 'available', quantity: 1, occurredOn: '2026-12-22', responsible: 'Farmácia', reason: 'Frasco quebrado', document: '', ...data } });
  const payload = (items, data, requestId) => ({ ...scope, requestId: requestId || id('count'), data: { occurredOn: '2026-12-22', responsible: 'Farmácia', checkedBy: '', unitId: '', note: '', ...data }, items });
  const count = (items, data) => server.registrarContagemFarmacia(payload(items, data));
  const sheet = () => ss.getSheetByName(server.farmaciaLedgerSheetName_(studyId));
  return { server, state, scope, product, entry, stock, pos, release, dispense, adjust, payload, count, sheet };
}
const saldo = (p) => [p.physical, p.available, p.pending || 0, p.blocked];

test('contagem grava o que confere e transforma cada divergência em ajuste justificado, numa escrita', () => {
  const f = fixture(), pr = f.product('quantity', 'Produto A');
  const a = f.entry(pr, {}), b = f.entry(pr, { lot: 'L2' });
  f.release(a, 6);
  assert.deepEqual(saldo(f.pos(a)), [10, 6, 4, 0]);
  const writes = f.sheet().writes;
  const result = f.count([
    { positionId: a, from: 'available', expected: 6, counted: 5, reason: 'Um frasco não localizado' },
    { positionId: a, from: 'pending', expected: 4, counted: 5, reason: 'Estava na caixa errada' },
    { positionId: b, from: 'pending', expected: 10, counted: 10, reason: '' }
  ]);
  assert.equal(result.number, 'CNT-2026-001'); assert.equal(result.divergences, 2);
  assert.equal(f.sheet().writes, writes + 1);
  assert.deepEqual(saldo(f.pos(a)), [10, 5, 5, 0]); assert.deepEqual(saldo(f.pos(b)), [10, 0, 10, 0]);
  const stock = f.stock();
  assert.equal(stock.counts.length, 1); assert.equal(stock.counts[0].data.items.length, 3); assert.equal(stock.counts[0].data.uncounted, 0);
  const adjustments = stock.movements.filter((item) => item.type === 'ADJUSTMENT');
  assert.deepEqual(Array.from(adjustments, (item) => [item.adjustmentDelta, item.data.reason, item.data.document, item.data.countId === result.id]),
    [[-1, 'Um frasco não localizado', 'CNT-2026-001', true], [1, 'Estava na caixa errada', 'CNT-2026-001', true]]);
  assert.equal(f.count([{ positionId: b, from: 'pending', expected: 10, counted: 10 }]).number, 'CNT-2026-002');
  assert.equal(f.stock().counts[1].data.uncounted, 2, 'as duas situações do outro lote ficaram sem contar');
});

test('repetição da contagem não duplica ajustes e outros dados são recusados', () => {
  const f = fixture(), a = f.entry(f.product('quantity', 'Produto A'), {});
  const item = { positionId: a, from: 'pending', expected: 10, counted: 9, reason: 'Falta' }, payload = f.payload([item], {}, 'count-repeat-00001');
  const first = f.server.registrarContagemFarmacia(payload), writes = f.sheet().writes;
  const again = f.server.registrarContagemFarmacia(payload);
  assert.equal(again.repeated, true); assert.equal(again.id, first.id); assert.equal(f.sheet().writes, writes);
  assert.equal(f.pos(a).physical, 9);
  assert.throws(() => f.server.registrarContagemFarmacia({ ...payload, items: [{ ...item, counted: 8 }] }), /outros dados/);
  assert.throws(() => f.server.registrarContagemFarmacia({ ...payload, items: [{ ...item, reason: 'Outra' }] }), /outros dados/);
});

test('contagem inválida não grava nada', () => {
  const f = fixture(), pr = f.product('quantity', 'Produto A'), a = f.entry(pr, {}), b = f.entry(pr, { lot: 'L2', locationRef: { unitId: 'U2', position: 'A' } });
  const ok = { positionId: a, from: 'pending', expected: 10, counted: 10 }, writes = f.sheet().writes;
  assert.throws(() => f.count([{ ...ok, counted: 9 }]), /justificativa/);
  assert.throws(() => f.count([{ ...ok, expected: 9, counted: 9 }]), /saldo mudou.*Produto A · lote L1/);
  assert.throws(() => f.count([ok, { positionId: b, from: 'pending', expected: 10, counted: 1.5, reason: 'x' }]), /Quantidade inválida/);
  assert.throws(() => f.count([ok, ok]), /mais de uma vez/);
  assert.throws(() => f.count([]), /de 1 a 400/);
  assert.throws(() => f.count([ok], { occurredOn: '2026-12-23' }), /futura/);
  assert.throws(() => f.count([ok], { occurredOn: '2026-11-30' }), /anterior à última operação/);
  assert.throws(() => f.count([ok], { responsible: '' }), /quem contou/);
  assert.throws(() => f.count([{ positionId: b, from: 'pending', expected: 10, counted: 10 }], { unitId: 'U1' }), /mudou de local/);
  f.state.access = 'operate';
  assert.throws(() => f.count([ok]), /permissão/);
  assert.equal(f.sheet().writes, writes);
});

test('data da contagem não antecede a última dispensação do lote', () => {
  const f = fixture(), a = f.entry(f.product('quantity', 'Produto A'), {});
  f.release(a, 10); f.dispense(a, 2, '2026-12-20');
  const item = { positionId: a, from: 'available', expected: 8, counted: 8 };
  assert.throws(() => f.count([item], { occurredOn: '2026-12-19' }), /20\/12\/2026/);
  assert.equal(f.count([item], { occurredOn: '2026-12-20' }).divergences, 0);
});

test('lote vencido é contado como bloqueado, inclusive o que aguardava avaliação', () => {
  const f = fixture(), a = f.entry(f.product('quantity', 'Produto A'), { expiry: '2026-12-31' });
  f.release(a, 6); f.state.today = '2027-01-10';
  f.count([{ positionId: a, from: 'blocked', expected: 10, counted: 9, reason: 'Falta' }], { occurredOn: '2026-12-31' });
  assert.deepEqual(saldo(f.pos(a)), [9, 0, 0, 9]);
});

test('kit dispensado não reaparece por recontagem; kit baixado como perda pode voltar', () => {
  const f = fixture(), pr = f.product('kit', 'Produto K'), a = f.entry(pr, { kit: 'K1', physical: 1 }), b = f.entry(pr, { kit: 'K2', physical: 1 });
  f.release(a, 1); f.release(b, 1); f.dispense(a, 1, '2026-12-20');
  assert.throws(() => f.adjust(a, { kind: 'recount', quantity: 1, reason: 'Achado' }), /kit não pode aumentar/);
  f.adjust(b, { kind: 'loss' }); assert.equal(f.pos(b).physical, 0);
  f.adjust(b, { kind: 'recount', quantity: 1, reason: 'Localizado' }); assert.deepEqual(saldo(f.pos(b)), [1, 1, 0, 0]);
  assert.throws(() => f.adjust(b, { kind: 'recount', quantity: 2 }), /kit não pode aumentar/);
});

test('retorno do participante pode diminuir, mas não aumentar, por recontagem', () => {
  const f = fixture(), a = f.entry(f.product('quantity', 'Produto A'), {});
  f.release(a, 10); const dispenseId = f.dispense(a, 5, '2026-12-20');
  const r = f.server.registrarCicloFarmacia({ ...f.scope, requestId: 'return-request-000001', data: { action: 'return', positionId: a, revision: f.pos(a).revision, dispenseId, quantity: 3, occurredOn: '2026-12-21', document: 'RET', reason: '', confirmed: true, locationRef: { unitId: 'U1', position: 'S' } } }).id;
  assert.throws(() => f.adjust(r, { kind: 'recount', from: 'blocked', quantity: 4 }), /Registre outro retorno/);
  f.adjust(r, { kind: 'recount', from: 'blocked', quantity: 2, reason: 'Contagem' });
  assert.equal(f.pos(r).physical, 2);
});

test('replay recusa contagem ou ajuste vinculado adulterado', () => {
  const f = fixture(), a = f.entry(f.product('quantity', 'Produto A'), {});
  f.count([{ positionId: a, from: 'pending', expected: 10, counted: 9, reason: 'Falta' }]);
  const rows = f.sheet().rows, last = rows[rows.length - 1], original = last[7];
  last[7] = JSON.stringify({ ...JSON.parse(original), quantity: 5 });
  assert.throws(() => f.stock(), /inconsistentes/);
  last[7] = original; assert.equal(f.pos(a).physical, 9);
  assert.throws(() => f.adjust(a, { kind: 'recount', from: 'pending', quantity: 8, countId: f.stock().counts[0].id }), /Use a contagem física/);
});

test('estoque Geral também aceita a contagem', () => {
  const f = fixture(COMMON), a = f.entry(f.product('quantity', 'Produto G'), { blocked: 2 });
  f.count([{ positionId: a, from: 'available', expected: 8, counted: 9, reason: 'Sobra' }, { positionId: a, from: 'blocked', expected: 2, counted: 2 }]);
  assert.deepEqual(saldo(f.pos(a)), [11, 9, 0, 2]);
});
