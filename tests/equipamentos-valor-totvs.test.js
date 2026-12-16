'use strict';

// Equipamentos: valor unitário (coluna acrescentada em 16/12/2026) e Código do Produto (TOTVS RM).
// Farmácia: o produto ganha o mesmo código, opcional e fora da identidade do produto.
const test = require('node:test');
const assert = require('node:assert/strict');
const { runFile, runFiles } = require('./helpers/load-app-script');
const { FakeSheet, FakeSpreadsheet } = require('./helpers/fake-spreadsheet');

const EQP = '🖥️ Equipamentos';

function setup(rows, headers) {
  const server = runFile('WebApp.gs', {
    Date,
    Utilities: { getUuid: () => 'novo-equipamento', formatDate: (d) => d.toISOString().slice(0, 10) },
    Session: { getScriptTimeZone: () => 'America/Sao_Paulo' }
  });
  const sheet = new FakeSheet(EQP, [headers || Array.from(server.EQUIPAMENTOS_HEADERS_), ...rows]);
  const ss = new FakeSpreadsheet({ [EQP]: sheet });
  server.SpreadsheetApp = { getActiveSpreadsheet: () => ss };
  server.getCodexSpreadsheet_ = () => ss;
  server.codexAssertCanWrite_ = () => {};
  server.codexAssertCanRead_ = () => ({ ok: true });
  server.codexWithDocumentLock_ = (name, action) => action();
  server.getUsuarioEmail = () => 'samya@ucs.br';
  server.getProjetosEquipamentos_ = () => [];
  server.getSolicitantesEquipamentos_ = () => [];
  server.getEstoqueConfig = () => ({});
  return { server, sheet };
}

function legacyRow(id, codigo) {
  return [id, new Date('2026-11-12T12:00:00Z'), 'SUNSCAPE-2', 'Sim', 'Não', '1316', 'Icon', '', codigo, 'Tablet', 1, 'D014244', 'Resp', 'Sala 1', '', '', 'CRIADO', 'autor@ucs.br'];
}

function payload(extra) {
  return Object.assign({ idEquipamentoRec: 'EQP-1', rowIndex: 2, projeto: 'SUNSCAPE-2', descricao: 'Tablet', codigoTotvs: '1.037.00167' }, extra || {});
}

test('valor unitário: aba antiga ganha a coluna e o cabeçalho na gravação; leitura devolve o número', () => {
  const headers = Array.from(runFile('WebApp.gs').EQUIPAMENTOS_HEADERS_).slice(0, 18);
  const { server, sheet } = setup([legacyRow('EQP-1', '')], headers);
  assert.equal(server.getEquipamentosFornecidos().equipamentos[0].valorUnitario, '', 'aba antiga lê sem a coluna');
  server.salvarEquipamentoFornecido(payload({ valorUnitario: '1.250,50' }));
  assert.equal(sheet.rows[0][18], 'Valor unitário');
  assert.equal(sheet.rows[1][18], 1250.5);
  assert.equal(sheet.rows[1][8], '1.037.00167');
  assert.equal(sheet.rows[1][16], 'CRIADO', 'autoria preservada');
  assert.equal(server.getEquipamentosFornecidos().equipamentos[0].valorUnitario, 1250.5);
});

test('valor unitário omitido (página antiga) preserva o gravado; vazio limpa; inválido não grava', () => {
  const row = legacyRow('EQP-1', '1.037.00167').concat([14.85]);
  const { server, sheet } = setup([row]);
  server.salvarEquipamentoFornecido(payload());
  assert.equal(sheet.rows[1][18], 14.85);
  const antes = JSON.stringify(sheet.rows);
  assert.throws(() => server.salvarEquipamentoFornecido(payload({ valorUnitario: 'abc' })), /valor unitário válido/);
  assert.throws(() => server.salvarEquipamentoFornecido(payload({ valorUnitario: '-1' })), /valor unitário válido/);
  assert.equal(JSON.stringify(sheet.rows), antes);
  server.salvarEquipamentoFornecido(payload({ valorUnitario: '' }));
  assert.equal(sheet.rows[1][18], '');
});

