'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { runFiles, readProjectFile } = require('./helpers/load-app-script');
const { FakeSheet, FakeSpreadsheet } = require('./helpers/fake-spreadsheet');
const plain = value => JSON.parse(JSON.stringify(value));

function fixture() {
  const headers = ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto', 'Braço', 'Última visita', 'Status', 'Telefone', 'CPF', 'Obs',
    'Rua', 'Número', 'Cidade', 'UF', 'CEP', 'Banco', 'Tipo Conta', 'Agência', 'Conta Corrente', 'Titular da Conta', 'CPF do titular', 'ID Pessoa', 'Acompanhantes JSON'];
  const row = ['1', 'Pessoa', '', '40', 'PT', 'Aurora', 'A', '', 'Ativo', '54999999999', '12345678909', 'Observação',
    'Rua preservada', '20', 'Caxias', 'RS', '95000000', 'Banco preservado', 'Corrente', '001', '1234', 'Pessoa', '12345678909', 'PES-1',
    JSON.stringify([{ id: 'AC-1', nome: 'Acompanhante', telefone: '54999999999' }])];
  const sheet = new FakeSheet('Participantes', [headers, row]);
  sheet.getSheetId = () => 1;
  const book = new FakeSpreadsheet({ Participantes: sheet });
  let tzCalls = 0;
  const server = runFiles(['CadastroRules.gs', 'WebApp.gs'], { Date,
    Session: { getScriptTimeZone: () => { tzCalls++; return 'America/Sao_Paulo'; } },
    Logger: { log() {} }
  });
  server.codexAssertCanRead_ = () => ({ ok: true });
  server.codexAuthorizeWebAppRequest_ = () => ({ ok: true });
  server.getCodexSpreadsheet_ = () => book;
  server.getUltimasVisitasParticipantesAgendaMap_ = () => ({ 'cadastro:1': { visita: 'V1', data: '02/10/2026' } });
  server.getParticipanteFormConfig = () => ({});
  server.getProjetosParticipantesOptions_ = () => [];
  return { server, sheet, row, tzCalls: () => tzCalls };
}

test('bootstrap de participantes preserva tabela e busca, omite detalhes e mantém RPC legada completa', t => {
  const f = fixture();
  const full = plain(f.server.getParticipantes());
  const beforeTz = f.tzCalls();
  // A lista não deve sequer interpretar o JSON dos acompanhantes.
  const parseCompanions = f.server.participanteLerAcompanhantes_;
  f.server.participanteLerAcompanhantes_ = () => { throw new Error('Detalhe fora da listagem'); };
  const slim = plain(f.server.getCadastrosBootstrapData('participantes').data);
  assert.equal(f.tzCalls() - beforeTz, 1);
  const fields = ['id', 'idPessoa', 'nome', 'idParticipante', 'dataNascimento', 'sexoNascimento', 'idade', 'cpf', 'projeto', 'braco', 'status', 'telefone', 'observacoes', 'ultimaVisita', 'ultimaVisitaData',
    // O contato de emergência aparece na persiana da listagem.
    'contatoEmergenciaNome', 'contatoEmergenciaGrau', 'contatoEmergenciaTelefone'];
  assert.deepEqual(Object.keys(slim[0]).sort(), fields.sort());
  fields.forEach(key => assert.equal(slim[0][key], full[0][key], key));
  f.server.participanteLerAcompanhantes_ = parseCompanions;
  const detail = plain(f.server.getParticipanteDetalhes('1'));
  assert.equal(detail.rua, full[0].rua);
  assert.equal(detail.banco, full[0].banco);
  assert.equal(detail.contaCorrente, full[0].contaCorrente);
  assert.deepEqual(detail.acompanhantes, full[0].acompanhantes);
  assert.equal(f.sheet.writes, 0);
  const before = Buffer.byteLength(JSON.stringify(full)), after = Buffer.byteLength(JSON.stringify(slim));
  assert.ok(after < before);
  t.diagnostic(`Mesmo cadastro sintético: ${before} -> ${after} bytes na listagem.`);
});

test('detalhe autoriza antes da leitura e rejeita ID ausente, inexistente, duplicado ou linha reordenada', () => {
  const f = fixture();
  f.server.codexAssertCanRead_ = () => { throw new Error('NEGADO'); };
  f.server.getCodexSpreadsheet_ = () => { throw new Error('Leitura proibida'); };
  assert.throws(() => f.server.getParticipanteDetalhes('1'), /NEGADO/);
  const g = fixture();
  assert.throws(() => g.server.getParticipanteDetalhes(''), /Informe/);
  assert.throws(() => g.server.getParticipanteDetalhes('OUTRO'), /não encontrado/);
  g.sheet.rows.push(g.row.slice());
  assert.throws(() => g.server.getParticipanteDetalhes('1'), /duplicado/);
  g.sheet.rows.pop();
  const getRange = g.sheet.getRange.bind(g.sheet);
  g.sheet.getRange = (...args) => {
    if (args[0] === 2 && args[3] > 1) g.sheet.rows[1][0] = 'OUTRO';
    return getRange(...args);
  };
  assert.throws(() => g.server.getParticipanteDetalhes('1'), /mudou durante/);
  assert.equal(g.sheet.writes, 0);
});

