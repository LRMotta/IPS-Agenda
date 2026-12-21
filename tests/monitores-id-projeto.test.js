'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runFiles } = require('./helpers/load-app-script');
const { FakeSheet, FakeSpreadsheet } = require('./helpers/fake-spreadsheet');

// Vínculo estável Monitores × Projetos e contatos do estudo na Farmácia (21/12/2026).
const plain = (value) => JSON.parse(JSON.stringify(value));
const BASE = ['ID', 'Nome', 'E-mail', 'Telefone', 'Projeto_1', 'Projeto_1 Unblinded?', 'Projeto_2', 'Projeto_2 Unblinded?', 'Projeto_3', 'Projeto_3 Unblinded?', 'Projeto_4', 'Projeto_4 Unblinded?'];
const IDS = ['ID_Projeto_1', 'ID_Projeto_2', 'ID_Projeto_3', 'ID_Projeto_4'];
const PROJECTS = [['PROJ-A', 'ALFA', 'COD-A'], ['PROJ-B', 'BETA', 'COD-B'], ['PROJ-C', 'GAMA', 'COD-C1'], ['PROJ-D', 'GAMA', 'COD-C2']];
const monitor = (id, nome, slots = [], ids = []) => {
  const row = [id, nome, nome.toLowerCase() + '@example.invalid', '54999990000'];
  for (let i = 0; i < 4; i++) row.push(...(slots[i] || ['', '']));
  return ids.length ? row.concat([0, 1, 2, 3].map((i) => ids[i] || '')) : row;
};

function fixture(rows, { header = BASE, projects = PROJECTS, role = 'user', scope = 'todos', grants = [] } = {}) {
  const monitors = new FakeSheet('Monitores', [header.slice(), ...rows]);
  monitors.getSheetId = () => 1;
  monitors.getMaxColumns = () => monitors.maxColumns;
  monitors.insertColumnsAfter = (after, count) => { monitors.maxColumns = after + count; };
  const catalog = new FakeSheet('Projetos', [['ID', 'Nome', 'Código'], ...projects]);
  const users = new FakeSheet('Users', [
    ['Email', 'Nome', 'Perfil', 'Ativo', 'Aniversário (MM-DD)', 'Formação', 'Registro no Conselho Profissional', 'Pode solicitar exames', 'Acesso à Farmácia', 'Estudos da Farmácia (JSON)', 'Acesso ao estoque comum da Farmácia', 'Escopo dos estudos da Farmácia'],
    ['teste@example.invalid', 'Teste', role, 'Sim', '', '', '', 'Sim', 'manage', JSON.stringify(grants), 'manage', scope]]);
  const ss = new FakeSpreadsheet({ Monitores: monitors, Projetos: catalog, Users: users });
  const server = runFiles(['WebApp.gs', 'FarmaciaEstoque.gs', 'FarmaciaContatos.gs'], { SpreadsheetApp: { getActiveSpreadsheet: () => ss } });
  server.codexGetActiveUserEmail_ = () => 'teste@example.invalid';
  server.codexWriteAuditLog_ = () => {};
  server.codexWithDocumentLock_ = (_label, fn) => fn();
  server.clearCodexRuntimeCaches_ = () => { server.CODEX_SHEET_DATA_CACHE_ = {}; };
  return { server, monitors, catalog, users };
}

