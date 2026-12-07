'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readProjectFile } = require('./helpers/load-app-script');
const { FakeSheet, FakeSpreadsheet } = require('./helpers/fake-spreadsheet');
const { withParticipantContactDefaults } = require('./helpers/participant-contact-defaults');

function between(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, startMarker);
  assert.notEqual(end, -1, endMarker);
  return source.slice(start, end);
}

function cadastroContext(spreadsheet, projectOptions, courierRows) {
  const web = readProjectFile('WebApp.gs');
  const source = readProjectFile('CadastroRules.gs') + '\n' +
    readProjectFile('BrazilLocations.gs') + '\n' +
    between(web, 'function participanteCampoKey_', 'function salvarDadosParticipante(') + '\n' +
    between(web, 'function soaNormalizarBaseCalculo_', 'function soaNormalizarPapelCronograma_') + '\n' +
    between(web, 'var PROJETO_COURIER_FIELDS_', 'function excluirProjeto(') + '\n' +
    between(web, 'function participanteReferenciaCadastro_(', 'function corrigirMatrizIdadeParticipantes(');
  const counters = { cache: 0, transportCache: 0, uuid: 0, performance: [] };
  const context = vm.createContext({
    SpreadsheetApp: { getActiveSpreadsheet: () => spreadsheet, flush: () => {} },
    codexAssertCanWrite_: () => ({ ok: true }),
    codexAuthorizeWebAppRequest_: () => ({ ok: true }),
    codexWithDocumentLock_: (_name, callback) => callback(),
    codexLogPerformance_: (...args) => { counters.performance.push(args); },
    clearTransporteOptionsCache_: () => { counters.transportCache++; },
    clearCodexRuntimeCaches_: () => { counters.cache++; },
    getProjetosParticipantesOptions_: () => projectOptions || [],
    getAgendaCourierRows_: () => courierRows || [
      { id: 'COU-1', nome: 'Courier 1', disponivelProjetos: true },
      { id: 'COU-MARKEN', nome: 'Marken', disponivelProjetos: true },
      { id: 'COU-DHL', nome: 'DHL', disponivelProjetos: true }
    ],
    getAgendaTemperaturas_: () => ['Ambiente', 'Refrigerado', 'Congelado'],
    normText_: (value) => String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim(),
    Utilities: {
      getUuid: () => '00000000-0000-4000-8000-' + String(++counters.uuid).padStart(12, '0')
    },
    Date
  });
  vm.runInContext(source, context);
  withParticipantContactDefaults(context, () => spreadsheet.getSheetByName('Participantes'));
  return { context, counters };
}

function courierContext(sheet) {
  const web = readProjectFile('WebApp.gs');
  const source = between(web, 'var COURIER_HEADERS_', 'function codexSanitizeCourierHtml_');
  const context = vm.createContext({
    codexAssertCanWrite_: () => ({ ok: true }),
    codexWithDocumentLock_: (_name, callback) => callback(),
    codexSanitizeCourierHtml_: (value) => String(value || ''),
    limparCacheCourier_: () => {},
    normText_: (value) => String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim(),
    Session: { getScriptTimeZone: () => 'America/Sao_Paulo' },
    Utilities: { formatDate: () => '20260819120000' },
    Date,
    Math
  });
  vm.runInContext(source, context);
  context.getCourierSheet_ = () => sheet;
  return context;
}

const validProject = {
  nomeAbreviado: 'Novo Estudo', codigo: 'NOV-01', fase: 'III', status: 'Ativo',
  especialidade: 'Oncologia', investigador: 'Investigador Teste'
};

test('fluxo completo cria e atualiza projeto em planilha simulada', () => {
  const sheet = new FakeSheet('Projetos', [
    ['ID', 'Nome', 'Codigo', 'Especialidade', 'Fase', 'Investigador'],
    ['PROJ-1', 'Estudo Existente', 'EX-01', 'Cardiologia', 'II', 'Investigador A']
  ]);
  const { context, counters } = cadastroContext(new FakeSpreadsheet({ Projetos: sheet }));

  assert.equal(context.salvarDadosProjeto(validProject), 'Projeto cadastrado com sucesso!');
  assert.equal(sheet.rows.length, 3);
  assert.match(String(sheet.rows[2][0]), /^PROJ-/);
  const createdId = sheet.rows[2][0];
  assert.equal(counters.transportCache, 1);

  assert.equal(context.salvarDadosProjeto(Object.assign({}, validProject, { id: createdId, fase: 'IV' })), 'Projeto atualizado com sucesso!');
  assert.equal(sheet.rows[2][4], 'IV');
  assert.equal(counters.transportCache, 2);
});

test('duplicidade de projeto interrompe o fluxo antes de qualquer escrita', () => {
  const sheet = new FakeSheet('Projetos', [
    ['ID', 'Nome', 'Codigo'],
    ['PROJ-1', 'Novo Estudo', 'EX-01']
  ]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Projetos: sheet }));
  assert.throws(() => context.salvarDadosProjeto(validProject), /nome abreviado/);
  assert.equal(sheet.writes, 0);
  assert.equal(sheet.rows.length, 2);
});

test('edicao de projeto normaliza o ID sem criar outro registro, inclusive zero numerico', () => {
  for (const id of ['PROJ-1', 0]) {
    const sheet = new FakeSheet('Projetos', [
      ['ID', 'Nome', 'Codigo', 'Especialidade', 'Fase', 'Investigador'],
      [id, 'Novo Estudo', 'NOV-01', 'Oncologia', 'III', 'Investigador Teste']
    ]);
    const { context } = cadastroContext(new FakeSpreadsheet({ Projetos: sheet }));
    assert.equal(context.salvarDadosProjeto({ ...validProject, id: ' ' + id + ' ', fase: 'IV' }), 'Projeto atualizado com sucesso!');
    assert.equal(sheet.rows.length, 2);
    assert.equal(sheet.rows[1][0], id);
    assert.equal(sheet.rows[1][4], 'IV');
  }
});

test('edicao de participante normaliza o ID sem criar outra participacao, inclusive zero numerico', () => {
  for (const id of ['CAD-1', 0]) {
    const sheet = new FakeSheet('Participantes', [
      ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status', 'Telefone', 'CPF', 'Obs', 'ID Pessoa'],
      [id, 'Pessoa A', '', '', 'P-1', 'Novo Estudo', '', '', 'Ativo', '', '', '', 'PES-A']
    ]);
    const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: sheet }), [{ nome: 'Novo Estudo' }]);
    assert.equal(context.salvarDadosParticipante({
      id: ' ' + id + ' ', sexoNascimento: 'Não informado', nome: 'Pessoa A', idParticipante: 'P-1', projeto: 'Novo Estudo', status: 'Ativo', telefone: '555-0100'
    }), 'Participante atualizado com sucesso');
    assert.equal(sheet.rows.length, 2);
    assert.equal(String(sheet.rows[1][0]), String(id));
    assert.equal(sheet.rows[1][9], '555-0100');
  }
});

test('CPF associado a mais de um ID Pessoa bloqueia confirmacao antes de qualquer escrita', () => {
  const sheet = new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status', 'Telefone', 'CPF', 'Obs', 'ID Pessoa'],
    [1, 'Pessoa A', '', '', 'P-1', 'Estudo A', '', '', 'Falha de Triagem', '', '52998224725', '', 'PES-A'],
    [2, 'Pessoa A', '', '', 'P-2', 'Estudo B', '', '', 'Falha de Triagem', '', '52998224725', '', 'PES-B']
  ]);
  const before = JSON.stringify(sheet.rows);
  const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: sheet }), [{ nome: 'Estudo C' }]);
  const data = { sexoNascimento: 'Não informado', nome: 'Pessoa A', idParticipante: 'P-3', projeto: 'Estudo C', status: 'Ativo', cpf: '52998224725' };
  const preview = context.salvarDadosParticipante(data);
  assert.equal(preview.requiresNameConfirmation, true);
  assert.throws(() => context.salvarDadosParticipante({
    ...data, confirmarNomeDuplicado: true, vincularPessoaCadastroId: preview.existing.id
  }), /mais de um ID Pessoa/);
  assert.equal(sheet.writes, 0);
  assert.equal(JSON.stringify(sheet.rows), before);
});

test('nova participacao reutiliza cadastro e ID Pessoa numericos zero na confirmacao e no fluxo direto', () => {
  for (const direct of [false, true]) {
    const sheet = new FakeSheet('Participantes', [
      ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status', 'Telefone', 'CPF', 'Obs', 'ID Pessoa'],
      [0, 'Pessoa A', '', '', 'P-1', 'Estudo A', '', '', 'Falha de Triagem', '', '52998224725', '', 0]
    ]);
    const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: sheet }), [{ nome: 'Estudo B' }]);
    const data = { sexoNascimento: 'Não informado', nome: 'Pessoa A', idParticipante: 'P-2', projeto: 'Estudo B', status: 'Ativo', cpf: '52998224725' };
    if (!direct) {
      const preview = context.salvarDadosParticipante(data);
      assert.equal(preview.existing.id, '0');
      assert.equal(preview.existing.idPessoa, '0');
      assert.equal(sheet.writes, 0);
    }
    assert.equal(context.salvarDadosParticipante({
      ...data, confirmarNomeDuplicado: true, vincularPessoaCadastroId: 0, novaParticipacaoDireta: direct
    }), 'Participante cadastrado com sucesso');
    assert.equal(sheet.rows.length, 3);
    assert.equal(sheet.rows[1][0], 0);
    assert.equal(sheet.rows[1][12], 0);
    assert.equal(sheet.rows[2][12], '0');
  }
});

