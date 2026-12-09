'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readProjectFile } = require('./helpers/load-app-script');

const RPCS = ['getDashboardData', 'getDashboardAgendaData', 'getDashboardRegulatorioData', 'getDashboardEstoqueData'];

function fixture(opts = {}) {
  let now = 1000000;
  const requests = [], renders = [], errors = [], storage = {}, removed = [];
  const nodes = {};
  function node(id) {
    return nodes[id] = nodes[id] || { id, hidden: false, style: {}, textContent: '', tabIndex: -1, attrs: {},
      classList: { toggle(name, on) { this[name] = !!on; }, contains: () => true },
      setAttribute(key, value) { this.attrs[key] = value; }, getAttribute(key) { return this.attrs[key]; }, contains: () => false, focus() {} };
  }
  const sessionStorage = {
    getItem: key => (key in storage ? storage[key] : null),
    setItem: (key, value) => { storage[key] = value; },
    removeItem: key => { removed.push(key); delete storage[key]; }
  };
  const context = vm.createContext({
    Date: class extends Date { static now() { return now; } }, Math, JSON, Chart: function() {},
    window: { INDEX_ESTOQUE_CONGELADO: opts.congelado !== false, addEventListener() {}, sessionStorage },
    sessionStorage,
    document: { readyState: 'loading', hidden: false, addEventListener() {}, getElementById: node, querySelectorAll: () => [] },
    getCurrentPage: () => 'dashboard', esc: value => String(value)
  });
  function runner(success, failure) {
    const api = { withSuccessHandler: fn => runner(fn, failure), withFailureHandler: fn => runner(success, fn) };
    RPCS.forEach(method => { api[method] = request => requests.push({ method, request, success, failure }); });
    return api;
  }
  context.google = { script: { run: runner() } };
  vm.runInContext(readProjectFile('IndexDashboard.html').replace(/^\s*<script>/i, '').replace(/<\/script>\s*$/i, ''), context);
  context.renderDashboard = data => { renders.push({ aba: 'projetos', data }); return true; };
  ['Agenda:renderDashboardAgendaSecao_', 'Regulatorio:renderDashboardRegulatorio_', 'Estoque:renderDashboardEstoqueSecao_'].forEach(item => {
    const [aba, name] = item.split(':');
    context[name] = data => { renders.push({ aba: aba.toLowerCase(), data }); return true; };
  });
  context.mostrarErroDashboard = (error, aba) => errors.push({ error, aba });
  return { context, requests, renders, errors, storage, removed, node,
    methods: () => requests.map(r => r.method),
    advance(ms) { now += ms; } };
}

test('abertura consulta só Projetos e Participantes; Agenda e Regulatório só na primeira visita da aba', () => {
  const f = fixture();
  f.context.carregarDashboard(false);
  assert.deepEqual(f.methods(), ['getDashboardData']);
  f.requests[0].success({ id: 'projetos', projetos: [] });
  f.context.dashAtivarAba('agenda');
  assert.deepEqual(f.methods(), ['getDashboardData', 'getDashboardAgendaData']);
  assert.equal(f.node('dashPanel-agenda').hidden, false);
  assert.equal(f.node('dashPanel-projetos').hidden, true);
  assert.equal(f.node('dashTab-agenda').attrs['aria-selected'], 'true');
  assert.equal(f.node('dashTab-projetos').attrs['aria-selected'], 'false');
  assert.match(f.node('page-dashboard').attrs['data-print-title'], /Agenda e Transportes/);
  f.requests[1].success({ secao: 'agenda', secoes: { agenda: true }, agendaResumo: { totalAno: 3 } });
  assert.equal(f.renders.at(-1).aba, 'agenda');
  // Voltar à aba dentro do TTL não consulta de novo.
  f.context.dashAtivarAba('projetos');
  f.context.dashAtivarAba('agenda');
  assert.equal(f.requests.length, 2);
  f.context.dashAtivarAba('regulatorio');
  assert.deepEqual(f.methods().slice(2), ['getDashboardRegulatorioData']);
  f.requests[2].success({ secao: 'regulatorio', secoes: { regulatorio: true }, regulatorioResumo: { ok: true } });
  assert.equal(f.renders.at(-1).aba, 'regulatorio');
  // Cache de sessão por aba, com chave versionada.
  assert.ok(f.storage['codexDashboardData:agenda:v4']);
  assert.ok(f.storage['codexDashboardData:regulatorio:v4']);
  assert.equal(JSON.parse(f.storage['codexDashboardData:regulatorio:v4']).version, f.context.DASHBOARD_SESSION_CACHE_VERSION);
});

