'use strict';
/* global document, window, pending, notices, irPara, applyFarmaciaAccess, applyAppBootstrapData, abrirFarmaciaView, CURRENT_ACCESS, FARMACIA_CYCLE, FARMACIA_PAINEL, FARMACIA_STOCK */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readProjectFile } = require('../helpers/load-app-script');
const { loadPlaywright } = require('../helpers/playwright-runtime');
const { installMaterialIcons } = require('../helpers/material-icons');
const { contentAccessibilitySource } = require('../helpers/content-accessibility-source');
const { projectAutocompleteSource, pickProject } = require('../helpers/project-autocomplete');
const { cycleData } = require('../helpers/farmacia-cycle-browser-fixture');

function tagBody(markup, tag) {
  const lower = markup.toLowerCase(), start = lower.indexOf('<' + tag), open = lower.indexOf('>', start), close = lower.indexOf('</' + tag, open);
  if (start < 0 || open < 0 || close < 0) throw new Error('Tag ausente: ' + tag);
  return markup.slice(open + 1, close);
}

function summary(values) {
  return { lots:0, available:0, expired:0, expiringCritical:0, expiringAttention:0, pending:0, blocked:0, nextExpiry:'', returnsLate:0, loans:0, transportsOpen:0, ...values };
}

function panelData() {
  const lot = (category, severity, extra) => ({ category, severity, studyId:'P1', restricted:false, title:'Medicamento fictício', presentation:'Comprimidos', unit:'comprimido', lot:'DEMO-001', kit:'', quantity:10,
    location:'IPS AF-01 → Gaveta 12', returned:false, date:'2026-10-20', days:6, ...extra });
  return { today:'2026-10-26', limits:{}, incomplete:false, probes:{ inUse:9, withoutExpiry:2 },
    scopes:[
      { studyId:'@IPS_COMMON', label:'Geral (Farmácia)', common:true, restricted:false, empty:false, unreadable:false, summary:summary({ lots:12, available:11, nextExpiry:'2027-01-31' }) },
      { studyId:'P1', label:'Estudo demonstrativo A', code:'DEMO-A-301', common:false, restricted:false, empty:false, unreadable:false, summary:summary({ lots:4, available:2, expired:1, expiringCritical:1, pending:1, blocked:1, nextExpiry:'2026-11-10', returnsLate:1, transportsOpen:2 }) },
      { studyId:'P1', label:'Estudo demonstrativo A', code:'DEMO-A-301', common:false, restricted:true, empty:false, unreadable:false, summary:summary({ lots:3, available:1, blocked:2, nextExpiry:'2026-11-01' }) },
      { studyId:'P2', label:'Outro <b>estudo</b> fictício', code:'<i>B</i>-302', common:false, restricted:false, empty:true, unreadable:false, summary:null }
    ],
    items:[
      lot('expired', 'expired', { lot:'VENC-01', date:'2026-10-20', days:6 }),
      { category:'calibration', severity:'expired', studyId:'', restricted:false, title:'SONDA-01', unitCode:'IPS RB-04', serial:'S1', room:'Farmácia', date:'2026-10-21', days:5 },
      lot('returns', 'late', { participantId:'CAD-014', participant:'DEMO-014', participantStudy:'Estudo demonstrativo A', visit:'C1D1', quantity:30, loan:false, late:true, date:'2026-10-22', days:4 }),
      lot('transports', 'late', { operation:'storage', route:'Farmácia → Infusão', excursion:true, late:true, date:'2026-10-20', days:6 }),
      { category:'common', severity:'late', studyId:'@IPS_COMMON', restricted:false, kind:'order', title:'Dexametasona', presentation:'Caixa', unit:'comprimido', quantity:60, orderNumber:'000019269', date:'2026-10-05', days:21 },
      lot('expiring', 'critical', { lot:'CRIT-01', date:'2026-11-10', days:15 }),
      { category:'common', severity:'attention', studyId:'@IPS_COMMON', restricted:false, kind:'minimum', title:'Cimetidina', presentation:'Caixa', unit:'comprimido', quantity:2, minimum:10, date:'', days:null },
      lot('expiring', 'attention', { restricted:true, lot:'REST-01', kit:'K-77', title:'<img src=x onerror="window.hacked=1">', date:'2026-12-10', days:45 }),
      lot('pending', 'attention', {}),
      lot('quarantine', 'attention', { returned:true })
    ] };
}