test('protecao de eventos e exclusao usam ID cadastral mesmo com dados historicos divergentes', () => {
  for (const linked of [true, false]) {
    const sheet = new FakeSheet('Participantes', [
      ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto'],
      [0, 'Pessoa A', '', '', 'P-1', 'Estudo A']
    ]);
    const agenda = new FakeSheet('Agenda', [
      ['Participante', 'ID Participante', 'Projeto', 'ID Cadastro Participante'],
      linked ? ['Nome antigo', 'P-9', 'Estudo antigo', '0'] : ['Pessoa A', 'P-1', 'Estudo A', 'OUTRO']
    ]);
    const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: sheet, Agenda: agenda }));
    vm.runInContext(between(readProjectFile('WebApp.gs'), 'function excluirParticipante(', '// ════════════════════════════════\n//  MONITORES'), context);
    context.getAgendaSheet_ = () => agenda;
    context.getAgendaSheetForRead_ = () => agenda;
    context.AGENDA_CFG = { idx: { participante: 0, idParticipante: 1, projeto: 2, participanteCadastroId: 3 }, lastCol: 4 };
    const reference = context.participanteReferenciaCadastro_(sheet.rows[1]);
    assert.equal(reference.idCadastro, '0');
    assert.equal(context.participantePossuiEventoAgenda_(reference), linked);
    if (linked) {
      assert.throws(() => context.excluirParticipante(0), /existe pelo menos um evento/);
      assert.equal(sheet.rows.length, 2);
      assert.equal(sheet.writes, 0);
    } else {
      assert.equal(context.excluirParticipante(0), 'Participante excluído');
      assert.equal(sheet.rows.length, 1);
    }
  }
});

test('fluxo completo cria e atualiza participante vinculado', () => {
  const sheet = new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status', 'Telefone', 'CPF', 'Obs'],
    [4, 'Pessoa Existente', '', '', 'P-004', 'Novo Estudo', '', '', 'Ativo', '', '', '']
  ]);
  const options = [{ nome: 'Novo Estudo', codigo: 'NOV-01' }];
  const { context, counters } = cadastroContext(new FakeSpreadsheet({ Participantes: sheet }), options);
  const participant = {
    sexoNascimento: 'Não informado', nome: 'Pessoa Nova', dataNascimento: '1990-05-10', idParticipante: 'P-005',
    projeto: 'Novo Estudo', status: 'Ativo', cpf: '52998224725'
  };

  assert.equal(context.salvarDadosParticipante(participant), 'Participante cadastrado com sucesso');
  assert.equal(sheet.rows[2][0], 5);
  assert.equal(sheet.rows[2][5], 'Novo Estudo');
  assert.deepEqual(counters.performance.map(entry => entry[1]), [
    'lock_wait', 'read_participants', 'validate_prepare', 'write_row', 'audit', 'cache_invalidate', 'persist_and_sync', 'total'
  ]);
  assert.match(sheet.rows[2][sheet.rows[0].indexOf('ID Pessoa')], /^PES-[A-F0-9]{20}$/);
  assert.equal(counters.cache, 1);

  assert.equal(context.salvarDadosParticipante(Object.assign({}, participant, { id: 5, telefone: '555-0100' })), 'Participante atualizado com sucesso');
  assert.equal(sheet.rows[2][9], '555-0100');
  assert.equal(counters.cache, 2);
});

test('edicao sem mudar identidade do participante nao varre referencias externas', () => {
  const participants = new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status', 'Telefone', 'CPF', 'Obs'],
    [5, 'Pessoa A', '', '', 'P-005', 'Novo Estudo', '', '', 'Ativo', '', '', '']
  ]);
  const agenda = new FakeSheet('Agenda', [
    ['Participante', 'ID Participante', 'Projeto', 'ID Cadastro Participante'],
    ['Pessoa A', 'P-005', 'Novo Estudo', 5]
  ]);
  const spreadsheet = new FakeSpreadsheet({ Participantes: participants, Agenda: agenda });
  const { context } = cadastroContext(spreadsheet, [{ nome: 'Novo Estudo' }]);

  assert.equal(context.salvarDadosParticipante({
    id: 5, sexoNascimento: 'Não informado', nome: 'Pessoa A', idParticipante: 'P-005', projeto: 'Novo Estudo', status: 'Ativo', telefone: '555-0100'
  }), 'Participante atualizado com sucesso');
  assert.equal(agenda.writes, 0);

  assert.equal(context.salvarDadosParticipante({
    id: 5, sexoNascimento: 'Não informado', nome: 'Pessoa A Atualizada', idParticipante: 'P-005', projeto: 'Novo Estudo', status: 'Ativo', telefone: '555-0100'
  }), 'Participante atualizado com sucesso');
  assert.equal(agenda.rows[1][0], 'Pessoa A Atualizada');
  assert.ok(agenda.writes > 0);
});

test('CPF e dados bancarios podem ser incluídos em participação com eventos sem trocar protocolo ou identificação', () => {
  const participantes = new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status', 'Telefone', 'CPF', 'Obs'],
    [52, 'Pessoa com Agenda', '', '', 'ID-EXISTENTE', 'Estudo Existente', '', '', 'Ativo', '', '', '']
  ]);
  const agenda = new FakeSheet('Agenda', [
    ['Participante', 'ID Participante', 'Projeto', 'ID Cadastro Participante'],
    ['Pessoa com Agenda', 'ID-EXISTENTE', 'Estudo Existente', 52]
  ]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: participantes, Agenda: agenda }), [{ nome: 'Estudo Existente' }]);
  context.AGENDA_CFG = { idx: { participante: 0, idParticipante: 1, projeto: 2, participanteCadastroId: 3 }, lastCol: 4 };
  context.getAgendaSheetForRead_ = () => agenda;

  assert.equal(context.salvarDadosParticipante({
    id: 52, sexoNascimento: 'Não informado', nome: 'Pessoa com Agenda', idParticipante: 'ID-EXISTENTE', projeto: 'Estudo Existente', status: 'Ativo',
    cpf: '52998224725', banco: 'Banco de Teste', tipoConta: 'Conta corrente', agencia: '0001', contaCorrente: '12345-6',
    titularConta: 'Pessoa com Agenda', cpfTitular: '52998224725'
  }), 'Participante atualizado com sucesso');

  assert.equal(participantes.rows[1][4], 'ID-EXISTENTE');
  assert.equal(participantes.rows[1][5], 'Estudo Existente');
  assert.equal(participantes.rows[1][10], '529.982.247-25');
  assert.equal(participantes.rows[1][participantes.rows[0].indexOf('Banco')], 'Banco de Teste');
  assert.equal(participantes.rows[1][participantes.rows[0].indexOf('CPF do Titular')], '529.982.247-25');
});

test('acompanhantes persistem por participante com bancos proprios, IDs estaveis e compatibilidade legada', () => {
  const sheet = new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status', 'Telefone', 'CPF', 'Obs'],
    [1, 'Pessoa A', '', '', 'P-001', 'Novo Estudo', '', '', 'Ativo', '', '', '']
  ]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: sheet }), [{ nome: 'Novo Estudo' }]);
  const payload = { id: 1, sexoNascimento: 'Não informado', nome: 'Pessoa A', idParticipante: 'P-001', projeto: 'Novo Estudo', status: 'Ativo', banco: 'Banco Participante', tipoConta: 'Conta poupança', acompanhantes: [
    { nome: 'Maria Teste', cpf: '52998224725', telefone: '(54) 99999-0202', banco: 'Banco A', tipoConta: 'corrente', agencia: '0001', contaCorrente: '000023-4', cpfTitular: '93541134780', numero: '001', cep: '95000000', cidade: 'Caxias do Sul', municipioCodigo: '4305108', estado: 'rs' },
    { nome: 'João Teste', banco: 'Banco B' }
  ] };
  context.salvarDadosParticipante(payload);
  const col = sheet.rows[0].indexOf('Acompanhantes (JSON)');
  let saved = JSON.parse(sheet.rows[1][col]);
  assert.equal(saved.length, 2);
  assert.notEqual(saved[0].id, saved[1].id);
  assert.equal(saved[0].cpf, '529.982.247-25');
  assert.equal(saved[0].cpfTitular, '935.411.347-80');
  assert.equal(saved[0].telefone, '(54) 99999-0202');
  assert.equal(saved[1].telefone, '');
  assert.equal(saved[0].agencia, '0001');
  assert.equal(saved[0].tipoConta, 'Conta corrente');
  assert.equal(saved[0].contaCorrente, '000023-4');
  assert.equal(saved[0].cep, '95000-000');
  assert.equal(saved[0].estado, 'RS');
  assert.equal(saved[0].cidade, 'Caxias do Sul');
  assert.equal(saved[0].municipioCodigo, '4305108');
  assert.equal(sheet.rows[1][sheet.rows[0].indexOf('Banco')], 'Banco Participante');
  assert.equal(sheet.rows[1][sheet.rows[0].indexOf('Tipo de conta')], 'Conta poupança');
  const originalId = saved[0].id;
  const oldClient = { ...payload }; delete oldClient.acompanhantes; delete oldClient.tipoConta;
  context.salvarDadosParticipante(oldClient);
  assert.equal(JSON.parse(sheet.rows[1][col]).length, 2);
  assert.equal(sheet.rows[1][sheet.rows[0].indexOf('Tipo de conta')], 'Conta poupança');
  context.salvarDadosParticipante({ ...payload, acompanhantes: [{ ...saved[0], banco: 'Banco C' }] });
  saved = JSON.parse(sheet.rows[1][col]);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].id, originalId);
  assert.equal(saved[0].banco, 'Banco C');
  const legacyCompanion = { ...saved[0] }; delete legacyCompanion.telefone;
  context.salvarDadosParticipante({ ...payload, acompanhantes: [legacyCompanion] });
  assert.equal(JSON.parse(sheet.rows[1][col])[0].telefone, '(54) 99999-0202');
  context.getCodexSheetDataByName_ = () => sheet.rows;
  context.Session = { getScriptTimeZone: () => 'America/Sao_Paulo' };
  context.getUltimasVisitasParticipantesAgendaMap_ = () => ({});
  context.agendaUltimaVisitaCadastroKey_ = () => '';
  assert.equal(context.getParticipantes()[0].acompanhantes[0].id, originalId);
  context.codexAuthorizeWebAppRequest_ = () => ({ ok: false, message: 'Acesso negado.' });
  assert.throws(() => context.getParticipantes(), /Acesso negado/);
  context.codexAssertCanWrite_ = () => { throw new Error('Somente leitura'); };
  const beforeDeniedWrite = sheet.writes;
  assert.throws(() => context.salvarDadosParticipante({ ...payload, acompanhantes: [] }), /Somente leitura/);
  assert.equal(sheet.writes, beforeDeniedWrite);
  context.codexAssertCanWrite_ = () => ({ ok: true });
  context.salvarDadosParticipante({ ...payload, acompanhantes: [] });
  assert.equal(sheet.rows[1][col], '[]');
});