test('salvar grava rótulo e ID_Projeto_1..4 depois da última coluna ocupada, sem tocar nas demais', () => {
  const extra = monitor('MON-1', 'Ana', [['ALFA', 'Não']]).concat(['anotação', '', 'sem cabeçalho']);
  const { server, monitors } = fixture([extra], { header: BASE.concat(['Observações']) });
  server.salvarDadosMonitor({ id: 'MON-1', nome: 'Ana', projeto1: 'ALFA', idProjeto1: 'PROJ-A', unblinded1: 'Sim', projeto2: 'BETA', idProjeto2: 'PROJ-B' });
  assert.deepEqual(monitors.rows[0].slice(0, 13), BASE.concat(['Observações']));
  assert.deepEqual(monitors.rows[0].slice(15), IDS);
  assert.deepEqual(plain(monitors.rows[1]), ['MON-1', 'Ana', 'ana@example.invalid', '54999990000', 'ALFA', 'Sim', 'BETA', 'Não', '', '', '', '', 'anotação', '', 'sem cabeçalho', 'PROJ-A', 'PROJ-B', '', '']);
  // Cadastro novo reaproveita os cabeçalhos já criados.
  server.salvarDadosMonitor({ nome: 'Bia', projeto1: 'GAMA', idProjeto1: 'PROJ-D' });
  assert.equal(monitors.rows[0].length, 19);
  assert.deepEqual(plain(monitors.rows[2].slice(4, 6).concat(monitors.rows[2].slice(12))), ['GAMA', 'Não', '', '', '', 'PROJ-D', '', '', '']);
});

test('planilha sem colunas extras recebe os IDs em M:P, mesmo com a grade no limite', () => {
  const { server, monitors } = fixture([]);
  assert.equal(monitors.getMaxColumns(), 12);
  server.salvarDadosMonitor({ nome: 'Ana', projeto1: 'COD-B' });
  assert.deepEqual(monitors.rows[0].slice(12), IDS);
  assert.deepEqual(plain([monitors.rows[1][4], monitors.rows[1][12]]), ['BETA', 'PROJ-B'], 'código exato e único também identifica o projeto');
});

test('vínculo ambíguo ou inválido e cabeçalho repetido são recusados antes de qualquer escrita', () => {
  const cases = [
    [{ projeto1: 'GAMA' }, /não corresponde a um único projeto/], [{ projeto1: 'alfa' }, /não corresponde a um único projeto/],
    [{ projeto1: 'ALFA 2' }, /não corresponde a um único projeto/], [{ projeto1: 'ALFA', idProjeto1: 'PROJ-X' }, /não está disponível/],
    [{ projeto1: 'BETA', idProjeto1: 'PROJ-A' }, /projetos diferentes/], [{ projeto1: 'ALFA', projeto2: 'COD-A' }, /mais de uma vez/], [{}, /ao menos um projeto/]
  ];
  for (const [payload, message] of cases) {
    const { server, monitors } = fixture([]);
    assert.throws(() => server.salvarDadosMonitor({ nome: 'Ana', ...payload }), message, JSON.stringify(payload));
    assert.equal(monitors.writes, 0); assert.equal(monitors.rows.length, 1);
  }
  const repeated = fixture([], { projects: PROJECTS.concat([['PROJ-A', 'OUTRO', '']]) });
  assert.throws(() => repeated.server.salvarDadosMonitor({ nome: 'Ana', projeto1: 'ALFA', idProjeto1: 'PROJ-A' }), /não está disponível/);
  for (const header of [BASE.concat(IDS, ['ID_Projeto_2']), ['ID', 'ID_Projeto_1'].concat(BASE.slice(2))]) {
    const { server, monitors } = fixture([], { header });
    assert.throws(() => server.salvarDadosMonitor({ nome: 'Ana', projeto1: 'ALFA' }), /repetida ou fora do lugar/);
    assert.equal(monitors.writes, 0); assert.equal(monitors.rows.length, 1);
  }
  const readonly = fixture([], { role: 'readonly' });
  assert.throws(() => readonly.server.salvarDadosMonitor({ nome: 'Ana', projeto1: 'ALFA' }), /somente leitura/);
  assert.equal(readonly.monitors.rows.length, 1);
});

