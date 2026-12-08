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
  const server = runFiles(['WebApp.gs', 'Regulatorio.gs', 'RegulatorioWord.gs'], {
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
    Participantes: new FakeSheet('Participantes', [Array(9).fill('h'), ['', '', '', '', '', 'ALFA', '', '', 'Ativo'], ['', '', '', '', '', 'ALFA', '', '', 'Falha de triagem']])
  });
  ss.getSheets().forEach((sheet, i) => { sheet.getSheetId = () => i + 1; });
  server.getCodexSpreadsheet_ = () => ss;
  server.codexWriteAuditLog_ = (...args) => estado.auditoria.push(args);
  server.codexWriteAuditChangesBatch_ = (itens) => estado.mudancas.push(...itens);
  server.getAgendaFeriadosPendenciasMap_ = () => ({ '2026-12-08': true, '--12-25': true });
  server.reqExamesLogoSrc_ = () => '';
  return { server, ss, estado, painel: () => plain(server.getRegulatorioPainel()) };
}

function comFicha(extra) {
  const f = setup();
  f.server.salvarRegulatorioEstudo(Object.assign({ id: 'P1', versao: '', caae: '12345678900001234', papel: 'participante', dataSubmissao: '2026-06-15', dataAprovacao: '2026-07-20',
    basePrimeiroRelatorio: 'submissao', periodicidade: '6' }, extra));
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
    const escritas = Object.keys(server).filter((n) => typeof server[n] === 'function' && /^(salvar|cancelar|registrar|numerar|confirmar|simular)Regulatorio/.test(n));
    assert.equal(escritas.length, 11);
    escritas.forEach((nome) => assert.throws(() => server[nome]({ id: id(1), cartaId: id(2), tipo: 'cartas', texto: '1' }), /não tem permissão/, email + ' ' + nome));
  }
  estado.email = 'fora@example.invalid';
  ['getRegulatorioPainel', 'getRegulatorioContagem', 'gerarRegulatorioRelatorio', 'gerarRegulatorioCarta'].forEach((nome) => assert.throws(() => server[nome]('P1'), /nao esta autorizado/, nome));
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
  const prazo = (base, hoje) => plain(server.regPrazoRelatorio_({ id: 'P1', acompanhar: 'Sim', periodicidade: '6', basePrimeiroRelatorio: 'submissao', dataSubmissao: base }, [], hoje));
  const dezembro = prazo('2026-06-01', '2026-12-08');
  assert.deepEqual([dezembro.calculada, dezembro.prazo, dezembro.dias, dezembro.situacao], ['2026-12-01', '2026-12-31', 23, 'proximo']);
  assert.deepEqual([prazo('2026-06-01', '2026-12-31').dias, prazo('2026-06-01', '2026-12-31').situacao], [0, 'proximo']);
  assert.deepEqual([prazo('2026-06-01', '2027-01-01').dias, prazo('2026-06-01', '2027-01-01').situacao], [-1, 'vencido']);
  assert.equal(prazo('2027-08-31', '2027-12-01').prazo, '2028-02-29');
  assert.deepEqual([prazo('2026-06-01', '2026-10-17').situacao, prazo('2026-06-01', '2026-10-16').situacao], ['proximo', 'em_dia'], '45 dias antes da data calculada');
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
  // A importação dos prazos completa o histórico sem devolver o estudo à cobrança do parcial.
  const colado = { tipo: 'prazos', texto: 'ALFA\t10/04/2026\t10/10/2026' };
  assert.equal(server.simularRegulatorioImportacao(colado).resumo.nova, 1);
  server.confirmarRegulatorioImportacao(Object.assign({ novasEsperadas: 1 }, colado));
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
  const novas = ['Aguarda_Final_Desde', 'Aguarda_Final_Motivo', 'Projeto_Principal_ID', 'Subestudo', 'Titulo_Subestudo'];
  assert.deepEqual(plain(aba.rows[0].slice(17)), novas);
  aba.rows.forEach((linha) => { linha.length = 17; });
  assert.deepEqual([painel().estudos[0].prazoRelatorio.prazo, painel().estudos[0].finalDesde], ['2026-12-31', '']);
  assert.equal(aba.rows[0].length, 17, 'leitura não altera a aba');
  server.salvarRegulatorioEstudo({ id: 'P1', versao: '1', acompanhar: 'Final', finalDesde: '2026-11-03', finalMotivo: 'COV' });
  assert.deepEqual(plain(aba.rows[0].slice(17)), novas);
  assert.deepEqual(plain(aba.rows[1].slice(17)), ['2026-11-03', 'COV', '', '', '']);
  aba.rows[0][17] = 'Outra';
  assert.throws(() => painel(), /colunas diferentes/);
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
  assert.throws(() => server.salvarRegulatorioEmenda(Object.assign({}, nova, { submetidaEm: '2026-11-20' })), /treinamento da equipe antes/);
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
  assert.throws(() => server.salvarRegulatorioEmenda(Object.assign({}, nova, { id: id(3), projetoId: 'P2' })), /ficha do projeto antes/);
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
  assert.deepEqual(plain(aba.rows[0].slice(20)), ['Aprovada_CEP_Responsavel_Em', 'Implementada_Seguranca_Em']);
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
  assert.match(estado.word['word/footer1.xml'], /Rua Francisco Getúlio Vargas[^]*CNPJ 88 648 761\/0001-03[^]*Página [^]* PAGE [^]* NUMPAGES /);
  // Sem eventos, a tabela é descartada e o documento volta a ser PDF.
  versao = 5;
  salvar({ eagOpcao: 'nao_houve', totais: Object.assign({}, TOTAIS, { eagTotal: 0, eagPeriodo: 0 }) });
  server.gerarRegulatorioRelatorio(id(1));
  assert.match(estado.html, /^<!doctype html>/);
  assert.match(estado.html, /class="prot">Protocolo IPS\/Reg\. nº 310\/2026<[^]*>Ao<br><b>Comitê de Ética em Pesquisa da Universidade de Caxias do Sul<\/b><br>CEP\/UCS<[^]*>Ref\.:<\/td><td class="j">&lt;w:r&gt;A[^]*class="rodape">Rua Francisco/);
  assert.deepEqual(plain(server.regLinhasReferencia_('Título\r\n\ncaae: 123\nProtocolo X')), [['Ref.:', 'Título'], ['CAAE:', '123'], ['', 'Protocolo X']]);
  // Aba criada antes da coluna: lida sem ela.
  const aba = ss.getSheetByName('Regulatorio_Relatorios');
  aba.rows.forEach((l) => { l.length = l.length - 2; });
  assert.deepEqual(painel().relatorios[0].consolidado, {});
  salvar({ situacaoEstudo: 'Aberto' });
  assert.deepEqual(plain(aba.rows[0].slice(-2)), ['Consolidado_JSON', 'Termos']);
  assert.equal(server.regPercentual_(1, 0), '0,00%');
});

