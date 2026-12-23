'use strict';
/* global document, window, transpCentralCarregar, TC_ENVIO */

// Passo AWB da OCASA: guia achada no e-mail, PDF anexado, número digitado e aviso de guia trocada. RPCs simuladas, dados fictícios.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadPlaywright } = require('../helpers/playwright-runtime');
const { readProjectFile } = require('../helpers/load-app-script');

const script = (nome) => readProjectFile(nome).replace(/^\s*<script>/i, '').replace(/<\/script>\s*$/i, '');
const PASTA = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
// Só para imagens de apresentação: fonte de ícones local (a rede fica bloqueada).
const FONTE = process.env.GUIA_ICONES_FONTE ? fs.readFileSync(process.env.GUIA_ICONES_FONTE).toString('base64') : '';
const ICONES = FONTE ? '@font-face{font-family:"Material Symbols Outlined";src:url(data:font/ttf;base64,' + FONTE + ')}.material-symbols-outlined{font-family:"Material Symbols Outlined";font-feature-settings:"liga";line-height:1;text-transform:none;white-space:nowrap;display:inline-block}'
  : '.material-symbols-outlined{display:inline-block;width:1em;overflow:hidden}';

const ITENS = [
  { campo: 'estudo', rotulo: 'Estudo', estado: 'ok', guia: 'ABC-123', envio: 'ESTUDO X (ABC-123)' },
  { campo: 'destino', rotulo: 'Destino', estado: 'ok', guia: 'LABX LABORATORIES, Springfield', envio: 'LABX (SPRINGFIELD)' },
  { campo: 'temperatura', rotulo: 'Temperatura', estado: 'ok', guia: 'AMBIENTE', envio: 'AMBIENTE' },
  { campo: 'data', rotulo: 'Data', estado: 'ok', guia: '09/12/2026', envio: '09/12/2026' }
];
const trocar = (campo, extra) => ITENS.map((i) => (i.campo === campo ? Object.assign({}, i, extra) : i));
const GUIA = { messageId: 'm1', awb: 'PK2AAA000001', lida: true, bloqueia: false, itens: ITENS };
const ERRADA = { messageId: '', awb: 'PK2AAA000002', lida: true, bloqueia: true, itens: trocar('temperatura', { estado: 'erro', guia: 'CONGELADO' }) };
const PASSOS = ['conferir', 'awb', 'gerar', 'anvisa'];

async function abrir(browser, width, extraRegistro) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  const erros = [];
  page.on('pageerror', (erro) => erros.push(erro.message));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) erros.push(m.text()); });
  await page.route('**/*', (route) => route.abort());
  await page.setContent('<!doctype html><html lang="pt-BR"><head><title>Guia da OCASA — teste local</title>' +
    readProjectFile('IndexStyles.html') + readProjectFile('IndexStylesAfterDashboard.html') + readProjectFile('IndexTransporteCentralStyles.html') +
    '<style>' + ICONES + '</style></head><body><div class="main"><div class="top-bar"><span class="page-title">Transp. Amostras</span></div><div class="content">' +
    readProjectFile('IndexTransporteCentralContent.html') + '</div></div></body></html>');
  await page.evaluate(() => {
    window.CURRENT_ACCESS = { ok: true, email: 'ana@example.invalid', role: 'user' };
    window.getCurrentPage = () => 'transporte-central';
    window.esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    window.appErrorMessage = (e) => String((e && e.message) || e || 'Erro');
    window.__msgs = [];
    window.snack = (m) => window.__msgs.push(String(m));
    window.snackErro = (m) => window.__msgs.push(String((m && m.message) || m));
    window.appClearUnsavedChanges = () => {};
    window.abrirPendenciaAgendaRegistro = (id) => { window.__aberto = id; };
    window.__confirmacoes = [];
    window.abrirConfirmacaoDestrutiva = (opts) => { window.__confirmacoes.push(opts); };
    window.__rpc = [];
    window.google = { script: { run: new Proxy({}, { get: (_t, nome) => (nome === 'withSuccessHandler'
      ? (ok) => ({ withFailureHandler: (falha) => new Proxy({}, { get: (_x, rpc) => (...args) => { window.__rpc.push({ rpc, args, ok, falha }); } }) }) : undefined) }) } };
    document.getElementById('page-transporte-central').classList.add('active');
  });
  for (const nome of ['SharedAccessRules.html', 'SharedCourierRules.html', 'SharedMatBioTypes.html', 'SharedMatBioCore.html', 'IndexTransporteCentralScripts.html', 'IndexTransporteCentralEnvio.html']) await page.addScriptTag({ content: script(nome) });
  await page.evaluate(() => transpCentralCarregar(false));
  await responder(page, 'getTransporteTarefas', { ok: true, janelaDiasUteis: 7, maisAdiante: { transportes: 0 }, tarefas: [{ agendaId: 'a1', data: '09/12/2026', hora: '09:00',
    participante: 'Pessoa Fictícia', projeto: 'ESTUDO X', visita: 'V1', titulo: 'Preparar o transporte', prazoLabel: '', comPessoa: '', parouNoPasso: 0,
    transportes: [{ slot: '1', slotRotulo: 'Transporte I', courier: 'OCASA', temperatura: 'AMBIENTE', destino: 'LABX (SPRINGFIELD)', situacao: 'preparar' }] }] });
  await page.locator('[data-tc-comecar]').click();
  await responder(page, 'getTransporteEnvio', { ok: true, versao: 3, passo: 'awb', passos: PASSOS, internacional: true, avisos: [], registro: Object.assign({
    paciente: 'Pessoa Fictícia', protocolo: 'ESTUDO X (ABC-123)', courier: 'OCASA', temperatura: 'AMBIENTE', dataColeta: '2026-12-09', dataEnvio: '2026-12-09',
    destino: 'LABX (SPRINGFIELD)', awb: '', agendadoPor: 'Ana', horaEnvio: '13:00 - 15:00', materiais: [{ ativo: true, material: 'Soro', tubos: 2, total: 2, unit: 'mL' }] }, extraRegistro) });
  return { page, erros };
}

