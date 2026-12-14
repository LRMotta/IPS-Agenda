'use strict';
/* global document, window, carregarMedicos */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadPlaywright } = require('../helpers/playwright-runtime');
const { readProjectFile } = require('../helpers/load-app-script');
const { contentAccessibilitySource } = require('../helpers/content-accessibility-source');
const source = contentAccessibilitySource(['appSyncNavAccessibility', 'toggleNavCadastros', 'toggleNavEstoque',
  'setMobileNav', 'toggleMobileNav', 'closeMobileNav', 'appMobileNavKeydown', 'irPara']);
for (const width of [1280, 390]) test('menu acessível por teclado em ' + width + 'px', async () => {
  // Browser plugin not available. Rede e serviços Google isolados na fixture local.
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (['error', 'warning'].includes(msg.type())) errors.push(msg.text()); });
    await page.route('**/*', route => route.abort());
    await page.setContent('<!doctype html><html lang="pt-BR"><head><title>IPS — menu local</title>' +
      readProjectFile('IndexStyles.html') + readProjectFile('IndexStylesAfterDashboard.html') +
      '</head><body>' + readProjectFile('IndexContent.html') + '</div></div></body></html>');
    await page.addScriptTag({ content: source + `
      var APP_USER_NAVIGATED = false;
      function appConfirmNavigationIfDirty() { return true; }
      function isEmbeddedModuleEnabled() { return false; }
      function setCurrentPage(page) { return page; }
      function resetAppScrollPosition() {}
      function getRoutePageConfig(page) { return { label: page === 'medicos' ? 'Médicos' : 'Pendências', icon: 'person' }; }
      function carregarMedicos() {} function carregarPendencias() {} function updateFloatingAddButton() {}
      document.addEventListener('keydown', appMobileNavKeydown);
      window.addEventListener('resize', function() { setMobileNav(document.body.classList.contains('mobile-nav-open')); });
      appSyncNavAccessibility(); setMobileNav(false);
    ` });
    assert.equal(page.url(), 'about:blank');
    assert.equal(await page.title(), 'IPS — menu local');
    assert.ok((await page.locator('body').innerText()).includes('Agenda'));
    assert.equal(await page.locator('nextjs-portal, vite-error-overlay').count(), 0);
    if (width < 900) {
      assert.equal(await page.locator('#appNavDrawer').getAttribute('inert'), '');
      await page.locator('#mobileMenuBtn').focus();
      await page.keyboard.press('Enter');
      assert.equal(await page.locator('#mobileMenuBtn').getAttribute('aria-expanded'), 'true');
      assert.equal(await page.locator('.nav-item').first().evaluate(el => document.activeElement === el), true);
    }
    await page.locator('#navCadastrosToggle').focus();
    await page.keyboard.press('Space');
    assert.equal(await page.locator('#navCadastrosToggle').getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('#navCadastrosBody').getAttribute('inert'), null);
    await page.locator('#navEstoqueToggle').focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#navCadastrosToggle').getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('#navCadastrosBody').getAttribute('inert'), '');
    assert.equal(await page.locator('#navEstoqueToggle').getAttribute('aria-expanded'), 'true');
    await page.locator('#navCadastrosToggle').focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#navEstoqueBody').getAttribute('inert'), '');
    await page.getByRole('button', { name: 'Médicos', exact: true }).focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('.nav-item.active').getAttribute('aria-current'), 'page');
    assert.equal(await page.getByRole('heading', { level: 1, name: 'Médicos', exact: true }).count(), 1);
    assert.equal(await page.getByRole('textbox', { name: 'Buscar médicos' }).count(), 1);
    if (width < 900) {
      assert.equal(await page.locator('#mobileMenuBtn').evaluate(el => document.activeElement === el), true);
      await page.keyboard.press('Enter');
      await page.locator('#appNavDrawer button').filter({ hasText: 'Transp. Amostras antigo' }).focus();
      await page.keyboard.press('Tab');
      assert.equal(await page.locator('#mobileMenuBtn').evaluate(el => document.activeElement === el), true);
      await page.keyboard.press('Shift+Tab');
      assert.ok(await page.evaluate(() => document.activeElement.textContent.includes('Transp. Amostras antigo')));
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#appNavDrawer').getAttribute('inert'), '');
      assert.equal(await page.locator('#mobileMenuBtn').evaluate(el => document.activeElement === el), true);
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.waitForFunction(() => !document.getElementById('appNavDrawer').hasAttribute('inert'));
      await page.setViewportSize({ width, height: 900 });
      await page.waitForFunction(() => document.getElementById('appNavDrawer').hasAttribute('inert'));
    }
    await page.evaluate(() => { document.getElementById('userEmail').textContent = 'Equipe IPS'; });
    const stats = await page.locator('#page-medicos .stats-row').evaluate(el => ({ width: el.clientWidth, scroll: el.scrollWidth }));
    assert.ok(stats.scroll <= stats.width + 1);
    assert.deepEqual(errors, []);
    const dir = path.join(os.tmpdir(), 'ips-index-content-qa'); fs.mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: path.join(dir, 'menu-' + width + '.png'), animations: 'disabled' });
    await page.close();
  } finally { await browser.close(); }
});

