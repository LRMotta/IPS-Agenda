'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readProjectFile, runFile, runHtmlScript } = require('./helpers/load-app-script');

function sourceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, startMarker);
  assert.notEqual(end, -1, endMarker);
  return source.slice(start, end);
}

function dashboardContext(values) {
  const context = vm.createContext(Object.assign({
    window: {}, document: { readyState: 'loading', addEventListener() {} },
    // Chart.js já carregado; o download sob demanda tem teste próprio.
    Chart: function() {},
  }, values));
  vm.runInContext(readProjectFile('IndexDashboard.html').replace(/^\s*<script>/i, '').replace(/<\/script>\s*$/i, ''), context);
  return context;
}

test('agregados de participantes preservam KPIs, séries e atalhos sem registros individuais', t => {
  const server = runFile('WebApp.gs');
  const plain = value => JSON.parse(JSON.stringify(value));
  const norm = value => server.normText_(value);
  const participantes = Array.from({ length: 1000 }, (_, i) => ({
    nome: 'Pessoa ' + i, projeto: i % 2 ? 'Aurora' : ' A ',
    status: i % 3 ? 'Ativo' : 'Em seguimento', cidade: 'Cidade ' + (i % 20), estado: 'rs'
  }));
  participantes.push({ nome: 'Sem projeto', status: 'Pré-triagem', cidade: '' });
  const resumo = plain(server.dashboardAgregarParticipantes_(participantes));
  const context = dashboardContext({ codexNormText: norm });
  assert.equal(resumo.total, participantes.length);
  assert.equal(resumo.ativos, 1000);
  assert.deepEqual(resumo.porProjeto, plain(context.dashboardParticipantProjectStats(participantes)));
  assert.deepEqual(plain(context._topDashResults(context._sortDesc(resumo.cidades), resumo.cidades, 15)),
    plain(context.dashboardParticipantCityPairs(participantes)));
  const elements = Object.fromEntries(['kpiProjetos', 'kpiPart', 'kpiAtivos', 'kpiZeroRecrut', 'dashTs']
    .map(id => [id, { textContent: '', style: {} }]));
  context.document.getElementById = id => elements[id];
  context.document.querySelectorAll = () => [];
  context.Chart = function() {};
  context.projetoEstaAtivo_ = () => true;
  ['bindDashboardKpiClicks', 'moverBlocoAgendaDashboard', 'renderDashboardAgenda', 'renderDashboardEstoque',
    'bindDashboardChartCopyButtons', '_setChartHeight', '_doughnut'].forEach(name => { context[name] = () => {}; });
  let charts = {};
  context._barH = (id, labels, datasets) => { charts[id] = plain({ labels, datasets }); };
  const projetos = [{ nomeAbreviado: 'Aurora', codigo: 'A', status: 'Recrutamento aberto' },
    { nomeAbreviado: 'Sem recrutados', codigo: 'B', status: 'Recrutamento aberto' }];
  context.renderDashboard({ projetos, participantes });
  const before = plain(charts), keys = plain(context._dashKpiRecrutZeroKeys);
  const kpis = Object.values(elements).map(el => el.textContent);
  charts = {};
  context.renderDashboard({ projetos, participantesResumo: resumo });
  assert.deepEqual(charts, before);
  assert.deepEqual(plain(context._dashKpiRecrutZeroKeys), keys);
  assert.deepEqual(Object.values(elements).map(el => el.textContent).slice(0, 4), kpis.slice(0, 4));
  server.codexAssertCanRead_ = () => {};
  server.Logger = { log() {} };
  server.getProjetosDadosInterno_ = () => projetos;
  server.getParticipantesDashboardResumo_ = () => participantes;
  server.getEstoqueLinhas_ = () => [];
  server.getAgendaDashboardResumo_ = () => ({});
  server.getDashboardPendencias_ = () => ({});
  const payload = plain(server.getDashboardData());
  assert.equal(payload.participantes, undefined);
  assert.equal(JSON.stringify(payload).includes('Pessoa '), false);
  const legacy = { ...payload, participantes };
  delete legacy.participantesResumo;
  const currentBytes = Buffer.byteLength(JSON.stringify(payload)), legacyBytes = Buffer.byteLength(JSON.stringify(legacy));
  assert.ok(currentBytes < legacyBytes / 10, `${currentBytes} vs ${legacyBytes}`);
  t.diagnostic(`Pacote sintético de 1001 participantes: ${legacyBytes} -> ${currentBytes} bytes (${(100 * (1 - currentBytes / legacyBytes)).toFixed(1)}% menor).`);
});

test('Dashboard anuncia carregamento, sucesso e falha sem substituir o botão ou timestamp', () => {
  const attrs = {};
  const button = { disabled: false, innerHTML: 'Atualizar dados' };
  const status = { textContent: '' };
  const timestamp = { textContent: 'Anterior' };
  const elements = { 'page-dashboard': { setAttribute(key, value) { attrs[key] = value; } },
    btnDashRefresh: button, dashLoadStatus: status, dashTs: timestamp };
  let success, failure;
  const runner = { withSuccessHandler(fn) { success = fn; return this; },
    withFailureHandler(fn) { failure = fn; return this; }, getDashboardData() {} };
  const context = dashboardContext({ google: { script: { run: runner } },
    document: { readyState: 'loading', addEventListener() {}, getElementById: id => elements[id] } });
  context.dashboardRenderFromSessionCache = () => false;
  context.dashboardStoreSessionCache = () => {};
  context.renderDashboard = () => true;
  context.mostrarErroDashboard = () => {};
  context.carregarDashboard(true);
  assert.equal(attrs['aria-busy'], 'true');
  assert.equal(button.disabled, true);
  assert.match(status.textContent, /Atualizando/);
  success({});
  assert.equal(attrs['aria-busy'], 'false');
  assert.equal(button.disabled, false);
  assert.match(status.textContent, /atualizados/);
  context.carregarDashboard(true);
  failure(new Error('RPC indisponível'));
  assert.equal(attrs['aria-busy'], 'false');
  assert.equal(button.disabled, false);
  assert.match(status.textContent, /Não foi possível/);
  context.carregarDashboard(true);
  context.renderDashboard = () => { throw new Error('Renderização'); };
  success({});
  assert.equal(attrs['aria-busy'], 'false');
  assert.equal(button.disabled, false);
  assert.equal(button.innerHTML, 'Atualizar dados');
  assert.equal(elements.dashTs, timestamp);
});

