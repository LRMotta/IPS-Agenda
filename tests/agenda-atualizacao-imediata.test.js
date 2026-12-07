'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readProjectFile } = require('./helpers/load-app-script');

const plain = (value) => JSON.parse(JSON.stringify(value));
const ids = (rows) => plain(rows).map((r) => r.id);
const RANGE = { inicio: '2026-12-01', fim: '2026-12-22' };

function evento(id, dataIso, extra) {
  return Object.assign({
    id, rowIndex: 2, dataIso, hora: '09:00', tipo: 'Visita', status: 'Agendado', participante: 'Pessoa ' + id,
    projeto: 'Estudo A', participanteCadastroId: 'P-' + id, idParticipante: '00' + id, braco: 'Braço 1',
  }, extra);
}

function client({ windowed = false, eventos = [evento('A', '2026-12-08'), evento('B', '2026-12-09')] } = {}) {
  const calls = [], snacks = [], nodes = {};
  function runner(success, failure) {
    return new Proxy({}, { get(_target, method) {
      if (method === 'withSuccessHandler') return (callback) => runner(callback, failure);
      if (method === 'withFailureHandler') return (callback) => runner(success, callback);
      return (...args) => calls.push({ method, args, success, failure });
    } });
  }
  const c = vm.createContext({
    console: { info() {}, warn() {} }, window: {},
    document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], getElementById: (id) => nodes[id] || null },
    CodexMatBioTypes: { list: () => [] }, google: { script: { run: runner() } },
    esc: (value) => String(value ?? ''), codexNormText: (value) => String(value ?? '').toLowerCase(),
    appErrorMessage: (e) => e.message, snack: (m) => snacks.push(m), snackErro: (m) => snacks.push(m),
    setInterval: () => 1, clearInterval() {}, setTimeout: () => 1, clearTimeout() {},
  });
  vm.runInContext(readProjectFile('IndexAgendaScripts.html').replace(/^\s*<script>\s*/i, '').replace(/\s*<\/script>\s*$/i, ''), c);
  let renders = 0;
  c.renderAgendaOperacional = () => { renders++; };
  c.agendaMatBioUpdateAllCopyOptions = c.agendaUpdatePeriod = () => {};
  if (windowed) c.agendaWindowedLoadingAtivo_ = () => true;
  if (eventos) c.agendaAplicarEventos_(eventos, 'window', RANGE, false);
  return { c, calls, snacks, nodes, renders: () => renders };
}

test('registro salvo aparece antes da recarga e em ordem de data e hora', () => {
  const f = client();
  f.c.agendaMostrarSalvosERecarregar_([evento('A', '2026-12-10', { status: 'Cancelado' })]);
  assert.deepEqual(ids(f.c._agendaEventos), ['B', 'A']);
  assert.equal(f.c._agendaEventos[1].status, 'Cancelado');
  assert.equal(f.c.agendaFindEventoLocal_('A').dataIso, '2026-12-10');
  assert.equal(f.renders(), 1);
  assert.equal(f.calls.length, 1, 'a recarga de confirmação continua');
});

test('data fora da janela carregada retira o agendamento da lista, com fim exclusivo', () => {
  for (const data of ['2026-12-22', '2026-11-30', '2027-01-15']) {
    const f = client();
    f.c.agendaAplicarEventosSalvos_([evento('A', data)]);
    assert.deepEqual(ids(f.c._agendaEventos), ['B'], data);
  }
});

test('carga iniciada antes da gravação não repõe o dado antigo; a recarga confirma', () => {
  const f = client();
  f.c.carregarAgendaEventos(true, null, { silent: true });
  f.c.agendaMostrarSalvosERecarregar_([evento('A', '2026-12-08', { status: 'Realizado' })]);
  f.calls[0].success([evento('A', '2026-12-08')]);
  assert.equal(f.c.agendaFindEventoLocal_('A').status, 'Realizado');
  f.calls[1].success([evento('A', '2026-12-08', { status: 'Realizado', obs: 'servidor' }), evento('B', '2026-12-09')]);
  assert.equal(f.c.agendaFindEventoLocal_('A').obs, 'servidor');
});

test('falha da recarga mantém na tela o que foi salvo', () => {
  const f = client();
  f.nodes.agendaViewLista = { innerHTML: 'lista' };
  f.c.agendaMostrarSalvosERecarregar_([evento('A', '2026-12-08', { status: 'Realizado' })]);
  f.calls[0].failure(new Error('Indisponível'));
  assert.equal(f.nodes.agendaViewLista.innerHTML, 'lista');
  assert.equal(f.c.agendaFindEventoLocal_('A').status, 'Realizado');
});

test('na carga por janela a recarga é forçada', () => {
  const f = client({ windowed: true });
  f.c.agendaMostrarSalvosERecarregar_([evento('A', '2026-12-08')]);
  assert.equal(f.calls[0].method, 'getAgendaBootstrap');
  assert.equal(f.calls[0].args[2], true);
});

test('campos do cadastro só são aproveitados quando o participante é o mesmo', () => {
  const f = client();
  f.c.agendaAplicarEventosSalvos_([evento('A', '2026-12-08', { braco: '', idParticipante: '' })]);
  assert.equal(f.c.agendaFindEventoLocal_('A').braco, 'Braço 1');
  assert.equal(f.c.agendaFindEventoLocal_('A').idParticipante, '00A');
  f.c.agendaAplicarEventosSalvos_([evento('A', '2026-12-08', { participante: 'Outra', participanteCadastroId: 'P-X', braco: '', idParticipante: '' })]);
  assert.equal(f.c.agendaFindEventoLocal_('A').braco, '');
  assert.equal(f.c.agendaFindEventoLocal_('A').idParticipante, '');
});