test('acompanhantes invalidos bloqueiam toda escrita, inclusive criacao de colunas', () => {
  for (const acompanhantes of [
    [{ nome: '' }], [{ nome: 'Maria', cpf: '123' }], [{ nome: 'Maria', cpfTitular: 'abc12345678901' }],
    [{ nome: 'Maria', id: 'ACO-outro-participante' }], [{ nome: 'Maria', estado: 'ZZ' }],
    [{ nome: 'Maria', cep: '123' }], [{ nome: 'Maria', tipoConta: 'Conta salário' }], [{ nome: 'Maria', cpf: '12345678901' }, { nome: 'Ana', cpf: '123.456.789-01' }], {}
  ]) {
    const sheet = new FakeSheet('Participantes', [['ID', 'Nome']]);
    const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: sheet }), [{ nome: 'Novo Estudo' }]);
    assert.throws(() => context.salvarDadosParticipante({ sexoNascimento: 'Não informado', nome: 'Pessoa Nova', idParticipante: 'P-1', projeto: 'Novo Estudo', status: 'Ativo', acompanhantes }));
    assert.equal(sheet.writes, 0);
  }
});

test('participante e acompanhante exigem município IBGE correspondente à UF', () => {
  const sheet = new FakeSheet('Participantes', [['ID', 'Nome']]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: sheet }), [{ nome: 'Novo Estudo' }]);
  const base = { sexoNascimento: 'Não informado', nome: 'Pessoa Nova', idParticipante: 'P-1', projeto: 'Novo Estudo', status: 'Ativo' };
  assert.throws(() => context.salvarDadosParticipante({ ...base, estado: 'RS', cidade: 'Caxias do Sul' }), /Selecione um município da lista/);
  assert.throws(() => context.salvarDadosParticipante({ ...base, estado: 'SC', cidade: 'Caxias do Sul', municipioCodigo: '4305108' }), /não corresponde à UF/);
  assert.throws(() => context.salvarDadosParticipante({ ...base, acompanhantes: [{ nome: 'Maria', estado: 'RS', cidade: 'Florianópolis', municipioCodigo: '4205407' }] }), /não corresponde à UF/);
  assert.equal(sheet.writes, 0);
  assert.equal(context.getMunicipiosBrasil('RS').some((item) => item.codigo === '4305108' && item.nome === 'Caxias do Sul'), true);
});

test('CPF e telefone ausentes bloqueiam cadastro e edição antes de qualquer escrita', () => {
  const sheet = new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status', 'Telefone', 'CPF', 'Obs'],
    [1, 'Pessoa Legada', '', '', 'P-001', 'Novo Estudo', '', '', 'Ativo', '', '', '']
  ]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: sheet }), [{ nome: 'Novo Estudo' }]);
  const base = { sexoNascimento: 'Não informado', nome: 'Pessoa Nova', idParticipante: 'P-002', projeto: 'Novo Estudo', status: 'Ativo' };
  const before = JSON.stringify(sheet.rows);
  for (const [data, message] of [
    [{ ...base, cpf: '', telefone: '' }, /obrigatórios: CPF, Telefone\./],
    [{ ...base, cpf: '529.982.247-25', telefone: '(  ) ' }, /obrigatórios: Telefone\./],
    [{ ...base, cpf: '...-', telefone: '(54) 99999-0000' }, /obrigatórios: CPF\./],
    [{ ...base, id: 1, nome: 'Pessoa Legada', idParticipante: 'P-001', cpf: '', telefone: '(54) 99999-0000' }, /obrigatórios: CPF\./]
  ]) {
    assert.throws(() => context.salvarDadosParticipante(data), message);
  }
  assert.equal(sheet.writes, 0);
  assert.equal(JSON.stringify(sheet.rows), before);
  assert.equal(context.salvarDadosParticipante({ ...base, cpf: '529.982.247-25', telefone: '(54) 99999-0000' }), 'Participante cadastrado com sucesso');
  assert.equal(sheet.rows[2][9], '(54) 99999-0000');
  assert.equal(sheet.rows[2][10], '529.982.247-25');
});

test('tipo de conta invalido do participante bloqueia escrita', () => {
  const sheet = new FakeSheet('Participantes', [['ID', 'Nome']]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: sheet }), [{ nome: 'Novo Estudo' }]);
  assert.throws(() => context.salvarDadosParticipante({
    sexoNascimento: 'Não informado', nome: 'Pessoa Nova', idParticipante: 'P-1', projeto: 'Novo Estudo', status: 'Ativo', tipoConta: 'Conta salário'
  }), /Tipo de conta inválido do participante/);
  assert.equal(sheet.writes, 0);
});

test('CPF inválido do participante ou titular bloqueia toda escrita', () => {
  for (const data of [
    { cpf: '529.982.247-24' },
    { cpf: '000.000.000-00' },
    { cpfTitular: '111.111.111-11' }
  ]) {
    const sheet = new FakeSheet('Participantes', [['ID', 'Nome']]);
    const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: sheet }), [{ nome: 'Novo Estudo' }]);
    assert.throws(() => context.salvarDadosParticipante({
      sexoNascimento: 'Não informado', nome: 'Pessoa Nova', idParticipante: 'P-1', projeto: 'Novo Estudo', status: 'Ativo', ...data
    }), /CPF inválido/);
    assert.equal(sheet.writes, 0);
  }
});

test('consulta do schema de participante nao cria a coluna ID Pessoa', () => {
  const sheet = new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status']
  ]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: sheet }));

  const columns = context.participanteColumnMap_(sheet, false);
  assert.equal(columns.idPessoa, undefined);
  assert.equal(sheet.rows[0].indexOf('ID Pessoa'), -1);
  assert.equal(sheet.writes, 0);
});

test('projeto grava couriers por ID e temperatura em colunas opcionais por cabecalho', () => {
  const sheet = new FakeSheet('Projetos', [
    ['ID', 'Nome', 'Codigo', 'Especialidade', 'Fase', 'Investigador']
  ]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Projetos: sheet }));
  const payload = Object.assign({}, validProject, {
    courierPrincipalId: 'COU-MARKEN',
    courierPrincipalTemperaturas: ['Ambiente', 'Congelado'],
    courierAdicional1Id: 'COU-DHL',
    courierAdicional1Temperaturas: ['Refrigerado'],
    courierAdicional2Id: '',
    courierAdicional2Temperaturas: [],
    situacaoEnvioAmostras: 'Sim'
  });

  assert.equal(context.salvarDadosProjeto(payload), 'Projeto cadastrado com sucesso!');
  const headers = sheet.rows[0];
  const row = sheet.rows[1];
  assert.equal(row[headers.indexOf('Courier principal (ID)')], 'COU-MARKEN');
  assert.equal(row[headers.indexOf('Temperaturas courier principal')], 'Ambiente; Congelado');
  assert.equal(row[headers.indexOf('Courier adicional 1 (ID)')], 'COU-DHL');
  assert.equal(row[headers.indexOf('Temperaturas courier adicional 1')], 'Refrigerado');
  assert.equal(row[headers.indexOf('Situação envio de amostras')], 'Sim');
});

test('salvar projeto grava todos os campos sem reler a planilha entre gravações', () => {
  const headers = ['ID', 'Nome', 'Codigo', 'Especialidade', 'Fase', 'Investigador', 'Sub 1', 'Sub 2', 'Centro',
    'Patrocinador', 'CRO', 'Coordenador', 'Meta', 'Status', 'CE', 'Expediente', 'Título', 'Coluna alheia'];
  const sheet = new FakeSheet('Projetos', [headers, ['PROJ-1', 'Antigo', 'ANT-01', '', '', '', '', '', '', '', '', '', '', '', '', '', '', 'manter']]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Projetos: sheet }));
  const payload = Object.assign({}, validProject, {
    courierPrincipalId: 'COU-MARKEN', courierPrincipalTemperaturas: ['Ambiente'],
    courierAdicional1Id: '', courierAdicional1Temperaturas: [],
    courierAdicional2Id: '', courierAdicional2Temperaturas: [],
    situacaoEnvioAmostras: 'Sim', caixasTransporteJson: '[]',
    soaBaseCalculoPadrao: 'MANTER_DATAS_PREVISTAS', ctmsJornadaAtivo: true,
    ressarcimentoPadraoParticipante: '100,00', ressarcimentoPadraoAcompanhante: '50,00', formaRessarcimento: 'ambos'
  });
  const reads = [];
  const ops = [];
  const originalGetRange = sheet.getRange.bind(sheet);
  sheet.getRange = (...args) => {
    const range = originalGetRange(...args);
    for (const method of ['getValues', 'getDisplayValues']) {
      const original = range[method].bind(range);
      range[method] = () => { reads.push(args); ops.push('read'); return original(); };
    }
    const setValues = range.setValues.bind(range);
    range.setValues = (values) => { ops.push('write'); return setValues(values); };
    return range;
  };
  sheet.getLastColumn = () => { throw new Error('getLastColumn não deve ser chamado'); };

  assert.equal(context.salvarDadosProjeto({ ...payload, id: 'PROJ-1' }), 'Projeto atualizado com sucesso!');
  assert.deepEqual(reads, [], 'cabeçalho vem da leitura inicial');
  // Cabeçalhos novos em um bloco, colunas 2-17 em outro e os opcionais contíguos em um terceiro.
  assert.equal(ops.length, 3);
  const h = sheet.rows[0];
  const row = sheet.rows[1];
  assert.equal(h.length, 18 + 13);
  assert.equal(row[17], 'manter', 'coluna fora do payload é preservada');
  assert.equal(row[1], 'Novo Estudo');
  assert.equal(row[h.indexOf('Courier principal (ID)')], 'COU-MARKEN');
  assert.equal(row[h.indexOf('Temperaturas courier principal')], 'Ambiente');
  assert.equal(row[h.indexOf('Situação envio de amostras')], 'Sim');
  assert.equal(row[h.indexOf('Caixas especiais transporte (JSON)')], '[]');
  assert.equal(row[h.indexOf('CTMS ativo na Jornada')], 'Sim');
  assert.equal(row[h.indexOf('Forma de ressarcimento')], 'Ambos');

  ops.length = 0;
  assert.equal(context.salvarDadosProjeto({ ...payload, id: 'PROJ-1', fase: 'IV' }), 'Projeto atualizado com sucesso!');
  assert.equal(sheet.rows[0].length, h.length, 'cabeçalhos existentes não são duplicados');
  assert.equal(ops.length, 2);
  assert.equal(sheet.rows[1][4], 'IV');
});