function clientFixture() {
  const requests = [], rendered = [], disabled = [];
  const modal = { dataset: {}, setAttribute() {}, classList: { remove() {} } };
  const status = { textContent: '', appendChild(el) { this.retry = el; } };
  const aviso = { hidden: true };
  const fields = { ptCarregandoAviso: aviso, modalParticipante: modal, modalPartTitle: {}, statusPart: status, editPartId: { value: '1' } };
  const c = vm.createContext({
    _participanteDetalhesConsulta: null, _participanteDetalhesPendente: false, _participanteEdicaoAtual: null,
    document: { getElementById: id => fields[id], createElement: () => ({}) },
    appServerRun: opts => requests.push(opts), appErrorMessage: e => e.message, snackErro() {},
    participanteBloquearDetalhes_: busy => disabled.push(busy),
    abrirFormPartPreenchido_: p => rendered.push(p), appConfirmNavigationIfDirty: () => true,
    appClearUnsavedChanges() {}, participacoesDaPessoa_: p => [p], participanteAtualizarReciboPendencias_() {},
    normSelectValue: value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(),
    prepararNovaParticipacaoPessoa_: p => { c.newParticipation = p; }
  });
  const source = readProjectFile('IndexCoreScripts.html');
  for (const name of ['participantePodeNovaParticipacao_', 'participanteAvisoCarregando_', 'abrirFormPart', 'abrirNovaParticipacaoPessoa', 'salvarPartApp', 'fecharOverlay']) {
    const match = source.match(new RegExp('function ' + name + '\\([^]*?\\n\\}'));
    assert.ok(match, name);
    vm.runInContext(match[0], c);
  }
  return { c, requests, rendered, disabled, fields, status, aviso };
}

test('edição só aplica detalhe atual; trocar, fechar ou abrir novo descarta respostas anteriores', () => {
  const { c, requests, rendered } = clientFixture();
  c.abrirFormPart({ id: '1' });
  c.abrirFormPart({ id: '2' });
  requests[0].onSuccess({ id: '1', banco: 'Obsoleto' });
  requests[0].onFailure(new Error('Obsoleto'));
  assert.equal(rendered.some(item => item && item.banco === 'Obsoleto'), false);
  requests[1].onSuccess({ id: '2', banco: 'Atual' });
  assert.equal(c._participanteEdicaoAtual.banco, 'Atual');
  c.abrirFormPart({ id: '1' });
  c.fecharOverlay('modalParticipante');
  requests[3].onSuccess({ id: '1', banco: 'Fechado' });
  c.abrirFormPart({ id: '1' });
  c.abrirFormPart(null);
  requests[4].onSuccess({ id: '1', banco: 'Substituído' });
  assert.equal(c._participanteEdicaoAtual, null);
  assert.deepEqual(rendered.filter(item => item && item.banco).map(item => item.banco), ['Atual']);
});

test('falha ou ID divergente bloqueia salvar e oferece retry; nova participação usa o detalhe completo', () => {
  const { c, requests, status, fields, aviso } = clientFixture();
  c.abrirFormPart({ id: '1' });
  assert.equal(aviso.hidden, false);
  requests[0].onSuccess({ id: '2', banco: 'Outro' });
  assert.equal(aviso.hidden, true);
  assert.equal(c._participanteDetalhesPendente, true);
  assert.equal(c._participanteEdicaoAtual, null);
  c.salvarPartApp(); // Deve retornar antes de acessar campos vazios ou enviar mutação.
  assert.equal(requests.length, 1);
  status.retry.onclick();
  const detail = { id: '1', status: 'Descontinuado', banco: 'Banco', rua: 'Rua', idPessoa: 'PES-1', acompanhantes: [{ id: 'AC-1' }] };
  requests[1].onSuccess(detail);
  fields.editPartId.value = '1';
  c.abrirNovaParticipacaoPessoa();
  assert.equal(c.newParticipation, detail);
});

test('abertura exibe os dados da listagem com aviso de carregando e lê o histórico à parte', () => {
  const { c, requests, rendered, aviso } = clientFixture();
  const lista = { id: '1', nome: 'Maria' };
  c.abrirFormPart(lista);
  assert.equal(rendered[0], lista);
  assert.equal(aviso.hidden, false);
  assert.equal(requests[0].method, 'getParticipanteDetalhes');
  const detail = { id: '1', banco: 'Banco' };
  requests[0].onSuccess(detail);
  assert.equal(aviso.hidden, true);
  assert.equal(detail.historicoPendente, true);
  assert.equal(requests[1].method, 'getParticipanteHistoricoCadastro');
});