test('edição: campo omitido preserva; vínculo legado sem solução não trava os outros dados', () => {
  const { server, monitors } = fixture([
    monitor('MON-1', 'Ana', [['ALFA ANTIGO', 'Sim'], ['BETA', 'Não']], ['PROJ-A', 'PROJ-B']),
    monitor('MON-2', 'Bia', [['GAMA', 'Sim']])
  ], { header: BASE.concat(IDS) });
  server.salvarDadosMonitor({ id: 'MON-1', telefone: '54888880000' });
  assert.deepEqual(plain(monitors.rows[1]), ['MON-1', 'Ana', 'ana@example.invalid', '54888880000', 'ALFA ANTIGO', 'Sim', 'BETA', 'Não', '', '', '', '', 'PROJ-A', 'PROJ-B', '', '']);
  // Cliente sem o campo novo devolve o rótulo antigo: o ID salvo continua e o nome é atualizado.
  server.salvarDadosMonitor({ id: 'MON-1', nome: 'Ana', projeto1: 'ALFA ANTIGO', projeto2: '' });
  assert.deepEqual(plain(monitors.rows[1].slice(4, 16)), ['ALFA', 'Sim', '', '', '', '', '', '', 'PROJ-A', '', '', '']);
  server.salvarDadosMonitor({ id: 'MON-2', nome: 'Bia', email: 'nova@example.invalid', projeto1: 'GAMA', idProjeto1: '', unblinded1: 'Sim' });
  assert.deepEqual(plain([monitors.rows[2][2], monitors.rows[2][4], monitors.rows[2][12]]), ['nova@example.invalid', 'GAMA', '']);
  // Escolher um dos projetos homônimos na lista resolve o vínculo.
  server.salvarDadosMonitor({ id: 'MON-2', projeto1: 'GAMA', idProjeto1: 'PROJ-C' });
  assert.deepEqual(plain([monitors.rows[2][4], monitors.rows[2][5], monitors.rows[2][12]]), ['GAMA', 'Não', 'PROJ-C'], 'outro projeto não herda o Unblinded');
  assert.throws(() => server.salvarDadosMonitor({ id: 'MON-1', nome: ' ' }), /Informe o nome/);
  assert.throws(() => server.salvarDadosMonitor({ id: 'MON-9', nome: 'X', projeto1: 'ALFA' }), /não encontrado/);
});

test('leitura: contrato de getMonitores preservado, ID acima do rótulo e nenhuma mudança de schema', () => {
  const { server, monitors } = fixture([
    monitor('MON-1', 'Ana', [['NOME ANTIGO', 'Não']], ['PROJ-A']), monitor('MON-2', 'Bia', [['COD-B', 'Sim'], ['GAMA', 'Não'], ['beta', 'Não']]),
    monitor('MON-3', 'Caio', [['BETA', 'Não']], ['PROJ-REMOVIDO'])
  ], { header: BASE.concat(IDS) });
  const before = plain(monitors.rows), first = plain(server.getMonitores()[0]);
  assert.equal(first.projeto1, 'NOME ANTIGO');
  assert.deepEqual(first.projetos, ['NOME ANTIGO']);
  assert.deepEqual(first.projetosDetalhes, [{ projeto: 'NOME ANTIGO', unblinded: 'Não' }]);
  assert.deepEqual([first.idProjeto1, first.idProjeto2], ['PROJ-A', '']);
  const boot = plain(server.getCadastrosBootstrapData('monitores'));
  assert.deepEqual(boot.data.map((m) => m.vinculos.map((v) => [v.projeto, v.idProjeto, v.naoResolvido])), [
    [['ALFA', 'PROJ-A', false]], [['BETA', 'PROJ-B', false], ['GAMA', '', true], ['beta', '', true]], [['BETA', 'PROJ-REMOVIDO', true]]]);
  assert.deepEqual(boot.projetos.map((p) => p.id), ['PROJ-A', 'PROJ-B', 'PROJ-C', 'PROJ-D'], 'homônimos aparecem separados');
  assert.deepEqual(plain(monitors.rows), before);
  // Aba ainda sem as colunas novas: ler não as cria.
  const legacy = fixture([monitor('MON-1', 'Ana', [['ALFA', 'Não']])]);
  assert.equal(legacy.server.getMonitores()[0].idProjeto1, '');
  legacy.server.getCadastrosBootstrapData('monitores'); legacy.server.getFarmaciaContatosEstudo('PROJ-A', false);
  assert.equal(legacy.monitors.writes, 0); assert.equal(legacy.monitors.maxColumns, 12); assert.deepEqual(legacy.monitors.rows[0], BASE);
});

