'use strict';
/* global window, document */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadPlaywright } = require('../helpers/playwright-runtime');
const { agendaBrowserFixture } = require('../helpers/agenda-browser-fixture');
const { installMaterialIcons } = require('../helpers/material-icons');
let browser;
before(async () => { browser = await loadPlaywright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

// Relogio fixo: hoje e 04/10/2026; a semana atual vai de 28/09 a 04/10 e a janela de 21/09 a 11/10.
async function scenario(run, { width = 1280, loaded = true } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(3000);
    const errors = await agendaBrowserFixture(page);
    await installMaterialIcons(page);
    await page.evaluate((loaded) => {
      document.getElementById('agendaCreatePanel').classList.remove('open');
      window.calls.length = 0;
      window.agendaWindowedLoadingAtivo_ = () => true;
      window.agendaBootstrapWindowValido_ = () => true;
      window.applyAgendaFormData = () => true;
      window.agendaFormularioEstaPronto_ = () => true;
      window.row = (id, dataIso, extra) => ({ id, rowIndex: 2, dataIso, hora: '09:00', tipo: 'Visita', status: 'Agendado', participante: 'Pessoa ' + id, projeto: 'Estudo AB', visita: 'V1', ...extra });
      // Resposta da janela pedida pela chamada, com os eventos informados.
      window.reply = (call, events) => call.success({
        referenceData: {}, events, truncated: false,
        range: { loadedStart: call.args[0], loadedEndExclusive: call.args[1] },
      });
      window.loads = () => window.calls.filter((c) => c.method === 'getAgendaBootstrap');
      window.searches = () => window.calls.filter((c) => c.method === 'pesquisarAgendaHistorico');
      if (loaded) window.agendaAplicarEventos_([window.row('A', '2026-09-30'), window.row('B', '2026-10-01', { projeto: 'Estudo Z' }), window.row('C', '2026-10-07')], 'window', { inicio: '2026-09-21', fim: '2026-10-12' }, false);
      window.renderAgendaOperacional();
    }, loaded);
    await run(page);
    assert.deepEqual(errors, [], 'nenhum erro de JavaScript ou console');
  } finally { await context.close(); }
}

const state = (page) => page.evaluate(() => {
  const lista = document.getElementById('agendaViewLista');
  return {
    period: document.getElementById('agendaPeriodo').textContent,
    waiting: lista.classList.contains('ag-view-waiting'), inert: lista.inert, busy: lista.getAttribute('aria-busy'),
    text: lista.textContent, week: document.getElementById('agendaWeekGrid').textContent,
    loads: window.loads().length, searches: window.searches().length, offset: window._agendaWeekOffset,
  };
});

async function shot(page, name) {
  const dir = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, name + '.png') });
}

for (const width of [1280, 390]) {
  test('troca de semana avisa, acumula cliques e so a ultima resposta vale em ' + width + 'px', async () => {
    await scenario(async (page) => {
      const next = page.getByTitle('Próxima semana');
      await next.click();
      let s = await state(page);
      assert.equal(s.loads, 0, 'semana vizinha ja esta na memoria');
      assert.match(s.text, /Pessoa C/);
      const vizinha = s.period;
      await next.click();
      s = await state(page);
      assert.match(s.period, /· Carregando…$/);
      assert.notEqual(s.period.split(' · ')[0], vizinha);
      assert.deepEqual([s.waiting, s.inert, s.busy], [true, true, 'true']);
      assert.match(s.text, /Pessoa C/, 'a semana anterior continua visivel');
      await shot(page, 'agenda-troca-semana-' + width);
      await next.click();
      const starts = await page.evaluate(() => window.loads().map((c) => c.args[0]));
      assert.deepEqual(starts, ['2026-10-05', '2026-10-12'], 'segundo clique pede a semana seguinte');
      await page.evaluate(() => window.reply(window.loads()[0], [window.row('ATRASADA', '2026-10-14')]));
      assert.equal((await state(page)).waiting, true);
      await page.evaluate(() => window.reply(window.loads()[1], [window.row('NOVA', '2026-10-21')]));
      s = await state(page);
      assert.deepEqual([s.offset, s.waiting, s.inert, s.busy], [3, false, false, 'false']);
      assert.match(s.text, /Pessoa NOVA/);
      assert.doesNotMatch(s.period + s.text, /Carregando|ATRASADA/);
    }, { width });
  });
}

test('voltar a uma semana ja carregada encerra a espera e descarta a resposta', async () => {
  await scenario(async (page) => {
    await page.evaluate(() => { window.agendaNavWeek(2); window.agendaNavWeek(-1); });
    let s = await state(page);
    assert.deepEqual([s.offset, s.waiting], [1, false]);
    await page.evaluate(() => window.reply(window.loads()[0], [window.row('ATRASADA', '2026-10-14')]));
    s = await state(page);
    assert.equal(s.offset, 1);
    assert.match(s.text, /Pessoa C/);
  });
});

