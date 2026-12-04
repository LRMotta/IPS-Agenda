'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runFiles } = require('./helpers/load-app-script');
const { FakeSheet, FakeSpreadsheet } = require('./helpers/fake-spreadsheet');
const { fakeDocumentLock } = require('./helpers/fake-document-lock');

// Persiana de projetos por equipamento (03/12/2026): só o rótulo do projeto, para qualquer usuário do app.
function fixture() {
  const users = new FakeSheet('Users', [
    ['Email', 'Nome', 'Perfil', 'Ativo', 'Aniversário (MM-DD)', 'Formação', 'Registro no Conselho Profissional', 'Pode solicitar exames', 'Acesso à Farmácia', 'Estudos da Farmácia (JSON)', 'Acesso ao estoque comum da Farmácia', 'Escopo dos estudos da Farmácia'],
    ['farm@example.invalid', 'Farmácia', 'user', 'Sim', '', '', '', 'Sim', 'manage', '[{"studyId":"P1","restricted":true},{"studyId":"P2","restricted":true}]', 'manage', 'todos']
  ]);
  const app = new FakeSpreadsheet({ Users:users, Projetos:new FakeSheet('Projetos', [['ID', 'Nome', 'Código'], ['P1', 'Estudo A', 'A'], ['P2', 'Estudo B', 'B'], ['P3', 'Estudo C', 'C']]) });
  app.getId = () => 'principal-00000000000000001';
  const lock = fakeDocumentLock();
  const state = { uuid:0 };
  const server = runFiles(['WebApp.gs', 'FarmaciaEstoque.gs', 'FarmaciaLocais.gs', 'FarmaciaLocationActions.gs', 'MedicamentosNotasFiscais.gs', 'FarmaciaCatalogActions.gs', 'FarmaciaCiclo.gs'], {
    LockService:lock.LockService,
    PropertiesService:{ getScriptProperties:() => ({ getProperty:() => '' }) },
    SpreadsheetApp:{ openById:() => { throw new Error('Arquivo desconhecido'); } },
    Utilities:{ getUuid:() => 'uuid-' + (++state.uuid) }
  });
  server.getCodexSpreadsheet_ = () => app;
  server.codexGetActiveUserEmail_ = () => 'farm@example.invalid';
  server.codexWriteAuditLog_ = () => {};
  server.farmaciaToday_ = () => '2026-10-21';
  let request = 0;
  const unit = code => server.cadastrarLocalFarmacia({ requestId:'location-request-' + String(++request).padStart(4, '0'),
    data:{ code, type:'refrigerator', model:'Modelo', room:'Farmácia', min:2, max:8, sensor:'', status:'active', positions:['Prateleira 1', 'Prateleira 2'] } }).id;
  const product = (studyId, restricted, name) => server.cadastrarProdutoFarmacia({ studyId, restricted, requestId:'product-request-' + String(++request).padStart(4, '0'),
    data:{ name, presentation:'Frasco', category:'medicine', productCode:'', barcode:'', dosageForm:'', strength:'', route:'', unit:'frasco', control:'quantity',
      storage:{ min:2, max:8, instructions:'Refrigerar' }, supplySource:studyId === '@IPS_COMMON' ? 'site' : 'sponsor' } }).id;
  const inventory = (studyId, restricted, productId, unitId, lot, physical = 5) => server.registrarInventarioInicialFarmacia({ studyId, restricted,
    requestId:'initial-request-' + String(++request).padStart(4, '0'),
    data:{ productId, lot, expiry:'2027-12-31', location:'Catálogo', locationRef:{ unitId, position:'Prateleira 1' }, kit:'', physical, blocked:0, countedOn:'2026-10-21', confirmed:true, note:'Contagem' } });
  return { server, app, users, unit, product, inventory };
}