test('schema legado de projetos continua salvavel sem criar campos opcionais', () => {
  const sheet = new FakeSheet('Projetos', [
    ['ID', 'Nome', 'Codigo', 'Especialidade', 'Fase', 'Investigador']
  ]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Projetos: sheet }));

  assert.equal(context.projetoCourierColumnMap_(sheet.rows[0]).principal, -1);
  assert.equal(context.projetoCourierTemperatureColumnMap_(sheet.rows[0]).principal, -1);
  assert.equal(context.salvarDadosProjeto(validProject), 'Projeto cadastrado com sucesso!');
  assert.equal(sheet.rows[0].indexOf('Courier principal (ID)'), -1);
  assert.equal(sheet.rows[0].indexOf('Temperaturas courier principal'), -1);
  assert.equal(sheet.rows[0].indexOf('Base padrão do cronograma SoA'), -1);
  assert.equal(sheet.rows[0].indexOf('CTMS ativo na Jornada'), -1);
  assert.equal(sheet.rows[0].indexOf('Ressarcimento padrão participante'), -1);
  assert.equal(sheet.rows[0].indexOf('Ressarcimento padrão acompanhante'), -1);
});

test('projeto grava ressarcimentos padrão opcionais e valida os valores antes de escrever', () => {
  const sheet = new FakeSheet('Projetos', [['ID', 'Nome', 'Codigo', 'Especialidade', 'Fase', 'Investigador']]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Projetos: sheet }));

  assert.equal(context.salvarDadosProjeto(Object.assign({}, validProject, {
    ressarcimentoPadraoParticipante: 'R$ 125,50',
    ressarcimentoPadraoAcompanhante: '80,00'
  })), 'Projeto cadastrado com sucesso!');
  const participanteCol = sheet.rows[0].indexOf('Ressarcimento padrão participante');
  const acompanhanteCol = sheet.rows[0].indexOf('Ressarcimento padrão acompanhante');
  assert.equal(sheet.rows[1][participanteCol], 125.5);
  assert.equal(sheet.rows[1][acompanhanteCol], 80);

  const invalidSheet = new FakeSheet('Projetos', [['ID', 'Nome', 'Codigo']]);
  const invalid = cadastroContext(new FakeSpreadsheet({ Projetos: invalidSheet })).context;
  assert.throws(() => invalid.salvarDadosProjeto(Object.assign({}, validProject, {
    ressarcimentoPadraoParticipante: 'cem reais'
  })), /ressarcimento padrão do participante/);
  assert.equal(invalidSheet.writes, 0);
});

test('projeto grava a forma de ressarcimento com rótulo legível, preserva campos omitidos e rejeita valor inválido', () => {
  const sheet = new FakeSheet('Projetos', [['ID', 'Nome', 'Codigo', 'Especialidade', 'Fase', 'Investigador']]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Projetos: sheet }));

  assert.equal(context.salvarDadosProjeto(Object.assign({}, validProject, {
    ressarcimentoPadraoParticipante: '100,00',
    ressarcimentoPadraoAcompanhante: '50,00',
    formaRessarcimento: 'ambos'
  })), 'Projeto cadastrado com sucesso!');
  const formaCol = sheet.rows[0].indexOf('Forma de ressarcimento');
  const participanteCol = sheet.rows[0].indexOf('Ressarcimento padrão participante');
  assert.ok(formaCol >= 0);
  assert.equal(sheet.rows[1][formaCol], 'Ambos');

  const id = sheet.rows[1][0];
  assert.equal(context.salvarDadosProjeto(Object.assign({}, validProject, { id, formaRessarcimento: 'despesas' })), 'Projeto atualizado com sucesso!');
  assert.equal(sheet.rows[1][formaCol], 'Despesas comprovadas');
  assert.equal(sheet.rows[1][participanteCol], 100, 'valor padrão omitido não é apagado');

  assert.equal(context.salvarDadosProjeto(Object.assign({}, validProject, { id, ressarcimentoPadraoParticipante: '120,00' })), 'Projeto atualizado com sucesso!');
  assert.equal(sheet.rows[1][formaCol], 'Despesas comprovadas', 'payload legado sem forma preserva a forma');
  assert.equal(sheet.rows[1][participanteCol], 120);

  const writes = sheet.writes;
  assert.throws(() => context.salvarDadosProjeto(Object.assign({}, validProject, { id, formaRessarcimento: 'talvez' })), /forma de ressarcimento válida/);
  assert.equal(sheet.writes, writes);

  assert.equal(context.projetoFormaRessarcimentoCodigo_(''), 'padrao');
  assert.equal(context.projetoFormaRessarcimentoCodigo_('Sem ressarcimento'), 'nenhum');
  assert.equal(context.projetoFormaRessarcimentoCodigo_('despesas comprovadas'), 'despesas');
});

test('projeto grava base padrão e ativação CTMS em colunas opcionais e valida o valor', () => {
  const sheet = new FakeSheet('Projetos', [['ID', 'Nome', 'Codigo', 'Especialidade', 'Fase', 'Investigador']]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Projetos: sheet }));

  assert.equal(context.salvarDadosProjeto(Object.assign({}, validProject, {
    soaBaseCalculoPadrao: 'MANTER_DATAS_PREVISTAS',
    ctmsJornadaAtivo: true
  })), 'Projeto cadastrado com sucesso!');
  const baseCol = sheet.rows[0].indexOf('Base padrão do cronograma SoA');
  const ctmsCol = sheet.rows[0].indexOf('CTMS ativo na Jornada');
  assert.ok(baseCol >= 0);
  assert.ok(ctmsCol >= 0);
  assert.equal(sheet.rows[1][baseCol], 'MANTER_DATAS_PREVISTAS');
  assert.equal(sheet.rows[1][ctmsCol], 'Sim');

  const invalidSheet = new FakeSheet('Projetos', [['ID', 'Nome', 'Codigo', 'Especialidade', 'Fase', 'Investigador']]);
  const invalid = cadastroContext(new FakeSpreadsheet({ Projetos: invalidSheet })).context;
  assert.throws(() => invalid.salvarDadosProjeto(Object.assign({}, validProject, {
    soaBaseCalculoPadrao: 'REGRA_INVENTADA'
  })), /base padrão do cronograma/);
  assert.equal(invalidSheet.writes, 0);
});

test('projeto rejeita courier repetida e temperatura sem courier antes de escrever', () => {
  const duplicateSheet = new FakeSheet('Projetos', [['ID', 'Nome', 'Codigo']]);
  const duplicate = cadastroContext(new FakeSpreadsheet({ Projetos: duplicateSheet })).context;
  assert.throws(() => duplicate.salvarDadosProjeto(Object.assign({}, validProject, {
    courierPrincipalId: 'COU-1', courierAdicional1Id: 'COU-1'
  })), /couriers diferentes/);
  assert.equal(duplicateSheet.writes, 0);

  const temperatureSheet = new FakeSheet('Projetos', [['ID', 'Nome', 'Codigo']]);
  const temperature = cadastroContext(new FakeSpreadsheet({ Projetos: temperatureSheet })).context;
  assert.throws(() => temperature.salvarDadosProjeto(Object.assign({}, validProject, {
    courierPrincipalId: '', courierPrincipalTemperaturas: ['Congelado']
  })), /courier correspondente/);
  assert.equal(temperatureSheet.writes, 0);
});

test('projeto rejeita etapa operacional e permite apenas preservar vinculo legado no mesmo campo', () => {
  const pinexAgendamento = [{ id: 'COU-PINEX-AG', nome: 'Pinex (Agendamento)', disponivelProjetos: false }];
  const sheet = new FakeSheet('Projetos', [['ID', 'Nome', 'Codigo']]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Projetos: sheet }), null, pinexAgendamento);
  const payload = Object.assign({}, validProject, { courierPrincipalId: 'COU-PINEX-AG' });

  assert.throws(() => context.salvarDadosProjeto(payload), /não pode ser vinculada a projetos/);
  assert.equal(sheet.writes, 0);
  assert.doesNotThrow(() => context.validarProjetoCourierIds_(payload, {
    legadosPorCampo: { courierPrincipalId: 'COU-PINEX-AG' }
  }));
  assert.doesNotThrow(() => context.validarProjetoCourierIds_(Object.assign({}, validProject, {
    courierPrincipalId: 'COU-EXCLUIDA'
  }), {
    legadosPorCampo: { courierPrincipalId: 'COU-EXCLUIDA' }
  }));
  assert.throws(() => context.validarProjetoCourierIds_(Object.assign({}, validProject, {
    courierAdicional1Id: 'COU-PINEX-AG'
  }), {
    legadosPorCampo: { courierPrincipalId: 'COU-PINEX-AG' }
  }), /não pode ser vinculada a projetos/);
});