test('Dashboard reaproveita gráficos e atualiza valores, títulos e callbacks; vazio destrói a instância', () => {
  let created = 0, destroyed = 0, updates = 0, selected;
  const canvas = { id: 'chartCoord', getContext: () => ({ clearRect() {}, fillText() {} }) };
  const context = dashboardContext({ Chart: function(ctx, config) {
    created++; this.config = config; this.options = config.options; this.data = config.data;
    this.destroy = () => { destroyed++; };
    this.update = mode => { assert.equal(mode, 'none'); updates++; };
  }, document: { readyState: 'loading', addEventListener() {}, getElementById: () => canvas } });
  context.dashboardChartData_ = () => {};
  context._barH('chartCoord', ['Ana'], [{ label: 'Projetos', data: [5] }], label => { selected = label; });
  const chart = context._dashCharts.chartCoord;
  context._barH('chartCoord', ['Bia'], [{ label: 'Projetos', data: [8] }], label => { selected = label; });
  assert.equal(context._dashCharts.chartCoord, chart);
  assert.equal(created, 1);
  assert.equal(updates, 1);
  assert.equal(chart.data.datasets[0].data[0], 8);
  assert.equal(chart.options.plugins.tooltip.callbacks.title([{ dataIndex: 0 }]), 'Bia');
  chart.options.onClick({}, [{ index: 0 }]);
  assert.equal(selected, 'Bia');
  context.dashboardDrawEmptyChart_(canvas, 'Sem dados');
  assert.equal(destroyed, 1);
  assert.equal(context._dashCharts.chartCoord, undefined);
  context._barH('chartCoord', ['Cris'], [{ label: 'Projetos', data: [1] }]);
  assert.equal(created, 2);
});

test('transportes usam segmentos empilhados e totais iguais no tooltip e tabela', () => {
  const canvas = { id: 'transport', getContext: () => ({}) };
  let table;
  const context = dashboardContext({ Chart: function(ctx, config) {
    this.config = config; this.options = config.options; this.data = config.data;
    this.destroy = () => {}; this.update = () => {};
  }, document: { readyState: 'loading', addEventListener() {}, getElementById: () => canvas } });
  context._setChartHeight = () => {};
  context.dashboardChartData_ = (id, labels, datasets) => { table = datasets; };
  context.renderDashTransportChart_('transport', [{ label: 'Pinex', value: 5, realizados: 2, previstos: 3 }]);
  const chart = context._dashCharts.transport;
  assert.equal(chart.options.scales.x.stacked, true);
  assert.equal(chart.options.scales.y.stacked, true);
  assert.deepEqual(Array.from(chart.data.datasets, ds => ds.label), ['Realizados', 'Previstos']);
  assert.notEqual(chart.data.datasets[0].backgroundColor, chart.data.datasets[1].backgroundColor);
  assert.equal(chart.options.plugins.tooltip.callbacks.footer([{ dataIndex: 0 }]), 'Total: 5');
  assert.equal(table[2].label, 'Total');
  assert.equal(table[2].data[0], 5);
  context.renderDashTransportChart_('transport', [{ label: 'Courier legado', value: 7 }]);
  assert.equal(context._dashCharts.transport.data.datasets[0].data[0], 0);
  assert.equal(context._dashCharts.transport.data.datasets[2].label, 'Sem classificação');
  assert.equal(table[3].data[0], 7);
});

test('impressão usa a aba ativa sem renderizar a Agenda de novo', () => {
  const context = dashboardContext({ document: { readyState: 'loading', addEventListener() {}, getElementById: () => null } });
  context.renderDashboardAgendaPeriodoResumo = () => assert.fail('impressão não redesenha a Agenda');
  context.dashboardPrintHtmlContent_ = () => 'impressão completa';
  for (const aba of ['projetos', 'agenda']) {
    context._dashAba = aba;
    assert.equal(context.dashboardPrintHtml(), 'impressão completa');
  }
});

test('Agenda desenha só atendimentos e monitoria; transportes ficam na aba própria', () => {
  const context = dashboardContext({ document: { readyState: 'loading', addEventListener() {}, getElementById: () => null } });
  const transport = [], pairs = [];
  context.renderDashTransportChart_ = (id, rows) => transport.push([id, rows]);
  context.renderDashAgendaPairChart = id => pairs.push(id);
  const aggregate = { protocols: [], monitoring: [], doctors: [], cancellations: [] };
  context.renderDashboardAgendaPeriodCharts(aggregate);
  assert.deepEqual(pairs, ['chartAgendaProt', 'chartAgendaMedico', 'chartAgendaCancelProt']);
  assert.deepEqual(transport.map(c => c[0]), ['chartAgendaMonProt']);
  const content = readProjectFile('IndexDashboardContent.html');
  const agenda = content.slice(content.indexOf('id="dashPanel-agenda"'), content.indexOf('id="dashPanel-transportes"'));
  assert.doesNotMatch(agenda, /dashAgendaTransportes|chartAgendaCourierAno|chartAgendaTransportLabs|dashTransportHelp/);
});