test('Estoque congelado: sem aba visível e sem consulta, mesmo se a aba for pedida', () => {
  const f = fixture();
  f.context.dashPrepararAbas_();
  assert.equal(f.node('dashTab-estoque').hidden, true);
  f.context.dashAtivarAba('estoque');
  assert.equal(f.context._dashAba, 'projetos');
  f.context.dashCarregarSecao_('estoque', true);
  f.context.dashTabsTecla({ key: 'End', preventDefault() {} });
  assert.equal(f.context._dashAba, 'regulatorio');
  assert.equal(f.methods().includes('getDashboardEstoqueData'), false);
  const ativo = fixture({ congelado: false });
  ativo.context.dashPrepararAbas_();
  assert.equal(ativo.node('dashTab-estoque').hidden, false);
  ativo.context.dashAtivarAba('estoque');
  assert.deepEqual(ativo.methods(), ['getDashboardEstoqueData']);
});

test('resposta de uma aba que chega depois da troca não altera a aba ativa e é desenhada ao voltar', () => {
  const f = fixture();
  f.context.dashAtivarAba('agenda');
  f.context.dashAtivarAba('regulatorio');
  assert.deepEqual(f.methods(), ['getDashboardAgendaData', 'getDashboardRegulatorioData']);
  f.requests[1].success({ secoes: { regulatorio: true }, regulatorioResumo: { ok: true } });
  f.requests[0].success({ secoes: { agenda: true }, agendaResumo: { totalAno: 7 } });
  assert.deepEqual(f.renders.map(r => r.aba), ['regulatorio']);
  assert.equal(f.context._dashAba, 'regulatorio');
  f.context.dashAtivarAba('agenda');
  assert.deepEqual(f.renders.map(r => r.aba), ['regulatorio', 'agenda']);
  assert.equal(f.renders.at(-1).data.agendaResumo.totalAno, 7);
  assert.equal(f.requests.length, 2);
});

test('Atualizar dados recarrega a aba ativa, descarta resposta antiga das outras e as invalida', () => {
  const f = fixture();
  f.context.carregarDashboard(false);
  f.requests[0].success({ projetos: [] });
  f.context.dashAtivarAba('regulatorio');
  f.requests[1].success({ secoes: { regulatorio: true }, regulatorioResumo: { ok: true } });
  f.context.dashAtivarAba('agenda');
  assert.deepEqual(f.methods(), ['getDashboardData', 'getDashboardRegulatorioData', 'getDashboardAgendaData']);
  f.requests[2].success({ secoes: { agenda: true }, agendaResumo: {} });
  // Regulatório volta a carregar (pedido B) e, durante a consulta, o usuário atualiza a Agenda.
  f.advance(f.context.DASHBOARD_SESSION_CACHE_TTL_MS + 1);
  f.context.dashAtivarAba('regulatorio');
  assert.equal(f.methods().at(-1), 'getDashboardRegulatorioData');
  const pedidoAntigo = f.requests.at(-1);
  // Agenda vencida: a volta à aba já revalida em segundo plano.
  f.context.dashAtivarAba('agenda');
  const revalidacao = f.requests.at(-1);
  assert.equal(revalidacao.method, 'getDashboardAgendaData');
  const antes = f.requests.length;
  f.context.dashAtualizarDados();
  // Sem consulta concorrente: a atualização espera a revalidação em curso e descarta a resposta dela.
  assert.equal(f.requests.length, antes);
  assert.ok(f.removed.includes('codexDashboardData:projetos:v4'));
  assert.ok(f.removed.includes('codexDashboardData:regulatorio:v4'));
  const rendersAntes = f.renders.length;
  pedidoAntigo.success({ secoes: { regulatorio: true }, regulatorioResumo: { ok: 'antigo' } });
  assert.equal(f.renders.length, rendersAntes);
  assert.equal(f.storage['codexDashboardData:regulatorio:v4'], undefined);
  revalidacao.success({ secoes: { agenda: true }, agendaResumo: { totalAno: 'antigo' } });
  assert.equal(f.renders.length, rendersAntes);
  assert.deepEqual(f.methods().slice(antes), ['getDashboardAgendaData']);
  f.requests.at(-1).success({ secoes: { agenda: true }, agendaResumo: { totalAno: 1 } });
  assert.equal(f.renders.at(-1).data.agendaResumo.totalAno, 1);
  assert.equal(f.renders.at(-1).aba, 'agenda');
  // As outras abas recarregam quando visitadas.
  const visitas = f.requests.length;
  f.context.dashAtivarAba('regulatorio');
  f.context.dashAtivarAba('projetos');
  assert.deepEqual(f.methods().slice(visitas), ['getDashboardRegulatorioData', 'getDashboardData']);
});

