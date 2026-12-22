'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runFiles, readProjectFile } = require('./helpers/load-app-script');
const { FakeSheet, FakeSpreadsheet } = require('./helpers/fake-spreadsheet');
const { fakeDocumentLock } = require('./helpers/fake-document-lock');

const HOJE = '2026-12-07';
const USERS = ['Email', 'Nome', 'Perfil', 'Ativo', 'Aniversário (MM-DD)', 'Formação', 'Registro no Conselho Profissional', 'Pode solicitar exames',
  'Acesso à Farmácia', 'Estudos da Farmácia (JSON)', 'Acesso ao estoque comum da Farmácia', 'Escopo dos estudos da Farmácia', 'Acesso ao Regulatório'];
const usuario = (email, perfil, regulatorio) => [email, 'Pessoa', perfil, 'Sim', '', '', '', 'Sim', '', '', '', '', regulatorio];
const projeto = (id, nome, codigo, status) => Object.assign(Array(17).fill(''), { 0: id, 1: nome, 2: codigo, 5: 'Dra. Fictícia', 13: status || 'Ativo', 16: 'Título de ' + nome });
const plain = (valor) => JSON.parse(JSON.stringify(valor));
const id = (n) => 'teste-registro-' + String(n).padStart(4, '0');

function setup(opts = {}) {
  const lock = fakeDocumentLock();
  const estado = { email: opts.email || 'edita@example.invalid', auditoria: [], mudancas: [], uuid: 0, lock: lock.state };
  const server = runFiles(['WebApp.gs', 'Regulatorio.gs', 'RegulatorioEquipe.gs', 'RegulatorioWord.gs', 'RegulatorioTermos.gs', 'RegulatorioSusarAta.gs', 'RegulatorioTreinamentos.gs', 'RegulatorioTreinamentoFg181.gs'], {
    LockService: lock.LockService, Logger: { log() {} }, MimeType: { PDF: 'application/pdf' },
    Session: { getActiveUser: () => ({ getEmail: () => estado.email }), getScriptTimeZone: () => 'America/Sao_Paulo' },
    Utilities: { formatDate: (data, fuso, formato) => (formato === 'yyyy-MM-dd' ? HOJE : HOJE + ' 10:00'), base64Encode: () => 'UERG', getUuid: () => 'uuid-' + String(++estado.uuid).padStart(12, '0'),
      base64Decode: (texto) => [...Buffer.from(texto, 'base64')].map((b) => (b > 127 ? b - 256 : b)), newBlob: (dados, tipo, nome) => ({ dados, tipo, nome }),
      zip: (blobs, nome) => { estado.word = Object.fromEntries(blobs.map((b) => [b.nome, b.dados])); estado.html = estado.word['word/document.xml']; return { nome, getBytes: () => [1] }; } },
    HtmlService: { createHtmlOutput: (html) => { estado.html = html; return { getBlob: () => ({ getAs: () => ({ getBytes: () => [1] }) }) }; } }
  });
  const ss = new FakeSpreadsheet({
    Users: new FakeSheet('Users', [opts.usersHeader || USERS, usuario('edita@example.invalid', 'user', 'edita'), usuario('consulta@example.invalid', 'user', ''),
      usuario('leitura@example.invalid', 'readonly', 'edita'), usuario('admin@example.invalid', 'admin', '')]),
    Projetos: new FakeSheet('Projetos', [Array(17).fill('h'), projeto('P1', 'ALFA', 'ALF-001'), projeto('P2', 'BETA', 'BET-002'), projeto('P3', 'GAMA', 'GAM-003', 'Concluído')]),
    Participantes: new FakeSheet('Participantes', [Array(9).fill('h'), ['', '', '', '', '', 'ALFA', '', '', 'Ativo'], ['', '', '', '', '', 'ALFA', '', '', 'Falha de triagem']]),
    // Cadastro | Médicos: A=id, B=nome, C=especialidade, D=CPF, E=CREMERS, F=telefone, G=email.
    '🩺 Médicos': new FakeSheet('🩺 Médicos', [['ID', 'Nome', 'Especialidade', 'CPF', 'CREMERS', 'Telefone', 'Email'],
      ['MED-1', 'Dra. Ana Fictícia', 'Cardiologia', '', '12345', '', 'ana@example.invalid'], ['MED-2', 'Dr. Bruno Fictício', 'Oncologia', '', '', '', 'bruno@example.invalid']])
  });
  ss.getSheets().forEach((sheet, i) => { sheet.getSheetId = () => i + 1; });
  server.getCodexSpreadsheet_ = () => ss;
  server.codexWriteAuditLog_ = (...args) => estado.auditoria.push(args);
  server.codexWriteAuditChangesBatch_ = (itens) => estado.mudancas.push(...itens);
  server.getAgendaFeriadosPendenciasMap_ = () => ({ '2026-12-08': true, '--12-25': true });
  server.reqExamesLogoSrc_ = () => '';
  // ConfigApp: especialidades ativas de Médicos; caches das referências da Agenda só registrados.
  server.getConfigValues_ = (grupo, chave, padrao) => (grupo === 'Médicos' && chave === 'Especialidade' ? ['Cardiologia', 'Oncologia', 'Pesquisa Clínica'] : padrao);
  estado.caches = [];
  server.clearCodexRuntimeCaches_ = (...args) => estado.caches.push(args);
  return { server, ss, estado, painel: () => plain(server.getRegulatorioPainel()) };
}

function comFicha(extra) {
  const f = setup();
  f.server.salvarRegulatorioEstudo(Object.assign({ id: 'P1', versao: '', caae: '12345678900001234', papel: 'participante', dataSubmissao: '2026-06-15', dataAprovacao: '2026-07-20',
    basePrimeiroRelatorio: 'submissao' }, extra));
  return f;
}

const TOTAIS = { selecionados: 10, randomizados: 8, excluidosSelecao: 2, randomizadosExcluidos: 0, ativos: 6, concluiram: 1, retirados: 1, obitos: 0, eagTotal: 2, eagPeriodo: 1 };
// Valor na tabela de totais do Word: o texto seguinte ao rótulo.
const totalWord = (xml, rotulo) => { const textos = [...xml.matchAll(/<w:t [^>]*>([^<]*)</g)].map((m) => m[1]); return textos[textos.indexOf(rotulo) + 1]; };
const RELATORIO = { projetoId: 'P1', versao: '', totais: TOTAIS, eagOpcao: 'anexos', consolidado: { hospitalizacao: ['', '2'] }, situacaoEstudo: 'Em andamento', investigador: 'Dra. Fictícia', referencia: 'Estudo <ALFA>' };

test('leitura não cria abas; só o acesso próprio do Regulatório altera', () => {
  const { server, ss, estado } = setup();
  const abas = Object.keys(ss.sheets).length;
  assert.equal(server.getRegulatorioPainel().podeEditar, true);
  for (const email of ['consulta@example.invalid', 'leitura@example.invalid', 'admin@example.invalid']) {
    estado.email = email;
    assert.equal(server.getRegulatorioPainel().podeEditar, false, email);
    const escritas = Object.keys(server).filter((n) => typeof server[n] === 'function' && /^(salvar|cancelar|registrar|numerar|prorrogar|excluir|enviar|buscar|anexar)Regulatorio/.test(n));
    assert.equal(escritas.length, 19);
    escritas.forEach((nome) => assert.throws(() => server[nome]({ id: id(1), cartaId: id(2) }), /não tem permissão/, email + ' ' + nome));
  }
  estado.email = 'fora@example.invalid';
  ['getRegulatorioPainel', 'getRegulatorioContagem', 'gerarRegulatorioRelatorio', 'gerarRegulatorioCarta', 'gerarRegulatorioSusarAta', 'gerarRegulatorioTreinamentoFg181'].forEach((nome) => assert.throws(() => server[nome]('P1'), /nao esta autorizado/, nome));
  assert.equal(Object.keys(ss.sheets).length, abas);
  assert.equal(estado.lock.acquired, 0);
});

test('valor "edita" sob outro cabeçalho não concede acesso, e a retirada durante a espera vale', () => {
  const outra = setup({ usersHeader: USERS.slice(0, 12).concat('Outra coluna') });
  assert.equal(outra.server.getRegulatorioPainel().podeEditar, false);
  const { server, ss, estado } = setup();
  estado.lock.onAcquire = () => { ss.sheets.Users.rows[1][12] = ''; };
  assert.throws(() => server.salvarRegulatorioEstudo({ id: 'P1', versao: '' }), /não tem permissão/);
  assert.equal(ss.getSheetByName('Regulatorio_Estudos'), null);
});

test('Usuários: campo omitido preserva a coluna M, e ela só é criada quando o acesso muda', () => {
  const f = setup({ usersHeader: USERS.slice(0, 12) });
  f.estado.email = 'admin@example.invalid';
  f.server.codexInvalidatePageLoadAclCache_ = () => {};
  f.server.codexGetTeamBirthdays_ = () => [];
  f.ss.sheets.Users.rows.slice(1).forEach((linha) => { linha.length = 12; });
  const base = { rowIndex: 3, originalEmail: 'consulta@example.invalid', email: 'consulta@example.invalid', name: 'Pessoa', role: 'user', ativo: 'Sim' };
  f.server.salvarUsuarioAdmin(Object.assign({}, base, { regulatorioEdita: false, regulatorioOriginal: false }));
  assert.equal(f.ss.sheets.Users.rows[0][12], undefined);
  assert.equal(f.server.salvarUsuarioAdmin(Object.assign({}, base, { regulatorioEdita: true, regulatorioOriginal: false })).regulatorioEdita, true);
  assert.equal(f.ss.sheets.Users.rows[0][12], 'Acesso ao Regulatório');
  assert.equal(f.ss.sheets.Users.rows[2][12], 'edita');
  f.server.salvarUsuarioAdmin(base);
  assert.equal(f.ss.sheets.Users.rows[2][12], 'edita');
  assert.throws(() => f.server.salvarUsuarioAdmin(Object.assign({}, base, { regulatorioEdita: false, regulatorioOriginal: false })), /Regulatório mudou/);
  assert.equal(plain(f.server.getUsersAdminList()).find((u) => u.email === base.email).regulatorioEdita, true);
});

test('datas: meses sem transbordo e dias úteis com feriados', () => {
  const { server } = setup();
  assert.equal(server.regSomarMeses_('2026-08-31', 6), '2027-02-28');
  assert.equal(server.regSomarMeses_('2027-08-31', 6), '2028-02-29');
  assert.equal(server.regSomarMeses_('2026-12-15', 12), '2027-12-15');
  assert.equal(server.regSomarDiasUteis_('2026-12-04', 2, { '2026-12-08': true }), '2026-12-09');
  assert.equal(server.regSomarDiasUteis_('2026-12-24', 1, { '--12-25': true }), '2026-12-28');
  assert.equal(server.regIsoValida_('2026-02-30'), false);
});

test('prazo: base por estudo no 1º relatório, último envio depois, e final encerra', () => {
  const { server, painel } = comFicha();
  let ficha = painel().estudos[0];
  assert.equal(ficha.caae, '12345678.9.0000.1234');
  assert.deepEqual([ficha.prazoRelatorio.prazo, ficha.prazoRelatorio.dias, ficha.prazoRelatorio.situacao], ['2026-12-31', 24, 'proximo']);
  server.salvarRegulatorioEstudo({ id: 'P1', versao: '1', basePrimeiroRelatorio: 'aprovacao' });
  ficha = painel().estudos[0];
  assert.equal(ficha.prazoRelatorio.prazo, '2027-01-31');
  assert.equal(ficha.caae, '12345678.9.0000.1234', 'campo omitido não apaga');
  server.registrarRegulatorioRelatorioAnterior({ id: id(1), projetoId: 'P1', tipo: 'parcial', enviadoEm: '2026-05-10', totais: {} });
  ficha = painel().estudos[0];
  assert.deepEqual([ficha.prazoRelatorio.prazo, ficha.prazoRelatorio.situacao, ficha.prazoRelatorio.origem], ['2026-11-30', 'vencido', 'ultimo_envio']);
  assert.equal(painel().tarefas[0].dias, -7);
  server.registrarRegulatorioRelatorioAnterior({ id: id(2), projetoId: 'P1', tipo: 'final', enviadoEm: '2026-12-01', totais: {} });
  assert.equal(painel().estudos[0].prazoRelatorio.situacao, 'encerrado');
  assert.deepEqual(painel().tarefas, []);
});

test('prazo do relatório: até o fim do mês da data calculada, sem atrasar o aviso', () => {
  const { server } = setup();
  const prazo = (base, hoje) => plain(server.regPrazoRelatorio_({ id: 'P1', acompanhar: 'Sim', basePrimeiroRelatorio: 'submissao', dataSubmissao: base }, [], hoje));
  const dezembro = prazo('2026-06-01', '2026-12-08');
  assert.deepEqual([dezembro.calculada, dezembro.prazo, dezembro.dias, dezembro.situacao], ['2026-12-01', '2026-12-31', 23, 'proximo']);
  assert.deepEqual([prazo('2026-06-01', '2026-12-31').dias, prazo('2026-06-01', '2026-12-31').situacao], [0, 'proximo']);
  assert.deepEqual([prazo('2026-06-01', '2027-01-01').dias, prazo('2026-06-01', '2027-01-01').situacao], [-1, 'vencido']);
  assert.equal(prazo('2027-08-31', '2027-12-01').prazo, '2028-02-29');
  assert.deepEqual([prazo('2026-06-01', '2026-10-17').situacao, prazo('2026-06-01', '2026-10-16').situacao], ['proximo', 'em_dia'], '45 dias antes da data calculada');
});

test('submissão inicial do coordenador em análise: prazo do CEP e tarefa até a aprovação', () => {
  const { server, painel } = comFicha({ papel: 'coordenador', dataSubmissao: '2026-11-20', dataAprovacao: '' });
  // 40 dias úteis (aceite + parecer), sem 08/12 e 25/12.
  assert.equal(painel().estudos[0].prazoInicial, '2027-01-19');
  assert.deepEqual(painel().tarefas, [{ tipo: 'inicial', id: 'P1', projetoId: 'P1', titulo: 'Registrar a aprovação do CEP', detalhe: 'Submissão inicial', prazo: '2027-01-19', dias: 43, desde: '2026-11-20' }]);
  // Aprovação igual à submissão é análise em curso no coordenador.
  server.salvarRegulatorioEstudo({ id: 'P1', versao: painel().estudos[0].versao, dataAprovacao: '2026-11-20' });
  assert.equal(painel().estudos[0].prazoInicial, '2027-01-19');
  server.salvarRegulatorioEstudo({ id: 'P1', versao: painel().estudos[0].versao, dataAprovacao: '2026-12-04' });
  assert.deepEqual([painel().estudos[0].prazoInicial, painel().tarefas], ['', []]);
  // No participante, o projeto chega aprovado pelo CEP do coordenador: sem prazo, e a tarefa é só arquivar o parecer
  // administrativo, como na aba Submissões em "Em andamento".
  server.salvarRegulatorioEstudo({ id: 'P1', versao: painel().estudos[0].versao, papel: 'participante', dataAprovacao: '' });
  assert.deepEqual([painel().estudos[0].prazoInicial, painel().tarefas], ['', [{ tipo: 'inicial', id: 'P1', projetoId: 'P1', titulo: 'Arquivar o parecer do CEP-UCS', detalhe: 'Submissão inicial', prazo: '', dias: null, desde: '2026-11-20' }]]);
  server.salvarRegulatorioEstudo({ id: 'P1', versao: painel().estudos[0].versao, dataAprovacao: '2026-12-04' });
  assert.deepEqual(painel().tarefas, []);
  // Antes da submissão ("A submeter"), também é tarefa.
  const aSubmeter = painel();
  aSubmeter.estudos[0] = { ...aSubmeter.estudos[0], dataSubmissao: '', dataAprovacao: '', dataAnuencia: '2026-11-10' };
  assert.deepEqual(plain(server.regTarefas_(aSubmeter, '2026-12-07')).map((t) => [t.titulo, t.desde, t.prazo]), [['Submeter ao CEP-UCS', '2026-11-10', '']]);
  // Histórico: com relatório enviado, a data que falta não vira cobrança.
  server.salvarRegulatorioEstudo({ id: 'P1', versao: painel().estudos[0].versao, papel: 'coordenador', dataAprovacao: '' });
  assert.equal(painel().tarefas.length, 1);
  server.registrarRegulatorioRelatorioAnterior({ id: id(1), projetoId: 'P1', tipo: 'parcial', enviadoEm: '2026-12-01', totais: {} });
  assert.deepEqual([painel().estudos[0].prazoInicial, painel().tarefas.filter((t) => t.tipo === 'inicial')], ['', []]);
});

test('aguardando relatório final: fica em Para fazer sem atraso até o envio do final', () => {
  const { server, painel } = comFicha({ dataSubmissao: '2026-01-10' });
  assert.equal(painel().estudos[0].prazoRelatorio.situacao, 'vencido');
  const espera = { id: 'P1', versao: '1', acompanhar: 'Final', finalDesde: '2026-11-03', finalMotivo: 'Aguardando patrocinador, COV' };
  assert.throws(() => server.salvarRegulatorioEstudo(Object.assign({}, espera, { finalDesde: '' })), /desde quando e por que/);
  assert.throws(() => server.salvarRegulatorioEstudo(Object.assign({}, espera, { finalMotivo: ' ' })), /desde quando e por que/);
  assert.throws(() => server.salvarRegulatorioEstudo(Object.assign({}, espera, { finalDesde: '2026-12-08' })), /Aguarda desde/);
  server.salvarRegulatorioEstudo(espera);
  assert.deepEqual(painel().estudos[0].prazoRelatorio, { situacao: 'aguarda_final', desde: '2026-11-03', motivo: 'Aguardando patrocinador, COV' });
  assert.deepEqual(painel().tarefas, [{ tipo: 'final', id: '', projetoId: 'P1', titulo: 'Enviar o relatório final', detalhe: 'Aguardando patrocinador, COV', prazo: '', dias: null, desde: '2026-11-03' }]);
  // Um parcial registrado depois completa o histórico sem devolver o estudo à cobrança do parcial.
  server.registrarRegulatorioRelatorioAnterior({ id: id(2), projetoId: 'P1', tipo: 'parcial', enviadoEm: '2026-10-10', totais: {} });
  assert.deepEqual(painel().tarefas.map((t) => t.tipo), ['final']);
  server.registrarRegulatorioRelatorioAnterior({ id: id(1), projetoId: 'P1', tipo: 'final', enviadoEm: '2026-12-07', totais: {} });
  assert.equal(painel().estudos[0].prazoRelatorio.situacao, 'encerrado');
  assert.deepEqual(painel().tarefas, []);
  server.salvarRegulatorioEstudo({ id: 'P1', versao: painel().estudos[0].versao, acompanhar: 'Sim' });
  assert.deepEqual([painel().estudos[0].finalDesde, painel().estudos[0].finalMotivo], ['', '']);
});

test('aba de estudos da versão 430: lida sem as colunas novas e completada na próxima gravação', () => {
  const { server, ss, painel } = comFicha();
  const aba = ss.getSheetByName('Regulatorio_Estudos');
  const novas = ['Aguarda_Final_Desde', 'Aguarda_Final_Motivo', 'Projeto_Principal_ID', 'Subestudo', 'Titulo_Subestudo', 'Data_Treinamento', 'Pendencia_Inicial_Em', 'Prorrogado_Base',
    'SUSAR_Regime', 'SUSAR_Periodicidade_Meses', 'SUSAR_Canal', 'SUSAR_Observacoes', 'SUSAR_Formato_Ata'];
  assert.deepEqual(plain(aba.rows[0].slice(17)), novas);
  aba.rows.forEach((linha) => { linha.length = 17; });
  assert.deepEqual([painel().estudos[0].prazoRelatorio.prazo, painel().estudos[0].finalDesde], ['2026-12-31', '']);
  assert.equal(aba.rows[0].length, 17, 'leitura não altera a aba');
  server.salvarRegulatorioEstudo({ id: 'P1', versao: '1', acompanhar: 'Final', finalDesde: '2026-11-03', finalMotivo: 'COV' });
  assert.deepEqual(plain(aba.rows[0].slice(17)), novas);
  assert.deepEqual(plain(aba.rows[1].slice(17)), ['2026-11-03', 'COV', '', '', '', '', '', '', '', '', '', '', '']);
  aba.rows[0][17] = 'Outra';
  assert.throws(() => painel(), /colunas diferentes/);
});

test('aba de estudos da versão 436: lida sem Data_Treinamento; a data manual é opcional, validada e gravada no fim', () => {
  const { server, ss, painel } = comFicha();
  const aba = ss.getSheetByName('Regulatorio_Estudos');
  aba.rows.forEach((linha) => { linha.length = 22; });
  assert.equal(painel().estudos[0].dataTreinamento, '');
  assert.equal(aba.rows[0].length, 22, 'leitura não altera a aba');
  assert.throws(() => server.salvarRegulatorioEstudo({ id: 'P1', versao: '1', dataTreinamento: '2026-12-31' }), /Equipe treinada em: a data não pode ser futura/);
  assert.throws(() => server.salvarRegulatorioEstudo({ id: 'P1', versao: '1', dataTreinamento: '31/07/2026' }), /Equipe treinada em: informe uma data válida/);
  server.salvarRegulatorioEstudo({ id: 'P1', versao: '1', dataTreinamento: '2026-08-03' });
  assert.deepEqual(plain(aba.rows[0].slice(22)), ['Data_Treinamento', 'Pendencia_Inicial_Em', 'Prorrogado_Base', 'SUSAR_Regime', 'SUSAR_Periodicidade_Meses', 'SUSAR_Canal', 'SUSAR_Observacoes', 'SUSAR_Formato_Ata']);
  assert.deepEqual(plain(aba.rows[1].slice(22)), ['2026-08-03', '', '', '', '', '', '', '']);
  // Campo omitido não apaga o valor.
  server.salvarRegulatorioEstudo({ id: 'P1', versao: '2', observacoes: 'Sem mudança no treinamento' });
  assert.equal(painel().estudos[0].dataTreinamento, '2026-08-03');
});

test('pendência do CEP na submissão inicial: opcional, entre a submissão e a aprovação, gravada no fim e mantida quando omitida', () => {
  const { server, ss, painel } = comFicha();
  const aba = ss.getSheetByName('Regulatorio_Estudos');
  aba.rows.forEach((linha) => { linha.length = 23; });
  assert.equal(painel().estudos[0].pendenciaInicialEm, '');
  assert.equal(aba.rows[0].length, 23, 'leitura não altera a aba');
  assert.throws(() => server.salvarRegulatorioEstudo({ id: 'P1', versao: '1', pendenciaInicialEm: '2026-06-10' }), /não pode ser anterior à submissão/);
  assert.throws(() => server.salvarRegulatorioEstudo({ id: 'P1', versao: '1', pendenciaInicialEm: '2026-07-25' }), /não pode ser posterior à aprovação/);
  assert.throws(() => server.salvarRegulatorioEstudo({ id: 'P1', versao: '1', pendenciaInicialEm: '31/07/2026' }), /Pendência do CEP em: informe uma data válida/);
  server.salvarRegulatorioEstudo({ id: 'P1', versao: '1', pendenciaInicialEm: '2026-07-01' });
  assert.deepEqual(plain(aba.rows[0].slice(23)), ['Pendencia_Inicial_Em', 'Prorrogado_Base', 'SUSAR_Regime', 'SUSAR_Periodicidade_Meses', 'SUSAR_Canal', 'SUSAR_Observacoes', 'SUSAR_Formato_Ata']);
  assert.deepEqual(plain(aba.rows[1].slice(23)), ['2026-07-01', '', '', '', '', '', '']);
  server.salvarRegulatorioEstudo({ id: 'P1', versao: '2', observacoes: 'Sem mudança na pendência' });
  assert.equal(painel().estudos[0].pendenciaInicialEm, '2026-07-01');
  // A aprovação não pode ir para antes da pendência registrada.
  assert.throws(() => server.salvarRegulatorioEstudo({ id: 'P1', versao: '3', dataAprovacao: '2026-06-20' }), /não pode ser posterior à aprovação/);
  server.salvarRegulatorioEstudo({ id: 'P1', versao: '3', pendenciaInicialEm: '' });
  assert.equal(painel().estudos[0].pendenciaInicialEm, '');
});

test('ficha: versão, CAAE, data-base e apelido de outro estudo', () => {
  const { server } = comFicha({ apelidos: ['Alfa Um', 'alfa-um'] });
  assert.throws(() => server.salvarRegulatorioEstudo({ id: 'P1', versao: '' }), /alterado por outro usuário/);
  assert.throws(() => server.salvarRegulatorioEstudo({ id: 'P2', versao: '', caae: '12345678.9.0000.1234' }), /outro projeto/);
  assert.throws(() => server.salvarRegulatorioEstudo({ id: 'P2', versao: '', caae: '123456789.9.0000.1234' }), /17 dígitos/);
  assert.throws(() => server.salvarRegulatorioEstudo({ id: 'P2', versao: '', basePrimeiroRelatorio: 'aprovacao' }), /data da aprovação/);
  assert.throws(() => server.salvarRegulatorioEstudo({ id: 'P2', versao: '', apelidos: ['ALFA UM'] }), /já identifica/);
  assert.throws(() => server.salvarRegulatorioEstudo({ id: 'P9', versao: '' }), /Cadastro de Projetos/);
  assert.deepEqual(plain(server.getRegulatorioPainel().estudos[0].apelidos), ['Alfa Um']);
});

test('cartas: continuam a planilha, reiniciam no ano, não repetem e não duplicam na repetição', () => {
  const { server, ss, painel } = setup();
  const carta = (n, extra) => Object.assign({ id: id(n), versao: '', data: HOJE, para: 'CEP-UCS', assunto: 'Notificação' }, extra);
  assert.throws(() => server.salvarRegulatorioCarta(carta(1)), /primeira carta/);
  assert.equal(server.salvarRegulatorioCarta(carta(1, { numero: '310', assunto: '=HYPERLINK("x")' })).numero, '310');
  assert.equal(server.salvarRegulatorioCarta(carta(2)).numero, '311');
  assert.match(server.salvarRegulatorioCarta(carta(2)).message, /já registrada/);
  assert.equal(painel().cartas.length, 2);
  assert.throws(() => server.salvarRegulatorioCarta(carta(3, { numero: '0310' })), /Já existe a carta 310/);
  assert.equal(server.salvarRegulatorioCarta(carta(4, { data: '2025-03-01' })).numero, '1', 'outro ano tem a própria sequência');
  server.cancelarRegulatorioCarta({ id: id(2), versao: '1', motivo: 'Engano' });
  assert.equal(server.salvarRegulatorioCarta(carta(5)).numero, '312', 'cancelada mantém o número ocupado');
  assert.throws(() => server.salvarRegulatorioCarta({ id: id(1), versao: '1', enviadaEm: '2026-12-08' }), /futura/);
  const aba = ss.getSheetByName('Regulatorio_Cartas');
  assert.ok(aba.numberFormats.every((n) => n.format === '@') && aba.numberFormats.length >= 5, 'texto literal, sem fórmula');
  assert.deepEqual(painel().tarefas.map((t) => t.id).sort(), [id(1), id(4), id(5)]);
});

test('emenda: treinamento antes da submissão e vigência conforme o papel', () => {
  const { server, painel } = comFicha();
  const nova = { id: id(1), versao: '', projetoId: 'P1', titulo: 'Emenda 1', recebidaEm: '2026-11-01' };
  assert.throws(() => server.salvarRegulatorioEmenda(Object.assign({}, nova, { submetidaEm: '2026-11-20' })), /Equipe treinada em/);
  server.salvarRegulatorioEmenda(nova);
  assert.equal(painel().emendas[0].etapa.etapa, 'recebida');
  const submeter = (extra) => server.salvarRegulatorioEmenda(Object.assign({ id: id(1), versao: '1', treinamentoEm: '2026-11-10', submetidaEm: '2026-11-20' }, extra));
  assert.throws(() => submeter(), /quando o CEP responsável aprovou/);
  assert.throws(() => submeter({ aprovadaCepEm: '2026-11-21' }), /não pode ser posterior à submissão/);
  submeter({ aprovadaCepEm: '2026-10-28' });
  let emenda = painel().emendas[0];
  assert.deepEqual([emenda.etapa.etapa, emenda.etapa.vigenteDesde, emenda.etapa.prazo], ['submetida', '2026-11-20', '']);
  // Mudar o papel na ficha não altera a emenda já registrada.
  server.salvarRegulatorioEstudo({ id: 'P1', versao: '1', papel: 'coordenador' });
  assert.equal(painel().emendas[0].etapa.vigenteDesde, '2026-11-20');
  assert.throws(() => server.salvarRegulatorioEmenda({ id: id(1), versao: '2', manifestacaoEm: '2026-12-01' }), /data e o tipo/);
  server.salvarRegulatorioEmenda({ id: id(1), versao: '2', manifestacaoEm: '2026-12-01', manifestacaoTipo: 'ciencia' });
  assert.equal(painel().emendas[0].etapa.etapa, 'concluida');

  server.salvarRegulatorioEmenda(Object.assign({}, nova, { id: id(2), treinamentoEm: '2026-11-10' }));
  server.salvarRegulatorioEmenda({ id: id(2), versao: '1', submetidaEm: '2026-12-01', manifestacaoEm: '2026-12-04', manifestacaoTipo: 'pendencia' });
  emenda = painel().emendas[1];
  assert.deepEqual([emenda.etapa.etapa, emenda.etapa.vigenteDesde, emenda.etapa.prazo], ['pendencia', '', '2026-12-21']);
  // Respondida no dia útil seguinte: o CEP retoma o saldo, 1 dia útil além dos 40 contados da submissão.
  server.salvarRegulatorioEmenda({ id: id(2), versao: '2', respostaEm: '2026-12-07' });
  assert.deepEqual([painel().emendas[1].etapa.etapa, painel().emendas[1].etapa.prazo], ['submetida', '2027-01-29']);
  // A tela envia também a resposta já gravada: outra pendência reabre o prazo, e o parecer é aceito.
  const correcao = { id: id(2), manifestacaoTipo: 'pendencia', respostaEm: '2026-12-07' };
  server.salvarRegulatorioEmenda(Object.assign({ versao: '3', manifestacaoEm: '2026-12-03' }, correcao));
  assert.equal(painel().emendas[1].respostaEm, '2026-12-07', 'corrigir a data da pendência mantém a resposta');
  server.salvarRegulatorioEmenda({ id: id(2), versao: '4', manifestacaoEm: '2026-12-05', manifestacaoTipo: 'aprovada', respostaEm: '2026-12-07' });
  assert.equal(painel().emendas[1].etapa.vigenteDesde, '2026-12-05');
  assert.throws(() => server.salvarRegulatorioEmenda(Object.assign({}, nova, { id: id(3), projetoId: 'P2' })), /cadastro do projeto antes/);
  // A equipe pode ter sido treinada antes de a emenda chegar oficialmente ao IPS.
  server.salvarRegulatorioEmenda(Object.assign({}, nova, { id: id(4), treinamentoEm: '2026-10-15' }));
  assert.equal(painel().emendas.find((e) => e.id === id(4)).treinamentoEm, '2026-10-15');
});

test('emenda: segunda pendência depois da resposta reabre o prazo', () => {
  const { server, painel } = comFicha({ papel: 'coordenador' });
  server.salvarRegulatorioEmenda({ id: id(1), versao: '', projetoId: 'P1', titulo: 'Emenda 1', recebidaEm: '2026-11-01', treinamentoEm: '2026-11-02', submetidaEm: '2026-11-03', manifestacaoEm: '2026-11-10', manifestacaoTipo: 'pendencia', respostaEm: '2026-11-12' });
  server.salvarRegulatorioEmenda({ id: id(1), versao: '1', manifestacaoEm: '2026-12-04', manifestacaoTipo: 'pendencia', respostaEm: '2026-11-12' });
  const emenda = painel().emendas[0];
  assert.deepEqual([emenda.respostaEm, emenda.etapa.etapa, emenda.etapa.prazo], ['', 'pendencia', '2026-12-21']);
});

test('emenda: implementação por segurança antecipa a vigência e mantém os passos pendentes', () => {
  const { server, painel } = comFicha();
  const salvar = (n, versao, campos) => server.salvarRegulatorioEmenda(Object.assign({ id: id(n), versao }, campos));
  const etapa = (n) => { const e = painel().emendas.find((item) => item.id === id(n)).etapa; return [e.etapa, e.vigenteDesde, e.proximo]; };
  const nova = { projetoId: 'P1', titulo: 'Emenda urgente', recebidaEm: '2026-11-10', segurancaEm: '2026-11-05' };
  salvar(1, '', nova);
  assert.deepEqual(etapa(1), ['recebida', '2026-11-05', 'Registrar o treinamento da equipe']);
  salvar(1, '1', { treinamentoEm: '2026-11-11' });
  assert.deepEqual(etapa(1), ['treinada', '2026-11-05', 'Registrar a aprovação do CEP responsável']);
  salvar(1, '2', { aprovadaCepEm: '2026-11-15' });
  assert.deepEqual(etapa(1), ['treinada', '2026-11-05', 'Submeter ao CEP-UCS']);
  assert.throws(() => salvar(1, '3', { submetidaEm: '2026-11-20', segurancaEm: '2026-11-20' }), /só se aplica antes da submissão/);
  salvar(1, '3', { submetidaEm: '2026-11-20' });
  assert.equal(etapa(1)[1], '2026-11-05');

  // Coordenador: o parecer do CEP é a aprovação; sem ela, a medida deixa de valer.
  server.salvarRegulatorioEstudo({ id: 'P1', versao: '1', papel: 'coordenador' });
  assert.throws(() => salvar(2, '', Object.assign({ aprovadaCepEm: '2026-11-15' }, nova)), /no parecer do CEP/);
  salvar(2, '', Object.assign({ treinamentoEm: '2026-11-11', submetidaEm: '2026-11-12' }, nova));
  assert.deepEqual(etapa(2), ['submetida', '2026-11-05', 'Arquivar o parecer do CEP']);
  salvar(2, '1', { manifestacaoEm: '2026-12-01', manifestacaoTipo: 'nao_aprovada' });
  assert.equal(etapa(2)[1], '');
});