test('agregação única mantém KPIs e séries da Agenda em ano, mês e global', () => {
  const rules = runHtmlScript('SharedAgendaRules.html').AgendaRules;
  const calls = new Map();
  const context = dashboardContext({ AgendaRules: Object.assign({}, rules, {
    countsIn(row, indicator) {
      const indicators = calls.get(row) || new Set();
      assert.ok(!indicators.has(indicator), 'Cada regra deve ser calculada uma vez por evento');
      indicators.add(indicator);
      calls.set(row, indicators);
      return rules.countsIn(row, indicator);
    }
  }) });
  const rows = [
    { ano: 2025, mes: 1, dataIso: '2025-01-06', tipo: 'Visita', status: 'Realizado', projeto: 'A', medico: 'M', participanteKey: 'p1', labCentral: true, couriers: ['C'] },
    { ano: 2025, mes: 2, dataIso: '2025-02-03', tipo: 'Visita', status: 'Realizado', projeto: 'A', medico: 'M', participanteKey: 'p1', labCentral: true, couriers: ['C'] },
    { ano: 2025, mes: 2, dataIso: '2025-02-04', tipo: 'Visita', status: 'Cancelado', projeto: 'B', labCentral: true },
    { ano: 2025, mes: 2, dataIso: '2025-02-04', tipo: 'Monitoria', status: 'Realizado', projeto: 'B' },
    { ano: 2025, mes: 2, dataIso: '2025-02-04', tipo: 'Monitoria', status: 'Realizado', projeto: 'B' },
    { ano: 2024, mes: 12, dataIso: '2024-12-04', tipo: 'Visita', status: 'Realizado', projeto: 'B', participanteKey: 'p2' },
    { ano: 2099, mes: 1, dataIso: '2099-01-04', tipo: 'Visita', status: 'Realizado', projeto: 'B', participanteKey: 'p3', labCentral: true }
  ];
  context._dashAgendaRaw = rows;
  const plain = value => JSON.parse(JSON.stringify(value));
  for (const tipo of ['ano', 'mes', 'global']) {
    context._dashAgendaPeriod = { tipo, ano: 2025, mes: 2 };
    const filtered = context.dashAgendaRowsPeriodo();
    const completed = r => rules.countsIn(r, rules.Indicator.DASHBOARD_COMPLETED_VISITS) && r.ano < 2099;
    const lab = r => rules.countsIn(r, rules.Indicator.DASHBOARD_LAB_CENTRAL) && r.ano < 2099;
    calls.clear();
    const result = context.dashboardAggregateAgendaPeriod_();
    assert.equal(calls.size, filtered.length);
    calls.forEach(indicators => assert.equal(indicators.size, 4));
    assert.equal(result.total, filtered.length);
    assert.equal(result.visits, filtered.filter(completed).length);
    assert.equal(result.labs, filtered.filter(lab).length);
    assert.equal(result.participants, context.dashAgendaParticipantesAtendidos(filtered, completed));
    assert.deepEqual(plain(result.visitsBuckets), plain(context.dashAgendaPeriodoBuckets(filtered, completed)));
    assert.deepEqual(plain(result.labBuckets.filter(b => b.realizados).map(b => ({ label: b.label, value: b.realizados }))),
      plain(context.dashAgendaPeriodoBuckets(filtered, lab)));
    // Lab Central futuro entra como previsto, não some do indicador.
    assert.equal(result.labsPrevistos, tipo === 'global' ? 1 : 0);
    assert.equal(result.days.reduce((sum, day) => sum + day.value, 0), result.visits);
    assert.equal(result.monitoringDays, 1);
    assert.equal(result.protocols.reduce((sum, pair) => sum + pair.value, 0), result.visits);
    assert.equal(result.doctors.reduce((sum, pair) => sum + pair.value, 0), result.visits);
    assert.equal(result.monitoring[0].label, 'B');
    assert.equal(result.cancellations[0].value, 1);
    // Transportes saíram da Agenda: o agregado legado não monta couriers nem destinos.
    assert.equal(result.couriers, undefined);
  }
  context._dashAgendaPeriod = { tipo: 'mes', ano: 2025, mes: 3 };
  calls.clear();
  assert.equal(context.dashboardAggregateAgendaPeriod_().total, 0);
});

test('Dashboard ignora série residual sem canvas e posiciona a Agenda no HTML final', () => {
  const context = dashboardContext();
  context.setupDashAgendaPeriodControls = () => {};
  context.renderDashboardAgendaPeriodoResumo = () => {};
  context._barH = () => { assert.fail('Não deve renderizar gráfico sem canvas'); };
  context.renderDashboardAgenda({ visitasPorProtocolo: [{ label: 'Visita', value: 4 }] });
  const content = readProjectFile('IndexDashboardContent.html');
  assert.ok(content.indexOf('id="chartCoord"') < content.indexOf('id="dashAgendaBlock"'));
  assert.ok(content.indexOf('id="dashAgendaBlock"') < content.indexOf('id="dashEstoqueBlock"'));
  assert.match(content, /Registros de estoque/);
  assert.match(content, /exceto etapa regulatória/);
});

test('Dashboard recupera os KPIs após falha e remove gráficos antigos quando a lista fica vazia', () => {
  const elements = Object.fromEntries(['dashKpis', 'kpiProjetos', 'kpiPart', 'kpiAtivos', 'kpiZeroRecrut', 'dashTs']
    .map(id => [id, { textContent: '', style: {} }]));
  Object.defineProperty(elements.dashKpis, 'innerHTML', { set() {
    ['kpiProjetos', 'kpiPart', 'kpiAtivos', 'kpiZeroRecrut'].forEach(id => delete elements[id]);
  } });
  const context = dashboardContext({
    Chart: function() {}, codexNormText: value => String(value || '').toLowerCase(),
    projetoEstaAtivo_: p => p.classificacaoStatus === 'ativo',
    document: { readyState: 'loading', addEventListener() {}, getElementById: id => elements[id], querySelectorAll: () => [] },
  });
  let errorMessage;
  context.mostrarErroDashboard = message => { errorMessage = message; };
  ['bindDashboardKpiClicks', 'moverBlocoAgendaDashboard', 'renderDashboardAgenda', 'renderDashboardEstoque',
    'bindDashboardChartCopyButtons'].forEach(name => { context[name] = () => {}; });
  assert.equal(context.renderDashboard({ erros: ['Erro de leitura'] }), false);
  assert.equal(errorMessage, 'Erro de leitura');
  let destroyed = 0;
  context._dashCharts.chartFase = { destroy() { destroyed++; } };
  assert.equal(context.renderDashboard({ projetos: [], participantes: [] }), true);
  assert.equal(elements.kpiProjetos.textContent, '0');
  assert.equal(destroyed, 1);
  assert.equal(context._dashCharts.chartFase, undefined);
  context.Chart = undefined;
  assert.equal(context.renderDashboard({}), false);
  context.Chart = function() {};
  assert.equal(context.renderDashboard({}), true);
});

test('Dashboard escapa mensagens de erro antes de inseri-las no HTML', () => {
  let html;
  const context = dashboardContext({
    document: { readyState: 'loading', addEventListener() {}, getElementById: id => id === 'page-dashboard'
      ? { insertAdjacentHTML(position, value) { html = value; } } : null },
    esc: value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
  });
  context.mostrarErroDashboard('<img src=x onerror=alert(1)>');
  assert.ok(html.includes('&lt;img'));
  assert.ok(!html.includes('<img'));
});

test('Dashboard conserva a soma dos rankings em Outros como o servidor', () => {
  const map = { A: 10, B: 7, C: 3, D: 1 };
  const context = dashboardContext();
  const server = runFile('WebApp.gs');
  const pairs = JSON.parse(JSON.stringify(context.dashAgendaPairs(map, 3)));
  assert.deepEqual(pairs, JSON.parse(JSON.stringify(server.agendaMapToPairs_(map, 3))));
  assert.equal(pairs.reduce((sum, pair) => sum + pair.value, 0), 21);
});

