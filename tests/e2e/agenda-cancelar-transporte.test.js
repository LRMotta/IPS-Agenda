'use strict';
/* global window, document */

// Ponta a ponta no navegador: transporte com coleta pedida cancelado pela edição do agendamento. O salvamento devolve a
// pendência; a caixa de cancelamento do Transporte (modo Agenda) mostra a prévia e o salvamento é refeito com a decisão.
// Scripts reais da Agenda e do Transporte; só as RPCs são simuladas.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { loadPlaywright } = require('../helpers/playwright-runtime');
const { agendaBrowserFixture } = require('../helpers/agenda-browser-fixture');
const { readProjectFile } = require('../helpers/load-app-script');

let browser;
before(async () => { browser = await loadPlaywright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

const sem = (nome) => readProjectFile(nome).replace(/^\s*<script>\s*/i, '').replace(/\s*<\/script>\s*$/i, '');

const PENDENTE = {
  erro: 'Há coleta pedida à courier neste agendamento. Confirme como avisar a courier do cancelamento antes de salvar.',
  transporteCancelamentoPendente: [{ agendaId: 'A', slot: '1', slotRotulo: 'Transporte I', courier: 'MARKEN', temperatura: 'CONGELADO', awb: '123456', data: '21/12/2026', hora: '09:00', participante: 'Pessoa', projeto: 'LEON', visita: 'V1' }]
};
const PREVIA = { ok: true, mensagemId: 'm2', assunto: 'RE: Pedido de coleta', de: 'coleta@marken.example', recebidaEm: '2026-12-17T15:00:00.000Z', destinatarios: ['coleta@marken.example'], texto: 'Prezados,\n\nSolicitamos o cancelamento da coleta agendada.' };

async function cenario(run) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(3000);
    const erros = await agendaBrowserFixture(page);
    // A fixture já traz a caixa real (IndexExtraModals.html).
    await page.evaluate(() => {
      window.CURRENT_ACCESS = { ok: true, email: 'eu@example.invalid', role: 'user' };
      window.getCurrentPage = () => 'agenda';
      window.appConfirmNavigationIfDirty = () => true;
      window.agendaReleaseEditPresence = () => {};
    });
    await page.addScriptTag({ content: sem('IndexTransporteCentralScripts.html') });
    await page.evaluate(() => {
      window.setAgendaSelectValue('agC1Nome', 'Marken');
      window.setAgendaSelectValue('agC1Temp', 'Congelado');
      window.setAgendaSelectValue('agC1Destino', 'Lab C');
      window.setAgendaFieldValue('agC1Awb', '123456789012');
      window.setAgendaFieldValue('agData', '2026-12-21');
      window.setAgendaFieldValue('agHora', '09:00');
      window.setAgendaFieldValue('agVisita', 'V1');
      window.setAgendaSelectValue('agParticipante', 'CAD-TESTE', 'Pessoa de teste');
      window._agendaParticipanteInfo = { id: 'CAD-TESTE', nome: 'Pessoa de teste', numId: '001', projeto: 'Estudo A' };
      window.calls.length = 0;
    });
    await run(page);
    assert.deepEqual(erros, [], 'nenhum erro de JavaScript ou console');
  } finally { await context.close(); }
}

async function responder(page, metodo, resposta) {
  await page.evaluate(({ metodo, resposta }) => {
    const i = window.calls.findIndex((c) => c.method === metodo);
    if (i < 0) throw new Error('RPC não chamada: ' + metodo + ' (' + window.calls.map((c) => c.method).join() + ')');
    window.calls.splice(i, 1)[0].success(resposta);
  }, { metodo, resposta });
}

const rpcs = (page) => page.evaluate(() => window.calls.map((c) => c.method));
const salvamentos = (page) => page.evaluate(() => window.calls.filter((c) => c.method === 'atualizarAgendaEventoCompleto').map((c) => c.args[0].transporteCancelamentos || null));