test('projeto registra explicitamente ausencia de envio sem exigir couriers', () => {
  const sheet = new FakeSheet('Projetos', [['ID', 'Nome', 'Codigo']]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Projetos: sheet }));

  assert.equal(context.salvarDadosProjeto(Object.assign({}, validProject, {
    situacaoEnvioAmostras: 'Não',
    courierPrincipalId: '', courierPrincipalTemperaturas: []
  })), 'Projeto cadastrado com sucesso!');
  const statusCol = sheet.rows[0].indexOf('Situação envio de amostras');
  assert.equal(sheet.rows[1][statusCol], 'Não');

  const invalidSheet = new FakeSheet('Projetos', [['ID', 'Nome', 'Codigo']]);
  const invalid = cadastroContext(new FakeSpreadsheet({ Projetos: invalidSheet })).context;
  assert.throws(() => invalid.salvarDadosProjeto(Object.assign({}, validProject, {
    situacaoEnvioAmostras: 'Não', courierPrincipalId: 'COU-1', courierPrincipalTemperaturas: ['Ambiente']
  })), /sem envio de amostras/);
  assert.equal(invalidSheet.writes, 0);
});

test('courier grava regras operacionais em cabecalhos opcionais sem exigir migracao previa', () => {
  const headers = [
    'ID_Courier', 'Courier', 'Empresa 1', 'CNPJ 1', 'Telefone 1', 'Fax 1',
    'Empresa 2', 'CNPJ 2', 'Telefone 2', 'Fax 2', 'Declaração', 'E-mail',
    'E-mail ambiente', 'E-mail congelado', 'Monitorar confirmação', 'E-mail confirmação',
    'Texto confirmação', 'Status confirmação'
  ];
  const sheet = new FakeSheet('Courier', [headers, ['COU-1', 'Marken']]);
  const context = courierContext(sheet);

  assert.equal(context.salvarCourier({
    id: 'COU-1', nome: 'Marken', exigeAnexoEnvio: 'Sim', disponivelProjetos: 'Não', forneceGeloColeta: 'Sim', restricaoSegunda: 'Sim',
    restricaoAposFeriado: 'Sim', observacaoOperacional: 'Confirmar disponibilidade.'
  }), 'Courier atualizada com sucesso.');

  const atualizados = sheet.rows[0];
  const row = sheet.rows[1];
  assert.equal(row[atualizados.indexOf('Exige anexo para confirmar envio')], 'Sim');
  assert.equal(row[atualizados.indexOf('Disponível para projetos')], 'Não');
  assert.equal(row[atualizados.indexOf('Fornece gelo para coleta')], 'Sim');
  assert.equal(row[atualizados.indexOf('Restrição às segundas-feiras')], 'Sim');
  assert.equal(row[atualizados.indexOf('Restrição após feriado')], 'Sim');
  assert.equal(row[atualizados.indexOf('Observação operacional')], 'Confirmar disponibilidade.');
});

test('classificador de courier usa metadado e normaliza o padrao da etapa Pinex', () => {
  const context = courierContext(new FakeSheet('Courier', [['ID_Courier', 'Courier']]));

  assert.equal(context.courierDisponivelParaProjeto_({ nome: 'Pinex' }), true);
  assert.equal(context.courierDisponivelParaProjeto_({ nome: '  PINEX (AGENDAMENTO)  ' }), false);
  assert.equal(context.courierDisponivelParaProjeto_({ nome: 'Pinex (Agendamento)', disponivelProjetos: 'Sim' }), true);
  assert.equal(context.courierDisponivelParaProjeto_({ nome: 'Marken', disponivelProjetos: 'Não' }), false);
});

test('courier exige anexo por padrao, exceto DHL, e aceita configuracao explicita', () => {
  const context = courierContext(new FakeSheet('Courier', [['ID_Courier', 'Courier']]));

  assert.equal(context.courierExigeAnexoEnvio_({ nome: 'DHL Express' }), false);
  assert.equal(context.courierExigeAnexoEnvio_({ nome: 'Marken' }), true);
  assert.equal(context.courierExigeAnexoEnvio_({ nome: 'DHL', exigeAnexoEnvio: 'Sim' }), true);
  assert.equal(context.courierExigeAnexoEnvio_({ nome: 'OCASA', exigeAnexoEnvio: 'Não' }), false);
});

test('cliente legado atualiza courier sem criar colunas operacionais', () => {
  const headers = [
    'ID_Courier', 'Courier', 'Empresa 1', 'CNPJ 1', 'Telefone 1', 'Fax 1',
    'Empresa 2', 'CNPJ 2', 'Telefone 2', 'Fax 2', 'Declaração', 'E-mail',
    'E-mail ambiente', 'E-mail congelado', 'Monitorar confirmação', 'E-mail confirmação',
    'Texto confirmação', 'Status confirmação'
  ];
  const sheet = new FakeSheet('Courier', [headers, ['COU-1', 'Marken']]);
  const context = courierContext(sheet);

  assert.equal(context.salvarCourier({ id: 'COU-1', nome: 'Marken atualizada' }), 'Courier atualizada com sucesso.');
  assert.equal(sheet.rows[0].indexOf('Fornece gelo para coleta'), -1);
  assert.equal(sheet.rows[1][1], 'Marken atualizada');
});

test('courier rejeita regra operacional fora de Sim ou Nao antes de escrever', () => {
  const headers = Array.from({ length: 18 }, (_, index) => index === 0 ? 'ID_Courier' : (index === 1 ? 'Courier' : 'Campo ' + index));
  const sheet = new FakeSheet('Courier', [headers, ['COU-1', 'Marken']]);
  const context = courierContext(sheet);

  assert.throws(() => context.salvarCourier({
    id: 'COU-1', nome: 'Marken', forneceGeloColeta: 'Talvez'
  }), /Use Sim ou Não/);
  assert.equal(sheet.writes, 0);
});

test('participante persiste endereco e dados bancarios opcionais sem deslocar o legado', () => {
  const sheet = new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status', 'Telefone', 'CPF', 'Obs'],
    [4, 'Pessoa Existente', '', '', 'P-004', 'Novo Estudo', '', '', 'Ativo', '', '', '']
  ]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: sheet }), [{ nome: 'Novo Estudo' }]);
  const payload = {
    sexoNascimento: 'Não informado', nome: 'Pessoa Nova', idParticipante: 'P-005', projeto: 'Novo Estudo', status: 'Ativo',
    rua: 'Rua das Flores', numero: '123', cidade: 'Caxias do Sul', estado: 'RS', municipioCodigo: '4305108', cep: '95000-000',
    banco: 'Banco de Teste', tipoConta: 'Conta corrente', agencia: '001', contaCorrente: '12345-6',
    titularConta: 'Pessoa Nova', cpfTitular: '529.982.247-25'
  };

  assert.equal(context.salvarDadosParticipante(payload), 'Participante cadastrado com sucesso');
  const headers = sheet.rows[0];
  const created = sheet.rows[2];
  assert.equal(headers[12], 'Rua');
  assert.ok(headers.indexOf('Tipo de conta') > 12);
  assert.ok(headers.indexOf('CPF do Titular') > 12);
  assert.ok(headers.indexOf('ID Pessoa') > 12);
  assert.equal(created[headers.indexOf('Rua')], 'Rua das Flores');
  assert.equal(created[headers.indexOf('Código IBGE do Município')], '4305108');
  assert.equal(created[headers.indexOf('Banco')], 'Banco de Teste');
  assert.equal(created[headers.indexOf('Tipo de conta')], 'Conta corrente');
  assert.equal(created[headers.indexOf('CPF do Titular')], '529.982.247-25');
  assert.match(created[headers.indexOf('ID Pessoa')], /^PES-/);
});

test('campos complementares contiguos do participante usam uma unica escrita em bloco', () => {
  const sheet = new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status', 'Telefone', 'CPF', 'Obs',
      'Rua', 'Número', 'Cidade', 'Estado', 'Código IBGE do Município', 'CEP', 'Banco', 'Tipo de conta', 'Agência', 'Conta corrente',
      'Titular da Conta Corrente', 'CPF do Titular', 'ID Pessoa', 'Acompanhantes (JSON)'],
    [1, 'Pessoa A']
  ]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: sheet }));
  const columns = context.participanteColumnMap_(sheet, false);

  context.gravarParticipanteCamposNovos_(sheet, 2, {
    rua: 'Rua A', numero: '1', cidade: 'Caxias do Sul', estado: 'RS', municipioCodigo: '4305108', cep: '95000-000',
    banco: 'Banco A', tipoConta: 'Conta corrente', agencia: '0001', contaCorrente: '123', titularConta: 'Pessoa A',
    cpfTitular: '529.982.247-25', idPessoa: 'PES-1', acompanhantes: []
  }, columns);

  assert.equal(sheet.writes, 1);
  assert.equal(sheet.rows[1][12], 'Rua A');
  assert.equal(sheet.rows[1][25], '[]');
});