test('Dashboard distingue indisponibilidade de zero e restaura a seção na recuperação', () => {
  const values = [{ textContent: '0' }];
  const charts = [{ style: {} }];
  const classes = new Set();
  const attributes = {};
  const block = { style: {}, setAttribute(key, value) { attributes[key] = value; },
    classList: { toggle(key, enabled) { if (enabled) classes.add(key); else classes.delete(key); } },
    querySelectorAll(selector) { return selector === '.dash-kpi-val' ? values : charts; } };
  const context = dashboardContext({ document: { readyState: 'loading', addEventListener() {}, getElementById: () => block } });
  context.dashboardSectionAvailability_('dashAgendaBlock', false);
  assert.equal(values[0].textContent, 'Dados indisponíveis');
  assert.equal(charts[0].style.display, 'none');
  assert.equal(attributes['data-dashboard-available'], '0');
  context.dashboardSectionAvailability_('dashAgendaBlock', true);
  assert.equal(charts[0].style.display, '');
  assert.equal(attributes['data-dashboard-available'], '1');
  assert.equal(classes.size, 0);
});

test('impressão do Dashboard identifica o recorte da Agenda e a indisponibilidade', () => {
  let available = true;
  const block = { querySelectorAll: () => [{ closest: () => null }],
    getAttribute: () => available ? '1' : '0' };
  const context = dashboardContext({ document: { readyState: 'loading', addEventListener() {}, getElementById: () => block },
    esc: value => String(value) });
  context.dashboardPrintVisible = () => true;
  context.dashboardPrintKpiCard = () => '<div>3</div>';
  context._dashAgendaPeriod = { tipo: 'mes', ano: 2026, mes: 9 };
  assert.match(context.dashboardPrintAgendaKpis(), /Set\/2026/);
  context._dashAgendaPeriod.tipo = 'global';
  assert.match(context.dashboardPrintAgendaKpis(), /Global/);
  available = false;
  assert.match(context.dashboardPrintAgendaKpis(), /Dados indisponíveis/);
});

test('Dashboard renova dados após o TTL e enfileira atualização forçada sem RPC concorrente', () => {
  let requests = 0;
  let success;
  const runner = { withSuccessHandler(callback) { success = callback; return this; },
    withFailureHandler() { return this; }, getDashboardData() { requests++; } };
  const context = dashboardContext({ google: { script: { run: runner } },
    document: { readyState: 'loading', addEventListener() {}, getElementById: () => null } });
  context.dashboardRenderFromSessionCache = () => false;
  context.renderDashboard = () => true;
  context.dashboardStoreSessionCache = () => {};
  context._dashInited = true;
  context._dashLoadedAt = Date.now();
  context.carregarDashboard(false);
  assert.equal(requests, 0);
  context._dashLoadedAt = Date.now() - context.DASHBOARD_SESSION_CACHE_TTL_MS - 100;
  context.carregarDashboard(false);
  context.carregarDashboard(true);
  assert.equal(requests, 1);
  success({});
  // Atualizar durante a consulta não pode ser perdido: inicia uma nova leitura
  // depois da anterior, sem aplicar sua resposta potencialmente obsoleta.
  assert.equal(requests, 2);
  assert.equal(context._dashLoading, true);
  success({});
  assert.equal(context._dashLoading, false);
  assert.ok(context._dashLoadedAt > Date.now() - 1000);
});

test('Dashboard informa falhas parciais de Agenda, Transportes, Estoque e Regulatório e não as guarda no cache da aba', () => {
  const server = runFile('WebApp.gs', { Logger: { log() {} } });
  server.codexAssertCanRead_ = () => {};
  server.getProjetosDadosInterno_ = () => [];
  server.getParticipantesDashboardResumo_ = () => [];
  server.getEstoqueLinhas_ = () => { throw new Error('falha estoque'); };
  server.getAgendaDashboardResumo_ = () => { throw new Error('falha agenda'); };
  server.getRegulatorioDashboardResumo_ = () => { throw new Error('falha regulatorio'); };
  server.getTransportesDashboardResumo_ = () => { throw new Error('falha transportes'); };
  server.getDashboardPendencias_ = () => ({});
  const rpcs = { agenda: 'getDashboardAgendaData', estoque: 'getDashboardEstoqueData', regulatorio: 'getDashboardRegulatorioData', transportes: 'getDashboardTransportesData' };
  const stored = [], removed = [];
  const storage = { setItem(key) { stored.push(key); }, removeItem(key) { removed.push(key); } };
  const context = dashboardContext({ window: { sessionStorage: storage }, sessionStorage: storage });
  // A falha de uma aba não afeta a abertura.
  assert.deepEqual(JSON.parse(JSON.stringify(server.getDashboardData().secoes)), { projetos: true });
  for (const [aba, rpc] of Object.entries(rpcs)) {
    const data = server[rpc]();
    assert.equal(data.erros.length, 0, aba);
    assert.equal(data.secoes[aba], false, aba);
    assert.equal(data.avisos.length, 1, aba);
    context.dashboardStoreSessionCache(data, aba);
  }
  assert.equal(stored.length, 0);
  assert.deepEqual(removed, ['codexDashboardData:agenda:v4', 'codexDashboardData:estoque:v4', 'codexDashboardData:regulatorio:v4', 'codexDashboardData:transportes:v4']);
  server.getEstoqueLinhas_ = () => [];
  server.getAgendaDashboardResumo_ = () => ({});
  server.getRegulatorioDashboardResumo_ = () => ({ ok: true });
  server.getTransportesDashboardResumo_ = () => ({ periodos: { version: 1 } });
  for (const [aba, rpc] of Object.entries(rpcs)) {
    const recovered = server[rpc]();
    assert.equal(recovered.secoes[aba], true, aba);
    context.dashboardStoreSessionCache(recovered, aba);
  }
  context.dashboardStoreSessionCache({ projetos: [] });
  assert.deepEqual(stored, ['codexDashboardData:agenda:v4', 'codexDashboardData:estoque:v4', 'codexDashboardData:regulatorio:v4', 'codexDashboardData:transportes:v4', 'codexDashboardData:projetos:v4']);
});

test('servidor classifica status de projeto uma unica vez com normalizacao', () => {
  const server = runFile('WebApp.gs');
  const casos = [
    ['Não selecionado', 'nao_selecionado'],
    ['  NAO SELECIONADO  ', 'nao_selecionado'],
    ['Cancelado', 'cancelado'],
    ['  CANCELADA  ', 'cancelado'],
    ['Projeto cancelado', 'cancelado'],
    ['Concluído', 'concluido'],
    ['Concluída', 'concluido'],
    ['Projeto concluido', 'concluido'],
    ['Recrutamento Aberto', 'ativo'],
    ['Em Acompanhamento', 'ativo'],
    ['', 'ativo']
  ];

  casos.forEach(([status, esperado]) => {
    assert.equal(server.classificarProjetoStatus_(status), esperado, status);
  });
});