test('histórico lido à parte: RPC autoriza antes de ler e exige ID', () => {
  const f = fixture();
  const calls = [];
  f.server.participanteHistoricoCadastro_ = id => { calls.push(id); return { cadastro: null }; };
  assert.deepEqual(plain(f.server.getParticipanteHistoricoCadastro('1')), { cadastro: null });
  assert.deepEqual(calls, ['1']);
  assert.throws(() => f.server.getParticipanteHistoricoCadastro(''), /Informe/);
  assert.equal(f.server.getParticipanteDetalhes('1').historicoCadastro, undefined);
  f.server.codexAssertCanRead_ = () => { throw new Error('NEGADO'); };
  assert.throws(() => f.server.getParticipanteHistoricoCadastro('1'), /NEGADO/);
});


test('sexo no nascimento chega à listagem, detalhe e Agenda sem migrar o schema nas leituras', () => {
  const f = fixture();
  assert.equal(f.server.getParticipantes()[0].sexoNascimento, '');
  assert.equal(f.sheet.writes, 0);
  f.sheet.rows[0].push('Sexo no nascimento');
  f.sheet.rows[1].push('Feminino');
  f.server.getCodexSheetDataByName_ = () => f.sheet.rows;
  f.server.SpreadsheetApp = { getActiveSpreadsheet: () => new FakeSpreadsheet({ Participantes:f.sheet }) };
  f.server.getSheetByPossibleNames_ = () => f.sheet;
  f.server.formatarDataSafe = () => '';
  f.server.getUltimaVisitaParticipanteAgenda_ = () => ({});
  assert.equal(f.server.getParticipantesListagem_()[0].sexoNascimento, 'Feminino');
  assert.equal(f.server.getParticipanteDetalhes('1').sexoNascimento, 'Feminino');
  assert.equal(f.server.agendaParticipantesFormulario_({}, true)[0].sexoNascimento, 'Feminino');
  assert.equal(f.server.getInfoParticipante({ idCadastro:'1' }).sexoNascimento, 'Feminino');
  assert.equal(f.sheet.writes, 0);
});

test('participações da pessoa no modal: outras abrem na mesma tela, com confirmação se houver alteração', () => {
  const source = readProjectFile('IndexCoreScripts.html');
  const els = {};
  ['ptParticipacoesSection', 'ptParticipacoesList', 'btnNovaParticipacaoPessoa', 'ptParticipacoesHint'].forEach(id => { els[id] = { style: {}, innerHTML: '', textContent: '' }; });
  const abertos = [];
  const pendentes = [];
  let dirty = false;
  const lista = [
    { id: '1', idPessoa: 'PES-C', projeto: 'SUNSCAPE-1', status: 'Concluído', idParticipante: '076000325001' },
    { id: '2', idPessoa: 'PES-C', projeto: 'SUNSCAPE-2', status: 'Ativo', idParticipante: '076000335001' }
  ];
  const c = vm.createContext({
    _participantes: lista,
    document: { getElementById: id => els[id] },
    esc: v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    chipStatus: s => '<span>' + s + '</span>',
    normSelectValue: value => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim(),
    participacoesDaPessoa_: () => lista,
    abrirFormPart: p => abertos.push(p.id),
    appClearUnsavedChanges() { dirty = false; },
    appConfirmNavigationIfDirty: (scope, onConfirm) => { if (!dirty) return true; pendentes.push(onConfirm); return false; },
    snackErro() {}
  });
  for (const name of ['participantePodeNovaParticipacao_', 'renderParticipacoesPessoa_', 'abrirOutraParticipacaoPessoa_']) {
    const match = source.match(new RegExp('function ' + name + '\\([^]*?\\n\\}'));
    assert.ok(match, name);
    vm.runInContext(match[0], c);
  }
  const list = els.ptParticipacoesList;

  c.renderParticipacoesPessoa_(lista[0], false);
  assert.equal((list.innerHTML.match(/data-participacao-id=/g) || []).length, 1);
  assert.match(list.innerHTML, /data-participacao-id="2"/);
  assert.doesNotMatch(list.innerHTML, /data-participacao-id="1"/);

  const row = id => ({ getAttribute: () => id });
  list.onclick({ target: { closest: () => row('2') } });
  assert.deepEqual(abertos, ['2']);

  dirty = true;
  list.onkeydown({ key: 'Enter', preventDefault() {}, target: { closest: () => row('2') } });
  assert.deepEqual(abertos, ['2']);
  pendentes[0]();
  assert.deepEqual(abertos, ['2', '2']);

  c.renderParticipacoesPessoa_(lista[0], true);
  assert.doesNotMatch(list.innerHTML, /data-participacao-id=/);
});