test('sem registro na resposta ou com a Agenda ainda não carregada, só recarrega', () => {
  const f = client();
  f.c.agendaMostrarSalvosERecarregar_([undefined]);
  assert.equal(f.renders(), 0);
  assert.equal(f.calls.length, 1);
  const vazia = client({ eventos: null });
  vazia.c.agendaMostrarSalvosERecarregar_([evento('A', '2026-12-08')]);
  assert.deepEqual(ids(vazia.c._agendaEventos), []);
  assert.equal(vazia.renders(), 0);
  assert.equal(vazia.calls.length, 1);
});

test('resultado da busca é atualizado; mudança de data refaz a busca', () => {
  const f = client();
  f.nodes.agendaBusca = { value: 'pessoa' };
  f.c._agendaHistoricoQuery = 'pessoa';
  f.c.agendaHistoricoAplicarSecao_('proximos', { items: [evento('A', '2026-12-08')] }, false);
  f.c.agendaHistoricoAtualizarEventos_();
  f.c.agendaAplicarEventosSalvos_([evento('A', '2026-12-08', { status: 'Cancelado' })]);
  assert.equal(f.c._agendaHistoricoEventos[0].status, 'Cancelado');
  assert.equal(f.calls.length, 0);
  f.c.agendaAplicarEventosSalvos_([evento('A', '2026-12-15')]);
  assert.equal(f.calls[0].method, 'pesquisarAgendaHistorico');
});

test('cancelar pela lista avisa e mostra Cancelado na hora', () => {
  const f = client();
  f.c.AgendaRules = { isOperationalPeriod: () => false };
  f.c.abrirConfirmacaoDestrutiva = (o) => o.onConfirm();
  f.c.abrirAgendaCancelamentoMotivo = (o) => o.onConfirm({ categoria: 'Participante', motivo: 'Desistência' });
  f.c.cancelarAgendaEvento('A');
  assert.equal(f.c.agendaFindEventoLocal_('A').status, 'Agendado', 'nada muda antes da confirmação do servidor');
  f.calls[0].success({ ok: true, evento: evento('A', '2026-12-08', { status: 'Cancelado' }) });
  assert.equal(f.c.agendaFindEventoLocal_('A').status, 'Cancelado');
  assert.deepEqual(f.snacks, ['Agendamento cancelado.']);
});

test('vínculo de backup mostra origem e destino juntos', () => {
  const f = client();
  f.c.agendaMostrarSalvosERecarregar_([
    evento('A', '2026-12-08', { backup: { status: 'Adicionado' } }),
    evento('B', '2026-12-09', { courier1: { nome: 'MARKEN' } }),
  ]);
  assert.equal(f.c._agendaEventos[0].backup.status, 'Adicionado');
  assert.equal(f.c._agendaEventos[1].courier1.nome, 'MARKEN');
  assert.equal(f.renders(), 1);
});

function navegando() {
  const f = client();
  f.c.window.APP_BOOTSTRAP_DATA = { features: { agendaWindowedLoadingV2: true } };
  f.c.agendaFormularioEstaPronto_ = () => true;
  f.c.agendaRegistrarFallback_ = () => {};
  f.c._agendaWeekOffset = 0;
  f.c._agendaEventosRange = { inicio: '2000-01-01', fim: '2000-01-22' };
  f.c.agendaNavWeek(2);
  assert.equal(f.calls[0].method, 'getAgendaBootstrap');
  assert.equal(f.c._agendaWeekOffset, 0);
  f.calls[0].failure(new Error('Janela indisponível'));
  assert.equal(f.calls[1].method, 'getAgendaEventos');
  assert.equal(f.c._agendaNavPendente.offset, 2, 'a carga completa herda a troca de semana');
  return f;
}

test('troca de semana conclui pela carga completa quando a janela falha', () => {
  const f = navegando();
  f.c.agendaNavWeek(1);
  assert.equal(f.calls.length, 2, 'novo clique aproveita a carga completa em andamento');
  f.calls[1].success([evento('A', '2026-12-08')]);
  assert.equal(f.c._agendaWeekOffset, 3);
  assert.equal(f.c._agendaNavPendente, null);
});

test('troca de semana volta ao período anterior e avisa quando tudo falha', () => {
  const f = navegando();
  f.calls[1].failure(new Error('Indisponível'));
  assert.equal(f.c._agendaWeekOffset, 0);
  assert.equal(f.c._agendaNavPendente, null);
  assert.match(f.snacks.at(-1), /Não foi possível carregar a semana/);
  f.c.agendaNavWeek(2);
  assert.equal(f.calls[2].method, 'getAgendaEventos', 'semana não lida é pedida de novo, não exibida como livre');
});

test('falha da primeira carga mostra o erro nas duas visões até uma nova tentativa', () => {
  const f = client({ eventos: null });
  f.c.carregarAgendaEventos(true);
  assert.match(f.c.agendaPlaceholderCargaHtml_(), /Carregando agenda/);
  f.calls[0].failure(new Error('Sem conexão'));
  assert.match(f.c.agendaPlaceholderCargaHtml_(), /Sem conexão/);
  f.c.carregarAgendaEventos(true);
  assert.match(f.c.agendaPlaceholderCargaHtml_(), /Carregando agenda/);
  f.calls[1].success([]);
  assert.equal(f.c.agendaPlaceholderCargaHtml_(), '');
});