test('projetos, Dashboard e Estoque consomem a classificacao canonica do servidor', () => {
  const server = runFile('WebApp.gs');
  server.codexAssertCanRead_ = () => ({ ok: true, role: 'user' });
  const rows = [
    ['ID', 'Nome', 'Código', '', '', '', '', '', '', '', '', '', '', 'Status'],
    ['1', 'Ativo', '', '', '', '', '', '', '', '', '', '', '', 'Em Acompanhamento'],
    ['2', 'Cancelado', '', '', '', '', '', '', '', '', '', '', '', 'Cancelada'],
    ['3', 'Concluído', '', '', '', '', '', '', '', '', '', '', '', 'Concluída'],
    ['4', 'Não selecionado', '', '', '', '', '', '', '', '', '', '', '', 'Não selecionado']
  ];
  server.getCodexSheetDataByName_ = () => rows;
  server.getParticipantesStatsPorProjeto_ = () => ({});
  server.getProjetosSivPorProjeto_ = () => ({});
  server.projetoCourierColumnMap_ = () => ({ principal: -1, adicional1: -1, adicional2: -1 });
  server.projetoCourierTemperatureColumnMap_ = () => ({ principal: -1, adicional1: -1, adicional2: -1 });
  server.projetoSituacaoEnvioColumn_ = () => -1;

  const projetos = Array.from(server.getProjetos());
  assert.deepEqual(projetos.map((p) => p.classificacaoStatus), ['ativo', 'cancelado', 'concluido', 'nao_selecionado']);
  assert.deepEqual(Array.from(server.getProjetosAtivosEstoque_()), ['Ativo']);

  const dashboard = readProjectFile('IndexDashboard.html');
  const core = readProjectFile('IndexCoreScripts.html');
  const webApp = readProjectFile('WebApp.gs');
  assert.match(webApp, /classificacaoStatus: str\(p\.classificacaoStatus\)/);
  assert.match(core, /projetoEstaAtivo_\(p\) \? 'ativos'/);
  assert.match(core, /classificacao === 'cancelado'/);
  assert.match(core, /projetoStatusChip\(p\)/);
  assert.match(dashboard, /proj\.filter\(projetoEstaAtivo_\)/);
  assert.doesNotMatch(dashboard, /function _isProjetoAtivoDash/);
  assert.doesNotMatch(core, /function dashboardProjetoAtivo_/);
});