test('aba com cache de sessão válido é exibida sem RPC; cache vencido ou de outra versão é descartado', () => {
  const f = fixture();
  const entrada = (cachedAt, version) => JSON.stringify({ version, cachedAt, data: { secoes: { regulatorio: true }, regulatorioResumo: { ok: true } } });
  f.storage['codexDashboardData:regulatorio:v4'] = entrada(Date.now(), f.context.DASHBOARD_SESSION_CACHE_VERSION);
  f.context.dashAtivarAba('regulatorio');
  assert.equal(f.requests.length, 0);
  assert.equal(f.renders.at(-1).aba, 'regulatorio');
  const g = fixture();
  g.storage['codexDashboardData:agenda:v4'] = entrada(Date.now(), 'versao-antiga');
  g.context.dashAtivarAba('agenda');
  assert.deepEqual(g.methods(), ['getDashboardAgendaData']);
  assert.ok(g.removed.includes('codexDashboardData:agenda:v4'));
});

test('falha da aba sob demanda mostra erro no próprio painel e a próxima visita tenta de novo', () => {
  const f = fixture();
  f.context.dashAtivarAba('regulatorio');
  f.requests[0].failure(new Error('falha simulada'));
  assert.equal(f.errors.at(-1).aba, 'regulatorio');
  assert.equal(f.node('dashPanelStatus-regulatorio').hidden, false);
  assert.match(f.node('dashPanelStatus-regulatorio').textContent, /Não foi possível/);
  f.context.dashAtivarAba('projetos');
  f.context.dashAtivarAba('regulatorio');
  assert.equal(f.methods().filter(m => m === 'getDashboardRegulatorioData').length, 2);
  // Resposta parcial é exibida, mas não vai para o cache.
  f.requests.at(-1).success({ secoes: { regulatorio: false }, avisos: ['Regulatório: dados indisponíveis.'], regulatorioResumo: null });
  assert.equal(f.renders.at(-1).aba, 'regulatorio');
  assert.equal(f.storage['codexDashboardData:regulatorio:v4'], undefined);
});