test('emenda submetida antes do campo da aprovação continua editável, e a aba antiga ganha as colunas', () => {
  const { server, ss, painel } = comFicha();
  server.salvarRegulatorioEmenda({ id: id(1), versao: '', projetoId: 'P1', titulo: 'Emenda 1', recebidaEm: '2026-11-01', treinamentoEm: '2026-11-10', aprovadaCepEm: '2026-11-12', submetidaEm: '2026-11-20' });
  const aba = ss.getSheetByName('Regulatorio_Emendas');
  aba.rows.forEach((linha) => { linha.length = 20; });
  assert.equal(painel().emendas[0].etapa.vigenteDesde, '2026-11-20');
  server.salvarRegulatorioEmenda({ id: id(1), versao: '1', observacoes: 'Conferida', aprovadaCepEm: '' });
  assert.deepEqual([painel().emendas[0].observacoes, painel().emendas[0].aprovadaCepEm], ['Conferida', '']);
  assert.deepEqual(plain(aba.rows[0].slice(20)), ['Aprovada_CEP_Responsavel_Em', 'Implementada_Seguranca_Em', 'Aprovada_ANVISA', 'Treinamento_Nao_Se_Aplica']);
});

test('emenda: treinamento que não se aplica libera a submissão e pula o passo', () => {
  const { server, ss, painel } = comFicha();
  const nova = { projetoId: 'P1', titulo: 'Materiais de recrutamento', recebidaEm: '2026-11-01', treinamentoNa: 'Sim' };
  const salvar = (n, versao, campos) => server.salvarRegulatorioEmenda(Object.assign({ id: id(n), versao }, campos));
  assert.throws(() => salvar(1, '', Object.assign({}, nova, { treinamentoEm: '2026-11-02' })), /não os dois/);
  assert.throws(() => salvar(1, '', Object.assign({}, nova, { treinamentoNa: 'talvez' })), /treinamento se aplica/);
  assert.throws(() => salvar(1, '', Object.assign({}, nova, { submetidaEm: '2026-11-20' })), /quando o CEP responsável aprovou/);
  salvar(1, '', nova);
  const etapa = () => { const e = painel().emendas[0]; return [e.etapa.etapa, e.etapa.rotulo, e.etapa.proximo, e.etapa.vigenteDesde]; };
  assert.deepEqual(etapa(), ['treinada', 'Treinamento não se aplica', 'Registrar a aprovação do CEP responsável', '']);
  salvar(1, '1', { aprovadaCepEm: '2026-11-10', submetidaEm: '2026-11-20' });
  assert.equal(painel().emendas[0].treinamentoNa, 'Sim', 'campo omitido preserva o valor');
  assert.deepEqual(etapa().slice(1), ['Submetida e vigente', 'Arquivar a manifestação do CEP-UCS', '2026-11-20']);
  assert.throws(() => salvar(1, '2', { treinamentoNa: '' }), /Equipe treinada em/);
  // Aba criada antes da coluna: lida sem ela, e a emenda volta a exigir o treinamento.
  ss.getSheetByName('Regulatorio_Emendas').rows.forEach((linha) => { linha.length = 23; });
  assert.deepEqual([painel().emendas[0].treinamentoNa, etapa()[0]], ['', 'recebida']);
});

test('emenda: ANVISA pendente ou que não aprovou suspende a vigência; Sim devolve', () => {
  const { server, ss, painel } = comFicha();
  server.salvarRegulatorioEmenda({ id: id(1), versao: '', projetoId: 'P1', titulo: 'Emenda 1', recebidaEm: '2026-11-01', treinamentoEm: '2026-11-10', aprovadaCepEm: '2026-11-12', submetidaEm: '2026-11-20' });
  assert.equal(painel().emendas[0].anvisa, '');
  // Aba criada antes da coluna: lida sem ela e completada na gravação.
  ss.getSheetByName('Regulatorio_Emendas').rows.forEach((linha) => { linha.length = 22; });
  assert.equal(painel().emendas[0].anvisa, '');
  server.salvarRegulatorioEmenda({ id: id(1), versao: '1', anvisa: 'pendente' });
  const etapa = () => { const e = painel().emendas[0]; return [e.anvisa, e.etapa.etapa, e.etapa.rotulo, e.etapa.vigenteDesde]; };
  assert.deepEqual(etapa(), ['pendente', 'submetida', 'Submetida', '']);
  server.salvarRegulatorioEmenda({ id: id(1), versao: '2', observacoes: 'Sem mexer na ANVISA' });
  assert.equal(painel().emendas[0].anvisa, 'pendente', 'campo omitido preserva o valor');
  // Implementada por segurança: vale com a ANVISA pendente, não com a ANVISA negando.
  server.salvarRegulatorioEmenda({ id: id(1), versao: '3', segurancaEm: '2026-11-15' });
  assert.deepEqual(etapa(), ['pendente', 'submetida', 'Submetida e vigente', '2026-11-15']);
  server.salvarRegulatorioEmenda({ id: id(1), versao: '4', anvisa: 'nao' });
  assert.deepEqual(etapa(), ['nao', 'submetida', 'Submetida', '']);
  server.salvarRegulatorioEmenda({ id: id(1), versao: '5', anvisa: 'sim', segurancaEm: '' });
  assert.deepEqual(etapa(), ['sim', 'submetida', 'Submetida e vigente', '2026-11-20']);
  assert.throws(() => server.salvarRegulatorioEmenda({ id: id(1), versao: '6', anvisa: 'talvez' }), /ANVISA/);
  server.salvarRegulatorioEmenda({ id: id(1), versao: '6', anvisa: '' });
  assert.equal(painel().emendas[0].anvisa, '');
});

test('relatório: rascunho, número, envio travado e errata que vira a base do próximo', () => {
  const { server, ss, estado, painel } = comFicha();
  server.salvarRegulatorioRelatorio(Object.assign({}, RELATORIO, { id: id(1), totais: { selecionados: 10 } }));
  assert.throws(() => server.salvarRegulatorioRelatorio(Object.assign({}, RELATORIO, { id: id(2) })), /já tem um relatório em preparo/);
  const numerar = (versao, extra) => server.numerarRegulatorioRelatorio(Object.assign({ id: id(1), versao, cartaId: id(50), data: HOJE, numero: '310' }, extra));
  assert.throws(() => numerar('1'), /Preencha todos os números/);
  assert.deepEqual(painel().cartas, [], 'número não é gasto com relatório incompleto');
  assert.throws(() => server.gerarRegulatorioRelatorio(id(1)), /Numere o relatório/);
  server.salvarRegulatorioRelatorio({ id: id(1), versao: '1', totais: TOTAIS, eagOpcao: 'nao_houve' });
  assert.throws(() => numerar('2'), /texto diz que não houve/);
  server.salvarRegulatorioRelatorio({ id: id(1), versao: '2', eagOpcao: 'anexos', consolidado: RELATORIO.consolidado });
  assert.equal(numerar('3').numero, '310');
  assert.match(numerar('3').message, /já numerado/);
  assert.equal(painel().cartas.length, 1);
  assert.throws(() => server.salvarRegulatorioCarta({ id: id(50), versao: '1', enviadaEm: HOJE }), /pelo relatório/);

  assert.equal(server.gerarRegulatorioRelatorio(id(1)).fileName, 'Rel_Parcial_ALFA_EAG_310-2026.docx');
  assert.match(estado.html, /Protocolo IPS\/Reg\. nº 310\/2026/);
  assert.match(estado.html, /Caxias do Sul, 7 de dezembro de 2026\./);
  assert.match(estado.html, /nos últimos 6 meses/);
  assert.ok(estado.html.includes('Estudo &lt;ALFA&gt;') && !estado.html.includes('em triagem'));

  server.registrarRegulatorioEnvio({ id: id(1), versao: '4', enviadoEm: HOJE, comprovante: 'PD-1' });
  let dados = painel();
  assert.deepEqual([dados.relatorios[0].situacao, dados.cartas[0].enviadaEm, dados.cartas[0].comprovante], ['enviado', HOJE, 'PD-1']);
  assert.equal(dados.estudos[0].prazoRelatorio.prazo, '2027-06-30');
  assert.deepEqual(dados.tarefas, []);
  assert.throws(() => server.salvarRegulatorioRelatorio({ id: id(1), versao: '5', totais: {} }), /errata/);
  assert.throws(() => server.cancelarRegulatorioCarta({ id: id(50), versao: '2', motivo: 'x' }), /já foi enviada/);
  server.registrarRegulatorioErrata({ id: id(1), versao: '5', campo: 'ativos', valor: '5', motivo: 'Contagem' });
  dados = painel().relatorios[0];
  assert.deepEqual([dados.totais.ativos, dados.totaisVigentes.ativos, dados.erratas[0].de, dados.erratas[0].por], [6, 5, 6, 'edita@example.invalid']);
  server.gerarRegulatorioRelatorio(id(1));
  assert.equal(totalWord(estado.html, 'Total de participantes ativos'), '6', 'o documento enviado não muda');
  assert.match(estado.html, />Pesquisador Responsável</);
  // Enviado antes dos termos da Lei 14.874/2024: o documento refeito é o que foi ao CEP.
  const aba = ss.getSheetByName('Regulatorio_Relatorios');
  aba.rows[1][aba.rows[0].indexOf('Termos')] = '';
  server.gerarRegulatorioRelatorio(id(1));
  assert.equal(totalWord(estado.html, 'Total de pacientes ativos'), '6');
  assert.match(estado.html, />Comitê de Ética da Universidade de Caxias do Sul<[^]*>Investigador Principal</);
  assert.doesNotMatch(estado.html, />Ao</);
});

test('eventos adversos graves: 6 meses mesmo no relatório anual, e o já enviado não muda', () => {
  const { server, ss, estado } = comFicha({ periodicidade: '12' });
  server.salvarRegulatorioRelatorio(Object.assign({}, RELATORIO, { id: id(1) }));
  server.salvarRegulatorioCarta({ id: id(9), versao: '', numero: '1', data: HOJE, para: 'CEP', assunto: 'Teste' });
  server.numerarRegulatorioRelatorio({ id: id(1), versao: '1', cartaId: id(2), data: HOJE });
  const linha = ss.getSheetByName('Regulatorio_Relatorios').rows[1], coluna = ss.getSheetByName('Regulatorio_Relatorios').rows[0].indexOf('Periodicidade_Meses');
  assert.equal(linha[coluna], '6');
  ss.getSheetByName('Regulatorio_Relatorios').rows[1][coluna] = '12';
  server.gerarRegulatorioRelatorio(id(1));
  assert.match(estado.html, /nos últimos 6 meses/, 'preparado na versão anterior e ainda não enviado');
  server.registrarRegulatorioEnvio({ id: id(1), versao: '2', enviadoEm: HOJE });
  assert.equal(ss.getSheetByName('Regulatorio_Relatorios').rows[1][coluna], '6');
  ss.getSheetByName('Regulatorio_Relatorios').rows[1][coluna] = '12';
  server.gerarRegulatorioRelatorio(id(1));
  assert.match(estado.html, /nos últimos 12 meses/);
});

test('consolidado de EAG: conferido antes do número, e Word com o tabular em branco', () => {
  const { server, ss, estado, painel } = comFicha();
  // TOTAIS: 2 eventos no estudo e 1 no período; vale o total do estudo.
  server.salvarRegulatorioRelatorio(Object.assign({}, RELATORIO, { id: id(1), consolidado: { outros: ['1', ''] } }));
  let versao = 1;
  const salvar = (extra) => { server.salvarRegulatorioRelatorio(Object.assign({ id: id(1), versao: String(versao) }, extra)); versao++; };
  const numerar = () => server.numerarRegulatorioRelatorio({ id: id(1), versao: String(versao), cartaId: id(50), data: HOJE, numero: '310' });
  assert.throws(numerar, /São 2, e a tabela tem 1/);
  assert.throws(() => salvar({ consolidado: { morte: ['-1', ''] } }), /Óbito: informe um número inteiro/);
  salvar({ consolidado: { morte: ['3', ''] } });
  assert.throws(numerar, /Óbito: 3 é mais do que .* \(2\)/);
  assert.deepEqual(painel().cartas, [], 'número não é gasto');
  // Um evento com dois critérios: a soma (3) passa do total (2).
  salvar({ consolidado: { risco: ['1', ''], hospitalizacao: ['1', '1'], invalido: ['9', '9'] } });
  numerar();
  assert.deepEqual(painel().relatorios[0].consolidado, { morte: [0, 0], risco: [1, 0], hospitalizacao: [1, 1], incapacidade: [0, 0], anomalia: [0, 0], outros: [0, 0] });
  server.gerarRegulatorioRelatorio(id(1));
  const textos = (xml) => [...xml.matchAll(/<w:t [^>]*>([^<]*)</g)].map((m) => m[1]).filter(Boolean);
  const [, tabular, consolidado] = estado.html.split(/>Relatório (?:Tabular|Consolidado)</);
  assert.equal(tabular.split('<w:tr>').length - 1, 3, 'cabeçalho e uma linha em branco por evento');
  assert.doesNotMatch(tabular, /Acrescentar linhas/);
  assert.match(server.regWordTabular_(61), /são 61 eventos, e a tabela tem 60/);
  assert.equal(textos(tabular.split('</w:tr>')[0]).slice(-14)[0], 'Participante (ID)');
  const linha = (rotulo) => textos(consolidado.split('>' + rotulo + '<')[1].split('</w:tr>')[0]);
  assert.deepEqual([linha('Distribuição absoluta de EAGs¹'), linha('Quantidade de participantes na pesquisa')], [['2'], ['8']]);
  assert.deepEqual(linha('Hospitalização ou prolongamento da hospitalização'), ['1', '12,50%', '1', '12,50%', '2', '25,00%']);
  assert.match(consolidado, />RELATÓRIO CONSOLIDADO DE EVENTOS OCORRIDOS NO CENTRO DE PESQUISA</);
  assert.match(consolidado, /graves ocorridos no centro de pesquisa desde o início do estudo\./);
  assert.deepEqual(linha('TOTAL³:'), ['2', '25,00%', '1', '12,50%', '3', '37,50%']);
  assert.ok(!estado.word['word/media/logo.png'], 'sem logo incorporado, o documento sai sem ele');
  // Logo com a proporção do arquivo, e texto colado sem caracteres que impedem a abertura.
  const png = Buffer.alloc(30);
  png.writeUInt32BE(400, 16);
  png.writeUInt32BE(100, 20);
  server.reqExamesLogoSrc_ = () => 'data:image/png;base64,' + png.toString('base64');
  versao = 4;
  salvar({ referencia: '<w:r>A\u000bB & C\nCAAE', investigador: '<w:r>' });
  server.gerarRegulatorioRelatorio(id(1));
  assert.match(estado.word['word/header1.xml'], /cx="2700000" cy="675000"/);
  assert.match(estado.html, />Ref\.:<[^]*>&lt;w:r&gt;A B &amp; C<\/w:t><\/w:r><\/w:p>[^]*>CAAE<\/w:t>[^]*>&lt;w:r&gt;<\/w:t>/);
  // Carta em pé, anexos deitados, e o rodapé do papel timbrado com a página.
  assert.deepEqual([...estado.html.matchAll(/<w:pgSz w:w="(\d+)"/g)].map((m) => m[1]), ['11907', '16840']);
  // Página X de Y à direita, em 8 pt, acima da linha; o endereço em 6,5 pt, na largura do rodapé do papel timbrado do setor.
  const rodape = estado.word['word/footer1.xml'].split('</w:p>');
  assert.match(rodape[0], /<w:jc w:val="right"\/>[^]*Página [^]* PAGE [^]* NUMPAGES /);
  assert.deepEqual([...new Set(rodape[0].match(/<w:sz w:val="\d+"\/>/g))], ['<w:sz w:val="16"/>']);
  assert.match(rodape[1], /<w:pBdr><w:top [^>]*w:color="BFBFBF"\/><\/w:pBdr>[^]*Rua Francisco Getúlio Vargas/);
  assert.match(rodape.slice(1).join(''), /Rua Francisco Getúlio Vargas[^]*CNPJ 88 648 761\/0001-03/);
  assert.deepEqual([...new Set(rodape.slice(1).join('').match(/<w:sz w:val="\d+"\/>/g))], ['<w:sz w:val="13"/>']);
  // Sem eventos, a tabela é descartada e o documento volta a ser PDF.
  versao = 5;
  salvar({ eagOpcao: 'nao_houve', totais: Object.assign({}, TOTAIS, { eagTotal: 0, eagPeriodo: 0 }) });
  server.gerarRegulatorioRelatorio(id(1));
  assert.match(estado.html, /^<!doctype html>/);
  assert.match(estado.html, /class="prot">Protocolo IPS\/Reg\. nº 310\/2026<\/p><p class="data">Caxias do Sul, [^]*>Ao<br><b>Comitê de Ética em Pesquisa da Universidade de Caxias do Sul – CEP-UCS<\/b><\/p>[^]*>Ref\.:<\/td><td class="j">&lt;w:r&gt;A[^]*class="rodape">Rua Francisco/);
  assert.match(estado.html, /\.rodape\{[^}]*font-size:6\.5pt/);
  assert.deepEqual(plain(server.regLinhasReferencia_('Título\r\n\ncaae: 123\nProtocolo X')), [['Ref.:', 'Título'], ['CAAE:', '123'], ['', 'Protocolo X']]);
  // Aba criada antes da coluna: lida sem ela.
  const aba = ss.getSheetByName('Regulatorio_Relatorios');
  aba.rows.forEach((l) => { l.length = l.length - 2; });
  assert.deepEqual(painel().relatorios[0].consolidado, {});
  salvar({ situacaoEstudo: 'Aberto' });
  assert.deepEqual(plain(aba.rows[0].slice(-2)), ['Consolidado_JSON', 'Termos']);
  assert.equal(server.regPercentual_(1, 0), '0,00%');
});

test('periodicidade única: 6 meses sem Periodicidade_Meses, legado de 12 ignorado e coluna preservada', () => {
  const { server, ss, painel } = comFicha();
  let ficha = painel().estudos[0];
  assert.deepEqual([ficha.periodicidade, ficha.prazoRelatorio.prazo, ficha.prazoRelatorio.meses, ficha.prazoRelatorio.prorrogado], ['', '2026-12-31', 6, false]);
  // Tela antiga ainda mandando a periodicidade: ignorada, sem mudar o prazo.
  server.salvarRegulatorioEstudo({ id: 'P1', versao: '1', periodicidade: '12' });
  ficha = painel().estudos[0];
  assert.deepEqual([ficha.periodicidade, ficha.prazoRelatorio.prazo], ['', '2026-12-31']);
  // Cadastro legado com 12 meses gravados: o prazo é de 6, e a coluna continua como estava depois de outra gravação.
  const aba = ss.getSheetByName('Regulatorio_Estudos'), coluna = aba.rows[0].indexOf('Periodicidade_Meses');
  aba.rows[1][coluna] = '12';
  assert.equal(painel().estudos[0].prazoRelatorio.prazo, '2026-12-31');
  server.salvarRegulatorioEstudo({ id: 'P1', versao: '2', observacoes: 'Nota' });
  assert.equal(aba.rows[1][coluna], '12');
  // Relatório parcial sem periodicidade no cadastro: liberado; sem cadastro, não.
  assert.equal(server.salvarRegulatorioRelatorio(Object.assign({}, RELATORIO, { id: id(1) })).ok, true);
  assert.throws(() => server.salvarRegulatorioRelatorio(Object.assign({}, RELATORIO, { id: id(2), projetoId: 'P2' })), /Preencha o cadastro do projeto antes do relatório/);
});

test('envio: o próximo relatório é sempre em 6 meses, e o pedido de 12 de uma tela antiga é ignorado', () => {
  const f = comFicha();
  const totais = Object.fromEntries(f.painel().camposTotais.map((c) => [c.campo, '0']));
  f.server.salvarRegulatorioRelatorio({ id: id(1), projetoId: 'P1', totais, eagOpcao: 'nao_houve', situacaoEstudo: 'Aberto', investigador: 'Dra. Fictícia', referencia: 'Ref' });
  f.server.numerarRegulatorioRelatorio({ id: id(1), versao: '1', cartaId: id(50), data: HOJE, numero: '310' });
  assert.match(f.server.registrarRegulatorioEnvio({ id: id(1), versao: '2', enviadoEm: HOJE, proximoEm: '12' }).message, /próximo relatório é em 6 meses/);
  const ficha = f.painel().estudos[0];
  assert.deepEqual([ficha.periodicidade, ficha.versao, ficha.prazoRelatorio.prazo, ficha.prazoRelatorio.meses], ['', '1', '2027-06-30', 6], 'cadastro não é regravado');
});

test('sem atualização (+6 meses): 12 meses da mesma base, uma vez por ciclo, desfeita e encerrada pelo próximo envio', () => {
  const { server, ss, painel } = comFicha();
  const prorrogar = (versao, extra) => server.prorrogarRegulatorioRelatorio(Object.assign({ id: 'P1', versao, base: '2026-06-15' }, extra));
  assert.deepEqual(painel().tarefas.map((t) => [t.tipo, t.prazo]), [['relatorio', '2026-12-31']]);
  assert.throws(() => prorrogar('1', { base: '2026-07-20' }), /ciclo do relatório mudou/);
  assert.match(prorrogar('1').message, /prorrogado por mais 6 meses: o relatório vence em 30\/06\/2027/);
  let ficha = painel().estudos[0];
  assert.deepEqual([ficha.prorrogadoBase, ficha.prazoRelatorio.prazo, ficha.prazoRelatorio.calculada, ficha.prazoRelatorio.meses, ficha.prazoRelatorio.prorrogado, ficha.prazoRelatorio.situacao],
    ['2026-06-15', '2027-06-30', '2027-06-15', 12, true, 'em_dia']);
  assert.deepEqual(painel().tarefas, [], 'sai de Para fazer até 45 dias antes da nova data');
  const aba = ss.getSheetByName('Regulatorio_Estudos');
  const coluna = aba.rows[0].indexOf('Prorrogado_Base');
  assert.deepEqual([coluna, aba.rows[1][coluna]], [24, '2026-06-15']);
  // Teto de 12 meses: a segunda prorrogação do mesmo ciclo é recusada.
  assert.throws(() => prorrogar('2'), /já foi prorrogado: o prazo máximo é de 12 meses/);
  // Entrou participante ou houve EAG: volta a 6 meses; repetir o desfazer não muda nada.
  assert.match(prorrogar('2', { desfazer: true }).message, /desfeita: o relatório vence em 31\/12\/2026/);
  assert.deepEqual([painel().estudos[0].prorrogadoBase, painel().estudos[0].prazoRelatorio.prazo, painel().estudos[0].versao], ['', '2026-12-31', '3']);
  assert.match(prorrogar('2', { desfazer: true }).message, /já está em 6 meses/);
  prorrogar('3');
  // O envio muda a base: o novo ciclo volta sozinho a 6 meses, sem limpar a coluna.
  server.salvarRegulatorioRelatorio(Object.assign({}, RELATORIO, { id: id(1) }));
  server.numerarRegulatorioRelatorio({ id: id(1), versao: '1', cartaId: id(50), data: HOJE, numero: '310' });
  server.registrarRegulatorioEnvio({ id: id(1), versao: '2', enviadoEm: HOJE });
  ficha = painel().estudos[0];
  assert.deepEqual([ficha.prorrogadoBase, ficha.prazoRelatorio.base, ficha.prazoRelatorio.prazo, ficha.prazoRelatorio.meses, ficha.prazoRelatorio.prorrogado], ['2026-06-15', HOJE, '2027-06-30', 6, false]);
  // O novo ciclo pode ser prorrogado uma vez, com a nova base.
  assert.throws(() => prorrogar('4'), /ciclo do relatório mudou/);
  assert.match(prorrogar('4', { base: HOJE }).message, /vence em 31\/12\/2027/);
});

test('sem atualização (+6 meses): recusada com relatório numerado, sem prazo parcial ou sem acesso', () => {
  const { server, estado } = comFicha();
  server.salvarRegulatorioRelatorio(Object.assign({}, RELATORIO, { id: id(1) }));
  server.numerarRegulatorioRelatorio({ id: id(1), versao: '1', cartaId: id(50), data: HOJE, numero: '310' });
  assert.throws(() => server.prorrogarRegulatorioRelatorio({ id: 'P1', versao: '1', base: '2026-06-15' }), /já tem número/);
  server.salvarRegulatorioEstudo({ id: 'P1', versao: '1', acompanhar: 'Final', finalDesde: '2026-11-03', finalMotivo: 'COV' });
  assert.throws(() => server.prorrogarRegulatorioRelatorio({ id: 'P1', versao: '2', base: '2026-06-15' }), /não tem prazo de relatório parcial/);
  assert.throws(() => server.prorrogarRegulatorioRelatorio({ id: 'P2', versao: '', base: '' }), /Preencha o cadastro/);
  estado.email = 'consulta@example.invalid';
  assert.throws(() => server.prorrogarRegulatorioRelatorio({ id: 'P1', versao: '2', base: '2026-06-15' }), /não tem permissão/);
});