test('status Nao selecionado usa chip cinza e preserva o rotulo', () => {
  const core = readProjectFile('IndexCoreScripts.html');
  const context = vm.createContext({ esc: String });
  vm.runInContext(sourceBetween(core, 'function projetoClassificacaoStatus_(', 'function applyDashboardPendingFilter_(') +
    sourceBetween(core, 'function projetoStatusChip(', 'function recrutamentoProjetoHtml('), context);
  const html = context.projetoStatusChip({ status: 'Não selecionado', classificacaoStatus: 'nao_selecionado' });
  assert.match(html, /background:#f1f3f4;color:#5f6368/);
  assert.match(html, />Não selecionado<\/span>/);
});

test('projeto nao selecionado nao exibe estatisticas de recrutamento, inclusive na impressao', () => {
  const core = readProjectFile('IndexCoreScripts.html');
  const context = vm.createContext({ esc: String });
  vm.runInContext(sourceBetween(core, 'function projetoClassificacaoStatus_(', 'function applyDashboardPendingFilter_(') +
    sourceBetween(core, 'function recrutamentoProjetoHtml(', 'function projetoDetailValue('), context);
  for (const count of [0, 12]) {
    const projeto = {classificacaoStatus:'nao_selecionado',participantesAtivos:count,totalParticipantes:count,metaRecrutamento:20,falhasTriagem:2};
    assert.equal(context.recrutamentoProjetoHtml(projeto),'');
    assert.equal(context.recrutamentoProjetoLinhas_(projeto).length,0);
  }
  const ativo = context.recrutamentoProjetoHtml({classificacaoStatus:'ativo',participantesAtivos:3,metaRecrutamento:10});
  assert.match(ativo,/<strong>3<\/strong> de 10 ativos/);
  assert.match(ativo,/proj-rec-low" style="width:30%"/);
  assert.match(context.recrutamentoProjetoHtml({classificacaoStatus:'ativo',participantesAtivos:1}),/<strong>1<\/strong> ativo<[\s\S]*sem meta/);
  assert.match(context.recrutamentoProjetoHtml({classificacaoStatus:'concluido',totalParticipantes:5}),/Projeto concluído[\s\S]*5 participantes/);
});

test('resumo de Projetos exclui cancelados e nao selecionados dos indicadores ativos', () => {
  const core = readProjectFile('IndexCoreScripts.html');
  const rulesBlock = sourceBetween(core, 'function projetoClassificacaoStatus_(', 'function applyDashboardPendingFilter_(');
  const renderBlock = sourceBetween(core, 'function renderProjetos(', 'function filtrarProjetos(');
  const elements = {};
  ['projTotal', 'projFases', 'projOutros', 'projRecrutamento', 'projRecrutamentoPct', 'projConcluidos'].forEach((id) => {
    elements[id] = { textContent: '' };
  });
  const context = vm.createContext({
    document: { getElementById: (id) => elements[id] },
    filtrarProjetos: () => {},
    applyDashboardPendingFilter_: () => {}
  });
  vm.runInContext(rulesBlock + renderBlock, context);

  context.renderProjetos([
    { classificacaoStatus: 'ativo', especialidade: 'Oncologia', participantesAtivos: 2, metaRecrutamento: 5, totalParticipantes: 3, falhasTriagem: 1 },
    { classificacaoStatus: 'ativo', especialidade: 'Cardiologia', participantesAtivos: 1, metaRecrutamento: 4, totalParticipantes: 2, falhasTriagem: 0 },
    { classificacaoStatus: 'cancelado', especialidade: 'Nefrologia', participantesAtivos: 50, metaRecrutamento: 60, totalParticipantes: 70, falhasTriagem: 8 },
    { classificacaoStatus: 'concluido', especialidade: 'Hematologia', participantesAtivos: 40, metaRecrutamento: 50, totalParticipantes: 60, falhasTriagem: 7 },
    { classificacaoStatus: 'nao_selecionado', especialidade: 'Pneumologia', participantesAtivos: 30, metaRecrutamento: 40, totalParticipantes: 50, falhasTriagem: 6 }
  ]);

  assert.equal(elements.projTotal.textContent, 5);
  assert.equal(elements.projFases.textContent, 2);
  assert.equal(elements.projConcluidos.textContent, 1);
  assert.equal(elements.projOutros.textContent, 2);
  assert.equal(elements.projRecrutamento.textContent, 3);
  assert.equal(elements.projRecrutamentoPct.textContent, 'Meta 9 · Total 5 · Falhas de triagem 1');
});

test('lista de Projetos abre em Ativos e combina grupo, busca, status e filtro do Dashboard', () => {
  const core = readProjectFile('IndexCoreScripts.html');
  const content = readProjectFile('IndexContentAfterDashboard.html');
  const rulesBlock = sourceBetween(core, 'function projetoClassificacaoStatus_(', 'function applyDashboardPendingFilter_(');
  const filtrosBlock = sourceBetween(core, 'var PROJ_GRUPOS', 'function projAtualizarFiltrosUi_(');
  const filtrarBlock = sourceBetween(core, 'function filtrarProjetos(', '// A impressão parte dos dados exibidos');
  const inputs = { searchProjetos: { value: '' }, filterStatusProj: { value: '' } };
  const renders = [];
  const context = vm.createContext({
    document: { getElementById: (id) => inputs[id] || null },
    normSelectValue: (value) => String(value || '').trim().toLowerCase(),
    codexRunSearchFilter: (inputId, key, renderFn) => renderFn(),
    projetoCorrespondeBusca_: (p, q) => String(p.nomeAbreviado).toLowerCase().includes(q),
    projAtualizarFiltrosUi_: (contagem) => { context.contagem = contagem; },
    renderTabelaProj: (lista, ocultos) => renders.push({ nomes: lista.map((p) => p.nomeAbreviado), ocultos })
  });
  vm.runInContext(rulesBlock + filtrosBlock + filtrarBlock + `
    _projetos = [
      { nomeAbreviado: 'ALFA', classificacaoStatus: 'ativo', status: 'Recrutamento aberto', coordenador: 'Ana' },
      { nomeAbreviado: 'BETA', classificacaoStatus: 'ativo', status: 'Acompanhamento', coordenador: 'Bia' },
      { nomeAbreviado: 'GAMA', classificacaoStatus: 'concluido', status: 'Concluído', coordenador: 'Ana' },
      { nomeAbreviado: 'DELTA', classificacaoStatus: 'cancelado', status: 'Cancelado', coordenador: 'Bia' }
    ];`, Object.assign(context, { _projetos: [] }));
  const last = () => JSON.parse(JSON.stringify(renders[renders.length - 1]));

  context.filtrarProjetos(true);
  assert.deepEqual(last(), { nomes: ['ALFA', 'BETA'], ocultos: 2 });
  assert.deepEqual(JSON.parse(JSON.stringify(context.contagem)), { ativos: 2, concluidos: 1, outros: 1, todos: 4 });

  context.projSetGrupo('concluidos');
  assert.deepEqual(last(), { nomes: ['GAMA'], ocultos: 3 });
  context.projSetGrupo('outros');
  assert.deepEqual(last().nomes, ['DELTA']);
  context.projSetGrupo('todos');
  assert.deepEqual(last(), { nomes: ['ALFA', 'BETA', 'GAMA', 'DELTA'], ocultos: 0 });

  // Busca sem resultado no grupo informa quantos projetos os demais grupos escondem.
  context.projSetGrupo('ativos');
  inputs.searchProjetos.value = 'gama';
  context.filtrarProjetos(true);
  assert.deepEqual(last(), { nomes: [], ocultos: 1 });

  // Filtros do Dashboard limpam busca e status e permanecem ate serem removidos.
  inputs.filterStatusProj.value = 'Cancelado';
  context.projetosAplicarFiltroDashboard_('coordenador', 'Ana');
  assert.equal(inputs.searchProjetos.value, '');
  assert.equal(inputs.filterStatusProj.value, '');
  assert.deepEqual(last(), { nomes: ['ALFA'], ocultos: 1 });
  context.projSetGrupo('todos');
  assert.deepEqual(last().nomes, ['ALFA', 'GAMA']);
  context.projLimparFiltroDash();
  assert.deepEqual(last().nomes, ['ALFA', 'BETA', 'GAMA', 'DELTA']);

  context.projetosAplicarFiltroDashboard_('recrutZero', '', { beta: true, delta: true }, (v) => String(v || '').toLowerCase());
  assert.deepEqual(last().nomes, ['BETA', 'DELTA']);
  context.projetosAplicarFiltroDashboard_('projetosAtivos');
  assert.deepEqual(last(), { nomes: ['ALFA', 'BETA'], ocultos: 2 });

  for (const grupo of ['ativos', 'concluidos', 'outros', 'todos']) {
    assert.match(content, new RegExp('data-proj-grupo="' + grupo + '"[^>]*onclick="projSetGrupo\\(\'' + grupo + '\'\\)"'));
    assert.match(content, new RegExp('data-proj-card-grupo="' + grupo + '"'));
  }
  assert.match(content, /id="projFiltroDash" hidden/);
  assert.match(content, /onclick="projLimparFiltroDash\(\)"/);
});

test('pesquisa de Projetos encontra courier principal ou adicional pelo nome', () => {
  const core = readProjectFile('IndexCoreScripts.html');
  const buscaBlock = sourceBetween(core, 'function projetoCorrespondeBusca_(', 'function filtrarProjetos(');
  const courierBlock = sourceBetween(core, 'function projetoCourierNome_(', 'function projetoCouriersDetalheHtml_(');
  const context = vm.createContext({
    COURIERS_PROJ: [
      { id: 'COU-1', nome: 'DHL Express' },
      { id: 'COU-2', nome: 'Marken Brasil' }
    ]
  });
  vm.runInContext(courierBlock + buscaBlock, context);

  assert.equal(context.projetoCorrespondeBusca_({ courierPrincipalId: 'COU-1' }, 'dhl'), true);
  assert.equal(context.projetoCorrespondeBusca_({ courierAdicional2Id: 'COU-2' }, 'marken'), true);
  assert.equal(context.projetoCorrespondeBusca_({ courierPrincipalId: 'COU-1' }, 'marken'), false);
});

test('rankings de patrocinador e investigador exibem os 15 principais resultados', () => {
  const dashboard = readProjectFile('IndexDashboard.html');
  assert.match(dashboard, /var patPairs = _topDashResults\(patKeys, patMap, 15\);/);
  assert.match(dashboard, /var ipPairs = _topDashResults\(ipKeys, ipMap, 15\);/);
  assert.match(dashboard, /var head = pairs\.slice\(0, topCount\);/);
  assert.match(dashboard, /head\.push\(\{ label: 'Outros', value: rest \}\);/);
});

test('todos os gráficos do dashboard recebem cópia isolada em PNG', () => {
  const dashboard = readProjectFile('IndexDashboard.html');
  const content = readProjectFile('IndexDashboardContent.html');
  const canvasIds = Array.from(content.matchAll(/<canvas id="([^"]+)"/g), (match) => match[1]);
  // Regulatório: entregas, cartas por tipo, calendário dos relatórios, atas de SUSAR e o perfil ético dividido em papel e CEP.
  assert.equal(canvasIds.length, 30);
  // Transportes: temperatura, evolução, couriers, laboratórios e protocolos, com recorte próprio.
  ['chartTranspTemperatura', 'chartTranspEvolucao', 'chartTranspCouriers', 'chartTranspLabs', 'chartTranspProtocolos'].forEach((id) => assert.ok(canvasIds.includes(id), id));
  ['chartAgendaCourierAno', 'chartAgendaTransportLabs'].forEach((id) => assert.equal(canvasIds.includes(id), false, id));
  assert.match(content, /id="dashTranspPeriodTipo" onchange="onDashTranspPeriodChange\(\)"/);
  assert.match(dashboard, /'Indicadores de Transportes · ' \+ \(_dashTranspResumoAtual \? 'Recorte: ' \+ dashTranspPeriodoLabel\(\)/);
  ['chartRegProducao', 'chartRegCartasTipo', 'chartRegCalendarioRelatorios', 'chartRegSusars', 'chartRegPapel', 'chartRegCep'].forEach((id) => assert.ok(canvasIds.includes(id), id));
  assert.equal(canvasIds.includes('chartRegPerfil'), false);
  // Recorte do Regulatório: troca pelos selects sem RPC e entra no título da impressão.
  assert.match(content, /id="dashRegPeriodTipo" onchange="onDashRegPeriodChange\(\)"/);
  assert.match(dashboard, /function onDashRegPeriodChange\(\)/);
  assert.match(dashboard, /'Indicadores do Regulatório · ' \+ \(_dashRegResumoAtual \? 'Recorte: ' \+ dashRegPeriodoLabel\(\)/);
  assert.equal(new Set(canvasIds).size, canvasIds.length);
  assert.match(dashboard, /function copiarGraficoDashboard\(canvasId, button\)/);
  assert.match(dashboard, /new ClipboardItem\(\{ 'image\/png': blob \}\)/);
  assert.match(dashboard, /querySelectorAll\('#page-dashboard canvas\[id\]'\)/);
  assert.match(dashboard, /button\.setAttribute\('data-canvas-id', canvas\.id\)/);
  assert.match(dashboard, /copiarGraficoDashboard\(canvas\.id, button\)/);
  assert.match(dashboard, /bindDashboardChartCopyButtons\(\);/);
});

test('impressao usa somente o titulo gerencial dos graficos', () => {
  const dashboard = readProjectFile('IndexDashboard.html');
  assert.match(dashboard, /function dashboardPrintChartTitleText\(title\)/);
  assert.match(dashboard, /dashboardChartTitleElement\(canvas\)/);
  assert.match(dashboard, /querySelectorAll\('\.material-symbols-outlined, \.dash-chart-copy'\)/);
  assert.match(dashboard, /dashboardPrintChartTitleText\(prev\)/);
});

test('Dashboard agrega a cidade e UF dos participantes com status Ativo', () => {
  const server = runFile('WebApp.gs');
  server.getCodexSheetDataByName_ = () => [
    ['ID', 'Nome', '', '', '', 'Projeto', '', '', 'Status', '', '', '', '', '', 'Cidade', 'UF'],
    ['1', 'Pessoa A', '', '', '', 'Estudo A', '', '', 'Ativo', '', '', '', '', '', 'Caxias do Sul', 'RS'],
    ['2', 'Pessoa B', '', '', '', 'Estudo A', '', '', 'Em seguimento', '', '', '', '', '', 'Caxias do Sul', 'RS']
  ];
  assert.deepEqual(JSON.parse(JSON.stringify(server.getParticipantesDashboardResumo_())), [
    { nome: 'Pessoa A', nascimento: '', projeto: 'Estudo A', status: 'Ativo', cidade: 'Caxias do Sul', estado: 'RS' },
    { nome: 'Pessoa B', nascimento: '', projeto: 'Estudo A', status: 'Em seguimento', cidade: 'Caxias do Sul', estado: 'RS' }
  ]);

  const dashboard = readProjectFile('IndexDashboard.html');
  const content = readProjectFile('IndexDashboardContent.html');
  const cityBlock = sourceBetween(dashboard, 'function dashboardParticipantCityPairs(', 'function dashboardProjectStat(');
  const context = vm.createContext({
    _isParticipanteAtivoDash: (p) => String(p.status || '').toLowerCase() === 'ativo',
    _sortDesc: (map) => Object.keys(map).sort((a, b) => map[b] - map[a]),
    _topDashResults: (keys, map, limit) => keys.slice(0, limit).map((key) => ({ label: key, value: map[key] }))
  });
  vm.runInContext(cityBlock, context);
  assert.deepEqual(JSON.parse(JSON.stringify(context.dashboardParticipantCityPairs([
    { status: 'Ativo', cidade: 'Caxias do Sul', estado: 'RS' },
    { status: 'Ativo', cidade: 'Caxias do Sul', estado: 'rs' },
    { status: 'Em seguimento', cidade: 'Bento Gonçalves', estado: 'RS' },
    { status: 'Ativo', cidade: '', estado: 'RS' }
  ]))), [{ label: 'Caxias do Sul/RS', value: 2 }]);
  assert.match(content, /id="chartPartCidade"/);
  assert.match(content, /Cidade de Origem dos Participantes Ativos/);
  assert.match(dashboard, /dashboardParticipantCityPairs\(part\)/);
  assert.match(dashboard, /_barH\('chartPartCidade'/);
});

test('Dashboard conta participantes atendidos uma vez por recorte da Agenda', () => {
  const dashboard = readProjectFile('IndexDashboard.html');
  const content = readProjectFile('IndexDashboardContent.html');
  const block = sourceBetween(dashboard, 'function dashAgendaParticipantesAtendidos(', 'function renderDashboardAgendaPeriodoResumo(');
  const context = vm.createContext({});
  vm.runInContext(block, context);

  const realizados = [
    { participanteKey: 'cadastro:1', realizado: true },
    { participanteKey: 'cadastro:1', realizado: true },
    { participanteKey: 'projeto:abc|id:22', realizado: true },
    { participanteKey: 'cadastro:3', realizado: false },
    { participanteKey: '', realizado: true }
  ];
  assert.equal(context.dashAgendaParticipantesAtendidos(realizados, (row) => row.realizado), 2);
  assert.match(content, /id="dashAgendaParticipantesAtendidos"/);
  assert.match(content, /Participantes atendidos/);
});

test('Dashboard identifica participante por cadastro e preserva fallback legado por protocolo', () => {
  const server = runFile('WebApp.gs');
  const idx = { participanteCadastroId: 0, projeto: 1, idParticipante: 2, participante: 3 };

  assert.equal(server.agendaDashboardParticipantKey_(['CAD-81', 'Estudo A', 'P-10', 'Pessoa A'], idx), 'cadastro:cad-81');
  assert.equal(server.agendaDashboardParticipantKey_(['', 'Estudo A', 'P-10', 'Pessoa A'], idx), 'projeto:estudo a|id:p-10');
  assert.equal(server.agendaDashboardParticipantKey_(['', 'Estudo A', '', 'Pessoa A'], idx), 'projeto:estudo a|nome:pessoa a');
  assert.equal(server.agendaDashboardParticipantKey_(['', 'Estudo A', '', ''], idx), '');
});

test('grafico de coordenadores abre projetos com o coordenador selecionado', () => {
  const dashboard = readProjectFile('IndexDashboard.html');
  const core = readProjectFile('IndexCoreScripts.html');
  const content = readProjectFile('IndexContentAfterDashboard.html');
  assert.match(content, /placeholder="[^"]*coordenador[^"]*"/);
  assert.match(core, /p\.coordenador/);
  assert.match(core, /projetoCorrespondeBusca_\(p, q\)/);
  assert.match(core, /filtro !== 'coordenador'/);
  assert.match(core, /normSelectValue\(p && p\.coordenador\) === coordenador/);
  assert.match(dashboard, /function dashOpenCoordinator\(coordenador\)/);
  // Dashboard na SPA: abre Projetos em memória e aplica o filtro do coordenador, sem recarregar a página.
  assert.match(dashboard, /dashWaitAndApply\('projetos'[\s\S]*projetosAplicarFiltroDashboard_\('coordenador', coordenador\)/);
  assert.doesNotMatch(dashboard, /dashOpenMainWithFilter|abrirModuloPrincipal|location\.href/);
  assert.match(dashboard, /_barH\('chartCoord',[\s\S]*dashOpenCoordinator\);/);
});

test('projetos disponibiliza impressao da lista exibida', () => {
  const content = readProjectFile('IndexContentAfterDashboard.html');
  const core = readProjectFile('IndexCoreScripts.html');
  assert.match(content, /class="btn-new proj-print-btn"/);
  assert.match(content, /onclick="imprimirProjetos\(\)"/);
  assert.match(core, /function imprimirProjetos\(\)/);
  assert.match(core, /window\.open\('', '_blank'\)/);
});

test('impressao de Projetos parte dos dados exibidos e separa o recrutamento por linha', () => {
  const core = readProjectFile('IndexCoreScripts.html');
  const rulesBlock = sourceBetween(core, 'function projetoClassificacaoStatus_(', 'function applyDashboardPendingFilter_(');
  const printBlock = sourceBetween(core, 'function imprimirProjetos(', 'var FASE_COLORS');
  const linhasBlock = sourceBetween(core, 'function projetoRecrutamentoDados_(', 'function projetoDetailValue(');
  const inputs = { searchProjetos: { value: 'alf' }, filterStatusProj: { value: '' } };
  let written = '';
  const context = vm.createContext({
    document: { getElementById: (id) => inputs[id] || null, querySelector: () => null },
    window: { open: () => ({ document: { open() {}, write(html) { written = html; }, close() {} } }) },
    esc: (value) => String(value).replace(/</g, '&lt;'),
    snack: (message) => { context.snackMessage = message; },
    projetoFaseLabel_: (fase) => 'Fase ' + fase,
    PROJ_GRUPOS: { ativos: 'Ativos', todos: 'Todos' },
    _projGrupo: 'ativos',
    _projFiltroDash: null,
    _projetosExibidos: []
  });
  vm.runInContext(rulesBlock + printBlock + linhasBlock, context);

  // A impressao nao depende do HTML da tabela.
  assert.doesNotMatch(printBlock, /querySelector(All)?\('tr|innerText|cloneNode/);
  context.imprimirProjetos();
  assert.equal(context.snackMessage, 'Não há projetos exibidos para imprimir.');
  assert.equal(written, '');

  context._projetosExibidos = [
    { nomeAbreviado: 'ALFA <1>', codigo: 'C-01', fase: 'III', especialidade: 'Oncologia', investigador: 'Dra. A', subInvestigador1: 'Dr. S',
      coordenador: 'Ana', patrocinador: 'Pat', cro: 'CRO X', centro: 'IPS', status: 'Recrutamento aberto',
      classificacaoStatus: 'ativo', participantesAtivos: 1, metaRecrutamento: 8, totalParticipantes: 7, falhasTriagem: 0 },
    { nomeAbreviado: 'GAMA', classificacaoStatus: 'concluido', status: 'Concluído', totalParticipantes: 7, falhasTriagem: 1 },
    { nomeAbreviado: 'DELTA', classificacaoStatus: 'nao_selecionado', status: 'Não selecionado', participantesAtivos: 4 }
  ];
  context.imprimirProjetos();
  assert.match(written, /Ativos · Busca: alf · 3 projetos/);
  assert.match(written, /<td>ALFA &lt;1><br>C-01<\/td><td>Fase III<\/td><td>Oncologia<\/td><td>Dra\. A<br>Sub: Dr\. S<br>Coord\.: Ana<\/td><td>Pat<br>CRO X<\/td>/);
  assert.match(written, />1 paciente ativo \(12,5%\)<\/div><div class="print-recruitment-line">Total: 7<\/div><div class="print-recruitment-line">Meta: 8<\/div>/);
  assert.match(written, />Projeto concluído<\/div><div class="print-recruitment-line">Total: 7<\/div><div class="print-recruitment-line">Falha de triagem: 1<\/div><\/div>/);
  assert.match(written, /<td>DELTA<\/td>[\s\S]*<td><div class="print-recruitment"><\/div><\/td><td>-<\/td><td>Não selecionado<\/td>/);
});