test('envio: próximo relatório em 6 ou 12 meses atualiza a ficha do estudo', () => {
  const numerado = () => {
    const f = comFicha();
    const totais = Object.fromEntries(f.painel().camposTotais.map((c) => [c.campo, '0']));
    f.server.salvarRegulatorioRelatorio({ id: id(1), projetoId: 'P1', totais, eagOpcao: 'nao_houve', situacaoEstudo: 'Aberto', investigador: 'Dra. Fictícia', referencia: 'Ref' });
    f.server.numerarRegulatorioRelatorio({ id: id(1), versao: '1', cartaId: id(50), data: HOJE, numero: '310' });
    return f;
  };
  const doze = numerado();
  const enviar = (f, extra) => f.server.registrarRegulatorioEnvio(Object.assign({ id: id(1), versao: '2', enviadoEm: HOJE }, extra));
  assert.throws(() => enviar(doze, { proximoEm: '9' }), /6 ou 12 meses/);
  assert.equal(doze.painel().cartas[0].enviadaEm, '', 'nada gravado com opção inválida');
  enviar(doze, { proximoEm: '12' });
  let ficha = doze.painel().estudos[0];
  assert.deepEqual([ficha.periodicidade, ficha.versao, ficha.prazoRelatorio.prazo], ['12', '2', '2027-12-31']);
  // Evento entre dois relatórios: a troca manual conta do último relatório.
  doze.server.salvarRegulatorioEstudo({ id: 'P1', versao: '2', periodicidade: '6' });
  assert.equal(doze.painel().estudos[0].prazoRelatorio.prazo, '2027-06-30');
  for (const extra of [{ proximoEm: '6' }, {}]) {
    const f = numerado();
    enviar(f, extra);
    ficha = f.painel().estudos[0];
    assert.deepEqual([ficha.periodicidade, ficha.versao], ['6', '1'], 'ficha igual não é regravada');
  }
});