test('Farmácia: contatos por ID ou rótulo exato e único; ambíguo só é contado', () => {
  const { server, monitors } = fixture([
    monitor('MON-1', 'Ana', [['NOME ANTIGO', 'Não'], ['BETA', 'Sim']], ['PROJ-A', 'PROJ-B']),
    monitor('MON-2', 'Bia', [['COD-A', 'Sim']]), monitor('MON-3', 'Caio', [['ALFA', 'Não']], ['PROJ-B']),
    monitor('MON-4', 'Duda', [['GAMA', 'Não']]), monitor('MON-5', 'Eva', [['Alfa 2', 'Não']])
  ], { header: BASE.concat(IDS) });
  const contacts = (id) => plain(server.getFarmaciaContatosEstudo(id, false));
  assert.deepEqual(contacts('PROJ-A'), { studyId: 'PROJ-A', restricted: false, unresolved: 0, canRegister: true, monitors: [
    { name: 'Ana', email: 'ana@example.invalid', phone: '54999990000', unblinded: false },
    { name: 'Bia', email: 'bia@example.invalid', phone: '54999990000', unblinded: true }] });
  assert.deepEqual(contacts('PROJ-B').monitors.map((m) => m.name), ['Ana', 'Caio']);
  for (const id of ['PROJ-C', 'PROJ-D']) assert.deepEqual([contacts(id).monitors, contacts(id).unresolved], [[], 1]);
  assert.equal(monitors.writes, 0);
  const none = fixture([]);
  assert.deepEqual(plain(none.server.getFarmaciaContatosEstudo('PROJ-A', false).monitors), []);
  assert.equal(fixture([], { role: 'readonly' }).server.getFarmaciaContatosEstudo('PROJ-A', false).canRegister, false);
});

test('Farmácia: contatos exigem estudo e classe autorizados antes de ler Monitores', () => {
  const rows = [monitor('MON-1', 'Ana', [['ALFA', 'Sim']])];
  const f = fixture(rows, { role: 'admin', grants: [{ studyId: 'PROJ-B', restricted: true }] });
  let reads = 0; const read = f.server.getMonitoresDados_; f.server.getMonitoresDados_ = () => { reads++; return read(); };
  // Ter um monitor Unblinded, ou ser Admin, não abre a classe restrita.
  assert.throws(() => f.server.getFarmaciaContatosEstudo('PROJ-A', true), /não autorizado/);
  for (const id of ['', '*', 'PROJ-X', undefined]) assert.throws(() => f.server.getFarmaciaContatosEstudo(id, false));
  assert.throws(() => f.server.getFarmaciaContatosEstudo('PROJ-A'), /classe de acesso/);
  assert.throws(() => f.server.getFarmaciaContatosEstudo('@IPS_COMMON', false), /estoque Geral não tem/);
  f.users.rows[1][11] = '';
  assert.throws(() => f.server.getFarmaciaContatosEstudo('PROJ-A', false), /permissão/);
  assert.equal(reads, 0);
  f.users.rows[1][11] = 'todos';
  assert.deepEqual(plain(f.server.getFarmaciaContatosEstudo('PROJ-B', true)), { studyId: 'PROJ-B', restricted: true, monitors: [], unresolved: 0, canRegister: true });
  // A resposta comum não informa que existe classe restrita nem os outros estudos do monitor.
  assert.deepEqual(Object.keys(f.server.getFarmaciaContatosEstudo('PROJ-A', false)).sort(), ['canRegister', 'monitors', 'restricted', 'studyId', 'unresolved']);
});