test('tela: +6 meses em Para fazer e no cartão, aviso de carta de EAG no ciclo e rótulos de cadastro', () => {
  const { server, painel } = comFicha();
  const carta = (n, data, extra) => server.salvarRegulatorioCarta(Object.assign({ id: id(n), versao: '', numero: String(n), data, de: 'Dra. Fictícia', para: 'CEP-UCS', projetoId: 'P1' }, extra));
  carta(1, '2026-05-01', { assunto: 'Notificação de evento adverso grave', modelo: 'eag' });
  carta(2, HOJE, { assunto: 'Desvio', modelo: 'desvio' });
  const tela = (d) => {
    const ctx = moduloComSiv(d, {});
    ctx.confirmacoes = [];
    ctx.chamadas = [];
    ctx.abrirConfirmacaoDestrutiva = (opts) => ctx.confirmacoes.push(opts);
    ctx.appServerRun = (opts) => ctx.chamadas.push(opts);
    return ctx;
  };
  const botao = { closest: () => null, disabled: false };
  let ctx = tela(painel());
  assert.match(ctx.regHtmlFazer(ctx.REG.dados.tarefas, false), /data-reg-acao="prorrogar" data-reg-id="P1">Sem atualização \(\+6 meses\)/);
  // Preparar em destaque; o +6 meses logo abaixo, como ação secundária.
  assert.match(ctx.regHtmlFazer(ctx.REG.dados.tarefas, false), /<td class="reg-col-acao"><button type="button" class="tc-acao reg-acao-primaria" data-reg-acao="relatorio-estudo" data-reg-id="P1">Preparar<\/button><button type="button" class="tc-acao reg-prorrogar" data-reg-acao="prorrogar"/);
  assert.match(ctx.regResumoTarefa(ctx.REG.dados.tarefas[0]).detalhe, /^Ciclo de 6 meses$/);
  assert.match(ctx.regCartaoPrazo('P1', ctx.REG.dados.estudos[0]), /data-reg-acao="prorrogar"[^]*6 meses da submissão \(15\/06\/2026\)/);
  // Carta de EAG anterior à base não pesa; depois dela, a confirmação avisa.
  ctx.regProrrogar('P1', botao, false);
  assert.doesNotMatch(ctx.confirmacoes[0].mensagem, /EAG registrada/);
  carta(3, HOJE, { assunto: 'Notificação de evento adverso grave', modelo: 'eag' });
  carta(4, '2026-10-01', { assunto: 'Notificação de EAG (importada)' });
  ctx = tela(painel());
  ctx.regProrrogar('P1', botao, false);
  assert.match(ctx.confirmacoes[0].mensagem, /^Atenção: há 2 cartas de EAG registradas no período \(IPS\/Reg\. 003\/2026, 07\/12\/2026; IPS\/Reg\. 004\/2026, 01\/10\/2026\)\. [^]*12 meses de 15\/06\/2026/);
  ctx.confirmacoes[0].onConfirm();
  assert.deepEqual(plain(ctx.chamadas[0].args), [{ id: 'P1', versao: '1', base: '2026-06-15', desfazer: false }]);
  assert.equal(ctx.chamadas[0].method, 'prorrogarRegulatorioRelatorio');

  server.prorrogarRegulatorioRelatorio({ id: 'P1', versao: '1', base: '2026-06-15' });
  ctx = tela(painel());
  const f = ctx.REG.dados.estudos[0];
  assert.equal(ctx.regPodeProrrogar(f), false);
  assert.match(ctx.regCartaoPrazo('P1', f), /data-reg-acao="desfazer-prorrogacao"[^]*12 meses \(prorrogado \+6 meses sem atualização\) da submissão/);
  assert.doesNotMatch(ctx.regCartaoPrazo('P1', f), /data-reg-acao="prorrogar"/);
  assert.equal(ctx.regCiclo(f).meses, 'Ciclo de 12 meses (prorrogado +6 meses sem atualização)');
  ctx.regProrrogar('P1', botao, true);
  assert.doesNotMatch(ctx.confirmacoes[0].mensagem, /EAG/);
  assert.equal(ctx.confirmacoes[0].acao, 'Voltar a 6 meses');
  // Sem acesso de edição, nenhuma das duas ações aparece.
  ctx.REG.dados.podeEditar = false;
  assert.doesNotMatch(ctx.regCartaoPrazo('P1', f), /data-reg-acao="(prorrogar|desfazer-prorrogacao)"/);

  // Rótulos: "cadastro" no lugar de "ficha".
  assert.deepEqual(plain(ctx.regPrazoPartes(null, 'P2')), ['', 'Sem cadastro', 'gray']);
  assert.match(ctx.regCartaoFicha('P2', null), /Cadastro ainda não preenchido/);
  ctx.REG.dados.podeEditar = true;
  assert.match(ctx.regCartaoFicha('P1', f), />Editar cadastro</);
  const fonte = readProjectFile('IndexRegulatorioScripts.html') + readProjectFile('IndexDashboard.html') + readProjectFile('Regulatorio.gs');
  // Texto com "ficha" como palavra; chaves internas ('ficha', fichaPendente) e variáveis (ficha.caae) ficam.
  assert.deepEqual(fonte.match(/['"][^'"\n]*\s[Ff]ichas?(?![.[\w(])[^'"\n]*['"]/g), null, 'nenhum texto visível com "ficha"');
  assert.match(readProjectFile('IndexDashboard.html'), /com cadastro pendente[^]*'Cadastro pendente'/);
  assert.doesNotMatch(readProjectFile('IndexRegulatorioScripts.html'), /regPeriodo|regProximo'|proximoEm/);
});

test('relatório final: mesmos números do parcial, com óbitos, e o envio encerra os prazos', () => {
  const { server, estado, painel } = comFicha();
  server.salvarRegulatorioEstudo({ id: 'P1', versao: '1', acompanhar: 'Final', finalDesde: '2026-11-03', finalMotivo: 'COV' });
  assert.throws(() => server.salvarRegulatorioRelatorio(Object.assign({}, RELATORIO, { id: id(1), tipo: 'outro' })), /parcial ou final/);
  server.salvarRegulatorioRelatorio(Object.assign({}, RELATORIO, { id: id(1), tipo: 'final' }));
  assert.deepEqual(painel().tarefas.map((t) => [t.id, t.titulo, t.desde]), [[id(1), 'Concluir o relatório final', '2026-11-03']], 'uma tarefa só');
  // Em rascunho o tipo pode mudar; com número, não.
  server.salvarRegulatorioRelatorio({ id: id(1), versao: '1', tipo: 'parcial' });
  assert.deepEqual(painel().tarefas.map((t) => t.titulo).sort(), ['Concluir o relatório parcial', 'Enviar o relatório final']);
  server.salvarRegulatorioRelatorio({ id: id(1), versao: '2', tipo: 'final' });
  server.numerarRegulatorioRelatorio({ id: id(1), versao: '3', cartaId: id(50), data: HOJE, numero: '310' });
  assert.equal(painel().cartas[0].assunto, 'Relatório final');
  assert.throws(() => server.salvarRegulatorioRelatorio({ id: id(1), versao: '4', tipo: 'parcial' }), /cancele a carta/);
  assert.equal(server.gerarRegulatorioRelatorio(id(1)).fileName, 'Rel_Final_ALFA_EAG_310-2026.docx');
  assert.match(estado.html, />relatório final</);
  assert.equal(totalWord(estado.html, 'Total de óbitos'), '0');
  server.salvarRegulatorioRelatorio({ id: id(1), versao: '4', eagOpcao: 'nao_houve', totais: Object.assign({}, TOTAIS, { eagTotal: 0, eagPeriodo: 0 }) });
  assert.equal(server.gerarRegulatorioRelatorio(id(1)).fileName, 'Rel_Final_ALFA_310-2026.pdf');
  assert.match(estado.html, /o <b>relatório final<\/b>:[^]*Total de óbitos[^]*no nosso centro de pesquisa\.[^]*Pesquisador Responsável/);
  assert.match(server.registrarRegulatorioEnvio({ id: id(1), versao: '5', enviadoEm: HOJE, proximoEm: '12' }).message, /não tem mais prazo/);
  assert.deepEqual([painel().estudos[0].prazoRelatorio.situacao, painel().estudos[0].periodicidade, painel().tarefas], ['encerrado', '', []]);
  assert.throws(() => server.salvarRegulatorioRelatorio(Object.assign({}, RELATORIO, { id: id(2), tipo: 'final' })), /relatório final deste projeto já foi enviado/);
});

test('cartas com modelo: Word de EAG, desvio, violação e submissão com número, título e CAAE', () => {
  const { server, ss, estado, painel } = comFicha();
  const carta = (n, extra) => Object.assign({ id: id(n), versao: '', numero: String(300 + n), data: HOJE, para: 'CEP-UCS', assunto: 'Teste', projetoId: 'P1', de: 'Dra. <Fictícia>' }, extra);
  assert.throws(() => server.salvarRegulatorioCarta(carta(1, { modelo: 'outro' })), /modelo do documento/);
  assert.throws(() => server.salvarRegulatorioCarta(carta(1, { modelo: 'eag', projetoId: '' })), /Selecione o projeto/);
  assert.throws(() => server.salvarRegulatorioCarta(carta(1, { modelo: 'eag', de: '' })), /pesquisador responsável/);
  assert.deepEqual(painel().cartas, [], 'número não é gasto');
  const casos = [['eag', 'Rel_EAG', />Ref\.:<[^]*>Título de ALFA<[^]*>Estudo:<[^]*>ALFA – ALF-001<[^]*>CAAE:<[^]*>12345678\.9\.0000\.1234[^]*o seguinte Evento Adverso Grave \(EAG\) ocorrido no centro de pesquisa:/],
    ['desvio', 'Rel_Desvio', /o seguinte desvio de protocolo ocorrido no centro de pesquisa:/],
    ['violacao', 'Rel_Violacao', /a seguinte violação do protocolo de pesquisa ocorrida no centro de pesquisa:[^]*\[Descrever a violação,/],
    ['submissao', 'Carta_Submissao', />Título de ALFA<[^]*Prezado Comitê,[^]*registro, ciência e acompanhamento local[^]*\[Listar os documentos\][^]*Coloco-me à disposição/]];
  casos.forEach(([modelo, arquivo, texto], i) => {
    assert.match(server.salvarRegulatorioCarta(carta(i + 1, { modelo })).message, /baixar o Word/);
    assert.equal(server.gerarRegulatorioCarta(id(i + 1)).fileName, arquivo + '_ALFA_' + (301 + i) + '-2026.docx');
    assert.match(estado.html, texto);
    assert.match(estado.html, />Ao<[^]*<w:b\/>[^>]*[^]*>Comitê de Ética em Pesquisa da Universidade de Caxias do Sul – CEP-UCS</);
    // O protocolo é menor que o texto, e o campo a completar já é justificado: o que for digitado nele também fica.
    assert.match(estado.html, /<w:jc w:val="right"\/><\/w:pPr><w:r><w:rPr><w:sz w:val="22"\/><w:szCs w:val="22"\/><\/w:rPr><w:t xml:space="preserve">Protocolo IPS\/Reg\. nº [^<]+<\/w:t><\/w:r><\/w:p><w:p>[^]*?Caxias do Sul, /);
    estado.html.split('<w:p>').filter((p) => /w:highlight|Título de ALFA|Enviamos|Gostaríamos/.test(p)).forEach((p) => assert.match(p, /<w:jc w:val="both"\/>/));
    assert.match(estado.html, new RegExp('nº ' + (301 + i) + '/2026[^]*w:highlight[^]*Dra\\. &lt;Fictícia&gt;<[^]*Pesquisador Responsável<[^]*<w:pgSz w:w="11907" w:h="16840"/>'));
  });
  server.salvarRegulatorioCarta(carta(5));
  assert.throws(() => server.gerarRegulatorioCarta(id(5)), /não tem modelo/);
  server.cancelarRegulatorioCarta({ id: id(1), versao: '1', motivo: 'Engano' });
  assert.throws(() => server.gerarRegulatorioCarta(id(1)), /não tem modelo/);
  server.salvarRegulatorioRelatorio(Object.assign({}, RELATORIO, { id: id(20) }));
  server.numerarRegulatorioRelatorio({ id: id(20), versao: '1', cartaId: id(50), data: HOJE });
  assert.throws(() => server.salvarRegulatorioCarta({ id: id(50), versao: '1', modelo: 'eag' }), /pelo relatório/);
  // Aba criada antes da coluna: lida sem ela e completada na próxima gravação.
  const aba = ss.getSheetByName('Regulatorio_Cartas');
  aba.rows.forEach((l) => { l.length = l.length - 1; });
  assert.equal(painel().cartas.find((c) => c.id === id(2)).modelo, '');
  server.salvarRegulatorioCarta({ id: id(2), versao: '1', modelo: 'desvio' });
  assert.equal(aba.rows[0].at(-1), 'Modelo');
});

test('cabeçalho dos documentos: nome abreviado e código do projeto antes do CAAE; o relatório enviado não muda', () => {
  const { server, estado } = comFicha();
  const projetos = [{ id: 'P1', nome: 'ALFA', codigo: 'ALF-001' }, { id: 'P9', nome: 'SEM-COD', codigo: '' }, { id: 'P8', nome: 'X-1', codigo: 'X-1' }];
  assert.deepEqual(projetos.map((p) => server.regLinhaEstudo_(p, projetos)), ['ALFA – ALF-001', 'SEM-COD', 'X-1']);
  assert.equal(server.regLinhaEstudo_({ id: 'S1', principalId: 'P1', nome: 'ALFA · SUB001', codigo: 'SUB001' }, projetos), 'ALFA – ALF-001 · Subestudo SUB001');
  assert.equal(server.regReferenciaComEstudo_('Título\nCAAE: 1', 'ALFA – ALF-001'), 'Título\nEstudo: ALFA – ALF-001\nCAAE: 1');
  assert.equal(server.regReferenciaComEstudo_('Título', 'ALFA'), 'Título\nEstudo: ALFA');
  assert.equal(server.regReferenciaComEstudo_('Título\nestudo: outro', 'ALFA'), 'Título\nestudo: outro', 'o que foi escrito fica');
  assert.deepEqual(plain(server.regLinhasReferencia_('Título\nEstudo: ALFA – ALF-001\nCAAE: 1')), [['Ref.:', 'Título'], ['Estudo:', 'ALFA – ALF-001'], ['CAAE:', '1']]);

  server.salvarRegulatorioRelatorio(Object.assign({}, RELATORIO, { id: id(1), eagOpcao: 'nao_houve', totais: Object.assign({}, TOTAIS, { eagTotal: 0, eagPeriodo: 0 }), referencia: 'Título de ALFA\nCAAE: 12345678.9.0000.1234' }));
  server.numerarRegulatorioRelatorio({ id: id(1), versao: '1', cartaId: id(50), data: HOJE, numero: '310' });
  server.gerarRegulatorioRelatorio(id(1));
  assert.match(estado.html, />Ref\.:<\/td><td class="j">Título de ALFA<\/td><\/tr><tr><td class="r">Estudo:<\/td><td class="j">ALFA – ALF-001<\/td><\/tr><tr><td class="r">CAAE:</);
  server.registrarRegulatorioEnvio({ id: id(1), versao: '2', enviadoEm: HOJE });
  server.gerarRegulatorioRelatorio(id(1));
  assert.doesNotMatch(estado.html, /ALF-001/, 'o enviado sai como foi ao CEP');
});

test('cancelar a carta de um relatório não enviado devolve o rascunho', () => {
  const { server, painel } = comFicha();
  server.salvarRegulatorioRelatorio(Object.assign({}, RELATORIO, { id: id(1) }));
  server.numerarRegulatorioRelatorio({ id: id(1), versao: '1', cartaId: id(50), data: HOJE, numero: '310' });
  server.cancelarRegulatorioCarta({ id: id(50), versao: '1', motivo: 'Data errada' });
  assert.deepEqual([painel().relatorios[0].situacao, painel().relatorios[0].cartaId], ['rascunho', '']);
  assert.equal(server.numerarRegulatorioRelatorio({ id: id(1), versao: '3', cartaId: id(51), data: HOJE, numero: '' }).numero, '311');
});

test('contagem do cadastro é só conferência por estudo', () => {
  const { server } = setup();
  assert.deepEqual(plain(server.getRegulatorioContagem('P1').contagem), { selecionados: 2, ativos: 1, excluidosSelecao: 1 });
  assert.deepEqual(plain(server.getRegulatorioContagem('P2').contagem), { selecionados: 0, ativos: 0, excluidosSelecao: 0 });
});

// Registros vindos da planilha antiga (origem "importada"), gravados direto na aba: o app não importa mais, mas eles continuam lá.
function legado(server, ss, tabela, registros) {
  const sh = server.regAbaEscrita_(ss, tabela);
  const base = { cartas: server.regCartaNova_, emendas: server.regEmendaNova_ }[tabela];
  registros.forEach((r) => sh.appendRow(server.regLinha_(tabela, Object.assign(base(r.id), { versao: '1', origem: 'importada' }, r))));
}

test('registros importados da planilha antiga: carta sem cobrança de envio e emenda sem treinamento', () => {
  const { server, ss, painel } = comFicha();
  legado(server, ss, 'cartas', [{ id: id(40), numero: '307', ano: '2026', data: '2026-12-01', para: 'CEP-UCS', projetoId: 'P1', assunto: 'Emenda 2' }]);
  legado(server, ss, 'emendas', [{ id: id(41), projetoId: 'P1', titulo: 'Emenda 2', papel: 'participante', submetidaEm: '2026-12-04' }]);
  let dados = painel();
  assert.deepEqual(dados.cartas.map((c) => [c.numero, c.enviadaEm, c.origem]), [['307', '', 'importada']]);
  assert.deepEqual(dados.emendas.map((e) => [e.titulo, e.etapa.etapa, e.etapa.vigenteDesde]), [['Emenda 2', 'submetida', '']]);
  assert.deepEqual(dados.tarefas.filter((t) => t.tipo !== 'relatorio').map((t) => [t.tipo, t.detalhe]), [['emenda', 'Emenda 2']], 'carta importada não vira cobrança de envio');
  assert.equal(server.salvarRegulatorioCarta({ id: id(9), versao: '', data: HOJE, para: 'CEP', assunto: 'x' }).numero, '308');
  // A importada aceita edição sem treinamento; com ele, a vigência volta a ser calculada.
  server.salvarRegulatorioEmenda({ id: id(41), versao: '1', manifestacaoTipo: 'ciencia', manifestacaoEm: HOJE });
  server.salvarRegulatorioEmenda({ id: id(41), versao: '2', treinamentoEm: '2026-12-01' });
  assert.equal(painel().emendas[0].etapa.vigenteDesde, '2026-12-04');
});


test('relatório já enviado: vincula carta existente, preenche o envio em branco e não duplica', () => {
  const { server, ss, painel, estado } = comFicha();
  legado(server, ss, 'cartas', [{ id: id(40), numero: '307', ano: '2026', data: '2026-06-01', para: 'CEP-UCS', projetoId: 'P1', assunto: 'Rel. Parcial' },
    { id: id(44), numero: '306', ano: '2026', data: '2026-06-01', para: 'CEP-UCS', projetoId: 'P2', assunto: 'Rel. Parcial' }]);
  server.salvarRegulatorioCarta({ id: id(42), versao: '', data: '2026-09-01', para: 'CEP-UCS', projetoId: 'P1', assunto: 'Relatório parcial', enviadaEm: '2026-09-10' });
  server.salvarRegulatorioCarta({ id: id(45), versao: '', data: '2026-10-01', para: 'CEP-UCS', projetoId: 'P1', assunto: 'Relatório de emenda' });
  server.salvarRegulatorioEmenda({ id: id(46), versao: '', projetoId: 'P1', titulo: 'Emenda 1', recebidaEm: '2026-10-01', cartaId: id(45) });
  const anterior = (n, extra) => server.registrarRegulatorioRelatorioAnterior(Object.assign({ id: id(n), projetoId: 'P1', tipo: 'parcial', totais: {} }, extra));
  assert.throws(() => anterior(1, { enviadoEm: '2026-06-05', cartaId: id(44) }), /carta ativa deste projeto/);
  assert.throws(() => anterior(1, { enviadoEm: '2026-05-30', cartaId: id(40) }), /anterior à data da carta/);
  assert.throws(() => anterior(1, { enviadoEm: '2026-10-05', cartaId: id(45) }), /vinculada a uma emenda/);
  assert.equal(ss.getSheetByName('Regulatorio_Relatorios'), null, 'recusa antes de gravar');
  const antes = estado.auditoria.length;
  assert.match(anterior(1, { enviadoEm: '2026-06-05', cartaId: id(40) }).message, /com a carta IPS\/Reg\. 307\/2026/);
  let dados = painel();
  const carta = (cid) => dados.cartas.find((c) => c.id === cid);
  assert.deepEqual([carta(id(40)).enviadaEm, carta(id(40)).versao, dados.relatorios[0].cartaId], ['2026-06-05', '2', id(40)]);
  assert.deepEqual(estado.auditoria.slice(antes).map((a) => a[2]), [id(40), id(1)], 'carta com carimbo e auditoria, antes do relatório');
  assert.match(anterior(1, { enviadoEm: '2026-06-05', cartaId: id(40) }).message, /já registrado/);
  assert.throws(() => anterior(2, { enviadoEm: '2026-07-05', cartaId: id(40) }), /já é de outro relatório/);
  // Carta já enviada: a data é a dela, e ela não é regravada.
  assert.throws(() => anterior(3, { enviadoEm: '2026-09-11', cartaId: id(42) }), /enviada em 10\/09\/2026: use a mesma data/);
  anterior(3, { enviadoEm: '2026-09-10', cartaId: id(42) });
  dados = painel();
  assert.deepEqual([carta(id(42)).versao, dados.relatorios.find((r) => r.id === id(3)).cartaId], ['1', id(42)]);
  assert.deepEqual(dados.tarefas.filter((t) => t.tipo === 'carta').map((t) => t.id), [id(45)], 'cartas vinculadas saem de Para fazer');
  // Sem carta: continua como antes.
  anterior(4, { enviadoEm: '2026-11-10' });
  assert.equal(painel().relatorios.find((r) => r.id === id(4)).cartaId, '');
});

test('emenda submetida preenche o envio em branco da carta vinculada, sem trocar o já preenchido', () => {
  const { server, ss, painel, estado } = comFicha();
  server.salvarRegulatorioCarta({ id: id(50), versao: '', numero: '310', data: '2026-11-15', para: 'CEP-UCS', projetoId: 'P1', assunto: 'Submissão Emenda 1' });
  server.salvarRegulatorioEmenda({ id: id(1), versao: '', projetoId: 'P1', titulo: 'Emenda 1', recebidaEm: '2026-11-01', cartaId: id(50) });
  const carta = (cid) => painel().cartas.find((c) => c.id === cid);
  assert.equal(carta(id(50)).enviadaEm, '', 'sem submissão, a carta segue sem envio');
  const submeter = (versao, submetidaEm) => server.salvarRegulatorioEmenda({ id: id(1), versao, treinamentoEm: '2026-11-10', aprovadaCepEm: '2026-11-05', submetidaEm });
  assert.throws(() => submeter('1', '2026-11-12'), /anterior à data da carta IPS\/Reg\. 310\/2026 \(15\/11\/2026\)/);
  assert.equal(painel().emendas[0].submetidaEm, '', 'nada gravado');
  const antes = estado.auditoria.length;
  assert.match(submeter('1', '2026-11-20').message, /Carta IPS\/Reg\. 310\/2026 marcada como enviada em 20\/11\/2026/);
  assert.deepEqual([carta(id(50)).enviadaEm, carta(id(50)).versao], ['2026-11-20', '2']);
  assert.deepEqual(estado.auditoria.slice(antes).map((a) => [a[0], a[2]]), [['salvarRegulatorioEmenda', id(50)], ['salvarRegulatorioEmenda', id(1)]]);
  assert.deepEqual(painel().tarefas.filter((t) => t.tipo === 'carta'), [], 'a carta sai de Para fazer');
  submeter('2', '2026-11-21');
  assert.deepEqual([carta(id(50)).enviadaEm, carta(id(50)).versao], ['2026-11-20', '2'], 'envio já preenchido não é trocado');
  // Registro antigo inconsistente: a emenda é salva, a carta fica sem data inválida e a mensagem avisa.
  legado(server, ss, 'cartas', [{ id: id(51), numero: '305', ano: '2026', data: '2026-12-01', para: 'CEP-UCS', projetoId: 'P1', assunto: 'Emenda 2' }]);
  legado(server, ss, 'emendas', [{ id: id(52), projetoId: 'P1', titulo: 'Emenda 2', papel: 'participante', submetidaEm: '2026-11-25', cartaId: id(51) }]);
  assert.match(server.salvarRegulatorioEmenda({ id: id(52), versao: '1', observacoes: 'Conferida' }).message, /305\/2026 segue sem envio/);
  assert.equal(carta(id(51)).enviadaEm, '');
  // Emenda cancelada não mexe na carta.
  server.salvarRegulatorioCarta({ id: id(53), versao: '', data: '2026-11-15', para: 'CEP-UCS', projetoId: 'P1', assunto: 'Emenda 3' });
  server.salvarRegulatorioEmenda({ id: id(54), versao: '', projetoId: 'P1', titulo: 'Emenda 3', recebidaEm: '2026-11-01', treinamentoEm: '2026-11-10', aprovadaCepEm: '2026-11-05',
    submetidaEm: '2026-11-20', cartaId: id(53), situacao: 'cancelada' });
  assert.equal(carta(id(53)).enviadaEm, '');
});

test('emenda registrada a partir da carta já enviada: vínculo único, envio mantido e carta de relatório recusada', () => {
  const { server, painel } = comFicha();
  server.salvarRegulatorioCarta({ id: id(60), versao: '', numero: '325', data: '2026-12-01', para: 'CEP-UCS', projetoId: 'P1', assunto: 'Submissão de emenda', enviadaEm: '2026-12-03' });
  server.salvarRegulatorioCarta({ id: id(61), versao: '', data: '2026-06-01', para: 'CEP-UCS', projetoId: 'P1', assunto: 'Rel. Parcial' });
  server.registrarRegulatorioRelatorioAnterior({ id: id(62), projetoId: 'P1', tipo: 'parcial', totais: {}, enviadoEm: '2026-06-05', cartaId: id(61) });
  const nova = (n, extra) => server.salvarRegulatorioEmenda(Object.assign({ id: id(n), versao: '', projetoId: 'P1', titulo: 'Emenda ' + n, recebidaEm: '2026-11-01',
    treinamentoEm: '2026-11-10', aprovadaCepEm: '2026-11-05', submetidaEm: '2026-12-03', cartaId: id(60) }, extra));
  assert.throws(() => nova(1, { cartaId: id(61), submetidaEm: '2026-06-05', treinamentoEm: '2026-05-10', aprovadaCepEm: '2026-05-05', recebidaEm: '2026-05-01' }), /é de um relatório/);
  assert.equal(painel().emendas.length, 0, 'recusa antes de gravar');
  // Na criação, com submissão e carta: entra direto em Submissões, e o envio da carta não muda.
  assert.equal(nova(1).message, 'Emenda salva.');
  const dados = painel(), emenda = dados.emendas[0], carta = dados.cartas.find((c) => c.id === id(60));
  assert.deepEqual([emenda.cartaId, emenda.submetidaEm, carta.enviadaEm, carta.versao], [id(60), '2026-12-03', '2026-12-03', '1']);
  assert.equal(nova(1).message, 'Emenda já registrada.', 'repetir a chamada não duplica');
  assert.throws(() => nova(2), /325\/2026 já está vinculada a outra emenda/);
  // O vínculo antigo continua editável; cancelada, a carta fica livre.
  server.salvarRegulatorioEmenda({ id: id(1), versao: '1', cartaId: id(60), observacoes: 'Conferida' });
  server.salvarRegulatorioEmenda({ id: id(1), versao: '2', situacao: 'cancelada' });
  nova(3);
  assert.equal(painel().emendas.find((e) => e.id === id(3)).cartaId, id(60));
});

test('aba com cabeçalho trocado interrompe antes de qualquer gravação', () => {
  const { server, ss } = comFicha();
  const aba = ss.getSheetByName('Regulatorio_Estudos');
  aba.rows[0][1] = 'Outro';
  const antes = plain(aba.rows);
  assert.throws(() => server.getRegulatorioPainel(), /colunas diferentes/);
  assert.throws(() => server.salvarRegulatorioEstudo({ id: 'P2', versao: '' }), /colunas diferentes/);
  assert.deepEqual(plain(aba.rows), antes);
});

test('módulo no menu, na rota direta e com includes na ordem', () => {
  const { server } = setup();
  assert.equal(server.codexInitialPage_('regulatorio', false), 'regulatorio');
  const index = readProjectFile('Index.html');
  const posicao = (nome) => index.indexOf("include('" + nome + "')");
  assert.ok(posicao('IndexRegulatorioStyles') > posicao('IndexTransporteCentralStyles'));
  assert.ok(posicao('IndexRegulatorioContent') > 0 && posicao('IndexRegulatorioContent') < posicao('IndexContentAfterStock'));
  assert.ok(posicao('IndexRegulatorioScripts') > posicao('IndexCoreScripts'));
  assert.match(readProjectFile('IndexContent.html'), /data-page="regulatorio" onclick="irPara\('regulatorio'\)"/);
});

test('subestudos: CAAE, prazo, emendas e cartas próprios no mesmo projeto', () => {
  const { server, ss, estado, painel } = setup();
  // Cartas da planilha antiga, só com o nome escrito.
  legado(server, ss, 'cartas', [{ id: id(40), numero: '35', ano: '2026', data: '2026-02-04', para: 'CEP', estudoTexto: 'SUB 001', assunto: 'Pacote inicial' },
    { id: id(41), numero: '36', ano: '2026', data: '2026-02-04', para: 'CEP', estudoTexto: 'SUB002', assunto: 'Pacote inicial' }]);
  const novo = (n, nome, extra) => Object.assign({ id: id(n), versao: '', principalId: 'P1', subestudo: nome }, extra);
  assert.throws(() => server.salvarRegulatorioEstudo(novo(1, ' ')), /nome do subestudo/);
  assert.throws(() => server.salvarRegulatorioEstudo(novo(1, 'BET-002')), /já identifica outro/);
  assert.throws(() => server.salvarRegulatorioEstudo(novo(1, 'SUB001', { principalId: 'P9' })), /Cadastro de Projetos/);
  assert.equal(ss.getSheetByName('Regulatorio_Estudos'), null);

  assert.match(server.salvarRegulatorioEstudo(novo(1, 'SUB001', { caae: '12345678900001234' })).message, /Cadastro de ALFA · SUB001 salvo\. 1 carta vinculada/);
  assert.match(server.salvarRegulatorioEstudo(novo(1, 'SUB001')).message, /já registrado/);
  assert.throws(() => server.salvarRegulatorioEstudo(novo(2, 'sub-001')), /já identifica outro/);
  assert.throws(() => server.salvarRegulatorioEstudo(novo(2, 'SUB002', { caae: '12345678900001234' })), /CAAE já está/);
  assert.throws(() => server.salvarRegulatorioEstudo(novo(3, 'SUB003', { principalId: id(1) })), /Cadastro de Projetos/, 'sem subestudo de subestudo');
  server.salvarRegulatorioEstudo(novo(2, 'SUB002', { titulo: 'Título próprio' }));
  assert.ok(estado.mudancas.some((m) => m.note === 'Vínculo com o subestudo'));
  assert.deepEqual(painel().cartas.map((c) => c.projetoId), [id(1), id(2)]);
  assert.deepEqual(painel().projetos.filter((p) => p.principalId).map((p) => [p.id, p.nome, p.investigador, p.titulo, p.ativo]), [
    [id(1), 'ALFA · SUB001', 'Dra. Fictícia', 'Título de ALFA\nSubestudo: SUB001', true], [id(2), 'ALFA · SUB002', 'Dra. Fictícia', 'Título próprio', true]]);

  const datas = { dataSubmissao: '2026-04-15', dataAprovacao: '2026-06-23', basePrimeiroRelatorio: 'aprovacao', periodicidade: '6' };
  painel().estudos.forEach((f) => server.salvarRegulatorioEstudo(Object.assign({ id: f.id, versao: f.versao }, datas, f.id === id(2) ? { caae: '22345678900001234' } : {})));
  legado(server, ss, 'emendas', [id(1), id(2)].map((projetoId, i) => ({ id: id(30 + i), projetoId, titulo: 'Emenda 1', papel: 'participante', submetidaEm: '2026-08-12', manifestacaoEm: '2026-08-26', manifestacaoTipo: 'aprovada' })));
  server.registrarRegulatorioRelatorioAnterior({ id: id(20), projetoId: id(2), tipo: 'parcial', enviadoEm: '2026-10-19', totais: {} });
  const d = painel();
  assert.deepEqual(d.estudos.map((e) => [e.id, e.caae, e.prazoRelatorio.prazo]), [[id(1), '12345678.9.0000.1234', '2026-12-31'], [id(2), '22345678.9.0000.1234', '2027-04-30']]);
  assert.deepEqual(d.emendas.map((e) => e.projetoId), [id(1), id(2)]);
  assert.deepEqual(d.tarefas.map((t) => [t.tipo, t.projetoId, t.dias]), [['relatorio', id(1), 24]]);
  assert.deepEqual(plain(server.getRegulatorioContagem(id(1))).contagem, {});

  server.salvarRegulatorioRelatorio(Object.assign({}, RELATORIO, { id: id(10), projetoId: id(1) }));
  server.numerarRegulatorioRelatorio({ id: id(10), versao: '1', cartaId: id(11), data: HOJE });
  assert.equal(server.gerarRegulatorioRelatorio(id(10)).fileName, 'Rel_Parcial_ALFA_SUB001_EAG_37-2026.docx');
  const ficha = painel().estudos[0];
  server.salvarRegulatorioEstudo({ id: ficha.id, versao: ficha.versao, subestudo: 'SUB001-A' });
  assert.deepEqual([painel().estudos[0].principalId, painel().projetos.find((p) => p.id === id(1)).nome], ['P1', 'ALFA · SUB001-A']);
});

// Grava os registros direto nas abas, já no formato da planilha.
function comRegistros(f, tabelas) {
  Object.entries(tabelas).forEach(([tabela, registros]) => {
    const linhas = registros.map((r) => f.server.regLinha_(tabela, Object.assign({ versao: '1' }, r)));
    f.ss.sheets[f.server.REG_TABELAS_[tabela].aba] = new FakeSheet(f.server.REG_TABELAS_[tabela].aba, [f.server.regCabecalhos_(tabela), ...linhas]);
  });
}

function cenarioDashboard() {
  const f = setup();
  f.ss.sheets.Projetos.rows.push(projeto('P4', 'DELTA', 'DEL-004'), projeto('P5', 'PLATAFORMA', 'PLA-005'));
  comRegistros(f, {
    estudos: [
      { id: 'P1', papel: 'participante', cepResponsavel: 'CEP-UCS', dataSubmissao: '2026-06-15', dataAprovacao: '2026-07-20', basePrimeiroRelatorio: 'submissao', periodicidade: '6', acompanhar: 'Sim' },
      { id: 'P2', papel: 'coordenador', cepResponsavel: 'cep/ucs', dataSubmissao: '2026-11-20', basePrimeiroRelatorio: 'aprovacao', periodicidade: '12', acompanhar: 'Sim' },
      { id: 'P3', papel: 'participante', acompanhar: 'Sim' },
      { id: id(11), principalId: 'P5', subestudo: 'APX-A', papel: 'participante', cepResponsavel: 'CEP Hospital X', dataSubmissao: '2024-12-01', dataAprovacao: '2025-01-10', basePrimeiroRelatorio: 'aprovacao', periodicidade: '12', acompanhar: 'Sim' },
      { id: id(12), principalId: 'P5', subestudo: 'APX-B', acompanhar: 'Final', finalDesde: '2026-10-01', finalMotivo: 'COV do patrocinador' }
    ],
    emendas: [
      { id: id(21), projetoId: 'P1', papel: 'participante', recebidaEm: '2026-09-01', treinamentoEm: '2026-09-05', submetidaEm: '2026-09-10', manifestacaoEm: '2026-09-20', manifestacaoTipo: 'pendencia', situacao: 'ativa' },
      { id: id(22), projetoId: 'P2', papel: 'coordenador', recebidaEm: '2026-10-01', treinamentoEm: '2026-10-02', submetidaEm: '2026-10-05', manifestacaoEm: '2026-11-01', manifestacaoTipo: 'aprovada', situacao: 'ativa' },
      { id: id(23), projetoId: id(11), papel: 'participante', recebidaEm: '2026-11-30', situacao: 'ativa' },
      { id: id(24), projetoId: 'P1', papel: 'participante', recebidaEm: '2026-08-01', situacao: 'cancelada' }
    ],
    cartas: [
      { id: id(31), numero: '7', ano: '2026', data: '2026-03-01', projetoId: 'P1', assunto: 'Ofício', enviadaEm: '2026-03-02', situacao: 'ativa' },
      { id: id(32), numero: '8', ano: '2026', data: '2026-04-01', projetoId: 'P1', assunto: 'Ofício', situacao: 'ativa' },
      { id: id(33), numero: '9', ano: '2026', data: '2026-05-01', projetoId: 'P2', assunto: 'Ofício', situacao: 'cancelada' },
      { id: id(34), numero: '30', ano: '2025', data: '2025-05-01', projetoId: 'P2', assunto: 'Ofício', situacao: 'ativa', origem: 'importada' }
    ]
  });
  return f;
}

// Indicadores do módulo, calculados no navegador sobre o mesmo painel: [valor, apoio] de cada cartão.
function cartoesDoModulo(painel) {
  const vm = require('node:vm');
  const context = vm.createContext({ document: { addEventListener() {}, getElementById: () => null }, window: {},
    esc: (v) => String(v), norm: (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase() });
  vm.runInContext(readProjectFile('IndexRegulatorioScripts.html').replace(/^\s*<script>/i, '').replace(/<\/script>\s*$/i, ''), context);
  context.REG.dados = painel;
  const html = context.regIndicadoresHtml(painel);
  const valores = [...html.matchAll(/<span class="stat-value">([^<]*)<\/span><span class="stat-label">([^<]*)<\/span><span class="proj-stat-sub">([^<]*)<\/span>/g)];
  return { cartoes: valores.map((m) => [m[1], m[3]]), rotulos: valores.map((m) => m[2]), emDias: context.regEmDias };
}

test('resumo do Dashboard repete os números dos indicadores do módulo, sem lista bruta e sem criar abas', () => {
  const f = cenarioDashboard();
  const abas = Object.keys(f.ss.sheets).length;
  const r = plain(f.server.getRegulatorioDashboardResumo_());
  assert.equal(Object.keys(f.ss.sheets).length, abas);
  assert.equal(f.estado.lock.acquired, 0);
  // Só números agregados: nenhuma lista de registros vai ao Dashboard.
  ['estudos', 'emendas', 'tarefas'].forEach((campo) => assert.equal(Object.hasOwn(r, campo), false, campo));
  assert.ok(Object.values(r).every((v) => !Array.isArray(v)));
  assert.equal(JSON.stringify(r).includes('Ofício'), false);

  // Subestudos contam um a um; o principal dividido (P5, sem ficha) não conta. P3 (inativo, ficha incompleta) é histórico.
  assert.deepEqual(r.projetos, { andamento: 5, coordenador: 1, fichaPendente: 2 });
  assert.deepEqual(r.relatorios, { comPrazo: 2, emDia: 0, proximos: 1, vencidos: 1, aguardaFinal: 1, fichaPendente: 2, noPrazoPct: 50 });
  // Submissão inicial do coordenador em análise + emenda com pendência (prazo vencido) + emenda recebida. A cancelada não entra.
  assert.deepEqual(r.submissoes, { andamento: 3, aSubmeter: 1, emAnalise: 1, pendencia: 1, atrasadas: 1 });
  assert.equal(r.submissoes.aSubmeter + r.submissoes.emAnalise + r.submissoes.pendencia, r.submissoes.andamento);
  // Mediana de 35 e 40 dias; P2 (submissão sem aprovação) fica de fora. Emendas: menos de 5 com recebimento, vale o CEP.
  assert.deepEqual(r.tempos, { inicial: { n: 2, mediana: 37.5, recenteN: 1, recenteMediana: 35 }, emendas: { n: 1, mediana: 27, origem: 'cep' } });
  assert.deepEqual(r.cartas, { ano: '2026', emitidas: 2, ultima: 'IPS/Reg. 009/2026', semEnvio: 1 });
  assert.deepEqual(r.perfil, { total: 4, participante: 2, coordenador: 1, papelNaoInformado: 1, cepUcs: 2, cepOutro: 1, cepNaoInformado: 1 });

  const modulo = cartoesDoModulo(f.painel());
  const qtd = (n, um, varios) => n + ' ' + (n === 1 ? um : varios);
  const apoio = (...partes) => partes.filter(Boolean).join(' · ');
  const t = r.tempos;
  assert.deepEqual(modulo.cartoes, [
    [String(r.projetos.andamento), apoio(r.projetos.coordenador && r.projetos.coordenador + ' como coordenador', r.projetos.fichaPendente && r.projetos.fichaPendente + ' com cadastro pendente')],
    [r.relatorios.noPrazoPct + '%', apoio(qtd(r.relatorios.vencidos, 'atrasado', 'atrasados'), qtd(r.relatorios.proximos, 'próximo', 'próximos'), qtd(r.relatorios.aguardaFinal, 'aguarda final', 'aguardam final'))],
    [String(r.submissoes.andamento), apoio(r.submissoes.pendencia + ' com pendência do CEP', qtd(r.submissoes.atrasadas, 'atrasada', 'atrasadas'))],
    [modulo.emDias(t.inicial.mediana), apoio('Últimos 12 meses: ' + modulo.emDias(t.inicial.recenteMediana), 'emendas: ' + modulo.emDias(t.emendas.mediana))],
    [String(r.cartas.emitidas), apoio('Última: ' + r.cartas.ultima, r.cartas.semEnvio + ' sem envio')],
    [String(r.susars.abertos), apoio(r.susars.assinatura && r.susars.assinatura + ' em assinatura')],
    [String(r.equipeGcp.comPendencia), 'Nenhum profissional controlado']
  ]);
  assert.equal(modulo.rotulos[4], 'Cartas em ' + r.cartas.ano);
  assert.equal(modulo.rotulos[5], 'Atas SUSAR em aberto');
  assert.equal(modulo.rotulos[6], 'Currículos e GCP');
  assert.deepEqual(r.equipeGcp, { ativos: 0, equipe: 0, medicos: 0, outros: 0, emDia: 0, comPendencia: 0, vencidos: 0, proximos: 0, assinatura: 0, pendentes: 0 });
});

// Script do módulo sobre o painel, com o mapa de SIV de getProjetosSivDatas (null = ainda não chegou).
function moduloComSiv(painel, siv) {
  const vm = require('node:vm');
  const context = vm.createContext({ document: { addEventListener() {}, getElementById: () => null }, window: {},
    esc: (v) => String(v), norm: (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase() });
  vm.runInContext(readProjectFile('IndexRegulatorioScripts.html').replace(/^\s*<script>/i, '').replace(/<\/script>\s*$/i, ''), context);
  context.REG.dados = painel;
  context.REG.siv = siv;
  return context;
}

const sivDe = (primeiraSivInicio, primeiraSivFim, proximaSiv) => ({ dataSiv: '', dataSivInicio: '', dataSivFim: '', primeiraSivInicio: primeiraSivInicio || '', primeiraSivFim: primeiraSivFim || '', proximaSiv: proximaSiv || '' });

function cenarioSiv() {
  const f = setup();
  f.ss.sheets.Projetos.rows.push(projeto('P4', 'DELTA', 'DEL-004'), projeto('P5', 'PLATAFORMA', 'PLA-005'));
  comRegistros(f, {
    estudos: [
      // Participante concluído: a 1ª SIV (bloco de 10 a 12/08) é o treinamento; a 2ª (troca de equipe) não conta.
      { id: 'P1', papel: 'participante', dataSubmissao: '2026-06-15', dataAprovacao: '2026-07-20', acompanhar: 'Sim' },
      // Coordenador aprovado sem SIV concluída.
      { id: 'P2', papel: 'coordenador', dataSubmissao: '2026-07-01', dataAprovacao: '2026-09-01', acompanhar: 'Sim' },
      // SIV concluída antes da aprovação ética: erro de cadastro.
      { id: 'P4', papel: 'coordenador', dataSubmissao: '2026-08-01', dataAprovacao: '2026-10-01', acompanhar: 'Sim' },
      // Subestudos de P5: sem SIV própria, vale a do principal; com data na ficha, a da ficha.
      { id: id(11), principalId: 'P5', subestudo: 'APX-A', papel: 'participante', dataSubmissao: '2024-12-01', dataAprovacao: '2025-01-10', acompanhar: 'Sim' },
      { id: id(12), principalId: 'P5', subestudo: 'APX-B', papel: 'participante', dataSubmissao: '2024-12-01', dataAprovacao: '2025-01-10', dataTreinamento: '2025-03-01', acompanhar: 'Sim' },
      // Coordenador ainda em análise: a SIV não aparece na vigência nem vira passo.
      { id: id(13), principalId: 'P5', subestudo: 'APX-C', papel: 'coordenador', dataSubmissao: '2026-11-20', acompanhar: 'Sim' }
    ]
  });
  return f;
}

const SIV = {
  P1: Object.assign(sivDe('2026-08-10', '2026-08-12'), { dataSiv: '05/11/2026', dataSivInicio: '04/11/2026', dataSivFim: '05/11/2026' }),
  P2: sivDe('', '', '2026-12-15'),
  P4: sivDe('2026-09-20', '2026-09-20'),
  P5: sivDe('2025-02-03', '2025-02-04')
};

test('submissão inicial: treinamento pela 1ª SIV, agendada, anterior à aprovação, subestudo e campo manual', () => {
  const painel = cenarioSiv().painel();
  const m = moduloComSiv(painel, SIV);
  const iniciais = Object.fromEntries(plain(m.regIniciais()).map((e) => [e.projetoId, e]));
  const resumo = (pid) => plain(m.regResumoEmenda(iniciais[pid]));
  const campos = (pid) => [iniciais[pid].treinamentoEm, iniciais[pid].treinamentoFonte, iniciais[pid].etapa.vigenteDesde];

  // Primeira vs. segunda SIV: vale o fim do 1º bloco concluído.
  assert.deepEqual(campos('P1'), ['2026-08-12', 'SIV', '2026-08-12']);
  assert.match(resumo('P1').rastro, /Aprov\. 20\/07\/2026 · Treinada em 12\/08\/2026 \(SIV\)$/);
  assert.deepEqual([resumo('P1').vigente, resumo('P1').vigencia, resumo('P1').aviso], ['12/08/2026', '', false]);
  // SIV agendada: sem treinamento, sem vigência, com a data da próxima.
  assert.deepEqual(campos('P2'), ['', '', '']);
  assert.deepEqual([resumo('P2').vigente, resumo('P2').vigencia], ['', 'SIV agendada para 15/12/2026']);
  // Anterior à aprovação: aviso e nenhuma vigência presumida.
  assert.deepEqual(campos('P4'), ['2026-09-20', 'SIV', '']);
  assert.deepEqual([resumo('P4').vigente, resumo('P4').aviso], ['', true]);
  assert.equal(resumo('P4').vigencia, 'Treinamento antes da aprovação: confira');
  // Subestudo sem SIV própria: a do principal. Com data na ficha, ela prevalece.
  assert.deepEqual(campos(id(11)), ['2025-02-04', 'SIV', '2025-02-04']);
  assert.deepEqual(campos(id(12)), ['2025-03-01', 'cadastro', '2025-03-01']);
  assert.match(resumo(id(12)).rastro, /Treinada em 01\/03\/2025 \(cadastro\)$/);
  // Em análise: o treinamento do principal aparece no rastro, mas não há vigência nem "aguarda SIV".
  assert.deepEqual([iniciais[id(13)].etapa.vigenteDesde, resumo(id(13)).vigencia, iniciais[id(13)].etapa.proximo], ['', '', 'Registrar a aprovação do CEP']);

  // Sem nenhuma SIV na Agenda: "aguarda SIV". Ficha preenchida prevalece sobre a SIV.
  const semSiv = moduloComSiv(painel, {});
  assert.equal(plain(semSiv.regResumoEmenda(semSiv.regIniciais().find((e) => e.projetoId === 'P2'))).vigencia, 'aguarda SIV');
  const manual = plain(painel);
  manual.estudos.find((e) => e.id === 'P1').dataTreinamento = '2026-08-01';
  const comManual = moduloComSiv(manual, SIV).regIniciais().find((e) => e.projetoId === 'P1');
  assert.deepEqual([comManual.treinamentoEm, comManual.treinamentoFonte, comManual.etapa.vigenteDesde], ['2026-08-01', 'cadastro', '2026-08-01']);

  // Antes de a SIV chegar, nada é presumido: nem treinamento, nem "aguarda SIV".
  const carregando = moduloComSiv(painel, null);
  const p2 = carregando.regIniciais().find((e) => e.projetoId === 'P2');
  assert.deepEqual([p2.treinamentoEm, p2.aguardaSiv, plain(carregando.regResumoEmenda(p2)).vigencia], ['', false, '']);
  assert.equal(carregando.regIniciais().find((e) => e.projetoId === id(12)).treinamentoEm, '2025-03-01', 'a data da ficha não depende da Agenda');

  // Linha do tempo (tela e impressão): a SIV entra como marco, com aviso quando vem antes da aprovação.
  const marcos = (pid) => plain(m.regEventosEstudo(pid, painel.estudos.find((e) => e.id === pid))).filter((e) => e.tipo === 'marco').map((e) => [e.data, e.texto, e.chips.map((c) => c[0])]);
  assert.deepEqual(marcos('P1')[0], ['2026-08-12', 'SIV: equipe treinada', []]);
  assert.deepEqual(marcos('P4')[0], ['2026-10-01', 'Aprovação do CEP', []]);
  assert.deepEqual(marcos('P4').find((e) => e[1].startsWith('SIV')), ['2026-09-20', 'SIV: equipe treinada', ['Antes da aprovação: confira']]);
  assert.deepEqual(marcos(id(12))[0], ['2025-03-01', 'Equipe treinada (cadastro)', []]);
  // Dica da ficha: a SIV encontrada, a agendada, ou nenhuma.
  assert.equal(m.regDicaTreinamento(id(11)), 'Em branco, vale a 1ª SIV concluída na Agenda. Encontrada: 04/02/2025.');
  assert.equal(m.regDicaTreinamento('P2'), 'Em branco, vale a 1ª SIV concluída na Agenda. Agendada para 15/12/2026.');
  assert.equal(semSiv.regDicaTreinamento('P2'), 'Em branco, vale a 1ª SIV concluída na Agenda. Nenhuma encontrada.');
});

test('SIV não muda etapas, tarefas nem contadores: o módulo continua igual ao Dashboard antes e depois de ela chegar', () => {
  const f = cenarioSiv();
  const painel = f.painel();
  const resumo = plain(f.server.getRegulatorioDashboardResumo_());
  const servidor = plain(f.server.regIniciais_(Object.assign({}, painel, { projetos: painel.projetos }))).map((e) => [e.projetoId, e.etapa.etapa, e.etapa.proximo]);
  [null, {}, SIV].forEach((siv) => {
    const m = moduloComSiv(painel, siv);
    assert.deepEqual(plain(m.regIniciais()).map((e) => [e.projetoId, e.etapa.etapa, e.etapa.proximo]), servidor);
    const andamento = m.regIniciais().filter((e) => e.etapa.proximo).length;
    assert.equal(andamento, resumo.submissoes.andamento, 'Submissões em andamento');
    assert.equal(painel.tarefas.filter((t) => t.tipo === 'inicial').length, andamento, 'Para fazer');
    const html = m.regIndicadoresHtml(painel);
    assert.match(html, new RegExp('<span class="stat-value">' + resumo.submissoes.andamento + '</span><span class="stat-label">Submissões em andamento'));
  });
});

test('resumo do Dashboard: abas inexistentes dão zeros, e as emendas da equipe valem a partir de 5', () => {
  const vazio = plain(setup().server.getRegulatorioDashboardResumo_());
  assert.equal(vazio.relatorios.noPrazoPct, null);
  assert.equal(vazio.tempos.inicial.mediana, null);
  assert.deepEqual(vazio.submissoes, { andamento: 0, aSubmeter: 0, emAnalise: 0, pendencia: 0, atrasadas: 0 });
  // Projetos ativos sem ficha: em andamento e com ficha pendente; nenhum entra no perfil ético.
  assert.deepEqual(vazio.projetos, { andamento: 2, coordenador: 0, fichaPendente: 2 });
  assert.equal(vazio.perfil.total, 0);

  const f = cenarioDashboard();
  const emendas = [1, 2, 3, 4, 5].map((n) => ({ id: id(40 + n), projetoId: 'P1', papel: 'participante', recebidaEm: '2026-10-0' + n, treinamentoEm: '2026-10-10',
    submetidaEm: '2026-10-1' + n, manifestacaoEm: '2026-11-20', manifestacaoTipo: 'ciencia', situacao: 'ativa' }));
  comRegistros(f, { emendas });
  const r = plain(f.server.getRegulatorioDashboardResumo_());
  assert.deepEqual(r.tempos.emendas, { n: 5, mediana: 10, origem: 'equipe' });
  assert.deepEqual(cartoesDoModulo(f.painel()).cartoes[3][1].split(' · ').at(-1), 'emendas no IPS: 10 dias');
});

test('RPC do Dashboard autoriza antes de ler o Regulatório e transforma falha de leitura em aviso', () => {
  const f = cenarioDashboard();
  const dados = plain(f.server.getDashboardRegulatorioData({}));
  assert.deepEqual(dados.secoes, { regulatorio: true });
  assert.equal(dados.regulatorioResumo.projetos.andamento, 5);
  f.estado.email = 'fora@example.invalid';
  assert.throws(() => f.server.getDashboardRegulatorioData({}), /nao esta autorizado/);
  f.estado.email = 'consulta@example.invalid';
  f.ss.sheets.Regulatorio_Cartas.rows[0][1] = 'Outra coluna';
  const falha = plain(f.server.getDashboardRegulatorioData({}));
  assert.equal(falha.secoes.regulatorio, false);
  assert.equal(falha.regulatorioResumo, null);
  assert.match(falha.avisos[0], /Regulatório: dados indisponíveis/);
});

function cenarioPeriodos() {
  const f = setup();
  f.ss.sheets.Projetos.rows.push(projeto('P4', 'DELTA', 'DEL-004'), projeto('P5', 'PLATAFORMA', 'PLA-005'));
  comRegistros(f, {
    estudos: [
      { id: 'P1', papel: 'participante', cepResponsavel: 'CEP-UCS', dataSubmissao: '2026-06-15', basePrimeiroRelatorio: 'submissao', acompanhar: 'Sim' },
      { id: 'P2', papel: 'coordenador', cepResponsavel: 'CEP-UCS', dataSubmissao: '2025-12-01', dataAprovacao: '2026-01-10', basePrimeiroRelatorio: 'aprovacao', acompanhar: 'Sim' },
      { id: 'P4', papel: 'participante', cepResponsavel: 'CEP Hospital X', dataSubmissao: '2026-02-01', dataAprovacao: '2026-03-01', basePrimeiroRelatorio: 'aprovacao', acompanhar: 'Sim' },
      { id: id(11), principalId: 'P5', subestudo: 'APX-A', papel: 'participante', dataSubmissao: '2024-12-01', dataAprovacao: '2025-01-10', basePrimeiroRelatorio: 'aprovacao',
        prorrogadoBase: '2026-08-01', acompanhar: 'Sim' },
      { id: id(12), principalId: 'P5', subestudo: 'APX-B', acompanhar: 'Final', finalDesde: '2026-09-01', finalMotivo: 'COV' }
    ],
    relatorios: [
      { id: id(51), projetoId: 'P2', tipo: 'parcial', situacao: 'enviado', enviadoEm: '2026-09-10', cartaId: id(61) },
      { id: id(52), projetoId: id(12), tipo: 'final', situacao: 'enviado', enviadoEm: '2026-10-05' },
      { id: id(53), projetoId: 'P1', tipo: 'parcial', situacao: 'numerado' },
      { id: id(54), projetoId: id(11), tipo: 'parcial', situacao: 'enviado', enviadoEm: '2026-08-01' }
    ],
    cartas: [
      { id: id(61), numero: '10', ano: '2026', data: '2026-09-08', projetoId: 'P2', assunto: 'Ofício de encaminhamento', enviadaEm: '2026-09-10', situacao: 'ativa' },
      { id: id(62), numero: '11', ano: '2026', data: '2026-09-20', projetoId: 'P1', assunto: 'Notificação de desvio de protocolo', enviadaEm: '2026-09-21', situacao: 'ativa' },
      { id: id(63), numero: '12', ano: '2026', data: '2026-10-01', projetoId: 'P1', assunto: 'Carta Submissão Emenda 3', situacao: 'ativa' },
      { id: id(64), numero: '13', ano: '2026', data: '2026-10-02', projetoId: 'P4', assunto: 'Pacote', modelo: 'submissao', enviadaEm: '2026-10-02', situacao: 'ativa' },
      { id: id(65), numero: '40', ano: '2025', data: '2025-12-01', projetoId: 'P4', assunto: 'Notificação de encerramento', situacao: 'ativa', origem: 'importada' },
      { id: id(66), numero: '5', ano: '2024', data: '', projetoId: 'P4', assunto: 'Rel. semestral', situacao: 'ativa', origem: 'importada' },
      { id: id(67), numero: '99', ano: '2026', data: '2026-09-25', projetoId: 'P1', assunto: 'Emenda', situacao: 'cancelada' },
      { id: id(68), numero: '14', ano: '2026', data: '2026-11-03', projetoId: 'P1', assunto: 'Relatório de EAG', modelo: 'eag', enviadaEm: '2026-11-03', situacao: 'ativa' }
    ],
    emendas: [
      { id: id(21), projetoId: 'P1', papel: 'participante', treinamentoEm: '2026-11-05', submetidaEm: '2026-11-10', situacao: 'ativa' },
      { id: id(22), projetoId: 'P2', papel: 'coordenador', treinamentoEm: '2026-10-02', submetidaEm: '2026-10-05', manifestacaoEm: '2026-11-01', manifestacaoTipo: 'aprovada', situacao: 'ativa' },
      { id: id(23), projetoId: 'P2', papel: 'coordenador', treinamentoEm: '2026-09-10', submetidaEm: '2026-09-20', manifestacaoEm: '2026-10-15', manifestacaoTipo: 'nao_aprovada', situacao: 'ativa' },
      { id: id(24), projetoId: 'P1', papel: 'participante', treinamentoEm: '2026-09-10', submetidaEm: '2026-09-12', manifestacaoEm: '2026-09-30', manifestacaoTipo: 'ciencia', situacao: 'cancelada' },
      { id: id(25), projetoId: 'P2', papel: 'coordenador', treinamentoEm: '2026-11-20', submetidaEm: '2026-11-25', situacao: 'ativa' }
    ]
  });
  return f;
}

test('Dashboard por período: cartas, entregas e tempos agregados por mês, ano e global, sem lista de registros', () => {
  const f = cenarioPeriodos();
  const r = plain(f.server.getRegulatorioDashboardResumo_());
  const p = r.periodos;
  assert.equal(p.version, 1);
  assert.equal(p.origemEmendas, 'cep');
  // Anos de cartas, relatórios, submissões e emendas, mais o atual, do mais recente ao mais antigo.
  assert.deepEqual(p.anosDisponiveis, ['2026', '2025', '2024']);
  // Nenhum texto de assunto, projeto ou ID vai ao navegador; só contagens e o rótulo da última carta.
  const texto = JSON.stringify(p);
  ['Ofício', 'desvio', 'P1', 'APX', 'teste-registro'].forEach((t) => assert.equal(texto.includes(t), false, t));

  // Cartas: sem canceladas; sem envio só das não importadas; a última é a de maior número, mesmo cancelada (regra do cartão do módulo).
  assert.deepEqual(p.anos['2026'].cartas, { emitidas: 5, semEnvio: 1, ultima: 'IPS/Reg. 099/2026' });
  assert.deepEqual(p.anos['2026'].cartasTipo, { relatorio: 1, evento: 2, emenda: 1, submissao: 1 });
  assert.deepEqual(p.meses['2026-10'].cartas, { emitidas: 2, semEnvio: 1, ultima: 'IPS/Reg. 013/2026' });
  assert.deepEqual(p.meses['2026-09'].cartas, { emitidas: 2, ultima: 'IPS/Reg. 099/2026' });
  assert.deepEqual(p.anos['2025'].cartas, { emitidas: 1, ultima: 'IPS/Reg. 040/2025' });
  // Importada sem data: entra no ano, não em mês.
  assert.deepEqual(p.anos['2024'], { cartas: { emitidas: 1, ultima: 'IPS/Reg. 005/2024' }, cartasTipo: { relatorio: 1 } });
  assert.equal(Object.keys(p.meses).some((k) => k.startsWith('2024')), false);
  assert.deepEqual(p.global.cartas, { emitidas: 7, semEnvio: 1, ultima: 'IPS/Reg. 099/2026' });
  // A soma dos tipos é o total de cartas emitidas.
  ['2026', '2025', '2024'].forEach((ano) => assert.equal(Object.values(p.anos[ano].cartasTipo).reduce((a, b) => a + b), p.anos[ano].cartas.emitidas, ano));

  // Entregas pela data de conclusão. Relatório numerado não conta; emenda não aprovada, cancelada ou do coordenador sem parecer, também não.
  // Emenda do centro participante submetida e vigente conta pela submissão.
  assert.deepEqual(p.anos['2026'].entregas, { inicial: 2, parcial: 2, final: 1, emenda: 2 });
  assert.deepEqual(p.meses['2026-11'].entregas, { emenda: 2 });
  assert.deepEqual(p.meses['2026-01'].entregas, { inicial: 1 });
  assert.deepEqual(p.anos['2025'].entregas, { inicial: 1 });
  assert.deepEqual(p.global.entregas, { inicial: 3, parcial: 2, final: 1, emenda: 2 });

  // Tempo mediano pelo mês da aprovação; emendas na série do CEP (menos de 5 com recebimento), com a não aprovada.
  assert.deepEqual(p.anos['2026'].tempos, { inicial: { n: 2, mediana: 34 }, emendas: { n: 2, mediana: 26 } });
  assert.deepEqual(p.meses['2026-03'].tempos, { inicial: { n: 1, mediana: 28 } });
  assert.deepEqual(p.anos['2025'].tempos, { inicial: { n: 1, mediana: 40 } });
  assert.deepEqual(p.global.tempos, { inicial: { n: 3, mediana: 40 }, emendas: { n: 2, mediana: 26 } });
  // O global confere com o cartão de sempre.
  assert.equal(p.global.tempos.inicial.mediana, r.tempos.inicial.mediana);
  assert.equal(p.global.tempos.emendas.mediana, r.tempos.emendas.mediana);
});

test('Dashboard: tipo da carta no servidor é o mesmo do módulo', () => {
  const f = cenarioPeriodos();
  const painel = f.painel();
  const vm = require('node:vm');
  const context = vm.createContext({ document: { addEventListener() {}, getElementById: () => null }, window: {},
    esc: (v) => String(v), norm: (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '') });
  vm.runInContext(readProjectFile('IndexRegulatorioScripts.html').replace(/^\s*<script>/i, '').replace(/<\/script>\s*$/i, ''), context);
  context.REG.dados = painel;
  const deRelatorio = Object.fromEntries(painel.relatorios.filter((x) => x.cartaId).map((x) => [x.cartaId, true]));
  const extras = ['Rel. Desvio', 'EAG grave', 'Evento adverso', 'Notif. de término', 'Pacote inicial', 'Relatório anual', 'Agradecimento', 'Submissão de emenda', 'Violação'].map((assunto, i) => ({ id: 'x' + i, assunto }));
  const cartas = painel.cartas.concat(extras, [{ id: 'm1', assunto: 'Qualquer', modelo: 'desvio' }, { id: 'm2', assunto: 'Qualquer', modelo: 'submissao' }]);
  const servidor = cartas.map((c) => f.server.regTipoCarta_(c, deRelatorio));
  assert.deepEqual(servidor, cartas.map((c) => context.regTipoCarta(c)));
  assert.deepEqual(plain(f.server.REG_TIPOS_CARTA_), plain(context.REG_TIPOS_CARTA.map((t) => t[0])));
  assert.equal(servidor.slice(0, 2).join(), 'relatorio,evento');
});

test('Dashboard: calendário dos relatórios em aberto, ciclos prorrogados e perfil ético somando cada projeto uma vez', () => {
  const r = plain(cenarioPeriodos().server.getRegulatorioDashboardResumo_());
  // P4 vencido; P1 em dez/2026; P2 em mar/2027; APX-A prorrogado (+12 meses do último envio) vence em ago/2027, depois da janela.
  assert.deepEqual(r.calendario, { atrasados: 1, meses: [['2026-12', 1], ['2027-01', 0], ['2027-02', 0], ['2027-03', 1], ['2027-04', 0], ['2027-05', 0]].map(([mes, n]) => ({ mes, n })),
    depois: 1, prorrogados: 1 });
  // Mesmo conjunto do gráfico de situação: atrasados + 6 meses + depois = relatórios com prazo.
  assert.equal(r.calendario.atrasados + r.calendario.meses.reduce((t, m) => t + m.n, 0) + r.calendario.depois, r.relatorios.comPrazo);
  const perfil = r.perfil;
  assert.equal(perfil.participante + perfil.coordenador + perfil.papelNaoInformado, perfil.total);
  assert.equal(perfil.cepUcs + perfil.cepOutro + perfil.cepNaoInformado, perfil.total);
  // Janela do calendário atravessa a virada do ano a partir do mês de hoje.
  const cal = cenarioPeriodos().server.regCalendarioRelatorios_([], '2026-08-31');
  assert.deepEqual(plain(cal.meses).map((m) => m.mes), ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01']);
});

// ── Atas de ciência de SUSARs ──

const SUSAR_COLUNAS = ['SUSAR_Regime', 'SUSAR_Periodicidade_Meses', 'SUSAR_Canal', 'SUSAR_Observacoes', 'SUSAR_Formato_Ata'];

test('SUSARs: cadastro antigo sem as colunas é lido, a leitura não cria a aba e a gravação completa o cabeçalho', () => {
  const f = comFicha();
  const aba = f.ss.sheets.Regulatorio_Estudos;
  // Aba de antes das atas de SUSAR: sem as colunas finais de SUSAR (as quatro e o formato da ata).
  aba.rows = aba.rows.map((linha) => linha.slice(0, -5));
  const abas = Object.keys(f.ss.sheets).length;
  const painel = f.painel();
  assert.deepEqual(painel.susars, []);
  assert.deepEqual(['susarRegime', 'susarPeriodicidade', 'susarCanal', 'susarObservacoes'].map((c) => painel.estudos[0][c]), ['', '', '', '']);
  assert.equal('susarPendenteCep' in painel.estudos[0], false);
  assert.deepEqual(plain(f.server.getRegulatorioDashboardResumo_()).susars,
    { abertos: 0, assinatura: 0, projetos: 0, situacao: { emDia: 0, assinatura: 0, fazer: 0, aguardando: 0, dispensado: 0 } });
  assert.equal(Object.keys(f.ss.sheets).length, abas);
  assert.equal(f.ss.getSheetByName('Regulatorio_Susars'), null);
  assert.equal(f.estado.lock.acquired, 1);

  // Só as regras de SUSAR no payload: o restante do cadastro fica como estava. Ata periódica sem periodicidade = trimestral.
  f.server.salvarRegulatorioEstudo({ id: 'P1', versao: painel.estudos[0].versao, susarRegime: 'ata', susarCanal: 'Investigator Space' });
  assert.deepEqual(aba.rows[0].slice(-5), SUSAR_COLUNAS);
  const ficha = f.painel().estudos[0];
  assert.deepEqual([ficha.caae, ficha.susarRegime, ficha.susarPeriodicidade, ficha.susarCanal], ['12345678.9.0000.1234', 'ata', '3', 'Investigator Space']);
  assert.throws(() => f.server.salvarRegulatorioEstudo({ id: 'P1', versao: ficha.versao, susarRegime: 'anual' }), /ciência de SUSARs/);
  assert.throws(() => f.server.salvarRegulatorioEstudo({ id: 'P1', versao: ficha.versao, susarPeriodicidade: '12' }), /periodicidade/);
  assert.throws(() => f.server.salvarRegulatorioEstudo({ id: 'P1', versao: ficha.versao, susarObservacoes: 'x'.repeat(601) }), /SUSARs/);
  assert.equal(f.ss.getSheetByName('Regulatorio_Susars'), null);
});

test('SUSARs: ciclo criado, único por mês, com versão, conclusão, próximo previsto e exclusão auditada', () => {
  const f = comFicha({ susarRegime: 'ata' });
  const salvar = (p) => f.server.salvarRegulatorioSusar(p);
  const ciclo = (cid) => f.painel().susars.find((c) => c.id === cid);
  assert.equal(salvar({ id: id(70), projetoId: 'P1', competencia: '2026-11', situacao: 'assinatura', observacoes: 'Na pasta para assinar' }).message, 'Ciclo de nov/2026 registrado.');
  assert.ok(f.ss.getSheetByName('Regulatorio_Susars'));
  assert.deepEqual(f.ss.sheets.Regulatorio_Susars.rows[0].slice(0, 6), ['Susar_ID', 'Projeto_ID', 'Competencia', 'Situacao', 'Concluido_Em', 'Observacoes']);
  // Repetição depois de resposta perdida: não duplica.
  assert.equal(salvar({ id: id(70), projetoId: 'P1', competencia: '2026-11', situacao: 'assinatura' }).message, 'Ciclo de SUSAR já registrado.');
  assert.equal(f.painel().susars.length, 1);
  assert.throws(() => salvar({ id: id(71), projetoId: 'P1', competencia: '2026-11' }), /já tem o ciclo de SUSAR de nov\/2026/);
  assert.throws(() => salvar({ id: id(71), projetoId: 'P1', competencia: '2026-13' }), /mês de referência/);
  assert.throws(() => salvar({ id: id(71), projetoId: 'P9', competencia: '2026-10' }), /Cadastro de Projetos/);
  assert.throws(() => salvar({ id: id(70), versao: 'antiga', situacao: 'concluido' }), /alterado por outro usuário/);
  const versao = ciclo(id(70)).versao;
  assert.throws(() => salvar({ id: id(70), versao, situacao: 'concluido', concluidoEm: '2026-12-20' }), /não pode ser futura/);
  assert.throws(() => salvar({ id: id(70), versao, situacao: 'arquivado' }), /situação/);

  // Conclusão de ata periódica trimestral: o próximo ciclo entra como previsto, três meses depois.
  const res = salvar({ id: id(70), versao, situacao: 'concluido', concluidoEm: '2026-12-05', proximoId: id(72) });
  assert.equal(res.message, 'Ciclo de nov/2026 atualizado. Próximo ciclo previsto em fev/2027.');
  assert.deepEqual([ciclo(id(70)).situacao, ciclo(id(70)).concluidoEm, ciclo(id(70)).observacoes], ['concluido', '2026-12-05', 'Na pasta para assinar']);
  assert.deepEqual([ciclo(id(72)).competencia, ciclo(id(72)).situacao, ciclo(id(72)).projetoId], ['2027-02', 'previsto', 'P1']);
  // Mesmo próximo já existente: nada a criar.
  assert.equal(salvar({ id: id(70), versao: ciclo(id(70)).versao, situacao: 'zero', concluidoEm: '2026-12-05', proximoId: id(73) }).message, 'Ciclo de nov/2026 atualizado.');
  assert.equal(f.painel().susars.length, 2);
  // Fora de concluído ou sem novos SUSARs, a data de conclusão é limpa.
  salvar({ id: id(72), versao: ciclo(id(72)).versao, situacao: 'fazer', concluidoEm: '2026-12-01' });
  assert.equal(ciclo(id(72)).concluidoEm, '');

  // Exclusão: sai do painel, a linha fica com o rastro, e o mês volta a ficar livre.
  assert.throws(() => f.server.excluirRegulatorioSusar({ id: id(72), versao: 'antiga' }), /alterado por outro usuário/);
  assert.equal(f.server.excluirRegulatorioSusar({ id: id(72), versao: ciclo(id(72)).versao }).message, 'Ciclo de fev/2027 excluído.');
  assert.equal(ciclo(id(72)), undefined);
  assert.equal(f.server.excluirRegulatorioSusar({ id: id(72) }).message, 'Ciclo já excluído.');
  const linhas = f.ss.sheets.Regulatorio_Susars.rows, excluida = linhas.find((l) => l[0] === id(72));
  assert.equal(excluida[3], 'excluido');
  assert.throws(() => salvar({ id: id(72), versao: excluida[linhas[0].indexOf('Versao')], situacao: 'fazer' }), /excluído/);
  salvar({ id: id(74), projetoId: 'P1', competencia: '2027-02', situacao: 'previsto' });
  assert.deepEqual(f.estado.mudancas.filter((m) => m.recordId === id(72)).map((m) => m.action), ['salvarRegulatorioSusar', 'salvarRegulatorioSusar', 'excluirRegulatorioSusar']);
  assert.ok(f.estado.auditoria.some((a) => JSON.stringify(a).includes('excluirRegulatorioSusar')));
});

test('SUSARs: periodicidade 3, 6 e 2 meses define o próximo ciclo; só ata periódica o cria', () => {
  for (const [meses, proximo] of [['3', '2027-02'], ['6', '2027-05'], ['2', '2027-01']]) {
    const f = comFicha({ susarRegime: 'ata', susarPeriodicidade: meses });
    f.server.salvarRegulatorioSusar({ id: id(80), projetoId: 'P1', competencia: '2026-11', situacao: 'concluido', concluidoEm: '2026-12-01', proximoId: id(81) });
    assert.deepEqual(f.painel().susars.map((c) => [c.competencia, c.situacao]), [['2026-11', 'concluido'], [proximo, 'previsto']], meses);
  }
  // Virada de ano e fim de mês sem transbordo.
  const virada = comFicha({ susarRegime: 'ata', susarPeriodicidade: '2' });
  virada.server.salvarRegulatorioSusar({ id: id(80), projetoId: 'P1', competencia: '2026-12', situacao: 'zero', proximoId: id(81) });
  assert.equal(virada.painel().susars.find((c) => c.id === id(81)).competencia, '2027-02');
  for (const regime of ['aguardando', 'dispensado']) {
    const f = comFicha({ susarRegime: regime });
    f.server.salvarRegulatorioSusar({ id: id(80), projetoId: 'P1', competencia: '2026-11', situacao: 'concluido', concluidoEm: '2026-12-01', proximoId: id(81) });
    assert.equal(f.painel().susars.length, 1, regime);
  }
  // Sem pedir o próximo, nada é previsto.
  const sem = comFicha({ susarRegime: 'ata' });
  sem.server.salvarRegulatorioSusar({ id: id(80), projetoId: 'P1', competencia: '2026-11', situacao: 'concluido', concluidoEm: '2026-12-01' });
  assert.equal(sem.painel().susars.length, 1);
});

// 11/12/2026: a ata (FG-170) e o relatório parcial ao CEP são independentes. A ata tem o próprio ciclo; o relatório, o próprio prazo.
test('SUSARs: tarefas pelo próprio ciclo, sem prazo nem pendência do relatório parcial ao CEP', () => {
  // P1: relatório parcial a até 45 dias, contado da submissão (15/06/2026). Ata trimestral sem nenhum ciclo: nada a cobrar da ata.
  const f = comFicha({ susarRegime: 'ata' });
  let painel = f.painel();
  assert.equal(painel.estudos[0].prazoRelatorio.situacao, 'proximo');
  assert.equal('susarPendenteCep' in painel.estudos[0], false);
  const susar = () => f.painel().tarefas.filter((t) => t.tipo === 'susar');
  assert.deepEqual(susar(), [], 'sem ciclo aberto, sem tarefa de ata, mesmo com o relatório próximo');
  assert.equal(f.painel().tarefas.filter((t) => t.tipo === 'relatorio').length, 1, 'o relatório segue com a própria tarefa');

  // Ciclo aberto até o mês do prazo do relatório: a tarefa é do ciclo, sem herdar o prazo.
  f.server.salvarRegulatorioSusar({ id: id(90), projetoId: 'P1', competencia: '2026-11', situacao: 'assinatura', observacoes: 'Falta anterior' });
  assert.deepEqual(susar(), [{ tipo: 'susar', id: id(90), projetoId: 'P1', titulo: 'Concluir a ata de SUSAR em assinatura', detalhe: 'Referência nov/2026 · Falta anterior', prazo: '', dias: null, desde: '2026-11-01' }]);
  // Concluído: sem tarefa. Previsto futuro não cobra; previsto do mês corrente vira "Preparar", sem prazo.
  const v = f.painel().susars[0].versao;
  f.server.salvarRegulatorioSusar({ id: id(90), versao: v, situacao: 'concluido', concluidoEm: '2026-12-02', proximoId: id(91) });
  assert.deepEqual(susar(), []);
  f.server.salvarRegulatorioSusar({ id: id(92), projetoId: 'P1', competencia: '2026-12', situacao: 'previsto' });
  assert.deepEqual(susar().map((t) => [t.id, t.titulo, t.prazo, t.dias]), [[id(92), 'Preparar a ata de SUSAR', '', null]]);
  // A ata em aberto não muda o relatório: o prazo e a tarefa dele são os mesmos de antes.
  painel = f.painel();
  assert.equal(painel.estudos[0].prazoRelatorio.situacao, 'proximo');
  assert.deepEqual(painel.tarefas.filter((t) => t.tipo === 'relatorio').map((t) => t.titulo), ['Preparar o relatório parcial']);

  // Dispensado (Note to File) e encerrado: ciclo aberto não vira tarefa; aguardando, sim, sem prazo.
  for (const regime of ['dispensado', 'aguardando', 'encerrado']) {
    const g = comFicha({ susarRegime: regime });
    g.server.salvarRegulatorioSusar({ id: id(93), projetoId: 'P1', competencia: '2026-11', situacao: 'fazer' });
    const tarefas = g.painel().tarefas.filter((t) => t.tipo === 'susar');
    assert.deepEqual(tarefas.map((t) => [t.prazo, t.dias]), regime === 'aguardando' ? [['', null]] : [], regime);
  }
});

// 16/12/2026: ata de reunião IPS - FG 170 gerada do ciclo, no texto padrão do setor (atas do BENITO, ENERGIZE, OrigAMI-3 e TALISMAN).
test('SUSARs: ata FG 170 com SUSARs por mês, EAGs, participantes e o último relatório enviado até a data da ata', () => {
  const f = comFicha({ susarRegime: 'ata', susarCanal: 'E-mail / Servidor' });
  comRegistros(f, { relatorios: [
    { id: id(150), projetoId: 'P1', tipo: 'parcial', situacao: 'enviado', enviadoEm: '2026-07-15', criadoEm: '2026-07-15 10:00' },
    // Enviado depois da data da ata: a ata não o cita (o FG 170 do TALISMAN de 03/11 citava um envio de 11/12).
    { id: id(151), projetoId: 'P1', tipo: 'final', situacao: 'enviado', enviadoEm: '2026-12-02', criadoEm: '2026-12-02 10:00' },
    { id: id(152), projetoId: 'P2', tipo: 'parcial', situacao: 'enviado', enviadoEm: '2026-11-30', criadoEm: '2026-11-30 10:00' }
  ] });
  const salvar = (p) => f.server.salvarRegulatorioSusar(p);
  const ciclo = (cid) => f.painel().susars.find((c) => c.id === cid);
  // Só para conferir o texto da ata no teste (split/join: o CodeQL acusa replace de tags como sanitização incompleta).
  const texto = () => f.estado.html.split(/<[^>]*>/).join('');
  // Quem assina vem de Cadastros | Médicos (com gênero, que decide Dr./Dra.).
  const medicos = f.ss.sheets['🩺 Médicos'].rows;
  medicos[0].push('Gênero'); medicos[1].push('Feminino'); medicos[2].push('Masculino');
  medicos.push(['MED-3', 'Catarine Fictícia', 'Oncologia', '', '', '', '', 'Feminino'], ['MED-4', 'Cláudio Fictício', 'Oncologia', '', '', '', '', 'Masculino'],
    ['MED-5', 'Juliana Fictícia', 'Oncologia', '', '', '', '', 'Feminino'], ['MED-6', 'Dario Fictício', 'Oncologia', '', '', '', '', '']);
  salvar({ id: id(160), projetoId: 'P1', competencia: '2026-11', situacao: 'assinatura', ataEm: '2026-12-01',
    contagens: { '2026-08': '1', '2026-09': 2, '2026-10': '0', '2026-11': ' 3 ' }, ultimoSusarEm: '2026-11-18', eagCentro: '06',
    investigador: 'Dra. Catarine Fictícia', participantes: 'Catarine Fictícia\n\n  Cláudio   Fictício \r\nJuliana Fictícia', complemento: '' });
  const c = ciclo(id(160));
  assert.deepEqual(c.contagens, { '2026-08': 1, '2026-09': 2, '2026-10': 0, '2026-11': 3 });
  assert.deepEqual([c.ataEm, c.ultimoSusarEm, c.eagCentro, c.participantes], ['2026-12-01', '2026-11-18', '6', 'Catarine Fictícia\nCláudio Fictício\nJuliana Fictícia']);
  // Contagem sem período (como antes de 17/12): o período sai dos próprios meses.
  assert.deepEqual([c.periodoDe, c.periodoAte], ['2026-08', '2026-11']);
  assert.deepEqual(f.ss.sheets.Regulatorio_Susars.rows[0].slice(-10), ['Ata_Em', 'Contagens_JSON', 'Ultimo_Susar_Em', 'EAG_Centro', 'Investigador', 'Participantes', 'Complemento_Ata',
    'Periodo_De', 'Periodo_Ate', 'Relatorios_Patrocinador']);

  const doc = f.server.gerarRegulatorioSusarAta(id(160));
  assert.deepEqual([doc.fileName, doc.mimeType], ['IPS - FG 170 - ALFA_Dez26.pdf', 'application/pdf']);
  assert.match(texto(), /PROTOCOLO \(NOME REDUZIDO\): ALF-001 \(ALFA\)/);
  assert.match(texto(), /INVESTIGADOR PRINCIPAL: Dra\. Catarine Fictícia/);
  assert.match(texto(), /DATA: 01\/Dez\/2026/);
  assert.match(texto(), /Reunião sobre Gerenciamento de Relatórios de Segurança \(Eventos Adversos\): A PI realiza esta reunião com os sub-investigadores para discussão\/revisão dos relatórios de segurança recebidos no período de Agosto \(1 SUSAR\), Setembro \(2 SUSARs\), Outubro \(0 SUSARs\) e Novembro \(3 SUSARs\) do ano de 2026\./);
  assert.match(texto(), /Houve a ocorrência de 6 EAGs no centro até o momento\./);
  assert.match(texto(), /A PI comentou sobre os SUSARs encaminhados por e-mail, até a data de 18 de novembro de 2026, os quais estão todos salvos no servidor do IPS/);
  assert.match(texto(), /O relatório parcial foi gerado pela coordenadora de regulatórios, preenchido pela coordenadora de estudo, revisado e assinado pela PI e notificado ao CEP\/UCS na data de 15 de julho de 2026\./);
  assert.equal((f.estado.html.match(/<div class="cx">X<\/div>/g) || []).length, 1, 'só o tópico de eventos adversos marcado');
  assert.match(f.estado.html, /<div class="cx">X<\/div><\/td><td class="tx">EVENTOS ADVERSOS \(EAs\) E EVENTOS ADVERSOS GRAVES \(EAGs\)<\/td>/);
  assert.deepEqual([...f.estado.html.matchAll(/<td class="nome">([^<]*)<\/td>/g)].map((m) => m[1]), ['Catarine Fictícia', 'Cláudio Fictício', 'Juliana Fictícia']);

  // Nome novo fora do cadastro: recusado, nada gravado. Grafia livre do mesmo médico: gravada como no cadastro, sem tratamento e sem repetir.
  const versao160 = () => ciclo(id(160)).versao;
  assert.throws(() => salvar({ id: id(160), versao: versao160(), participantes: 'Catarine Fictícia\nZé Digitado' }), /O participante "Zé Digitado" não está em Cadastros \| Médicos/);
  assert.throws(() => salvar({ id: id(160), versao: versao160(), investigador: 'Dr. Zé Digitado' }), /O investigador principal "Dr\. Zé Digitado" não está em Cadastros \| Médicos/);
  assert.equal(ciclo(id(160)).participantes, 'Catarine Fictícia\nCláudio Fictício\nJuliana Fictícia');
  salvar({ id: id(160), versao: versao160(), investigador: 'claudio ficticio', participantes: 'CATARINE FICTICIA\nDra. Ana Fictícia\ncatarine fictícia\nDario Fictício' });
  assert.deepEqual([ciclo(id(160)).investigador, ciclo(id(160)).participantes], ['Dr. Cláudio Fictício', 'Catarine Fictícia\nAna Fictícia\nDario Fictício']);
  // Sem gênero no cadastro: Dr(a).
  salvar({ id: id(160), versao: versao160(), investigador: 'Dario Fictício' });
  assert.equal(ciclo(id(160)).investigador, 'Dr(a). Dario Fictício');
  // Nome já gravado que saiu do cadastro (renomeado): continua aceito enquanto não for trocado.
  medicos[6][1] = 'Dario Renomeado'; medicos[4][1] = 'Cláudio Renomeado';
  salvar({ id: id(160), versao: versao160(), investigador: 'Dr(a). Dario Fictício', participantes: 'Catarine Fictícia\nAna Fictícia\nDario Fictício', complemento: 'ok' });
  assert.deepEqual([ciclo(id(160)).investigador, ciclo(id(160)).participantes], ['Dr(a). Dario Fictício', 'Catarine Fictícia\nAna Fictícia\nDario Fictício']);
  assert.throws(() => salvar({ id: id(160), versao: versao160(), participantes: 'Catarine Fictícia\nCláudio Fictício' }), /"Cláudio Fictício" não está em Cadastros/);
  salvar({ id: id(160), versao: versao160(), investigador: 'Dra. Catarine Fictícia', participantes: 'Catarine Fictícia\nCláudio Renomeado\nJuliana Fictícia', complemento: '' });

  // O que falta para gerar, e as validações dos campos da ata.
  salvar({ id: id(161), projetoId: 'P1', competencia: '2027-02', situacao: 'fazer' });
  assert.throws(() => f.server.gerarRegulatorioSusarAta(id(161)), /complete: data da ata, SUSARs por mês, EAGs no centro, investigador principal, participantes\./);
  const v = () => ciclo(id(161)).versao;
  assert.throws(() => salvar({ id: id(161), versao: v(), contagens: { '2026-12': 1, '2027-02': 1 } }), /devem ser os do período coberto \(dez\/2026 a fev\/2027\)/);
  // Período explícito: De e Até juntos, De antes de Até, até 12 meses, sem passar do mês da ata; a contagem é a dos meses dele.
  assert.throws(() => salvar({ id: id(161), versao: v(), periodoDe: '2026-11' }), /De e Até/);
  assert.throws(() => salvar({ id: id(161), versao: v(), periodoDe: '2027-01', periodoAte: '2026-11' }), /começa depois de terminar \(jan\/2027 a nov\/2026\)/);
  assert.throws(() => salvar({ id: id(161), versao: v(), periodoDe: '2026-12', periodoAte: '2027-03' }), /termina depois do mês do ciclo \(fev\/2027\)/);
  assert.throws(() => salvar({ id: id(161), versao: v(), periodoDe: '2026-01', periodoAte: '2027-01' }), /no máximo 12 meses/);
  assert.throws(() => salvar({ id: id(161), versao: v(), periodoDe: '2026-13', periodoAte: '2027-01' }), /mês "De" do período coberto/);
  assert.throws(() => salvar({ id: id(161), versao: v(), periodoDe: '2026-11', periodoAte: '2027-01', contagens: { '2026-12': 1, '2027-01': 1 } }), /período coberto \(nov\/2026 a jan\/2027\)/);
  assert.throws(() => salvar({ id: id(161), versao: v(), contagens: { '2027-01': 1, '2027-02': '' } }), /chegaram em fev\/2027/);
  assert.throws(() => salvar({ id: id(161), versao: v(), contagens: { '2027-01': -1, '2027-02': 1 } }), /chegaram em jan\/2027/);
  assert.throws(() => salvar({ id: id(161), versao: v(), contagens: Object.fromEntries(Array.from({ length: 13 }, (_, i) => [f.server.regSusarAtaMes_('2027-02', -i), 0])) }), /no máximo 12 meses/);
  assert.throws(() => salvar({ id: id(161), versao: v(), eagCentro: 'dois' }), /EAGs no centro como número inteiro/);
  assert.throws(() => salvar({ id: id(161), versao: v(), ultimoSusarEm: '2026-12-20' }), /não pode ser futura/);
  assert.throws(() => salvar({ id: id(161), versao: v(), participantes: Array.from({ length: 13 }, (_, i) => 'Pessoa ' + i).join('\n') }), /até 12 participantes/);
  // Todos em branco: contagem não informada. Mês da ata trocado: vale enquanto o período não passar dele.
  salvar({ id: id(161), versao: v(), contagens: {} });
  assert.equal(f.ss.sheets.Regulatorio_Susars.rows.find((l) => l[0] === id(161))[12], '');
  salvar({ id: id(161), versao: v(), contagens: { '2027-01': 0, '2027-02': '0' } });
  assert.deepEqual([ciclo(id(161)).periodoDe, ciclo(id(161)).periodoAte], ['2027-01', '2027-02']);
  assert.throws(() => salvar({ id: id(161), versao: v(), competencia: '2027-01' }), /termina depois do mês do ciclo \(jan\/2027\)/);
  // Período de 8 meses, como a ata do CROSSING de ago/2026 depois da de dez/2025: o mês da ata não amarra a janela.
  salvar({ id: id(162), projetoId: 'P1', competencia: '2026-08', situacao: 'fazer', periodoDe: '2025-12', periodoAte: '2026-07',
    contagens: Object.fromEntries(['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07'].map((m) => [m, 0])) });
  assert.equal(Object.keys(ciclo(id(162)).contagens).length, 8);
  f.server.excluirRegulatorioSusar({ id: id(162), versao: ciclo(id(162)).versao });

  // Sem SUSARs no período: dispensa a data do último. Data da ata futura vale. "Dr." → o PI; canal de plataforma; complemento escapado.
  const ficha = f.painel().estudos[0];
  f.server.salvarRegulatorioEstudo({ id: 'P1', versao: ficha.versao, susarCanal: 'Investigator Space' });
  salvar({ id: id(161), versao: v(), ataEm: '2027-03-01', eagCentro: '0', investigador: 'Dr. Bruno Fictício', participantes: 'Bruno Fictício', complemento: 'Acknowledgement <feito>' });
  assert.equal(f.server.gerarRegulatorioSusarAta(id(161)).fileName, 'IPS - FG 170 - ALFA_Mar27.pdf');
  assert.match(texto(), /O PI realiza esta reunião .* no período de Janeiro \(0 SUSARs\) e Fevereiro \(0 SUSARs\) do ano de 2027\./);
  assert.match(texto(), /Não houve ocorrência de EAGs no centro até o momento\./);
  assert.match(texto(), /Não foram recebidos novos SUSARs no período\./);
  assert.doesNotMatch(texto(), /comentou sobre os SUSARs/);
  assert.match(texto(), /O relatório final foi gerado .* assinado pelo PI e notificado ao CEP\/UCS na data de 2 de dezembro de 2026\./);
  assert.match(f.estado.html, /<p>Acknowledgement &lt;feito&gt;<\/p>/);
  // Com SUSARs, a data do último passa a faltar. Período que atravessa o ano: o ano em cada mês; canal de plataforma.
  salvar({ id: id(161), versao: v(), periodoDe: '2026-12', periodoAte: '2027-02', contagens: { '2026-12': 2, '2027-01': 1, '2027-02': 0 } });
  assert.throws(() => f.server.gerarRegulatorioSusarAta(id(161)), /complete: data do último SUSAR\./);
  salvar({ id: id(161), versao: v(), ultimoSusarEm: '2026-12-05' });
  f.server.gerarRegulatorioSusarAta(id(161));
  assert.match(texto(), /no período de Dezembro de 2026 \(2 SUSARs\), Janeiro de 2027 \(1 SUSAR\) e Fevereiro de 2027 \(0 SUSARs\)\./);
  assert.match(texto(), /O PI comentou sobre os SUSARs disponíveis na plataforma Investigator Space, até a data de 5 de dezembro de 2026,/);

  // Excluído não gera.
  f.server.excluirRegulatorioSusar({ id: id(161), versao: v() });
  assert.throws(() => f.server.gerarRegulatorioSusarAta(id(161)), /não existe mais/);
});

// 17/12/2026: patrocinador que manda conjuntos de SUSARs (CROSSING: PSLL, SAE Listing) — a ata cita os arquivos, sem contagem por mês.
test('SUSARs: ata FG 170 pelos relatórios do patrocinador, escolhida nas regras do projeto', () => {
  const f = comFicha({ susarRegime: 'ata', susarCanal: 'E-mail / Servidor' });
  const salvar = (p) => f.server.salvarRegulatorioSusar(p);
  const ciclo = (cid) => f.painel().susars.find((c) => c.id === cid);
  const texto = () => f.estado.html.split(/<[^>]*>/).join('');
  const ficha = () => f.painel().estudos.find((e) => e.id === 'P1');
  assert.throws(() => f.server.salvarRegulatorioEstudo({ id: 'P1', versao: ficha().versao, susarFormato: 'arquivo' }), /formato da ata FG 170/);
  f.server.salvarRegulatorioEstudo({ id: 'P1', versao: ficha().versao, susarFormato: 'relatorios' });
  assert.equal(ficha().susarFormato, 'relatorios');
  assert.equal(f.ss.sheets.Regulatorio_Estudos.rows[0].slice(-1)[0], 'SUSAR_Formato_Ata');

  salvar({ id: id(165), projetoId: 'P1', competencia: '2026-08', situacao: 'fazer', ataEm: '2026-08-03', eagCentro: '0',
    investigador: 'Dr. Bruno Fictício', participantes: 'Bruno Fictício\nAna Fictícia' });
  // Sem contagem e sem a data do último SUSAR: falta só a lista de relatórios.
  assert.throws(() => f.server.gerarRegulatorioSusarAta(id(165)), /complete: relatórios do patrocinador\.$/);
  assert.throws(() => salvar({ id: id(165), versao: ciclo(id(165)).versao, relatoriosPatrocinador: Array.from({ length: 13 }, (_, i) => 'R' + i).join('\n') }), /até 12 relatórios/);
  salvar({ id: id(165), versao: ciclo(id(165)).versao, relatoriosPatrocinador: ' VV-SLD-000140244_v1.0_PSLL_Tezspire17 Jun 2025-16 Dec 2025 \n\nSAE Listing 02Oct2025 - 01Apr2026\r\nPSLL <Tezspire>' });
  assert.equal(ciclo(id(165)).relatoriosPatrocinador, 'VV-SLD-000140244_v1.0_PSLL_Tezspire17 Jun 2025-16 Dec 2025\nSAE Listing 02Oct2025 - 01Apr2026\nPSLL <Tezspire>');
  f.server.gerarRegulatorioSusarAta(id(165));
  assert.match(texto(), /O PI realiza esta reunião com os sub-investigadores para discussão\/revisão dos relatórios de segurança recebidos \(VV-SLD-000140244_v1\.0_PSLL_Tezspire17 Jun 2025-16 Dec 2025; SAE Listing 02Oct2025 - 01Apr2026; PSLL &lt;Tezspire&gt;\)\./);
  assert.doesNotMatch(texto(), /comentou sobre os SUSARs|Não foram recebidos novos SUSARs|no período de/);
  // Com a data do último SUSAR, a frase do canal volta.
  salvar({ id: id(165), versao: ciclo(id(165)).versao, ultimoSusarEm: '2026-07-21' });
  f.server.gerarRegulatorioSusarAta(id(165));
  assert.match(texto(), /O PI comentou sobre os SUSARs encaminhados por e-mail, até a data de 21 de julho de 2026, os quais estão todos salvos/);
  // Por mês outra vez: o mesmo ciclo pede a contagem.
  f.server.salvarRegulatorioEstudo({ id: 'P1', versao: ficha().versao, susarFormato: '' });
  assert.throws(() => f.server.gerarRegulatorioSusarAta(id(165)), /complete: SUSARs por mês\.$/);
  // Navegador: mesma lista de pendências nos dois formatos.
  const vm = require('node:vm');
  const context = vm.createContext({ document: { addEventListener() {}, getElementById: () => null }, window: {}, esc: (x) => String(x), norm: (x) => String(x || '') });
  vm.runInContext(readProjectFile('IndexRegulatorioScripts.html').replace(/^\s*<script>/i, '').replace(/<\/script>\s*$/i, ''), context);
  const c = ciclo(id(165)), linha = f.ss.sheets.Regulatorio_Susars.rows.find((l) => l[0] === id(165));
  const gravado = Object.fromEntries(f.server.REG_TABELAS_.susars.campos.map((campo, i) => [campo[0], linha[i] || '']));
  for (const formato of ['', 'relatorios']) assert.deepEqual([...context.regSusarAtaFalta(c, formato)], [...f.server.regSusarAtaFalta_(gravado, formato)], formato);
  assert.equal(context.regSusarTotalTexto(c), '3 relatórios');
});

test('SUSARs: aba de ciclos antiga, sem as colunas da ata, é lida e completada na gravação', () => {
  const f = comFicha({ susarRegime: 'ata' });
  const antigas = f.server.regCabecalhos_('susars').slice(0, 11);
  f.ss.sheets.Regulatorio_Susars = new FakeSheet('Regulatorio_Susars', [antigas,
    [id(170), 'P1', '2026-08', 'concluido', '2026-09-01', '', '1', '2026-09-01 10:00', 'outra@example.invalid', '2026-09-01 10:00', 'outra@example.invalid']]);
  const antigo = f.painel().susars[0];
  assert.deepEqual([antigo.competencia, antigo.contagens, antigo.ataEm, antigo.eagCentro], ['2026-08', {}, '', '']);
  assert.equal(f.ss.sheets.Regulatorio_Susars.rows[0].length, 11, 'a leitura não muda a aba');
  f.server.salvarRegulatorioSusar({ id: id(170), versao: '1', observacoes: 'Arquivada' });
  assert.deepEqual(f.ss.sheets.Regulatorio_Susars.rows[0], f.server.regCabecalhos_('susars'));
  assert.deepEqual(f.ss.sheets.Regulatorio_Susars.rows[1].slice(0, 6), [id(170), 'P1', '2026-08', 'concluido', '2026-09-01', 'Arquivada']);
});

test('SUSARs: período e pendências da ata no navegador seguem as regras do servidor', () => {
  const vm = require('node:vm');
  const f = comFicha({ susarRegime: 'ata' });
  f.server.salvarRegulatorioSusar({ id: id(180), projetoId: 'P1', competencia: '2026-05', situacao: 'concluido', concluidoEm: '2026-06-01' });
  f.server.salvarRegulatorioSusar({ id: id(181), projetoId: 'P1', competencia: '2026-08', situacao: 'concluido', concluidoEm: '2026-09-01', eagCentro: '0' });
  f.server.salvarRegulatorioSusar({ id: id(182), projetoId: 'P1', competencia: '2026-11', situacao: 'fazer', contagens: { '2026-09': 1, '2026-10': 0, '2026-11': 2 } });
  const painel = f.painel();
  const context = vm.createContext({ document: { addEventListener() {}, getElementById: () => null }, window: {}, esc: (x) => String(x), norm: (x) => String(x || '') });
  vm.runInContext(readProjectFile('IndexRegulatorioScripts.html').replace(/^\s*<script>/i, '').replace(/<\/script>\s*$/i, ''), context);
  context.REG.dados = painel;
  context.REG.form = { projetoId: 'P1', id: id(182), meses: 3 };
  // Período sugerido (17/12): Até = mês anterior ao da ata; De = mês seguinte ao fim da ata anterior (o período gravado, o fim da
  // contagem ou, sem nada, o mês anterior ao dela). Sem anterior, De fica em branco. O gravado prevalece.
  const sugerido = (competencia, extra) => ({ ...context.regSusarAtaPeriodoSugerido(Object.assign({ competencia }, extra), context.regSusarAtaAnterior('P1', competencia, 'novo')) });
  assert.deepEqual(sugerido('2027-02'), { de: '2026-12', ate: '2027-01' });
  assert.deepEqual(sugerido('2026-08'), { de: '2026-05', ate: '2026-07' });
  assert.deepEqual(sugerido('2026-03'), { de: '', ate: '2026-02' });
  assert.deepEqual(sugerido('2027-02', { periodoDe: '2026-10', periodoAte: '2027-02' }), { de: '2026-10', ate: '2027-02' });
  assert.deepEqual(sugerido('2027-02', { contagens: { '2026-11': 1, '2026-12': 0 } }), { de: '2026-11', ate: '2026-12' });
  // Meses do período, com as mesmas recusas do servidor.
  assert.deepEqual([...context.regSusarAtaMesesPeriodo('2025-12', '2026-07', '2026-08').meses], ['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07']);
  assert.match(context.regSusarAtaMesesPeriodo('', '2026-07', '2026-08').erro, /De e Até/);
  assert.match(context.regSusarAtaMesesPeriodo('2026-08', '2026-07', '2026-08').erro, /começa depois/);
  assert.match(context.regSusarAtaMesesPeriodo('2026-01', '2026-09', '2026-08').erro, /depois do mês da ata/);
  assert.match(context.regSusarAtaMesesPeriodo('2025-01', '2026-01', '2026-08').erro, /12 meses/);
  assert.equal(context.regSusarTotalTexto(painel.susars.find((c) => c.id === id(182))), '3 SUSARs em 3 meses');
  // A mesma lista de pendências do servidor, para cada ciclo gravado.
  for (const c of painel.susars) {
    const servidor = f.server.regSusarAtaFalta_(f.ss.sheets.Regulatorio_Susars.rows.slice(1).map((l) => Object.fromEntries(f.server.regCabecalhos_('susars').map((h, i) => [f.server.REG_TABELAS_.susars.campos[i][0], l[i] || '']))).find((r) => r.id === c.id));
    assert.deepEqual([...context.regSusarAtaFalta(c)], [...servidor], c.id);
  }
  // Sugestão de investigador e participantes: termos de sigilo médicos do projeto, o responsável primeiro; sem eles, o cadastro.
  context.REG.dados = Object.assign({}, painel, {
    equipe: [{ id: 'E1', categoria: 'medico' }, { id: 'E2', categoria: 'medico' }, { id: 'E3', categoria: 'equipe' }],
    termos: [{ projetoId: 'P1', profissionalId: 'E2', papel: 'equipe', situacao: 'assinado', nome: 'Bruno Fictício', assinatura: 'Dr. Bruno Fictício' },
      { projetoId: 'P1', profissionalId: 'E3', papel: 'equipe', situacao: 'enviado', nome: 'Coordenadora Fictícia', assinatura: 'Coordenadora Fictícia' },
      { projetoId: 'P1', profissionalId: 'E1', papel: 'responsavel', situacao: 'enviado', nome: 'Ana Fictícia', assinatura: 'Dra. Ana Fictícia' },
      { projetoId: 'P1', profissionalId: 'E2', papel: 'equipe', situacao: 'cancelado', nome: 'Cancelado Fictício', assinatura: 'Dr. Cancelado' }]
  });
  const p = painel.projetos.find((x) => x.id === 'P1');
  assert.deepEqual({ ...context.regSusarAtaSugestao(p, null) }, { investigador: 'Dra. Ana Fictícia', participantes: 'Ana Fictícia\nBruno Fictício' });
  assert.deepEqual({ ...context.regSusarAtaSugestao(p, { investigador: 'Dr. X', participantes: 'X\nY' }) }, { investigador: 'Dr. X', participantes: 'X\nY' });
  context.REG.dados = Object.assign({}, painel, { equipe: [], termos: [] });
  assert.deepEqual({ ...context.regSusarAtaSugestao(p, null) }, { investigador: 'Dra. Fictícia', participantes: 'Fictícia' });
  // Escolha pelo cadastro de Médicos (16/12): nome sem acento nem tratamento acha o médico; opções sem quem já está na lista;
  // tratamento pelo gênero, como o servidor grava.
  context.normSelectValue = (x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  context.REG.dados = Object.assign({}, painel, { podeEditar: true, medicos: [
    { id: 'MED-1', nome: 'Dra. Ana Fictícia', especialidade: 'Cardiologia', genero: 'Feminino' },
    { id: 'MED-2', nome: 'Bruno Fictício', especialidade: '', genero: 'Masculino' }, { id: 'MED-3', nome: 'Caio Fictício', especialidade: 'Oncologia', genero: '' }] });
  assert.equal(context.regSusarAtaMedicoPorNome('dra. ana ficticia').id, 'MED-1');
  assert.equal(context.regSusarAtaMedicoPorNome('Zé Digitado'), null);
  assert.deepEqual(context.regSusarAtaOpcoesMedicos(['Ana Fictícia']).map((o) => [...o]), [['MED-2', 'Bruno Fictício'], ['MED-3', 'Caio Fictício — Oncologia']]);
  assert.deepEqual(['Feminino', 'Masculino', 'Não informado', ''].map(context.regSusarAtaTitulo), ['Dra.', 'Dr.', 'Dr(a).', 'Dr(a).']);
  for (const m of context.REG.dados.medicos) {
    assert.equal(context.regSusarAtaTitulo(m.genero) + ' ' + context.regSusarAtaNomeMedico(m), f.server.regSusarAtaTitulo_(m.genero) + ' ' + f.server.regSusarAtaSemTitulo_(m.nome));
  }
});

function cenarioSusars() {
  const f = cenarioDashboard();
  // Direto na aba: P2 tem cadastro incompleto (base na aprovação sem a data), que a gravação recusaria.
  const aba = f.ss.sheets.Regulatorio_Estudos, col = aba.rows[0].indexOf('SUSAR_Regime');
  const regimes = { P1: 'ata', P2: 'aguardando', [id(11)]: 'dispensado', [id(12)]: 'encerrado' };
  aba.rows.slice(1).forEach((linha) => { if (regimes[linha[0]]) { linha[col] = regimes[linha[0]]; linha[col + 1] = '3'; } });
  comRegistros(f, { susars: [
    { id: id(101), projetoId: 'P1', competencia: '2026-08', situacao: 'concluido', concluidoEm: '2026-09-02' },
    { id: id(102), projetoId: 'P1', competencia: '2026-11', situacao: 'assinatura' },
    { id: id(103), projetoId: 'P1', competencia: '2026-12', situacao: 'previsto' },
    { id: id(104), projetoId: 'P1', competencia: '2027-02', situacao: 'previsto' },
    { id: id(105), projetoId: id(11), competencia: '2026-07', situacao: 'zero' },
    { id: id(106), projetoId: id(11), competencia: '2026-10', situacao: 'fazer' },
    { id: id(107), projetoId: 'P2', competencia: '2026-05', situacao: 'concluido', concluidoEm: '2026-06-10' },
    { id: id(108), projetoId: 'P1', competencia: '2026-09', situacao: 'excluido' }
  ] });
  return f;
}

test('SUSARs: Dashboard repete os números do cartão do módulo e soma as atas concluídas nos recortes', () => {
  const f = cenarioSusars();
  const r = plain(f.server.getRegulatorioDashboardResumo_());
  // Abertos: assinatura de nov e o previsto do mês corrente (P1). Previsto futuro, excluído e ciclo de dispensado não contam.
  assert.deepEqual(r.susars, { abertos: 2, assinatura: 1, projetos: 2,
    situacao: { emDia: 0, assinatura: 1, fazer: 0, aguardando: 1, dispensado: 1 } });
  const modulo = cartoesDoModulo(f.painel());
  assert.deepEqual(modulo.cartoes[5], [String(r.susars.abertos), r.susars.assinatura + ' em assinatura']);
  assert.equal(modulo.rotulos[5], 'Atas SUSAR em aberto');
  // As tarefas do módulo são os mesmos ciclos em aberto.
  assert.deepEqual(f.painel().tarefas.filter((t) => t.tipo === 'susar').map((t) => t.id).sort(), [id(102), id(103)]);
  // Entregas: pela data de conclusão; sem ela, pelo mês de referência. Excluído não conta.
  const p = r.periodos;
  assert.equal(p.meses['2026-09'].entregas.susar, 1);
  assert.equal(p.meses['2026-07'].entregas.susar, 1);
  assert.equal(p.meses['2026-06'].entregas.susar, 1);
  assert.equal(p.anos['2026'].entregas.susar, 3);
  assert.equal(p.global.entregas.susar, 3);
  assert.equal(Object.keys(p.meses).filter((k) => (p.meses[k].entregas || {}).susar).reduce((t, k) => t + p.meses[k].entregas.susar, 0), p.anos['2026'].entregas.susar);
  // Nada de ID ou observação de ciclo no resumo.
  assert.equal(JSON.stringify(r).includes('teste-registro'), false);
});

test('SUSARs: grade do módulo agrupa ciclos por trimestre, semestre ou bimestre e filtra como os cartões', () => {
  const f = cenarioSusars();
  const vm = require('node:vm');
  const context = vm.createContext({ document: { addEventListener() {}, getElementById: () => null }, window: {},
    esc: (v) => String(v), norm: (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase() });
  vm.runInContext(readProjectFile('IndexRegulatorioScripts.html').replace(/^\s*<script>/i, '').replace(/<\/script>\s*$/i, ''), context);
  context.REG.dados = f.painel();
  const itens = context.regItens('susars', '');
  const item = (pid) => itens.find((i) => i.p.id === pid);
  const contar = (filtro) => context.regContar('susars', filtro, itens);
  assert.equal(Array.from(context.REG_FILTROS.susars, (f) => f[0]).includes('cep'), false, 'sem o filtro de pendência do relatório');
  assert.equal(contar('assinatura'), 1);
  assert.equal(contar('aguardando'), 1);
  assert.equal(contar('dispensados'), 2);
  // Trimestral: 4 blocos de uma coluna; o ciclo de dezembro cai no 4º.
  const tri = context.regSusarBlocos(item('P1'), '2026');
  assert.deepEqual(Array.from(tri, (b) => [b.colspan, b.ciclos.length]), [[1, 0], [1, 0], [1, 1], [1, 2]]);
  // Semestral: 2 blocos de duas colunas; bimestral: 6 ciclos na largura dos 4.
  const semestral = Object.assign({}, item('P1'), { f: Object.assign({}, item('P1').f, { susarPeriodicidade: '6' }) });
  assert.deepEqual(Array.from(context.regSusarBlocos(semestral, '2026'), (b) => [b.colspan, b.rotulo, b.ciclos.length]), [[2, '1º sem.', 0], [2, '2º sem.', 3]]);
  const bimestral = Object.assign({}, item('P1'), { f: Object.assign({}, item('P1').f, { susarPeriodicidade: '2' }) });
  const bi = context.regSusarBlocos(bimestral, '2026');
  assert.equal(bi.length, 1);
  assert.deepEqual(Array.from(bi[0].slots, (s) => s.ciclos.length), [0, 0, 0, 1, 0, 2]);
  // Dispensado: faixa nas quatro colunas, com os ciclos do ano.
  const faixa = context.regSusarBlocos(item(id(11)), '2026');
  assert.deepEqual(Array.from(faixa, (b) => [b.colspan, b.faixa, b.ciclos.length]), [[4, 'dispensado', 2]]);
  // Grupo de subestudos e projeto sem regras nem ciclos: uma faixa, sem os quatro "+ Registrar".
  context.REG.dados.projetos.push({ id: 'PG', nome: 'GAMA', codigo: 'GAM-01', ativo: true, selecionado: true },
    { id: 'PG-1', nome: 'GAMA · SUB-1', codigo: 'SUB-1', principalId: 'PG', ativo: true, selecionado: true },
    { id: 'PN', nome: 'NOVO', codigo: 'NOV-01', ativo: true, selecionado: true });
  const grupo = { p: context.REG.dados.projetos.find((p) => p.id === 'PG'), f: undefined, ciclos: [] };
  const semRegras = { p: context.REG.dados.projetos.find((p) => p.id === 'PN'), f: { susarRegime: '', susarPeriodicidade: '' }, ciclos: [] };
  const blocos = (item) => Array.from(context.regSusarBlocos(item, '2026'), (b) => [b.colspan, b.faixa || '']);
  assert.deepEqual(blocos(grupo), [[4, 'grupo']]);
  assert.deepEqual(blocos(semRegras), [[4, 'nao_configurado']]);
  // Sem cadastro, mas sem subestudos: também não configurado.
  assert.deepEqual(blocos({ p: semRegras.p, f: undefined, ciclos: [] }), [[4, 'nao_configurado']]);
  // Com um ciclo avulso registrado (mesmo de outro ano), os quatro blocos continuam, para não esconder o ciclo.
  const avulso = Object.assign({}, semRegras, { ciclos: [{ id: id(150), projetoId: 'PN', competencia: '2025-12', situacao: 'concluido', concluidoEm: '', observacoes: '' }] });
  assert.deepEqual(blocos(avulso), [[1, ''], [1, ''], [1, ''], [1, '']]);
  const htmlBloco = (item) => context.regSusarBlocos(item, '2026').map((b) => context.regSusarBlocoHtml(item, b)).join('');
  assert.match(htmlBloco(grupo), /^<td colspan="4" class="reg-susar-faixa" data-rotulo="SUSARs"><div class="reg-susar-faixa-box reg-susar-faixa-grupo">[^]*Por subestudo/);
  assert.match(htmlBloco(semRegras), /reg-susar-faixa-nao_configurado[^]*Regras de SUSAR ainda não definidas/);
  for (const item of [grupo, semRegras]) assert.doesNotMatch(htmlBloco(item), /Registrar|<button/);
  assert.equal((htmlBloco(avulso).match(/class="reg-susar-novo"/g) || []).length, 4, 'slots silenciosos, sem o link azul');
  assert.doesNotMatch(htmlBloco(avulso), /tc-link/);
  // Aguardando: faixa em cartão interno com o "+ Registrar" compacto; o dispensado, sem.
  assert.match(htmlBloco(item('P2')), /reg-susar-faixa-box reg-susar-faixa-aguardando[^]*class="reg-susar-novo"/);
  assert.doesNotMatch(htmlBloco(item(id(11))), /reg-susar-novo/);
  // Cartão do ciclo: tom pela situação efetiva, ícone decorativo e chip na linha do mês.
  const tom = (situacao, competencia) => context.regSusarCicloHtml({ id: 'c1', competencia, situacao, concluidoEm: '', observacoes: '' }).match(/class="reg-susar-ciclo ([^"]*)"/)[1];
  assert.deepEqual(['concluido', 'zero', 'assinatura', 'fazer', 'conferir'].map((s) => tom(s, '2026-09')),
    ['reg-susar-ciclo-concluido', 'reg-susar-ciclo-zero', 'reg-susar-ciclo-assinatura', 'reg-susar-ciclo-fazer', 'reg-susar-ciclo-conferir']);
  assert.equal(context.REG.dados.hoje.slice(0, 7), '2026-12');
  assert.equal(tom('previsto', '2026-12'), 'reg-susar-ciclo-vencido', 'previsto cujo mês chegou: mesmo tom de a fazer');
  assert.equal(tom('previsto', '2027-02'), 'reg-susar-ciclo-previsto');
  const cartao = context.regSusarCicloHtml({ id: 'c2', competencia: '2026-11', situacao: 'concluido', concluidoEm: '2026-12-01', observacoes: 'Arquivada' });
  assert.match(cartao, /<span class="reg-susar-topo"><span class="reg-susar-mes"><span class="material-symbols-outlined" aria-hidden="true">check_circle<\/span>nov\/2026<\/span><span class="chip chip-green">Concluído<\/span><\/span><span class="reg-sub">em 01\/12\/2026<\/span><span class="reg-sub">Arquivada<\/span><\/button>$/);
  // Cabeçalho: o trimestre corrente em destaque só no ano corrente.
  context.REG.aba = 'susars';
  const atual = (ano) => { context.REG.ano = ano; return [...context.regHtmlSusars([item('P1')], false).matchAll(/<th scope="col"( class="reg-col-atual")?>/g)].map((m) => !!m[1]); };
  assert.deepEqual(atual('2026'), [false, false, false, false, true, false]);
  assert.deepEqual(atual('2027'), [false, false, false, false, false, false]);
  context.REG.ano = '';
  // Impressão: as faixas em texto limpo.
  let folha;
  context.agendaPrintShell = (opts) => opts;
  context.agendaAbrirJanelaImpressao = (titulo, opts) => { folha = opts; };
  context.regItens = () => [grupo, { p: context.REG.dados.projetos.find((p) => p.id === 'PG-1'), f: { susarRegime: 'ata', susarPeriodicidade: '3' }, ciclos: [] }, semRegras];
  context.REG.filtro = '';
  context.regImprimirSusars('', ['', 'Todos']);
  assert.match(folha.body, /<td>GAMA<\/td><td colspan="4"><span style="color:#5f6368">Por subestudo<\/span><\/td>/);
  assert.match(folha.body, /<td>NOVO<\/td><td colspan="4"><span style="color:#5f6368">Não configurado<\/span><\/td>/);
  assert.doesNotMatch(folha.body, /Regras de SUSAR ainda não definidas/);
  // Mesmo número do Dashboard.
  assert.equal(context.regSusarNumeros(context.REG.dados).abertos, plain(f.server.getRegulatorioDashboardResumo_()).susars.abertos);
  assert.equal(context.regSusarMes('2026-11'), 'nov/2026');
});

test('Para fazer: medalhão por tipo, título em destaque, chip da etapa com a cor da situação e ação principal', () => {
  const f = cenarioSusars();
  const vm = require('node:vm');
  const context = vm.createContext({ document: { addEventListener() {}, getElementById: () => null }, window: {},
    esc: (v) => String(v), norm: (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase() });
  vm.runInContext(readProjectFile('IndexRegulatorioScripts.html').replace(/^\s*<script>/i, '').replace(/<\/script>\s*$/i, ''), context);
  context.REG.dados = f.painel();
  context.REG.aba = 'fazer';
  const d = context.REG.dados;
  const susar = d.tarefas.filter((t) => t.tipo === 'susar');
  // Em assinatura: azul; previsto do mês corrente: laranja, como na grade de SUSARs.
  assert.deepEqual(susar.map((t) => { const r = context.regResumoTarefa(t); return [t.id, r.etapa, r.etapaCor]; }).sort(),
    [[id(102), 'Em assinatura', 'blue'], [id(103), 'Previsto, já vencido', 'orange']].sort());
  const html = context.regHtmlFazer(susar, true);
  assert.match(html, /<span class="reg-assunto reg-a-susar"><span class="material-symbols-outlined" aria-hidden="true">fact_check<\/span><span><strong class="reg-carta-titulo">Concluir a ata de SUSAR em assinatura<\/strong> <span class="chip chip-blue">Em assinatura<\/span>/);
  assert.match(html, /<span class="chip chip-orange">Previsto, já vencido<\/span>/);
  assert.doesNotMatch(html, /chip-gray">(Em assinatura|Previsto)/);
  assert.match(html, /<button type="button" class="tc-acao reg-acao-primaria" data-reg-acao="susar"/);
  // Ciclo vazio: um "Registrar" também em destaque. Sem edição: botão padrão.
  assert.match(context.regHtmlFazer([{ tipo: 'susar', id: '', projetoId: 'P1', titulo: 'Registrar', detalhe: '', prazo: '', dias: null }], true),
    /class="tc-acao reg-acao-primaria" data-reg-acao="susar-novo"/);
  d.podeEditar = false;
  assert.doesNotMatch(context.regHtmlFazer(susar, true), /reg-acao-primaria/);
  assert.match(context.regHtmlFazer(susar, true), /<button type="button" class="tc-acao" data-reg-acao="susar"/);
  d.podeEditar = true;

  // Relatório em andamento: rascunho em cinza; já numerado, a etiqueta da carta em azul.
  const rel = { tipo: 'relatorio', id: 'REL-1', projetoId: 'P1', titulo: 'Continuar o relatório parcial', detalhe: '', prazo: '2026-12-20', dias: 6 };
  context.regRelatorioAberto = () => ({ cartaId: '' });
  assert.deepEqual([context.regResumoTarefa(rel).etapa, context.regResumoTarefa(rel).etapaCor], ['Rascunho', 'gray']);
  d.cartas.push({ id: 'CARTA-REL', numero: '77', data: '2026-12-10', assunto: 'Relatório parcial' });
  context.regRelatorioAberto = () => ({ cartaId: 'CARTA-REL' });
  const numerada = context.regResumoTarefa(rel);
  assert.equal(numerada.etapaCor, 'blue');
  assert.match(context.regHtmlFazer([rel], true), new RegExp('reg-a-relatorio[^]*<strong class="reg-carta-titulo">Continuar o relatório parcial</strong> <span class="chip chip-blue">' + numerada.etapa.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + '</span>'));
  // Prazo: a data em linha própria, com algarismos tabulares.
  assert.match(context.regHtmlFazer([rel], true), /<td data-rotulo="Prazo"><span class="chip chip-orange">[^<]+<\/span><span class="reg-sub reg-fazer-data">20\/12\/2026<\/span><\/td>/);
  // Impressão e busca sem a cor: o texto da etapa segue igual.
  assert.deepEqual(Object.keys(numerada).sort(), ['contexto', 'detalhe', 'estudo', 'etapa', 'etapaCor', 'icone', 'prazo', 'tipo']);
});

test('aba Projetos: status do Cadastro de Projetos em coluna, busca, select que recorta os contadores e impressão', () => {
  const f = setup();
  const linha = (pid) => f.ss.sheets.Projetos.rows.find((r) => r[0] === pid);
  linha('P1')[13] = 'Em recrutamento';
  linha('P2')[13] = 'Em acompanhamento';
  comRegistros(f, {
    estudos: [
      { id: 'P3', papel: 'participante', acompanhar: 'Sim' },
      { id: id(11), principalId: 'P1', subestudo: 'SUB-A', papel: 'participante', acompanhar: 'Sim' }
    ]
  });
  const d = f.painel();
  const status = (pid) => { const p = d.projetos.find((x) => x.id === pid); return [p.status, p.classificacaoStatus, p.ativo, p.selecionado]; };
  assert.deepEqual(status('P1'), ['Em recrutamento', 'ativo', true, true]);
  assert.deepEqual(status('P3'), ['Concluído', 'concluido', false, true]);
  assert.deepEqual(status(id(11)), ['Em recrutamento', 'ativo', true, true], 'o subestudo herda o status do principal');
  // O resumo do Dashboard continua só com números agregados.
  assert.doesNotMatch(JSON.stringify(plain(f.server.getRegulatorioDashboardResumo_())), /Em recrutamento|classificacaoStatus/);

  const ctx = moduloComSiv(d, {});
  ctx.projetoStatusChip = (p) => '<span class="chip">' + p.status + '</span>';
  ctx.REG.aba = 'estudos';
  const ids = (itens) => Array.from(itens, (i) => i.p.id).sort();
  // Opções: status presentes na aba, em ordem pt-BR, depois de "Todos os status".
  assert.deepEqual([...ctx.regSelectStatus().matchAll(/<option value="([^"]*)"/g)].map((m) => m[1]), ['', 'Concluído', 'Em acompanhamento', 'Em recrutamento']);
  assert.match(ctx.regSelectStatus(), /id="regFiltroStatus" aria-label="Filtrar por status"[^]*>Todos os status</);
  // Busca textual pelo status.
  assert.deepEqual(ids(ctx.regItens('estudos', 'acompanhamento')), ['P2']);
  // Select: recorta a lista e, com ela, os contadores das pílulas.
  const todos = ctx.regItens('estudos', '');
  assert.equal(ctx.regContar('estudos', '', todos), 3);
  ctx.REG.status = 'Em recrutamento';
  const recorte = ctx.regItens('estudos', '');
  assert.deepEqual(ids(recorte), ['P1', id(11)].sort());
  assert.equal(ctx.regContar('estudos', '', recorte), 1, 'o principal com subestudo é só o título do grupo');
  assert.equal(ctx.regContar('estudos', 'encerrado', recorte), 0);
  assert.deepEqual(ids(ctx.regItens('estudos', '', true)), ids(todos), 'opções e indicadores ignoram o select');
  // Tabela: coluna própria entre Projeto e CAAE; o subestudo mostra o status do principal sem repetir o chip.
  const html = ctx.regHtmlEstudos(recorte, true);
  assert.match(html, /<th scope="col">Projeto<\/th><th scope="col">Status<\/th><th scope="col">CAAE<\/th>/);
  assert.match(html, /<td data-rotulo="Status"><span class="chip">Em recrutamento<\/span><\/td>/);
  assert.match(html, /class="reg-filho"[^]*<td data-rotulo="Status"><span class="reg-sub">Em recrutamento<\/span><\/td>/);
  assert.equal((html.match(/class="chip">Em recrutamento/g) || []).length, 1);
  // Impressão: coluna Status e o recorte no subtítulo.
  let folha;
  ctx.agendaPrintShell = (opts) => opts;
  ctx.agendaAbrirJanelaImpressao = (titulo, opts) => { folha = opts; };
  ctx.regImprimirEstudos('', ['', 'Todos']);
  assert.match(folha.subtitle, /^Todos · Status: Em recrutamento · 1 projeto$/);
  assert.match(folha.body, /<th style="width:24%">Projeto<\/th><th style="width:12%">Status<\/th><th style="width:16%">CAAE<\/th>/);
  assert.match(folha.body, /<td>ALFA<br>ALF-001[^]*?<\/td><td>Em recrutamento<\/td>/);
  ctx.REG.status = '';
  ctx.regImprimirEstudos('', ['', 'Todos']);
  assert.doesNotMatch(folha.subtitle, /Status:/);
  assert.match(folha.body, /<td>Concluído<\/td>/);
});

test('aba Projetos: filete de prazo como em Para fazer, cápsula do CAAE, TCLE vigente e Preencher cadastro em destaque', () => {
  const f = setup();
  comRegistros(f, {
    estudos: [
      { id: 'P1', papel: 'participante', acompanhar: 'Sim' },
      { id: 'P2', papel: 'participante', acompanhar: 'Sim' },
      { id: id(21), principalId: 'P1', subestudo: 'SUB-A', papel: 'participante', acompanhar: 'Sim' },
      { id: id(22), principalId: 'P1', subestudo: 'SUB-B', papel: 'participante', acompanhar: 'Sim' }
    ]
  });
  const d = f.painel();
  const prazo = (dias, situacao) => ({ situacao, prazo: '2026-12-31', dias, origem: 'aprovacao', base: '2026-06-30' });
  const fichas = { P1: prazo(40, 'em_dia'), P2: prazo(-3, 'vencido'), [id(21)]: prazo(5, 'proximo'), [id(22)]: { situacao: 'incompleta', falta: 'data-base do 1º relatório' } };
  d.estudos.forEach((e) => { if (fichas[e.id]) e.prazoRelatorio = fichas[e.id]; });
  d.estudos.find((e) => e.id === 'P1').caae = '12345678.9.0000.1234';
  d.emendas = [{ id: id(31), projetoId: 'P1', titulo: 'Emenda 1', situacao: 'ativa', origem: '', manifestacaoTipo: 'aprovada', tcleVersao: 'v2.0', submetidaEm: '2026-04-01', manifestacaoEm: '2026-05-01',
    etapa: { etapa: 'concluida', rotulo: 'Manifestação arquivada', proximo: '', vigenteDesde: '2026-05-01', prazo: '' } }];
  d.podeEditar = true;
  const ctx = moduloComSiv(d, {});
  ctx.projetoStatusChip = () => '';
  const itens = ['P1', 'P2', 'P3', id(21), id(22)].map((pid) => ({ p: d.projetos.find((p) => p.id === pid), f: d.estudos.find((e) => e.id === pid) || null }));
  const html = ctx.regHtmlEstudos(itens, false);
  // Classe de cada linha, pelo primeiro data-reg-id dela.
  const classes = {};
  html.replace(/<tr(?: class="([^"]*)")?><td>([^]*?)<\/tr>/g, (m, classe, corpo) => { classes[(corpo.match(/data-reg-id="([^"]+)"/) || [])[1]] = classe || ''; });
  assert.deepEqual(classes, { P1: '', [id(21)]: 'reg-filho reg-linha-semana', [id(22)]: 'reg-filho', P2: 'reg-linha-vencida', P3: '' },
    'atrasado e até 7 dias levam o filete, também no subestudo; em dia, incompleto e sem cadastro não');
  assert.equal(ctx.regClasseUrgencia(7), 'reg-linha-semana');
  assert.equal(ctx.regClasseUrgencia(8), '');
  // Data em seminegrito tabular ao lado do chip de dias.
  assert.match(html, /<strong class="reg-prazo-dia reg-numero">31\/12\/2026<\/strong> <span class="chip chip-red">Atrasado 3 dias<\/span>/);
  // CAAE e botão de cópia na mesma cápsula.
  assert.match(html, /<td data-rotulo="CAAE"><span class="reg-caae-pilula"><span class="reg-numero">12345678\.9\.0000\.1234<\/span><button type="button" class="reg-copiar" data-reg-acao="copiar-caae"[^>]*aria-label="Copiar CAAE de ALFA"[^]*?<\/button><\/span><\/td>/);
  // Histórico em destaque discreto e TCLE com etiqueta própria, sem um terceiro .reg-sub.
  assert.match(html, /<td data-rotulo="Emendas e TCLE"><span class="reg-emendas-hist">1 emenda concluída<\/span><span class="reg-sub">em 01\/05\/2026<\/span><span class="reg-tcle-vigente">TCLE v2\.0 vigente desde 01\/05\/2026<\/span><\/td>/);
  assert.doesNotMatch(html, /class="reg-sub">TCLE/);
  // Cadastro pendente: botão em destaque; os demais seguem com o Abrir neutro.
  assert.match(html, /<button type="button" class="tc-acao reg-acao-primaria" data-reg-acao="ficha" data-reg-id="P3">Preencher cadastro<\/button>/);
  assert.match(html, /<button type="button" class="tc-acao" data-reg-acao="estudo" data-reg-id="P2">Abrir<\/button>/);
  // Estilos: o subestudo com prazo mantém o filete por cima da guia.
  const css = readProjectFile('IndexRegulatorioStyles.html');
  assert.match(css, /\.reg-tabela-estudos \.reg-filho\.reg-linha-vencida td:first-child \{ box-shadow: inset 3px 0 0 #b3261e, inset 22px 0 0 #fffafa, inset 24px 0 0 #c5d5fb; \}/);
  assert.match(css, /\.reg-tabela-estudos \.reg-filho\.reg-linha-semana td:first-child \{ box-shadow: inset 3px 0 0 #e08a00,/);
  assert.match(css, /\.reg-caae-pilula \{ display: inline-flex;/);
  assert.match(css, /\.tc-acao\.reg-acao-primaria \{/);
});

test('aba Cartas: busca pelo signatário, etiqueta do número, assina/para no assunto e envio confirmado, sem filete', () => {
  const f = setup();
  const d = f.painel();
  const base = { versao: '1', ano: '2026', data: '2026-12-04', de: '', para: 'CEP-UCS', projetoId: 'P1', estudoTexto: '', assunto: '', enviadaEm: '', comprovante: '', observacoes: '', situacao: 'ativa', modelo: '', origem: '' };
  d.cartas = [
    Object.assign({}, base, { id: id(201), numero: '310', de: 'Dra. Fictícia', assunto: 'Emenda 2', enviadaEm: '2026-12-05', comprovante: 'ProDoc 77' }),
    Object.assign({}, base, { id: id(202), numero: '311', de: 'Dr. Exemplo', para: 'Centro Coordenador', assunto: 'Notificação de desvio' }),
    Object.assign({}, base, { id: id(203), numero: '312', de: 'IPS-UCS', assunto: 'Relatório parcial', situacao: 'cancelada', enviadaEm: '2026-12-06' }),
    Object.assign({}, base, { id: id(204), numero: '313', de: 'IPS', assunto: 'Carta antiga', origem: 'importada' }),
    Object.assign({}, base, { id: id(205), numero: '314', de: ' ips/ucs ', para: 'Centro Coordenador', assunto: 'Carta ao centro', origem: 'importada' })
  ];
  // "De" genérico da planilha antiga, como o CEP no destinatário; um nome não é genérico.
  assert.deepEqual(['IPS', 'ips', 'IPS-UCS', 'IPS/UCS', 'IPS UCS', '', 'IPS Saúde', 'Dra. Fictícia'].map((de) => moduloComSiv(d, {}).regDeIps(de)),
    [true, true, true, true, true, false, false, false]);
  const ctx = moduloComSiv(d, {});
  ctx.REG.aba = 'cartas';
  const numeros = (q) => Array.from(ctx.regItens('cartas', q), (c) => c.numero).sort();
  assert.deepEqual(numeros('ficticia'), ['310']);
  assert.deepEqual(numeros('exemplo'), ['311']);
  assert.match(readProjectFile('IndexRegulatorioScripts.html'), /cartas: 'Buscar número, projeto, assunto ou signatário'/);

  const html = ctx.regHtmlCartas(ctx.regItens('cartas', ''), false);
  const linha = (numero) => html.split('<tr').find((l) => l.includes('Reg. ' + numero + '/'));
  // Colunas e linhas sem filete de prazo.
  assert.match(html, /<th scope="col">Nº<\/th><th scope="col">Data<\/th><th scope="col">Projeto<\/th><th scope="col">Assunto<\/th><th scope="col">Envio<\/th><th scope="col"><span class="sr-only">Ações<\/span><\/th>/);
  assert.doesNotMatch(html, /reg-linha-(semana|vencida)/);
  // Número como etiqueta de protocolo.
  assert.match(linha('310'), /<td><span class="reg-carta-num reg-numero">IPS\/Reg\. 310\/2026<\/span><\/td>/);
  // Assunto em destaque; signatário e destinatário (só quando não é o CEP-UCS) na linha de baixo.
  assert.match(linha('310'), /<strong class="reg-carta-titulo">Emenda 2<\/strong><span class="reg-sub">Assina: Dra\. Fictícia<\/span>/);
  assert.match(linha('311'), /<span class="reg-sub">Assina: Dr\. Exemplo · Para Centro Coordenador<\/span>/);
  assert.doesNotMatch(linha('313'), /reg-sub">(Assina|Para)/);
  assert.doesNotMatch(html, /Assina: (IPS|ips)/i);
  assert.match(linha('314'), /<span class="reg-sub">Para Centro Coordenador<\/span>/);
  // Envio confirmado com ícone e comprovante embaixo; pendente com o chip; importada com o texto acessível.
  assert.match(linha('310'), /<td data-rotulo="Envio"><span class="reg-carta-enviada"><span class="material-symbols-outlined" aria-hidden="true">check_circle<\/span>05\/12\/2026<\/span><span class="reg-sub">ProDoc 77<\/span><\/td>/);
  assert.match(linha('311'), /<td data-rotulo="Envio"><span class="chip chip-orange">Sem envio<\/span><\/td>/);
  assert.match(linha('312'), /^ class="reg-cancelada"[^]*chip-gray">Cancelada<\/span>/);
  assert.doesNotMatch(linha('312'), /reg-carta-enviada/);
  assert.match(linha('313'), /<span class="sr-only">Não informado<\/span>/);
});

// ── Currículos e GCP E6(R3) ──

const PROF = (n, extra) => Object.assign({ id: id(800 + n), categoria: 'equipe', medicoId: '', userEmail: '', nome: 'Pessoa ' + n, email: 'pessoa' + n + '@example.invalid',
  emailGcp: '', acompanhar: 'Sim', cvSituacao: 'data', cvData: '2026-10-01', gcpSituacao: 'data', gcpData: '2026-10-01', observacoes: '', origem: 'app' }, extra);

test('CV e GCP E6(R3): 12 meses no mesmo dia, janela de 45 dias e estados sem data', () => {
  const { server } = setup();
  const doc = (situacao, data) => plain(server.regGcpDoc_(situacao, data, HOJE));
  assert.deepEqual(doc('data', '2025-12-07'), { estado: 'proximo', data: '2025-12-07', vencimento: '2026-12-07', dias: 0 }, 'vence hoje');
  assert.equal(doc('data', '2025-12-06').estado, 'vencido');
  assert.equal(doc('data', '2025-12-06').dias, -1);
  assert.deepEqual([doc('data', '2026-01-21').estado, doc('data', '2026-01-21').dias], ['proximo', 45]);
  assert.deepEqual([doc('data', '2026-01-22').estado, doc('data', '2026-01-22').dias], ['em_dia', 46]);
  // Aniversário exato, sem esticar até o fim do mês (diferente do relatório ao CEP); 29/02 vira 28/02.
  assert.equal(doc('data', '2026-05-15').vencimento, '2027-05-15');
  assert.equal(doc('data', '2024-02-29').vencimento, '2025-02-28');
  assert.deepEqual(doc('assinatura', '2025-06-01'), { estado: 'assinatura', data: '2025-06-01' }, 'em assinatura guarda a última data, sem prazo');
  assert.deepEqual(doc('pendente', '2025-06-01'), { estado: 'pendente', data: '' });
  assert.deepEqual(doc('nao_aplicavel', ''), { estado: 'nao_aplicavel', data: '' });
  assert.equal(doc('data', '').estado, 'pendente', 'data inválida na planilha vira pendente');
  // O navegador calcula a prévia da janela com a mesma regra.
  const m = moduloComSiv(setup().painel(), {});
  ['2025-12-07', '2024-02-29', '2026-01-31', '2026-08-31'].forEach((d) => assert.equal(m.regGcpVencimento(d), server.regSomarMeses_(d, 12), d));
});

test('Currículos e GCP: equipe sem login, médico pelo cadastro vivo, unicidade e validações', () => {
  const { server, ss, painel, estado } = setup();
  const base = { versao: '', acompanhar: 'Sim', cvSituacao: 'data', cvData: '2026-10-01', gcpSituacao: 'nao_aplicavel', gcpData: '2026-10-01', genero: 'Feminino', titulacao: 'Graduação' };
  server.salvarRegulatorioProfissional(Object.assign({ id: id(901), categoria: 'equipe', nome: 'Ex-colaboradora', email: 'ex@example.invalid' }, base));
  let p = painel();
  assert.equal(ss.getSheetByName('Regulatorio_Equipe').rows[0][0], 'Profissional_ID');
  assert.deepEqual([p.equipe[0].nome, p.equipe[0].userEmail, p.equipe[0].gcpData, p.equipe[0].gcp.estado], ['Ex-colaboradora', '', '', 'nao_aplicavel'], 'N/A limpa a data');
  assert.ok(estado.auditoria.some((a) => a[0] === 'salvarRegulatorioProfissional' && a[2] === id(901)));
  // Usuário do app: vínculo só com quem está em Users; o e-mail não identifica dois registros.
  assert.throws(() => server.salvarRegulatorioProfissional(Object.assign({ id: id(902), categoria: 'equipe', userEmail: 'fora@example.invalid' }, base)), /usuário de Users/);
  assert.throws(() => server.salvarRegulatorioProfissional(Object.assign({ id: id(902), categoria: 'equipe', nome: 'Outra', email: 'EX@example.invalid' }, base)), /já identifica Ex-colaboradora/);
  server.salvarRegulatorioProfissional(Object.assign({ id: id(902), categoria: 'equipe', userEmail: 'consulta@example.invalid' }, base));
  assert.deepEqual([painel().equipe[1].nome, painel().equipe[1].email], ['Pessoa', 'consulta@example.invalid'], 'nome e e-mail vêm de Users quando em branco');

  // Médico: só de Cadastro | Médicos; nome e e-mail do cadastro, mesmo que o payload traga outros.
  assert.throws(() => server.salvarRegulatorioProfissional(Object.assign({ id: id(903), categoria: 'medico', medicoId: 'MED-9' }, base)), /Cadastro \| Médicos/);
  server.salvarRegulatorioProfissional(Object.assign({ id: id(903), categoria: 'medico', medicoId: 'MED-1', nome: 'Outro nome', emailGcp: 'ana.gcp@example.invalid' }, base));
  assert.throws(() => server.salvarRegulatorioProfissional(Object.assign({ id: id(904), categoria: 'medico', medicoId: 'MED-1' }, base)), /já tem controle de CV e GCP/);
  ss.sheets['🩺 Médicos'].rows[1][1] = 'Dra. Ana Renomeada';
  p = painel();
  const ana = p.equipe.find((r) => r.medicoId === 'MED-1');
  assert.deepEqual([ana.nome, ana.especialidade, ana.cremers, ana.email, ana.emailGcp], ['Dra. Ana Renomeada', 'Cardiologia', '12345', 'ana@example.invalid', 'ana.gcp@example.invalid']);
  assert.equal(ss.getSheetByName('Regulatorio_Equipe').rows[3][4], 'Dra. Ana Fictícia', 'a linha guarda só o espelho de quando foi gravada');
  // Listas da janela só para quem edita.
  assert.deepEqual(p.medicos.map((m) => m.id), ['MED-1', 'MED-2']);
  assert.ok(p.usuarios.some((u) => u.email === 'consulta@example.invalid'));
  assert.deepEqual(p.especialidades, ['Cardiologia', 'Oncologia', 'Pesquisa Clínica']);
  estado.email = 'consulta@example.invalid';
  assert.deepEqual([painel().medicos, painel().usuarios, painel().equipe.length], [undefined, undefined, 3]);
  estado.email = 'edita@example.invalid';

  // Datas e versão.
  assert.throws(() => server.salvarRegulatorioProfissional(Object.assign({}, base, { id: id(905), categoria: 'equipe', nome: 'X', cvData: '' })), /quando o CV foi assinado/);
  assert.throws(() => server.salvarRegulatorioProfissional(Object.assign({}, base, { id: id(905), categoria: 'equipe', nome: 'X', cvData: '2026-12-08' })), /não pode ser futura/);
  assert.throws(() => server.salvarRegulatorioProfissional(Object.assign({}, base, { id: id(905), categoria: 'equipe', nome: 'X', gcpSituacao: 'data', gcpData: '' })), /emissão do certificado/);
  assert.throws(() => server.salvarRegulatorioProfissional({ id: id(901), versao: '7', observacoes: 'x' }), /alterado por outro usuário/);
  // Em assinatura mantém a última data assinada; pendente limpa.
  server.salvarRegulatorioProfissional({ id: id(901), versao: '1', cvSituacao: 'assinatura', observacoes: 'Na pasta para assinar' });
  assert.deepEqual([painel().equipe[0].cvData, painel().equipe[0].cv.estado], ['2026-10-01', 'assinatura']);
  server.salvarRegulatorioProfissional({ id: id(901), versao: '2', cvSituacao: 'pendente' });
  assert.equal(painel().equipe[0].cvData, '');
  // Repetição da criação depois de resposta perdida: não duplica nem pede versão.
  assert.match(server.salvarRegulatorioProfissional(Object.assign({ id: id(902), categoria: 'equipe', userEmail: 'consulta@example.invalid' }, base)).message, /já registrado/);
});

test('Currículos e GCP: médico criado junto em Cadastro | Médicos, sem duplicar, e exclusão bloqueada', () => {
  const { server, ss, painel, estado } = setup();
  const base = { versao: '', categoria: 'medico', cvSituacao: 'pendente', gcpSituacao: 'pendente' };
  assert.throws(() => server.salvarRegulatorioProfissional(Object.assign({ id: id(910), novoMedico: { nome: 'Dr. Novo', especialidade: 'Inventada' } }, base)), /especialidade ativa/);
  assert.throws(() => server.salvarRegulatorioProfissional(Object.assign({ id: id(910), novoMedico: { nome: 'dr bruno ficticio', especialidade: 'Oncologia' } }, base)), /Dr\. Bruno Fictício já está em Cadastro \| Médicos/);
  assert.throws(() => server.salvarRegulatorioProfissional(Object.assign({ id: id(910), novoMedico: { nome: 'Outro', especialidade: 'Oncologia', email: 'BRUNO@example.invalid' } }, base)), /já está em Cadastro/);
  // Gênero do médico novo é obrigatório (Dr./Dra. no termo de sigilo).
  assert.throws(() => server.salvarRegulatorioProfissional(Object.assign({ id: id(910), novoMedico: { nome: 'Dr. Novo', especialidade: 'Pesquisa Clínica' } }, base)), /gênero do médico/);
  assert.equal(ss.sheets['🩺 Médicos'].rows.length, 3, 'nada gravado nas recusas');
  const res = server.salvarRegulatorioProfissional(Object.assign({ id: id(910), novoMedico: { nome: 'Dr. Novo', especialidade: 'Pesquisa Clínica', cremers: '999', email: 'novo@example.invalid', genero: 'Masculino' } }, base));
  assert.equal(res.medicoCriado, true);
  const linha = ss.sheets['🩺 Médicos'].rows[3];
  assert.match(linha[0], /^MED-\d+$/);
  assert.deepEqual(linha.slice(1), ['Dr. Novo', 'Pesquisa Clínica', '', '999', '', 'novo@example.invalid', 'Masculino']);
  assert.equal(ss.sheets['🩺 Médicos'].rows[0][7], 'Gênero');
  assert.deepEqual(plain(estado.caches.at(-1)), [['medicos'], 'references']);
  assert.equal(painel().equipe[0].medicoId, linha[0]);
  assert.ok(estado.mudancas.some((m) => m.recordId === linha[0] && /Médico criado pelo Regulatório/.test(m.note)));
  // O cadastro de Médicos não exclui médico com controle no Regulatório.
  assert.throws(() => server.excluirMedico(linha[0]), /Inative-o lá/);
  assert.equal(server.excluirMedico('MED-2'), 'ok');
});

// 15/12: gênero e titulação da equipe e de outros (termos de sigilo); o gênero do médico vem de "🩺 Médicos".
test('Currículos e GCP: gênero e titulação obrigatórios na equipe; registro antigo completa ao salvar; médico usa o cadastro', () => {
  const { server, ss, painel } = setup();
  const base = { versao: '', acompanhar: 'Sim', cvSituacao: 'pendente', gcpSituacao: 'pendente' };
  const equipe = { id: id(920), categoria: 'equipe', nome: 'Pessoa Nova', email: 'nova@example.invalid' };
  assert.throws(() => server.salvarRegulatorioProfissional(Object.assign({}, base, equipe)), /gênero do profissional/);
  assert.throws(() => server.salvarRegulatorioProfissional(Object.assign({}, base, equipe, { genero: 'Feminino' })), /Selecione a titulação/);
  assert.throws(() => server.salvarRegulatorioProfissional(Object.assign({}, base, equipe, { genero: 'Feminino', titulacao: 'Pós-doc' })), /Selecione a titulação/);
  assert.equal(ss.getSheetByName('Regulatorio_Equipe'), null, 'nada gravado nas recusas');
  server.salvarRegulatorioProfissional(Object.assign({}, base, equipe, { genero: 'Feminino', titulacao: 'Mestrado' }));
  const aba = ss.getSheetByName('Regulatorio_Equipe');
  assert.deepEqual(aba.rows[0].slice(-2), ['Genero', 'Titulacao']);
  assert.deepEqual(aba.rows[1].slice(-2), ['Feminino', 'Mestrado']);
  let p = painel();
  assert.deepEqual([p.equipe[0].genero, p.equipe[0].titulacao], ['Feminino', 'Mestrado']);

  // Registro antigo, sem os dois campos: a edição exige completar.
  aba.rows[1][aba.rows[0].indexOf('Genero')] = '';
  aba.rows[1][aba.rows[0].indexOf('Titulacao')] = '';
  assert.throws(() => server.salvarRegulatorioProfissional({ id: id(920), versao: '1', observacoes: 'x' }), /gênero do profissional/);
  server.salvarRegulatorioProfissional({ id: id(920), versao: '1', genero: 'Não informado', titulacao: 'Doutorado' });
  assert.deepEqual(aba.rows[1].slice(-2), ['Não informado', 'Doutorado']);

  // Equipe com login: gênero e titulação vêm de Usuários (N e O); o registro não guarda nem exige.
  const linhaUsers = ss.sheets.Users.rows.find((r) => r[0] === 'consulta@example.invalid');
  linhaUsers[13] = 'Masculino';
  linhaUsers[14] = 'Doutorado';
  server.salvarRegulatorioProfissional(Object.assign({}, base, { id: id(922), categoria: 'equipe', userEmail: 'consulta@example.invalid' }));
  const comLogin = aba.rows.find((r) => r[0] === id(922));
  assert.deepEqual(comLogin.slice(-2), ['', '']);
  p = painel();
  assert.deepEqual([p.equipe.find((r) => r.id === id(922)).genero, p.equipe.find((r) => r.id === id(922)).titulacao], ['Masculino', 'Doutorado']);
  assert.deepEqual(p.usuarios.find((u) => u.email === 'consulta@example.invalid').genero, 'Masculino');

  // Médico: o registro não guarda gênero nem titulação; o painel mostra o gênero de "🩺 Médicos".
  ss.sheets['🩺 Médicos'].rows[0].push('Gênero');
  ss.sheets['🩺 Médicos'].rows[1].push('Feminino');
  server.salvarRegulatorioProfissional(Object.assign({}, base, { id: id(921), categoria: 'medico', medicoId: 'MED-1', genero: 'Masculino', titulacao: 'Doutorado' }));
  assert.deepEqual(aba.rows.find((r) => r[0] === id(921)).slice(-2), ['', '']);
  p = painel();
  assert.equal(p.equipe.find((r) => r.id === id(921)).genero, 'Feminino');
  assert.deepEqual(p.medicos.map((m) => m.genero), ['Feminino', '']);
});

function cenarioGcp() {
  const f = setup();
  comRegistros(f, { equipe: [
    PROF(1, { cvData: '2025-11-01', gcpData: '2025-11-01' }), // ambos vencidos: uma tarefa
    PROF(2, { cvSituacao: 'assinatura', cvData: '2025-10-01', gcpData: '2026-10-01' }), // só assinatura
    PROF(3, { categoria: 'medico', medicoId: 'MED-1', cvSituacao: 'pendente', cvData: '', gcpSituacao: 'pendente', gcpData: '' }),
    PROF(4, { cvData: '2026-01-10', gcpData: '2026-10-01' }), // CV próximo
    PROF(5, { cvSituacao: 'assinatura', cvData: '', gcpData: '2025-12-01' }), // GCP vencido + CV em assinatura
    PROF(6, { acompanhar: 'Nao', cvData: '2024-01-01', gcpData: '2024-01-01' }), // inativo vencido: fora
    PROF(7, { gcpSituacao: 'nao_aplicavel', gcpData: '' }) // em dia
  ] });
  return f;
}

test('Para fazer: uma tarefa por profissional ativo, com o prazo mais urgente; inativo fica de fora', () => {
  const p = cenarioGcp().painel();
  const gcp = p.tarefas.filter((t) => t.tipo === 'gcp').map((t) => [t.id, t.titulo, t.prazo, t.dias, t.projetoId]);
  assert.deepEqual(gcp, [
    [id(801), 'Renovar CV e GCP E6(R3)', '2026-11-01', -36, ''],
    [id(805), 'Colher assinatura do CV e renovar GCP E6(R3)', '2026-12-01', -6, ''],
    [id(804), 'Renovar CV assinado', '2027-01-10', 34, ''],
    [id(802), 'Colher assinatura do CV', '', null, ''],
    [id(803), 'Coletar CV e GCP E6(R3) iniciais', '', null, '']
  ]);
  assert.match(p.tarefas.find((t) => t.id === id(801)).detalhe, /CV venceu em 01\/11\/2026 · GCP E6\(R3\) venceu em 01\/11\/2026/);
  const inativo = p.equipe.find((r) => r.id === id(806));
  assert.deepEqual([inativo.ativo, inativo.pendencia, inativo.cv.estado], [false, false, 'vencido']);
});

test('Currículos e GCP: cartão do módulo, Dashboard e Cadastro | Médicos contam igual', () => {
  const f = cenarioGcp();
  const r = plain(f.server.getRegulatorioDashboardResumo_());
  assert.deepEqual(r.equipeGcp, { ativos: 6, equipe: 5, medicos: 1, outros: 0, emDia: 1, comPendencia: 5, vencidos: 2, proximos: 1, assinatura: 2, pendentes: 1 });
  const m = moduloComSiv(f.painel(), {});
  assert.deepEqual(plain(m.regGcpNumeros(m.REG.dados.equipe)), { ativos: 6, emDia: 1, comPendencia: 5, vencidos: 2, proximos: 1, assinatura: 2, pendentes: 1 });
  const modulo = cartoesDoModulo(f.painel());
  assert.deepEqual(modulo.cartoes[6], ['5', '2 vencidos · 1 próximo · 2 em assinatura · 1 pendente']);
  assert.match(m.regIndicadoresHtml(m.REG.dados), /stat-accent-red proj-stat-link" data-reg-acao="indicador" data-reg-id="gcp"/);
  // Cadastro | Médicos: resumo leve por MED-, sem nomes nem e-mails.
  const mapa = plain(f.server.regResumoMedicos_());
  assert.deepEqual(Object.keys(mapa), ['MED-1']);
  assert.deepEqual(mapa['MED-1'], { id: id(803), ativo: true, pendencia: true, cv: { estado: 'pendente', vencimento: '', dias: null }, gcp: { estado: 'pendente', vencimento: '', dias: null } });
  const out = {};
  f.server.regMedicosBootstrap_(out, { userEmail: 'edita@example.invalid', role: 'user' }, {});
  assert.equal(out.regulatorioEdita, false, 'sem a linha de Users, não edita');
  const leitura = {};
  f.server.codexAssertCanRead_(leitura);
  f.server.regMedicosBootstrap_(out, { userEmail: 'edita@example.invalid', role: 'user' }, leitura.users);
  assert.deepEqual([out.regulatorioEdita, Object.keys(out.regulatorioPorMedicoId)], [true, ['MED-1']]);
  f.server.regMedicosBootstrap_(out, { userEmail: 'consulta@example.invalid', role: 'user' }, leitura.users);
  assert.equal(out.regulatorioEdita, false);
});

test('Currículos e GCP na tela: cartões por situação, filtros, recorte, Para fazer e impressão', () => {
  const f = cenarioGcp();
  f.ss.sheets['🩺 Médicos'].rows[1][6] = 'ana@example.invalid';
  const m = moduloComSiv(f.painel(), {});
  m.REG.aba = 'gcp';
  const d = m.REG.dados;
  const conta = (filtro) => m.regContar('gcp', filtro, m.regItens('gcp', ''));
  assert.deepEqual(['ativos', 'pendencia', 'assinatura', 'inativos', ''].map(conta), [6, 5, 2, 1, 7]);
  m.REG.tipo = 'medico';
  assert.deepEqual(['ativos', 'pendencia', ''].map(conta), [1, 1, 1], 'o recorte de categoria vale para os contadores');
  m.REG.tipo = '';
  assert.deepEqual(m.regItens('gcp', 'cardiologia').map((r) => r.id), [id(803)], 'busca pela especialidade do cadastro');
  assert.deepEqual(m.regItens('gcp', 'em assinatura').map((r) => r.id).sort(), [id(802), id(805)]);
  const html = m.regHtmlGcp(m.regItens('gcp', ''), false);
  assert.match(html, /reg-tabela-gcp/);
  assert.match(html, /reg-doc reg-doc-vencido[^]*Atrasado 36 dias[^]*Venceu em 01\/11\/2026[^]*Assinado em 01\/11\/2025/);
  assert.match(html, /reg-doc-assinatura[^]*Em assinatura[^]*Último assinado em 01\/10\/2025/);
  assert.match(html, /reg-doc-nao_aplicavel[^]*Não aplicável/);
  // Cartão do documento é botão que abre o profissional: situação e chip na 1ª linha, a data de origem embaixo.
  assert.match(html, /<button type="button" class="reg-doc reg-doc-vencido" data-reg-acao="profissional" data-reg-id="[^"]+" aria-label="CV assinado de [^"]+: Atrasado 36 dias, Venceu em 01\/11\/2026, Assinado em 01\/11\/2025\. Abrir o profissional"><span class="reg-doc-topo"><span class="reg-doc-principal"><span class="material-symbols-outlined reg-doc-icone" aria-hidden="true">[a-z_]+<\/span><strong>Venceu em 01\/11\/2026<\/strong><\/span><span class="chip chip-red">Atrasado 36 dias<\/span><\/span><span class="reg-sub">Assinado em 01\/11\/2025<\/span><\/button>/);
  assert.equal((html.match(/<div class="reg-doc/g) || []).length, 0);
  assert.match(html, /class="reg-gcp-inativo"[^]*Inativo/);
  assert.match(html, /stethoscope[^]*Cardiologia[^]*CREMERS 12345/);
  // Ordem: vencidos e próximos pelo prazo, depois os sem data por nome (o médico pelo nome do cadastro); inativo no fim.
  const ordem = [...html.matchAll(/data-reg-acao="profissional" data-reg-id="([^"]+)" title/g)].map((x) => x[1]);
  assert.deepEqual(ordem, [id(801), id(805), id(804), id(803), id(802), id(807), id(806)]);
  assert.match(html, /<tr class="reg-linha-vencida">[^]*Pessoa 1/);
  // Conta GCP só quando é outra.
  const comConta = m.regGcpApoioLinhas(Object.assign({}, d.equipe[0], { emailGcp: 'outra@example.invalid' }));
  assert.deepEqual(plain(comConta.filter(Boolean)), ['pessoa1@example.invalid', 'Conta GCP: outra@example.invalid']);
  assert.deepEqual(plain(m.regGcpApoioLinhas(Object.assign({}, d.equipe[0], { emailGcp: 'PESSOA1@example.invalid' })).filter(Boolean)), ['pessoa1@example.invalid']);

  // Para fazer: coluna Projeto / Profissional, contexto da categoria e botão do profissional.
  m.REG.aba = 'fazer';
  const tarefas = d.tarefas.filter((t) => t.tipo === 'gcp');
  assert.equal(m.regContar('fazer', 'gcp', d.tarefas), 5);
  const fazer = m.regHtmlFazer(tarefas, true);
  assert.match(fazer, /<th scope="col">Projeto \/ Profissional<\/th>/);
  // Na tela, a pílula da aba Currículos e GCP; embaixo, CREMERS e e-mail, sem repetir a categoria.
  assert.match(fazer, /data-reg-id="teste-registro-0803" title="Abrir o profissional">Dra\. Ana Fictícia<\/button> <span class="chip reg-chip-contorno">Cardiologia<\/span><span class="reg-sub">CREMERS 12345 · ana@example\.invalid<\/span><\/td>/);
  assert.match(fazer, /Pessoa 1<\/button> <span class="chip reg-chip-contorno">Equipe IPS<\/span><span class="reg-sub">pessoa1@example\.invalid<\/span><\/td>/);
  assert.doesNotMatch(fazer, /Médico · Cardiologia|<span class="reg-sub">Equipe IPS/);
  const outro = Object.assign({}, d.equipe.find((r) => r.id === id(801)), { id: 'outro-1', nome: 'Pessoa Outra', categoria: 'outros', email: '', cremers: '' });
  d.equipe.push(outro);
  assert.match(m.regHtmlFazer([Object.assign({}, tarefas[0], { id: 'outro-1' })], true), /Pessoa Outra<\/button> <span class="chip reg-chip-contorno">Outros profissionais<\/span><\/td>/);
  d.equipe.pop();
  // O contexto em texto continua o mesmo para a busca e a impressão.
  assert.equal(m.regResumoTarefa(tarefas.find((t) => t.id === id(803))).contexto, 'Médico · Cardiologia');
  assert.deepEqual(plain(m.regItens('fazer', 'medico · cardiologia').map((t) => t.id)), [id(803)]);
  assert.match(fazer, /reg-a-gcp[^]*<strong class="reg-carta-titulo">Renovar CV e GCP E6\(R3\)<\/strong>/);
  assert.match(fazer, /class="tc-acao reg-acao-primaria" data-reg-acao="profissional"[^>]*>Atualizar<\/button>/);
  d.podeEditar = false;
  assert.match(m.regHtmlFazer(tarefas, true), /class="tc-acao" data-reg-acao="profissional"[^>]*>Abrir<\/button>/);
  assert.deepEqual(plain(m.regItens('fazer', 'equipe ips').map((t) => t.id)).length, 4, 'busca pelo contexto da categoria');

  // Impressão: folha da aba e Para fazer sem projeto.
  const impressoes = [];
  m.agendaPrintShell = (o) => o;
  m.agendaAbrirJanelaImpressao = (titulo, conteudo) => impressoes.push(conteudo);
  m.snack = () => {};
  m.REG.filtro = 'pendencia';
  m.regImprimirGcp('', ['pendencia', 'Com pendência']);
  assert.match(impressoes[0].subtitle, /Com pendência · 5 profissionais/);
  assert.match(impressoes[0].body, /GCP E6\(R3\)[^]*Pessoa 1[^]*Atrasado 36 dias · Venceu em 01\/11\/2026/);
  assert.doesNotMatch(impressoes[0].body, /Pessoa 7|Pessoa 6/, 'em dia e inativo ficam fora do filtro de pendências');
  m.REG.filtro = 'gcp';
  m.regImprimirFazer('', ['gcp', 'Currículos e GCP']);
  assert.match(impressoes[1].body, /Projeto \/ Profissional[^]*Pessoa 1[^]*Equipe IPS[^]*Renovar CV e GCP E6\(R3\)/);
  assert.match(impressoes[1].body, /Dra\. Ana Fictícia[^]*Médico · Cardiologia/, 'a impressão segue com a categoria em texto');
  assert.doesNotMatch(impressoes[1].body, /chip|CREMERS 12345/);
});

test('Currículos e GCP: equipe desativada em Usuários sai do monitoramento; outros profissionais ficam só no Regulatório', () => {
  const f = setup();
  const { server, ss, estado } = f;
  // Users: Ativo (coluna D) = Não desativa a conta no app.
  ss.sheets.Users.rows.push(['desligada@example.invalid', 'Pessoa Desligada', 'user', 'Não', '', '', '', 'Sim', '', '', '', '', ''],
    ['ativa@example.invalid', 'Pessoa Ativa', 'user', 'Sim', '', '', '', 'Sim', '', '', '', '', '']);
  comRegistros(f, { equipe: [
    PROF(1, { userEmail: 'desligada@example.invalid', email: 'desligada@example.invalid', cvData: '2025-11-01' }), // vencida, mas desativada no app
    PROF(2, { userEmail: 'apagada@example.invalid', email: 'apagada@example.invalid', cvData: '2025-11-01' }), // fora de Users: segue monitorada
    PROF(3, { userEmail: 'ativa@example.invalid', email: 'ativa@example.invalid' }),
    PROF(4, { categoria: 'outros', nome: 'Pessoa Externa', email: 'externa@example.invalid', gcpSituacao: 'pendente', gcpData: '' })
  ] });
  const p = f.painel();
  const linha = (n) => p.equipe.find((r) => r.id === id(800 + n));
  assert.deepEqual([linha(1).ativo, linha(1).desativadoNoApp, linha(1).pendencia, linha(1).acompanhar], [false, true, false, 'Sim'], 'a planilha não muda: só o estado');
  assert.deepEqual([linha(2).ativo, linha(2).desativadoNoApp], [true, false]);
  assert.deepEqual([linha(4).ativo, linha(4).pendencia], [true, true]);
  assert.deepEqual(p.tarefas.filter((t) => t.tipo === 'gcp').map((t) => t.id).sort(), [id(802), id(804)]);
  // Dashboard pela RPC: a leitura de Users da autorização é a mesma; sem reler a aba.
  const dash = plain(server.getDashboardRegulatorioData({}));
  assert.deepEqual(dash.regulatorioResumo.equipeGcp, { ativos: 3, equipe: 2, medicos: 0, outros: 1, emDia: 1, comPendencia: 2, vencidos: 1, proximos: 0, assinatura: 0, pendentes: 1 });
  const m = moduloComSiv(p, {});
  assert.deepEqual(plain(m.regGcpNumeros(m.REG.dados.equipe)), { ativos: 3, emDia: 1, comPendencia: 2, vencidos: 1, proximos: 0, assinatura: 0, pendentes: 1 });
  // Tela: motivo do inativo, filtro Inativos, categoria Outros profissionais e o aviso na janela.
  m.REG.aba = 'gcp';
  const conta = (filtro) => m.regContar('gcp', filtro, m.regItens('gcp', ''));
  assert.deepEqual(['ativos', 'pendencia', 'inativos', ''].map(conta), [3, 2, 1, 4]);
  const html = m.regHtmlGcp(m.regItens('gcp', ''), false);
  assert.match(html, /class="reg-gcp-inativo"[^]*Pessoa 1[^]*chip-gray">Desativado no app/);
  assert.match(html, /reg-prof-outros[^]*person[^]*Pessoa Externa<\/button> <span class="chip reg-chip-contorno">Outros profissionais/);
  m.REG.tipo = 'outros';
  assert.deepEqual(m.regItens('gcp', '').map((r) => r.id), [id(804)], 'filtro de categoria');
  assert.equal(m.regGcpCategoriaRotulo(linha(4)), 'Outros profissionais');

  // Outros profissionais: nome obrigatório, sem login nem médico, e o e-mail não identifica dois registros.
  estado.email = 'edita@example.invalid';
  const base = { versao: '', acompanhar: 'Sim', cvSituacao: 'data', cvData: '2026-12-01', gcpSituacao: 'pendente', gcpData: '', genero: 'Não informado', titulacao: 'Especialização' };
  const medicosAntes = ss.sheets['🩺 Médicos'].rows.length, usersAntes = ss.sheets.Users.rows.length;
  server.salvarRegulatorioProfissional(Object.assign({ id: id(901), categoria: 'outros', nome: 'Consultora Externa', email: 'consultora@example.invalid',
    userEmail: 'edita@example.invalid', medicoId: 'MED-1' }, base));
  const salvo = f.painel().equipe.find((r) => r.id === id(901));
  assert.deepEqual([salvo.categoria, salvo.userEmail, salvo.medicoId, salvo.nome, salvo.ativo], ['outros', '', '', 'Consultora Externa', true]);
  assert.deepEqual([ss.sheets['🩺 Médicos'].rows.length, ss.sheets.Users.rows.length], [medicosAntes, usersAntes], 'nenhum cadastro em outra seção');
  assert.throws(() => server.salvarRegulatorioProfissional(Object.assign({ id: id(902), categoria: 'outros', email: 'x@example.invalid' }, base)), /nome do profissional/);
  assert.throws(() => server.salvarRegulatorioProfissional(Object.assign({ id: id(903), categoria: 'outros', nome: 'Outra', email: 'CONSULTORA@example.invalid' }, base)), /já identifica Consultora Externa/);
  assert.throws(() => server.salvarRegulatorioProfissional(Object.assign({ id: id(904), categoria: 'externo', nome: 'X' }, base)), /Outros profissionais/);
});

// ── Termos de sigilo ──

// Drive, Gmail e propriedades de mentira; PDFs são listas de bytes (como Utilities.base64Decode devolve).
function cenarioTermos(opts = {}) {
  const f = setup();
  const { server, ss, estado } = f;
  ss.sheets['🩺 Médicos'].rows[0][7] = 'Gênero';
  ss.sheets['🩺 Médicos'].rows[1][7] = 'Feminino';
  const base = { versao: '', acompanhar: 'Sim', cvSituacao: 'data', cvData: '2026-10-01', gcpSituacao: 'nao_aplicavel', gcpData: '2026-10-01' };
  server.salvarRegulatorioProfissional(Object.assign({ id: id(911), categoria: 'medico', medicoId: 'MED-1' }, base));
  server.salvarRegulatorioProfissional(Object.assign({ id: id(912), categoria: 'medico', medicoId: 'MED-2' }, base));
  server.salvarRegulatorioProfissional(Object.assign({ id: id(913), categoria: 'outros', nome: 'Carla Teste', email: 'carla@example.invalid', genero: 'Feminino', titulacao: 'Mestrado' }, base));
  server.salvarRegulatorioProfissional(Object.assign({ id: id(914), categoria: 'outros', nome: 'Davi Teste', email: 'davi@example.invalid', genero: 'Não informado', titulacao: 'Graduação' }, base));
  const drive = estado.drive = { pastas: {}, arquivos: {}, n: 0 };
  function pasta(nome, pai) {
    const chave = (pai ? pai + '/' : '') + nome;
    return drive.pastas[chave] || (drive.pastas[chave] = {
      getName: () => nome, getId: () => chave,
      getFoldersByName: (n) => { const existe = drive.pastas[chave + '/' + n]; return { hasNext: () => !!existe, next: () => existe }; },
      createFolder: (n) => pasta(n, chave),
      createFile: (blob) => { const arq = { id: 'ARQ-' + (++drive.n), pasta: chave, nome: blob.nome, dados: blob.dados }; drive.arquivos[arq.id] = arq; return { getId: () => arq.id }; }
    });
  }
  const raiz = pasta('Termos de sigilo');
  server.PropertiesService = { getScriptProperties: () => ({ getProperty: () => (opts.semPasta ? '' : 'https://drive.google.com/drive/folders/PASTA_TERMOS_123?usp=sharing') }) };
  server.DriveApp = {
    getFolderById: (pid) => { if (pid !== 'PASTA_TERMOS_123' || opts.semAcesso) throw new Error('Not found'); return raiz; },
    getFileById: (fid) => { const arq = drive.arquivos[fid]; return { getName: () => arq.nome, setName: (n) => { arq.nome = n; } }; }
  };
  estado.enviados = [];
  estado.respostas = {};
  server.GmailApp = {
    createDraft: (para, assunto, texto, extra) => {
      if (opts.falharEm === para) throw new Error('cota');
      return { send: () => { const tid = 'TH-' + (estado.enviados.length + 1); estado.enviados.push({ para, assunto, texto, html: extra.htmlBody, anexos: extra.attachments }); return { getThread: () => ({ getId: () => tid }) }; } };
    },
    getThreadById: (tid) => ({ getMessages: () => estado.respostas[tid] || [] }),
    search: (q) => { estado.busca = q; return []; }
  };
  estado.gatilhos = [];
  server.ScriptApp = {
    getProjectTriggers: () => estado.gatilhos.slice(),
    deleteTrigger: (g) => { estado.gatilhos = estado.gatilhos.filter((x) => x !== g); },
    newTrigger: (fn) => ({ timeBased: () => ({ everyHours: (h) => ({ create: () => { const g = { fn, h, getHandlerFunction: () => fn }; estado.gatilhos.push(g); return g; } }) }) })
  };
  server.Session.getEffectiveUser = () => ({ getEmail: () => estado.email });
  server.Utilities.computeDigest = () => [1, 171, 255];
  server.Utilities.DigestAlgorithm = { SHA_256: 'sha256' };
  const novoBlob = server.Utilities.newBlob;
  server.Utilities.newBlob = (dados, tipo, nome) => Object.assign(novoBlob(dados, tipo, nome), { getDataAsString: () => Buffer.from(dados.map((b) => b & 255)).toString('latin1') });
  server.HtmlService = { createHtmlOutput: (html) => { estado.htmls = (estado.htmls || []).concat(html); return { getBlob: () => ({ getAs: () => ({ dados: [1], setName(n) { this.nome = n; return this; } }) }) }; } };
  return f;
}
const pdfAssinado = [...Buffer.from('%PDF-1.7 /Type /Sig /ByteRange [0 1 2 3]')];
const respostaCom = (bytes, de) => ({ getFrom: () => de || 'Carla <carla@example.invalid>', getDate: () => new Date('2026-12-07T12:00:00Z'),
  getAttachments: () => [{ getName: () => 'termo_assinado.pdf', getContentType: () => 'application/pdf', getBytes: () => bytes }] });

test('termos de sigilo: tratamento e função pelo gênero e pela titulação', () => {
  const { server } = setup();
  const t = (p, papel) => plain(server.regTermoPessoa_(Object.assign({ email: 'x@example.invalid' }, p), papel || 'equipe'));
  assert.deepEqual(t({ categoria: 'medico', nome: 'Dra. Ana Fictícia', genero: 'Feminino' }, 'responsavel'),
    { nome: 'Ana Fictícia', email: 'x@example.invalid', assinatura: 'Dra. Ana Fictícia', funcao: 'Pesquisadora Responsável' });
  assert.equal(t({ categoria: 'medico', nome: 'Bruno', genero: 'Não informado' }).assinatura, 'Dr(a). Bruno');
  assert.equal(t({ categoria: 'medico', nome: 'Bruno', genero: 'Não informado' }).funcao, 'Pesquisador(a)');
  assert.equal(t({ categoria: 'equipe', nome: 'Aline', genero: 'Feminino', titulacao: 'Mestrado' }).assinatura, 'MSc. Aline');
  assert.equal(t({ categoria: 'equipe', nome: 'Eduardo', genero: 'Masculino', titulacao: 'Doutorado' }).assinatura, 'Dr. Eduardo');
  assert.equal(t({ categoria: 'outros', nome: 'Carin', genero: 'Feminino', titulacao: 'Especialização' }).assinatura, 'Carin');
  assert.throws(() => t({ categoria: 'equipe', nome: 'Sem', genero: '', titulacao: '' }), /complete gênero, titulação/);
  assert.throws(() => t({ categoria: 'medico', nome: 'Sem', genero: 'Masculino', email: '' }), /complete e-mail/);
  // A prévia da tela usa a mesma regra.
  const m = moduloComSiv(setup().painel(), {});
  [['Feminino', 'Mestrado', 'equipe'], ['Masculino', 'Doutorado', 'medico'], ['Não informado', 'Graduação', 'outros']].forEach(([genero, titulacao, categoria]) => {
    const p = { nome: 'Dra.  Teste  Um', genero, titulacao, categoria, email: 'x@example.invalid' };
    const s = server.regTermoPessoa_(p, 'responsavel');
    assert.equal(m.regTermoAssinatura(p, 'responsavel'), s.assinatura + ' · ' + s.funcao);
  });
});

test('termos de sigilo: um e-mail por pessoa com o PDF na pasta do projeto, sem repetir', () => {
  const { server, ss, estado, painel } = cenarioTermos();
  // Assinatura padrão do Gmail de quem envia, como no transporte e na requisição de exames.
  server.Gmail = { Users: { Settings: { SendAs: { list: () => ({ sendAs: [{ isDefault: false, signature: 'outra' }, { isDefault: true, signature: '<div>Assinatura Gmail</div>' }] }) } } } };
  const pessoas = [{ id: id(921), profissionalId: id(911), papel: 'responsavel' }, { id: id(922), profissionalId: id(913), papel: 'equipe' }];
  const res = server.enviarRegulatorioTermos({ projetoId: 'P1', pessoas });
  assert.equal(res.enviados, 2);
  assert.deepEqual(estado.enviados.map((e) => e.para), ['ana@example.invalid', 'carla@example.invalid']);
  assert.match(estado.enviados[0].assunto, /^Termo de Confidencialidade e Sigilo – ALFA \[TS-ALF001-0921\]$/);
  assert.match(estado.enviados[1].texto, /assinador\.iti\.br/);
  assert.match(estado.enviados[0].html, /<p[^>]*>Olá, Ana\.<\/p>/);
  assert.match(estado.enviados[0].html, /<a href="https:\/\/assinador\.iti\.br">/);
  assert.match(estado.enviados[0].html, /Atenciosamente,<\/p><div>Assinatura Gmail<\/div><\/div>$/);
  assert.match(estado.enviados[0].texto, /Atenciosamente,\nPessoa\nRegulatório/);
  assert.equal(estado.enviados[1].anexos[0].nome, 'ALF_001_IPS_TERMO_CONFIDENCIALIDADE_SIGILO_Carla_Teste.pdf');
  // Plataforma Brasil: sem acento, espaço, hífen ou ponto fora da extensão.
  assert.equal(server.regTermoArquivoNome_({ codigo: 'MK-3475/B.2', nome: 'X' }, { nome: 'João  da Conceição-Lima' }, true), 'MK_3475_B_2_IPS_TERMO_CONFIDENCIALIDADE_SIGILO_Joao_da_Conceicao_Lima_assinado.pdf');
  const html = estado.htmls[0];
  assert.match(html, /Eu, <b>ANA FICTÍCIA<\/b>, responsável pelo projeto de pesquisa intitulado <b>“Título de ALFA”<\/b>/);
  assert.match(html, /Lei nº 14\.874\/2024, o Decreto nº 12\.651\/2025/);
  assert.match(html, /Caxias do Sul, 7 de dezembro de 2026\./);
  assert.match(html, /<b>Dra\. Ana Fictícia<\/b><br>Pesquisadora Responsável<br>Instituto de Pesquisas em Saúde - IPS/);
  assert.match(estado.htmls[1], /<b>MSc\. Carla Teste<\/b><br>Pesquisadora<br>/);
  assert.deepEqual(Object.values(estado.drive.arquivos).map((a) => a.pasta), ['Termos de sigilo/ALF-001/Não assinados', 'Termos de sigilo/ALF-001/Não assinados']);
  const termos = painel().termos;
  assert.equal(termos.length, 2);
  assert.deepEqual([termos[0].situacao, termos[0].threadId, termos[0].modelo, termos[0].diasPendente], ['enviado', 'TH-1', '2026-12', 0]);
  assert.equal(ss.sheets.Regulatorio_Termos.rows[0][0], 'Termo_ID');
  // Repetir o mesmo pedido (resposta perdida) não reenvia; outro pedido para a mesma pessoa é recusado.
  assert.equal(server.enviarRegulatorioTermos({ projetoId: 'P1', pessoas }).enviados, 0);
  assert.throws(() => server.enviarRegulatorioTermos({ projetoId: 'P1', pessoas: [{ id: id(923), profissionalId: id(913), papel: 'equipe' }] }), /já tem termo enviado ou assinado/);
  assert.equal(estado.enviados.length, 2);
  // Em outro projeto, a mesma pessoa recebe.
  // Sem assinatura no Gmail (ou com falha na leitura), fecha com o nome e o setor.
  server.Gmail = { Users: { Settings: { SendAs: { list: () => { throw new Error('sem permissão'); } } } } };
  assert.equal(server.enviarRegulatorioTermos({ projetoId: 'P2', pessoas: [{ id: id(924), profissionalId: id(913), papel: 'equipe' }] }).enviados, 1);
  assert.match(estado.enviados.at(-1).html, /Atenciosamente,<br>Pessoa<br>Regulatório – Instituto de Pesquisas em Saúde \(IPS\/UCS\)<\/p><\/div>$/);
});

test('termos de sigilo: cadastro incompleto, pasta ausente e falha no meio do envio', () => {
  let f = cenarioTermos();
  // MED-2 sem gênero em Cadastro | Médicos: nada é enviado.
  assert.throws(() => f.server.enviarRegulatorioTermos({ projetoId: 'P1', pessoas: [{ id: id(931), profissionalId: id(913), papel: 'equipe' }, { id: id(932), profissionalId: id(912), papel: 'equipe' }] }), /Bruno Fictício: complete gênero/);
  assert.equal(f.estado.enviados.length, 0);
  assert.throws(() => f.server.enviarRegulatorioTermos({ projetoId: 'P1', pessoas: [{ id: id(931), profissionalId: id(913), papel: 'chefe' }] }), /equipe ou como responsável/);
  assert.throws(() => f.server.enviarRegulatorioTermos({ projetoId: 'P1', pessoas: [{ id: id(931), profissionalId: id(913), papel: 'equipe' }, { id: id(932), profissionalId: id(913), papel: 'equipe' }] }), /marcado duas vezes/);
  assert.throws(() => cenarioTermos({ semPasta: true }).server.enviarRegulatorioTermos({ projetoId: 'P1', pessoas: [{ id: id(931), profissionalId: id(913), papel: 'equipe' }] }), /REGULATORIO_TERMOS_PASTA_ID/);
  assert.throws(() => cenarioTermos({ semAcesso: true }).server.enviarRegulatorioTermos({ projetoId: 'P1', pessoas: [{ id: id(931), profissionalId: id(913), papel: 'equipe' }] }), /Sem acesso à pasta/);
  // O segundo falha: o primeiro, que saiu, fica registrado.
  f = cenarioTermos({ falharEm: 'davi@example.invalid' });
  assert.throws(() => f.server.enviarRegulatorioTermos({ projetoId: 'P1', pessoas: [{ id: id(933), profissionalId: id(913), papel: 'equipe' }, { id: id(934), profissionalId: id(914), papel: 'equipe' }] }),
    /Falhou o envio para Davi Teste: cota Os 1 anteriores saíram/);
  assert.deepEqual(f.painel().termos.map((t) => t.nome), ['Carla Teste']);
});

test('termos de sigilo: resposta assinada no e-mail, envio manual, substituição e cancelamento', () => {
  const { server, estado, painel } = cenarioTermos();
  server.enviarRegulatorioTermos({ projetoId: 'P1', pessoas: [{ id: id(941), profissionalId: id(913), papel: 'equipe' }, { id: id(942), profissionalId: id(914), papel: 'equipe' }] });
  // PDF sem assinatura na resposta não conta; a resposta de quem enviou também não.
  estado.respostas['TH-1'] = [respostaCom([...Buffer.from('%PDF-1.7 sem assinatura')]), respostaCom(pdfAssinado, 'Eu <edita@example.invalid>')];
  let res = server.buscarRegulatorioTermosRespostas({});
  assert.equal(res.assinados, 0);
  assert.equal(estado.busca, 'subject:"TS-ALF001-0942" has:attachment');
  estado.respostas['TH-1'].push(respostaCom(pdfAssinado));
  res = server.buscarRegulatorioTermosRespostas({ projetoId: 'P1' });
  assert.equal(res.assinados, 1);
  assert.match(res.message, /1 termo assinado recebido; 1 segue pendente/);
  let t = painel().termos.find((x) => x.id === id(941));
  assert.deepEqual([t.situacao, t.assinadoEm, t.assinadoOrigem, t.assinadoHash], ['assinado', '2026-12-07', 'email', '01abff']);
  assert.equal(estado.drive.arquivos[t.assinadoArquivoId].pasta, 'Termos de sigilo/ALF-001/Assinados');
  // Substituir o assinado renomeia o anterior, sem apagar.
  const antigo = t.assinadoArquivoId;
  assert.throws(() => server.anexarRegulatorioTermoAssinado({ id: t.id, versao: t.versao, base64: Buffer.from('%PDF-1.7 nada').toString('base64') }), /não tem assinatura digital/);
  assert.throws(() => server.anexarRegulatorioTermoAssinado({ id: t.id, versao: t.versao, base64: Buffer.from('texto').toString('base64') }), /não é um PDF/);
  server.anexarRegulatorioTermoAssinado({ id: t.id, versao: t.versao, base64: Buffer.from(pdfAssinado).toString('base64') });
  assert.match(estado.drive.arquivos[antigo].nome, /^ALF_001_IPS_TERMO_CONFIDENCIALIDADE_SIGILO_Carla_Teste_assinado_substituido_20261207\.pdf$/);
  t = painel().termos.find((x) => x.id === id(941));
  assert.deepEqual([t.assinadoOrigem, t.assinadoArquivoId !== antigo], ['upload', true]);
  assert.throws(() => server.cancelarRegulatorioTermo({ id: t.id, versao: t.versao, motivo: 'x' }), /Só o termo enviado/);
  // Cancelar o pendente libera novo envio.
  const davi = painel().termos.find((x) => x.id === id(942));
  assert.throws(() => server.cancelarRegulatorioTermo({ id: davi.id, versao: davi.versao, motivo: '' }), /motivo/);
  server.cancelarRegulatorioTermo({ id: davi.id, versao: davi.versao, motivo: 'Nome errado' });
  assert.equal(painel().termos.find((x) => x.id === id(942)).situacao, 'cancelado');
  assert.equal(server.enviarRegulatorioTermos({ projetoId: 'P1', pessoas: [{ id: id(943), profissionalId: id(914), papel: 'equipe' }] }).enviados, 1);
});

test('termos de sigilo: monitor de hora em hora liga no envio e se apaga sem pendência', () => {
  const { server, estado, painel } = cenarioTermos();
  assert.equal(estado.gatilhos.length, 0);
  server.enviarRegulatorioTermos({ projetoId: 'P1', pessoas: [{ id: id(951), profissionalId: id(913), papel: 'equipe' }, { id: id(952), profissionalId: id(914), papel: 'equipe' }] });
  assert.deepEqual(estado.gatilhos.map((g) => [g.fn, g.h]), [['monitorarRegulatorioTermos_', 1]]);
  // Novo envio não duplica o gatilho.
  server.enviarRegulatorioTermos({ projetoId: 'P2', pessoas: [{ id: id(953), profissionalId: id(913), papel: 'equipe' }] });
  assert.equal(estado.gatilhos.length, 1);
  // Sem resposta: segue ligado.
  let r = server.monitorarRegulatorioTermos_();
  assert.deepEqual([r.assinados, r.pendentes], [0, 3]);
  assert.equal(estado.gatilhos.length, 1);
  estado.respostas['TH-1'] = [respostaCom(pdfAssinado)];
  r = server.monitorarRegulatorioTermos_();
  assert.deepEqual([r.assinados, r.pendentes], [1, 2]);
  assert.equal(painel().termos.find((x) => x.id === id(951)).situacao, 'assinado');
  // Os demais cancelados: o monitor roda uma última vez e se apaga.
  [id(952), id(953)].forEach((tid) => { const t = painel().termos.find((x) => x.id === tid); server.cancelarRegulatorioTermo({ id: t.id, versao: t.versao, motivo: 'Teste' }); });
  r = server.monitorarRegulatorioTermos_();
  assert.equal(r.pendentes, 0);
  assert.equal(estado.gatilhos.length, 0);
  // Busca manual com pendência própria religa; pendência só de outra pessoa não.
  server.enviarRegulatorioTermos({ projetoId: 'P1', pessoas: [{ id: id(954), profissionalId: id(914), papel: 'equipe' }] });
  server.regTermosMonitorDesligar_();
  server.buscarRegulatorioTermosRespostas({});
  assert.equal(estado.gatilhos.length, 1);
  server.regTermosMonitorDesligar_();
  const email = estado.email;
  estado.email = 'outra@example.invalid';
  assert.equal(server.monitorarRegulatorioTermos_().pendentes, 0);
  estado.email = email;
});

test('painel mede identidade, planilha, Users e cabeçalho dentro do acesso, sem reler Users', () => {
  const { server, estado } = setup();
  const etapas = [];
  server.codexLogPerformance_ = (op, etapa) => etapas.push(op + ':' + etapa);
  let leiturasUsers = 0;
  const lerUsers = server.codexGetAllowedUsers_;
  server.codexGetAllowedUsers_ = () => { leiturasUsers++; return lerUsers(); };
  assert.equal(server.getRegulatorioPainel().podeEditar, true);
  const acesso = etapas.filter((e) => /:acesso/.test(e));
  assert.deepEqual(acesso, ['getRegulatorioPainel:acesso_identidade', 'getRegulatorioPainel:acesso_planilha', 'getRegulatorioPainel:acesso_users',
    'getRegulatorioPainel:acesso_cabecalho', 'getRegulatorioPainel:acesso']);
  assert.equal(leiturasUsers, 1);
  // Sem a medição do painel (outras chamadas) nada novo é registrado.
  etapas.length = 0;
  estado.email = 'consulta@example.invalid';
  server.regAcesso_();
  assert.deepEqual(etapas, []);
});

// ── Treinamentos (IPS - FG 181) ──

const PROFISSIONAIS_TREINO = 14;
function cenarioTreino() {
  const f = setup();
  Object.assign(f.ss.sheets.Projetos.rows[1], { 6: 'Dr. Bruno Fictício', 7: '', 8: 5512, 11: 'Pessoa 02' });
  for (let n = 1; n <= PROFISSIONAIS_TREINO; n++) {
    const nn = String(n).padStart(2, '0');
    f.server.salvarRegulatorioProfissional({ id: id(1000 + n), versao: '', categoria: 'outros', nome: 'Pessoa ' + nn, email: 'p' + nn + '@example.invalid', genero: 'Feminino', titulacao: 'Graduação' });
  }
  f.estado.mudancas.length = 0;
  f.linhas = (aba) => (f.ss.sheets[aba] ? f.ss.sheets[aba].rows.slice(1) : []);
  return f;
}
const pessoaTreino = (n, extra) => Object.assign({ id: id(1100 + n), profissionalId: id(1000 + n), funcao: 'Farmacêutico(a)', aplicabilidade: 'obrigatorio' }, extra);
const TREINO = { id: id(1200), versao: '', situacao: 'ativo', projetoId: 'P1', tipoDocumento: 'protocolo', versaoDocumento: '3.0', dataDocumento: '2026-10-15', metodo: 'presencial', formato: 'fg181' };
const treinoCom = (pessoas, extra) => Object.assign({}, TREINO, { participantes: pessoas }, extra);
const vezes = (texto, trecho) => texto.split(trecho).length - 1;

test('treinamentos: texto padronizado do documento, igual no servidor e na tela', () => {
  const { server, painel } = setup();
  const m = moduloComSiv(painel(), {});
  const rotulo = (tipo) => server.REG_TREINO_DOCUMENTOS_.find((d) => d.id === tipo).rotulo;
  [[{ tipoDocumento: 'protocolo', versaoDocumento: '3.0', dataDocumento: '2026-10-15' }, 'Protocolo de Pesquisa Clínica – Versão 3.0 – Data: 15/10/2026'],
    [{ tipoDocumento: 'emenda', documentoComplemento: 'Emenda 02', versaoDocumento: '2.1', dataDocumento: '2026-11-03' }, 'Emenda ao Protocolo (Emenda 02) – Versão 2.1 – Data: 03/11/2026'],
    [{ tipoDocumento: 'manual_lab', versaoDocumento: '5' }, 'Manual do Laboratório – Versão 5'],
    [{ tipoDocumento: 'manual_sistema' }, 'Manual de Sistema (EDC / IWRS / eCRF / Portal)'],
    [{ tipoDocumento: 'outro', documentoComplemento: 'Uso da centrífuga', dataDocumento: '2026-01-02' }, 'Uso da centrífuga – Data: 02/01/2026']].forEach(([t, esperado]) => {
    t.documentoPadrao = rotulo(t.tipoDocumento);
    assert.equal(server.regTreinoTexto_(t), esperado);
    assert.equal(m.regTreinoTexto(t), esperado);
  });
  const projetos = [{ id: 'A', codigo: 'ALF-001', nome: 'ALFA' }, { id: 'B', codigo: 'BETA', nome: 'BETA' }, { id: 'S', codigo: 'SUB-A', nome: 'ALFA · SUB-A', principalId: 'A' }];
  m.REG.dados.projetos = projetos;
  assert.deepEqual(projetos.map((p) => m.regTreinoProtocolo(p)), projetos.map((p) => server.regSusarAtaProtocolo_(p, projetos)));
});

test('treinamentos: leitura não cria abas; a gravação preenche protocolo e centro, guarda o nome do dia e deriva a situação', () => {
  const f = cenarioTreino(), { server, ss, painel } = f;
  assert.deepEqual(painel().treinamentos, []);
  assert.equal(ss.getSheetByName('Regulatorio_Treinamentos'), null);
  assert.equal(ss.getSheetByName('Regulatorio_Treinamento_Participantes'), null);
  const res = server.salvarRegulatorioTreinamento(treinoCom([pessoaTreino(1, { data: '2026-12-01' }), pessoaTreino(2, { data: '2026-12-01', evidenciaRef: 'Pasta 3' }), pessoaTreino(3),
    pessoaTreino(4, { data: '2026-12-20' }), pessoaTreino(5, { funcao: '', aplicabilidade: 'dispensado', motivoDispensa: 'Não atua nesta etapa' })], { versaoDocumento: 'Versão 3.0' }));
  assert.deepEqual([res.ok, res.versao, res.message], [true, '1', 'Treinamento registrado.']);
  const t = painel().treinamentos[0];
  assert.deepEqual([t.protocoloTexto, t.centroNumero, t.documentoPadrao, t.versaoDocumento, t.modelo, t.instrutorNa], ['ALF-001 (ALFA)', '5512', 'Protocolo de Pesquisa Clínica', '3.0', 'FG181-r00-2024-12', 'Nao']);
  assert.deepEqual(t.participantes.map((p) => p.situacao), ['realizado', 'concluido', 'pendente', 'pendente', 'dispensado']);
  // Repetir a criação depois de uma resposta perdida não duplica.
  assert.equal(server.salvarRegulatorioTreinamento(treinoCom([pessoaTreino(1)])).message, 'Treinamento já registrado.');
  assert.deepEqual([f.linhas('Regulatorio_Treinamentos').length, f.linhas('Regulatorio_Treinamento_Participantes').length], [1, 5]);
  assert.ok(f.estado.mudancas.some((m) => m.recordId === id(1101) && m.changes.some((c) => c.field === 'Regulatorio_Treinamento_Participantes - Nome_Snapshot' && c.newValue === 'Pessoa 01')));

  // Nome e função gravados não acompanham o cadastro; o modelo do formulário também não.
  const prof = painel().equipe.find((r) => r.id === id(1001));
  server.salvarRegulatorioProfissional({ id: prof.id, versao: prof.versao, nome: 'Nome Novo', acompanhar: 'Nao' });
  server.REG_TREINO_MODELO_ = 'FG181-r01';
  server.salvarRegulatorioTreinamento(treinoCom([1, 2, 3, 4].map((n) => pessoaTreino(n, { data: '2026-12-02' })).concat(pessoaTreino(5, { aplicabilidade: 'dispensado', motivoDispensa: 'Não atua nesta etapa' })), { versao: '1' }));
  const depois = painel().treinamentos[0];
  assert.deepEqual([depois.versao, depois.modelo, depois.participantes[0].nome, depois.participantes[0].funcao, depois.participantes[1].evidenciaRef], ['2', 'FG181-r00-2024-12', 'Pessoa 01', 'Farmacêutico(a)', 'Pasta 3']);
  assert.equal(f.linhas('Regulatorio_Treinamento_Participantes').length, 5);
  assert.throws(() => server.salvarRegulatorioTreinamento(treinoCom([], { versao: '1' })), /alterado por outro usuário/);
  // Campo e lista omitidos não apagam.
  server.salvarRegulatorioTreinamento({ id: TREINO.id, versao: '2', observacoes: 'Nota' });
  const nota = painel().treinamentos[0];
  assert.deepEqual([nota.versaoDocumento, nota.participantes.length, nota.observacoes], ['3.0', 5, 'Nota']);
});

test('treinamentos: listas fechadas e campos obrigatórios conferidos no servidor antes de escrever', () => {
  const { server, ss } = cenarioTreino();
  const recusa = (extra, erro, pessoas) => assert.throws(() => server.salvarRegulatorioTreinamento(treinoCom(pessoas || [pessoaTreino(1)], extra)), erro);
  recusa({ tipoDocumento: 'inventado' }, /Selecione o documento/);
  recusa({ tipoDocumento: 'outro' }, /Informe o nome do documento ou treinamento/);
  recusa({ metodo: 'telepatia' }, /Selecione o método/);
  recusa({ metodo: 'outro' }, /Especifique o método/);
  recusa({ formato: 'papel' }, /formato da evidência/);
  recusa({ versaoDocumento: '' }, /Informe a versão/);
  recusa({ dataDocumento: '' }, /Informe a data do documento/);
  recusa({ dataDocumento: '2026-02-30' }, /data válida/);
  recusa({ projetoId: 'P9' }, /Selecione um projeto/);
  recusa({ situacao: 'cancelado' }, /Situação do treinamento inválida/);
  recusa({ instrutorId: 'ninguem' }, /Selecione o instrutor/);
  recusa({}, /ao menos um participante/, []);
  recusa({}, /Selecione a função no estudo de Pessoa 01/, [pessoaTreino(1, { funcao: '' })]);
  recusa({}, /Selecione a função no estudo de Pessoa 01/, [pessoaTreino(1, { funcao: 'Chefe' })]);
  recusa({}, /motivo da dispensa de Pessoa 01/, [pessoaTreino(1, { aplicabilidade: 'dispensado' })]);
  recusa({}, /evidência já está arquivada/, [pessoaTreino(1, { evidenciaRef: 'Pasta' })]);
  recusa({}, /na lista duas vezes/, [pessoaTreino(1), pessoaTreino(1, { id: id(1190) })]);
  recusa({}, /fora da lista de ativos/, [pessoaTreino(1, { profissionalId: 'x' })]);
  assert.equal(ss.getSheetByName('Regulatorio_Treinamentos'), null);
  assert.equal(ss.getSheetByName('Regulatorio_Treinamento_Participantes'), null);
  // Sem projeto (documento geral do IPS) e documento sem versão nem data.
  assert.equal(server.salvarRegulatorioTreinamento(treinoCom([pessoaTreino(1, { funcao: 'Outro: Estatística' })], { projetoId: '', tipoDocumento: 'pop', documentoComplemento: 'POP 012', versaoDocumento: '', dataDocumento: '' })).ok, true);
});

test('treinamentos: FG 181 com até 12 por página, paginação e nenhuma linha vazia', () => {
  const { server, estado } = cenarioTreino();
  const gerar = (n) => {
    const treinoId = id(1300 + n);
    server.salvarRegulatorioTreinamento(treinoCom(Array.from({ length: n }, (_, i) => pessoaTreino(i + 1, { id: 'participante-' + n + '-teste-' + i, data: i === 0 ? '2026-12-01' : '' })), { id: treinoId }));
    const doc = server.gerarRegulatorioTreinamentoFg181(treinoId);
    return { doc, html: estado.html, paginas: estado.html.split('<div class="pagina').slice(1) };
  };
  const linhas = (pagina) => [...pagina.matchAll(/<tr class="pessoa"><td>([^<]*)<\/td><td>([^<]*)<\/td><td>([^<]*)<\/td><td>([^<]*)<\/td>/g)].map((m) => m.slice(1));
  const doze = gerar(12);
  assert.equal(doze.paginas.length, 1);
  assert.match(doze.html, /1 de 1/);
  assert.equal(linhas(doze.paginas[0]).length, 12);
  assert.deepEqual(plain(doze.doc), { ok: true, fileName: 'IPS - FG 181 - ALFA_Protocolo_v3.0.pdf', mimeType: 'application/pdf', base64: 'UERG' });
  ['UNIVERSIDADE DE CAXIAS DO SUL', 'SISTEMA DE GESTÃO DOS LABORATÓRIOS', 'FORMULÁRIO GERAL', 'TREINAMENTO ESPECÍFICO DE PROTOCOLO', 'DE PESQUISA CLÍNICA', 'IPS - FG 181', 'Dezembro/2024', '1. DETALHES DO TREINAMENTO',
    '2. LISTA DE PARTICIPANTES', '3. INSTRUTOR', 'Protocolo de Pesquisa Clínica – Versão 3.0 – Data: 15/10/2026', 'ALF-001 (ALFA)', 'Reunião presencial', '5512', 'data:image/png;base64,'].forEach((texto) => assert.ok(doze.html.includes(texto), texto));

  const catorze = gerar(14);
  assert.equal(catorze.paginas.length, 2);
  assert.match(catorze.paginas[0], /Página[^]*1 de 2/);
  assert.match(catorze.paginas[1], /Página[^]*2 de 2/);
  assert.match(catorze.paginas[1], /^ outra"/, 'a segunda página começa em folha nova');
  assert.ok(catorze.paginas[1].includes('FORMULÁRIO GERAL') && catorze.paginas[1].includes('1. DETALHES DO TREINAMENTO') && catorze.paginas[1].includes('3. INSTRUTOR'));
  const segunda = linhas(catorze.paginas[1]);
  assert.deepEqual(segunda, [['Pessoa 13', 'Farmacêutico(a)', '', ''], ['Pessoa 14', 'Farmacêutico(a)', '', '']], 'sem linha vazia para preencher depois');
  assert.equal(linhas(gerar(1).paginas[0]).length, 1);
  // A data gravada não sai impressa: cada participante escreve a sua ao assinar.
  assert.deepEqual(linhas(catorze.paginas[0]).slice(0, 2).map((l) => l[2]), ['', '']);
  assert.ok(!catorze.html.includes('01/12/2026'));
});

test('treinamentos: dispensado não assina; formato externo, rascunho e cancelado não geram FG 181', () => {
  const f = cenarioTreino(), { server, estado } = f;
  server.salvarRegulatorioTreinamento(treinoCom([pessoaTreino(1), pessoaTreino(2, { aplicabilidade: 'dispensado', motivoDispensa: 'Férias' })]));
  server.gerarRegulatorioTreinamentoFg181(TREINO.id);
  assert.ok(estado.html.includes('Pessoa 01'));
  assert.ok(!estado.html.includes('Pessoa 02') && !estado.html.includes('Férias'));
  // Quem só consulta também baixa; quem não é usuário, não.
  estado.email = 'consulta@example.invalid';
  assert.equal(server.gerarRegulatorioTreinamentoFg181(TREINO.id).ok, true);
  estado.email = 'edita@example.invalid';

  server.salvarRegulatorioTreinamento({ id: TREINO.id, versao: '1', formato: 'patrocinador' });
  assert.throws(() => server.gerarRegulatorioTreinamentoFg181(TREINO.id), /formulário próprio do patrocinador: o FG 181 não se aplica/);
  server.salvarRegulatorioTreinamento({ id: TREINO.id, versao: '2', formato: 'plataforma_externa' });
  assert.throws(() => server.gerarRegulatorioTreinamentoFg181(TREINO.id), /plataforma externa \(LMS\): o FG 181 não se aplica/);
  server.salvarRegulatorioTreinamento({ id: TREINO.id, versao: '3', formato: 'fg181', participantes: [pessoaTreino(1, { aplicabilidade: 'dispensado', motivoDispensa: 'X' }), pessoaTreino(2)].map((p) => Object.assign(p, { aplicabilidade: 'dispensado', motivoDispensa: 'X' })) });
  assert.throws(() => server.gerarRegulatorioTreinamentoFg181(TREINO.id), /Nenhum participante obrigatório/);
  server.salvarRegulatorioTreinamento(treinoCom([pessoaTreino(3)], { id: id(1201), situacao: 'rascunho' }));
  assert.throws(() => server.gerarRegulatorioTreinamentoFg181(id(1201)), /ainda é rascunho/);
  assert.throws(() => server.gerarRegulatorioTreinamentoFg181('x'), /não existe mais/);
});

test('treinamentos: instrutor não aplicável marca a caixa certa; instrutor da equipe guarda o nome do dia', () => {
  const { server, estado, painel } = cenarioTreino();
  const caixas = () => { const bloco = estado.html.slice(estado.html.indexOf('3. INSTRUTOR')); return [...bloco.matchAll(/<span class="cx">([^<]*)<\/span> (NOME:|NÃO APLICÁVEL)/g)].map((m) => [m[2], m[1]]); };
  server.salvarRegulatorioTreinamento(treinoCom([pessoaTreino(1)], { instrutorId: id(1002), instrutorNome: 'ignorado', instrutorData: '2026-12-01' }));
  assert.equal(painel().treinamentos[0].instrutorNome, 'Pessoa 02');
  server.gerarRegulatorioTreinamentoFg181(TREINO.id);
  assert.deepEqual(caixas(), [['NOME:', 'X'], ['NÃO APLICÁVEL', '&nbsp;']]);
  assert.match(estado.html, /Pessoa 02<\/span><\/td><td>DATA: 01\/12\/2026/);
  server.salvarRegulatorioTreinamento({ id: TREINO.id, versao: '1', instrutorNa: 'Sim' });
  const t = painel().treinamentos[0];
  assert.deepEqual([t.instrutorId, t.instrutorNome, t.instrutorData], ['', '', '']);
  server.gerarRegulatorioTreinamentoFg181(TREINO.id);
  assert.deepEqual(caixas(), [['NOME:', '&nbsp;'], ['NÃO APLICÁVEL', 'X']]);
  // Nome livre sem data: a data fica em branco para preencher à mão.
  server.salvarRegulatorioTreinamento({ id: TREINO.id, versao: '2', instrutorNa: 'Nao', instrutorNome: 'Monitora Externa' });
  server.gerarRegulatorioTreinamentoFg181(TREINO.id);
  assert.match(estado.html, /Monitora Externa<\/span><\/td><td>DATA: <\/td>/);
});

test('treinamentos: registrado não é excluído nem perde participante; cancelar exige motivo e trava', () => {
  const f = cenarioTreino(), { server, painel } = f;
  assert.ok(!Object.keys(server).some((n) => /^(excluir|apagar|remover)RegulatorioTrein/.test(n)), 'não existe exclusão');
  // Rascunho: a lista ainda é livre, e quem sai fica na auditoria.
  server.salvarRegulatorioTreinamento(treinoCom([pessoaTreino(1), pessoaTreino(2), pessoaTreino(3)], { situacao: 'rascunho', versaoDocumento: '' }));
  server.salvarRegulatorioTreinamento(treinoCom([pessoaTreino(3), pessoaTreino(4)], { situacao: 'rascunho', versao: '1' }));
  assert.deepEqual(painel().treinamentos[0].participantes.map((p) => p.nome), ['Pessoa 03', 'Pessoa 04']);
  assert.ok(f.estado.mudancas.some((m) => m.recordId === id(1101) && /retirado do rascunho/.test(m.note)));
  server.salvarRegulatorioTreinamento({ id: TREINO.id, versao: '2', situacao: 'ativo' });
  assert.throws(() => server.salvarRegulatorioTreinamento(treinoCom([pessoaTreino(3)], { versao: '3' })), /Pessoa 04 já faz parte do treinamento registrado: marque como dispensado/);
  assert.throws(() => server.salvarRegulatorioTreinamento({ id: TREINO.id, versao: '3', situacao: 'rascunho' }), /não volta a rascunho/);
  assert.throws(() => server.salvarRegulatorioTreinamento({ id: TREINO.id, versao: '3', projetoId: 'P2' }), /projeto de um treinamento já registrado não muda/);
  assert.throws(() => server.cancelarRegulatorioTreinamento({ id: TREINO.id, versao: '3', motivo: '  ' }), /motivo do cancelamento/);
  assert.throws(() => server.cancelarRegulatorioTreinamento({ id: TREINO.id, versao: '1', motivo: 'Engano' }), /alterado por outro usuário/);
  assert.equal(server.cancelarRegulatorioTreinamento({ id: TREINO.id, versao: '3', motivo: 'Projeto errado' }).message, 'Treinamento cancelado.');
  const t = painel().treinamentos[0];
  assert.deepEqual([t.situacao, t.canceladoMotivo, t.participantes.length], ['cancelado', 'Projeto errado', 2]);
  assert.equal(f.linhas('Regulatorio_Treinamentos').length, 1);
  assert.throws(() => server.salvarRegulatorioTreinamento({ id: TREINO.id, versao: '4', observacoes: 'x' }), /cancelado e não pode ser alterado/);
  assert.throws(() => server.gerarRegulatorioTreinamentoFg181(TREINO.id), /cancelado: o FG 181/);
});

test('treinamentos: falha entre as pessoas e o treinamento não duplica ao repetir', () => {
  const f = cenarioTreino(), { server, painel } = f;
  const salvar = server.regSalvar_;
  server.regSalvar_ = () => { throw new Error('Planilha indisponível'); };
  assert.throws(() => server.salvarRegulatorioTreinamento(treinoCom([pessoaTreino(1), pessoaTreino(2)])), /indisponível/);
  assert.deepEqual(painel().treinamentos, []);
  server.regSalvar_ = salvar;
  server.salvarRegulatorioTreinamento(treinoCom([pessoaTreino(1), pessoaTreino(2)]));
  assert.equal(f.linhas('Regulatorio_Treinamento_Participantes').length, 2);
  assert.equal(painel().treinamentos[0].participantes.length, 2);
});

test('treinamentos: texto livre sai escapado no FG 181 e na lista, e o nome do arquivo é limpo', () => {
  const { server, estado, painel } = cenarioTreino();
  const mau = '<img src=x onerror=alert(1)>';
  server.salvarRegulatorioTreinamento(treinoCom([pessoaTreino(1, { funcao: 'Outro: ' + mau })], { tipoDocumento: 'outro', documentoComplemento: mau, versaoDocumento: mau, metodo: 'outro', metodoOutro: mau,
    protocoloTexto: mau, centroNumero: mau, instrutorNome: mau }));
  const doc = server.gerarRegulatorioTreinamentoFg181(TREINO.id);
  assert.ok(!estado.html.includes('<img src=x'));
  assert.equal(vezes(estado.html, '&lt;img src=x'), 7);
  assert.match(doc.fileName, /^IPS - FG 181 - [\w ().-]+\.pdf$/);
  const vm = require('node:vm');
  const context = vm.createContext({ document: { addEventListener() {}, getElementById: () => null }, window: {}, esc: server.codexEscapeHtml_, norm: (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase() });
  vm.runInContext(readProjectFile('IndexRegulatorioScripts.html').replace(/^\s*<script>/i, '').replace(/<\/script>\s*$/i, ''), context);
  context.REG.dados = painel();
  const itens = context.regItens('treinos', '');
  assert.ok(!(context.regHtmlTreinos(itens, false) + context.regTreinoPessoasHtml(itens[0], true, true)).includes('<img src=x'));
});

test('treinamentos: filtros da aba e equipe do estudo pelo cadastro do projeto e pelo último treinamento', () => {
  const f = cenarioTreino(), { server, painel } = f;
  server.salvarRegulatorioProfissional({ id: id(1050), versao: '', categoria: 'medico', medicoId: 'MED-2' });
  server.salvarRegulatorioTreinamento(treinoCom([pessoaTreino(7, { funcao: 'Enfermeiro(a)' }), pessoaTreino(8, { aplicabilidade: 'dispensado', motivoDispensa: 'X' })]));
  server.salvarRegulatorioTreinamento(treinoCom([pessoaTreino(1, { id: id(1191) })], { id: id(1202), projetoId: '', formato: 'plataforma_externa' }));
  server.salvarRegulatorioTreinamento(treinoCom([], { id: id(1203), projetoId: 'P2', situacao: 'rascunho' }));
  const m = moduloComSiv(painel(), {});
  assert.deepEqual(plain(m.regTreinoEquipeEstudo('P1')), { [id(1002)]: 'Coordenador(a) de Estudo', [id(1050)]: 'Subinvestigador(a)', [id(1007)]: 'Enfermeiro(a)' });
  assert.deepEqual(plain(m.regTreinoEquipeEstudo('')), {});
  // Nome que serve a mais de uma pessoa não escolhe ninguém.
  assert.equal(m.regTreinoPessoaPorNome('Pessoa'), null);
  const itens = (q) => m.regItens('treinos', q || '');
  assert.deepEqual(['ativo', 'rascunho', 'cancelado', ''].map((x) => m.regContar('treinos', x, itens())), [2, 1, 0, 3]);
  assert.equal(itens('pessoa 07').length, 1);
  m.REG.tipo = m.REG_TREINO_GERAL;
  assert.deepEqual(plain(itens().map((t) => t.id)), [id(1202)]);
  m.REG.tipo = '';
  m.REG.status = 'fg181';
  assert.equal(itens().length, 2);
});