test('relatório final: mesmos números do parcial, com óbitos, e o envio encerra os prazos', () => {
  const { server, estado, painel } = comFicha({ periodicidade: '' });
  server.salvarRegulatorioEstudo({ id: 'P1', versao: '1', acompanhar: 'Final', finalDesde: '2026-11-03', finalMotivo: 'COV' });
  assert.throws(() => server.salvarRegulatorioRelatorio(Object.assign({}, RELATORIO, { id: id(1) })), /periodicidade/);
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
  const casos = [['eag', 'Rel_EAG', />Ref\.:<[^]*>Título de ALFA<[^]*>CAAE:<[^]*>12345678\.9\.0000\.1234[^]*o seguinte Evento Adverso Grave \(EAG\) ocorrido no centro de pesquisa:/],
    ['desvio', 'Rel_Desvio', /o seguinte desvio de protocolo ocorrido no centro de pesquisa:/],
    ['violacao', 'Rel_Violacao', /a seguinte violação do protocolo de pesquisa ocorrida no centro de pesquisa:[^]*\[Descrever a violação,/],
    ['submissao', 'Carta_Submissao', />Título de ALFA<[^]*Prezado Comitê,[^]*registro, ciência e acompanhamento local[^]*\[Inserir o cronograma\]/]];
  casos.forEach(([modelo, arquivo, texto], i) => {
    assert.match(server.salvarRegulatorioCarta(carta(i + 1, { modelo })).message, /baixar o Word/);
    assert.equal(server.gerarRegulatorioCarta(id(i + 1)).fileName, arquivo + '_ALFA_' + (301 + i) + '-2026.docx');
    assert.match(estado.html, texto);
    assert.match(estado.html, />Ao<[^]*<w:b\/>[^>]*[^]*>Comitê de Ética em Pesquisa da Universidade de Caxias do Sul<[^]*>CEP\/UCS</);
    // O protocolo é menor que o texto, e o campo a completar já é justificado: o que for digitado nele também fica.
    assert.match(estado.html, /<w:sz w:val="17"\/><w:szCs w:val="17"\/><\/w:rPr><w:t xml:space="preserve">Protocolo IPS/);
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

const CARTAS = ['No.\tAno\tData\tDe\tPara\tProjeto\tAssunto\tProDoc\tOBS',
  '307\t2026\t01/12/2026\tIPS\tCEP-UCS\tALFA\tEmenda 2\tPD1\t',
  '308\t2026\t02/12/26\tIPS\tCEP-UCS\tBeta Dois\t"Desvio\ncom ""aspas"""\t\t',
  '309\t2026\t31/02/2026\tIPS\tCEP-UCS\tALFA\tEAG\t\t',
  '145\t2026\t01/06/2026\tIPS\tCEP-UCS\tALFA\tA\t\t', '145\t2026\t02/06/2026\tIPS\tCEP-UCS\tALFA\tB\t\t', ''].join('\r\n');

test('importação de cartas: simula sem gravar, importa só as novas e não altera divergentes', () => {
  const { server, ss, painel } = setup();
  const simulacao = plain(server.simularRegulatorioImportacao({ tipo: 'cartas', texto: CARTAS }));
  assert.equal(ss.getSheetByName('Regulatorio_Cartas'), null);
  assert.deepEqual(simulacao.resumo, { nova: 2, existe: 0, diverge: 0, repetida: 2, invalida: 1, sem_vinculo: 0 });
  assert.equal(simulacao.itens[1].assunto, 'Desvio com "aspas"');
  assert.deepEqual(simulacao.semVinculo, [{ texto: 'Beta Dois', linhas: 1 }]);
  const payload = { tipo: 'cartas', texto: CARTAS, vinculos: [{ texto: 'Beta Dois', projetoId: 'P2' }], novasEsperadas: 2 };
  assert.throws(() => server.confirmarRegulatorioImportacao(Object.assign({}, payload, { novasEsperadas: 3 })), /mudaram desde a simulação/);
  assert.throws(() => server.confirmarRegulatorioImportacao(Object.assign({}, payload, { vinculos: [{ texto: 'ALFA', projetoId: 'P2' }] })), /já identifica outro/);
  assert.equal(server.confirmarRegulatorioImportacao(payload).importadas, 2);
  let dados = painel();
  assert.deepEqual(dados.cartas.map((c) => [c.numero, c.projetoId, c.enviadaEm, c.origem]), [['307', 'P1', '', 'importada'], ['308', 'P2', '', 'importada']]);
  assert.deepEqual(dados.tarefas, [], 'carta importada não vira cobrança de envio');
  assert.deepEqual([dados.estudos[0].id, dados.estudos[0].apelidos, dados.estudos[0].prazoRelatorio.situacao], ['P2', ['Beta Dois'], 'incompleta']);
  assert.equal(server.salvarRegulatorioCarta({ id: id(9), versao: '', data: HOJE, para: 'CEP', assunto: 'x' }).numero, '309');
  const outra = plain(server.simularRegulatorioImportacao({ tipo: 'cartas', texto: CARTAS.replace('Emenda 2', 'Emenda 3') }));
  assert.deepEqual(outra.itens.slice(0, 2).map((i) => i.situacao), ['diverge', 'existe']);
  assert.throws(() => server.confirmarRegulatorioImportacao({ tipo: 'cartas', texto: CARTAS, novasEsperadas: 0 }), /Não há linhas novas/);
});

test('importação de CAAE: só preenche o que falta', () => {
  const { server, painel } = comFicha();
  const texto = ['APELIDO\tCAAE', 'ALFA\t99999999.9.0000.9999', 'BETA\t22222222.2.0000.2222', 'Nada\t33333333.3.0000.3333', 'GAMA\t123'].join('\n');
  const simulacao = plain(server.simularRegulatorioImportacao({ tipo: 'estudos', texto }));
  assert.deepEqual(simulacao.itens.map((i) => i.situacao), ['diverge', 'nova', 'sem_vinculo', 'invalida']);
  server.confirmarRegulatorioImportacao({ tipo: 'estudos', texto, novasEsperadas: 1 });
  assert.deepEqual(painel().estudos.map((e) => [e.id, e.caae]), [['P1', '12345678.9.0000.1234'], ['P2', '22222222.2.0000.2222']]);
});

const EMENDAS = ['CAEE\tTítulo\tApelido\tTipo\tSubmissão\tSituação\tAprovação',
  'x\tT\tALFA\tPACOTE INICIAL\t10/01/2026\tAprovado\t26/01/2026',
  'x\tT\tALFA\tEmenda 1\t10/05/2026\taprovado\t20/05/2026',
  'x\tT\tALFA\tEmenda 2\t04/12/2026\tEm apreciação ética\t04/12/2026',
  'x\tT\tALFA\tEmenda 3\t03/03/2025\tAprovado\t16/04/2026',
  'x\tT\tALFA\tEmenda 4\t03/03/2026\tAprovado\t01/03/2026',
  'x\tT\tALFA\tEmenda 5\t03/03/2027\tAprovado\t',
  'x\tT\tALFA\tEmenda 6\t03/03/2026\tAprovado\tver parecer',
  'x\tT\tOutro\tEmenda 1\t03/03/2026\tAprovado\t04/03/2026',
  '#N/A\t#N/A\t\t\t\t\t'].join('\n');

test('importação de emendas: pacote inicial vai para a ficha e nada é presumido', () => {
  const { server, painel } = setup();
  const simulacao = plain(server.simularRegulatorioImportacao({ tipo: 'emendas', texto: EMENDAS }));
  assert.deepEqual(simulacao.itens.map((i) => i.situacao), ['nova', 'nova', 'nova', 'invalida', 'invalida', 'invalida', 'invalida', 'sem_vinculo']);
  assert.match(simulacao.itens[2].avisos[0], /aprovação ignorada/);
  assert.deepEqual(simulacao.itens.slice(3, 7).map((i) => /pacote inicial|anterior à submissão|futura|sem data/.exec(i.motivo)[0]), ['pacote inicial', 'anterior à submissão', 'futura', 'sem data']);
  server.confirmarRegulatorioImportacao({ tipo: 'emendas', texto: EMENDAS, novasEsperadas: 3 });
  let dados = painel();
  assert.deepEqual([dados.estudos[0].dataSubmissao, dados.estudos[0].dataAprovacao, dados.estudos[0].basePrimeiroRelatorio], ['2026-01-10', '2026-01-26', '']);
  assert.deepEqual(dados.emendas.map((e) => [e.titulo, e.etapa.etapa, e.etapa.rotulo, e.etapa.vigenteDesde, e.treinamentoEm]),
    [['Emenda 1', 'concluida', 'Manifestação arquivada', '', ''], ['Emenda 2', 'submetida', 'Submetida', '', '']]);
  assert.deepEqual(dados.tarefas.map((t) => [t.tipo, t.detalhe]), [['emenda', 'Emenda 2']]);
  // Importar de novo não duplica; data corrigida na planilha aparece como divergência.
  assert.throws(() => server.confirmarRegulatorioImportacao({ tipo: 'emendas', texto: EMENDAS, novasEsperadas: 0 }), /Não há linhas novas/);
  const outra = plain(server.simularRegulatorioImportacao({ tipo: 'emendas', texto: EMENDAS.replace('10/05/2026', '11/05/2026') }));
  assert.deepEqual(outra.itens.slice(0, 3).map((i) => i.situacao), ['existe', 'diverge', 'existe']);
  // A importada aceita edição sem treinamento; com ele, a vigência volta a ser calculada.
  const emenda = dados.emendas[1];
  server.salvarRegulatorioEmenda({ id: emenda.id, versao: '1', manifestacaoTipo: 'ciencia', manifestacaoEm: HOJE });
  server.salvarRegulatorioEmenda({ id: emenda.id, versao: '2', treinamentoEm: '2026-12-01' });
  assert.equal(painel().emendas[1].etapa.vigenteDesde, '2026-12-04');
});

test('importação de prazos: última data é o próximo relatório e as anteriores são envios', () => {
  const { server, painel } = setup();
  const simular = (texto) => plain(server.simularRegulatorioImportacao({ tipo: 'prazos', texto })).itens;
  const linha = (...colunas) => colunas.join('\t');
  assert.match(simular(linha('ALFA', '26/07/2026'))[0].motivo, /pacote inicial/);
  server.confirmarRegulatorioImportacao({ tipo: 'emendas', texto: EMENDAS, novasEsperadas: 3 });
  // 26/01/2026 + 6 ou + 12 meses: o adiamento vira periodicidade de 12 meses.
  assert.deepEqual([simular(linha('ALFA', '26/07/2026'))[0].periodicidade, simular(linha('ALFA', '26/01/2027'))[0].periodicidade], ['6', '12']);
  assert.equal(simular(linha('ALFA', '10/07/2026'))[0].base, 'submissao');
  assert.match(simular(linha('ALFA', '26/10/2026'))[0].motivo, /nem a 12 meses/);
  assert.match(simular(linha('BETA', '19/10/2026', '19/04/2026'))[0].motivo, /não é posterior/);
  assert.match(simular(linha('BETA', '19/10/2026', '19/12/2026'))[0].motivo, /do último envio/);
  assert.match(simular(linha('BETA', 'XXXXX'))[0].motivo, /não reconhecida/);
  assert.match(simular(linha('GAMA', '19/10/2026', '19/04/2027'))[0].motivo, /não está ativo/);
  assert.equal(simular([linha('BETA', '19/10/2026', '19/04/2027'), linha('BETA', '19/10/2026', '19/04/2027')].join('\n'))[1].situacao, 'repetida');

  const texto = ['Relatórios', linha('Estudo', '1º relatório'), linha('ALFA', '26/01/2027'), linha('BETA', '20/04/2026', '24/10/2026', '20/04/2027', ''), '',
    'Vermelho=próximo rel', linha('ENCERRADOS', 'Data'), linha('GAMA', '01/01/2020')].join('\n');
  const itens = simular(texto);
  assert.deepEqual(itens.map((i) => [i.estudoTexto, i.situacao]), [['ALFA', 'nova'], ['BETA', 'nova']]);
  assert.ok(itens[1].avisos.includes('No app, a data calculada será 24/04/2027'));
  server.confirmarRegulatorioImportacao({ tipo: 'prazos', texto, novasEsperadas: 2 });
  const dados = painel();
  assert.deepEqual(dados.estudos.map((e) => [e.id, e.periodicidade, e.basePrimeiroRelatorio, e.prazoRelatorio.prazo]), [['P1', '12', 'aprovacao', '2027-01-31'], ['P2', '6', '', '2027-04-30']]);
  assert.deepEqual(dados.relatorios.map((r) => [r.projetoId, r.enviadoEm, r.situacao, r.origem, r.totais]), [['P2', '2026-04-20', 'enviado', 'historico', {}], ['P2', '2026-10-24', 'enviado', 'historico', {}]]);
  assert.deepEqual(simular(texto).map((i) => i.situacao), ['existe', 'existe']);
  assert.equal(simular(linha('BETA', '20/04/2026', '20/10/2026'))[0].situacao, 'diverge');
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
  const cartas = '35\t2026\t04/02/2026\tIPS\tCEP\tSUB 001\tPacote inicial\r\n36\t2026\t04/02/2026\tIPS\tCEP\tSUB002\tPacote inicial';
  server.confirmarRegulatorioImportacao({ tipo: 'cartas', texto: cartas, novasEsperadas: 2 });
  const novo = (n, nome, extra) => Object.assign({ id: id(n), versao: '', principalId: 'P1', subestudo: nome }, extra);
  assert.throws(() => server.salvarRegulatorioEstudo(novo(1, ' ')), /nome do subestudo/);
  assert.throws(() => server.salvarRegulatorioEstudo(novo(1, 'BET-002')), /já identifica outro/);
  assert.throws(() => server.salvarRegulatorioEstudo(novo(1, 'SUB001', { principalId: 'P9' })), /Cadastro de Projetos/);
  assert.equal(ss.getSheetByName('Regulatorio_Estudos'), null);

  assert.match(server.salvarRegulatorioEstudo(novo(1, 'SUB001', { caae: '12345678900001234' })).message, /ALFA · SUB001 salva\. 1 carta vinculada/);
  assert.match(server.salvarRegulatorioEstudo(novo(1, 'SUB001')).message, /já registrado/);
  assert.throws(() => server.salvarRegulatorioEstudo(novo(2, 'sub-001')), /já identifica outro/);
  assert.throws(() => server.salvarRegulatorioEstudo(novo(2, 'SUB002', { caae: '12345678900001234' })), /CAAE já está/);
  assert.throws(() => server.salvarRegulatorioEstudo(novo(3, 'SUB003', { principalId: id(1) })), /Cadastro de Projetos/, 'sem subestudo de subestudo');
  server.salvarRegulatorioEstudo(novo(2, 'SUB002', { titulo: 'Título próprio' }));
  assert.ok(estado.mudancas.some((m) => m.note === 'Vínculo com o subestudo'));
  assert.deepEqual(painel().cartas.map((c) => c.projetoId), [id(1), id(2)]);
  assert.equal(server.simularRegulatorioImportacao({ tipo: 'cartas', texto: cartas }).resumo.existe, 2);
  assert.deepEqual(painel().projetos.filter((p) => p.principalId).map((p) => [p.id, p.nome, p.investigador, p.titulo, p.ativo]), [
    [id(1), 'ALFA · SUB001', 'Dra. Fictícia', 'Título de ALFA\nSubestudo: SUB001', true], [id(2), 'ALFA · SUB002', 'Dra. Fictícia', 'Título próprio', true]]);

  const importar = (tipo, texto, novas) => server.confirmarRegulatorioImportacao({ tipo, texto, novasEsperadas: novas });
  importar('estudos', 'SUB002\t22345678900001234', 1);
  importar('emendas', ['SUB001', 'SUB002'].map((n) => '\tt\t' + n + '\tPACOTE INICIAL\t15/04/26\tAprovado\t23/06/26\r\n\tt\t' + n + '\tEmenda 1\t12/08/26\tAprovado\t26/08/26').join('\r\n'), 4);
  importar('prazos', 'SUB001\t23/12/26\r\nSUB002\t19/10/26\t19/04/27', 2);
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