async function responder(page, rpc, resposta) {
  await page.evaluate(({ rpc, resposta }) => {
    const i = window.__rpc.findIndex((p) => p.rpc === rpc);
    if (i < 0) throw new Error('RPC não chamada: ' + rpc + ' (fila: ' + window.__rpc.map((p) => p.rpc).join() + ')');
    window.__rpc.splice(i, 1)[0].ok(resposta);
  }, { rpc, resposta });
}

const pedidos = (page, rpc) => page.evaluate((nome) => window.__rpc.filter((p) => p.rpc === nome).map((p) => p.args), rpc);
const texto = (page) => page.locator('.tc-wiz-main').innerText();
async function foto(page, nome) {
  fs.mkdirSync(PASTA, { recursive: true });
  await page.screenshot({ path: path.join(PASTA, 'guia-ocasa-' + nome + '.png'), fullPage: true });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'sem rolagem lateral: ' + nome);
}

async function comBrowser(fn) {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  try { await fn(browser); } finally { await browser.close(); }
}

test('guia achada no e-mail: busca ao entrar, mostra a conferência e um clique segue para o Gerar', () => comBrowser(async (browser) => {
  for (const width of [1280, 390]) {
    const { page, erros } = await abrir(browser, width);
    assert.deepEqual(await pedidos(page, 'buscarGuiaOcasaTransporteEnvio'), [['a1', '1']]);
    assert.match(await texto(page), /Procurando a guia no seu e-mail/);
    const link = page.getByRole('link', { name: /gerar a AWB no site da OCASA/ });
    assert.match(await link.getAttribute('href'), /^https:\/\/pobdigital\.ocasa\.com\/mylifescience\?adr=/);
    assert.deepEqual([await link.getAttribute('target'), await link.getAttribute('rel')], ['_blank', 'noopener noreferrer']);
    assert.doesNotMatch(await texto(page), /pobdigital/);
    assert.match(await texto(page), /LABX \(SPRINGFIELD\), AMBIENTE[\s\S]*09\/12\/2026[\s\S]*Gerar pedido[\s\S]*solicitada depois, pelo e-mail do passo Enviar[\s\S]*Lista de AWB/);
    await responder(page, 'buscarGuiaOcasaTransporteEnvio', { ok: true, awbAtual: '', guias: [], outras: [{ awb: 'PK2AAA000002', motivo: 'CONGELADO' }] });
    assert.match(await texto(page), /Ainda não há guia para este envio[\s\S]*PK2AAA000002 \(CONGELADO\)/);
    await foto(page, 'aguardando-' + width);
    await page.getByRole('button', { name: /Procurar de novo/ }).click();
    await responder(page, 'buscarGuiaOcasaTransporteEnvio', { ok: true, awbAtual: '', guias: [GUIA], outras: [{ awb: 'PK2AAA000002', motivo: 'CONGELADO' }] });
    assert.match(await texto(page), /PK2AAA000001[\s\S]*Estudo[\s\S]*Destino[\s\S]*Temperatura[\s\S]*Data/);
    await foto(page, 'encontrada-' + width);
    await page.getByRole('button', { name: 'Usar esta guia e continuar' }).click();
    await page.evaluate(() => { const b = document.querySelector('[data-tc-act="guia-usar"]'); if (b) b.click(); });
    assert.deepEqual(await pedidos(page, 'usarGuiaOcasaTransporteEnvio'), [['a1', '1', 3, { messageId: 'm1' }]], 'dois cliques, um pedido');
    const registro = await page.evaluate(() => Object.assign({}, TC_ENVIO.dados.registro, { awb: 'PK2AAA000001' }));
    await responder(page, 'usarGuiaOcasaTransporteEnvio', { ok: true, versao: 4, passo: 'gerar', passos: ['conferir', 'gerar', 'anvisa'], registro, perdeuPreparo: false, aviso: '' });
    assert.deepEqual(await page.evaluate(() => [TC_ENVIO.passo, TC_ENVIO.dados.versao, TC_ENVIO.dados.registro.awb]), ['gerar', 4, 'PK2AAA000001']);
    assert.deepEqual(erros, []);
    await page.close();
  }
}));

