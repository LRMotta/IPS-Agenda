'use strict';
/* global window, document */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadPlaywright } = require('../helpers/playwright-runtime');
const { agendaBrowserFixture } = require('../helpers/agenda-browser-fixture');

async function prepararMonitoria(page) {
  await page.evaluate(() => {
    window._agendaEditId = '';
    window._agendaDados.projetos = [
      { id: 'P1', nome: 'Estudo A', codigo: 'EA' },
      { id: 'P2', nome: 'Estudo B', codigo: 'EB' },
      { id: 'P3', nome: 'Estudo C', codigo: 'EC' }
    ];
    window._agendaDados.monitores = [
      { nome: 'Monitor X', projetos: ['Estudo A', 'Estudo B', 'Estudo C'] },
      { nome: 'Monitor Y', projetos: ['Estudo A', 'Estudo C'] }
    ];
    window.preencherAgendaSelect('agProjeto', window._agendaDados.projetos, '');
    window.preencherAgendaSelect('agSalaMonitoria', ['Sala 1', 'Sala 2'], '');
    document.getElementById('agTipo').innerHTML = '<option value=""></option><option value="Visita">Visita</option><option value="Monitoria">Monitoria</option>';
  });
}

function artefato(nome) {
  const dir = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, nome);
}

test('nova monitoria: estudos do monitor viram opções e seguem no envio', async () => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    const errors = await agendaBrowserFixture(page);
    await prepararMonitoria(page);
    await page.selectOption('#agTipo', 'Monitoria');
    const wrap = page.locator('#agEstudosExtrasWrap');
    assert.equal(await wrap.isVisible(), true);
    assert.match(await page.locator('#agEstudosExtrasHint').textContent(), /Escolha o protocolo e o monitor/);
    await page.selectOption('#agProjeto', 'Estudo A');
    await page.selectOption('#agMonitor1', 'Monitor X');
    const opcoes = page.locator('#agEstudosExtrasLista input[type="checkbox"]');
    assert.deepEqual(await opcoes.evaluateAll((els) => els.map((el) => el.value)), ['Estudo B', 'Estudo C']);
    await page.getByLabel('Estudo B — EB').check();
    await wrap.screenshot({ path: artefato('agenda-monitoria-multiestudos.png') });
    assert.deepEqual(await page.evaluate(() => window.coletarAgendaEvento().projetosAdicionais), ['Estudo B']);
    // Monitor 2 só vinculado a A e C: Estudo B deixa de valer e sai da seleção.
    await page.selectOption('#agMonitor2', 'Monitor Y');
    assert.deepEqual(await opcoes.evaluateAll((els) => els.map((el) => el.value)), ['Estudo C']);
    assert.deepEqual(await page.evaluate(() => window.coletarAgendaEvento().projetosAdicionais), []);
    // Fora da monitoria a seção some e nada vai no envio.
    await page.selectOption('#agTipo', 'Visita');
    assert.equal(await wrap.isVisible(), false);
    assert.deepEqual(await page.evaluate(() => window.coletarAgendaEvento().projetosAdicionais), []);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('Adicionar estudo abre nova monitoria com datas, sala e monitor e barra o estudo de origem', async () => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    const errors = await agendaBrowserFixture(page);
    await prepararMonitoria(page);
    await page.evaluate(() => {
      document.getElementById('agendaCreatePanel').classList.remove('open');
      const row = { id: 'MON-1', rowIndex: 7, tipo: 'Monitoria', projeto: 'Estudo A', status: 'Agendado', hora: '09:00',
        data: '12/10/2026', dataIso: '2026-10-12', monitorName: 'Monitor X', salaMonitoria: 'Sala 2',
        _periodoOperacional: { inicio: '2026-10-12', fim: '2026-10-14', ids: ['MON-1'] } };
      window.agendaFindEventoLocal_ = () => row;
      window.agendaLoadPeriodoOperacional_ = (_r, done) => done(row._periodoOperacional);
      window.agendaStorePeriodoOperacional_ = () => {};
      window.agendaFormularioEstaPronto_ = () => true;
      document.getElementById('agendaViewLista').innerHTML = window.agendaCardHtml(row, 'add-study-test');
    });
    await page.getByRole('button', { name: 'Mais ações', exact: true }).first().click();
    await page.getByRole('menuitem', { name: /Adicionar estudo/ }).click();
    assert.equal(await page.locator('#agendaCreatePanel.open').count(), 1);
    assert.deepEqual(await page.evaluate(() => ['agTipo', 'agData', 'agDataFim', 'agHora', 'agSalaMonitoria', 'agProjeto']
      .map((id) => document.getElementById(id).value)), ['Monitoria', '2026-10-12', '2026-10-14', '09:00', 'Sala 2', '']);
    await page.selectOption('#agProjeto', 'Estudo B');
    assert.equal(await page.locator('#agMonitor1').inputValue(), 'Monitor X');
    // O estudo de origem não aparece como adicional.
    assert.deepEqual(await page.locator('#agEstudosExtrasLista input').evaluateAll((els) => els.map((el) => el.value)), ['Estudo C']);
    await page.selectOption('#agProjeto', 'Estudo A');
    await page.evaluate(() => window.salvarAgendaEvento());
    assert.equal(await page.evaluate(() => window.calls.filter((c) => c.method === 'salvarNovoEventoCompleto').length), 0);
    assert.match(await page.locator('#errAgProjeto').textContent(), /diferente de Estudo A/);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('display da sala reúne os protocolos do mesmo monitor e sala no período', async () => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    const errors = await agendaBrowserFixture(page);
    const html = await page.evaluate(() => {
      const base = { tipo: 'Monitoria', status: 'Agendado', hora: '09:00', monitorName: 'Monitor X', salaMonitoria: 'Sala 2' };
      const eventos = [
        Object.assign({}, base, { id: 'M-A1', rowIndex: 7, projeto: 'Estudo A', dataIso: '2026-10-12' }),
        Object.assign({}, base, { id: 'M-A2', rowIndex: 8, projeto: 'Estudo A', dataIso: '2026-10-13' }),
        Object.assign({}, base, { id: 'M-C2', rowIndex: 9, projeto: 'Estudo C', dataIso: '2026-10-13' }),
        Object.assign({}, base, { id: 'M-B1', rowIndex: 10, projeto: 'Estudo B', dataIso: '2026-10-12' }),
        Object.assign({}, base, { id: 'M-D1', rowIndex: 11, projeto: 'Estudo D', dataIso: '2026-10-12', status: 'Cancelado' }),
        Object.assign({}, base, { id: 'M-E1', rowIndex: 12, projeto: 'Estudo E', dataIso: '2026-10-12', salaMonitoria: 'Sala 1' }),
        Object.assign({}, base, { id: 'M-F1', rowIndex: 13, projeto: 'Estudo F', dataIso: '2026-10-20' })
      ];
      window._agendaEventos = eventos;
      // formatDateBr vem do núcleo, fora do fixture da Agenda.
      window.formatDateBr = (iso) => String(iso || '').split('-').reverse().join('/');
      window.agendaFindEventoLocal_ = (id) => eventos.find((e) => e.id === id);
      window.agendaLoadPeriodoOperacional_ = (_r, done) => done({ inicio: '2026-10-12', fim: '2026-10-13', ids: [] });
      window.agendaStorePeriodoOperacional_ = (r, periodo) => { r._periodoOperacional = periodo; };
      let escrito = '';
      window.open = () => ({ document: { open() {}, write(value) { escrito += value; }, close() {} } });
      window.abrirDisplayMonitoriaAgendaCard('M-A1', 7);
      return escrito;
    });
    assert.ok(html);
    assert.deepEqual(errors, []);
    // Fonte externa bloqueada pela fixture; a conferência do layout dispensa a rede.
    // DOMParser não executa scripts; removê-los pelo DOM evita filtrar HTML por expressão regular.
    const semRede = await page.evaluate((fonte) => {
      const doc = new window.DOMParser().parseFromString(fonte, 'text/html');
      doc.querySelectorAll('script, link').forEach((no) => no.remove());
      return '<!DOCTYPE html>' + doc.documentElement.outerHTML;
    }, html);
    await page.setContent(semRede);
    assert.deepEqual(await page.locator('.protocol').allTextContents(), ['Estudo A', 'Estudo B', 'Estudo C']);
    assert.equal(await page.locator('.room').textContent(), 'Sala 2');
    assert.equal(await page.locator('.footer').textContent(), '12/10/2026 a 13/10/2026');
    await page.emulateMedia({ media: 'print' });
    await page.screenshot({ path: artefato('agenda-monitoria-display-multiestudos.png') });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