async function fixture(browser, width = 1440) {
  // Shell e scripts reais da Farmácia; servidor simulado e rede bloqueada.
  const page = await browser.newPage({ viewport:{ width, height:1000 } }), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (['error', 'warning'].includes(message.type())) errors.push(message.text()); });
  await page.route('**/*', route => route.abort());
  await page.clock.install({ time:new Date('2026-10-26T15:00:00.000Z') });
  const styles = ['IndexFarmaciaCiclo.html', 'IndexFarmaciaCompras.html', 'IndexFarmaciaPreparo.html', 'IndexFarmaciaPrevisao.html', 'IndexFarmaciaPainel.html'].map(file => tagBody(readProjectFile(file), 'style')).join('\n');
  await page.setContent('<!doctype html><html lang="pt-BR"><head><title>IPS | Farmácia — painel local</title>' + ['IndexStyles.html', 'IndexStylesAfterDashboard.html', 'IndexTransporteCentralStyles.html', 'IndexRegulatorioStyles.html'].map(readProjectFile).join('') +
    '<style>' + styles + '</style></head><body>' + readProjectFile('IndexContent.html').replace(/<img\b[^>]*>/g, '<span>IPS | UCS</span>') + readProjectFile('IndexContentAfterDashboard.html') + readProjectFile('IndexContentAfterStock.html') + '</body></html>');
  await installMaterialIcons(page);
  await page.addScriptTag({ content:tagBody(readProjectFile('SharedAccessRules.html'), 'script') });
  await page.addScriptTag({ content:`
    var CURRENT_ACCESS={ok:true,email:'farm@example.invalid',role:'user',farmaciaAccess:'manage',farmaciaCommonAccess:'manage'};
    var FARMACIA_REQUEST_ID=0,FARMACIA_STUDY_REQUEST_ID=0,CURRENT_PAGE='',APP_USER_NAVIGATED=false,APP_LOADED_VERSION='',pending=[],notices=[];
    var APP_ACCESSIBLE_DIALOGS=[],APP_CONTENT_ACCESSIBILITY_READY=false,APP_UNSAVED_SCOPES={},APP_UNSAVED_ON_CANCEL=null;
    function esc(value){return String(value==null?'':value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');}
    function snack(value){notices.push(value);} function snackErro(message){throw new Error(message);}
    function appErrorMessage(error){return error.message;}
    function isEmbeddedModuleEnabled(){return false;}
    function setCurrentPage(page){return CURRENT_PAGE=page;} function getCurrentPage(){return CURRENT_PAGE;}
    function getRoutePageConfig(page){return {label:page,icon:''};}
    function resetAppScrollPosition(){} function updateFloatingAddButton(){} function initAgendaV1(){}
    function renderAppVersion(){} function startAppVersionWatcher(){} function handleUserOAuthStatus(){} function carregarAniversariosAgenda_(){}
    function abrirOverlay(id){document.getElementById(id).classList.add('open');}
    function fecharModalSeClicouFora(){}
    function runner(success,failure){return new Proxy({}, {get(target,method){
      if(method==='withSuccessHandler')return fn=>runner(fn,failure);
      if(method==='withFailureHandler')return fn=>runner(success,fn);
      return (...args)=>pending.push({method,args,success,failure});
    }});} var google={script:{run:runner()}};
    ${projectAutocompleteSource()}
    ${contentAccessibilitySource(['applyAppBootstrapData', 'applyFarmaciaAccess', 'carregarFarmacia', 'farmaciaAccessLabel', 'selecionarFarmaciaStudy', 'renderFarmaciaStudies', 'farmaciaStudyLabel', 'abrirFarmaciaView', 'irPara', 'toggleNavFarmacia', 'appSyncNavAccessibility', 'setMobileNav', 'closeMobileNav', 'toggleMobileNav',
      'appDialogFocusable', 'appFocusDialog', 'appHasUnsavedChanges', 'appMarkUnsavedChanges', 'appClearUnsavedChanges', 'appEditableDirtyScope', 'appConfirmNavigationIfDirty', 'appOpenUnsavedConfirm', 'fecharConfirmUnsaved', 'fecharOverlay', 'appSetStatus', 'appSetInlineStatusMessage'])}
  ` });
  for (const file of ['IndexFarmaciaScripts.html', 'IndexFarmaciaViewScripts.html', 'IndexFarmaciaLocationActions.html', 'IndexFarmaciaActions.html', 'IndexFarmaciaCiclo.html', 'IndexFarmaciaCompras.html', 'IndexFarmaciaPreparo.html', 'IndexFarmaciaDocumentos.html', 'IndexFarmaciaPrevisao.html', 'IndexFarmaciaPainel.html']) {
    await page.addScriptTag({ content:tagBody(readProjectFile(file), 'script') });
  }
  await page.evaluate(() => { applyFarmaciaAccess(); });
  const reply = (method, value, failure) => page.evaluate(([name, result, failed]) => {
    const index = pending.findIndex(call => call.method === name);
    if (index < 0) throw new Error('Sem chamada pendente: ' + name + ' em ' + pending.map(call => call.method));
    const [call] = pending.splice(index, 1);
    call[failed ? 'failure' : 'success'](result);
    return call.args;
  }, [method, value, failure]);
  return { page, errors, reply };
}