test('aba Regulatório: KPIs com apoio, destaque de atraso, gráficos e atalhos para o módulo', () => {
  const nodes = {};
  const node = id => nodes[id] = nodes[id] || { id, hidden: false, style: {}, textContent: '', attrs: {}, dataset: {}, classes: {},
    classList: { toggle(name, on) { nodes[id].classes[name] = !!on; }, add(name) { nodes[id].classes[name] = true; } },
    setAttribute(key, value) { this.attrs[key] = value; }, closest() { return node(id + ':card'); } };
  const charts = {}, vazios = [], abertos = [], indicadores = [];
  const context = vm.createContext({ Math, JSON, Date, Chart: function() {},
    window: { INDEX_ESTOQUE_CONGELADO: true }, setTimeout: fn => fn(),
    document: { readyState: 'loading', addEventListener() {}, getElementById: id => (id.startsWith('dashErrorBox') ? null : node(id)), querySelectorAll: () => [] } });
  vm.runInContext(readProjectFile('IndexDashboard.html').replace(/^\s*<script>/i, '').replace(/<\/script>\s*$/i, ''), context);
  context._barH = (id, labels, datasets) => { charts[id] = { labels: Array.from(labels), data: Array.from(datasets[0].data) }; };
  context._setChartHeight = () => {};
  context.dashboardDrawEmptyChart_ = (canvas, message) => vazios.push([canvas.id, message]);
  context.bindDashboardChartCopyButtons = () => {};
  const resumo = {
    projetos: { andamento: 5, coordenador: 1, fichaPendente: 2 },
    relatorios: { comPrazo: 2, emDia: 0, proximos: 1, vencidos: 1, aguardaFinal: 1, fichaPendente: 2, noPrazoPct: 50 },
    submissoes: { andamento: 3, aSubmeter: 1, emAnalise: 1, pendencia: 1, atrasadas: 1 },
    tempos: { inicial: { n: 2, mediana: 37.5, recenteN: 1, recenteMediana: 35 }, emendas: { n: 1, mediana: 27, origem: 'cep' } },
    cartas: { ano: '2026', emitidas: 2, ultima: 'IPS/Reg. 009/2026', semEnvio: 1 },
    perfil: { total: 4, participante: 2, coordenador: 1, papelNaoInformado: 0, cepUcs: 2, cepOutro: 1, cepNaoInformado: 1 }
  };
  assert.equal(context.renderDashboardRegulatorio_({ secoes: { regulatorio: true }, regulatorioResumo: resumo }), true);
  assert.equal(node('dashRegProjetos').textContent, '5');
  assert.equal(node('dashRegProjetosApoio').textContent, '1 como coordenador · 2 com cadastro pendente');
  assert.equal(node('dashRegRelatorios').textContent, '50%');
  assert.equal(node('dashRegRelatoriosApoio').textContent, '1 atrasado · 1 próximo em 45 dias · 1 aguarda o final');
  assert.equal(node('dashRegRelatorios:card').classes['dash-kpi-alerta'], true);
  assert.equal(node('dashRegSubmissoesApoio').textContent, '1 com pendência do CEP · 1 com prazo vencido');
  assert.equal(node('dashRegTempo').textContent, '38 dias');
  assert.equal(node('dashRegTempoApoio').textContent, 'Últimos 12 meses: 35 dias · emendas: 27 dias');
  assert.equal(node('dashRegCartasLbl').textContent, 'Cartas emitidas em 2026');
  assert.equal(node('dashRegCartasApoio').textContent, 'Última: IPS/Reg. 009/2026 · 1 sem envio');
  assert.deepEqual(charts.chartRegRelatorios.data, [0, 1, 1, 1, 2]);
  assert.deepEqual(charts.chartRegSubmissoes.labels, ['A submeter / Equipe', 'Submetidas em análise', 'Com pendência do CEP']);
  // "Papel não informado" (zero) some; "CEP não informado" aparece.
  assert.deepEqual(charts.chartRegPerfil.labels, ['Centro participante', 'Coordenador ou unicêntrico', 'CEP-UCS', 'Outro CEP', 'CEP não informado']);
  assert.equal(node('dashPanelStatus-regulatorio').hidden, true);
  // Sem atraso, sem destaque.
  context.renderDashboardRegulatorio_({ regulatorioResumo: Object.assign({}, resumo, { relatorios: Object.assign({}, resumo.relatorios, { vencidos: 0, comPrazo: 1, noPrazoPct: 100 }) }) });
  assert.equal(node('dashRegRelatorios:card').classes['dash-kpi-alerta'], false);
  // Indisponível: não mostra zero.
  context.renderDashboardRegulatorio_({ secoes: { regulatorio: false }, regulatorioResumo: null });
  assert.equal(node('dashRegSubmissoes').textContent, 'Dados indisponíveis');

  // Dashboard na SPA: troca de página em memória e aplica o filtro no módulo, sem recarregar.
  context.abrirModuloPrincipal = (pagina, query) => abertos.push(['recarga', pagina, query]);
  context.irPara = pagina => abertos.push([pagina]);
  context.regAbrirIndicadorDashboard = id => { indicadores.push(id); return true; };
  context.dashOpenKpi('reg-relatorios');
  assert.deepEqual(abertos, [['regulatorio']]);
  assert.deepEqual(indicadores, ['relatorios']);
  indicadores.length = 0;
  context.regAbrirIndicadorDashboard = id => { indicadores.push(id); return true; };
  context.dashOpenKpi('reg-tempos');
  assert.deepEqual(abertos.at(-1), ['regulatorio']);
  assert.deepEqual(indicadores, ['tempos']);
});

test('app principal aplica o filtro do cartão do Regulatório vindo do Dashboard uma única vez', () => {
  const core = readProjectFile('IndexCoreScripts.html');
  const inicio = core.indexOf('var DASHBOARD_PENDING_FILTER');
  const fim = core.indexOf('function getFloatingAddConfig(');
  const abertos = [];
  const context = vm.createContext({ window: { INDEX_DASHBOARD_FILTER: 'reg-emendas' }, regAbrirIndicadorDashboard: id => abertos.push(id) });
  vm.runInContext(core.slice(inicio, fim), context);
  context.applyDashboardPendingFilter_('projetos');
  assert.deepEqual(abertos, []);
  context.applyDashboardPendingFilter_('regulatorio');
  context.applyDashboardPendingFilter_('regulatorio');
  assert.deepEqual(abertos, ['emendas']);
  const regulatorio = readProjectFile('IndexRegulatorioScripts.html');
  assert.match(regulatorio, /applyDashboardPendingFilter_\('regulatorio'\)/);
  assert.match(regulatorio, /REG_INDICADORES_DASHBOARD = \['estudos', 'relatorios', 'emendas', 'tempos', 'cartas'\]/);
});
