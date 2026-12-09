'use strict';

// Dashboard integrado à SPA: sem recarga de página para entrar/sair e Chart.js sob demanda.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const { runFile, readProjectFile } = require('./helpers/load-app-script');
const { auditRoute, dashboardShare, DASHBOARD_INCLUDES } = require('../tools/audit-client-payload');

function dashboardScript() {
  return readProjectFile('IndexDashboard.html').replace(/^\s*<script>/i, '').replace(/<\/script>\s*$/i, '');
}

test('Index embute sempre o Dashboard e só antecipa o Chart.js na abertura direta, sem script bloqueante', () => {
  const index = readProjectFile('Index.html');
  for (const file of ['IndexDashboardStyles', 'IndexDashboardContent', 'IndexDashboard']) {
    assert.match(index, new RegExp("\\n<\\?!= include\\('" + file + "'\\); \\?>"), file);
  }
  assert.doesNotMatch(index, /includeDashboard|INDEX_DASHBOARD_ENABLED/);
  assert.doesNotMatch(index, /<script[^>]+chart\.umd/i);
  const preload = index.match(/<\? if \(paginaInicial === 'dashboard'\) \{ \?>\s*(?:<!--[^>]*-->\s*)?<link rel="preload" as="script" href="([^"]+)">\s*<\? \} \?>/);
  assert.ok(preload, 'preload só na abertura direta do Dashboard');
  // O preload só é aproveitado se o script dinâmico pedir exatamente a mesma URL.
  assert.equal(preload[1], dashboardScript().match(/var DASH_CHART_JS_URL = '([^']+)'/)[1]);
});

test('doGet: ?page=dashboard usa a rota principal com o Dashboard como página inicial', () => {
  const server = runFile('WebApp.gs');
  server.codexAuthorizeWebAppRequestSafe_ = () => ({ ok: true });
  let canary = 0;
  server.agendaWindowedLoadingV2EnabledForAccess_ = () => { canary++; return true; };
  server.codexDoGetInlineBootstrap_ = () => ({ inline: true });
  const templates = [];
  server.HtmlService = { createTemplateFromFile: name => {
    const template = { name, evaluate: () => ({ addMetaTag() { return this; }, setTitle() { return this; } }) };
    templates.push(template);
    return template;
  } };
  server.doGet({ parameter: { page: 'dashboard', dashFiltro: 'projetosAtivos' } });
  const t = templates.at(-1);
  assert.equal(t.name, 'Index');
  assert.equal(t.paginaInicial, 'dashboard');
  assert.equal(t.includeEstoque, false);
  assert.equal('includeDashboard' in t, false);
  // Sem shell nem bootstrap embutido da Agenda quando a abertura é no Dashboard.
  assert.equal(t.agendaCanaryShell, false);
  assert.equal(t.inlineBootstrap, null);
  assert.equal(canary, 0);
  server.doGet({ parameter: { pagina: 'dashboard' } });
  assert.equal(templates.at(-1).paginaInicial, 'dashboard');
  server.doGet({ parameter: {} });
  assert.equal(templates.at(-1).paginaInicial, 'agenda');
  assert.equal(templates.at(-1).agendaCanaryShell, true);
});