test('Código do Produto (TOTVS RM): exige o formato do RM só quando informado ou alterado', () => {
  const { server, sheet } = setup([legacyRow('EQP-1', 'TOTVS antigo')]);
  // Código legado em outro formato continua salvando enquanto não muda.
  server.salvarEquipamentoFornecido(payload({ codigoTotvs: 'TOTVS antigo', observacoes: 'ok' }));
  assert.equal(sheet.rows[1][8], 'TOTVS antigo');
  const antes = JSON.stringify(sheet.rows);
  for (const invalido of ['1.023.0001', '1.023.0013', '12.345.67890', '1.023.00013A']) {
    assert.throws(() => server.salvarEquipamentoFornecido(payload({ codigoTotvs: invalido })), /formato 1\.000\.00000/, invalido);
  }
  assert.equal(JSON.stringify(sheet.rows), antes, 'nada gravado');
  server.salvarEquipamentoFornecido(payload({ codigoTotvs: ' 1.023.00326 ' }));
  assert.equal(sheet.rows[1][8], '1.023.00326');
  // Os 9 dígitos sem pontos ou agrupados como milhar voltam ao formato do RM.
  server.salvarEquipamentoFornecido(payload({ codigoTotvs: '103.700.225' }));
  assert.equal(sheet.rows[1][8], '1.037.00225');
  server.salvarEquipamentoFornecido(payload({ codigoTotvs: '103700225' }));
  assert.equal(sheet.rows[1][8], '1.037.00225');
  server.salvarEquipamentoFornecido(payload({ codigoTotvs: '' }));
  assert.equal(sheet.rows[1][8], '');
});

test('leitura: código antigo com 9 dígitos agrupados como milhar aparece no formato do RM', () => {
  const { server } = setup([legacyRow('EQP-1', '103.700.225'), legacyRow('EQP-2', 103700225), legacyRow('EQP-3', 'TOTVS antigo')]);
  const lidos = Array.from(server.getEquipamentosFornecidos().equipamentos).map((e) => e.codigoTotvs).sort();
  assert.deepEqual(lidos, ['1.037.00225', '1.037.00225', 'TOTVS antigo']);
});

test('Farmácia: produto aceita o Código do Produto (TOTVS RM), valida o formato e a correção preserva o código omitido', () => {
  const server = runFiles(['WebApp.gs', 'FarmaciaEstoque.gs', 'FarmaciaCatalogActions.gs']);
  const base = { name: 'Caixa para descarte', presentation: 'Caixa amarela', category: 'material', unit: 'unidade', control: 'quantity', materialUse: 'site' };
  assert.equal(server.farmaciaProductData_(Object.assign({ totvsCode: ' 1.023.00013 ' }, base)).totvsCode, '1.023.00013');
  assert.equal(server.farmaciaProductData_(Object.assign({ totvsCode: '' }, base)).totvsCode, '');
  assert.equal('totvsCode' in server.farmaciaProductData_(base), false, 'produto antigo sem a chave continua válido');
  assert.equal(server.farmaciaProductData_(Object.assign({ totvsCode: '102300013' }, base)).totvsCode, '1.023.00013');
  assert.throws(() => server.farmaciaProductData_(Object.assign({ totvsCode: '1.023.0001' }, base)), /formato 1\.000\.00000/);
  assert.throws(() => server.farmaciaProductData_(Object.assign({ totvsCode: '12.345.67890' }, base)), /formato 1\.000\.00000/);
  assert.equal(server.farmaciaProductKey_(Object.assign({ totvsCode: '1.023.00013' }, base)), server.farmaciaProductKey_(base),
    'o código não muda a identidade do produto');

  const ledger = { records: [], positions: [], products: [{ id: 'FPR-1', data: server.farmaciaProductData_(Object.assign({ totvsCode: '1.023.00013' }, base)) }] };
  const edit = server.farmaciaCatalogActionData_('PRODUCT_EDIT', { entityId: 'FPR-1', revision: 'FPR-1', reason: 'Nome', data: Object.assign({}, base, { name: 'Caixa de descarte' }) });
  server.farmaciaApplyCatalogAction_(ledger, { id: 'FCA-1', type: 'PRODUCT_EDIT', data: edit });
  assert.equal(ledger.products[0].data.name, 'Caixa de descarte');
  assert.equal(ledger.products[0].data.totvsCode, '1.023.00013');
});