test('recarga durante a troca assume o destino; invalidacao de outra tela encerra a espera', async () => {
  await scenario(async (page) => {
    await page.evaluate(() => { window.agendaNavWeek(4); window.carregarAgendaEventosPorJanela_(true, null, { silent: true }); });
    assert.deepEqual(await page.evaluate(() => window.loads().map((c) => [c.args[0], c.args[2]])), [['2026-10-19', false], ['2026-10-19', true]]);
    await page.evaluate(() => window.reply(window.loads()[1], [window.row('N', '2026-10-28')]));
    assert.equal((await state(page)).offset, 4);
    await page.evaluate(() => { window.agendaNavWeek(4); window.invalidarAgendaEventosCliente_(); });
    const s = await state(page);
    assert.deepEqual([s.offset, s.waiting], [4, false]);
  });
});

test('antes da primeira carga nenhuma visao mostra dias livres', async () => {
  await scenario(async (page) => {
    for (const view of ['semana', 'lista']) {
      await page.evaluate((v) => window.agendaSetView(v), view);
      const s = await state(page);
      const text = view === 'semana' ? s.week : s.text;
      assert.match(text, /Carregando agenda/);
      assert.doesNotMatch(text, /livre/i);
    }
    await page.evaluate(() => { window.agendaAplicarEventos_([], 'window', { inicio: '2026-09-21', fim: '2026-10-12' }, false); window.agendaSetView('semana'); });
    assert.doesNotMatch((await state(page)).week, /Carregando/, 'agenda vazia de verdade aparece vazia');
  }, { loaded: false });
});

test('busca: uma letra mantem a semana na Lista e a Semana nao consulta o historico', async () => {
  await scenario(async (page) => {
    const input = page.locator('#agendaBusca');
    await input.fill('z');
    let s = await state(page);
    assert.match(s.text, /Digite mais uma letra/);
    assert.match(s.text, /Pessoa A/);
    assert.doesNotMatch(s.period, /Resultados/);
    await shot(page, 'agenda-busca-uma-letra');
    await page.evaluate(() => window.agendaSetView('semana'));
    assert.match(await input.getAttribute('placeholder'), /^Filtrar a semana/);
    await input.fill('estudo z');
    await page.clock.runFor(1000);
    s = await state(page);
    assert.equal(s.searches, 0);
    assert.match(s.week, /Pessoa B/);
    assert.doesNotMatch(s.week, /Pessoa A/);
    await page.evaluate(() => window.agendaSetView('lista'));
    assert.match(await input.getAttribute('placeholder'), /^Buscar no histórico/);
    s = await state(page);
    assert.equal(s.searches, 1, 'a busca comeca ao voltar para a Lista');
    assert.match(s.text, /Pesquisando/);
    // Ida e volta com a consulta em andamento nao a repete.
    await page.evaluate(() => { window.agendaSetView('semana'); window.agendaSetView('lista'); });
    assert.equal((await state(page)).searches, 1);
    await page.evaluate(() => window.searches()[0].success({ proximos: { items: [window.row('H', '2027-01-05')], nextCursor: null }, anteriores: { items: [], nextCursor: null } }));
    assert.match((await state(page)).text, /Pessoa H/);
  });
});

test('sair da Lista durante a digitacao dispensa a consulta e ela recomeca na volta', async () => {
  await scenario(async (page) => {
    await page.locator('#agendaBusca').fill('pessoa');
    await page.evaluate(() => window.agendaSetView('semana'));
    await page.clock.runFor(1000);
    assert.equal((await state(page)).searches, 0);
    await page.evaluate(() => window.agendaSetView('lista'));
    assert.equal((await state(page)).searches, 1);
  });
});

test('impressao identifica a semana filtrada e espera a semana carregar', async () => {
  await scenario(async (page) => {
    const result = await page.evaluate(() => {
      const printed = [];
      window.agendaAbrirJanelaImpressao = (_title, html) => printed.push(html);
      window.agendaSetView('semana');
      window.imprimirAgendaSemana();
      document.getElementById('agendaBusca').value = '<b>estudo z';
      window.imprimirAgendaSemana();
      window.agendaNavWeek(3);
      window.imprimirAgendaSemana();
      return { printed, message: window.notifications.at(-1) };
    });
    assert.equal(result.printed.length, 2);
    assert.doesNotMatch(result.printed[0], /Semana filtrada/);
    assert.match(result.printed[1], /Semana filtrada por &quot;&lt;b&gt;estudo z&quot;/);
    assert.match(result.message, /Aguarde a semana carregar/);
  });
});