test('navegação entra e sai do Dashboard em memória, sem trocar a URL da página', () => {
  const core = readProjectFile('IndexCoreScripts.html');
  assert.doesNotMatch(core, /isEmbeddedModuleEnabled\('dashboard'\)|INDEX_DASHBOARD_ENABLED/);
  const abrir = core.match(/function abrirModuloDashboard\(\) \{[\s\S]*?\n\}/)[0];
  const chamadas = [];
  vm.runInNewContext(abrir + '\nabrirModuloDashboard();', {
    irPara: page => chamadas.push(['irPara', page]),
    navegarParaRotaWebApp: query => chamadas.push(['recarga', query])
  });
  assert.deepEqual(chamadas, [['irPara', 'dashboard']]);
  // irPara não redireciona Dashboard nem as páginas da Agenda: só o Estoque isolado ainda recarrega.
  const irPara = core.match(/function irPara\(pagina, options\) \{[\s\S]*?closeMobileNav\(\);/)[0];
  assert.doesNotMatch(irPara, /abrirModuloDashboard|'dashboard'/);
  assert.match(irPara, /isEmbeddedModuleEnabled\('estoque'\) && pagina !== 'estoque-view'/);
  // Abertura direta no Dashboard vira página inicial comum da SPA.
  const inicial = core.match(/function abrirPaginaInicialApp\(\) \{[\s\S]*?\n\}/)[0];
  const paginas = [];
  vm.runInNewContext(inicial + '\nabrirPaginaInicialApp();', {
    APP_USER_NAVIGATED: false, getCurrentPage: () => '', window: { INDEX_INITIAL_PAGE: 'dashboard' },
    isEmbeddedModuleEnabled: () => false, irPara: (page, options) => paginas.push([page, options.initial])
  });
  assert.deepEqual(paginas, [['dashboard', true]]);
  // Recarregar após nova versão mantém o Dashboard aberto.
  const reload = core.match(/function appCurrentWebAppReloadQuery\(\) \{[\s\S]*?\n\}/)[0];
  const query = vm.runInNewContext(reload + '\nappCurrentWebAppReloadQuery();', {
    getCurrentPage: () => 'dashboard', window: {}, isEmbeddedModuleEnabled: () => false, encodeURIComponent
  });
  assert.equal(query, '?page=dashboard');
});

test('KPIs de Projetos, Participantes e Regulatório trocam de página em memória e aplicam o filtro', () => {
  const timers = [];
  const paginas = [];
  let pagina = 'dashboard';
  const context = vm.createContext({
    window: {}, document: { readyState: 'loading', addEventListener() {}, getElementById: () => null },
    Chart: function() {}, setTimeout: fn => timers.push(fn), Date, Math, JSON,
    getCurrentPage: () => pagina,
    irPara: page => { paginas.push(page); pagina = page; },
    abrirModuloPrincipal: () => { throw new Error('não deve recarregar a página'); },
    navegarParaRotaWebApp: () => { throw new Error('não deve recarregar a página'); }
  });
  vm.runInContext(dashboardScript(), context);
  const aplicados = [];
  context._projetos = null;
  context.projetosAplicarFiltroDashboard_ = (...args) => aplicados.push(['projetos', args[0], args[1]]);
  context.parSetGrupo = grupo => aplicados.push(['participantes', grupo]);
  context.regAbrirIndicadorDashboard = id => { aplicados.push(['regulatorio', id]); return true; };
  function rodarTimers(max = 300) {
    for (let i = 0; i < max && timers.length; i++) timers.shift()();
  }
  context.dashOpenKpi('projetosAtivos');
  rodarTimers(3);
  assert.deepEqual(aplicados, [], 'espera a lista de Projetos carregar');
  vm.runInContext('_projetos = [];', context);
  rodarTimers();
  context.dashOpenKpi('participantesAtivos');
  vm.runInContext('_participantes = [];', context);
  rodarTimers();
  context.dashOpenKpi('reg-cartas');
  rodarTimers();
  context.dashOpenCoordinator('Ana');
  rodarTimers();
  assert.deepEqual(paginas, ['projetos', 'participantes', 'regulatorio', 'projetos']);
  assert.deepEqual(aplicados, [['projetos', 'projetosAtivos', undefined], ['participantes', 'ativos'],
    ['regulatorio', 'cartas'], ['projetos', 'coordenador', 'Ana']]);
  // Usuário saiu da página antes de a lista carregar: o filtro não é aplicado em outra tela.
  vm.runInContext('_projetos = null;', context);
  context.dashOpenKpi('recrutZero');
  pagina = 'agenda';
  vm.runInContext('_projetos = [];', context);
  rodarTimers();
  assert.equal(aplicados.length, 4);
  assert.equal(timers.length, 0);
});

function lazyContext() {
  const scripts = [];
  const requests = [];
  const renders = [];
  const timers = [];
  const document = {
    readyState: 'loading', addEventListener() {}, getElementById: () => null, querySelectorAll: () => [],
    head: { appendChild(el) { el.parentNode = this; scripts.push(el); }, removeChild(el) { el.parentNode = null; } },
    createElement: tag => ({ tag })
  };
  const sessionStorage = { data: {}, getItem(k) { return this.data[k] || null; }, setItem(k, v) { this.data[k] = String(v); }, removeItem(k) { delete this.data[k]; } };
  const context = vm.createContext({
    window: { sessionStorage, addEventListener() {} }, sessionStorage, document, Date, Math, JSON, Promise,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {}
  });
  function runner(success, failure) {
    return { withSuccessHandler: fn => runner(fn, failure), withFailureHandler: fn => runner(success, fn),
      getDashboardData: request => requests.push({ method: 'getDashboardData', request, success, failure }),
      getDashboardRegulatorioData: request => requests.push({ method: 'getDashboardRegulatorioData', request, success, failure }) };
  }
  context.google = { script: { run: runner() } };
  vm.runInContext(dashboardScript(), context);
  context.renderDashboard = d => { renders.push(['projetos', typeof context.Chart, d]); return true; };
  context.renderDashboardRegulatorio_ = d => { renders.push(['regulatorio', typeof context.Chart, d]); return true; };
  context.dashAtualizarTs_ = () => {};
  context.mostrarErroDashboard = () => {};
  context.dashPainelStatus_ = () => {};
  return { context, scripts, requests, renders, timers, sessionStorage };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test('Chart.js é baixado uma vez, em paralelo com a consulta; o desenho espera o script', async () => {
  const f = lazyContext();
  f.context.carregarDashboard(false);
  // Consulta e download começam juntos.
  assert.equal(f.requests.length, 1);
  assert.equal(f.scripts.length, 1);
  assert.equal(f.scripts[0].src, 'https://cdn.jsdelivr.net/npm/chart.js@4.4.2/dist/chart.umd.min.js');
  assert.equal(f.scripts[0].async, true);
  f.requests[0].success({ projetos: [] });
  await flush();
  assert.equal(f.renders.length, 0, 'sem Chart.js, ainda não desenha');
  f.context.carregarDashboard(false);
  assert.equal(f.scripts.length, 1, 'não injeta o script de novo');
  f.context.Chart = function() {};
  f.scripts[0].onload();
  await flush();
  assert.deepEqual(f.renders.map(r => [r[0], r[1]]), [['projetos', 'function']]);
  // Outras abas já encontram o Chart.js carregado.
  vm.runInContext("_dashAba = 'regulatorio';", f.context);
  f.context.carregarDashboard(false);
  assert.equal(f.requests.at(-1).method, 'getDashboardRegulatorioData');
  f.requests.at(-1).success({ secoes: { regulatorio: true }, regulatorioResumo: {} });
  assert.deepEqual(f.renders.at(-1).slice(0, 2), ['regulatorio', 'function']);
  assert.equal(f.scripts.length, 1);
});

test('falha ou demora do Chart.js não trava o Dashboard e a próxima visita tenta de novo', async () => {
  const f = lazyContext();
  f.context.carregarDashboard(false);
  f.requests[0].success({ projetos: [] });
  f.scripts[0].onerror();
  await flush();
  // Desenha assim mesmo: o renderizador mostra "Chart.js não carregou" nos gráficos.
  assert.deepEqual(f.renders.map(r => [r[0], r[1]]), [['projetos', 'undefined']]);
  assert.equal(f.scripts[0].parentNode, null, 'script com falha é removido');
  vm.runInContext('_dashLoadedAt = 0;', f.context);
  f.context.carregarDashboard(true);
  assert.equal(f.scripts.length, 2, 'nova tentativa de download');
  // Tempo esgotado conta como falha.
  const timeout = f.timers.find(t => t.ms === 20000);
  assert.ok(timeout);
  f.timers.at(-1).fn();
  await flush();
  f.context.carregarDashboard(true);
  assert.equal(f.scripts.length, 3);
});

test('cache de sessão espera o Chart.js antes de desenhar, sem consultar o servidor', async () => {
  const f = lazyContext();
  f.sessionStorage.setItem(f.context.DASHBOARD_SESSION_CACHE_KEY, JSON.stringify({
    version: f.context.DASHBOARD_SESSION_CACHE_VERSION, cachedAt: Date.now(), data: { projetos: [], doCache: true }
  }));
  f.context.carregarDashboard(false);
  assert.equal(f.requests.length, 0);
  assert.equal(f.renders.length, 0);
  f.context.Chart = function() {};
  f.scripts[0].onload();
  await flush();
  assert.equal(f.requests.length, 0);
  assert.equal(f.renders.length, 1);
  assert.equal(f.renders[0][2].doCache, true);
});

test('auditoria de payload: rota principal inclui o Dashboard e a rota do Estoque segue separada', () => {
  const root = path.resolve(__dirname, '..');
  const principal = auditRoute(root, { includeEstoque: false });
  const estoque = auditRoute(root, { includeEstoque: true });
  const files = principal.includes.map(item => item.file);
  for (const file of DASHBOARD_INCLUDES) assert.ok(files.includes(file), file);
  assert.equal(files.includes('IndexEstoqueScripts.html'), false);
  assert.ok(estoque.includes.some(item => item.file === 'IndexEstoqueScripts.html'));
  const share = dashboardShare(principal);
  assert.deepEqual(share.includes, DASHBOARD_INCLUDES);
  assert.ok(share.sourceBytes > 0 && share.sourceBytes < principal.sourceBytes);
});
