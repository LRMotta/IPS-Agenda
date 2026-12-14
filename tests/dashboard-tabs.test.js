'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readProjectFile } = require('./helpers/load-app-script');

const RPCS = ['getDashboardData', 'getDashboardAgendaData', 'getDashboardTransportesData', 'getDashboardRegulatorioData', 'getDashboardEstoqueData'];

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
  ['Agenda:renderDashboardAgendaSecao_', 'Transportes:renderDashboardTransportesSecao_', 'Regulatorio:renderDashboardRegulatorio_', 'Estoque:renderDashboardEstoqueSecao_'].forEach(item => {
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
  assert.equal(f.node('page-dashboard').attrs['data-print-title'], 'Dashboard Gerencial · Agenda');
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

test('Transportes tem aba própria, entre Agenda e Regulatório, consultada só na primeira visita', () => {
  const f = fixture();
  assert.deepEqual(Array.from(f.context.DASH_ABAS), ['projetos', 'agenda', 'transportes', 'regulatorio', 'estoque']);
  assert.equal(f.context.DASH_ABA_ROTULOS.agenda, 'Agenda');
  assert.equal(f.context.DASH_ABA_ROTULOS.transportes, 'Transportes');
  f.context.dashAtivarAba('agenda');
  f.context.dashTabsTecla({ key: 'ArrowRight', preventDefault() {} });
  assert.equal(f.context._dashAba, 'transportes');
  assert.deepEqual(f.methods(), ['getDashboardAgendaData', 'getDashboardTransportesData']);
  assert.equal(f.node('dashPanel-transportes').hidden, false);
  assert.equal(f.node('dashTab-transportes').attrs['aria-selected'], 'true');
  assert.equal(f.node('page-dashboard').attrs['data-print-title'], 'Dashboard Gerencial · Transportes');
  f.requests[1].success({ secao: 'transportes', secoes: { transportes: true }, transportesResumo: { periodos: { version: 1 } } });
  assert.equal(f.renders.at(-1).aba, 'transportes');
  assert.ok(f.storage['codexDashboardData:transportes:v4']);
  f.context.dashTabsTecla({ key: 'ArrowRight', preventDefault() {} });
  assert.equal(f.context._dashAba, 'regulatorio');
  f.context.dashTabsTecla({ key: 'ArrowLeft', preventDefault() {} });
  assert.equal(f.context._dashAba, 'transportes');
  assert.equal(f.methods().filter(m => m === 'getDashboardTransportesData').length, 1, 'volta à aba dentro do TTL não consulta de novo');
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
  context._barH = (id, labels, datasets, click, stacked) => { charts[id] = { labels: Array.from(labels), data: Array.from(datasets[0].data), series: Array.from(datasets, (ds) => ds.label), stacked: !!stacked, totais: Array.from(labels).map((_, i) => datasets.reduce((t, ds) => t + ds.data[i], 0)) }; };
  context._setChartHeight = () => {};
  context.dashboardDrawEmptyChart_ = (canvas, message) => vazios.push([canvas.id, message]);
  context.bindDashboardChartCopyButtons = () => {};
  const resumo = {
    projetos: { andamento: 5, coordenador: 1, fichaPendente: 2 },
    relatorios: { comPrazo: 2, emDia: 0, proximos: 1, vencidos: 1, aguardaFinal: 1, fichaPendente: 2, noPrazoPct: 50 },
    submissoes: { andamento: 3, aSubmeter: 1, emAnalise: 1, pendencia: 1, atrasadas: 1 },
    tempos: { inicial: { n: 2, mediana: 37.5, recenteN: 1, recenteMediana: 35 }, emendas: { n: 1, mediana: 27, origem: 'cep' } },
    cartas: { ano: '2026', emitidas: 2, ultima: 'IPS/Reg. 009/2026', semEnvio: 1 },
    perfil: { total: 4, participante: 2, coordenador: 1, papelNaoInformado: 0, cepUcs: 2, cepOutro: 1, cepNaoInformado: 1 },
    susars: { abertos: 3, assinatura: 1, projetos: 4, situacao: { emDia: 1, assinatura: 1, fazer: 1, aguardando: 1, dispensado: 1 } },
    equipeGcp: { ativos: 10, equipe: 6, medicos: 4, emDia: 6, comPendencia: 4, vencidos: 1, proximos: 2, assinatura: 1, pendentes: 1 },
    calendario: { atrasados: 1, meses: [['2026-12', 1], ['2027-01', 0], ['2027-02', 2], ['2027-03', 0], ['2027-04', 0], ['2027-05', 0]].map(([mes, n]) => ({ mes, n })), depois: 1, prorrogados: 1 },
    periodos: { version: 1, hoje: '2026-12-07', origemEmendas: 'cep', anosDisponiveis: ['2026', '2025'],
      global: { cartas: { emitidas: 3, semEnvio: 1, ultima: 'IPS/Reg. 009/2026' }, cartasTipo: { outro: 2, emenda: 1 }, entregas: { inicial: 2, emenda: 1, susar: 2 },
        tempos: { inicial: { n: 2, mediana: 37.5 }, emendas: { n: 1, mediana: 27 } } },
      anos: {
        2026: { cartas: { emitidas: 2, semEnvio: 1, ultima: 'IPS/Reg. 009/2026' }, cartasTipo: { outro: 2 }, entregas: { inicial: 1, emenda: 1, parcial: 2, susar: 2 },
          tempos: { inicial: { n: 1, mediana: 35 }, emendas: { n: 1, mediana: 27 } } },
        2025: { cartas: { emitidas: 1, ultima: 'IPS/Reg. 030/2025' }, cartasTipo: { emenda: 1 }, entregas: { inicial: 1 }, tempos: { inicial: { n: 1, mediana: 40 } } }
      },
      meses: {
        '2026-03': { cartas: { emitidas: 1, ultima: 'IPS/Reg. 007/2026' }, cartasTipo: { outro: 1 }, entregas: { parcial: 2 } },
        '2026-07': { entregas: { inicial: 1 }, tempos: { inicial: { n: 1, mediana: 35 } } },
        '2026-11': { entregas: { emenda: 1, susar: 2 }, tempos: { emendas: { n: 1, mediana: 27 } } }
      } }
  };
  assert.equal(context.renderDashboardRegulatorio_({ secoes: { regulatorio: true }, regulatorioResumo: resumo }), true);
  assert.equal(node('dashRegProjetos').textContent, '5');
  assert.equal(node('dashRegProjetosApoio').textContent, '1 como coordenador · 2 com cadastro pendente');
  assert.equal(node('dashRegRelatorios').textContent, '50%');
  assert.equal(node('dashRegRelatoriosApoio').textContent, '1 atrasado · 1 próximo em 45 dias · 1 aguarda o final · 1 com ciclo prorrogado (+6 meses)');
  assert.equal(node('dashRegRelatorios:card').classes['dash-kpi-alerta'], true);
  assert.equal(node('dashRegSubmissoesApoio').textContent, '1 com pendência do CEP · 1 com prazo vencido');
  // Recorte padrão: o ano corrente, com a comparação do ano anterior no apoio.
  assert.equal(node('dashRegPeriodoAtual').textContent, '2026');
  assert.equal(node('dashRegPeriodAno').value, '2026');
  assert.equal(node('dashRegPeriodMes').style.display, 'none');
  assert.equal(node('dashRegTempo').textContent, '35 dias');
  assert.equal(node('dashRegTempoApoio').textContent, 'n = 1 · 2025: 40 dias · emendas: 27 dias');
  assert.equal(node('dashRegCartasLbl').textContent, 'Cartas emitidas em 2026');
  assert.equal(node('dashRegCartas').textContent, '2');
  assert.equal(node('dashRegCartasApoio').textContent, 'Última: IPS/Reg. 009/2026 · 1 sem envio');
  assert.deepEqual(charts.chartRegCartasTipo.labels, ['Relatórios', 'Emendas', 'Desvio, violação ou EAG', 'Submissões', 'Notificações', 'Outras']);
  assert.deepEqual(charts.chartRegCartasTipo.data, [0, 0, 0, 0, 0, 2]);
  // Ano: Jan..Dez empilhado por tipo de entrega.
  assert.equal(charts.chartRegProducao.labels.length, 12);
  assert.equal(charts.chartRegProducao.stacked, true);
  assert.deepEqual(charts.chartRegProducao.series, ['Relatórios parciais', 'Relatórios finais', 'Submissões iniciais', 'Emendas', 'Atas SUSAR concluídas']);
  assert.deepEqual(charts.chartRegProducao.totais, [0, 0, 2, 0, 0, 0, 1, 0, 0, 0, 3, 0]);
  // Atas de SUSAR: ciclos em aberto e apoio, sem destaque pelo relatório CEP (independentes desde 11/12/2026).
  assert.equal(node('dashRegSusars').textContent, '3');
  assert.equal(node('dashRegSusarsApoio').textContent, '1 em assinatura · 4 projetos acompanhados');
  assert.equal(node('dashRegSusars:card').classes['dash-kpi-alerta'], false, 'a ata não herda o prazo do relatório');
  assert.deepEqual(charts.chartRegSusars.labels, ['Em dia', 'Em assinatura', 'A fazer / Conferir', 'Aguardando 1º SUSAR', 'Dispensados — Note to File']);
  assert.deepEqual(charts.chartRegSusars.data, [1, 1, 1, 1, 1]);
  // Currículos e GCP: profissionais ativos com pendência; destaque com vencido ou pendente sem data.
  assert.equal(node('dashRegGcp').textContent, '4');
  assert.equal(node('dashRegGcpApoio').textContent, '1 vencido · 2 próximos · 1 em assinatura · 1 pendente');
  assert.equal(node('dashRegGcp:card').classes['dash-kpi-alerta'], true);
  // Fotografia de hoje.
  assert.deepEqual(charts.chartRegRelatorios.data, [0, 1, 1, 1, 2]);
  assert.deepEqual(charts.chartRegSubmissoes.labels, ['A submeter / Equipe', 'Submetidas em análise', 'Com pendência do CEP']);
  assert.deepEqual(charts.chartRegCalendarioRelatorios.labels, ['Atrasados', 'Dez/2026', 'Jan/2027', 'Fev/2027', 'Mar/2027', 'Abr/2027', 'Mai/2027']);
  assert.deepEqual(charts.chartRegCalendarioRelatorios.data, [1, 1, 0, 2, 0, 0, 0]);
  assert.match(node('chartRegCalendarioRelatoriosNote').textContent, /1 vence depois. 1 estudo com ciclo prorrogado/);
  // Perfil ético em dois gráficos, cada um somando os projetos uma vez. "Não informado" (zero) some; "CEP não informado" aparece.
  assert.equal(charts.chartRegPerfil, undefined);
  assert.deepEqual(charts.chartRegPapel.labels, ['Centro participante', 'Coordenador ou unicêntrico']);
  assert.deepEqual(charts.chartRegCep.labels, ['CEP-UCS', 'Outro CEP', 'CEP não informado']);
  assert.equal(charts.chartRegCep.data.reduce((a, b) => a + b), resumo.perfil.total);
  assert.equal(node('dashPanelStatus-regulatorio').hidden, true);

  // Troca de recorte: só redesenha no navegador (não há google.script.run neste contexto).
  const fotografia = JSON.stringify([charts.chartRegRelatorios, charts.chartRegCalendarioRelatorios, charts.chartRegPapel, node('dashRegProjetos').textContent]);
  node('dashRegPeriodTipo').value = 'mes'; node('dashRegPeriodAno').value = '2026'; node('dashRegPeriodMes').value = '3';
  context.onDashRegPeriodChange();
  assert.equal(node('dashRegPeriodoAtual').textContent, 'Mar/2026');
  assert.equal(node('dashRegPeriodMes').style.display, '');
  assert.equal(node('dashRegCartasLbl').textContent, 'Cartas emitidas em Mar/2026');
  assert.equal(node('dashRegCartasApoio').textContent, 'Última: IPS/Reg. 007/2026');
  assert.equal(node('dashRegTempo').textContent, '—');
  assert.equal(node('dashRegTempoApoio').textContent, 'Sem aprovações no período');
  assert.deepEqual(charts.chartRegProducao.labels, ['Relatórios parciais', 'Relatórios finais', 'Submissões iniciais', 'Emendas', 'Atas SUSAR concluídas']);
  assert.deepEqual(charts.chartRegProducao.data, [2, 0, 0, 0, 0]);
  node('dashRegPeriodTipo').value = 'global';
  context.onDashRegPeriodChange();
  assert.equal(node('dashRegPeriodAno').style.display, 'none');
  assert.equal(node('dashRegCartasLbl').textContent, 'Cartas emitidas');
  assert.equal(node('dashRegCartas').textContent, '3');
  assert.equal(node('dashRegTempoApoio').textContent, 'n = 2 · Últimos 12 meses: 35 dias · emendas: 27 dias');
  assert.deepEqual(charts.chartRegProducao.labels, ['2025', '2026']);
  assert.deepEqual(charts.chartRegProducao.totais, [1, 6]);
  assert.equal(JSON.stringify([charts.chartRegRelatorios, charts.chartRegCalendarioRelatorios, charts.chartRegPapel, node('dashRegProjetos').textContent]), fotografia);
  // Mês sem nada: zeros e vazios, sem erro.
  node('dashRegPeriodTipo').value = 'mes'; node('dashRegPeriodMes').value = '1';
  context.onDashRegPeriodChange();
  assert.equal(node('dashRegCartas').textContent, '0');
  assert.ok(vazios.some(([canvasId, msg]) => canvasId === 'chartRegProducao' && msg === 'Sem entregas no período'));
  node('dashRegPeriodTipo').value = 'ano';
  context.onDashRegPeriodChange();
  // Sem atraso, sem destaque.
  context.renderDashboardRegulatorio_({ regulatorioResumo: Object.assign({}, resumo, { relatorios: Object.assign({}, resumo.relatorios, { vencidos: 0, comPrazo: 1, noPrazoPct: 100 }) }) });
  assert.equal(node('dashRegRelatorios:card').classes['dash-kpi-alerta'], false);
  // Resumo em cache de antes das atas de SUSAR: zero, sem destaque e sem erro.
  context.renderDashboardRegulatorio_({ regulatorioResumo: Object.assign({}, resumo, { susars: undefined, equipeGcp: undefined }) });
  assert.equal(node('dashRegSusars').textContent, '0');
  assert.equal(node('dashRegSusars:card').classes['dash-kpi-alerta'], false);
  // Antes de Currículos e GCP: zero e sem destaque. Todos em dia: o apoio diz isso.
  assert.equal(node('dashRegGcp').textContent, '0');
  assert.equal(node('dashRegGcpApoio').textContent, 'Nenhum profissional controlado');
  assert.equal(node('dashRegGcp:card').classes['dash-kpi-alerta'], false);
  context.renderDashboardRegulatorio_({ regulatorioResumo: Object.assign({}, resumo, { equipeGcp: { ativos: 9, emDia: 9, comPendencia: 0 } }) });
  assert.equal(node('dashRegGcpApoio').textContent, 'Todos os 9 ativos em dia');
  context.renderDashboardRegulatorio_({ regulatorioResumo: Object.assign({}, resumo, { susars: undefined }) });
  assert.ok(vazios.some(([canvasId, msg]) => canvasId === 'chartRegSusars' && msg === 'Nenhum projeto com SUSARs configurado'));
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
  indicadores.length = 0;
  context.dashOpenKpi('reg-susars');
  assert.deepEqual(indicadores, ['susars']);
  indicadores.length = 0;
  context.dashOpenKpi('reg-gcp');
  assert.deepEqual(indicadores, ['gcp']);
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
  assert.match(regulatorio, /REG_INDICADORES_DASHBOARD = \['estudos', 'relatorios', 'emendas', 'tempos', 'cartas', 'susars', 'gcp'\]/);
});