test('alteracao de nome propaga pelas referencias usando o ID da coluna A', () => {
  const participantes = new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status'],
    [81231558, 'Filipe Mumeron da Silva', '', '', '2011250001', 'SKYLINE-UC', '', '', 'Ativo']
  ]);
  const agenda = new FakeSheet('Agenda', [
    ['ID', 'Data', 'Hora', 'Tipo', 'Status', 'Participante', 'Nascimento', 'ID Participante', 'Projeto'],
    ['EVT-1', '', '', 'Visita', 'Agendado', 'Filipe Mumeron da Silva', '', '2011250001', 'SKYLINE-UC'],
    ['EVT-2', '', '', 'Visita', 'Agendado', 'Homônimo de outro estudo', '', '2011250001', 'OUTRO-ESTUDO']
  ]);
  const movimentos = new FakeSheet('Movimentações', [
    ['ID_Mov', 'Data/hora', 'Tipo de movimento', 'ID_Item', 'Descrição', 'Tipo de item', 'Projeto', 'Qtde.', 'Validade', 'Localização', 'Lote', 'ID_Participante', 'Participante'],
    ['MOV-1', '', 'Saída - Visita', '', '', '', 'SKYLINE-UC', 1, '', '', '', '2011250001', 'Filipe Mumeron da Silva']
  ]);
  const ss = new FakeSpreadsheet({ Participantes: participantes, Agenda: agenda, Movimentações: movimentos });
  const { context } = cadastroContext(ss, [{ nome: 'SKYLINE-UC' }]);

  assert.equal(context.salvarDadosParticipante({
    id: 81231558,
    sexoNascimento: 'Não informado', nome: 'Filipe Muneron da Silva',
    idParticipante: '2011250001',
    projeto: 'SKYLINE-UC',
    status: 'Ativo'
  }), 'Participante atualizado com sucesso');

  assert.equal(agenda.rows[1][5], 'Filipe Muneron da Silva');
  assert.equal(agenda.rows[1][7], '2011250001');
  assert.equal(agenda.rows[1][9], '81231558');
  assert.equal(agenda.rows[2][5], 'Homônimo de outro estudo');
  assert.equal(movimentos.rows[1][12], 'Filipe Muneron da Silva');
  assert.equal(movimentos.rows[1][13], '81231558');
});

test('primeira identificacao apos TC agendada atualiza a mesma participacao e a Agenda', () => {
  const participantes = new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status'],
    [81231558, 'Paciente Kandela', '', '', '', 'KANDELA-302', '', '', 'Pré-Triagem']
  ]);
  const agenda = new FakeSheet('Agenda', [
    ['ID', 'Data', 'Hora', 'Tipo', 'Status', 'Participante', 'Nascimento', 'ID Participante', 'Projeto'],
    ['TC-1', '', '', 'TC', 'Agendado', 'Paciente Kandela', '', '', 'KANDELA-302']
  ]);
  const ss = new FakeSpreadsheet({ Participantes: participantes, Agenda: agenda });
  const { context } = cadastroContext(ss, [{ nome: 'KANDELA-302' }]);

  assert.equal(context.salvarDadosParticipante({
    id: 81231558,
    sexoNascimento: 'Não informado', nome: 'Paciente Kandela',
    idParticipante: 'KAN-001',
    projeto: 'KANDELA-302',
    status: 'Triagem'
  }), 'Participante atualizado com sucesso');

  assert.equal(participantes.rows[1][4], 'KAN-001');
  assert.equal(agenda.rows[1][7], 'KAN-001');
  assert.equal(agenda.rows[1][9], '81231558');
});

function participacaoComEventoContext(numeroAtual, cpfAtual) {
  const participantes = new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status', 'Telefone', 'CPF', 'Obs'],
    [52, 'Pessoa com Agenda', '', '', numeroAtual, 'Estudo A', '', '', 'Pré-Triagem', '', cpfAtual, '']
  ]);
  const agenda = new FakeSheet('Agenda', [
    ['Participante', 'ID Participante', 'Projeto', 'ID Cadastro Participante'],
    ['Pessoa com Agenda', numeroAtual, 'Estudo A', 52],
    ['Pessoa com Agenda', numeroAtual, 'Estudo A', 52]
  ]);
  const ss = new FakeSpreadsheet({ Participantes: participantes, Agenda: agenda });
  const { context } = cadastroContext(ss, [{ nome: 'Estudo A' }, { nome: 'Estudo B' }]);
  context.AGENDA_CFG = { idx: { participante: 0, idParticipante: 1, projeto: 2, participanteCadastroId: 3 }, lastCol: 4 };
  context.getAgendaSheetForRead_ = () => agenda;
  return { context, participantes, agenda };
}

function salvarNumeroParticipacao(context, numero, cpf, projeto) {
  return context.salvarDadosParticipante({
    id: 52, sexoNascimento: 'Não informado', nome: 'Pessoa com Agenda', idParticipante: numero,
    projeto: projeto || 'Estudo A', status: 'Em Triagem', cpf
  });
}

test('CPF do cadastro usado como número provisório pode ser trocado e sincroniza a Agenda', () => {
  const { context, participantes, agenda } = participacaoComEventoContext('529.982.247-25', '529.982.247-25');

  assert.equal(salvarNumeroParticipacao(context, 'EM3-001', '52998224725'), 'Participante atualizado com sucesso');

  assert.equal(participantes.rows[1][4], 'EM3-001');
  assert.equal(participantes.rows[1][10], '529.982.247-25');
  assert.equal(agenda.rows[1][1], 'EM3-001');
  assert.equal(agenda.rows[2][1], 'EM3-001');
});

test('CPF provisório sem pontuação também é reconhecido', () => {
  const { context, participantes } = participacaoComEventoContext('52998224725', '529.982.247-25');
  assert.equal(salvarNumeroParticipacao(context, 'EM3-001', '52998224725'), 'Participante atualizado com sucesso');
  assert.equal(participantes.rows[1][4], 'EM3-001');
});

test('número atribuído ou CPF de outra pessoa continuam bloqueados com eventos na Agenda', () => {
  [['EM3-001', '529.982.247-25'], ['935.411.347-80', '529.982.247-25'], ['52998224725', '']].forEach(([numeroAtual, cpfAtual]) => {
    const { context, participantes, agenda } = participacaoComEventoContext(numeroAtual, cpfAtual);
    assert.throws(() => salvarNumeroParticipacao(context, 'EM3-002', '52998224725'), /não podem ser alterados[\s\S]*mesmo protocolo/);
    assert.equal(participantes.rows[1][4], numeroAtual);
    assert.equal(agenda.rows[1][1], numeroAtual);
  });
});

test('número provisório não libera troca de protocolo com eventos na Agenda', () => {
  const { context, participantes } = participacaoComEventoContext('529.982.247-25', '529.982.247-25');
  assert.throws(() => salvarNumeroParticipacao(context, 'EM3-001', '52998224725', 'Estudo B'), /não podem ser alterados/);
  assert.equal(participantes.rows[1][4], '529.982.247-25');
  assert.equal(participantes.rows[1][5], 'Estudo A');
});

test('edicao preserva projeto, status e identificacao quando o formulario nao os devolve', () => {
  const participantes = new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status'],
    [81231558, 'Filipe Mumeron da Silva', '', '', '2011250001', 'SKYLINE-UC', '', '', 'Ativo']
  ]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: participantes }), [{ nome: 'SKYLINE-UC' }]);

  assert.equal(context.salvarDadosParticipante({
    id: 81231558,
    sexoNascimento: 'Não informado', nome: 'Filipe Muneron da Silva'
  }), 'Participante atualizado com sucesso');
  assert.equal(participantes.rows[1][4], '2011250001');
  assert.equal(participantes.rows[1][5], 'SKYLINE-UC');
  assert.equal(participantes.rows[1][8], 'Ativo');
});

test('vinculo ou duplicidade invalida nao altera participantes', () => {
  const rows = [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status', 'Telefone', 'CPF'],
    [1, 'Pessoa A', '', '', 'P-001', 'Novo Estudo', '', '', 'Ativo', '', '52998224725']
  ];
  const sheet = new FakeSheet('Participantes', rows);
  const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: sheet }), [{ nome: 'Novo Estudo' }]);

  assert.throws(() => context.salvarDadosParticipante({ nome: 'Pessoa B', idParticipante: 'P-002', projeto: 'Inexistente', status: 'Ativo' }), /projeto cadastrado/);
  assert.equal(sheet.writes, 0);
  assert.throws(() => context.salvarDadosParticipante({ nome: 'Pessoa B', idParticipante: 'P-001', projeto: 'Novo Estudo', status: 'Ativo' }), /mesmo projeto/);
  assert.equal(sheet.writes, 0);
});

test('nome repetido exige confirmacao antes de permitir novo cadastro legitimo', () => {
  const participantes = new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status'],
    [1, 'Pessoa A', '', '', 'P-001', 'Novo Estudo', '', '', 'Falha de Triagem']
  ]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: participantes }), [{ nome: 'Novo Estudo' }, { nome: 'Outro Estudo' }]);
  const payload = { sexoNascimento: 'Não informado', nome: 'Pessoa A', idParticipante: 'P-900', projeto: 'Outro Estudo', status: 'Ativo' };

  const warning = context.salvarDadosParticipante(payload);
  assert.equal(warning.requiresNameConfirmation, true);
  assert.match(warning.message, /novo número de identificação\/triagem/i);
  assert.equal(participantes.rows.length, 2);

  assert.equal(context.salvarDadosParticipante(Object.assign({}, payload, {
    confirmarNomeDuplicado: true,
    vincularPessoaCadastroId: warning.existing.id
  })), 'Participante cadastrado com sucesso');
  assert.equal(participantes.rows.length, 3);
  const pessoaCol = participantes.rows[0].indexOf('ID Pessoa');
  assert.match(participantes.rows[1][pessoaCol], /^PES-/);
  assert.equal(participantes.rows[2][pessoaCol], participantes.rows[1][pessoaCol]);
});

test('CPF igual em outro protocolo reutiliza automaticamente o ID Pessoa confirmado', () => {
  const participantes = new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status', 'Telefone', 'CPF', 'Obs', 'ID Pessoa'],
    [1, 'Pessoa A', '', '', 'P-001', 'Estudo A', '', '', 'Falha de Triagem', '', '52998224725', '', 'PES-EXISTENTE']
  ]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: participantes }), [{ nome: 'Estudo A' }, { nome: 'Estudo B' }]);
  const payload = { sexoNascimento: 'Não informado', nome: 'Pessoa A', idParticipante: 'P-900', projeto: 'Estudo B', status: 'Ativo', cpf: '529.982.247-25' };

  const warning = context.salvarDadosParticipante(payload);
  assert.equal(warning.matchType, 'cpf');
  assert.equal(warning.allowDistinctPerson, false);
  assert.equal(context.salvarDadosParticipante(Object.assign({}, payload, {
    confirmarNomeDuplicado: true,
    vincularPessoaCadastroId: warning.existing.id
  })), 'Participante cadastrado com sucesso');

  const pessoaCol = participantes.rows[0].indexOf('ID Pessoa');
  assert.equal(participantes.rows[2][pessoaCol], 'PES-EXISTENTE');
});