const coreScripts = readProjectFile('IndexCoreScripts.html');
// CV e GCP do Regulatório: estado e funções da lista de médicos (entre renderMedicos e filtrarMedicos).
const medicosRegSource = coreScripts.slice(coreScripts.indexOf('// ── CV e GCP E6(R3) do Regulatório na lista de médicos'), coreScripts.indexOf('function filtrarMedicos('));
const medicosSource = contentAccessibilitySource(['carregarMedicos', 'renderMedicos', 'filtrarMedicos',
  'renderTabela', 'esc', 'bindTableRecordActions', 'codexRunSearchFilter']) + '\n' + medicosRegSource + '\n' +
  coreScripts.match(/^function norm\([^\n]+/m)[0];
for (const width of [1280, 390]) test('médicos recupera erro, filtra e mantém ações acessíveis em ' + width + 'px', async () => {
  // Browser plugin not available. Fixture local sem RPCs nem rede real.
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => { if (['error', 'warning'].includes(msg.type())) errors.push(msg.text()); });
    await page.route('**/*', route => route.abort());
    await page.setContent('<!doctype html><html lang="pt-BR"><head><title>IPS — médicos local</title>' +
      readProjectFile('IndexStyles.html') + readProjectFile('IndexStylesAfterDashboard.html') +
      '</head><body>' + readProjectFile('IndexContent.html') + '</div></div></body></html>');
    await page.addScriptTag({ content: medicosSource + `
      var _medicos = [], ESPS = [], CODEX_SEARCH_FILTER_TIMERS = {}, CODEX_SEARCH_FILTER_DELAY_MS = 140;
      window.requests = []; window.profileOpens = 0; window.edited = null;
      function getCadastrosBootstrapCached(type, success, failure, force) { window.requests.push({success, failure, force}); }
      function snackErro() {} function sortCadastroByField(list) { return list; }
      function abrirFormMedico(item) { window.edited = item.id; }
      function confirmarExcluir() {} function abrirMeuPerfil() { window.profileOpens++; }
      document.getElementById('page-medicos').classList.add('active');
      document.getElementById('topTitle').textContent = 'Médicos';
      document.getElementById('userEmail').textContent = 'Equipe IPS';
      carregarMedicos(false);
    ` });
    assert.equal(page.url(), 'about:blank');
    assert.equal(await page.title(), 'IPS — médicos local');
    assert.ok((await page.locator('body').innerText()).includes('Novo Médico'));
    assert.equal(await page.locator('nextjs-portal, vite-error-overlay').count(), 0);
    assert.equal(await page.locator('#tableMedicos').getAttribute('aria-busy'), 'true');
    await page.evaluate(() => window.requests[0].failure(new Error('offline')));
    assert.equal(await page.locator('#tableMedicos').getAttribute('aria-busy'), 'false');
    assert.ok((await page.locator('#medicosStatus').innerText()).includes('Não foi possível'));
    assert.equal(await page.locator('#bodyMedicos .spinner').count(), 0);
    await page.getByRole('button', { name: 'Tentar novamente', exact: true }).click();
    assert.equal(await page.evaluate(() => window.requests[1].force), true);
    await page.evaluate(() => window.requests[1].success({ data: [
      { id: 'M1', nome: 'Ana "Clara" da Silva de Albuquerque', especialidade: 'Medicina interna',
        cpf: '000.000.000-00', cremers: '12345', telefone: '(54) 99999-9999', email: 'ana.clara.albuquerque@exemplo.invalid' },
      { id: 'M2', nome: '<Bruno>', especialidade: 'Cardiologia' },
    ], config: {} }));
    assert.equal(await page.locator('#tableMedicos').getAttribute('aria-busy'), 'false');
    assert.equal(await page.locator('#medicosStatus').innerText(), '2 médicos encontrados.');
    assert.equal(await page.locator('#bodyMedicos .row-name').first().innerText(), 'Ana "Clara" da Silva de Albuquerque');
    assert.equal(await page.locator('#bodyMedicos script, #bodyMedicos bruno').count(), 0);
    assert.ok((await page.locator('#bodyMedicos tr').first().boundingBox()).height < 150);
    const scroll = page.locator('.medicos-table-scroll');
    const sizes = await scroll.evaluate(el => ({ client: el.clientWidth, scroll: el.scrollWidth }));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    if (width < 900) {
      assert.ok(sizes.scroll > sizes.client);
      await scroll.focus();
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(() => document.querySelector('.medicos-table-scroll').scrollLeft > 0);
      await scroll.evaluate(el => { el.scrollLeft = el.scrollWidth; });
      const action = page.getByRole('button', { name: 'Editar médico Ana "Clara" da Silva de Albuquerque', exact: true });
      const box = await action.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width);
    }
    const dir = path.join(os.tmpdir(), 'ips-index-content-qa'); fs.mkdirSync(dir, { recursive: true });
    await scroll.screenshot({ path: path.join(dir, 'medicos-' + width + '.png'), animations: 'disabled' });
    await page.getByRole('button', { name: 'Editar médico Ana "Clara" da Silva de Albuquerque', exact: true }).click();
    assert.equal(await page.evaluate(() => window.edited), 'M1');
    await page.getByRole('textbox', { name: 'Buscar médicos' }).fill('bruno');
    await page.waitForFunction(() => document.getElementById('medicosStatus').textContent === '1 médico encontrado.');
    assert.equal(await page.locator('#bodyMedicos tr').count(), 1);
    await page.getByRole('textbox', { name: 'Buscar médicos' }).fill('inexistente');
    await page.waitForFunction(() => document.getElementById('medicosStatus').textContent === '0 médicos encontrados.');
    assert.ok((await page.locator('#bodyMedicos').innerText()).includes('Nenhum médico encontrado'));
    await page.getByRole('button', { name: 'Abrir meu perfil' }).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    assert.equal(await page.evaluate(() => window.profileOpens), 2);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

for (const width of [1366, 1280, 1200, 390]) test('médicos mostra CV e GCP do Regulatório, filtra e abre o controle em ' + width + 'px', async () => {
  // Fixture local sem RPCs nem rede real: o resumo do Regulatório chega no bootstrap da tela.
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => { if (['error', 'warning'].includes(msg.type())) errors.push(msg.text()); });
    await page.route('**/*', route => route.abort());
    await page.setContent('<!doctype html><html lang="pt-BR"><head><title>IPS — médicos e Regulatório</title>' +
      readProjectFile('IndexStyles.html') + readProjectFile('IndexStylesAfterDashboard.html') +
      '</head><body>' + readProjectFile('IndexContent.html') + '</div></div></body></html>');
    await page.addScriptTag({ content: medicosSource + `
      var _medicos = [], ESPS = [], CODEX_SEARCH_FILTER_TIMERS = {}, CODEX_SEARCH_FILTER_DELAY_MS = 0;
      window.requests = []; window.abertos = [];
      function getCadastrosBootstrapCached(type, success, failure, force) { window.requests.push({success, failure, force}); }
      function snackErro() {} function sortCadastroByField(list) { return list; }
      function abrirFormMedico() {} function confirmarExcluir() {}
      function regAbrirMedicoNoRegulatorio(id) { window.abertos.push(id); }
      document.getElementById('page-medicos').classList.add('active');
      carregarMedicos(false);
    ` });
    const doc = (estado, extra) => Object.assign({ estado, vencimento: '', dias: null }, extra);
    const resposta = (edita) => ({ config: {}, regulatorioEdita: edita, data: [
      { id: 'MED-1', nome: 'Dra. Em Dia', especialidade: 'Cardiologia', cpf: '123.456.789-00', cremers: '12345', telefone: '(54) 99999-0000', email: 'em.dia@example.invalid' }, { id: 'MED-2', nome: 'Dr. Pendente', especialidade: 'Oncologia' },
      { id: 'MED-3', nome: 'Dr. Sem Controle', especialidade: 'Oncologia' }, { id: 'MED-4', nome: 'Dra. Inativa', especialidade: 'Pesquisa Clínica' }],
      regulatorioPorMedicoId: {
        'MED-1': { id: 'r1', ativo: true, pendencia: false, cv: doc('em_dia', { vencimento: '2027-08-04', dias: 240 }), gcp: doc('em_dia', { vencimento: '2027-08-04', dias: 240 }) },
        'MED-2': { id: 'r2', ativo: true, pendencia: true, cv: doc('assinatura'), gcp: doc('proximo', { vencimento: '2027-01-07', dias: 31 }) },
        'MED-4': { id: 'r4', ativo: false, pendencia: false, cv: doc('vencido', { vencimento: '2024-01-01', dias: -700 }), gcp: doc('vencido') } } });
    await page.evaluate((r) => window.requests[0].success(r), resposta(true));
    assert.equal(await page.locator('#medGcp').innerText(), '1');
    assert.equal(await page.locator('#medGcpSub').innerText(), 'de 2 controlados · 1 com pendência');
    assert.match(await page.locator('#medGcpCard').getAttribute('class'), /stat-accent-amber/);
    assert.equal(await page.locator('#tableMedicos thead th').count(), 7);
    const linha = (nome) => page.locator('#bodyMedicos tr', { hasText: nome });
    assert.match(await linha('Dra. Em Dia').innerText(), /CV: Em dia \(08\/2027\)\s*GCP: Em dia \(08\/2027\)/);
    assert.match(await linha('Dr. Pendente').innerText(), /CV: Em assinatura\s*GCP: Vence em 31d/);
    assert.match(await linha('Dr. Sem Controle').innerText(), /Sem controle ativo/);
    assert.match(await linha('Dra. Inativa').innerText(), /Inativo no Regulatório/);
    // Filtros com contadores; a busca também acha pela situação.
    const filtro = (nome) => page.locator('#medRegFiltros').getByRole('button', { name: nome });
    assert.deepEqual(await page.locator('#medRegFiltros button').evaluateAll((els) => els.map((el) => el.textContent.replace(/\s+/g, ' ').trim())),
      ['Todos 4', 'CV/GCP em dia 1', 'Com pendência 1', 'Sem controle no Regulatório 2']);
    await filtro(/Com pendência/).click();
    assert.equal(await page.locator('#bodyMedicos tr').count(), 1);
    assert.equal(await filtro(/Com pendência/).getAttribute('aria-pressed'), 'true');
    await filtro(/Todos/).click();
    // O cartão "CV e GCP em dia" liga o filtro de pendência (há uma) e, clicado de novo, volta a Todos; também pelo teclado.
    const cartaoGcp = page.locator('#medGcpCard');
    assert.deepEqual([await cartaoGcp.getAttribute('role'), await cartaoGcp.getAttribute('tabindex'), await cartaoGcp.getAttribute('aria-pressed')], ['button', '0', 'false']);
    assert.equal(await cartaoGcp.getAttribute('title'), 'Mostrar médicos com pendência de CV ou GCP');
    await cartaoGcp.click();
    assert.equal(await page.locator('#bodyMedicos tr').count(), 1);
    assert.match(await page.locator('#bodyMedicos').innerText(), /Dr\. Pendente/);
    assert.equal(await filtro(/Com pendência/).getAttribute('aria-pressed'), 'true');
    assert.equal(await cartaoGcp.getAttribute('aria-pressed'), 'true');
    assert.match(await cartaoGcp.getAttribute('class'), /\bactive\b/);
    await cartaoGcp.focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#bodyMedicos tr').count(), 4);
    assert.equal(await filtro(/Todos/).getAttribute('aria-pressed'), 'true');
    assert.equal(await cartaoGcp.getAttribute('aria-pressed'), 'false');
    await page.keyboard.press('Space');
    assert.equal(await page.locator('#bodyMedicos tr').count(), 1);
    await cartaoGcp.click();
    // CPF e telefone em uma linha; CV e GCP empilhados em coluna.
    const umaLinha = (sel) => page.locator(sel).first().evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); return Array.from(r.getClientRects()).filter((x) => x.width).length === 1; });
    assert.equal(await umaLinha('#bodyMedicos .med-cpf'), true, 'CPF quebrado em ' + width);
    assert.equal(await umaLinha('#bodyMedicos .med-telefone'), true, 'telefone quebrado em ' + width);
    assert.deepEqual(await linha('Dra. Em Dia').locator('.med-reg-chips .chip').evaluateAll((els) => { const [a, b] = els.map((el) => el.getBoundingClientRect()); return [b.top > a.top, Math.abs(b.left - a.left) < 1]; }), [true, true]);
    if (width >= 1200) {
      // Notebook (a fixture já tem o menu lateral): as 7 colunas cabem sem rolar de lado.
      const largura = await page.locator('.medicos-table-scroll').evaluate((el) => [el.scrollWidth, el.clientWidth]);
      assert.ok(largura[0] <= largura[1] + 1, 'tabela de médicos rola de lado em ' + width + 'px: ' + largura);
    }
    await page.getByRole('textbox', { name: 'Buscar médicos' }).fill('em assinatura');
    await page.waitForFunction(() => document.getElementById('medicosStatus').textContent === '1 médico encontrado.');
    await page.getByRole('textbox', { name: 'Buscar médicos' }).fill('');
    await page.waitForFunction(() => document.getElementById('medicosStatus').textContent === '4 médicos encontrados.');
    // Quem edita o Regulatório abre (ou inicia) o controle dali.
    await page.getByRole('button', { name: 'Iniciar controle de CV e GCP de Dr. Sem Controle no Regulatório' }).click();
    await page.getByRole('button', { name: 'Abrir CV e GCP de Dra. Em Dia no Regulatório' }).click();
    assert.deepEqual(await page.evaluate(() => window.abertos), ['MED-3', 'MED-1']);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    const dir = path.join(os.tmpdir(), 'ips-index-content-qa'); fs.mkdirSync(dir, { recursive: true });
    await page.locator('#page-medicos').screenshot({ path: path.join(dir, 'medicos-regulatorio-' + width + '.png'), animations: 'disabled' });
    // Sem acesso de edição ao Regulatório: só a leitura. Resumo indisponível: a tela segue sem filtro.
    await page.evaluate(() => carregarMedicos(true));
    await page.evaluate((r) => window.requests[1].success(r), resposta(false));
    assert.equal(await page.locator('#bodyMedicos [aria-label*="no Regulatório"]').count(), 0);
    await page.evaluate(() => carregarMedicos(true));
    await page.evaluate((r) => window.requests[2].success(Object.assign(r, { regulatorioPorMedicoId: null })), resposta(true));
    assert.equal(await page.locator('#medRegFiltros').isHidden(), true);
    assert.equal(await page.locator('#medGcpSub').innerText(), 'Resumo do Regulatório indisponível');
    // Sem resumo, o cartão não filtra nem entra na ordem de tabulação.
    assert.deepEqual([await page.locator('#medGcpCard').getAttribute('aria-disabled'), await page.locator('#medGcpCard').getAttribute('tabindex')], ['true', '-1']);
    await page.locator('#medGcpCard').click({ force: true });
    assert.equal(await page.locator('#bodyMedicos tr').count(), 4);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