test('persiana traz só os projetos de cada equipamento, une as classes e não expõe lote, quantidade ou classe', () => {
  const f = fixture();
  const rb04 = f.unit('IPS RB-04'), rb05 = f.unit('IPS RB-05'), vazio = f.unit('IPS FR-07');
  f.inventory('P2', false, f.product('P2', false, 'Produto B'), rb04, 'LOTE-B1');
  f.inventory('P1', true, f.product('P1', true, 'Produto restrito'), rb04, 'LOTE-SEGREDO', 7);
  f.inventory('P1', false, f.product('P1', false, 'Produto aberto'), rb04, 'LOTE-A1');
  f.inventory('@IPS_COMMON', false, f.product('@IPS_COMMON', false, 'Soro'), rb04, 'LOTE-G1');
  f.inventory('P1', true, f.product('P1', true, 'Outro restrito'), rb05, 'LOTE-SEGREDO-2');
  // Usuário sem nenhuma concessão da Farmácia vê o mesmo que vê o catálogo.
  f.users.rows[1][2] = 'readonly'; f.users.rows[1][8] = 'none'; f.users.rows[1][9] = '[]'; f.users.rows[1][10] = 'none'; f.users.rows[1][11] = '';
  const writes = f.app.getSheets().map(sheet => sheet.writes);
  const result = f.server.getFarmaciaProjetosPorEquipamento();
  assert.deepEqual(JSON.parse(JSON.stringify(result.units[rb04])), [
    { id:'P1', label:'Estudo A', common:false }, { id:'P2', label:'Estudo B', common:false }, { id:'@IPS_COMMON', label:'Geral', common:true }]);
  assert.deepEqual(JSON.parse(JSON.stringify(result.units[rb05])), [{ id:'P1', label:'Estudo A', common:false }]);
  assert.equal(Object.hasOwn(result.units, vazio), false);
  assert.equal(result.incomplete, false);
  const json = JSON.stringify(result);
  for (const secret of ['LOTE', 'Produto', 'Prateleira', 'restricted', '"7"', 'Soro']) assert.equal(json.includes(secret), false, secret);
  assert.deepEqual(f.app.getSheets().map(sheet => sheet.writes), writes);
  f.users.rows[1][3] = 'Não';
  assert.throws(() => f.server.getFarmaciaProjetosPorEquipamento(), /inativo/);
});

test('saldo zerado sai da persiana, entrada antiga sem referência usa o rótulo e estoque ilegível avisa sem derrubar os demais', () => {
  const f = fixture();
  const rb04 = f.unit('IPS RB-04'), rb40 = f.unit('IPS RB-40');
  f.inventory('P1', false, f.product('P1', false, 'Produto A'), rb04, 'L1', 3);
  // Entrada antiga só com o texto da localização, gravado pelo servidor como "código → posição".
  const p2 = f.app.getSheetByName(f.server.farmaciaLedgerSheetName_('P1'));
  const legacy = f.server.farmaciaParseLedgerRows_({ studyId:'P1', restricted:false }, null, p2.rows).positions[0];
  assert.equal(legacy.location, 'IPS RB-04 → Prateleira 1');
  const productB = f.product('P2', false, 'Produto B');
  f.inventory('P2', false, productB, rb04, 'L2', 3);
  const ledgerB = f.app.getSheetByName(f.server.farmaciaLedgerSheetName_('P2'));
  const row = ledgerB.rows[ledgerB.rows.length - 1];
  const data = JSON.parse(row[7]); data.location = 'IPS RB-40 → Prateleira 2'; delete data.locationRef; row[7] = JSON.stringify(data);
  let result = f.server.getFarmaciaProjetosPorEquipamento();
  assert.deepEqual([...result.units[rb04].map(item => item.id)], ['P1']);
  assert.deepEqual([...result.units[rb40].map(item => item.id)], ['P2']);
  // Ledger inconsistente: os demais continuam e a resposta indica lista incompleta.
  ledgerB.rows.push(['FIN-x', 'INITIAL', JSON.stringify('P2'), false, 'request-invalida-000', 'x', 'y', '{}']);
  result = f.server.getFarmaciaProjetosPorEquipamento();
  assert.equal(result.incomplete, true);
  assert.deepEqual([...result.units[rb04].map(item => item.id)], ['P1']);
  assert.equal(Object.hasOwn(result.units, rb40), false);
  // Sem saldo físico, o projeto não aparece.
  const ledgerA = f.app.getSheetByName(f.server.farmaciaLedgerSheetName_('P1'));
  const entrada = JSON.parse(ledgerA.rows[ledgerA.rows.length - 1][7]);
  assert.equal(entrada.physical, 3);
  f.server.farmaciaParseLedgerRows_ = (original => (context, sheet, rows) => {
    const ledger = original(context, sheet, rows); ledger.positions.forEach(position => { position.physical = 0; }); return ledger;
  })(f.server.farmaciaParseLedgerRows_);
  assert.equal(Object.keys(f.server.getFarmaciaProjetosPorEquipamento().units).length, 0);
});

test('lê todos os ledgers numa única chamada em lote quando o serviço avançado existe', () => {
  const f = fixture();
  const rb04 = f.unit('IPS RB-04');
  f.inventory('P1', false, f.product('P1', false, 'Produto A'), rb04, 'L1');
  f.inventory('P2', false, f.product('P2', false, 'Produto B'), rb04, 'L2');
  const calls = [];
  f.server.Sheets = { Spreadsheets:{ Values:{ batchGet:(id, options) => {
    calls.push(options.ranges);
    return { valueRanges:options.ranges.map(range => ({ values:f.app.getSheetByName(range.split('!')[0].slice(1, -1)).rows.map(r => r.slice()) })) };
  } } } };
  f.app.getSheets().forEach(sheet => { sheet.getDataRange = () => { throw new Error('leitura aba a aba'); }; });
  const result = f.server.getFarmaciaProjetosPorEquipamento();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].length, 2);
  assert.deepEqual([...result.units[rb04].map(item => item.id)], ['P1', 'P2']);
});