test('homonimo sem CPF pode ser confirmado como outra pessoa', () => {
  const participantes = new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status', 'Telefone', 'CPF', 'Obs', 'ID Pessoa'],
    [1, 'Pessoa A', '', '', 'P-001', 'Estudo A', '', '', 'Ativo', '', '', '', 'PES-ANTERIOR']
  ]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: participantes }), [{ nome: 'Estudo A' }, { nome: 'Estudo B' }]);
  const payload = { sexoNascimento: 'Não informado', nome: 'Pessoa A', idParticipante: 'P-002', projeto: 'Estudo B', status: 'Ativo' };

  const warning = context.salvarDadosParticipante(payload);
  assert.equal(warning.allowDistinctPerson, true);
  assert.equal(context.salvarDadosParticipante(Object.assign({}, payload, {
    confirmarNomeDuplicado: true,
    criarPessoaDistinta: true
  })), 'Participante cadastrado com sucesso');

  const pessoaCol = participantes.rows[0].indexOf('ID Pessoa');
  assert.match(participantes.rows[2][pessoaCol], /^PES-/);
  assert.notEqual(participantes.rows[2][pessoaCol], 'PES-ANTERIOR');
});

test('nome ambiguo exige escolha explicita da participação que identifica a pessoa', () => {
  const participantes = new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status', 'Telefone', 'CPF', 'Obs', 'ID Pessoa'],
    [1, 'Pessoa A', '', '', 'P-001', 'Estudo A', '', '', 'Ativo', '', '', '', 'PES-UM'],
    [2, 'Pessoa A', '', '', 'P-002', 'Estudo B', '', '', 'Falha de Triagem', '', '', '', 'PES-DOIS']
  ]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: participantes }), [{ nome: 'Estudo A' }, { nome: 'Estudo B' }, { nome: 'Estudo C' }]);
  const payload = { sexoNascimento: 'Não informado', nome: 'Pessoa A', idParticipante: 'P-003', projeto: 'Estudo C', status: 'Ativo' };

  const warning = context.salvarDadosParticipante(payload);
  assert.equal(warning.matches.length, 2);
  assert.equal(context.salvarDadosParticipante(Object.assign({}, payload, {
    confirmarNomeDuplicado: true,
    vincularPessoaCadastroId: '2'
  })), 'Participante cadastrado com sucesso');

  const pessoaCol = participantes.rows[0].indexOf('ID Pessoa');
  assert.equal(participantes.rows[3][pessoaCol], 'PES-DOIS');
});

test('mesmo CPF nao pode ser confirmado como pessoa distinta', () => {
  const participantes = new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status', 'Telefone', 'CPF'],
    [1, 'Pessoa A', '', '', 'P-001', 'Estudo A', '', '', 'Ativo', '', '52998224725']
  ]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: participantes }), [{ nome: 'Estudo A' }, { nome: 'Estudo B' }]);
  assert.throws(() => context.salvarDadosParticipante({
    nome: 'Pessoa B', idParticipante: 'P-002', projeto: 'Estudo B', status: 'Ativo', cpf: '52998224725',
    confirmarNomeDuplicado: true, criarPessoaDistinta: true
  }), /mesmo CPF/);
  assert.equal(participantes.rows.length, 2);
  assert.equal(participantes.rows[0].indexOf('ID Pessoa'), -1);
  assert.equal(participantes.writes, 0);
});

test('nova participação direta parte do cadastro encerrado e preserva o vínculo da pessoa', () => {
  const participantes = new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status', 'Telefone', 'CPF', 'Obs', 'ID Pessoa'],
    [1, 'Pessoa A', '', '', '076-05-007', 'AHEAD-MERIT', '', '', 'Falha de Triagem', '', '52998224725', '', 'PES-EXISTENTE']
  ]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: participantes }), [{ nome: 'AHEAD-MERIT' }, { nome: 'SUNSCAPE' }]);

  assert.equal(context.salvarDadosParticipante({
    sexoNascimento: 'Não informado', nome: 'Pessoa A', idParticipante: 'SUN-001', projeto: 'SUNSCAPE', status: 'Pré-Triagem', cpf: '52998224725',
    novaParticipacaoDireta: true, vincularPessoaCadastroId: '1'
  }), 'Participante cadastrado com sucesso');

  const pessoaCol = participantes.rows[0].indexOf('ID Pessoa');
  assert.equal(participantes.rows.length, 3);
  assert.equal(participantes.rows[1][5], 'AHEAD-MERIT');
  assert.equal(participantes.rows[1][8], 'Falha de Triagem');
  assert.equal(participantes.rows[2][5], 'SUNSCAPE');
  assert.equal(participantes.rows[2][pessoaCol], 'PES-EXISTENTE');
});

test('nova participação é bloqueada enquanto a pessoa possui participação ativa', () => {
  const participantes = new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status', 'Telefone', 'CPF', 'Obs', 'ID Pessoa'],
    [1, 'Pessoa A', '', '', 'P-001', 'Estudo A', '', '', 'Ativo', '', '52998224725', '', 'PES-A']
  ]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: participantes }), [{ nome: 'Estudo A' }, { nome: 'Estudo B' }]);

  assert.throws(() => context.salvarDadosParticipante({
    sexoNascimento: 'Não informado', nome: 'Pessoa A', idParticipante: 'P-002', projeto: 'Estudo B', status: 'Pré-Triagem', cpf: '52998224725',
    novaParticipacaoDireta: true, vincularPessoaCadastroId: '1'
  }), /Encerre a participação atual/);
  assert.equal(participantes.rows.length, 2);
  assert.equal(participantes.writes, 0);
});

function agendaCancellationContext(sheet) {
  const web = readProjectFile('WebApp.gs');
  const helpers = between(web, 'function agendaNormalizeCancelamentoMotivo_(', 'function agendaPostVisitValue_(');
  const cancellation = between(web, 'function cancelarAgendaEvento(', 'function atualizarStatusRequisicaoAgenda(');
  const calls = { notifications: 0, audits: 0 };
  const context = vm.createContext({
    AGENDA_CFG: { lastCol: 5, idx: { status: 1, obs: 2, labCentral: 3 }, col: { status: 2, obs: 3, labCentral: 4 } },
    normText_: (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase(),
    codexAssertCanWrite_: () => ({ ok: true }),
    codexWithDocumentLock_: (_name, callback) => callback(),
    SpreadsheetApp: { getActiveSpreadsheet: () => ({}), flush: () => {} },
    getAgendaSheet_: () => sheet,
    encontrarLinhaPorId: (_sheet, id) => id === 'EVT-1' ? 2 : 0,
    aplicarLogicaCancelamento_: () => {},
    agendaInvalidateDateIndexCache_: () => {},
    agendaInvalidateWindowCache_: () => {},
    verificarNotificacoes_: () => { calls.notifications++; },
    codexWriteAuditChanges_: () => { calls.audits++; },
    agendaAuditChangesFromRows_: () => [{ field: 'Status' }],
    agendaRowToObject_: (row, rowIndex) => ({ id: row[0], status: row[1], rowIndex }),
    Session: { getActiveUser: () => ({ getEmail: () => 'teste@example.invalid' }) }
  });
  vm.runInContext(helpers + '\n' + cancellation, context);
  return { context, calls };
}

test('fluxo completo cancela evento, registra motivo, notifica e audita', () => {
  const sheet = new FakeSheet('Agenda', [
    ['ID', 'Status', 'Obs', 'Lab', 'Outro'],
    ['EVT-1', 'Agendado', 'Observacao anterior', 'Sim', '']
  ]);
  const { context, calls } = agendaCancellationContext(sheet);
  const result = context.cancelarAgendaEvento('EVT-1', { categoria: 'Participante', motivo: 'Desistencia' });

  assert.equal(result.ok, true);
  assert.equal(sheet.rows[1][1], 'Cancelado');
  assert.match(sheet.rows[1][2], /Categoria: Participante.*Motivo: Desistencia/);
  assert.equal(calls.notifications, 1);
  assert.equal(calls.audits, 1);
});

test('cancelamento sem motivo nao escreve nem notifica', () => {
  const sheet = new FakeSheet('Agenda', [
    ['ID', 'Status', 'Obs', 'Lab', 'Outro'],
    ['EVT-1', 'Agendado', '', 'Sim', '']
  ]);
  const { context, calls } = agendaCancellationContext(sheet);
  assert.throws(() => context.cancelarAgendaEvento('EVT-1', {}), /motivo do cancelamento/);
  assert.equal(sheet.writes, 0);
  assert.equal(sheet.rows[1][1], 'Agendado');
  assert.equal(calls.notifications, 0);
});

function transportSyncContext(sheet) {
  const source = readProjectFile('TransporteCodexConfig.gs');
  const sync = between(source, 'function transporteSincronizarAgenda_(', 'function importarTransporteCodex(');
  const context = vm.createContext({
    AGENDA_CFG: { idx: {
      c1: { nome: 0, temp: 1, status: 2, awb: 3, material: 4, matBio: 5, destino: 6 },
      c2: { nome: 7, temp: 8, status: 9, awb: 10, material: 11, matBio: 12, destino: 13 },
      c3: { nome: 14, temp: 15, status: 16, awb: 17, material: 18, matBio: 19, destino: 20 },
      cb: { nome: 21, temp: 22, status: 23, awb: 24, material: 25, matBio: 26, destino: 27 }
    } },
    transporteAgendaLinkFromRef_: () => ({ idAgenda: '', agendaSlot: '' }),
    transporteLapStart_: () => Object.assign(() => {}, { reset() {} }),
    normalizarSlotTransporteCodex_: (slot) => String(slot),
    getAgendaSheet_: () => sheet,
    encontrarLinhaPorId: () => 2,
    transporteMateriaisParaAgenda_: () => ({ summary: '', json: '' }),
    normalizarAwbCourier_: (value) => String(value || '').replace(/\W/g, '').toUpperCase(),
    normText_: (value) => String(value || '').trim().toLowerCase(),
    agendaSetAwbValue_: (range, value) => range.setValue(value),
    codexWriteAuditChanges_: () => {},
    agendaInvalidateWindowCache_: () => {},
    SpreadsheetApp: { flush: () => {} }
  });
  vm.runInContext(sync, context);
  return context;
}

test('fluxo completo sincroniza Transporte sem sobrescrever AWB existente', () => {
  const row = Array(28).fill('');
  row[0] = 'DHL';
  row[2] = 'Nao agendado';
  row[3] = '1111111111';
  const sheet = new FakeSheet('Agenda', [Array(28).fill(''), row]);
  const context = transportSyncContext(sheet);
  const result = context.transporteSincronizarAgenda_({
    idAgenda: 'EVT-1', agendaSlot: '1', awb: '2222222222', destino: 'Lab Teste',
    temperatura: 'CONGELADO', status: 'Agendado', materiais: []
  });

  assert.equal(sheet.rows[1][3], '1111111111');
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /nao foi sobrescrita/);
  assert.equal(sheet.rows[1][2], 'Agendado');
  assert.equal(sheet.rows[1][6], 'Lab Teste');
});