async function openPanel(page, reply, data = panelData()) {
  await page.evaluate(() => irPara('farmacia-painel'));
  await reply('getFarmaciaPainel', data);
}

const BOOTSTRAP = { farmaciaAccess:'manage', farmaciaCommonAccess:'manage', studies:[{ id:'P1', nome:'Estudo demonstrativo A' }, { id:'P2', nome:'Outro estudo fictício' }] };
const rows = page => page.locator('#farmaciaPainelResults [data-painel-row]');
const card = (page, key) => page.locator('#farmaciaPainelCards [data-category="' + key + '"]');

async function openItem(page, reply, name, options = {}) {
  await page.evaluate(() => { pending.length = 0; });
  await openPanel(page, reply);
  await page.getByRole('button', { name }).click();
  await reply('getFarmaciaBootstrap', BOOTSTRAP);
  if (options.common) return;
  await reply('getFarmaciaEstudo', { study:{ id:'P1', nome:'Estudo demonstrativo A' }, farmaciaAccess:'manage', restrictedAllowed:options.allowed !== false });
}

test('painel carrega, filtra pelos cartões, alterna as visões e escapa o texto do servidor', async () => {
  const browser = await loadPlaywright().chromium.launch({ headless:true });
  try {
    for (const width of [1440, 390]) {
      const { page, errors, reply } = await fixture(browser, width);
      if (width < 900) await page.locator('#mobileMenuBtn').click();
      await page.locator('#navFarmacia').click();
      await page.locator('.nav-item[data-page="farmacia-painel"]').click();
      assert.equal(await page.locator('#page-farmacia-painel').isVisible(), true);
      assert.equal((await page.locator('#topTitle').innerText()).replace(/\s+/g, ' ').trim(), 'Farmácia › Painel');
      assert.equal(await page.locator('#farmaciaPainelResults .spinner').count(), 1);
      await reply('getFarmaciaPainel', panelData());

      assert.equal(await rows(page).count(), 10);
      assert.match(await rows(page).first().innerText(), /Vencidos com saldo[\s\S]*VENC-01/);
      assert.equal(await page.evaluate(() => window.hacked), undefined);
      assert.equal(await page.locator('#farmaciaPainelResults img').count(), 0);
      assert.equal(await card(page, 'expiring').locator('.stat-value').innerText(), '2');
      assert.match(await card(page, 'expiring').innerText(), /1 em ≤ 30 dias · 1 em 31–90 dias/);
      assert.match(await card(page, 'calibration').innerText(), /2 sem validade informada/);

      await card(page, 'expiring').click();
      assert.equal(await card(page, 'expiring').getAttribute('aria-pressed'), 'true');
      assert.equal(await rows(page).count(), 2);
      assert.equal(await page.locator('#farmaciaPainelCategory').inputValue(), 'expiring');
      await page.locator('#farmaciaPainelClass').selectOption('restricted');
      assert.equal(await rows(page).count(), 1);
      assert.match(await card(page, 'calibration').innerText(), /—[\s\S]*fora do filtro atual/);
      await card(page, 'expiring').click();
      await page.locator('#farmaciaPainelClass').selectOption('all');
      // O seletor de estoque é o padrão do app: nome em cima, código embaixo, busca pelos dois, e "Todos" na lista.
      const scope = page.locator('#farmaciaPainelScopeAutocompleteInput'), options = page.locator('#farmaciaPainelScopeAutocompleteList .ac-item');
      assert.equal(await page.locator('#farmaciaPainelScope').isVisible(), false);
      assert.equal(await scope.getAttribute('placeholder'), 'Todos');
      await scope.click();
      assert.deepEqual((await options.allInnerTexts()).map(text => text.split('\n')), [['Todos'], ['Geral (Farmácia)'], ['Estudo demonstrativo A', 'DEMO-A-301'], ['Outro <b>estudo</b> fictício', '<i>B</i>-302']]);
      await scope.fill('a-301');
      assert.equal(await options.count(), 1);
      await options.click();
      assert.equal(await scope.inputValue(), 'Estudo demonstrativo A');
      assert.equal(await page.locator('#farmaciaPainelScope').inputValue(), 'P1');
      assert.equal(await rows(page).count(), 7);
      await pickProject(page, 'farmaciaPainelScope', 'geral', 'Geral (Farmácia)');
      assert.equal(await rows(page).count(), 2);
      await pickProject(page, 'farmaciaPainelScope', '', 'Todos');
      assert.equal(await scope.inputValue(), '');
      assert.equal(await rows(page).count(), 10);
      await page.locator('#farmaciaPainelSearch').fill('demo-a-301');
      assert.equal(await rows(page).count(), 7);
      await page.locator('#farmaciaPainelSearch').fill('demo-014');
      assert.equal(await rows(page).count(), 1);
      await page.locator('#farmaciaPainelSearch').fill('nada disso');
      assert.match(await page.locator('#farmaciaPainelResults').innerText(), /Nenhuma pendência encontrada/);
      await page.locator('#farmaciaPainelSearch').fill('');

      const artifacts = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
      fs.mkdirSync(artifacts, { recursive:true });
      await page.screenshot({ path:path.join(artifacts, 'farmacia-painel-pendencias-' + width + '.png'), fullPage:true });
      await page.locator('#farmaciaPainelTabPending').focus();
      await page.keyboard.press('ArrowRight');
      assert.equal(await page.locator('#farmaciaPainelTabStudies').getAttribute('aria-selected'), 'true');
      // Uma linha por estudo, com as duas classes autorizadas somadas.
      assert.equal(await rows(page).count(), 3);
      assert.deepEqual((await rows(page).nth(1).locator('td').allInnerTexts()).slice(1, 10).map(text => text.trim()), ['7', '3', '1', '3', '1', '1', '01/11/2026', '1', '2']);
      assert.match(await rows(page).nth(2).innerText(), /Outro <b>estudo<\/b> fictício[\s\S]*Sem estoque registrado/);
      await page.screenshot({ path:path.join(artifacts, 'farmacia-painel-estudos-' + width + '.png'), fullPage:true });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      await card(page, 'expired').click();
      assert.equal(await page.locator('#farmaciaPainelTabPending').getAttribute('aria-selected'), 'true');
      assert.equal(await rows(page).count(), 1);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('Abrir leva à aba, ao filtro e à classe da pendência', async () => {
  const browser = await loadPlaywright().chromium.launch({ headless:true });
  try {
    const { page, errors, reply } = await fixture(browser);
    const cycle = () => page.evaluate(() => ({ pane:FARMACIA_CYCLE.pane, filter:FARMACIA_CYCLE.filter, list:FARMACIA_CYCLE.listFilter, restricted:FARMACIA_STOCK.restricted, study:FARMACIA_STOCK.studyId, search:document.getElementById('farmaciaSearch').value, pending:FARMACIA_PAINEL.destination }));

    await openItem(page, reply, 'Abrir Vencidos com saldo: Medicamento fictício');
    assert.deepEqual(await reply('getFarmaciaEstoque', cycleData()), ['P1', false]);
    let state = await cycle();
    assert.deepEqual([state.pane, state.filter, state.search, state.study, state.pending], ['overview', 'destination', 'VENC-01', 'P1', null]);
    assert.equal(await page.locator('#page-farmacia').isVisible(), true);

    await openItem(page, reply, 'Abrir Quarentena / bloqueio: Medicamento fictício');
    await reply('getFarmaciaEstoque', cycleData());
    state = await cycle();
    assert.deepEqual([state.pane, state.filter, state.search], ['overview', 'blocked', 'DEMO-001']);
    assert.equal(await page.locator('#farmaciaInventoryResults').innerText().then(text => text.includes('DEMO-001')), true);

    await openItem(page, reply, 'Abrir Transportes em aberto: Medicamento fictício');
    await reply('getFarmaciaEstoque', cycleData());
    state = await cycle();
    assert.deepEqual([state.pane, state.list.q], ['transport', 'DEMO-001']);

    await openItem(page, reply, 'Abrir Retornos atrasados: DEMO-014');
    await reply('getFarmaciaEstoque', cycleData());
    assert.equal((await cycle()).pane, 'participant');
    assert.match(await page.locator('#page-farmacia').innerText(), /DEMO-014/);

    // Classe restrita: abre direto a classe da pendência, já autorizada de novo pelo servidor.
    await openItem(page, reply, /^Abrir A vencer: <img/);
    assert.deepEqual(await reply('getFarmaciaEstoque', cycleData()), ['P1', true]);
    state = await cycle();
    assert.deepEqual([state.restricted, state.search], [true, 'K-77']);

    // Concessão retirada entre a leitura do Painel e o clique: fica na classe padrão e avisa.
    await openItem(page, reply, /^Abrir A vencer: <img/, { allowed:false });
    assert.deepEqual(await reply('getFarmaciaEstoque', cycleData()), ['P1', false]);
    assert.match(await page.evaluate(() => notices.at(-1)), /não tem mais acesso às informações restritas/);
    assert.equal((await cycle()).search, '');

    // Geral vai direto ao estoque, sem a consulta de acesso do estudo.
    await openItem(page, reply, 'Abrir Pedido de compra: Dexametasona', { common:true });
    assert.deepEqual(await reply('getFarmaciaEstoque', cycleData({ common:true, purchaseOrders:[] })), ['@IPS_COMMON', false]);
    state = await cycle();
    assert.deepEqual([state.pane, state.list.q], ['orders', '000019269']);
    await openItem(page, reply, 'Abrir Estoque mínimo: Cimetidina', { common:true });
    await reply('getFarmaciaEstoque', cycleData({ common:true, purchaseOrders:[] }));
    assert.equal((await cycle()).pane, 'report');

    // Sondas: tela própria, já com a busca pela sonda.
    await page.evaluate(() => { pending.length = 0; });
    await openPanel(page, reply);
    await page.getByRole('button', { name:'Abrir Calibração de sondas: SONDA-01' }).click();
    await reply('getFarmaciaBootstrap', BOOTSTRAP);
    const probe = code => ({ id:code, code, serial:'S-' + code, calibration:null });
    await reply('getFarmaciaCatalogo', { storageUnits:[{ id:'U1', code:'IPS RB-04', model:'', room:'', min:2, max:8, status:'active', positions:['A'], probes:[probe('SONDA-01'), probe('SONDA-02')] }], locationsConfigured:true, locationsCanManage:false });
    assert.equal(await page.locator('#farmaciaSearch').inputValue(), 'SONDA-01');
    assert.equal(await page.locator('#farmaciaProbesResults').getByText('SONDA-01').first().isVisible(), true);
    assert.equal(await page.locator('#farmaciaProbesResults').getByText('SONDA-02').first().isVisible(), false);

    // Outra escolha no menu descarta o destino pendente.
    await page.evaluate(() => { pending.length = 0; });
    await openPanel(page, reply);
    await page.getByRole('button', { name:'Abrir Vencidos com saldo: Medicamento fictício' }).click();
    await page.evaluate(() => abrirFarmaciaView('products', true));
    await reply('getFarmaciaBootstrap', BOOTSTRAP);
    assert.equal(await page.locator('#farmaciaStudy').inputValue(), '');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('respostas obsoletas, falha, leitura incompleta e perda de acesso não deixam dados antigos na tela', async () => {
  const browser = await loadPlaywright().chromium.launch({ headless:true });
  try {
    const { page, errors, reply } = await fixture(browser);
    const only = lot => { const data = panelData(); data.items = [{ ...data.items[0], lot }]; return data; };
    await page.evaluate(() => { irPara('farmacia-painel'); irPara('farmacia-painel'); });
    // A segunda leitura responde primeiro; a primeira, atrasada, é descartada.
    await page.evaluate(() => { window.first = pending.shift(); });
    await reply('getFarmaciaPainel', only('NOVO'));
    await page.evaluate(data => window.first.success(data), only('VELHO'));
    assert.match(await rows(page).innerText(), /NOVO/);

    // Atualizar mantém os filtros; sair da página descarta a resposta.
    await page.locator('#farmaciaPainelCategory').selectOption('expired');
    await page.locator('#farmaciaPainelRefresh').click();
    assert.equal(await page.locator('#farmaciaPainelRefresh').isDisabled(), true);
    await reply('getFarmaciaPainel', panelData());
    assert.equal(await rows(page).count(), 1);
    await page.locator('#farmaciaPainelRefresh').click();
    await page.evaluate(() => irPara('farmacia'));
    await reply('getFarmaciaPainel', only('FORA'));
    assert.doesNotMatch(await page.locator('#farmaciaPainelResults').innerHTML(), /FORA/);

    // Leitura incompleta avisa quais estoques faltam e não os mostra como zero.
    const incomplete = panelData();
    incomplete.incomplete = true; incomplete.probes = null;
    Object.assign(incomplete.scopes[1], { unreadable:true, summary:null });
    incomplete.scopes.splice(2, 1);
    incomplete.items = [];
    await page.evaluate(() => { pending.length = 0; });
    await openPanel(page, reply, incomplete);
    assert.match(await page.locator('#farmaciaPainelIncomplete').innerText(), /Não foi possível ler: Estudo demonstrativo A, Sondas e calibração/);
    assert.match(await card(page, 'calibration').innerText(), /—/);
    await page.locator('#farmaciaPainelTabStudies').click();
    assert.match(await rows(page).nth(1).innerText(), /Não foi possível ler este estoque/);

    await page.locator('#farmaciaPainelRefresh').click();
    await reply('getFarmaciaPainel', { message:'Seu usuário não tem acesso à Farmácia.' }, true);
    assert.match(await page.locator('#farmaciaPainelResults').innerText(), /não tem acesso à Farmácia/);
    assert.equal(await rows(page).count(), 0);

    // Troca de acesso: a resposta em voo é descartada, o menu some e a tela sai do Painel.
    await openPanel(page, reply);
    await page.locator('#farmaciaPainelRefresh').click();
    await page.evaluate(() => { CURRENT_ACCESS.farmaciaAccess = 'none'; CURRENT_ACCESS.farmaciaCommonAccess = 'none'; applyFarmaciaAccess(); });
    await reply('getFarmaciaPainel', panelData());
    assert.equal(await page.evaluate(() => window.CURRENT_PAGE), 'agenda');
    assert.equal(await rows(page).count(), 0);
    assert.equal(await page.locator('.nav-item[data-page="farmacia-painel"]').evaluate(el => el.hidden), true);
    await page.evaluate(() => irPara('farmacia-painel'));
    assert.equal(await page.evaluate(() => window.CURRENT_PAGE), 'agenda');

    // Entrada antes de o perfil chegar: a carga é retomada quando ele chega.
    await page.evaluate(() => { pending.length = 0; Object.assign(CURRENT_ACCESS, { ok:false, farmaciaAccess:'manage' }); irPara('farmacia-painel'); });
    assert.equal(await page.evaluate(() => pending.length), 0);
    await page.evaluate(() => applyAppBootstrapData({ access:{ ok:true, email:'farm@example.invalid', name:'Equipe', role:'user', farmaciaAccess:'manage', farmaciaCommonAccess:'manage' } }));
    await reply('getFarmaciaPainel', panelData());
    assert.equal(await rows(page).count(), 10);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// Próximas dispensações (23/12/2026): leitura própria, só quando a aba é aberta.
function forecastData() {
  const base = { studyId:'P1', restricted:false, studyLabel:'Estudo demonstrativo A', studyCode:'DEMO-A-301', presentation:'100 mg', unit:'frasco', relevant:true, pending:0, rule:{ id:'FPD-1', mode:'interval', intervalDays:21, quantity:2, leadDays:14 } };
  const row = (date, n, extra) => ({ date, source:'estimated', visit:'', late:false, from:'2026-10-19', participantId:'CAD-' + n, participant:'DEMO-0' + n, quantity:2, missing:0, balance:0, expiring:0, ...extra });
  const person = (n, extra) => ({ participantId:'CAD-' + n, participant:'DEMO-0' + n, revision:'', basisId:'D' + n, lastDate:'2026-10-19', lastQuantity:2, useDays:0, state:'active', reason:'', adjusted:false, quantity:2, firstDue:'2026-11-09', ...extra });
  return { today:'2026-10-26', limits:{ horizon:90, agendaDays:7, staleDays:30 }, agendaUnavailable:false, incomplete:[], products:[
    { ...base, productId:'OK', title:'Alfa', usable:9, participants:[person(20)], rows:[row('2026-11-09', 20, { balance:7 })] },
    { ...base, productId:'LATER', title:'Beta', usable:2, participants:[person(21)], rows:[row('2026-11-02', 21), row('2026-12-20', 21, { missing:2 })] },
    { ...base, productId:'SHORT', title:'Zeta <b>x</b>', usable:4, participants:[person(14), person(15), person(16, { state:'ended', reason:'Descontinuado' })],
      rows:[row('2026-10-24', 14, { late:true, balance:2 }), row('2026-11-05', 15, { source:'agenda', visit:'C2D1', missing:2 })] },
    { ...base, productId:'NONE', title:'Resgate', usable:5, rule:{ id:'FPD-2', mode:'none', intervalDays:0, quantity:0, leadDays:0 }, participants:[], rows:[] },
    { ...base, productId:'NORULE', title:'Gama', usable:5, rule:null, participants:[], rows:[] }] };
}

for (const width of [1440, 390]) test('Próximas dispensações: falta primeiro, período, filtros e atalhos em ' + width + ' px', async () => {
  const browser = await loadPlaywright().chromium.launch({ headless:true });
  try {
    const { page, errors, reply } = await fixture(browser, width), results = page.locator('#farmaciaPainelResults');
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    const count = () => page.evaluate(() => pending.filter(call => call.method === 'getFarmaciaPrevisao').length);
    await openPanel(page, reply);
    assert.equal(await count(), 0, 'nada é calculado antes de abrir a aba');
    await page.locator('#farmaciaPainelTabStudies').click();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#farmaciaPainelTabForecast').getAttribute('aria-selected'), 'true');
    assert.equal(await count(), 1);
    await page.locator('#farmaciaPainelSearch').fill('x'); await page.locator('#farmaciaPainelSearch').fill('');
    assert.equal(await count(), 1, 'filtrar durante a leitura não repete a chamada');
    await reply('getFarmaciaPrevisao', { message:'Fora do ar.' }, true);
    await results.getByRole('button', { name:/Tentar novamente/ }).click();
    await reply('getFarmaciaPrevisao', forecastData());
    const titles = () => results.locator('.farmacia-prev-topo h3').allInnerTexts();
    assert.deepEqual((await titles()).map(t => t.replace(/ 100 mg$/, '')), ['Zeta <b>x</b>', 'Alfa', 'Beta', 'Sem regra de previsão']);
    const short = await results.locator('.farmacia-prev-bloco').first().innerText();
    assert.match(short, /Previsto: 4 frascos · Utilizável: 4 frascos/);
    assert.match(short, /Faltam 2 frascos em 30 dias/);
    assert.match(short, /Prazo de pedido passou em 22\/10\/2026[\s\S]*Primeira falta em 05\/11\/2026/);
    assert.match(short, /Atrasada, conferir[\s\S]*21 dias após 19\/10\/2026[\s\S]*Agendada[\s\S]*C2D1/);
    assert.match(short, /Fora da previsão: DEMO-016 \(Descontinuado\)/);
    assert.equal(await fits(), true);
    const dir = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright'); fs.mkdirSync(dir, { recursive:true });
    await page.screenshot({ animations:'disabled', fullPage:true, path:path.join(dir, 'farmacia-painel-previsao-' + width + '.png') });
    await page.locator('#farmaciaPainelForecastDays').selectOption('60');
    assert.deepEqual((await titles()).map(t => t.replace(/ 100 mg$/, '')), ['Zeta <b>x</b>', 'Beta', 'Alfa', 'Sem regra de previsão']);
    await page.locator('#farmaciaPainelForecastShort').selectOption('short');
    assert.equal((await titles()).length, 2);
    await page.locator('#farmaciaPainelForecastShort').selectOption('all');
    await page.locator('#farmaciaPainelSearch').fill('demo-015'); assert.equal((await titles()).length, 1);
    await page.locator('#farmaciaPainelSearch').fill('');
    // Outra aba esconde os campos da previsão; voltar não relê.
    await page.locator('#farmaciaPainelTabPending').click();
    assert.equal(await page.locator('#farmaciaPainelForecastDaysField').isVisible(), false);
    await page.locator('#farmaciaPainelTabForecast').click(); assert.equal(await count(), 0);
    await page.evaluate(() => { pending.length = 0; });
    await results.getByRole('button', { name:/Definir regra de Gama/ }).click();
    const target = await page.evaluate(() => FARMACIA_PAINEL.target || null);
    assert.ok(target === null || target.pane === 'protocol');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
