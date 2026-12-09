'use strict';
/* global window, document */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readProjectFile } = require('../helpers/load-app-script');
const { loadPlaywright } = require('../helpers/playwright-runtime');

const CHART_URL = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.2/dist/chart.umd.min.js';

async function abrir(browser, chartOk) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  const chartRequests = [];
  page.on('pageerror', e => errors.push(e.message));
  // Rede bloqueada; só o Chart.js responde, com um substituto local (ou falha).
  await page.route('**/*', route => {
    if (route.request().url() !== CHART_URL) return route.abort();
    chartRequests.push(route.request().url());
    if (!chartOk) return route.abort();
    return route.fulfill({ contentType: 'application/javascript',
      body: 'window.Chart=function(c,cfg){this.config=cfg;this.data=cfg.data;this.options=cfg.options;this.destroy=function(){};this.update=function(){};};' });
  });
  await page.setContent('<!doctype html><html lang="pt-BR"><head><title>Dashboard sob demanda — QA local</title>' +
    readProjectFile('IndexStyles.html') + readProjectFile('IndexDashboardStyles.html') + '</head><body>' +
    readProjectFile('IndexDashboardContent.html').replace('class="page"', 'class="page active"') + '</body></html>');
  await page.evaluate(() => {
    window.requests = [];
    window.esc = v => String(v == null ? '' : v);
    window.projetoEstaAtivo_ = () => true;
    window.getCurrentPage = () => 'dashboard';
    function runner(success, failure) {
      return { withSuccessHandler: fn => runner(fn, failure), withFailureHandler: fn => runner(success, fn),
        getDashboardData: request => window.requests.push({ request, success, failure }) };
    }
    window.google = { script: { run: runner() } };
  });
  await page.addScriptTag({ content: readProjectFile('IndexDashboard.html').replace(/^\s*<script>/i, '').replace(/<\/script>\s*$/i, '') });
  return { page, errors, chartRequests };
}

test('Dashboard baixa o Chart.js só ao abrir, em paralelo com a consulta, e sobrevive à falha do CDN', async () => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  try {
    const ok = await abrir(browser, true);
    assert.equal(await ok.page.evaluate(() => typeof window.Chart), 'undefined', 'nada é baixado antes de abrir o Dashboard');
    assert.equal(ok.chartRequests.length, 0);
    await ok.page.evaluate(() => window.carregarDashboard(false));
    assert.equal(await ok.page.evaluate(() => window.requests.length), 1, 'a consulta não espera o script');
    await ok.page.evaluate(() => window.requests[0].success({ projetos: [], participantesResumo: { total: 7, ativos: 5, porProjeto: {}, cidades: {} } }));
    await ok.page.waitForFunction(() => document.getElementById('kpiPart').textContent === '7');
    assert.equal(await ok.page.evaluate(() => typeof window.Chart), 'function');
    assert.equal(await ok.page.locator('script[src="' + CHART_URL + '"]').count(), 1);
    await ok.page.evaluate(() => { window._dashLoadedAt = 0; window.carregarDashboard(true); });
    assert.equal(ok.chartRequests.length, 1, 'download único');
    assert.equal(ok.page.url(), 'about:blank');
    assert.deepEqual(ok.errors, []);
    await ok.page.close();

    const falha = await abrir(browser, false);
    await falha.page.evaluate(() => window.carregarDashboard(false));
    await falha.page.evaluate(() => window.requests[0].success({ projetos: [], participantesResumo: { total: 4, ativos: 2, porProjeto: {}, cidades: {} } }));
    await falha.page.waitForSelector('#dashErrorBox');
    assert.match(await falha.page.locator('#dashErrorBox').textContent(), /Chart\.js não carregou/);
    assert.equal(await falha.page.locator('script[src="' + CHART_URL + '"]').count(), 0, 'script com falha é removido');
    assert.equal(await falha.page.locator('#btnDashRefresh').isEnabled(), true);
    // Atualizar tenta baixar de novo.
    await falha.page.locator('#btnDashRefresh').click();
    await falha.page.waitForFunction(() => window.requests.length === 2);
    assert.equal(falha.chartRequests.length, 2);
    assert.deepEqual(falha.errors, []);
    await falha.page.close();
  } finally { await browser.close(); }
});