test('sincronizacao le a linha da Agenda uma vez, antes de qualquer escrita', () => {
  const row = Array(28).fill('');
  row[0] = 'MARKEN';
  const sheet = new FakeSheet('Agenda', [Array(28).fill(''), row]);
  const ops = [];
  const getRange = sheet.getRange.bind(sheet);
  sheet.getRange = (...args) => {
    const range = getRange(...args);
    for (const name of ['getValue', 'getValues', 'getDisplayValue', 'getDisplayValues']) {
      const original = range[name] && range[name].bind(range);
      if (original) range[name] = () => { ops.push('read'); return original(); };
    }
    for (const name of ['setValue', 'setValues']) {
      const original = range[name].bind(range);
      range[name] = (...values) => { ops.push('write'); return original(...values); };
    }
    return range;
  };
  const context = transportSyncContext(sheet);
  let backupAwb;
  context.agendaAtualizarBackupAwbVinculado_ = (_agenda, _linha, awb) => { backupAwb = awb; };
  context.transporteMateriaisParaAgenda_ = () => ({ summary: 'Soro', json: '[{"tipo":"soro"}]' });
  const result = context.transporteSincronizarAgenda_({
    idAgenda: 'EVT-1', agendaSlot: '1', awb: '2222222222', destino: 'Lab Teste',
    temperatura: 'CONGELADO', status: 'Agendado', materiais: [{}]
  });
  const firstWrite = ops.indexOf('write');
  assert.ok(firstWrite > 0);
  assert.equal(ops.slice(firstWrite).indexOf('read'), -1, ops.join(','));
  assert.deepEqual([3, 6, 1, 2, 4, 5].map(c => sheet.rows[1][c]), ['2222222222', 'Lab Teste', 'CONGELADO', 'Agendado', 'Soro', '[{"tipo":"soro"}]']);
  assert.equal(backupAwb, '2222222222');
  assert.equal(result.campos.length, 6);
});

test('histórico só registra atualização concluída depois da persistência e ignora gravação falha', () => {
  const sheet = new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status', 'Telefone', 'CPF', 'Obs', 'ID Pessoa'],
    [1, 'Pessoa A', '', '', 'P-1', 'Estudo A', '', '', 'Ativo', '', '', '', 'PES-A']
  ]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: sheet }), [{ nome: 'Estudo A' }]);
  const events = [];
  context.codexWriteAuditLog_ = (action, module, id) => {
    assert.equal(sheet.rows[1][9], '54999999999');
    events.push([action, module, id]);
  };
  const data = { id: '1', sexoNascimento: 'Não informado', nome: 'Pessoa A', idParticipante: 'P-1', projeto: 'Estudo A', status: 'Ativo', telefone: '54999999999' };
  assert.equal(context.salvarDadosParticipante(data), 'Participante atualizado com sucesso');
  assert.deepEqual(events, [['atualizarCadastroParticipanteConcluido', 'Cadastros', '1']]);
  const getRange = sheet.getRange.bind(sheet);
  sheet.getRange = (...args) => {
    const range = getRange(...args);
    range.setValues = () => { throw new Error('Falha de gravação simulada'); };
    return range;
  };
  assert.throws(() => context.salvarDadosParticipante(data), /Falha de gravação simulada/);
  assert.equal(events.length, 1);
});


test('sexo no nascimento é obrigatório antes de escrever, aceita as três opções e preserva omissão legada', () => {
  for (const sexo of [undefined, '', 'Outro', 'masculino', '<img src=x>']) {
    const sheet = new FakeSheet('Participantes', [['ID','Nome','Nascimento','Idade','ID Participante','Projeto','Braço','Última visita','Status','Telefone','CPF','Obs']]);
    const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: sheet }), ['Estudo']);
    assert.throws(() => context.salvarDadosParticipante({ nome:'Pessoa', projeto:'Estudo', status:'Ativo', idParticipante:'P1', sexoNascimento:sexo }), /sexo no nascimento/);
    assert.equal(sheet.writes, 0);
  }
  for (const sexo of ['Masculino','Feminino','Não informado']) {
    const sheet = new FakeSheet('Participantes', [['ID','Nome','Nascimento','Idade','ID Participante','Projeto','Braço','Última visita','Status','Telefone','CPF','Obs']]);
    const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: sheet }), ['Estudo']);
    const payload = { nome:'Pessoa', projeto:'Estudo', status:'Ativo', idParticipante:'P1', sexoNascimento:sexo };
    assert.match(context.salvarDadosParticipante(payload), /cadastrado/);
    const column = sheet.rows[0].indexOf('Sexo no nascimento');
    assert.equal(sheet.rows[1][column], sexo);
    delete payload.sexoNascimento;
    payload.id = '1';
    assert.match(context.salvarDadosParticipante(payload), /atualizado/);
    assert.equal(sheet.rows[1][column], sexo);
    const before = sheet.writes;
    assert.throws(() => context.salvarDadosParticipante({ ...payload, sexoNascimento:'' }), /sexo no nascimento/);
    assert.equal(sheet.writes, before);
  }
});

test('edição grava dados pessoais em todas as participações da mesma pessoa e preserva os dados de cada protocolo', () => {
  const header = ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braco', 'Ultima visita', 'Status', 'Telefone', 'CPF', 'Obs',
    'Banco', 'Agência', 'Conta corrente', 'ID Pessoa', 'Sexo no nascimento'];
  const participantes = new FakeSheet('Participantes', [
    header,
    [10, 'Pessoa Dois Estudos', '1954-05-03', '', 'ANT-1', 'Estudo Antigo', 'Braço X', '', 'Falha de Pré-Triagem', '', '', 'Obs antiga', '', '', '', 'PES-A', 'Masculino'],
    [11, 'Pessoa Dois Estudos', '1994-05-03', '', 'NOV-1', 'Estudo Novo', '', '', 'Em Triagem', '', '', 'Obs nova', '', '', '', 'PES-A', 'Masculino'],
    [12, 'Outra Pessoa', '', '', 'NOV-2', 'Estudo Novo', '', '', 'Ativo', '', '', '', 'Banco Alheio', '', '', 'PES-B', 'Feminino']
  ]);
  const agenda = new FakeSheet('Agenda', [
    ['Participante', 'ID Participante', 'Projeto', 'ID Cadastro Participante'],
    ['Pessoa Dois Estudos', 'ANT-1', 'Estudo Antigo', 10]
  ]);
  const { context } = cadastroContext(new FakeSpreadsheet({ Participantes: participantes, Agenda: agenda }),
    [{ nome: 'Estudo Antigo' }, { nome: 'Estudo Novo' }]);
  context.AGENDA_CFG = { idx: { participante: 0, idParticipante: 1, projeto: 2, participanteCadastroId: 3 }, lastCol: 4 };
  context.getAgendaSheetForRead_ = () => agenda;

  const resposta = context.salvarDadosParticipante({
    id: 11, sexoNascimento: 'Masculino', nome: 'Pessoa Dois Estudos Corrigida', dataNascimento: '1994-05-03',
    idParticipante: 'NOV-1', projeto: 'Estudo Novo', status: 'Em Triagem', telefone: '(54) 99999-0000',
    cpf: '52998224725', banco: 'Banco de Teste', agencia: '0001', contaCorrente: '12345-6', observacoes: 'Obs nova'
  });
  assert.match(resposta, /também em 1 outra participação/);

  const antiga = participantes.rows[1];
  const col = name => header.indexOf(name);
  assert.equal(antiga[1], 'Pessoa Dois Estudos Corrigida');
  assert.equal(new Date(antiga[2]).getFullYear(), 1994);
  assert.equal(antiga[9], '(54) 99999-0000');
  assert.equal(antiga[10], '529.982.247-25');
  assert.equal(antiga[col('Banco')], 'Banco de Teste');
  assert.equal(antiga[col('Conta corrente')], '12345-6');
  // Dados do protocolo antigo ficam como estavam.
  assert.deepEqual([antiga[4], antiga[5], antiga[6], antiga[8], antiga[11]], ['ANT-1', 'Estudo Antigo', 'Braço X', 'Falha de Pré-Triagem', 'Obs antiga']);
  // Referências da participação antiga acompanham o nome novo.
  assert.equal(agenda.rows[1][0], 'Pessoa Dois Estudos Corrigida');
  // Outra pessoa não é tocada.
  assert.equal(participantes.rows[3][1], 'Outra Pessoa');
  assert.equal(participantes.rows[3][col('Banco')], 'Banco Alheio');
});
