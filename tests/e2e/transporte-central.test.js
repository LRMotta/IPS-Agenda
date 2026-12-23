'use strict';
/* global document, window, getComputedStyle, transpCentralCarregar, transpCentralAba, transpCentralFecharCancelamento, transpCentralFecharEnviada, transpCentralHtmlFazer */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadPlaywright } = require('../helpers/playwright-runtime');
const { installMaterialIcons } = require('../helpers/material-icons');
const { readProjectFile } = require('../helpers/load-app-script');

function script(nome) {
  return readProjectFile(nome).replace(/^\s*<script>/i, '').replace(/<\/script>\s*$/i, '');
}

async function abrir(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  const erros = [];
  page.on('pageerror', (erro) => erros.push(erro.message));
  page.on('console', (mensagem) => { if (['error', 'warning'].includes(mensagem.type())) erros.push(mensagem.text()); });
  await page.route('**/*', (route) => route.abort());
  await page.setContent('<!doctype html><html lang="pt-BR"><head><title>Transporte — teste local</title>' +
    readProjectFile('IndexStyles.html') + readProjectFile('IndexStylesAfterDashboard.html') + readProjectFile('IndexTransporteCentralStyles.html') +
    '<style>.material-symbols-outlined{display:inline-block;width:1em;overflow:hidden}</style></head><body>' +
    '<div class="main"><div class="top-bar"><span class="page-title">Transporte</span></div><div class="content">' +
    readProjectFile('IndexTransporteCentralContent.html') + '</div></div></body></html>');
  await page.evaluate(() => {
    window.CURRENT_ACCESS = { ok: true, email: 'admin@example.invalid', role: 'admin' };
    window.getCurrentPage = () => 'transporte-central';
    window.esc = (valor) => String(valor ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    window.appErrorMessage = (erro) => String((erro && erro.message) || erro || 'Erro');
    window.snack = (mensagem) => { window.__erros = (window.__erros || []).concat(String(mensagem)); };
    window.snackErro = (mensagem) => { window.__erros = (window.__erros || []).concat(String((mensagem && mensagem.message) || mensagem)); };
    window.abrirPendenciaAgendaRegistro = (id) => { window.__aberto = id; };
    window.__pedidos = [];
    window.google = { script: { run: { withSuccessHandler(ok) { return { withFailureHandler(falha) { return { getTransporteTarefas() { window.__pedidos.push({ ok, falha }); }, getTransporteEnvio(...args) { window.__pedidos.push({ rpc: 'getTransporteEnvio', args, ok, falha }); } }; } }; } } } };
    document.getElementById('page-transporte-central').classList.add('active');
  });
  await page.addScriptTag({ content: script('SharedAccessRules.html') });
  await page.addScriptTag({ content: script('IndexTransporteCentralScripts.html') });
  await page.addScriptTag({ content: script('IndexTransporteCentralEnvio.html') });
  return { page, erros };
}

const RESPOSTA = {
  ok: true, janelaDiasUteis: 7, maisAdiante: { transportes: 0 }, acompanhar: { peticionamento: [{ agendaId: 'g1' }, { agendaId: 'g2' }] },
  tarefas: [
    { agendaId: 'a1', data: '02/10/2026', hora: '09:00', participante: 'Pessoa A', projeto: 'Estudo X', visita: 'V1', titulo: 'Preparar 2 transportes',
      prazoLabel: 'Em 3h', comPessoa: 'Ana', parouNoPasso: 2, parouNoPassoNome: 'gerar', parouNoPassoTotal: 3,
      transportes: [{ slotRotulo: 'Transporte I', courier: 'OCASA', temperatura: 'CONGELADO', destino: 'LAB X', situacao: 'preparar' },
        { slotRotulo: 'Backup', courier: 'MARKEN', temperatura: 'AMBIENTE', destino: 'LAB X', situacao: 'preparar' }] },
    { agendaId: 'a2', data: '06/10/2026', hora: '10:00', participante: 'Pessoa B', projeto: 'Estudo Y', visita: 'V2', titulo: 'Enviar o pedido de coleta à courier',
      prazoLabel: '', comPessoa: '', parouNoPasso: 0, transportes: [{ slotRotulo: 'Transporte I', courier: 'MARKEN', temperatura: 'CONGELADO', destino: 'LAB Y', awb: '123', situacao: 'enviar_doc' }] }
  ]
};

test('Transporte (piloto): próxima tarefa, lista, etiquetas e aviso de peticionamento', async () => {
  // Browser plugin not available: Chromium local com rede bloqueada e RPCs simuladas.
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  try {
    for (const width of [1280, 390]) {
      const { page, erros } = await abrir(browser, width);
      await page.evaluate(() => transpCentralCarregar(false));
      assert.equal(await page.evaluate(() => window.__pedidos.length), 1);
      assert.equal(await page.locator('#tcFazer').getAttribute('aria-busy'), 'true');
      // Botão no padrão do app: rótulo, ocupado durante a leitura e o horário da última leitura.
      assert.equal(await page.locator('#tcRefresh').getAttribute('class'), 'btn-refresh');
      assert.equal(await page.locator('#tcRefresh').isDisabled(), true);
      assert.equal(await page.locator('#tcTs').innerText(), '');
      await page.evaluate((resposta) => window.__pedidos[0].ok(resposta), RESPOSTA);
      assert.equal(await page.locator('#tcFazer').getAttribute('aria-busy'), 'false');
      assert.equal(await page.locator('#tcRefresh').isDisabled(), false);
      assert.match(await page.locator('#tcRefresh').innerText(), /Atualizar tarefas\s*Atualizado: \d{2}:\d{2}/);
      assert.equal(await page.locator('.tc-title').innerText(), 'Preparar 2 transportes');
      assert.equal(await page.locator('#tcTabFazer').innerText(), 'Para fazer (2)');
      // Não fica preso à primeira tarefa: cada transporte da próxima tem seu próprio botão, e cada linha da lista também começa.
      assert.equal(await page.locator('.tc-next [data-tc-comecar][data-tc-slot]').count(), 2);
      // A próxima já foi iniciada (Parou no passo Gerar): o botão diz Continuar, não Começar.
      assert.match(await page.locator('.tc-next .btn-new').innerText(), /Continuar os 2 transportes/);
      assert.doesNotMatch(await page.locator('.tc-next .btn-new').innerText(), /Começar/);
      // A da lista ainda não começou: segue "Começar".
      assert.match(await page.locator('.tc-list .tc-item [data-tc-comecar]').innerText(), /Começar/);
      assert.equal(await page.locator('.tc-list .tc-item [data-tc-comecar]').count(), 1);
      assert.doesNotMatch(await page.locator('.tc-list').innerText(), /SITUAÇÃO|Situação/);
      assert.match(await page.locator('#tcFazer').innerText(), /Sugerida pelo sistema: a que vence primeiro, pela data do envio ou pelo prazo para pedir a caixa especial/);
      assert.doesNotMatch(await page.locator('#page-transporte-central .tc-head').innerText(), /Sugerida pelo sistema/, 'a frase não fica mais no topo de todas as abas');
      const titulo = await page.locator('.tc-title').innerText();
      assert.doesNotMatch(titulo, /Backup|Transporte I/, 'o tipo do transporte não vai no título');
      // Um transporte por linha, como na Agenda: transporte (atalho) · temperatura (chip com a cor da Agenda) · laboratório.
      // Os dois transportes pedem a mesma coisa (o título já diz): sem etiqueta de etapa em cada um.
      const linhasCard = page.locator('.tc-next .tc-tr');
      assert.equal(await linhasCard.count(), 2);
      assert.equal(await linhasCard.nth(0).locator('.tc-tr-quem').innerText(), 'play_arrow\nTRANSPORTE I\nOCASA');
      assert.equal(await linhasCard.nth(0).locator('.tc-tr-temp').innerText(), 'CONGELADO');
      assert.match(await linhasCard.nth(0).locator('.tc-tr-temp').getAttribute('class'), /temp-congelado/);
      assert.match(await linhasCard.nth(1).locator('.tc-tr-temp').getAttribute('class'), /temp-ambiente/);
      assert.match(await linhasCard.nth(0).locator('.tc-tr-lab').innerText(), /LAB X$/);
      assert.match(await linhasCard.nth(0).innerText(), /Aguardando AWB/);
      assert.match(await linhasCard.nth(1).locator('.tc-tr-quem').innerText(), /BACKUP\s+MARKEN/);
      assert.equal(await page.locator('.tc-next .tc-tr-etapa').count(), 0);
      assert.doesNotMatch(await page.locator('.tc-transports').innerText(), /Preparar/);
      assert.match(await page.locator('.tc-badges').innerText(), /Em 3h/);
      assert.match(await page.locator('.tc-badges').innerText(), /Parou no passo Gerar · 2 de 3/);
      assert.match(await page.locator('.tc-badges').innerText(), /Com Ana agora/);
      assert.equal(await page.locator('.tc-list .tc-item').count(), 1);
      // Exceção (pedido de coleta) salta aos olhos como etiqueta; o transporte segue na linha, sem atalho (é um só).
      assert.equal(await page.locator('.tc-list .tc-tr-etapa-tarefa').innerText(), 'priority_high\nEnviar o pedido de coleta à courier');
      assert.equal(await page.locator('.tc-list .tc-item-title').count(), 0, 'sem título em negrito na fila');
      const linhaLista = page.locator('.tc-list .tc-item .tc-tr');
      assert.match(await linhaLista.locator('.tc-tr-quem').innerText(), /TRANSPORTE I\s+MARKEN/);
      assert.equal(await linhaLista.locator('button').count(), 0);
      assert.equal(await linhaLista.locator('.tc-tr-temp').innerText(), 'CONGELADO');
      assert.match(await linhaLista.locator('.tc-tr-lab').innerText(), /LAB Y$/);
      // Laboratório no tamanho e no cinza do protocolo.
      const [labFonte, protoFonte] = await Promise.all(['.tc-list .tc-tr-lab', '.tc-list .tc-trans-quem span'].map((s) => page.locator(s).first().evaluate((el) => getComputedStyle(el).fontSize)));
      assert.equal(labFonte, protoFonte);
      if (width >= 1280) {
        assert.equal(await page.locator('.tc-list .tc-thead').innerText(), 'ENVIO\nPARTICIPANTE\nTRANSPORTE\nTEMPERATURA\nDESTINO');
        // Temperatura alinhada com o cabeçalho.
        const [cab, chip] = await Promise.all([page.locator('.tc-list .tc-tr-cab > span').nth(1).boundingBox(), linhaLista.locator('.tc-tr-temp').boundingBox()]);
        assert.ok(Math.abs(cab.x - chip.x) < 2, 'temperatura alinhada com o cabeçalho');
      }
      // Regra do título na fila: "Preparar…" some; exceções viram etiqueta; situações misturadas marcam só o diferente.
      const fila = await page.evaluate(() => {
        const base = { data: '09/10/2026', hora: '09:00', participante: 'P', projeto: 'E', visita: 'V', prazoLabel: '', parouNoPasso: 0 };
        const tr = (slot, situacao) => ({ slot, slotRotulo: 'Transporte ' + slot, courier: 'MARKEN', temperatura: 'AMBIENTE', destino: 'LAB', situacao });
        const html = transpCentralHtmlFazer({ tarefas: [Object.assign({ agendaId: 'z0', titulo: 'x', transportes: [tr('I', 'preparar')] }, base),
          Object.assign({ agendaId: 'z1', titulo: 'Preparar 2 transportes', transportes: [tr('I', 'preparar'), tr('II', 'preparar')] }, base),
          Object.assign({ agendaId: 'z2', titulo: 'Pedir a coleta à PINEX', transportes: [tr('I', 'pinex_pedir')] }, base),
          Object.assign({ agendaId: 'z3', titulo: 'Preparar o transporte', transportes: [tr('I', 'preparar'), tr('II', 'enviar_doc')] }, base)], maisAdiante: {} });
        const d = document.createElement('div'); d.innerHTML = html;
        const item = (id) => d.querySelector('[data-tc-id="' + id + '"]');
        return ['z1', 'z2', 'z3'].map((id) => [item(id).querySelectorAll('.tc-tr-etapa-tarefa').length, [...item(id).querySelectorAll('.tc-tr .tc-tr-etapa')].map((e) => e.textContent),
          item(id).querySelectorAll('button.tc-tr-quem').length, /Preparar/.test(item(id).textContent)]);
      });
      assert.deepEqual(fila, [[0, [], 2, false], [1, [], 0, false], [0, ['Enviar pedido de coleta'], 2, false]]);
      assert.equal(await page.evaluate(() => { const d = document.createElement('div'); d.innerHTML = transpCentralHtmlFazer({ tarefas: [{ agendaId: 'z', titulo: 'Pedir a coleta à PINEX', transportes: [{ slot: '1', situacao: 'pinex_pedir' }] }] }); return d.querySelectorAll('.tc-next .tc-tr-etapa').length; }), 0, 'no card o título já diz a etapa');
      assert.equal(await page.locator('.tc-item.urgent').count(), 0);
      assert.match(await page.locator('.tc-footer').innerText(), /2 transportes aguardando peticionamento \(GRU e extrato\)/);
      await page.locator('[data-tc-abrir]').click();
      assert.equal(await page.evaluate(() => window.__aberto), 'a1');
      // A aba "Em breve" não existe mais; o aviso do peticionamento leva a Acompanhar.
      assert.equal(await page.locator('#tcTabs [role="tab"]').count(), 5);
      assert.equal(await page.locator('#tcAdiante').count(), 0, 'sem envios futuros, sem a seção');
      await page.locator('[data-tc-ir="acompanhar"]').click();
      assert.equal(await page.locator('#tcPanelAcompanhar').isVisible(), true);
      assert.equal(await page.locator('#tcPanelFazer').isVisible(), false);
      await page.evaluate(() => transpCentralAba('fazer'));
      const overflow = await page.evaluate(() => { const c = document.querySelector('.content'); return c.scrollWidth > c.clientWidth; });
      assert.equal(overflow, false, 'sem rolagem horizontal em ' + width + 'px');
      const saida = path.join(process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright'));
      fs.mkdirSync(saida, { recursive: true });
      await page.screenshot({ path: path.join(saida, 'transporte-central-' + width + '.png'), fullPage: true });
      assert.deepEqual(erros, []);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('Transporte (piloto): vazio, erro e respostas fora de ordem', async () => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  try {
    const { page, erros } = await abrir(browser, 1280);
    await page.evaluate(() => { transpCentralCarregar(false); transpCentralCarregar(true); });
    // A resposta da primeira consulta chega depois da segunda e não pode sobrescrever a tela.
    await page.evaluate((resposta) => { window.__pedidos[1].ok({ ok: true, tarefas: [], maisAdiante: { transportes: 0 } }); window.__pedidos[0].ok(resposta); }, RESPOSTA);
    assert.match(await page.locator('#tcFazer').innerText(), /Tudo feito por agora/);
    assert.equal(await page.locator('.tc-footer').count(), 0);
    // Outra conta ou outra tela: resposta ignorada.
    await page.evaluate(() => transpCentralCarregar(true));
    await page.evaluate((resposta) => { window.CURRENT_ACCESS = { ok: true, email: 'outra@example.invalid', role: 'admin' }; window.__pedidos[2].ok(resposta); }, RESPOSTA);
    assert.match(await page.locator('#tcFazer').innerText(), /Tudo feito por agora/);
    await page.evaluate(() => { window.CURRENT_ACCESS = { ok: true, email: 'admin@example.invalid', role: 'admin' }; transpCentralCarregar(true); });
    // Leitura com falha: o botão volta a funcionar e o horário continua o da última leitura que deu certo.
    const horario = await page.locator('#tcTs').innerText();
    assert.match(horario, /^Atualizado: \d{2}:\d{2}$/);
    await page.evaluate(() => window.__pedidos[3].falha(new Error('Acesso permitido apenas para administradores.')));
    assert.deepEqual(await page.evaluate(() => window.__erros), ['Acesso permitido apenas para administradores.']);
    assert.equal(await page.locator('#tcRefresh').isDisabled(), false);
    assert.equal(await page.locator('#tcTs').innerText(), horario);
    // Disponível para todos os perfis: quem não é admin também carrega a lista.
    await page.evaluate(() => { window.CURRENT_ACCESS = { ok: true, email: 'u@example.invalid', role: 'user' }; transpCentralCarregar(true); });
    assert.equal(await page.evaluate(() => window.__pedidos.length), 5);
    await page.evaluate((resposta) => window.__pedidos[4].ok(resposta), RESPOSTA);
    assert.doesNotMatch(await page.locator('#tcFazer').innerText(), /Carregando/);
    assert.deepEqual(erros, []);
  } finally { await browser.close(); }
});

const ITEM = (extra) => Object.assign({ agendaId: 'x1', data: '06/10/2026', hora: '09:00', participante: 'Pessoa X', projeto: 'Estudo X', visita: 'V1', prazoLabel: '',
  slot: '1', slotRotulo: 'Transporte I', courier: 'OCASA', temperatura: 'CONGELADO', destino: 'LAB X', awb: '111' }, extra || {});

const COMPLETA = {
  ok: true, janelaDiasUteis: 7, tarefas: [],
  maisAdiante: { transportes: 4, visitas: 3, primeiraData: '13/10/2026', semanas: [
    { chave: '12/10/2026', rotulo: 'Semana de 12/10 a 18/10', itens: [ITEM({ agendaId: 's1', data: '16/10/2026', viraTarefaEm: '09/10/2026' }), ITEM({ agendaId: 's2', data: '16/10/2026', viraTarefaEm: '09/10/2026' })] },
    { chave: '19/10/2026', rotulo: 'Semana de 19/10 a 25/10', itens: [ITEM({ agendaId: 's3', data: '19/10/2026', viraTarefaEm: '12/10/2026', situacao: 'preparar' }),
      ITEM({ agendaId: 's3', data: '19/10/2026', viraTarefaEm: '12/10/2026', slot: '2', slotRotulo: 'Transporte II', courier: 'PINEX', situacao: 'pinex_pedir' })] }] },
  acompanhar: {
    confirmacao: [ITEM({ agendaId: 'c1', prazoLabel: 'Em 3h', envioSemVinculo: true, podeCancelar: true })],
    pinex: [ITEM({ agendaId: 'p1', courier: 'PINEX (Agendamento)', awb: '', podeCancelar: true })],
    transito: [ITEM({ agendaId: 't1', slot: '2', slotRotulo: 'Transporte II', courier: 'DHL', awb: '222', trackingUrl: 'https://rastreio.example.invalid/222', diasDesdeEnvio: 3 }),
      ITEM({ agendaId: 't2', courier: 'MARKEN', awb: '333', trackingUrl: '', diasDesdeEnvio: 1 })] },
  backups: [ITEM({ agendaId: 'b1', slotRotulo: 'Backup', prazoLabel: 'Atrasada', awb: '' }), ITEM({ agendaId: 'b2', slotRotulo: 'Backup II', awb: '' })]
};

test('Acompanhar, Mais adiante e Backups: seções, acordeão, rastreio, entrega e abertura da Agenda', async () => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  try {
    for (const width of [1280, 390]) {
      const { page, erros } = await abrir(browser, width);
      await page.evaluate(() => {
        window.abrirPendenciaTracking = (_e, url) => { window.__rastreio = url; };
        window.confirmarEntregaPendencia = (...args) => { window.__entrega = args.slice(1); };
      });
      await page.evaluate(() => transpCentralCarregar(false));
      await page.evaluate((resposta) => window.__pedidos[0].ok(resposta), COMPLETA);
      // Contagens nas abas.
      assert.equal(await page.locator('#tcTabFazer').innerText(), 'Para fazer', 'os futuros não iniciados não entram na contagem');
      assert.equal(await page.locator('#tcTabAcompanhar').innerText(), 'Acompanhar (2)');
      assert.equal(await page.locator('#tcTabTransito').innerText(), 'Em trânsito (2)');
      assert.equal(await page.locator('#tcTabBackups').innerText(), 'Backups não agendados (2)');
      // Acompanhar.
      await page.evaluate(() => transpCentralAba('acompanhar'));
      const acomp = await page.locator('#tcAcompanhar').innerText();
      assert.match(acomp, /Aguardando confirmação da courier[\s\S]*Em 3h[\s\S]*Aguardando resposta da PINEX/i);
      assert.doesNotMatch(acomp, /Em trânsito/i, 'os envios em trânsito ficam na aba própria');
      // Sem o e-mail do pedido vinculado, a linha avisa que a cobrança é manual.
      assert.match(acomp, /Envio não vinculado · cobrar à mão/);
      assert.equal(await page.locator('#tcAcompanhar [data-tc-id="c1"] .chip-orange').count(), 1);
      await page.locator('#tcAcompanhar [data-tc-abrir="c1"]').click();
      assert.equal(await page.evaluate(() => window.__aberto), 'c1');
      // Em trânsito: aba própria, contagem de dias e ações lado a lado.
      await page.evaluate(() => transpCentralAba('transito'));
      assert.equal(await page.locator('#tcPanelTransito').isVisible(), true);
      assert.equal(await page.locator('#tcPanelAcompanhar').isVisible(), false);
      const transito = await page.locator('#tcTransito').innerText();
      assert.match(transito, /Pessoa X[\s\S]*Enviada há 3 dias[\s\S]*Enviada há 1 dia/);
      // Linhas no desenho do Para fazer: transporte · temperatura · destino, e AWB, detalhe e ações no fim da linha.
      const linhaTransito = page.locator('#tcTransito [data-tc-id="t1"] .tc-tr');
      assert.match(await linhaTransito.locator('.tc-tr-quem').innerText(), /TRANSPORTE II\s+DHL/);
      assert.equal(await linhaTransito.locator('.tc-tr-temp').innerText(), 'CONGELADO');
      assert.match(await linhaTransito.locator('.tc-tr-lab').innerText(), /LAB X$/);
      assert.equal(await linhaTransito.locator('.tc-tr-fim [data-tc-entrega]').count(), 1);
      assert.match(await linhaTransito.locator('.tc-tr-fim').innerText(), /222[\s\S]*Enviada há 3 dias/);
      if (width >= 1280) {
        const [cab, chip] = await Promise.all([page.locator('#tcTransito .tc-tr-cab > span').nth(1).boundingBox(), linhaTransito.locator('.tc-tr-temp').boundingBox()]);
        assert.ok(Math.abs(cab.x - chip.x) < 2, 'temperatura alinhada com o cabeçalho');
      }
      assert.equal(await page.locator('[data-tc-rastreio]').count(), 1, 'lupa só com rastreio');
      if (width >= 1280) {
        const lupa = await page.locator('#tcTransito [data-tc-rastreio]').boundingBox();
        const botao = await page.locator('#tcTransito [data-tc-entrega^="t1|"]').boundingBox();
        assert.ok(Math.abs((lupa.y + lupa.height / 2) - (botao.y + botao.height / 2)) < 4, 'lupa e Confirmar entrega na mesma linha');
        const pagina = await page.locator('#page-transporte-central .tc-wrap').boundingBox();
        assert.ok(pagina.width > 1000, 'a tela usa a largura toda: ' + pagina.width);
      }
      await page.locator('[data-tc-rastreio]').click();
      assert.equal(await page.evaluate(() => window.__rastreio), 'https://rastreio.example.invalid/222');
      await page.locator('[data-tc-entrega^="t1|"]').click();
      assert.deepEqual(await page.evaluate(() => window.__entrega), ['t1', 'Transporte II', '222', 'Pessoa X', 'DHL', 'CONGELADO', '06/10/2026', '09:00', 'Estudo X', 'V1']);
      // Depois da confirmação (gancho do modal das Pendências) a lista é relida.
      await page.evaluate(() => window.transpCentralAposEntrega());
      assert.equal(await page.evaluate(() => window.__pedidos.length), 2);
      await page.evaluate((resposta) => window.__pedidos[1].ok(resposta), Object.assign({}, COMPLETA, { acompanhar: Object.assign({}, COMPLETA.acompanhar, { transito: [] }) }));
      assert.match(await page.locator('#tcTransito').innerText(), /Nenhum transporte em trânsito/i);
      assert.equal(await page.locator('#tcTabTransito').innerText(), 'Em trânsito');
      // Mais adiante, no fim do Para fazer: semanas recolhidas, uma aberta por vez; uma linha por visita, com Começar.
      await page.evaluate(() => transpCentralAba('fazer'));
      assert.match(await page.locator('#tcFazer').innerText(), /Tudo feito por agora[\s\S]*Mais adiante/i);
      assert.equal(await page.locator('.tc-semana-cab[aria-expanded="true"]').count(), 0);
      assert.equal(await page.locator('#tcSemana0').isVisible(), false);
      await page.locator('.tc-semana-cab').first().click();
      assert.equal(await page.locator('.tc-semana-cab').first().getAttribute('aria-expanded'), 'true');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'tcSemanaBtn0', 'o foco fica no botão da semana');
      assert.match(await page.locator('#tcSemana0').innerText(), /16\/10\/2026[\s\S]*Pessoa X[\s\S]*Transporte I[\s\S]*OCASA[\s\S]*CONGELADO[\s\S]*LAB X[\s\S]*Começar[\s\S]*No prazo a partir de 09\/10\/2026/i);
      // Mesmo desenho do Para fazer: um transporte por linha, temperatura com a cor da Agenda e cabeçalho com as colunas.
      assert.match(await page.locator('#tcSemana0 .tc-tr-temp').first().getAttribute('class'), /temp-congelado/);
      if (width >= 1280) assert.equal(await page.locator('#tcSemana0 .tc-thead').innerText(), 'ENVIO\nPARTICIPANTE\nTRANSPORTE\nTEMPERATURA\nDESTINO');
      // s1 e s2 são visitas diferentes no mesmo dia: duas linhas; a data em destaque vem de dataOrdem quando houver.
      assert.equal(await page.locator('#tcSemana0 .tc-breve-linha').count(), 2);
      fs.mkdirSync(process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright'), { recursive: true });
      await page.screenshot({ path: path.join(process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright'), 'transporte-adiante-' + width + '.png'), fullPage: true });
      await page.locator('.tc-semana-cab').nth(1).click();
      assert.equal(await page.locator('.tc-semana-cab').first().getAttribute('aria-expanded'), 'false');
      assert.equal(await page.locator('.tc-semana-cab').nth(1).getAttribute('aria-expanded'), 'true');
      assert.equal(await page.locator('#tcSemana0').isVisible(), false);
      assert.equal(await page.locator('#tcSemana1').isVisible(), true);
      // Dois transportes na visita: cada um é o atalho do seu slot; a exceção leva a etapa.
      assert.match(await page.locator('#tcSemana1 [data-tc-slot="2"]').innerText(), /TRANSPORTE II\s+PINEX/);
      assert.equal(await page.locator('#tcSemana1 .tc-tr-etapa').innerText(), 'Pedir a coleta');
      // Começar um envio futuro abre o passo a passo dele, mesmo sem a visita estar na lista de tarefas.
      await page.getByRole('button', { name: 'Começar os transportes de Pessoa X' }).click();
      assert.deepEqual(await page.evaluate(() => window.__pedidos[window.__pedidos.length - 1].args), ['s3', '1']);
      await page.evaluate(() => { window.TC_ENVIO.aberto = false; document.getElementById('tcWizard').hidden = true; document.getElementById('tcTabs').hidden = false; });
      // Clicar na semana aberta recolhe.
      await page.evaluate(() => transpCentralAba('fazer'));
      await page.locator('.tc-semana-cab').nth(1).click();
      assert.equal(await page.locator('.tc-semana-cab[aria-expanded="true"]').count(), 0);
      // Backups não agendados.
      await page.evaluate(() => transpCentralAba('backups'));
      // Rótulo do slot em maiúsculas pelo CSS: a comparação ignora caixa.
      assert.match(await page.locator('#tcBackups').innerText(), /Atrasada[\s\S]*Backup II/i);
      assert.equal(await page.locator('#tcBackups .tc-acomp.urgent').count(), 1);
      await page.getByRole('button', { name: 'Abrir agendamento' }).first().click();
      assert.equal(await page.evaluate(() => window.__aberto), 'b1');
      // Aguardando a PINEX: "Informar os números" abre o passo a passo do mesmo transporte, no slot certo.
      await page.evaluate(() => transpCentralAba('acompanhar'));
      await page.getByRole('button', { name: 'Informar os números da PINEX' }).click();
      assert.deepEqual(await page.evaluate(() => window.__pedidos[window.__pedidos.length - 1].args), ['p1', '1']);
      assert.equal(await page.evaluate(() => window.TC_ENVIO.agendaId + '|' + window.TC_ENVIO.slot), 'p1|1');
      await page.evaluate(() => { window.TC_ENVIO.aberto = false; transpCentralAba('backups'); });
      const overflow = await page.evaluate(() => { const c = document.querySelector('.content'); return c.scrollWidth > c.clientWidth; });
      assert.equal(overflow, false, 'sem rolagem horizontal em ' + width + 'px');
      const saida = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
      fs.mkdirSync(saida, { recursive: true });
      await page.evaluate(() => transpCentralAba('acompanhar'));
      await page.screenshot({ path: path.join(saida, 'transporte-acompanhar-' + width + '.png'), fullPage: true });
      assert.deepEqual(erros, []);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('Aguardando peticionamento: botão só para quem peticiona, com caixa de confirmação', async () => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  const modais = readProjectFile('IndexExtraModals.html');
  const inicio = modais.indexOf('<!-- GRU E EXTRATO PRONTOS');
  const modal = modais.slice(inicio, modais.indexOf('<!-- CANCELAR TRANSPORTE CONFIRMADO', inicio));
  try {
    const { page, erros } = await abrir(browser, 1280);
    await page.evaluate((html) => {
      document.body.insertAdjacentHTML('beforeend', html);
      window.abrirOverlay = (id) => { const el = document.getElementById(id); el.classList.add('open'); el.removeAttribute('inert'); };
      window.fecharOverlay = (id) => { const el = document.getElementById(id); el.classList.remove('open'); el.setAttribute('inert', ''); };
      window.__rpcGru = [];
      const run = window.google.script.run;
      window.google.script.run = { withSuccessHandler: (ok) => ({ withFailureHandler: (falha) => ({
        getTransporteTarefas() { window.__pedidos.push({ ok, falha }); },
        marcarGruExtratoProntosTransporte(...args) { window.__rpcGru.push({ args, ok, falha }); }
      }) }) };
      void run;
    }, modal);
    const dados = (pode) => ({ ok: true, janelaDiasUteis: 7, tarefas: [], maisAdiante: { transportes: 0, semanas: [] }, backups: [], podePeticionar: pode,
      acompanhar: { confirmacao: [], pinex: [], transito: [], peticionamento: [ITEM({ agendaId: 'g1', slot: '2', slotRotulo: 'Transporte II', participante: 'M.S.' })] } });
    await page.evaluate(() => transpCentralCarregar(false));
    await page.evaluate((d) => window.__pedidos[0].ok(d), dados(false));
    await page.evaluate(() => transpCentralAba('acompanhar'));
    assert.match(await page.locator('#tcAcompanhar').innerText(), /Aguardando peticionamento \(GRU e extrato\)[\s\S]*Aguardando quem peticiona/i);
    assert.equal(await page.locator('[data-tc-gru]').count(), 0, 'quem não está na lista não vê a ação');
    assert.equal(await page.locator('#tcTabAcompanhar').innerText(), 'Acompanhar (1)');
    await page.evaluate(() => transpCentralCarregar(true));
    await page.evaluate((d) => window.__pedidos[1].ok(d), dados(true));
    const aberta = () => page.locator('#modalGruTransporteCentral').evaluate((el) => el.classList.contains('open'));
    // O botão abre a caixa com os dados do transporte; nada é gravado até confirmar.
    await page.locator('[data-tc-gru]').click();
    assert.equal(await aberta(), true);
    assert.equal(await page.evaluate(() => window.__rpcGru.length), 0, 'abrir a caixa não marca');
    assert.equal(await page.locator('#tcGruTitulo').innerText(), 'GRU e extrato prontos?');
    assert.equal(await page.locator('#tcGruTransporte').innerText(), 'Transporte II');
    assert.match(await page.locator('#tcGruAviso').innerText(), /Para fazer/);
    // Voltar fecha sem marcar.
    await page.locator('#tcGruVoltar').click();
    assert.equal(await aberta(), false);
    assert.equal(await page.evaluate(() => window.__rpcGru.length), 0);
    // Erro do servidor: a caixa fica aberta e diz que não foi marcado.
    await page.locator('[data-tc-gru]').click();
    await page.locator('#tcGruConfirmar').click();
    assert.deepEqual(await page.evaluate(() => window.__rpcGru[0].args), ['g1', '2']);
    assert.match(await page.locator('#tcGruConfirmar').textContent(), /Marcando/);
    await page.evaluate(() => window.__rpcGru[0].falha(new Error('Este envio não está aguardando peticionamento.')));
    assert.equal(await aberta(), true);
    assert.match(await page.locator('#tcGruStatus').innerText(), /Não foi marcado: Este envio não está aguardando/);
    assert.equal(await page.locator('#tcGruConfirmar').isDisabled(), false);
    // Sucesso: fecha, diz quem foi avisado e relê a lista.
    await page.locator('#tcGruConfirmar').click();
    await page.evaluate(() => window.__rpcGru[1].ok({ ok: true, avisado: 'prepara@example.invalid' }));
    assert.equal(await aberta(), false);
    assert.match(await page.evaluate(() => (window.__erros || []).join('|')), /prepara@example\.invalid foi avisado/);
    assert.equal(await page.evaluate(() => window.__pedidos.length), 3, 'a lista é relida');
    // Marcado, mas o e-mail de aviso falhou: a caixa fica aberta com o aviso e não permite marcar de novo.
    await page.evaluate((d) => window.__pedidos[2].ok(d), dados(true));
    await page.locator('[data-tc-gru]').click();
    await page.locator('#tcGruConfirmar').click();
    await page.evaluate(() => window.__rpcGru[2].ok({ ok: true, avisado: '', aviso: 'GRU e extrato marcados, mas o e-mail de aviso a x@example.invalid não saiu. Avise essa pessoa.' }));
    assert.equal(await aberta(), true);
    assert.match(await page.locator('#tcGruStatus').innerText(), /não saiu\. Avise essa pessoa/);
    assert.equal(await page.locator('#tcGruConfirmar').isDisabled(), true);
    assert.equal(await page.locator('#tcGruVoltar').innerText(), 'Fechar');
    // Aviso no espaço do Google Chat (02/12): fecha e diz que saiu no Chat.
    await page.locator('#tcGruVoltar').click();
    assert.equal(await aberta(), false);
    await page.evaluate((d) => window.__pedidos[3].ok(d), dados(true));
    await page.locator('[data-tc-gru]').click();
    await page.locator('#tcGruConfirmar').click();
    await page.evaluate(() => window.__rpcGru[3].ok({ ok: true, chat: true, avisado: '' }));
    assert.equal(await aberta(), false);
    assert.match(await page.evaluate(() => (window.__erros || []).join('|')), /O aviso foi enviado no Chat/);
    assert.deepEqual(erros, []);
  } finally { await browser.close(); }
});

test('Confirmadas: ordem da aba, Marcar como enviada e Cancelar com caixas de confirmação', async () => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  const modais = readProjectFile('IndexExtraModals.html');
  const inicio = modais.indexOf('<!-- MARCAR TRANSPORTE CONFIRMADO COMO ENVIADO');
  const modal = modais.slice(inicio, modais.indexOf('<!-- CONFIRM EXCLUIR COURIER -->', inicio));
  try {
    for (const width of [1280, 390]) {
      const { page, erros } = await abrir(browser, width);
      await page.evaluate((html) => {
        document.body.insertAdjacentHTML('beforeend', html);
        window.abrirOverlay = (id) => { const el = document.getElementById(id); el.classList.add('open'); el.removeAttribute('inert'); };
        window.fecharOverlay = (id) => { const el = document.getElementById(id); el.classList.remove('open'); el.setAttribute('inert', ''); };
        window.__rpc = [];
        window.google = { script: { run: { withSuccessHandler(ok) { return { withFailureHandler(falha) {
          const registrar = (rpc) => (...args) => { window.__rpc.push({ rpc, args, ok, falha }); };
          return { getTransporteTarefas: registrar('getTransporteTarefas'), getTransporteCancelamento: registrar('getTransporteCancelamento'), cancelarTransporteConfirmado: registrar('cancelarTransporteConfirmado'), marcarTransporteConfirmadoEnviado: registrar('marcarTransporteConfirmadoEnviado') };
        } }; } } } };
      }, modal);
      await page.evaluate(() => transpCentralCarregar(false));
      // k1 é hoje (enviar e cancelar), k2 é futura (só cancelar), k3 já passou (só enviar). Prazo vindo do servidor não pinta de vermelho.
      const confirmadas = [ITEM({ agendaId: 'k1', courier: 'MARKEN', awb: '555', trackingUrl: 'https://rastreio.example.invalid/555', podeEnviar: true, podeCancelar: true, prazoLabel: 'Em 3h' }),
        ITEM({ agendaId: 'k2', slot: '2', slotRotulo: 'Transporte II', courier: 'OCASA', awb: '', podeEnviar: false, podeCancelar: true }),
        ITEM({ agendaId: 'k3', courier: 'DHL', awb: '777', podeEnviar: true, podeCancelar: false })];
      await page.evaluate((resposta) => window.__rpc[0].ok(resposta), Object.assign({}, COMPLETA, { acompanhar: Object.assign({}, COMPLETA.acompanhar, { confirmadas }) }));
      assert.equal(await page.locator('#tcTabConfirmadas').innerText(), 'Confirmadas (3)');
      assert.deepEqual(await page.locator('.tc-tab').evaluateAll((els) => els.map((el) => el.getAttribute('data-tc-tab'))),
        ['fazer', 'acompanhar', 'confirmadas', 'transito', 'backups']);
      // Acompanhar: o mesmo Cancelar para quem aguarda a courier ou a PINEX, com a mesma caixa.
      await page.evaluate(() => transpCentralAba('acompanhar'));
      for (const [n, id] of ['c1', 'p1'].entries()) {
        await page.locator('#tcAcompanhar [data-tc-cancelar="' + id + '|1"]').click();
        assert.equal(await page.locator('#modalCancelarTransporteCentral').evaluate((el) => el.classList.contains('open')), true);
        assert.deepEqual(await page.evaluate((k) => [window.__rpc[k].rpc, window.__rpc[k].args], n + 1), ['getTransporteCancelamento', [id, '1']]);
        await page.evaluate(() => transpCentralFecharCancelamento());
      }
      await page.evaluate(() => { window.__rpc.length = 1; });
      await page.evaluate(() => transpCentralAba('confirmadas'));
      assert.equal(await page.locator('#tcPanelConfirmadas').isVisible(), true);
      assert.equal(await page.locator('#tcConfirmadas .urgent, #tcConfirmadas .chip-red').count(), 0, 'sem destaque vermelho de prazo');
      assert.deepEqual(await page.locator('#tcConfirmadas [data-tc-enviada]').evaluateAll((els) => els.map((el) => el.getAttribute('data-tc-enviada'))).then((v) => v.sort()), ['k1|1', 'k3|1']);
      assert.deepEqual(await page.locator('#tcConfirmadas [data-tc-cancelar]').evaluateAll((els) => els.map((el) => el.getAttribute('data-tc-cancelar'))).then((v) => v.sort()), ['k1|1', 'k2|2']);
      const botao = page.locator('#tcConfirmadas [data-tc-cancelar="k1|1"]');
      // Discreto: só o ícone, com nome para leitor de tela; vermelho só ao passar o mouse.
      assert.deepEqual([await botao.getAttribute('title'), await botao.getAttribute('aria-label')], ['Cancelar transporte', 'Cancelar o Transporte I de Pessoa X']);
      assert.notEqual(await botao.evaluate((el) => getComputedStyle(el).color), 'rgb(179, 38, 30)');
      await botao.hover();
      await page.waitForFunction(() => getComputedStyle(document.querySelector('#tcConfirmadas [data-tc-cancelar="k1|1"]')).color === 'rgb(179, 38, 30)');
      assert.equal(await page.locator('#tcConfirmadas .tc-rastreio').count(), 1, 'rastreio só com URL');
      await botao.click();
      assert.equal(await page.locator('#modalCancelarTransporteCentral').evaluate((el) => el.classList.contains('open')), true);
      assert.equal(await page.locator('#tcCancTitulo').innerText(), 'Deseja mesmo cancelar este transporte?');
      assert.equal(await page.locator('#tcCancConfirmar').isDisabled(), true, 'só habilita com a prévia');
      assert.deepEqual(await page.evaluate(() => window.__rpc[1].args), ['k1', '1']);
      await page.evaluate(() => window.__rpc[1].ok({ ok: true, mensagemId: 'm9', assunto: 'RE: Coleta', de: 'coleta@marken.example', recebidaEm: '2026-10-01T15:00:00.000Z',
        destinatarios: ['coleta@marken.example', 'equipe@ucs.example'], texto: 'Prezados,\n\nSolicitamos o cancelamento.' }));
      assert.equal(await page.locator('#tcCancEmail').isVisible(), true);
      assert.match(await page.locator('#tcCancPara').innerText(), /coleta@marken\.example, equipe@ucs\.example/);
      // Texto padrão só para conferir: sem campo editável nem aviso de assinatura.
      assert.equal(await page.locator('#tcCancTexto').innerText(), 'Prezados,\n\nSolicitamos o cancelamento.');
      assert.equal(await page.locator('#modalCancelarTransporteCentral textarea, #modalCancelarTransporteCentral input').count(), 0);
      assert.doesNotMatch(await page.locator('#modalCancelarTransporteCentral').innerText(), /assinatura/i);
      const capturas = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-playwright');
      fs.mkdirSync(capturas, { recursive: true });
      await page.screenshot({ path: path.join(capturas, 'transporte-cancelar-caixa-' + width + '.png') });
      await page.locator('#tcCancConfirmar').click();
      assert.deepEqual(await page.evaluate(() => window.__rpc[2].args), ['k1', '1', 'm9']);
      assert.match(await page.locator('#tcCancConfirmar').innerText(), /Enviando/);
      // Conflito: mantém a caixa aberta com o aviso e sem permitir reenviar.
      await page.evaluate(() => window.__rpc[2].ok({ conflito: true, erro: 'Chegou um e-mail novo nesta conversa.' }));
      assert.match(await page.locator('#tcCancStatus').innerText(), /Chegou um e-mail novo/);
      assert.equal(await page.locator('#tcCancConfirmar').isDisabled(), true);
      // Reabrir e concluir: fecha a caixa, avisa e relê a lista.
      await page.evaluate(() => transpCentralFecharCancelamento());
      await botao.click();
      await page.evaluate(() => window.__rpc[3].ok({ ok: true, mensagemId: 'm10', destinatarios: ['coleta@marken.example'], texto: 'Texto' }));
      await page.locator('#tcCancConfirmar').click();
      await page.evaluate(() => window.__rpc[4].ok({ ok: true, emailEnviado: true }));
      assert.equal(await page.locator('#modalCancelarTransporteCentral').evaluate((el) => el.classList.contains('open')), false);
      assert.match(await page.evaluate(() => (window.__erros || []).join('|')), /Cancelamento enviado à courier/);
      assert.equal(await page.evaluate(() => window.__rpc[5].rpc), 'getTransporteTarefas');
      await page.evaluate((resposta) => window.__rpc[5].ok(resposta), Object.assign({}, COMPLETA, { acompanhar: Object.assign({}, COMPLETA.acompanhar, { confirmadas }) }));
      // Marcar como enviada: caixa com os dados, confirma e relê a lista.
      await page.locator('#tcConfirmadas [data-tc-enviada="k3|1"]').click();
      assert.equal(await page.locator('#modalEnviadaTransporteCentral').evaluate((el) => el.classList.contains('open')), true);
      assert.equal(await page.locator('#tcEnvTitulo').innerText(), 'Marcar como enviada?');
      assert.equal(await page.locator('#tcEnvAwb').innerText(), 'AWB 777');
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(capturas, 'transporte-enviada-caixa-' + width + '.png') });
      await page.locator('#tcEnvConfirmar').click();
      assert.deepEqual(await page.evaluate(() => [window.__rpc[6].rpc, window.__rpc[6].args]), ['marcarTransporteConfirmadoEnviado', ['k3', '1', '777']]);
      await page.evaluate(() => window.__rpc[6].ok({ conflito: true, erro: 'O status deste transporte não é mais "Confirmado".' }));
      assert.match(await page.locator('#tcEnvStatus').innerText(), /não é mais "Confirmado"/);
      assert.equal(await page.locator('#tcEnvConfirmar').isDisabled(), true);
      await page.evaluate(() => transpCentralFecharEnviada());
      await page.locator('#tcConfirmadas [data-tc-enviada="k3|1"]').click();
      assert.equal(await page.locator('#tcEnvStatus').innerText(), '', 'aviso anterior limpo ao reabrir');
      await page.locator('#tcEnvConfirmar').click();
      await page.evaluate(() => window.__rpc[7].ok({ ok: true, status: 'Enviado' }));
      assert.equal(await page.locator('#modalEnviadaTransporteCentral').evaluate((el) => el.classList.contains('open')), false);
      assert.match(await page.evaluate(() => (window.__erros || []).join('|')), /marcado como enviado/);
      assert.equal(await page.evaluate(() => window.__rpc[8].rpc), 'getTransporteTarefas');
      if (width === 390) {
        await page.locator('#tcTabConfirmadas').scrollIntoViewIfNeeded();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'sem rolagem horizontal');
      }
      const pasta = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-playwright');
      fs.mkdirSync(pasta, { recursive: true });
      await page.screenshot({ path: path.join(pasta, 'transporte-confirmadas-' + width + '.png'), fullPage: true });
      assert.deepEqual(erros, []);
    }
  } finally { await browser.close(); }
});

test('Data passada, Cobrar agora e monitor parado: seção, caixas e faixa', async () => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  const modais = readProjectFile('IndexExtraModals.html');
  const inicio = modais.indexOf('<!-- MARCAR TRANSPORTE CONFIRMADO COMO ENVIADO');
  const modal = modais.slice(inicio, modais.indexOf('<!-- CONFIRM EXCLUIR COURIER -->', inicio));
  const pasta = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-playwright');
  fs.mkdirSync(pasta, { recursive: true });
  try {
    for (const width of [1280, 390]) {
      const { page, erros } = await abrir(browser, width);
      await page.evaluate((html) => {
        document.body.insertAdjacentHTML('beforeend', html);
        window.abrirOverlay = (id) => { const el = document.getElementById(id); el.classList.add('open'); el.removeAttribute('inert'); };
        window.fecharOverlay = (id) => { const el = document.getElementById(id); el.classList.remove('open'); el.setAttribute('inert', ''); };
        window.__rpc = [];
        window.google = { script: { run: { withSuccessHandler: (ok) => ({ withFailureHandler: (falha) => new Proxy({}, {
          get: (_alvo, rpc) => (...args) => { window.__rpc.push({ rpc, args, ok, falha }); }
        }) }) } } };
      }, modal);
      const ultima = () => page.evaluate(() => { const r = window.__rpc[window.__rpc.length - 1]; return [r.rpc, r.args]; });
      const responder = (r) => page.evaluate((v) => window.__rpc[window.__rpc.length - 1].ok(v), r);
      const dados = Object.assign({}, COMPLETA, {
        monitoresParados: [{ key: 'courier', desde: '2026-10-02T12:49:00.000Z' }],
        acompanhar: Object.assign({}, COMPLETA.acompanhar, {
          vencidos: [ITEM({ agendaId: 'v1', awb: '900', pedido: true }), ITEM({ agendaId: 'v1', slot: '2', slotRotulo: 'Transporte II', awb: '', pedido: false })],
          confirmacao: [ITEM({ agendaId: 'c0', podeCobrar: false, podeCancelar: true, cobranca: null }), ITEM({ agendaId: 'c1', podeCobrar: true, podeCancelar: true, cobranca: null }),
            ITEM({ agendaId: 'c2', podeCobrar: true, podeCancelar: true, cobranca: { estado: 'ENVIADO', texto: 'Cobrança enviada em 01/10 15:00' } })]
        })
      });
      await page.evaluate(() => transpCentralCarregar(false));
      await responder(dados);
      assert.match(await page.locator('#tcMonitores').innerText(), /monitor de e-mails da courier não roda desde 02\/10 09:49/);
      assert.equal(await page.locator('#tcTabFazer').innerText(), 'Para fazer (1)', 'conta a visita, não os transportes');
      assert.match(await page.locator('.tc-vencidos').innerText(), /o que aconteceu\?/i);
      assert.deepEqual(await page.locator('.tc-vencidos [data-tc-enviada]').evaluateAll((els) => els.map((el) => el.getAttribute('data-tc-enviada'))), ['v1|1'], 'sem AWB não marca como enviada');
      await page.screenshot({ path: path.join(pasta, 'transporte-vencidos-' + width + '.png'), fullPage: true });
      await page.locator('[data-tc-nao-enviada="v1|2"]').click();
      assert.match(await page.locator('#tcEnvTitulo').innerText(), /não foram enviadas/);
      await page.locator('#tcEnvConfirmar').click();
      assert.deepEqual(await ultima(), ['encerrarTransporteNaoEnviado', ['v1', '2', '']]);
      await responder({ ok: true });
      await responder(dados);
      await page.locator('.tc-vencidos [data-tc-enviada="v1|1"]').click();
      assert.equal(await page.locator('#tcEnvTitulo').innerText(), 'Marcar como enviada?', 'a caixa volta ao texto normal');
      await page.locator('#tcEnvConfirmar').click();
      assert.deepEqual(await ultima(), ['marcarTransporteConfirmadoEnviado', ['v1', '1', '900']]);
      await responder({ ok: true });
      await responder(dados);
      await page.evaluate(() => transpCentralAba('acompanhar'));
      assert.doesNotMatch(await page.locator('#tcAcompanhar').innerText(), /Ainda não cobrada|Cancelar$|Abrir na Agenda/m);
      assert.deepEqual(await page.locator('#tcAcompanhar [data-tc-cobrar]').evaluateAll((els) => els.map((el) => el.getAttribute('data-tc-cobrar'))), ['c1|1', 'c2|1']);
      assert.equal(await page.locator('#tcAcompanhar [data-tc-id="c0"] [data-tc-abrir]').getAttribute('aria-label'), 'Abrir na Agenda: Pessoa X');
      assert.match(await page.locator('#tcAcompanhar [data-tc-id="c2"]').innerText(), /Cobrança enviada em 01\/10 15:00/);
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(pasta, 'transporte-cobranca-lista-' + width + '.png'), fullPage: true });
      await page.locator('[data-tc-cobrar="c1|1"]').click();
      assert.deepEqual(await ultima(), ['getTransporteCobranca', ['c1', '1']]);
      assert.equal(await page.locator('#tcCobConfirmar').isDisabled(), true);
      await responder({ ok: true, mensagemId: 'm1', versao: 'k|BASE|1', assunto: 'RE: Coleta', de: 'coleta@marken.example', recebidaEm: '2026-10-01T15:00:00.000Z',
        destinatarios: ['coleta@marken.example'], texto: 'Prezados,\n\nPoderiam confirmar?', courierRespondeu: true, cobradaEm: '', cobrancaIncerta: false });
      assert.match(await page.locator('#tcCobAlerta').innerText(), /pode ser a confirmação/);
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(pasta, 'transporte-cobrar-caixa-' + width + '.png') });
      await page.locator('#tcCobConfirmar').click();
      assert.deepEqual(await ultima(), ['cobrarCourierTransporte', ['c1', '1', 'm1', 'k|BASE|1']]);
      await responder({ conflito: true, erro: 'O Gmail não confirmou o envio.' });
      assert.equal(await page.locator('#tcCobConfirmar').isDisabled(), true, 'só reabrindo a caixa');
      await page.locator('#modalCobrarTransporteCentral .btn-txt').click();
      await page.locator('[data-tc-cobrar="c1|1"]').click();
      await responder({ ok: true, mensagemId: 'm1', versao: 'v', destinatarios: [], texto: 'T' });
      assert.equal(await page.locator('#tcCobAlerta').isVisible(), false);
      await page.locator('#tcCobConfirmar').click();
      await responder({ ok: true });
      assert.deepEqual((await ultima())[0], 'getTransporteTarefas');
      await responder(Object.assign({}, COMPLETA, { monitoresParados: [] }));
      assert.equal(await page.locator('#tcMonitores').isVisible(), false);
      assert.equal(await page.evaluate(() => { const c = document.querySelector('.content'); return c.scrollWidth > c.clientWidth; }), false);
      assert.deepEqual(erros, []);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('busca em todas as abas, linha atualizada na hora, coletas de hoje, dias de GRU e releitura ao voltar', async () => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  const modais = readProjectFile('IndexExtraModals.html');
  const inicio = modais.indexOf('<!-- MARCAR TRANSPORTE CONFIRMADO COMO ENVIADO');
  const modal = modais.slice(inicio, modais.indexOf('<!-- CONFIRM EXCLUIR COURIER -->', inicio));
  const pasta = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-playwright');
  fs.mkdirSync(pasta, { recursive: true });
  try {
    for (const width of [1280, 390]) {
      const { page, erros } = await abrir(browser, width);
      await page.evaluate((html) => {
        document.body.insertAdjacentHTML('beforeend', html);
        window.abrirOverlay = (id) => { const el = document.getElementById(id); el.classList.add('open'); el.removeAttribute('inert'); };
        window.fecharOverlay = (id) => { const el = document.getElementById(id); el.classList.remove('open'); el.setAttribute('inert', ''); };
        window.__rpc = [];
        window.google = { script: { run: { withSuccessHandler: (ok) => ({ withFailureHandler: (falha) => new Proxy({}, {
          get: (_alvo, rpc) => (...args) => { window.__rpc.push({ rpc, args, ok, falha }); }
        }) }) } } };
      }, modal);
      const pedidos = () => page.evaluate(() => window.__rpc.length);
      const responder = (r) => page.evaluate((v) => window.__rpc[window.__rpc.length - 1].ok(v), r);
      const aba = (nome) => page.evaluate((n) => transpCentralAba(n), nome);
      const texto = (id) => page.locator(id).innerText();
      const dados = Object.assign({}, RESPOSTA, { podePeticionar: true, maisAdiante: COMPLETA.maisAdiante, backups: COMPLETA.backups, acompanhar: {
        peticionamento: [ITEM({ agendaId: 'g1', diasAguardando: 4 }), ITEM({ agendaId: 'g2', diasAguardando: null })],
        confirmacao: [ITEM({ agendaId: 'c1', hoje: true, podeCobrar: true, podeCancelar: true })], pinex: [], transito: [], vencidos: [],
        confirmadas: [ITEM({ agendaId: 'k0', participante: 'Pessoa Futura', awb: '700' }),
          ITEM({ agendaId: 'k1', participante: 'José Hoje', hora: '14:00', awb: '620X 3789-2494', hoje: true, podeEnviar: true, podeCancelar: true }),
          ITEM({ agendaId: 'k2', participante: 'Ana Hoje', hora: '08:00', awb: '701', hoje: true, podeEnviar: true, podeCancelar: true })]
      } });
      await page.evaluate(() => transpCentralCarregar(false));
      await responder(dados);

      // Coletas de hoje em cima, por horário; a pedida para hoje sem confirmação é lembrada.
      await aba('confirmadas');
      assert.deepEqual(await page.locator('.tc-hoje [data-tc-id]').evaluateAll((els) => els.map((el) => el.getAttribute('data-tc-id'))), ['k2', 'k1']);
      assert.match(await texto('#tcConfirmadas'), /Coletas de hoje[\s\S]*1 coleta pedida para hoje ainda sem confirmação[\s\S]*Outras confirmadas[\s\S]*Pessoa Futura/i);
      await page.screenshot({ path: path.join(pasta, 'transporte-hoje-' + width + '.png'), fullPage: true });
      await aba('acompanhar');
      assert.match(await texto('#tcAcompanhar [data-tc-id="g1"]'), /Aguardando há 4 dias/);
      assert.doesNotMatch(await texto('#tcAcompanhar [data-tc-id="g2"]'), /Aguardando há/);

      // Busca: sem acento, por AWB sem espaços e traços, e o número de cada aba acompanha.
      await page.locator('#tcBusca').fill('jose');
      assert.equal(await texto('#tcTabConfirmadas'), 'Confirmadas (1)');
      assert.equal(await texto('#tcTabFazer'), 'Para fazer');
      assert.match(await texto('#tcAcompanhar'), /Nada encontrado nesta aba/);
      await page.locator('#tcBusca').fill('620x37892494');
      assert.equal(await texto('#tcTabConfirmadas'), 'Confirmadas (1)');
      await page.locator('#tcBusca').fill('estudo y marken');
      assert.equal(await texto('#tcTabFazer'), 'Para fazer (1)');
      await aba('fazer');
      assert.match(await texto('#tcFazer'), /Primeiro resultado[\s\S]*Pessoa B/i);
      await page.screenshot({ path: path.join(pasta, 'transporte-busca-' + width + '.png'), fullPage: true });
      // Mais adiante: as semanas com resultado vêm abertas e recolhem uma a uma.
      await page.locator('#tcBusca').fill('16/10/2026');
      assert.equal(await page.locator('.tc-semana-cab').count(), 1);
      assert.equal(await page.locator('.tc-semana-cab').getAttribute('aria-expanded'), 'true');
      await page.locator('.tc-semana-cab').click();
      assert.equal(await page.locator('.tc-semana-cab').getAttribute('aria-expanded'), 'false');
      await page.locator('#tcBusca').fill('');
      assert.equal(await texto('#tcTabFazer'), 'Para fazer (2)');
      assert.equal(await texto('#tcTabConfirmadas'), 'Confirmadas (3)');

      // Ação confirmada: a linha muda antes de a releitura responder.
      await aba('confirmadas');
      await page.locator('[data-tc-enviada="k1|1"]').click();
      await page.locator('#tcEnvConfirmar').click();
      await responder({ ok: true });
      assert.deepEqual([await texto('#tcTabConfirmadas'), await texto('#tcTabTransito')], ['Confirmadas (2)', 'Em trânsito (1)']);
      await page.locator('[data-tc-cancelar="k2|1"]').click();
      await responder({ ok: true, mensagemId: 'm', destinatarios: [], texto: 'T' });
      await page.locator('#tcCancConfirmar').click();
      await responder({ ok: true, emailEnviado: true });
      assert.equal(await texto('#tcTabConfirmadas'), 'Confirmadas (1)');
      await aba('acompanhar');
      await page.locator('[data-tc-cobrar="c1|1"]').click();
      await responder({ ok: true, mensagemId: 'm', versao: '', destinatarios: [], texto: 'T' });
      await page.locator('#tcCobConfirmar').click();
      await responder({ ok: true });
      assert.match(await texto('#tcAcompanhar [data-tc-id="c1"]'), /Cobrança enviada em \d{2}\/\d{2} \d{2}:\d{2}/);
      await page.locator('[data-tc-gru="g1|1"]').click();
      await page.locator('#tcGruConfirmar').click();
      await responder({ avisado: 'Ana' });
      assert.equal(await page.locator('#tcAcompanhar [data-tc-id="g1"]').count(), 0);
      await responder(dados);

      // De volta ao app: relê só depois de 10 min, sem caixa nem passo a passo abertos.
      const voltar = () => page.evaluate(() => window.dispatchEvent(new window.Event('focus')));
      const base = await pedidos();
      await voltar();
      assert.equal(await pedidos(), base, 'lista recente');
      await page.evaluate(() => { const antes = Date.now() - 11 * 60000; window.TRANSP_CENTRAL_STATE.lidoEm = new Date(antes); window.TRANSP_CENTRAL_STATE.pedidoEm = antes; window.abrirOverlay('modalGruTransporteCentral'); });
      await voltar();
      assert.equal(await pedidos(), base, 'caixa aberta');
      await page.evaluate(() => { window.fecharOverlay('modalGruTransporteCentral'); window.TC_ENVIO.aberto = true; });
      await voltar();
      assert.equal(await pedidos(), base, 'passo a passo aberto');
      await page.evaluate(() => { window.TC_ENVIO.aberto = false; });
      await voltar();
      await voltar();
      assert.equal(await pedidos(), base + 1, 'uma releitura só');
      assert.equal(await page.evaluate(() => { const c = document.querySelector('.content'); return c.scrollWidth > c.clientWidth; }), false);
      assert.deepEqual(erros, []);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('Coletas de hoje: um botão por courier marca vários como enviados; recusado fica com o motivo', async () => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  const modais = readProjectFile('IndexExtraModals.html');
  const inicio = modais.indexOf('<!-- MARCAR VÁRIOS COMO ENVIADOS');
  const modal = modais.slice(inicio, modais.indexOf('<!-- COBRAR A COURIER', inicio));
  const pasta = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-playwright');
  fs.mkdirSync(pasta, { recursive: true });
  try {
    for (const width of [1280, 390]) {
      const { page, erros } = await abrir(browser, width);
      await page.evaluate((html) => {
        document.body.insertAdjacentHTML('beforeend', html);
        window.abrirOverlay = (id) => { const el = document.getElementById(id); el.classList.add('open'); el.removeAttribute('inert'); };
        window.fecharOverlay = (id) => { const el = document.getElementById(id); el.classList.remove('open'); el.setAttribute('inert', ''); };
        window.__rpc = [];
        window.google = { script: { run: { withSuccessHandler: (ok) => ({ withFailureHandler: (falha) => new Proxy({}, {
          get: (_alvo, rpc) => (...args) => { window.__rpc.push({ rpc, args, ok, falha }); }
        }) }) } } };
      }, modal);
      const responder = (rpc, r) => page.evaluate(([nome, v]) => window.__rpc.filter((x) => x.rpc === nome).pop().ok(v), [rpc, r]);
      const aberta = () => page.locator('#modalLoteEnviadasTransporteCentral').evaluate((el) => el.classList.contains('open'));
      const com = (confirmadas) => Object.assign({}, COMPLETA, { acompanhar: Object.assign({}, COMPLETA.acompanhar, { confirmadas,
        transito: [ITEM({ agendaId: 'x1', diasDesdeEnvio: 1 }), ITEM({ agendaId: 'x2', diasDesdeEnvio: 1 })] }) });
      const c = (id, extra) => ITEM(Object.assign({ agendaId: id, participante: 'Pessoa ' + id, courier: 'MARKEN', awb: 'AW' + id, hoje: true, podeEnviar: true, podeCancelar: true }, extra));
      await page.evaluate(() => transpCentralCarregar(false));
      // OCASA só tem um envio hoje; o MARKEN de outro dia não entra no lote.
      await responder('getTransporteTarefas', com([c('c1'), c('c1', { slot: '2', slotRotulo: 'Transporte II', awb: 'AW1b' }), c('c2'), c('o1', { courier: 'OCASA' }), c('f1', { hoje: false, podeEnviar: false })]));
      await page.evaluate(() => transpCentralAba('transito'));
      assert.equal(await page.locator('#tcTransito input').count(), 0, 'Em trânsito sem caixas de seleção');
      await page.evaluate(() => transpCentralAba('confirmadas'));
      assert.deepEqual(await page.locator('[data-tc-lote]').evaluateAll((els) => els.map((el) => el.lastChild.textContent)), ['MARKEN: marcar 3 como enviadas']);
      assert.equal(await page.locator('#tcConfirmadas input').count(), 0);
      await page.screenshot({ path: path.join(pasta, 'transporte-lote-lista-' + width + '.png'), fullPage: true });
      await page.locator('[data-tc-lote]').click();
      assert.equal(await page.locator('#tcLoteLista input:checked').count(), 3);
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(pasta, 'transporte-lote-caixa-' + width + '.png') });
      for (const chave of ['c1|1', 'c1|2', 'c2|1']) await page.locator('#tcLoteLista input[value="' + chave + '"]').uncheck();
      assert.equal(await page.locator('#tcLoteConfirmar').isDisabled(), true);
      for (const chave of ['c1|1', 'c2|1']) await page.locator('#tcLoteLista input[value="' + chave + '"]').check();
      assert.match(await page.locator('#tcLoteConfirmar').innerText(), /Marcar 2 como enviadas/i);
      await page.locator('#tcLoteConfirmar').click();
      await page.evaluate(() => { window.transpCentralExecutarLote(); window.transpCentralFecharLote(); });
      assert.equal(await aberta(), true, 'não fecha durante a gravação');
      const chamadas = await page.evaluate(() => window.__rpc.filter((r) => r.rpc === 'marcarTransportesConfirmadosEnviados').map((r) => r.args[0]));
      assert.deepEqual(chamadas, [[{ agendaId: 'c1', slot: '1', awb: 'AWc1' }, { agendaId: 'c2', slot: '1', awb: 'AWc2' }]], 'um envio só');
      await responder('marcarTransportesConfirmadosEnviados', { ok: true, resultados: [{ agendaId: 'c1', slot: '1', ok: true }, { agendaId: 'c2', slot: '1', ok: false, erro: 'A AWB deste transporte mudou.' }] });
      assert.deepEqual([await page.locator('#tcTabConfirmadas').innerText(), await page.locator('#tcTabTransito').innerText()], ['Confirmadas (4)', 'Em trânsito (3)'], 'muda antes da releitura');
      assert.match(await page.locator('#tcLoteLista').innerText(), /Pessoa c2[\s\S]*AWB deste transporte mudou/);
      assert.match(await page.locator('#tcLoteStatus').innerText(), /1 transporte marcado como enviado\. O envio acima não foi/);
      assert.equal(await page.locator('#tcLoteConfirmar').isDisabled(), true);
      await page.locator('#modalLoteEnviadasTransporteCentral .btn-txt').click();
      await responder('getTransporteTarefas', com([c('c2'), c('c3')]));
      await page.locator('[data-tc-lote]').click();
      await page.locator('#tcLoteConfirmar').click();
      await responder('marcarTransportesConfirmadosEnviados', { ok: true, resultados: [{ agendaId: 'c2', slot: '1', ok: true }, { agendaId: 'c3', slot: '1', ok: true }] });
      assert.equal(await aberta(), false);
      assert.equal(await page.locator('[data-tc-lote]').count(), 0);
      assert.equal(await page.evaluate(() => { const el = document.querySelector('.content'); return el.scrollWidth > el.clientWidth; }), false);
      assert.deepEqual(erros, []);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('Em trânsito: Confirmar entrega tira o item na hora e relê a lista, mesmo se as Pendências falharem; conflito relê', async () => {
  // Modal e RPC reais das Pendências, como no app: o Transporte só fornece o gancho transpCentralAposEntrega.
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  const modais = readProjectFile('IndexExtraModals.html');
  const inicio = modais.indexOf('<!-- CONFIRMAR ENTREGA DE TRANSPORTE -->');
  const modal = modais.slice(inicio, modais.indexOf('<!-- CONFIRM EXCLUIR COURIER -->', inicio));
  try {
    const { page, erros } = await abrir(browser, 1280);
    await page.evaluate((html) => {
      document.body.insertAdjacentHTML('beforeend', html);
      window.STATE = window.STATE || {};
      window.abrirOverlay = (id) => { const el = document.getElementById(id); el.classList.add('open'); el.removeAttribute('inert'); };
      window.fecharOverlay = (id) => { const el = document.getElementById(id); el.classList.remove('open'); el.setAttribute('inert', ''); };
      window.__rpc = [];
      window.appServerRun = (o) => { window.__rpc.push({ rpc: o.method, args: o.args, ok: o.onSuccess, falha: o.onFailure }); };
      const runner = (ok, falha) => {
        const r = { withSuccessHandler: (fn) => runner(fn, falha), withFailureHandler: (fn) => runner(ok, fn) };
        ['getTransporteTarefas', 'getPendenciasOperacionais'].forEach((n) => { r[n] = (...args) => window.__rpc.push({ rpc: n, args, ok, falha }); });
        return r;
      };
      window.google = { script: { run: runner() } };
    }, modal);
    await page.addScriptTag({ content: script('IndexPendenciasScripts.html') });
    await page.evaluate(() => transpCentralCarregar(false));
    const transito = [ITEM({ agendaId: 't1', slotRotulo: 'Transporte I', awb: 'A1', diasDesdeEnvio: 2 }), ITEM({ agendaId: 't2', slotRotulo: 'Transporte II', slot: '2', awb: 'A2', diasDesdeEnvio: 1 })];
    const resposta = Object.assign({}, COMPLETA, { acompanhar: Object.assign({}, COMPLETA.acompanhar, { transito }) });
    await page.evaluate((r) => window.__rpc[0].ok(r), resposta);
    await page.evaluate(() => transpCentralAba('transito'));
    assert.equal(await page.locator('#tcTabTransito').innerText(), 'Em trânsito (2)');
    // Uma falha na atualização das Pendências não pode deixar o item no Transporte.
    await page.evaluate(() => { window.carregarPendencias = () => { throw new Error('falha nas Pendências'); }; });
    await page.locator('[data-tc-entrega="t1|Transporte I"]').click();
    await page.locator('#btnConfirmarEntregaPendencia').click();
    const confirmar = await page.evaluate(() => window.__rpc.findIndex((r) => r.rpc === 'confirmarEntregaTransportePendencia'));
    assert.deepEqual(await page.evaluate((i) => window.__rpc[i].args, confirmar), ['t1', 'Transporte I', 'A1']);
    await page.evaluate((i) => { try { window.__rpc[i].ok({ ok: true, status: 'Entregue' }); } catch (e) { window.__falhaPendencias = e.message; } }, confirmar);
    assert.equal(await page.evaluate(() => window.__falhaPendencias), 'falha nas Pendências', 'a falha simulada ocorreu depois do Transporte');
    assert.equal(await page.locator('[data-tc-entrega="t1|Transporte I"]').count(), 0, 'sai na hora, antes da releitura');
    assert.equal(await page.locator('#tcTabTransito').innerText(), 'Em trânsito (1)');
    assert.equal(await page.locator('#modalConfirmarEntregaPendencia').evaluate((el) => el.classList.contains('open')), false);
    assert.equal(await page.evaluate((i) => window.__rpc.slice(i + 1).filter((r) => r.rpc === 'getTransporteTarefas').length, confirmar), 1, 'relê a lista');
    // Conflito (outra pessoa confirmou antes): o item fica até a releitura, que é pedida.
    const antes = await page.evaluate(() => window.__rpc.length);
    await page.locator('[data-tc-entrega="t2|Transporte II"]').click();
    await page.locator('#btnConfirmarEntregaPendencia').click();
    await page.evaluate((n) => { try { window.__rpc[n].ok({ conflito: true, erro: 'O status deste transporte nao e mais "Enviado".' }); } catch { /* Pendências simuladas com falha */ } }, antes);
    assert.equal(await page.locator('[data-tc-entrega="t2|Transporte II"]').count(), 1);
    assert.equal(await page.evaluate((n) => window.__rpc.slice(n + 1).filter((r) => r.rpc === 'getTransporteTarefas').length, antes), 1, 'conflito relê a lista');
    assert.deepEqual(erros, []);
  } finally { await browser.close(); }
});

test('Caixa especial no Para fazer e no Mais adiante: nome, prazo para pedir e alerta quando passou', async () => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  const extreme = { tipo: 'EXTREME_AMBIENT', rotulo: 'Extreme Ambient', pedirAte: '20/11/2026', atrasado: false };
  const credo = { tipo: 'CREDO_CUBE', rotulo: 'Crēdo Cube', pedirAte: '19/11/2026', atrasado: true };
  const resposta = JSON.parse(JSON.stringify(RESPOSTA));
  resposta.tarefas[0].transportes[1].caixa = extreme;
  resposta.tarefas[1].transportes[0].caixa = credo;
  resposta.maisAdiante = { transportes: 1, visitas: 1, primeiraData: '30/11/2026', semanas: [
    { chave: '30/11/2026', rotulo: 'Semana de 30/11 a 06/12', itens: [ITEM({ agendaId: 's1', data: '30/11/2026', viraTarefaEm: '19/11/2026', courier: 'OCASA', temperatura: 'AMBIENTE',
      caixa: { tipo: 'SEPIO', rotulo: 'Sepio', pedirAte: '', atrasado: false } })] }] };
  try {
    for (const width of [1280, 390]) {
      const { page, erros } = await abrir(browser, width);
      await page.evaluate(() => transpCentralCarregar(false));
      await page.evaluate((r) => window.__pedidos[0].ok(r), resposta);
      // Próxima tarefa: na linha do transporte que pede a caixa, uma vez só.
      assert.equal(await page.locator('.tc-next .tc-chip-caixa').count(), 1);
      assert.match(await page.locator('.tc-next .tc-tr').nth(1).innerText(), /Caixa Extreme Ambient · pedir até 20\/11/);
      assert.match(await page.locator('.tc-next .tc-chip-caixa').getAttribute('title'), /Confira se ela está disponível e peça à courier até 20\/11\/2026/);
      // Também para fazer: nas etiquetas, em vermelho quando o prazo passou.
      const lista = page.locator('.tc-list .tc-chip-caixa');
      assert.equal(await lista.count(), 1);
      assert.match(await lista.innerText(), /Caixa Crēdo Cube · prazo para pedir passou \(19\/11\)/);
      assert.match(await lista.getAttribute('class'), /chip-red/);
      // Mais adiante: caixa sem prazo mostra só o nome.
      await page.locator('.tc-semana-cab').click();
      assert.match(await page.locator('#tcAdiante .tc-chip-caixa').innerText(), /Caixa Sepio$/);
      const overflow = await page.evaluate(() => { const c = document.querySelector('.content'); return c.scrollWidth > c.clientWidth; });
      assert.equal(overflow, false, 'sem rolagem horizontal em ' + width + 'px');
      const saida = path.join(process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright'));
      fs.mkdirSync(saida, { recursive: true });
      await page.screenshot({ path: path.join(saida, 'transporte-caixa-' + width + '.png'), fullPage: true });
      assert.deepEqual(erros, []);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('"Pronto, enviei" sem o e-mail identificado: etiqueta com quem marcou e quando, e o botão diz Continuar', async () => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  const tarefa = (id, extra) => Object.assign({ agendaId: id, data: '02/12/2026', hora: '07:30', participante: 'Pessoa ' + id, projeto: 'Estudo X', visita: 'V4',
    titulo: 'Conferir o envio do pedido de coleta', prazoLabel: '', parouNoPasso: 0,
    transportes: [{ slot: '1', slotRotulo: 'Transporte I', courier: 'Marken', temperatura: 'Ambiente', destino: 'IQVIA (VALENCIA)', awb: '620X1', situacao: 'enviar_doc' }] }, extra);
  const resposta = { ok: true, janelaDiasUteis: 7, maisAdiante: { transportes: 0 }, tarefas: [
    tarefa('e1', { marcadoEnviadoEm: '2026-11-30T11:28:05.383Z', marcadoEnviadoPor: 'Ana' }),
    tarefa('e2', { marcadoEnviadoEm: '2026-11-30T11:28:05.383Z', marcadoEnviadoPor: 'Ana' }),
    tarefa('e3', { titulo: 'Enviar o pedido de coleta à courier' })] };
  try {
    const { page, erros } = await abrir(browser, 1280);
    await page.evaluate(() => transpCentralCarregar(false));
    await page.evaluate((r) => window.__pedidos[0].ok(r), resposta);
    assert.equal(await page.locator('.tc-title').innerText(), 'Conferir o envio do pedido de coleta');
    // Horário no fuso do negócio (11:28 UTC = 08:28 em São Paulo).
    assert.match(await page.locator('.tc-next .tc-badges').innerText(), /Marcado como enviado em 30\/11 08:28 por Ana · e-mail não identificado/);
    assert.match(await page.locator('.tc-next .btn-new').innerText(), /Continuar$/);
    assert.match(await page.locator('.tc-list [data-tc-id="e2"] [data-tc-comecar]').innerText(), /Continuar$/);
    assert.match(await page.locator('.tc-list [data-tc-id="e2"]').innerText(), /Marcado como enviado/);
    // Sem a marca: continua "Começar" e sem a etiqueta.
    assert.match(await page.locator('.tc-list [data-tc-id="e3"] [data-tc-comecar]').innerText(), /Começar$/);
    assert.doesNotMatch(await page.locator('.tc-list [data-tc-id="e3"]').innerText(), /Marcado como enviado/);
    assert.deepEqual(erros, []);
  } finally { await browser.close(); }
});

test('marcado como enviado há poucos minutos: etiqueta neutra "aguardando o monitor", sem o alerta de e-mail não identificado', async () => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  const agora = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const tarefa = (id, extra) => Object.assign({ agendaId: id, data: '02/12/2026', hora: '07:30', participante: 'Pessoa ' + id, projeto: 'Estudo X', visita: 'V4',
    titulo: 'Conferir o envio do pedido de coleta', prazoLabel: '', parouNoPasso: 0,
    transportes: [{ slot: '1', slotRotulo: 'Transporte I', courier: 'Marken', temperatura: 'Ambiente', destino: 'IQVIA (VALENCIA)', awb: '620X1', situacao: 'enviar_doc' }] }, extra);
  const resposta = { ok: true, janelaDiasUteis: 7, maisAdiante: { transportes: 0 }, tarefas: [
    tarefa('r1', { marcadoEnviadoEm: agora, marcadoEnviadoPor: 'Ana', aguardandoEnvio: true })] };
  try {
    const { page, erros } = await abrir(browser, 1280);
    await page.evaluate(() => transpCentralCarregar(false));
    await page.evaluate((r) => window.__pedidos[0].ok(r), resposta);
    const etiquetas = await page.locator('.tc-next .tc-badges').innerText();
    assert.match(etiquetas, /Marcado como enviado em .* por Ana · aguardando o monitor de e-mails/);
    assert.doesNotMatch(etiquetas, /não identificado/);
    assert.equal(await page.locator('.tc-next .tc-badges .chip-blue').count(), 1);
    assert.deepEqual(erros, []);
  } finally { await browser.close(); }
});

test('abas: setas, Home e End trocam de aba e levam o foco; aba pedida no link abre na primeira carga', async () => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  try {
    const { page, erros } = await abrir(browser, 1280);
    // Link do e-mail de peticionamento: ?pagina=transporte-central&aba=acompanhar.
    await page.evaluate(() => { window.google.script.url = { getLocation: (cb) => cb({ parameter: { aba: 'acompanhar' } }) }; window.carregarTransporteCentral(); });
    assert.equal(await page.locator('#tcTabAcompanhar').getAttribute('aria-selected'), 'true');
    // Só na primeira carga: depois, a escolha da pessoa prevalece.
    await page.evaluate(() => { window.transpCentralAba('fazer'); window.carregarTransporteCentral(); });
    assert.equal(await page.locator('#tcTabFazer').getAttribute('aria-selected'), 'true');
    await page.locator('#tcTabFazer').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#tcTabAcompanhar').getAttribute('aria-selected'), 'true');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tcTabAcompanhar');
    await page.keyboard.press('End');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tcTabBackups');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tcTabFazer', 'volta ao início');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tcTabBackups');
    await page.keyboard.press('Home');
    assert.equal(await page.locator('#tcTabFazer').getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('#tcPanelFazer').isHidden(), false);
    assert.deepEqual(erros, []);
  } finally { await browser.close(); }
});

test('Reagendar: data antiga em destaque no Para fazer, botão próprio e Continuar depois de começado', async () => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  const dia = (d) => new Date(2027, 0, d).getTime();
  const tr = (situacao, slot) => ({ slot: slot || '1', slotRotulo: 'Transporte ' + (slot === '2' ? 'II' : 'I'), courier: 'Marken', temperatura: 'Congelado', destino: 'LAB X', awb: '620X1', situacao });
  const tarefa = (id, extra) => Object.assign({ agendaId: id, data: '12/01/2027', hora: '08:00', dataOrdem: dia(12), participante: 'Pessoa ' + id, projeto: 'Estudo X', visita: 'V4',
    titulo: 'Reagendar: era 05/01, agora 12/01', reagendaDe: '05/01', prazoLabel: '', parouNoPasso: 0, transportes: [tr('reagendar')] }, extra);
  try {
    for (const width of [1280, 390]) {
      const { page, erros } = await abrir(browser, width);
      await installMaterialIcons(page);
      await page.evaluate(() => transpCentralCarregar(false));
      await page.evaluate((r) => window.__pedidos[0].ok(r), { ok: true, janelaDiasUteis: 7, maisAdiante: { transportes: 0 }, tarefas: [
        tarefa('r1'), tarefa('r2', { parouNoPasso: 2, parouNoPassoNome: 'gerar', parouNoPassoTotal: 3 }),
        tarefa('r3', { transportes: [tr('reagendar'), tr('preparar', '2')] }), tarefa('n1', { reagendaDe: '', titulo: 'Preparar o transporte', transportes: [tr('preparar')] })] });
      assert.equal(await page.locator('.tc-title').innerText(), 'Reagendar: era 05/01, agora 12/01');
      assert.match(await page.locator('.tc-next .tc-badges').innerText(), /A courier ainda tem a data de 05\/01/);
      assert.match(await page.locator('.tc-next .btn-new').innerText(), /Reagendar$/);
      assert.match(await page.locator('[data-tc-id="r2"] .tc-trans-acoes [data-tc-comecar]').innerText(), /Continuar$/);
      assert.match(await page.locator('[data-tc-id="r3"] .tc-trans-acoes [data-tc-comecar]').innerText(), /Começar todos$/);
      assert.match(await page.locator('[data-tc-id="r2"]').innerText(), /Reagendar: era 05\/01, agora 12\/01/);
      assert.doesNotMatch(await page.locator('[data-tc-id="r2"]').innerText(), /courier ainda tem/, 'uma etiqueta só');
      assert.match(await page.locator('[data-tc-id="r3"]').innerText(), /courier ainda tem/);
      assert.doesNotMatch(await page.locator('[data-tc-id="n1"]').innerText(), /courier ainda tem/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      if (process.env.TC_SHOT) await page.screenshot({ path: process.env.TC_SHOT + '/reagendar-' + width + '.png', fullPage: true });
      assert.deepEqual(erros, []);
      await page.close();
    }
  } finally { await browser.close(); }
});
