'use strict';
/* global window, document, dashboardPrintHtml, renderDashTransportChart_ */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { loadPlaywright } = require('../helpers/playwright-runtime');
const { readProjectFile, runFiles } = require('../helpers/load-app-script');
const { dashboardAgendaFixture } = require('../helpers/dashboard-agenda-fixture');
const { FakeSheet } = require('../helpers/fake-spreadsheet');

test('aba Transportes: recorte, KPIs, gráficos, nota de destino e impressão no desktop e celular', async t => {
  const f = dashboardAgendaFixture(), i = f.server.AGENDA_CFG.idx;
  f.server.transporteNormalizeTemperaturaFromCodex_ = runFiles(['TransporteCodexConfig.gs']).transporteNormalizeTemperaturaFromCodex_;
  const labs = new FakeSheet('LabCentral', [['ID', 'Nome', '', '', 'Cidade', '', '', '', 'País'],
    ['a', 'LABCORP (INDIANAPOLIS)', '', '', 'Indianapolis, IN', '', '', '', 'Estados Unidos'],
    ['b', 'LABCORP (TORRANCE)', '', '', 'Torrance, CA', '', '', '', 'Estados Unidos']]);
  f.server.getCodexSpreadsheet_ = () => ({ getSheetByName: name => name === 'LabCentral' ? labs : null });
  f.sheet.rows.splice(1);
  function add(date, eventStatus, slots, values) {
    const r = f.row(date, 'Visita', eventStatus, values);
    [i.c1, i.c2, i.c3].forEach((c, n) => {
      const slot = slots[n] || [];
      r[c.nome] = slot[0] || ''; r[c.status] = slot[1] || ''; r[c.destino] = slot[2] || '';
      r[c.material] = slot[3] || ''; r[c.temp] = slot[4] || '';
    });
    f.sheet.rows.push(r);
  }
  add('06/01/2026', 'Realizado', [['Pinex (Agendamento)', 'Enviado', 'Lab A', '', 'Congelado'], ['Pinex', 'Confirmado', 'Lab A', '', 'Congelado'],
    ['Ocasa', 'Entregue', 'Lab B', '', 'Ambiente']]);
  add('06/12/2026', 'Agendado', [['Marken', 'Agendado', 'Lab B', '', 'Congelado'], ['Marken', 'Não Agendado', 'Lab B', '', 'Refrigerado']]);
  add('07/01/2026', 'Realizado', [['DHL', 'Cancelado', 'Lab C']]);
  // Cosmo não tem nenhum envio com destino: os dois ficam fora do ranking de laboratórios, na nota.
  add('08/01/2026', 'Realizado', [['Marken', 'Entregue', '']], { projeto: 'Cosmo' });
  add('09/01/2026', 'Agendado', [['Marken', 'Agendado', '']], { projeto: 'Cosmo' });
  add('10/01/2026', 'Realizado', [['Marken', 'Entregue', '', 'Labcorp Indianápolis - Plasma: 2 x 1 mL']]);
  const summary = JSON.parse(JSON.stringify(f.server.getTransportesDashboardResumo_()));
  const agenda = JSON.parse(JSON.stringify(f.server.getAgendaDashboardResumo_()));
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  const realChart = process.env.DASHBOARD_CHART_JS_PATH;
  t.diagnostic(realChart ? 'Chart.js real local; rede bloqueada.' : 'Chart.js simulado; contratos e DOM. Defina DASHBOARD_CHART_JS_PATH para QA visual real.');
  try {
    for (const width of [1280, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', e => { if (['error', 'warning'].includes(e.type())) errors.push(e.text()); });
      await page.route('**/*', r => r.abort());
      await page.setContent('<!doctype html><html lang="pt-BR"><head><title>Transportes — QA local</title>' +
        readProjectFile('IndexStyles.html') + readProjectFile('IndexDashboardStyles.html') + '</head><body><main style="padding:16px">' +
        readProjectFile('IndexDashboardContent.html').replace('class="page"', 'class="page active"') + '</main></body></html>');
      await page.addScriptTag({ content: realChart ? fs.readFileSync(realChart, 'utf8') :
        'window.Chart=function(ctx,config){this.config=config;this.data=config.data;this.options=config.options;this.destroy=function(){};this.update=function(){};};' });
      await page.addScriptTag({ content: 'window.esc=v=>String(v==null?"":v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");' });
      await page.addScriptTag({ content: 'window.projetoEstaAtivo_=p=>p.classificacaoStatus==="ativo";window.codexNormText=v=>String(v||"").toLowerCase();' });
      await page.addScriptTag({ content: readProjectFile('IndexDashboard.html').replace(/^\s*<script>/i, '').replace(/<\/script>\s*$/i, '') });
      // Cada aba tem a sua RPC: Transportes não consulta a Agenda, e a Agenda não desenha transportes.
      await page.evaluate(([s, ag]) => {
        window.__rpcs = [];
        const run = (ok, fail) => ({ withSuccessHandler: fn => run(fn, fail), withFailureHandler: fn => run(ok, fn),
          getDashboardTransportesData: () => { window.__rpcs.push('transportes'); setTimeout(() => ok({ secoes: { transportes: true }, transportesResumo: s }), 0); },
          getDashboardAgendaData: () => { window.__rpcs.push('agenda'); setTimeout(() => ok({ secoes: { agenda: true }, agendaResumo: ag }), 0); } });
        window.google = { script: { run: run() } };
        window.dashAtivarAba('transportes');
      }, [summary, agenda]);
      await page.waitForFunction(() => document.getElementById('dashPanelStatus-transportes').hidden);
      assert.deepEqual(await page.evaluate(() => window.__rpcs), ['transportes']);
      assert.equal(page.url(), 'about:blank');
      assert.equal(await page.getByRole('tab', { name: 'Agenda', exact: true }).isVisible(), true);
      assert.equal(await page.getByRole('tab', { name: 'Transportes', exact: true }).getAttribute('aria-selected'), 'true');
      assert.equal(await page.getByRole('tabpanel', { name: 'Transportes' }).isVisible(), true);
      assert.equal(await page.locator('#dashTransportesBlock').isVisible(), true);
      assert.equal(await page.locator('#dashTranspPeriodoAtual').textContent(), '2026');
      const chartIds = ['chartTranspTemperatura', 'chartTranspEvolucao', 'chartTranspCouriers', 'chartTranspLabs', 'chartTranspProtocolos'];
      const desenhados = await page.evaluate(() => Object.keys(window._dashCharts));
      for (const id of chartIds) assert.ok(desenhados.includes(id), id + ' desenhado ao abrir a aba');

      // KPIs do ano: 4 realizados de 8, 3 congelados, 1 internacional (LABCORP) e a fotografia de hoje.
      assert.equal(await page.locator('#dashTranspRealizados').textContent(), '4');
      assert.equal(await page.locator('#dashTranspRealizadosApoio').textContent(), '4 previstos · 8 envios no período');
      assert.equal(await page.locator('#dashTranspCongelados').textContent(), '38%');
      assert.match(await page.locator('#dashTranspCongeladosApoio').textContent(), /^3 envios com gelo seco de 8 · 3 sem temperatura$/);
      assert.equal(await page.locator('#dashTranspInternacionais').textContent(), '1');
      assert.match(await page.locator('#dashTranspInternacionaisApoio').textContent(), /100% dos envios com país · 0 nacionais · 7 sem país identificado/);
      assert.equal(await page.locator('#dashTranspFoto').textContent(), '1');
      assert.equal(await page.locator('#dashTranspFotoApoio').textContent(), '1 coleta não agendada · 1 aguardando confirmação');
      assert.equal(await page.locator('#dashTranspFoto').evaluate(el => el.closest('.dash-kpi').classList.contains('dash-kpi-alerta')), false);
      const columns = await page.locator('#dashTranspKpis').evaluate(el => window.getComputedStyle(el).gridTemplateColumns.split(' ').length);
      assert.equal(columns, width === 390 ? 2 : 4);

      // Laboratórios: só identificados; o restante vai para a nota.
      const labsChart = await page.evaluate(() => {
        const c = window._dashCharts.chartTranspLabs;
        return { labels: c.data.labels, series: c.data.datasets.map(d => d.label), stacked: c.options.scales.x.stacked,
          total: c.data.datasets.reduce((n, d) => n + d.data.reduce((a, b) => a + b, 0), 0) };
      });
      assert.deepEqual(labsChart.labels, ['Lab B', 'Lab A', 'LABCORP (INDIANAPOLIS)']);
      assert.deepEqual(labsChart.series, ['Realizados', 'Previstos']);
      assert.equal(labsChart.stacked, true);
      assert.equal(labsChart.total, 6);
      const couriersTotal = await page.evaluate(() => window._dashCharts.chartTranspCouriers.data.datasets
        .reduce((n, d) => n + d.data.reduce((a, b) => a + b, 0), 0));
      assert.equal(couriersTotal, 8, 'couriers = laboratórios identificados + nota');
      const nota = page.locator('#dashTranspDestinoNota');
      assert.equal(await nota.isVisible(), true);
      assert.equal(await nota.textContent(), 'Nota: 2 envios históricos sem laboratório identificado na Agenda não estão exibidos neste ranking (1 realizado, 1 previsto).');
      await page.locator('#chartTranspLabsData summary').click();
      const tabela = await page.locator('#chartTranspLabsData').innerText();
      assert.ok(tabela.includes('LABCORP (INDIANAPOLIS)'));
      assert.ok(!tabela.includes('Destino não identificado') && !tabela.includes('Sem destino'));
      assert.deepEqual(await page.evaluate(() => window._dashCharts.chartTranspCouriers.data.labels), ['Marken', 'Pinex', 'Ocasa']);
      assert.deepEqual(await page.evaluate(() => window._dashCharts.chartTranspEvolucao.data.labels.length), 12);
      assert.deepEqual(await page.evaluate(() => window._dashCharts.chartTranspProtocolos.data.labels), ['Aurora', 'Cosmo']);
      assert.ok((await page.evaluate(() => window._dashCharts.chartTranspTemperatura.data.labels)).includes('Não informada'));

      // Mês de dezembro: só Marken para Lab B, sem nota; a evolução continua mensal do ano.
      await page.getByRole('combobox', { name: 'Período', exact: true }).selectOption('mes');
      await page.getByRole('combobox', { name: 'Mês', exact: true }).selectOption('12');
      assert.equal(await page.locator('#dashTranspPeriodoAtual').textContent(), 'Dez/2026');
      assert.deepEqual(await page.evaluate(() => window._dashCharts.chartTranspCouriers.data.labels), ['Marken']);
      assert.deepEqual(await page.evaluate(() => window._dashCharts.chartTranspLabs.data.labels), ['Lab B']);
      assert.equal(await nota.isVisible(), false);
      assert.equal(await page.locator('#dashTranspRealizados').textContent(), '0');
      assert.equal(await page.evaluate(() => window._dashCharts.chartTranspEvolucao.data.labels.length), 12);
      assert.match(await page.locator('#chartTranspEvolucaoTitle').textContent(), /por mês · 2026/);
      // Global: evolução por ano, sem nova consulta.
      await page.getByRole('combobox', { name: 'Período', exact: true }).selectOption('global');
      assert.equal(await page.getByRole('combobox', { name: 'Ano', exact: true }).isVisible(), false);
      assert.deepEqual(await page.evaluate(() => window._dashCharts.chartTranspEvolucao.data.labels), ['2026']);
      assert.deepEqual(await page.evaluate(() => window.__rpcs), ['transportes']);
      // Mês sem transportes: zeros e gráficos vazios.
      await page.getByRole('combobox', { name: 'Período', exact: true }).selectOption('mes');
      await page.getByRole('combobox', { name: 'Mês', exact: true }).selectOption('3');
      assert.equal(await page.evaluate(() => !!window._dashCharts.chartTranspCouriers), false);
      assert.ok((await page.locator('#chartTranspLabsData').textContent()).includes('Sem laboratórios identificados'));
      assert.equal(await page.locator('#dashTranspCongelados').textContent(), '—');
      await page.getByRole('combobox', { name: 'Período', exact: true }).selectOption('ano');

      const help = page.locator('#dashTransportHelp');
      assert.equal(await help.getAttribute('open'), null);
      await help.locator('summary').press('Enter');
      assert.equal(await help.getAttribute('open'), '');
      const helpText = await help.innerText();
      assert.ok(helpText.includes('um agendamento pode ter vários transportes'));
      assert.ok(helpText.includes('Protocolos com dois ou mais laboratórios possíveis não são inferidos'));
      assert.ok(helpText.includes('não aparecem como barra no ranking de laboratórios'));
      assert.ok(!helpText.includes('Backup não incluído'));
      await help.locator('summary').press('Enter');

      if (width === 390) {
        const copy = page.getByRole('button', { name: /^Copiar gráfico Laboratórios de destino/ });
        assert.equal(await copy.isVisible(), true);
        assert.equal(await copy.locator('span').last().evaluate(el => window.getComputedStyle(el).display), 'none');
      }
      if (width === 1280) {
        const tops = await page.locator('.dash-transport-grid').first().evaluate(el =>
          Array.from(el.children).map(card => card.querySelector('.chart-wrap').getBoundingClientRect().top));
        assert.ok(Math.abs(tops[0] - tops[1]) < 2, 'gráficos lado a lado alinhados');
      }
      await page.evaluate(() => renderDashTransportChart_('chartTranspLabs', Array.from({ length: 10 }, (_, n) =>
        ({ label: 'Laboratório ' + n, realizados: 200 + n, previstos: 30, value: 230 + n }))));
      assert.equal(await page.locator('#chartTranspLabs').evaluate(el => el.parentElement.style.height), '352px');
      if (realChart) {
        const ticks = await page.evaluate(() => window._dashCharts.chartTranspLabs.scales.x.ticks.map(tick => tick.value));
        assert.ok(ticks.length <= 6, 'Escala legível mesmo com totais grandes');
        assert.ok(ticks.every(Number.isInteger));
      }
      await page.getByRole('combobox', { name: 'Período', exact: true }).selectOption('ano');

      const print = await page.evaluate(() => dashboardPrintHtml());
      assert.ok(print.includes('Dashboard Gerencial · Transportes'));
      assert.ok(print.includes('Indicadores de Transportes · Recorte: 2026'));
      assert.ok(print.includes('Laboratórios de destino · 2026'));
      assert.ok(print.includes('Envios por temperatura'));

      const artifacts = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
      fs.mkdirSync(artifacts, { recursive: true });
      const captureHeight = Math.ceil(await page.locator('#dashTransportesBlock').evaluate(e => e.getBoundingClientRect().height)) + 40;
      await page.setViewportSize({ width, height: Math.max(900, captureHeight) });
      await page.locator('#dashTransportesBlock').screenshot({ path: path.join(artifacts, 'dashboard-transports-' + width + '.png') });
      await page.setViewportSize({ width, height: 900 });

      await page.evaluate(() => window.dashboardSectionAvailability_('dashTransportesBlock', false));
      assert.equal(await page.locator('#dashTranspRealizados').textContent(), 'Dados indisponíveis');
      await page.evaluate(() => window.dashboardSectionAvailability_('dashTransportesBlock', true));

      // A Agenda continua com a própria RPC e sem a seção de transportes.
      await page.getByRole('tab', { name: 'Agenda', exact: true }).click();
      await page.waitForFunction(() => document.getElementById('dashPanelStatus-agenda').hidden);
      assert.deepEqual(await page.evaluate(() => window.__rpcs), ['transportes', 'agenda']);
      assert.equal(await page.locator('#dashAgendaBlock').isVisible(), true);
      assert.equal(await page.getByRole('heading', { name: 'Transportes de amostras', exact: true }).count(), 0);
      assert.equal(await page.locator('#dashAgendaBlock canvas[id*="Courier"], #dashAgendaBlock canvas[id*="TransportLabs"]').count(), 0);
      await page.getByRole('tab', { name: 'Agenda', exact: true }).press('ArrowRight');
      assert.equal(await page.getByRole('tab', { name: 'Transportes', exact: true }).evaluate(el => el === document.activeElement), true);
      assert.equal(await page.locator('#dashTransportesBlock').isVisible(), true);

      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      t.diagnostic(`${width}px: aba Transportes ${captureHeight - 40}px; recortes trocados sem nova consulta.`);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});