async function salvarAtePendencia(page) {
  await page.evaluate(() => window.salvarAgendaEvento());
  assert.deepEqual(await salvamentos(page), [null], 'primeiro salvamento sem decisão');
  await responder(page, 'atualizarAgendaEventoCompleto', PENDENTE);
  assert.equal(await page.locator('#modalCancelarTransporteCentral').evaluate((m) => m.classList.contains('open')), true);
  const caixa = await page.locator('#modalCancelarTransporteCentral .confirm-box').boundingBox();
  const topo = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y).closest('#modalCancelarTransporteCentral'), { x: caixa.x + caixa.width / 2, y: caixa.y + 20 });
  assert.equal(topo, true, 'a caixa fica sobre a edição do agendamento');
  assert.equal(await page.locator('#agendaCreatePanel').evaluate((p) => p.classList.contains('open')), true, 'a edição continua aberta');
  const previa = await page.evaluate(() => window.calls.find((c) => c.method === 'getTransporteCancelamento'));
  assert.deepEqual(previa.args, ['A', '1']);
}

test('Agenda: enviar o cancelamento refaz o salvamento com a mensagem da prévia', async () => {
  await cenario(async (page) => {
    await salvarAtePendencia(page);
    assert.equal(await page.locator('#tcCancConfirmar').isDisabled(), true, 'só depois da prévia');
    assert.equal(await page.locator('#tcCancSemEmail').isVisible(), true);
    await responder(page, 'getTransporteCancelamento', PREVIA);
    assert.match(await page.locator('#tcCancAviso').innerText(), /Ao salvar, o pedido de cancelamento será enviado/);
    assert.match(await page.locator('#tcCancConfirmar').innerText(), /Sim, enviar o cancelamento/);
    assert.match(await page.locator('#tcCancTexto').innerText(), /Solicitamos o cancelamento/);
    await page.locator('#tcCancConfirmar').click();
    assert.equal(await page.locator('#modalCancelarTransporteCentral').evaluate((m) => m.classList.contains('open')), false);
    assert.ok(!(await rpcs(page)).includes('cancelarTransporteConfirmado'), 'o e-mail sai no salvamento da Agenda');
    assert.deepEqual(await salvamentos(page), [[{ slot: '1', enviar: true, mensagemId: 'm2' }]]);
  });
});

test('Agenda: conversa não encontrada permite "Já avisei a courier"', async () => {
  await cenario(async (page) => {
    await salvarAtePendencia(page);
    await responder(page, 'getTransporteCancelamento', { erro: 'Não encontrei, no seu Gmail, a conversa deste transporte com a MARKEN.' });
    assert.equal(await page.locator('#tcCancConfirmar').isDisabled(), true);
    assert.match(await page.locator('#tcCancStatus').innerText(), /Não encontrei/);
    await page.locator('#tcCancSemEmail').click();
    assert.equal(await page.locator('#modalCancelarTransporteCentral').evaluate((m) => m.classList.contains('open')), false);
    assert.deepEqual(await salvamentos(page), [[{ slot: '1', semEmail: true }]]);
  });
});

test('Agenda: Voltar fecha a caixa sem salvar; a resposta atrasada da prévia é ignorada', async () => {
  await cenario(async (page) => {
    await salvarAtePendencia(page);
    await page.locator('#modalCancelarTransporteCentral .btn-txt', { hasText: 'Voltar' }).click();
    assert.equal(await page.locator('#modalCancelarTransporteCentral').evaluate((m) => m.classList.contains('open')), false);
    await responder(page, 'getTransporteCancelamento', PREVIA);
    assert.equal(await page.locator('#modalCancelarTransporteCentral').evaluate((m) => m.classList.contains('open')), false);
    assert.deepEqual(await salvamentos(page), [], 'nenhum novo salvamento');
    assert.equal(await page.locator('#agendaCreatePanel').evaluate((p) => p.classList.contains('open')), true);
    assert.match(await page.locator('#agendaStatusMsg').innerText(), /Nada foi salvo/);
  });
});