test('PDF de outro envio: recusa mostra a diferença; arquivo que não é PDF nem sai da tela', () => comBrowser(async (browser) => {
  for (const width of [1280, 390]) {
    const { page, erros } = await abrir(browser, width);
    await responder(page, 'buscarGuiaOcasaTransporteEnvio', { ok: true, awbAtual: '', guias: [], outras: [] });
    await page.setInputFiles('#tcGuiaArquivo', { name: 'guia.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
    assert.match(await texto(page), /Escolha o PDF da guia/);
    assert.equal((await pedidos(page, 'usarGuiaOcasaTransporteEnvio')).length, 0);
    await page.setInputFiles('#tcGuiaArquivo', { name: 'PK2AAA000002.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-teste') });
    await page.waitForFunction(() => window.__rpc.some((p) => p.rpc === 'usarGuiaOcasaTransporteEnvio'));
    assert.deepEqual((await pedidos(page, 'usarGuiaOcasaTransporteEnvio'))[0][3], { arquivo: { base64: Buffer.from('%PDF-teste').toString('base64') } });
    await responder(page, 'usarGuiaOcasaTransporteEnvio', { ok: false, guia: ERRADA, mensagem: 'A guia PK2AAA000002 não é deste envio.' });
    assert.match(await texto(page), /não é deste envio[\s\S]*Guia: CONGELADO · Envio: AMBIENTE/);
    assert.equal(await page.locator('[data-tc-act="guia-usar"]').count(), 0);
    assert.equal(await page.locator('#tcGuiaArquivo').isEnabled(), true);
    await foto(page, 'recusada-' + width);
    assert.deepEqual(erros, []);
    await page.close();
  }
}));

test('número digitado: sem a guia no e-mail só segue com a confirmação, e trocar o número volta a conferir', () => comBrowser(async (browser) => {
  const { page, erros } = await abrir(browser, 1280);
  await page.getByRole('button', { name: /digitar o número/ }).click();
  await page.fill('#tcCampo_awb', 'PK2AAA00000I');
  // A busca termina enquanto a pessoa digita: o número fica.
  await responder(page, 'buscarGuiaOcasaTransporteEnvio', { ok: true, awbAtual: '', guias: [], outras: [] });
  assert.equal(await page.locator('#tcCampo_awb').inputValue(), 'PK2AAA00000I');
  await page.getByRole('button', { name: 'Conferir este número' }).click();
  assert.deepEqual((await pedidos(page, 'usarGuiaOcasaTransporteEnvio'))[0][3], { awb: 'PK2AAA00000I' });
  const semGuia = { ok: false, semGuia: true, awb: 'PK2AAA00000I', mensagem: 'Não encontrei a guia PK2AAA00000I no seu e-mail. Confira letra por letra: é fácil trocar o número 1 pela letra I e o zero pela letra O.' };
  await responder(page, 'usarGuiaOcasaTransporteEnvio', semGuia);
  await foto(page, 'digitada-1280');
  await page.fill('#tcCampo_awb', 'PK2AAA000001');
  await page.getByRole('button', { name: 'Continuar sem conferir a guia' }).click();
  assert.deepEqual((await pedidos(page, 'usarGuiaOcasaTransporteEnvio'))[0][3], { awb: 'PK2AAA000001' }, 'número novo: confere antes');
  await responder(page, 'usarGuiaOcasaTransporteEnvio', Object.assign({}, semGuia, { awb: 'PK2AAA000001' }));
  assert.match(await texto(page), /pode levar alguns minutos para chegar/);
  await page.getByRole('button', { name: 'Continuar sem conferir a guia' }).click();
  // Pede confirmação dizendo o que se perde; nada é gravado antes do sim.
  assert.equal((await pedidos(page, 'usarGuiaOcasaTransporteEnvio')).length, 0);
  const confirmacao = await page.evaluate(() => ({ titulo: window.__confirmacoes[0].titulo, mensagem: window.__confirmacoes[0].mensagem, acao: window.__confirmacoes[0].acao }));
  assert.equal(confirmacao.titulo, 'Tem certeza que deseja continuar sem conferir a guia?');
  assert.match(confirmacao.mensagem, /estudo, data, destino e temperatura[\s\S]*peticionamento sai sem a guia[\s\S]*alguns minutos/);
  assert.equal(confirmacao.acao, 'Continuar sem conferir');
  await page.evaluate(() => window.__confirmacoes[0].onConfirm());
  assert.deepEqual((await pedidos(page, 'usarGuiaOcasaTransporteEnvio'))[0][3], { awb: 'PK2AAA000001', semConferencia: true });
  // Erro do servidor: a tela volta a aceitar e guarda o número.
  await page.evaluate(() => { const i = window.__rpc.findIndex((p) => p.rpc === 'usarGuiaOcasaTransporteEnvio'); window.__rpc.splice(i, 1)[0].falha(new Error('indisponível')); });
  assert.match(await texto(page), /indisponível/);
  assert.equal(await page.locator('#tcCampo_awb').inputValue(), 'PK2AAA000001');
  assert.equal(await page.getByRole('button', { name: 'Conferir este número' }).isEnabled(), true);
  assert.deepEqual(erros, []);
}));

test('AWB da Agenda diferente da guia, guia trocada e CEP divergente: avisos na tela', () => comBrowser(async (browser) => {
  for (const width of [1280, 390]) {
    const { page, erros } = await abrir(browser, width, { awb: 'PK2AAA000001', guiasTrocadas: 'PK2AAA000007' });
    assert.match(await texto(page), /A AWB deste envio mudou[\s\S]*PK2AAA000007[\s\S]*Responder a todos/);
    const itens = ITENS.slice(0, 2).concat([{ campo: 'cep', rotulo: 'Endereço', estado: 'aviso', guia: '100 Example Avenue, CEP 00009', envio: '200 Example Avenue, CEP 00001', texto: 'Endereço diferente do cadastro do laboratório.' }], ITENS.slice(2));
    await responder(page, 'buscarGuiaOcasaTransporteEnvio', { ok: true, awbAtual: 'PK2AAA000001', guias: [Object.assign({}, GUIA, { itens })], outras: [] });
    await foto(page, 'trocada-' + width);
    await page.getByRole('button', { name: 'Usar esta guia e continuar' }).click();
    await responder(page, 'usarGuiaOcasaTransporteEnvio', { ok: false, corrigirAgenda: true, mensagem: 'A Agenda já traz a AWB PK2AAA000009 para este transporte.' });
    assert.equal(await page.getByRole('button', { name: 'Corrigir na Agenda' }).count(), 1);
    await page.getByRole('button', { name: 'Já resolvi' }).click();
    const salvar = (await pedidos(page, 'salvarTransporteEnvio'))[0];
    assert.deepEqual(salvar.slice(0, 4), ['a1', '1', 3, { guiasTrocadas: '' }]);
    const registro = await page.evaluate(() => { const r = Object.assign({}, TC_ENVIO.dados.registro); delete r.guiasTrocadas; return r; });
    await responder(page, 'salvarTransporteEnvio', { ok: true, versao: 4, passos: PASSOS, passo: 'awb', registro });
    assert.doesNotMatch(await texto(page), /A AWB deste envio mudou/);
    assert.deepEqual(erros, []);
    await page.close();
  }
}));
