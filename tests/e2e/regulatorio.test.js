'use strict';
/* global window, document, carregarRegulatorio, regAvisosTotais, regAbrirIndicadorDashboard, regAbrirMedicoNoRegulatorio, regBaixarSemJanela, REG */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readProjectFile, runFiles } = require('../helpers/load-app-script');
const { loadPlaywright } = require('../helpers/playwright-runtime');
const { installMaterialIcons } = require('../helpers/material-icons');
const { contentAccessibilitySource } = require('../helpers/content-accessibility-source');

const CAMPOS = [
  { campo: 'emTriagem', rotulo: 'Total de participantes em triagem', opcional: true },
  { campo: 'selecionados', rotulo: 'Total de participantes selecionados', acumulado: true },
  { campo: 'randomizados', rotulo: 'Total de participantes randomizados', acumulado: true },
  { campo: 'ativos', rotulo: 'Total de participantes ativos' },
  { campo: 'obitos', rotulo: 'Total de óbitos', acumulado: true, manual: true },
  { campo: 'eagTotal', rotulo: 'Total de eventos adversos graves ocorridos desde o início do estudo', acumulado: true, manual: true },
  { campo: 'eagPeriodo', rotulo: 'Total de eventos adversos graves ocorridos no período', manual: true }
];
const TIPOS_EAG = [{ campo: 'morte', rotulo: 'Óbito' }, { campo: 'hospitalizacao', rotulo: 'Hospitalização ou prolongamento da hospitalização' }, { campo: 'outros', rotulo: 'Evento clinicamente significativo (outros)' }];
const MODELOS = [{ id: 'eag', nome: 'Evento adverso grave (EAG)', assunto: 'Notificação de evento adverso grave' }, { id: 'desvio', nome: 'Desvio de protocolo', assunto: 'Notificação de desvio de protocolo' }];
const TOTAIS = { selecionados: 12, ativos: 7, obitos: 1, eagTotal: 3, eagPeriodo: 1 };

// Pílula neutra vazada do profissional: fundo, borda, cor da borda, cor do texto e peso.
const estiloContorno = (loc) => loc.evaluate((el) => { const s = window.getComputedStyle(el); return [s.backgroundColor, s.borderTopWidth, s.borderTopStyle, s.borderTopColor, s.color, s.fontWeight]; });

function painel(extra) {
  return Object.assign({
    ok: true, podeEditar: true, hoje: '2026-12-07', camposTotais: CAMPOS, tiposEag: TIPOS_EAG, modelosCarta: MODELOS,
    projetos: [{ id: 'P1', nome: 'ALFA', codigo: 'ALF-001', investigador: 'Dra. Fictícia', titulo: 'Estudo fictício de fase 3', ativo: true, selecionado: true },
      { id: 'P2', nome: 'BETA <b>', codigo: 'BET-002', investigador: 'Dr. Exemplo', titulo: '', ativo: true, selecionado: true }],
    estudos: [{ id: 'P1', versao: '2', caae: '12345678.9.0000.1234', papel: 'participante', cepResponsavel: 'CEP fictício', dataSubmissao: '2026-01-10', dataAprovacao: '', dataAnuencia: '',
      basePrimeiroRelatorio: 'submissao', periodicidade: '6', apelidos: ['Alfa Um'], acompanhar: 'Sim', observacoes: '',
      prazoRelatorio: { situacao: 'vencido', prazo: '2026-11-30', dias: -7, origem: 'ultimo_envio', base: '2026-05-10', calculada: '2026-11-10' } }],
    cartas: [{ id: 'carta-ficticia-0001', versao: '1', numero: '310', ano: '2026', data: '2026-12-04', de: 'IPS', para: 'CEP-UCS', projetoId: 'P1', estudoTexto: '', assunto: 'Emenda 2', enviadaEm: '', comprovante: '', observacoes: '', situacao: 'ativa' }],
    relatorios: [{ id: 'rel-ficticio-0001', versao: '1', projetoId: 'P1', tipo: 'parcial', situacao: 'enviado', enviadoEm: '2026-05-30', cartaId: '', periodicidade: '6', totais: TOTAIS, totaisVigentes: TOTAIS, erratas: [], situacaoEstudo: 'Em andamento' }],
    emendas: [{ id: 'emenda-ficticia-01', versao: '1', projetoId: 'P1', titulo: 'Emenda 2, protocolo v3.0', papel: 'participante', recebidaEm: '2026-11-10', treinamentoEm: '2026-11-20', submetidaEm: '2026-12-04',
      cartaId: '', manifestacaoEm: '', manifestacaoTipo: '', respostaEm: '', tcleVersao: 'v4.0', observacoes: '', situacao: 'ativa',
      etapa: { etapa: 'submetida', rotulo: 'Submetida e vigente', proximo: 'Arquivar a manifestação do CEP-UCS', vigenteDesde: '2026-12-04', prazo: '' } }],
    tarefas: [{ tipo: 'relatorio', id: '', projetoId: 'P1', prazo: '2026-11-30', dias: -7, titulo: 'Preparar o relatório parcial' },
      { tipo: 'emenda', id: 'emenda-ficticia-01', projetoId: 'P1', titulo: 'Arquivar a manifestação do CEP-UCS', detalhe: 'Emenda 2, protocolo v3.0', prazo: '', dias: null, desde: '2026-12-04' },
      { tipo: 'carta', id: 'carta-ficticia-0001', projetoId: 'P1', titulo: 'Registrar o envio da carta 310/2026', detalhe: 'Emenda 2', prazo: '', dias: null, desde: '2026-12-04' }]
  }, extra);
}

// O campo de projeto é o autocomplete da Farmácia/Agenda: o select fica oculto.
async function escolherProjeto(page, id, busca, nome) {
  const campo = page.locator('#' + id + 'AutocompleteInput');
  await campo.fill(busca);
  if (!nome) {
    await campo.blur();
    await page.waitForFunction((alvo) => document.getElementById(alvo).value === '', id);
    return;
  }
  await page.locator('#' + id + 'AutocompleteList .ac-item', { hasText: nome }).first().click();
}

async function abrir(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  const erros = [];
  page.on('pageerror', (erro) => erros.push(erro.message));
  page.on('console', (mensagem) => { if (['error', 'warning'].includes(mensagem.type())) erros.push(mensagem.text()); });
  await page.route('**/*', (rota) => rota.abort());
  await page.setContent('<!doctype html><html lang="pt-BR"><head><title>Regulatório — teste local</title>' + ['IndexStyles', 'IndexStylesAfterDashboard', 'IndexTransporteCentralStyles', 'IndexRegulatorioStyles'].map((n) => readProjectFile(n + '.html')).join('') +
    '</head><body><div class="main"><div class="content">' + readProjectFile('IndexRegulatorioContent.html') + '</div></div>' + readProjectFile('IndexContentAfterStock.html') + readProjectFile('IndexContentAfterDashboard.html').replace(/<div class="page active"/g, '<div class="page"') + '</body></html>');
  await installMaterialIcons(page);
  await page.addScriptTag({ content: `
    var pending=[], snacks=[], CURRENT_ACCESS={ok:true,email:'a@example.invalid'};
    var APP_ACCESSIBLE_DIALOGS=[], APP_CONTENT_ACCESSIBILITY_READY=false, APP_UNSAVED_SCOPES={}, APP_UNSAVED_ON_CANCEL=null;
    function snack(m){snacks.push(m);} function snackErro(m){snacks.push('erro:'+appErrorMessage(m));}
    function fecharModalSeClicouFora(event,id){if(event.target.id===id)fecharOverlay(id);}
    function abrirOverlay(id){document.getElementById(id).classList.add('open');}
    function norm(s){return String(s).toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g,'');}
    function runner(success,failure){return new Proxy({}, {get(target,method){
      if(method==='withSuccessHandler')return fn=>runner(fn,failure);
      if(method==='withFailureHandler')return fn=>runner(success,fn);
      return (...args)=>pending.push({method,args,success,failure});
    }});}
    var google={script:{run:runner()}};
    ${contentAccessibilitySource(['esc', 'appErrorRawText', 'appErrorMessage', 'appServerRun', 'abrirConfirmacaoDestrutiva', 'appDialogFocusable', 'appFocusDialog', 'appSyncContentFieldAccessibility',
      'appSyncAccessibleDialogs', 'appAccessibleDialogKeydown', 'appInitContentAccessibility', 'appHasUnsavedChanges', 'appMarkUnsavedChanges', 'appClearUnsavedChanges', 'appEditableDirtyScope',
      'appConfirmNavigationIfDirty', 'appOpenUnsavedConfirm', 'fecharConfirmUnsaved', 'fecharOverlay', 'appSetStatus', 'appSetInlineStatusMessage', 'setupSearchClearButtons',
      'codexNormText', 'normSelectValue', 'ativarAutocompleteProjeto', 'limparAutocompleteProjetoVazio', 'opcoesAutocompleteProjeto', 'renderAutocompleteProjeto',
      'selecionarAutocompleteProjeto', 'sincronizarAutocompleteProjeto', 'navegarAutocompleteProjeto'])}
    var _autocompleteProjetoAtivo = {};
    ${readProjectFile('IndexCoreScripts.html').match(/var SEARCH_CLEAR_HANDLERS = \{[^}]*\};/)[0]}
    var CADASTROS_BOOTSTRAP_CACHE_TTL_MS = 300000, PROJ_SIV_CACHE = null, PROJ_SIV_REQUEST = 0, PROJ_SIV_ESPERA = null;
    ${readProjectFile('IndexCoreScripts.html').match(/var FASE_AUTO_COLORS = \[[^\]]*\];/)[0]}
    ${['cadastroBootstrapCacheValid', 'obterProjetosSiv_', 'projetoClassificacaoStatus_', 'faseAutoColor', 'projetoStatusAutoColor', 'projetoStatusChip'].map((nome) => readProjectFile('IndexCoreScripts.html').match(new RegExp('function ' + nome + '\\([^]*?\\n\\}'))[0]).join('\n')}
    setupSearchClearButtons();
    document.addEventListener('input',function(e){var s=appEditableDirtyScope(e.target);if(s)appMarkUnsavedChanges(s);},true);
    appInitContentAccessibility();` });
  const agenda = readProjectFile('IndexAgendaScripts.html');
  await page.addScriptTag({ content: agenda.slice(agenda.indexOf('function agendaPrintShell('), agenda.indexOf('function agendaPrintResumoHtml(')) +
    'var impressos=[]; function agendaAbrirJanelaImpressao(titulo, html){impressos.push(html);}' });
  await page.addScriptTag({ content: readProjectFile('IndexRegulatorioScripts.html').replace(/^\s*<script>/i, '').replace(/<\/script>\s*$/i, '') });
  await page.evaluate(() => document.getElementById('page-regulatorio').classList.add('active'));
  return { page, erros };
}

const ultima = (page, metodo) => page.evaluate((m) => { const c = window.pending.filter((p) => p.method === m).at(-1); return c && c.args[0]; }, metodo);
const responder = (page, metodo, resposta) => page.evaluate(([m, r]) => window.pending.filter((p) => p.method === m).at(-1).success(r), [metodo, resposta]);
const falhar = (page, metodo, mensagem) => page.evaluate(([m, t]) => window.pending.filter((p) => p.method === m).at(-1).failure({ message: t }), [metodo, mensagem]);

test('Regulatório: abas, relatório, carta e emenda em desktop e celular', async () => {
  const pasta = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
  fs.mkdirSync(pasta, { recursive: true });
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  try {
    for (const width of [1280, 390]) {
      const { page, erros } = await abrir(browser, width);
      const foto = (nome) => page.screenshot({ animations: 'disabled', path: path.join(pasta, 'regulatorio-' + nome + '-' + width + '.png') });
      const semRolagemLateral = async (onde) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'rolagem lateral em ' + onde + ' ' + width);
      const modal = page.locator('#modalRegulatorio');
      const botao = (name) => page.locator('#page-regulatorio, #modalRegulatorio').getByRole('button', { name, exact: true });
      const aberta = () => modal.evaluate((el) => el.classList.contains('open'));

      // Resposta antiga não substitui a mais recente.
      await page.evaluate(() => { carregarRegulatorio(); carregarRegulatorio(); });
      await responder(page, 'getRegulatorioPainel', painel());
      await page.evaluate((velha) => window.pending[0].success(velha), painel({ tarefas: [] }));
      assert.equal(await page.locator('#regTabFazer').innerText(), 'Para fazer (3)');
      assert.match(await page.locator('#regLista tbody tr').first().innerText(), /Atrasado 7 dias[^]*ALFA[^]*Preparar o relatório parcial/);
      assert.match(await page.locator('#regLista .reg-nota').innerText(), /1 projeto ativo sem cadastro/);
      await foto('fazer');
      await semRolagemLateral('Para fazer');
      // Medalhão 30×30 como em Cartas, células centradas, título em destaque e a data do prazo tabular.
      const visual = await page.locator('#regLista tbody tr').first().evaluate((tr) => {
        const icone = window.getComputedStyle(tr.querySelector('.reg-assunto > .material-symbols-outlined'));
        const prorrogar = tr.querySelector('.reg-prorrogar'), principal = tr.querySelector('.reg-col-acao .tc-acao');
        return { icone: [icone.width, icone.height, icone.borderRadius, icone.fontSize, icone.backgroundColor], alinhamento: window.getComputedStyle(tr.querySelector('td')).verticalAlign,
          titulo: window.getComputedStyle(tr.querySelector('.reg-carta-titulo')).fontWeight, data: window.getComputedStyle(tr.querySelector('.reg-fazer-data')).fontVariantNumeric,
          principal: principal.className, prorrogar: [prorrogar.getBoundingClientRect().height, window.getComputedStyle(prorrogar).fontSize, window.getComputedStyle(prorrogar).fontWeight] };
      });
      assert.deepEqual(visual.icone, ['30px', '30px', '8px', '17px', 'rgb(232, 240, 254)']);
      assert.equal(visual.alinhamento, 'middle');
      assert.equal(visual.titulo, '500');
      assert.equal(visual.data, 'tabular-nums');
      assert.equal(visual.principal, 'tc-acao reg-acao-primaria');
      assert.ok(visual.prorrogar[0] <= 30, 'o +6 meses não infla a linha: ' + visual.prorrogar[0]);
      assert.deepEqual(visual.prorrogar.slice(1), ['11.5px', '400']);
      if (width > 760) {
        const larguras = await page.locator('#regLista thead th').evaluateAll((ths) => ths.slice(0, 2).map((th) => th.getBoundingClientRect().width));
        assert.ok(Math.abs(larguras[0] - 156) <= 1, 'Prazo com 156px: ' + larguras[0]);
      }

      // Sem atualização no semestre: o ciclo passa a 12 meses da mesma base, depois de confirmar; com carta de EAG no período, a confirmação avisa.
      await page.evaluate(() => { REG.dados.cartas.push(Object.assign({}, REG.dados.cartas[0], { id: 'carta-ficticia-0002', numero: '311', data: '2026-06-02', assunto: 'Notificação de evento adverso grave', modelo: 'eag', enviadaEm: '2026-06-02' })); });
      await botao('Sem atualização (+6 meses)').click();
      assert.match(await page.locator('#confirmDelMsg').innerText(), /^Atenção: há carta de EAG registrada no período \(IPS\/Reg\. 311\/2026, 02\/06\/2026\)\.[^]*12 meses de 10\/05\/2026/);
      await page.locator('#btnConfirmDel').click();
      assert.deepEqual(await ultima(page, 'prorrogarRegulatorioRelatorio'), { id: 'P1', versao: '2', base: '2026-05-10', desfazer: false });
      await responder(page, 'prorrogarRegulatorioRelatorio', { ok: true, message: 'Ciclo prorrogado por mais 6 meses: o relatório vence em 31/05/2027.' });
      assert.equal(await page.evaluate(() => window.snacks.at(-1)), 'Ciclo prorrogado por mais 6 meses: o relatório vence em 31/05/2027.');
      await responder(page, 'getRegulatorioPainel', painel());

      // Relatório: parte do último enviado, exceto óbitos e eventos adversos graves.
      await botao('Preparar').click();
      assert.equal(await page.locator('#regT_selecionados').inputValue(), '12');
      assert.deepEqual(await page.evaluate(() => ['obitos', 'eagTotal', 'eagPeriodo'].map((c) => document.getElementById('regT_' + c).value)), ['', '', '']);
      await responder(page, 'getRegulatorioContagem', { contagem: { selecionados: 5, ativos: 4, excluidosSelecao: 0 } });
      assert.equal(await page.locator('#regT_ativos').inputValue(), '7', 'a contagem não altera o número');
      assert.match(await page.locator('#regAvisos').innerText(), /o cadastro do app tem 4/);
      await page.locator('#regT_selecionados').fill('11');
      assert.match(await page.locator('#regAvisos').innerText(), /menor que no último relatório \(12\)/);
      await foto('relatorio');
      // Consolidado: só com eventos, calculado na tela e avisado enquanto não fecha.
      assert.equal(await page.locator('#regConsolidado').isVisible(), false);
      await page.locator('#regEag').selectOption('anexos');
      await page.locator('#regT_randomizados').fill('8');
      await page.locator('#regT_eagTotal').fill('2');
      assert.match(await page.locator('#regAvisosEag').innerText(), /são 2 desde o início do estudo, e a tabela tem 0/);
      await page.locator('#regC_hospitalizacao0').fill('1');
      await page.locator('#regC_hospitalizacao1').fill('1');
      await page.locator('#regC_outros0').fill('1');
      assert.equal(await page.locator('#regAvisosEag').innerText(), '');
      assert.match(await page.locator('[data-reg-eag-total="soma"]').innerText(), /^3 \(37,50%\)$/);
      await page.locator('#regC_morte0').fill('3');
      assert.match(await page.locator('#regAvisosEag').innerText(), /Óbito: mais do que os eventos do estudo \(2\)/);
      await page.locator('#regC_morte0').fill('');
      await page.locator('#regConsolidado').scrollIntoViewIfNeeded();
      await foto('consolidado');
      await semRolagemLateral('Consolidado');
      assert.ok(await page.evaluate(() => { const t = document.querySelector('#regConsolidado table').getBoundingClientRect(), c = document.getElementById('regConsolidado').getBoundingClientRect(); return t.right <= c.right + 1; }), 'tabela dentro da janela');
      await page.locator('#regNumero').fill('500');
      await botao('Salvar e numerar').click();
      assert.match(await page.locator('#confirmDelMsg').innerText(), /próximo número é 311/);
      await page.locator('#btnConfirmDel').click();
      const salvo = await ultima(page, 'salvarRegulatorioRelatorio');
      assert.deepEqual([salvo.projetoId, salvo.versao, salvo.totais.selecionados], ['P1', '', '11']);
      assert.deepEqual(salvo.consolidado, { morte: ['', ''], hospitalizacao: ['1', '1'], outros: ['1', ''] });
      await page.locator('#modalRegulatorio .modal-close').click();
      assert.equal(await aberta(), true, 'não fecha durante a gravação');
      await responder(page, 'salvarRegulatorioRelatorio', { ok: true, versao: '1' });
      const numerar = await ultima(page, 'numerarRegulatorioRelatorio');
      assert.deepEqual([numerar.id, numerar.versao, numerar.numero, numerar.data], [salvo.id, '1', '500', '2026-12-07']);
      await falhar(page, 'numerarRegulatorioRelatorio', 'Informe a situação atual do estudo.');
      assert.match(await page.locator('#regModalStatus').innerText(), /situação atual/);
      await botao('Salvar e numerar').click();
      await page.locator('#btnConfirmDel').click();
      const repetido = await ultima(page, 'salvarRegulatorioRelatorio');
      assert.deepEqual([repetido.id, repetido.versao], [salvo.id, '1'], 'nova tentativa continua o mesmo rascunho');
      await responder(page, 'salvarRegulatorioRelatorio', { ok: true, versao: '2' });
      assert.equal((await ultima(page, 'numerarRegulatorioRelatorio')).cartaId, numerar.cartaId);
      await responder(page, 'numerarRegulatorioRelatorio', { ok: true, message: 'Relatório numerado: 500/2026.' });
      assert.equal(await aberta(), false);

      // Relatório numerado: documento só com tudo salvo; envio confirma antes de travar.
      const numerado = painel();
      numerado.cartas.push(Object.assign({}, numerado.cartas[0], { id: numerar.cartaId, numero: '311', assunto: 'Relatório parcial' }));
      numerado.relatorios.push(Object.assign({}, numerado.relatorios[0], { id: salvo.id, versao: '3', situacao: 'numerado', enviadoEm: '', cartaId: numerar.cartaId, eagOpcao: 'anexos', investigador: 'Dra. Fictícia', referencia: 'Ref' }));
      numerado.tarefas[0].id = salvo.id;
      await responder(page, 'getRegulatorioPainel', numerado);
      await botao('Continuar').click();
      await page.locator('#regT_ativos').fill('8');
      await botao('Baixar Word').click();
      assert.match(await page.locator('#regModalStatus').innerText(), /Salve as mudanças/);
      await page.locator('#regEnviada').fill('2026-12-07');
      // Periodicidade única: o envio não pergunta quando é o próximo relatório.
      assert.equal(await page.locator('#regProximo').count(), 0);
      await page.locator('#regEag').selectOption('nao_houve');
      await foto('envio');
      await semRolagemLateral('Envio');
      await botao('Registrar envio').click();
      assert.match(await page.locator('#confirmDelMsg').innerText(), /travados[^]*próximo relatório será em 6 meses/);
      // A confirmação aberta de dentro da janela do Regulatório é pintada por cima dela. A janela de trás fica inert,
      // então o clique atravessa mesmo pintado errado: a conferência é pela camada, não por elementFromPoint.
      assert.ok(await page.evaluate(() => {
        const z = (id) => Number(window.getComputedStyle(document.getElementById(id)).zIndex);
        return z('confirmDel') > z('modalRegulatorio');
      }), 'confirmação acima da janela ' + width);
      await page.locator('#btnConfirmDel').click();
      await responder(page, 'salvarRegulatorioRelatorio', { ok: true, versao: '4' });
      assert.deepEqual(await ultima(page, 'registrarRegulatorioEnvio'), { id: salvo.id, versao: '4', enviadoEm: '2026-12-07', comprovante: '' });
      await responder(page, 'registrarRegulatorioEnvio', { ok: true, message: 'Envio registrado.' });
      await responder(page, 'getRegulatorioPainel', painel());

      // Estudos: nome escapado, ficha e linha do tempo; trocar de janela com mudança não salva pede confirmação.
      await page.locator('#regTabFazer').focus();
      await page.keyboard.press('ArrowRight');
      assert.equal(await page.locator('#regTabEstudos').getAttribute('aria-selected'), 'true');
      assert.match(await page.locator('#regLista').innerText(), /BETA <b>/);
      await foto('estudos');
      await semRolagemLateral('Estudos');
      await botao('Abrir').first().click();
      assert.match(await page.locator('#regModalCorpo').innerText(), /6 meses do último envio \(10\/05\/2026\): 10\/11\/2026\. Prazo até o fim do mês/);
      const trilha = page.locator('.reg-trilha li:visible');
      assert.equal(await trilha.count(), 4);
      await foto('estudo');
      // Ações raras ficam recolhidas; Escape fecha o menu antes da janela, e clicar fora também fecha.
      const mais = modal.locator('.reg-mais > summary');
      assert.equal(await botao('Relatório já enviado').isVisible(), false);
      await mais.focus();
      await page.keyboard.press('Enter');
      assert.ok(await botao('Relatório já enviado').isVisible() && await botao('Novo subestudo').isVisible());
      assert.ok(await modal.locator('.reg-mais-menu').evaluate((el) => [...el.children].every((b) => { const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); })), 'menu coberto em ' + width);
      await foto('estudo-mais');
      await page.keyboard.press('Escape');
      assert.deepEqual([await botao('Novo subestudo').isVisible(), await aberta(), await mais.evaluate((el) => el === document.activeElement)], [false, true, true]);
      await mais.click();
      await modal.locator('.reg-cartao').first().click({ position: { x: 5, y: 5 } });
      assert.deepEqual([await botao('Novo subestudo').isVisible(), await aberta()], [false, true]);
      await semRolagemLateral('Estudo');
      // Todos os filtros cabem na janela, e o cabeçalho fica fixo com a linha do tempo rolada.
      assert.ok(await modal.locator('.reg-filtros').evaluate((el) => [...el.children].every((b) => b.getBoundingClientRect().right <= el.getBoundingClientRect().right + 1)), 'filtro cortado em ' + width);
      await page.setViewportSize({ width, height: 480 });
      const topo = await page.locator('#modalRegulatorio .modal-box').evaluate((el) => {
        el.scrollTop = el.scrollHeight;
        return [el.scrollTop, Math.round(el.querySelector('.modal-header').getBoundingClientRect().top - el.getBoundingClientRect().top)];
      });
      assert.ok(topo[0] > 0 && Math.abs(topo[1]) <= 1, 'cabeçalho ' + topo + ' em ' + width);
      await foto('estudo-rolado');
      await page.setViewportSize({ width, height: 900 });
      const filtro = (nome) => modal.locator('.reg-filtros').getByRole('button', { name: nome });
      await filtro(/Marcos e relatórios 2/).click();
      assert.equal(await trilha.count(), 2);
      await filtro(/Cartas 1/).click();
      assert.match(await trilha.innerText(), /IPS\/Reg\. 310\/2026[^]*Emenda 2[^]*Sem envio/);
      assert.equal(await filtro(/Cartas/).getAttribute('aria-pressed'), 'true');
      // A impressão segue o filtro da tela e diz isso no cabeçalho.
      await modal.getByRole('button', { name: 'Imprimir' }).click();
      await filtro(/Tudo 4/).click();
      await modal.getByRole('button', { name: 'Imprimir' }).click();
      await page.evaluate(() => { const p = window.REG.dados.projetos[1]; p.investigador = '<img src=x>'; window.regImprimirEstudo('P2'); p.investigador = 'Dr. Exemplo'; });
      const [soCartas, completo, semFicha] = await page.evaluate(() => window.impressos);
      assert.match(soCartas, /Linha do tempo: só cartas · Emitido em/);
      assert.doesNotMatch(soCartas, /Submissão ao CEP-UCS/);
      for (const trecho of [/<h1>Regulatório · ALFA<\/h1><p>ALF-001 · Dra\. Fictícia · Emitido em/, /12345678\.9\.0000\.1234/, /30\/11\/2026 · Atrasado 7 dias/, /IPS\/Reg\. 310\/2026/, /Submetida e vigente · TCLE v4\.0/, /Relatório parcial enviado/, /Submissão ao CEP-UCS/]) assert.match(completo, trecho);
      assert.match(semFicha, /BETA &lt;b&gt;[^]*Cadastro ainda não preenchido[^]*Nada registrado ainda/);
      assert.doesNotMatch(semFicha, /<img src=x>/);
      if (width === 1280) {
        const folha = await browser.newPage({ javaScriptEnabled: false });
        await folha.setViewportSize({ width: 794, height: 1123 });
        await folha.setContent(completo);
        await folha.emulateMedia({ media: 'print' });
        await folha.screenshot({ path: path.join(os.tmpdir(), 'ips-agenda-playwright', 'regulatorio-impressao.png') });
        await folha.close();
      }
      assert.equal(await trilha.count(), 4);
      // Sem acesso à área de transferência, o CAAE aparece para copiar à mão.
      await page.evaluate(() => { window.copiados = []; window.prompt = (t, v) => { window.copiados.push(v); return null; }; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('bloqueado')) } }); });
      await botao('Copiar CAAE').click();
      await page.waitForFunction(() => window.copiados.length === 1);
      assert.deepEqual(await page.evaluate(() => window.copiados), ['12345678.9.0000.1234']);
      await botao('Nova carta').last().click();
      assert.equal(await page.locator('#regProjeto').inputValue(), 'P1');
      await page.locator('#modalRegulatorio .modal-close').click();
      await botao('Abrir').first().click();
      await botao('Editar cadastro').click();
      await foto('ficha');
      // CEP já gravado fora da lista abre em Outro, com o nome.
      assert.deepEqual([await page.locator('#regCep').inputValue(), await page.locator('#regCepOutro').inputValue()], ['outro', 'CEP fictício']);
      await page.locator('#regCepOutro').fill('');
      await botao('Salvar cadastro').click();
      assert.match(await page.locator('#regModalStatus').innerText(), /Informe o nome do CEP/);
      // Rodapé fixo: com o formulário no topo, o erro e o botão continuam visíveis.
      await page.locator('#modalRegulatorio .modal-box').evaluate((el) => { el.scrollTop = 0; });
      assert.ok(await page.evaluate(() => {
        const caixa = document.querySelector('#modalRegulatorio .modal-box').getBoundingClientRect();
        return ['#regModalStatus', '#regModalAcoes .btn-save'].every((s) => document.querySelector(s).getBoundingClientRect().bottom <= caixa.bottom + 1);
      }), 'rodapé fora da vista em ' + width);
      await foto('ficha-erro');
      await page.locator('#regCep').selectOption('CEP-UCS');
      assert.equal(await page.locator('#regCepOutro').isVisible(), false);
      await page.locator('#regApelidos').fill('Alfa Um\n\nAlfa 1');
      await page.locator('#modalRegulatorio .modal-close').click();
      assert.equal(await page.locator('#confirmUnsaved').evaluate((el) => el.classList.contains('open')), true);
      await page.evaluate(() => window.fecharConfirmUnsaved());
      await botao('Salvar cadastro').click();
      const ficha = await ultima(page, 'salvarRegulatorioEstudo');
      assert.deepEqual([ficha.id, ficha.versao, ficha.apelidos, ficha.cepResponsavel], ['P1', '2', ['Alfa Um', 'Alfa 1'], 'CEP-UCS']);
      await responder(page, 'salvarRegulatorioEstudo', { ok: true, message: 'Ficha salva.' });

      // Aguardando relatório final: campos só nessa opção, sem atraso em Para fazer, e o registro já abre como Final.
      await botao('Abrir').first().click();
      await botao('Editar cadastro').click();
      assert.equal(await page.locator('#regFinalDesde').isVisible(), false);
      for (const nome of ['CEP UCS', 'CEP/UCS', 'cep-ucs']) {
        await page.evaluate((cep) => { window.REG.dados.estudos[0].cepResponsavel = cep; window.regAbrirFicha('P1'); }, nome);
        assert.equal(await page.locator('#regCep').inputValue(), 'CEP-UCS', nome);
      }
      await page.locator('#regAcompanhar').selectOption('Final');
      await page.locator('#regFinalDesde').fill('2026-11-03');
      await page.locator('#regFinalMotivo').fill('Aguardando patrocinador, COV');
      await page.locator('#regFinalMotivo').scrollIntoViewIfNeeded();
      await foto('ficha-final');
      await botao('Salvar cadastro').click();
      const espera = await ultima(page, 'salvarRegulatorioEstudo');
      assert.deepEqual([espera.acompanhar, espera.finalDesde, espera.finalMotivo], ['Final', '2026-11-03', 'Aguardando patrocinador, COV']);
      await responder(page, 'salvarRegulatorioEstudo', { ok: true, message: 'Ficha salva.' });
      const aguarda = painel();
      Object.assign(aguarda.estudos[0], { acompanhar: 'Final', finalDesde: '2026-11-03', finalMotivo: 'Aguardando patrocinador, COV',
        prazoRelatorio: { situacao: 'aguarda_final', desde: '2026-11-03', motivo: 'Aguardando patrocinador, COV' } });
      // O Apps Script pode entregar o valor nulo como ausente: aqui a tarefa vem sem `dias`.
      aguarda.tarefas[0] = { tipo: 'final', id: '', projetoId: 'P1', titulo: 'Enviar o relatório final', detalhe: 'Aguardando patrocinador, COV', prazo: '', desde: '2026-11-03' };
      await responder(page, 'getRegulatorioPainel', aguarda);
      await botao('Abrir').first().click();
      assert.match(await page.locator('#regModalCorpo').innerText(), /Aguardando relatório final[^]*Desde 03\/11\/2026: Aguardando patrocinador, COV/);
      assert.equal(await botao('Preparar relatório parcial').count(), 0);
      assert.equal(await botao('Preparar relatório final').count(), 1);
      await foto('estudo-final');
      await mais.click();
      await botao('Relatório já enviado').click();
      assert.equal(await page.locator('#regTipo').inputValue(), 'final');
      await page.locator('#modalRegulatorio .modal-close').click();
      await page.locator('#regTabFazer').click();
      assert.match(await page.locator('#regLista tbody tr').first().innerText(), /Desde 03\/11\/2026[^]*Enviar o relatório final[^]*COV/);
      await foto('fazer-final');
      await semRolagemLateral('Para fazer com relatório final');
      await botao('Preparar').click();
      assert.equal(await page.locator('#regModalTitulo').innerText(), 'Relatório final');
      await page.locator('#regTipo').selectOption('parcial');
      assert.equal(await page.locator('#regModalTitulo').innerText(), 'Relatório parcial');
      await page.locator('#regTipo').selectOption('final');
      await foto('relatorio-final');
      await semRolagemLateral('Relatório final');
      await botao('Salvar rascunho').click();
      const rascunhoFinal = await ultima(page, 'salvarRegulatorioRelatorio');
      assert.deepEqual([rascunhoFinal.projetoId, rascunhoFinal.tipo], ['P1', 'final']);
      await responder(page, 'salvarRegulatorioRelatorio', { ok: true, message: 'Relatório salvo.' });
      // Final numerado: sem próximo relatório e sem troca de tipo.
      aguarda.cartas.push(Object.assign({}, aguarda.cartas[0], { id: 'carta-ficticia-final', numero: '312', assunto: 'Relatório final' }));
      aguarda.relatorios.push(Object.assign({}, aguarda.relatorios[0], { id: rascunhoFinal.id, tipo: 'final', versao: '2', situacao: 'numerado', enviadoEm: '', cartaId: 'carta-ficticia-final', eagOpcao: 'nao_houve' }));
      aguarda.tarefas[0] = { tipo: 'relatorio', id: rascunhoFinal.id, projetoId: 'P1', titulo: 'Registrar o envio do relatório final', prazo: '', desde: '2026-11-03' };
      await responder(page, 'getRegulatorioPainel', aguarda);
      await botao('Continuar').click();
      assert.equal(await page.locator('#regTipo, #regProximo').count(), 0);
      await page.locator('#regEnviada').fill('2026-12-07');
      await botao('Registrar envio').click();
      assert.match(await page.locator('#confirmDelMsg').innerText(), /encerra os prazos do projeto/);
      await page.locator('#btnConfirmDel').click();
      assert.equal('tipo' in await ultima(page, 'salvarRegulatorioRelatorio'), false);
      await responder(page, 'salvarRegulatorioRelatorio', { ok: true, versao: '3' });
      assert.deepEqual(await ultima(page, 'registrarRegulatorioEnvio'), { id: rascunhoFinal.id, versao: '3', enviadoEm: '2026-12-07', comprovante: '' });
      await responder(page, 'registrarRegulatorioEnvio', { ok: true, message: 'Envio registrado.' });
      await responder(page, 'getRegulatorioPainel', painel());

      // Subestudos: ficha própria dentro do projeto, que deixa de ser cobrado pela própria ficha.
      await page.locator('#regTabEstudos').click();
      await botao('Preencher cadastro').click();
      await botao('Novo subestudo').click();
      assert.equal(await page.locator('#regModalSub').innerText(), 'BETA <b>');
      assert.equal(await botao('Novo subestudo').count(), 0);
      await page.locator('#modalRegulatorio .modal-close').click();
      await page.locator('#regTabEstudos').click();
      await botao('Abrir').first().click();
      await mais.click();
      await botao('Novo subestudo').click();
      await page.locator('#regSubestudo').fill('SUB001');
      await page.locator('#regCaae').fill('22345678900001234');
      await foto('subestudo-novo');
      await botao('Salvar cadastro').click();
      const sub = await ultima(page, 'salvarRegulatorioEstudo');
      assert.deepEqual([sub.principalId, sub.subestudo, sub.versao, sub.id.length >= 16], ['P1', 'SUB001', '', true]);
      await responder(page, 'salvarRegulatorioEstudo', { ok: true, message: 'Ficha salva.' });
      const comSub = painel();
      ['SUB001', 'SUB002'].forEach((nome, i) => {
        comSub.projetos.push({ id: 'sub-ficticio-000' + i, principalId: 'P2', nome: 'BETA <b> · ' + nome, codigo: nome, investigador: 'Dr. Exemplo', titulo: 'Título ' + nome, ativo: true, selecionado: true });
        comSub.estudos.push(Object.assign({}, comSub.estudos[0], { id: 'sub-ficticio-000' + i, principalId: 'P2', subestudo: nome, titulo: '', periodicidade: '12', apelidos: [], prazoRelatorio: { situacao: 'proximo', prazo: '2026-12-23', dias: 16, origem: 'aprovacao', base: '2026-06-23' } }));
      });
      await responder(page, 'getRegulatorioPainel', comSub);
      assert.match(await page.locator('#regLista tbody tr').nth(1).innerText(), /BETA <b>[^]*Por subestudo[^]*Abrir/);
      assert.match(await page.locator('#regLista tbody tr').nth(2).innerText(), /Subestudo de BETA <b>:\s*SUB001[^]*Em 16 dias/);
      // Participante não aparece; o CEP responsável só quando não é o CEP-UCS.
      assert.match(await page.locator('#regLista tbody tr').first().innerText(), /ALFA[^]*ALF-001[^]*Dra. Fictícia\s+CEP fictício/);
      assert.doesNotMatch(await page.locator('#regLista tbody tr').first().innerText(), /Participante/);
      assert.match(await page.locator('#regLista tbody tr').nth(2).innerText(), /^(?![^]*(BET-002|Dr\. Exemplo))[^]*SUB001/);
      assert.match(await page.locator('#regLista tbody tr').nth(1).innerText(), /2 subestudos/);
      await foto('estudos-subestudos');
      await semRolagemLateral('Estudos com subestudos');
      await botao('Abrir').nth(1).click();
      assert.match(await page.locator('#regModalCorpo').innerText(), /SUB001[^]*23\/12\/2026[^]*SUB002/);
      await foto('estudo-subestudos');
      await page.locator('#regModalCorpo').getByRole('button', { name: 'Abrir', exact: true }).first().click();
      assert.equal(await botao('Novo subestudo').count(), 0);
      assert.match(await page.locator('#regModalCorpo').innerText(), /Subestudo de BETA <b>/);
      const contagens = await page.evaluate(() => window.pending.filter((p) => p.method === 'getRegulatorioContagem').length);
      await botao('Preparar relatório parcial').click();
      assert.match(await page.locator('#regModalCorpo').innerText(), /não separa os participantes por subestudo/);
      assert.match(await page.locator('#regModalCorpo').innerText(), /Eventos adversos graves nos últimos 6 meses/, 'relatório anual');
      assert.equal(await page.evaluate(() => window.pending.filter((p) => p.method === 'getRegulatorioContagem').length), contagens);
      await page.locator('#modalRegulatorio .modal-close').click();
      await page.locator('#regTabFazer').click();
      assert.doesNotMatch(await page.locator('#regLista').innerText(), /sem cadastro/);

      // Cartas e emendas.
      await page.locator('#regTabCartas').click();
      const limpar = page.locator('#regBarra .search-clear-btn');
      assert.equal(await limpar.isVisible(), false);
      await page.locator('#regBusca').fill('nada');
      assert.match(await page.locator('#regLista').innerText(), /Nenhuma carta/);
      await limpar.click();
      assert.equal(await page.locator('#regLista tbody tr').count(), 1);
      // Projeto com o código embaixo, como nas outras abas; a busca acha pelo código.
      assert.match(await page.locator('#regLista tbody tr td').nth(2).innerText(), /ALFA\s+ALF-001/);
      await page.locator('#regBusca').fill('alf-001');
      assert.equal(await page.locator('#regLista tbody tr').count(), 1);
      await limpar.click();
      // Trocar de aba limpa a busca e esconde o botão.
      await page.locator('#regBusca').fill('nada');
      await page.locator('#regTabEmendas').click();
      assert.equal(await limpar.isVisible(), false);
      await page.locator('#regTabCartas').click();
      await page.locator('#regBusca').fill('reg. 310/2026');
      assert.equal(await page.locator('#regLista tbody tr').count(), 1);
      // Signatário embaixo do assunto e na busca; número em etiqueta; nada de filete de prazo.
      assert.equal(await page.locator('#regBusca').getAttribute('placeholder'), 'Buscar número, projeto, assunto ou signatário');
      // "IPS" genérico em De não aparece, como o CEP no destinatário.
      assert.equal(await page.evaluate(() => window.REG.dados.cartas[0].de), 'IPS');
      assert.doesNotMatch(await page.locator('#regLista td[data-rotulo="Assunto"]').innerText(), /Assina/);
      await page.evaluate(() => { window.REG.dados.cartas[0].de = 'Dra. Fictícia'; });
      await page.locator('#regBusca').fill('ficticia');
      assert.equal(await page.locator('#regLista tbody tr').count(), 1);
      assert.match(await page.locator('#regLista td[data-rotulo="Assunto"]').innerText(), /Emenda 2\s+Assina: Dra\. Fictícia/);
      assert.equal(await page.locator('#regLista .reg-carta-num').innerText(), 'IPS/Reg. 310/2026');
      assert.equal(await page.locator('#regLista .reg-linha-semana, #regLista .reg-linha-vencida').count(), 0);
      await semRolagemLateral('Cartas');
      await page.locator('#regBusca').fill('reg. 310/2026');
      await foto('cartas');
      await botao('Nova carta').click();
      assert.equal(await page.locator('#regNumero').getAttribute('placeholder'), 'Automático: IPS/Reg. 311/2026');
      await page.locator('#regData').fill('2025-12-30');
      await page.locator('#regData').dispatchEvent('change');
      assert.equal(await page.locator('#regNumero').getAttribute('placeholder'), 'Automático: IPS/Reg. 001/2025');
      await page.locator('#regData').fill('2026-12-07');
      // Modelo: sugere assunto e quem assina, sem trocar o que foi digitado.
      await page.locator('#regModelo').selectOption('eag');
      // Projeto com nome e código, como na Farmácia; a busca aceita o código.
      await page.locator('#regProjetoAutocompleteInput').fill('BET');
      assert.deepEqual(await page.locator('#regProjetoAutocompleteList .ac-item').allInnerTexts(), ['BETA <b>\nBET-002', 'BETA <b> · SUB001\nBET-002', 'BETA <b> · SUB002\nBET-002'],
        'subestudo leva o código do principal');
      await escolherProjeto(page, 'regProjeto', 'ALF-001', 'ALFA');
      assert.equal(await page.locator('#regProjetoAutocompleteInput').inputValue(), 'ALFA');
      assert.deepEqual([await page.locator('#regAssunto').inputValue(), await page.locator('#regDe').inputValue()], ['Notificação de evento adverso grave', 'Dra. Fictícia']);
      await page.locator('#regDe').fill('Dr. Digitado');
      await page.locator('#regModelo').selectOption('desvio');
      assert.deepEqual([await page.locator('#regAssunto').inputValue(), await page.locator('#regDe').inputValue()], ['Notificação de desvio de protocolo', 'Dr. Digitado']);
      // Para: CEP-UCS na lista; "Outro" pede o destinatário.
      assert.equal(await page.locator('#regPara').inputValue(), 'CEP-UCS');
      assert.equal(await page.locator('#regParaOutro').isVisible(), false);
      await page.locator('#regPara').selectOption('outro');
      await page.locator('#regParaOutro').fill('Centro Coordenador');
      await foto('carta-modelo');
      await semRolagemLateral('Carta com modelo');
      await botao('Registrar carta').click();
      const comModelo = await ultima(page, 'salvarRegulatorioCarta');
      assert.deepEqual([comModelo.modelo, comModelo.projetoId, comModelo.de, comModelo.para], ['desvio', 'P1', 'Dr. Digitado', 'Centro Coordenador']);
      await responder(page, 'salvarRegulatorioCarta', { ok: true, message: 'Carta registrada.' });
      const cartaPronta = painel();
      cartaPronta.cartas[0].modelo = 'desvio';
      await responder(page, 'getRegulatorioPainel', cartaPronta);
      await botao('Abrir').first().click();
      await botao('Baixar Word').click();
      assert.equal(await ultima(page, 'gerarRegulatorioCarta'), 'carta-ficticia-0001');
      await falhar(page, 'gerarRegulatorioCarta', 'Falha fictícia.');
      assert.match(await page.locator('#regModalStatus').innerText(), /Falha fictícia/);
      await page.locator('#modalRegulatorio .modal-close').click();
      // Grafia antiga do CEP-UCS abre na lista e é gravada como CEP-UCS.
      await page.evaluate(() => { window.REG.dados.cartas[0].para = 'CEP UCS'; window.regAbrirCarta('carta-ficticia-0001'); });
      assert.deepEqual([await page.locator('#regPara').inputValue(), await page.locator('#regParaOutro').isVisible()], ['CEP-UCS', false]);
      await botao('Salvar').click();
      assert.equal((await ultima(page, 'salvarRegulatorioCarta')).para, 'CEP-UCS');
      await responder(page, 'salvarRegulatorioCarta', { ok: true, message: 'Carta salva.' });
      await responder(page, 'getRegulatorioPainel', cartaPronta);
      await page.locator('#regTabEmendas').click();
      await foto('emendas');
      await semRolagemLateral('Emendas');
      await botao('Abrir').first().click();
      // Carta em linha própria (o assunto não cabe em meia coluna); manifestação e sua data lado a lado, sem "CEP-UCS" nos rótulos.
      assert.equal(await page.locator('#regCarta').evaluate((el) => el.closest('.field').classList.contains('full')), true);
      assert.deepEqual(await page.locator('#regModalCorpo .field-label').evaluateAll((els) => els.map((el) => el.textContent.trim()).filter((t) => /CEP/.test(t))),
        ['Aprovada pelo CEP responsável em', 'Submetida ao CEP em', 'Manifestação do CEP', 'Manifestação do CEP em']);
      // Os dois topos na mesma leitura: a janela abre com transição de escala, e leituras separadas pegariam quadros diferentes.
      const topos = (ids) => page.evaluate((lista) => lista.map((id) => document.getElementById(id).closest('.field').getBoundingClientRect().top), ids);
      if (width > 600) { const [tipo, data] = await topos(['regManifTipo', 'regManif']); assert.equal(tipo, data, 'tipo e data da manifestação na mesma linha'); }
      await page.locator('#regAprovadaCep').fill('2026-12-02');
      assert.deepEqual(await page.locator('#regAnvisa option').allTextContents(), ['Não informado', 'Sim', 'Não', 'Pendente']);
      await page.locator('#regAnvisa').selectOption('pendente');
      await page.locator('#regSeguranca').fill('2026-12-01');
      await foto('emenda');
      await botao('Salvar').click();
      const emenda = await ultima(page, 'salvarRegulatorioEmenda');
      assert.deepEqual([emenda.aprovadaCepEm, emenda.segurancaEm, emenda.submetidaEm, emenda.anvisa], ['2026-12-02', '2026-12-01', '2026-12-04', 'pendente']);
      await responder(page, 'salvarRegulatorioEmenda', { ok: true, message: 'Emenda salva.' });

      // Sem importação: inserções são manuais; nenhuma aba oferece Importar.
      await page.locator('#regTabCartas').click();
      await responder(page, 'getRegulatorioPainel', painel({ cartas: [Object.assign(painel().cartas[0], { origem: 'importada' })] }));
      assert.match(await page.locator('#regLista').innerText(), /Não informado/);
      for (const aba of ['#regTabCartas', '#regTabEstudos', '#regTabEmendas']) {
        await page.locator(aba).click();
        assert.equal(await page.locator('#regBarraAcoes').getByRole('button', { name: 'Importar' }).count(), 0, aba);
      }
      await page.locator('#regTabEstudos').click();
      await semRolagemLateral('Estudos');
      await page.locator('#regTabCartas').click();

      // Somente consulta: sem botões de alteração e com campos travados.
      await responder(page, 'getRegulatorioPainel', painel({ podeEditar: false }));
      assert.equal(await page.locator('#regConsulta').isVisible(), true);
      assert.equal(await page.locator('#regBarraAcoes button').count(), 0);
      await botao('Abrir').first().click();
      assert.equal(await page.locator('#regAssunto').isDisabled(), true);
      assert.equal(await page.locator('#regModalAcoes button').count(), 0);
      assert.deepEqual(await page.evaluate(() => regAvisosTotais({ eagTotal: '1', eagPeriodo: '2' }, {}, null, REG.dados.camposTotais)), ['Eventos adversos graves: o período tem mais do que o total do estudo.']);
      assert.deepEqual(erros, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});

test('Regulatório: indicadores, filtros e tipos de carta', async (t) => {
  const playwright = loadPlaywright();
  const browser = await playwright.chromium.launch({ headless: true });
  t.after(() => browser.close());
  const pasta = path.join(os.tmpdir(), 'ips-agenda-playwright');
  fs.mkdirSync(pasta, { recursive: true });
  const base = painel();
  const ficha = (id, extra) => Object.assign({}, base.estudos[0], { id, apelidos: [], prazoRelatorio: { situacao: 'em_dia', prazo: '2027-03-31', dias: 114, origem: 'aprovacao', base: '2026-03-02', calculada: '2027-03-02' } }, extra);
  const carta = (numero, assunto, extra) => Object.assign({}, base.cartas[0], { id: 'carta-' + numero + (extra && extra.ano || ''), numero: String(numero), assunto, origem: 'importada', para: 'CEP' }, extra);
  const emenda = (n, extra) => Object.assign({}, base.emendas[0], { id: 'emenda-' + n, titulo: 'Emenda ' + n, recebidaEm: '', submetidaEm: '2026-03-01', manifestacaoEm: '2026-03-31', manifestacaoTipo: 'ciencia',
    etapa: { etapa: 'concluida', rotulo: 'Manifestação arquivada', proximo: '', vigenteDesde: '', prazo: '' } }, extra);
  const dados = painel({
    projetos: ['P1', 'P3', 'P4', 'P5', 'P6', 'P7'].map((id, i) => ({ id, nome: 'ESTUDO-' + (i + 1), codigo: 'COD-' + (i + 1), investigador: 'Dra. Fictícia', titulo: '', ativo: id !== 'P6', selecionado: true })),
    estudos: [
      ficha('P1', { dataSubmissao: '2026-01-01', dataAprovacao: '2026-01-11', prazoRelatorio: base.estudos[0].prazoRelatorio }),
      ficha('P3', { papel: 'coordenador', dataSubmissao: '2026-01-01', dataAprovacao: '2026-01-21' }),
      // Antigo e muito demorado: fora dos últimos 12 meses e sem puxar a mediana.
      ficha('P4', { dataSubmissao: '2024-01-01', dataAprovacao: '2024-07-19', pendenciaInicialEm: '2024-02-15' }),
      // Datas iguais não entram no tempo do CEP.
      ficha('P5', { dataSubmissao: '2026-11-01', dataAprovacao: '2026-11-01', prazoRelatorio: { situacao: 'aguarda_final', desde: '2026-11-03', motivo: 'COV' } }),
      // Incompleta de estudo não ativo não é acompanhada.
      ficha('P6', { dataSubmissao: '', dataAprovacao: '', prazoRelatorio: { situacao: 'incompleta', falta: 'data-base do 1º relatório' } })
    ],
    cartas: [base.cartas[0], carta(309, 'Rel. Parcial'), carta(308, 'Rel Desvios EAG', { comprovante: 'ProDoc 123' }), carta(307, 'Carta Submissão Emenda'), carta(306, 'Carta de Notifiação', { para: 'Centro Coordenador' }),
      carta(305, 'Carta Submissão Pacote Inicial', { enviadaEm: '2026-11-20' }), carta(304, 'Notificação de desvio', { modelo: 'desvio', origem: 'app', enviadaEm: '2026-11-19' }), carta(303, 'Declaração', { situacao: 'cancelada' }), carta(12, 'Rel. Final', { ano: '2025', data: '2025-02-01' })],
    emendas: [base.emendas[0], emenda(1), emenda(3, { submetidaEm: '2026-03-01', manifestacaoEm: '2026-03-21' }), emenda(4, { manifestacaoTipo: 'pendencia', manifestacaoEm: '2026-03-02' })]
  });
  for (const width of [1920, 1280, 900, 390]) {
    const { page, erros } = await abrir(browser, width);
    const foto = (nome) => page.screenshot({ animations: 'disabled', path: path.join(pasta, 'regulatorio-' + nome + '-' + width + '.png') });
    const cartao = (i) => page.locator('#regIndicadores .stat-card').nth(i);
    const filtro = (nome) => page.locator('#regFiltros').getByRole('button', { name: nome });
    const linhas = page.locator('#regLista tbody tr');
    await page.evaluate(() => carregarRegulatorio());
    assert.equal(await page.locator('#regIndicadores .stat-card:disabled').count(), 7, 'sem dados, os cartões não respondem');
    await responder(page, 'getRegulatorioPainel', dados);
    const textos = await page.locator('#regIndicadores .stat-card').evaluateAll((els) => els.map((el) => ['.stat-value', '.stat-label', '.proj-stat-sub'].map((s) => el.querySelector(s).textContent)));
    assert.deepEqual(textos, [
      ['5', 'Projetos em andamento', '1 como coordenador · 1 com cadastro pendente'],
      ['66%', 'Relatórios no prazo', '1 atrasado · 1 aguarda final'],
      ['1', 'Submissões em andamento', ''],
      ['20 dias', 'CEP: pacote inicial', 'Últimos 12 meses: 15 dias · emendas: 25 dias'],
      ['7', 'Cartas em 2026', 'Última: IPS/Reg. 310/2026 · 1 sem envio'],
      ['0', 'Atas SUSAR em aberto', ''],
      ['0', 'Currículos e GCP', 'Nenhum profissional controlado']
    ]);
    assert.match(await cartao(1).getAttribute('class'), /stat-accent-red/);
    await foto('principal-fazer');

    // Para fazer: estudo com contexto e atalho, ícone por tipo, urgência e ações da barra.
    assert.match(await linhas.first().innerText(), /ESTUDO-1\s+COD-1 · Dra\. Fictícia[^]*Preparar o relatório parcial\s+Ciclo de 6 meses/);
    assert.match(await linhas.first().getAttribute('class'), /reg-linha-vencida/);
    assert.match(await linhas.nth(1).innerText(), /difference[^]*Emenda 2, protocolo v3\.0 · TCLE v4\.0/);
    assert.equal(await linhas.nth(1).getAttribute('class'), null);
    await page.getByRole('button', { name: 'ESTUDO-1', exact: true }).first().click();
    assert.equal(await page.locator('#regModalTitulo').innerText(), 'ESTUDO-1');
    await page.locator('#modalRegulatorio .modal-close').click();
    assert.deepEqual(await page.locator('#regBarraAcoes button').evaluateAll((els) => els.map((el) => el.lastChild.textContent)), ['Imprimir', 'Nova emenda', 'Nova carta']);
    assert.equal(await page.locator('#regLista .reg-nota').count(), 1);
    await page.locator('#regLista').getByRole('button', { name: 'Ver projetos' }).click();
    assert.equal(await filtro(/Cadastro pendente/).getAttribute('aria-pressed'), 'true');
    await page.locator('#regTabFazer').click();
    await filtro(/Submissões 1/).click();
    assert.equal(await page.locator('#regLista .reg-nota').count(), 0, 'o aviso de prazos só cabe em Tudo e Relatórios');
    await page.locator('#regBarraAcoes').getByRole('button', { name: 'Imprimir' }).click();
    assert.match(await page.evaluate(() => window.impressos.at(-1)), /Regulatório · Para fazer<\/h1><p>Submissões · 1 tarefa · Emitido em[^]*COD-1 · Dra\. Fictícia[^]*Arquivar a manifestação/);

    await cartao(1).click();
    assert.equal(await filtro(/Relatórios 1/).getAttribute('aria-pressed'), 'true');
    assert.equal(await linhas.count(), 1);
    await page.locator('#regBusca').fill('nada');
    assert.match(await page.locator('#regLista').innerText(), /Nenhuma tarefa encontrada/);

    await cartao(3).click();
    const tempos = (await page.locator('#regModalCorpo .reg-tempos-cartoes').innerText()).replace(/\s+/g, ' ');
    assert.match(tempos, /PACOTE INICIAL 20 dias Da submissão à aprovação média 77 dias · n = 3 12 meses: 15 dias · n = 2/);
    assert.match(tempos, /EMENDAS: TEMPO DO IPS 24 dias Do recebimento à submissão pelo IPS média 24 dias · n = 1/);
    assert.equal(await page.locator('#modalRegulatorio .modal-header-icon').innerText(), 'schedule');
    // Ranking: o cartão clicado escolhe a etapa; do mais demorado ao mais rápido, com o(s) do meio marcados como mediana.
    const etapas = page.locator('#regModalCorpo [data-reg-acao="ranking-tempo"]');
    assert.deepEqual(await etapas.evaluateAll((els) => els.map((el) => [el.textContent.replace(/\s+/g, ' ').trim(), el.getAttribute('aria-pressed')])),
      [['Pacote inicial 3', 'true'], ['Emendas: CEP 2', 'false'], ['Emendas: tempo do IPS 1', 'false']]);
    const visivel = page.locator('#regModalCorpo .reg-ranking:not([hidden])');
    assert.equal(await visivel.getAttribute('data-reg-tempo'), 'inicial');
    const dias = (await visivel.locator('tbody .reg-dias strong').allInnerTexts()).map((t) => parseInt(t, 10));
    assert.equal(dias.length, 3);
    assert.deepEqual(dias, dias.slice().sort((a, b) => b - a));
    assert.deepEqual(await visivel.locator('tbody tr').evaluateAll((trs) => trs.map((tr) => tr.classList.contains('reg-mediana'))), [false, true, false]);
    assert.equal(dias[1], 20, 'o do meio é a mediana');
    // Pendência registrada na ficha: pílula só no projeto que a teve.
    assert.deepEqual(await visivel.locator('tbody tr').evaluateAll((trs) => trs.map((tr) => (tr.querySelector('.chip-orange') || {}).textContent || '')), ['Pendência do CEP em 15/02/2024', '', '']);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'rolagem lateral nos tempos ' + width);
    await foto('principal-tempos');
    await etapas.nth(1).click();
    assert.equal(await visivel.getAttribute('data-reg-tempo'), 'emenda');
    assert.equal(await visivel.locator('tbody tr').count(), 2);
    assert.equal(await page.locator('#regModalCorpo .reg-como').getAttribute('open'), null, 'a metodologia começa recolhida');
    await foto('principal-tempos-emendas');
    await page.locator('#modalRegulatorio .modal-close').click();

    // Submissões em andamento: abre a aba no mesmo filtro, com o mesmo número.
    await cartao(2).click();
    assert.equal(await page.locator('#regTabEmendas').getAttribute('aria-selected'), 'true');
    assert.equal(await filtro(/Em andamento 1/).getAttribute('aria-pressed'), 'true');
    assert.equal(await linhas.count(), 1);

    // O cartão mostra o ano; a lista abre nele.
    await cartao(4).click();
    assert.equal(await page.locator('#regFiltroAno').inputValue(), '2026');
    assert.equal(await linhas.count(), 8);
    await foto('principal-cartas');
    const texto = await page.locator('#regLista').innerText();
    assert.ok(await page.locator('#regLista td[data-rotulo="Assunto"]').first().evaluate((el) => el.offsetWidth >= 180), 'assunto estreito em ' + width);
    assert.ok(await page.locator('#regLista td[data-rotulo="Data"]').evaluateAll((els) => els.every((el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getClientRects().length === 1; })), 'data quebrada em ' + width);
    assert.doesNotMatch(texto, /Para CEP/);
    assert.doesNotMatch(texto, /Assina: IPS/);
    assert.match(texto, /Para Centro Coordenador/);
    assert.match(texto, /ProDoc 123/);
    assert.match(texto, /— em Envio: carta importada da planilha/);
    // Envio confirmado com o ícone; etiqueta em todos os números; sem filete de prazo em Cartas.
    assert.deepEqual(await page.locator('#regLista .reg-carta-enviada').evaluateAll((els) => els.map((el) => el.textContent)), ['check_circle20/11/2026', 'check_circle19/11/2026']);
    assert.equal(await page.locator('#regLista .reg-carta-num').count(), 8);
    assert.equal(await page.locator('#regLista .reg-linha-semana, #regLista .reg-linha-vencida').count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'rolagem lateral em ' + width);
    await filtro(/Sem envio 1/).click();
    assert.match(await linhas.innerText(), /310\/2026/);
    await filtro(/Com modelo Word 1/).click();
    assert.match(await linhas.innerText(), /304\/2026[^]*Word/);
    await filtro(/Todas/).click();
    for (const [tipo, numeros] of [['relatorio', ['309', '012']], ['evento', ['308', '304']], ['emenda', ['310', '307']], ['notificacao', ['306']], ['submissao', ['305']], ['outro', ['303']]]) {
      await page.locator('#regFiltroAno').selectOption('');
      await page.locator('#regFiltroTipo').selectOption(tipo);
      assert.deepEqual(await page.locator('#regLista .reg-numero').evaluateAll((els) => els.map((el) => el.textContent.slice(9, 12))), numeros, tipo);
    }
    // Recarregar mantém os filtros; trocar de aba limpa.
    await page.evaluate(() => carregarRegulatorio());
    await responder(page, 'getRegulatorioPainel', dados);
    assert.equal(await page.locator('#regFiltroTipo').inputValue(), 'outro');
    assert.equal(await linhas.count(), 1);

    await page.locator('#regTabEstudos').click();
    assert.equal(await filtro(/Em andamento 5/).getAttribute('aria-pressed'), 'true', 'a ficha incompleta de estudo não ativo fica em Encerrados');
    assert.equal(await linhas.count(), 5);
    assert.match(await linhas.first().innerText(), /Ciclo de 6 meses[^]*1 em andamento\s+Emenda 2, protocolo v3\.0/);
    assert.match(await linhas.nth(1).innerText(), /Coordenador[^]*CEP fictício/);
    assert.deepEqual(await page.locator('#regLista thead th').allTextContents(), ['Projeto', 'Status', 'CAAE', 'Próximo relatório', 'Emendas e TCLE', 'Ações'], 'sem a coluna Papel e CEP; Status do Cadastro de Projetos');
    // Busca que só acha fora do filtro oferece o caminho.
    await page.locator('#regBusca').fill('estudo-5');
    assert.match(await page.locator('#regLista').innerText(), /Há 1 registro fora deste filtro/);
    await page.locator('#regLista').getByRole('button', { name: 'Mostrar' }).click();
    assert.match(await linhas.innerText(), /ESTUDO-5/);
    await page.locator('#regBusca').fill('');
    for (const [nome, esperado] of [[/Próximos\/atrasados 1/, /ESTUDO-1/], [/Cadastro pendente 1/, /ESTUDO-6/], [/Aguardando final 1/, /ESTUDO-4/], [/Encerrados 1/, /ESTUDO-5/]]) {
      await filtro(nome).click();
      assert.match(await linhas.innerText(), esperado);
    }
    await page.locator('#regTabEmendas').click();
    assert.equal(await filtro(/Em andamento 1/).getAttribute('aria-pressed'), 'true');
    assert.match(await linhas.innerText(), /protocolo v3\.0/);
    // Submissões iniciais das fichas junto das emendas, inclusive a do participante com datas iguais.
    await filtro(/Concluídas 7/).click();
    assert.equal(await linhas.count(), 7);
    await page.locator('#regFiltroTipo').selectOption('emenda');
    assert.equal(await linhas.count(), 3);
    await page.locator('#regFiltroTipo').selectOption('inicial');
    assert.equal(await linhas.count(), 4);

    // Estudos: subestudos sob o principal, ordem por prazo, preparo do relatório e TCLE.
    const andamento = (etapa, rotulo) => ({ etapa, rotulo, proximo: 'Fazer', vigenteDesde: '', prazo: '' });
    const prazoEm = (dias) => ({ situacao: dias < 0 ? 'vencido' : (dias < 45 ? 'proximo' : 'em_dia'), prazo: '2026-12-31', dias, origem: 'ultimo_envio', base: '2026-06-10', calculada: '2026-12-10', ultimo: '2026-06-10' });
    const projeto = (id, nome, extra) => Object.assign({ id, nome, codigo: 'C-' + nome, investigador: 'Dra. Fictícia', titulo: '', ativo: true, selecionado: true, classificacaoStatus: 'ativo' }, extra);
    const vigente = (n, tcleVersao, desde, extra) => emenda(n, Object.assign({ projetoId: 'A', tcleVersao, submetidaEm: desde, etapa: { etapa: 'concluida', rotulo: 'Manifestação arquivada', proximo: '', vigenteDesde: desde, prazo: '' } }, extra));
    const portfolio = {
      // Status do Cadastro de Projetos; o subestudo chega com o do principal (regComSubestudos_).
      projetos: [projeto('A', 'ALFA', { status: 'Em recrutamento' }), projeto('M', 'MEGA', { status: 'Em acompanhamento' }), projeto('Z', 'ZETA', { status: 'Em acompanhamento' }),
        projeto('S1', 'MEGA · S001', { codigo: 'S001', principalId: 'M', status: 'Em acompanhamento' }), projeto('S2', 'MEGA · S002', { codigo: 'S002', principalId: 'M', status: 'Em acompanhamento' })],
      estudos: [ficha('A', { prazoRelatorio: Object.assign(prazoEm(90), { meses: 12, prorrogado: true }) }), ficha('Z', { papel: 'coordenador', cepResponsavel: 'CEP-UCS', prazoRelatorio: prazoEm(-3) }), ficha('M', { caae: '', prazoRelatorio: { situacao: 'incompleta', falta: 'data-base do 1º relatório' } }),
        ficha('S1', { prazoRelatorio: prazoEm(60) }), ficha('S2', { prazoRelatorio: prazoEm(20) })],
      relatorios: [Object.assign({}, base.relatorios[0], { id: 'r1', projetoId: 'Z', situacao: 'rascunho', enviadoEm: '' }), Object.assign({}, base.relatorios[0], { id: 'r2', projetoId: 'S2', situacao: 'numerado', enviadoEm: '' })],
      emendas: [vigente(1, 'v2.0', '2026-02-01'), vigente(2, 'v3.0', '2026-05-01'), vigente(3, '', '2026-06-01'), vigente(4, 'v9.0', '2026-07-01', { manifestacaoTipo: 'nao_aprovada' }),
        emenda(5, { projetoId: 'Z', etapa: andamento('submetida', 'Submetida') }), emenda(6, { projetoId: 'Z', etapa: andamento('pendencia', 'Com pendência do CEP') })]
    };
    const carregar = async (extra) => {
      await page.evaluate(() => carregarRegulatorio());
      await responder(page, 'getRegulatorioPainel', painel(Object.assign({ tarefas: [] }, portfolio, extra)));
    };
    const tarefa = (tipo, id, projetoId, dias, titulo) => ({ tipo, id, projetoId, titulo, detalhe: '', prazo: dias === null ? '' : '2026-12-10', dias, desde: '2026-12-01' });
    await carregar({
      tarefas: [tarefa('relatorio', 'r1', 'Z', -3, 'Concluir o relatório parcial'), tarefa('emenda', 'emenda-6', 'Z', 3, 'Responder a pendência'), tarefa('relatorio', 'r2', 'S2', 20, 'Registrar o envio do relatório parcial'), tarefa('carta', base.cartas[0].id, '', null, 'Registrar o envio da carta')],
      relatorios: portfolio.relatorios.map((r) => r.id === 'r2' ? Object.assign({}, r, { cartaId: 'carta-311' }) : r), cartas: [Object.assign({}, base.cartas[0], { projetoId: '', estudoTexto: 'FORA <i>' }), carta(311, 'Relatório parcial')]
    });
    await page.locator('#regTabFazer').click();
    await foto('principal-fazer-urgencia');
    assert.deepEqual(await linhas.evaluateAll((els) => els.map((el) => el.className)), ['reg-linha-vencida', 'reg-linha-semana', '', '']);
    assert.match(await linhas.first().innerText(), /Concluir o relatório parcial Rascunho\s+Ciclo de 6 meses · último em 10\/06\/2026[^]*Continuar/);
    assert.match(await linhas.nth(1).innerText(), /error[^]*Responder a pendência/);
    assert.match(await linhas.nth(2).innerText(), /IPS\/Reg\. 311\/2026/);
    assert.equal(await linhas.nth(3).locator('.reg-estudo-link').count(), 0, 'estudo fora do cadastro não tem painel');
    assert.match(await linhas.nth(3).innerText(), /FORA <i>/);
    await page.locator('#regBarraAcoes').getByRole('button', { name: 'Imprimir' }).click();
    if (width === 1280) {
      const pauta = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 794, height: 600 } });
      await pauta.setContent(await page.evaluate(() => window.impressos.at(-1)));
      await pauta.emulateMedia({ media: 'print' });
      await pauta.screenshot({ path: path.join(pasta, 'regulatorio-impressao-fazer.png') });
      await pauta.close();
    }
    await carregar();
    assert.match(await page.locator('#regLista .tc-empty').innerText(), /check_circle\s+Nada pendente/);
    await page.locator('#regTabEstudos').click();
    const nomes = () => linhas.evaluateAll((els) => els.map((el) => el.querySelector('.reg-estudo-link').textContent));
    assert.equal(await filtro(/Aguardando final/).count(), 0, 'sem nenhum, o filtro não aparece');
    // O grupo MEGA não conta: o cartão e o filtro mostram o mesmo número.
    assert.equal(await filtro(/Em andamento 4/).count(), 1);
    assert.match(await cartao(0).textContent(), /^4Projetos em andamento/);
    if (width >= 1280) assert.equal(await page.locator('#regBarra').evaluate((el) => { const topos = Array.from(el.children).map((f) => f.getBoundingClientRect().top); return Math.max(...topos) - Math.min(...topos) <= 3; }), true, 'barra em uma linha em ' + width);
    assert.deepEqual(await nomes(), ['ALFA', 'MEGA', 'S001', 'S002', 'ZETA']);
    await foto('principal-estudos');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'rolagem lateral em Estudos ' + width);
    // Filete de prazo como em Para fazer: só ZETA, atrasado; S002 vence em 20 dias e MEGA está incompleto.
    assert.deepEqual(await linhas.evaluateAll((els) => els.map((el) => el.className)), ['', '', 'reg-filho', 'reg-filho', 'reg-linha-vencida']);
    assert.equal(await page.locator('#regLista .reg-caae-pilula').count(), 4, 'MEGA não tem CAAE');
    assert.equal(await page.locator('#regLista .reg-tcle-vigente').count(), 1);
    assert.equal(await page.locator('#regLista .reg-prazo-dia').first().textContent(), '31/12/2026');
    if (width >= 1280) {
      assert.match(await linhas.last().locator('td').first().evaluate((el) => window.getComputedStyle(el).boxShadow), /rgb\(179, 38, 30\)/);
      // A cápsula do CAAE cabe em uma linha, sem quebrar o número nem descer o botão.
      assert.ok(await page.locator('#regLista .reg-caae-pilula').first().evaluate((el) => el.getBoundingClientRect().height <= 30), 'cápsula do CAAE em uma linha');
    }
    assert.match(await linhas.first().innerText(), /Ciclo de 12 meses \(prorrogado \+6 meses sem atualização\) · último em 10\/06\/2026[^]*TCLE v3\.0 vigente desde 01\/05\/2026/);
    assert.match(await linhas.last().innerText(), /Ciclo de 6 meses · em preparo[^]*Com pendência do CEP\s+Emenda 6 e mais 1/);
    assert.match(await linhas.nth(3).innerText(), /numerado, falta enviar/);
    assert.doesNotMatch(await linhas.nth(1).innerText(), /Participante/);
    assert.match(await linhas.last().innerText(), /^ZETA Coordenador/);
    assert.doesNotMatch(await linhas.last().innerText(), /CEP-UCS/, 'o CEP-UCS é o padrão e não aparece');
    await linhas.nth(2).getByRole('button', { name: 'S001', exact: true }).click();
    assert.equal(await page.locator('#regModalTitulo').innerText(), 'MEGA · S001');
    await page.locator('#modalRegulatorio .modal-close').click();
    // O filtro de prazo abre por urgência e não muda a ordem dos demais.
    await filtro(/Próximos\/atrasados 2/).click();
    assert.equal(await page.locator('#regOrdem').inputValue(), 'prazo');
    await page.locator('#regOrdem').selectOption('');
    assert.equal(await page.locator('#regOrdem').inputValue(), '');
    await filtro(/Em andamento/).click();
    assert.equal(await page.locator('#regOrdem').inputValue(), '');
    await page.locator('#regOrdem').selectOption('prazo');
    assert.deepEqual(await nomes(), ['ZETA', 'MEGA', 'S002', 'S001', 'ALFA']);
    await page.evaluate(() => { window.copiados = []; window.prompt = (t, v) => { window.copiados.push(v); return null; }; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: null }); });
    await page.getByRole('button', { name: 'Copiar CAAE de ZETA' }).click();
    assert.deepEqual(await page.evaluate(() => window.copiados), ['12345678.9.0000.1234']);
    await page.locator('#regBarraAcoes').getByRole('button', { name: 'Imprimir' }).click();
    const folhaHtml = await page.evaluate(() => window.impressos.at(-1));
    assert.match(folhaHtml, /Em andamento · Por prazo · 4 projetos · Emitido em[^]*ZETA[^]*MEGA[^]*↳ S002[^]*ALFA/);
    // Sem a coluna Papel e CEP: o Coordenador vai com o projeto; o CEP-UCS, padrão, não sai.
    assert.doesNotMatch(folhaHtml, /Papel e CEP|Participante|CEP-UCS/);
    assert.match(folhaHtml, /<td>ZETA<br>[^<]*(<br>[^<]*)*<br>Coordenador<\/td>/);
    if (width === 1280) {
      const folha = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 1123, height: 794 } });
      await folha.setContent(folhaHtml);
      await folha.emulateMedia({ media: 'print' });
      await folha.screenshot({ path: path.join(pasta, 'regulatorio-impressao-estudos.png') });
      await folha.close();
    }
    // Sem o principal na lista, o subestudo leva o nome completo.
    await filtro(/Próximos\/atrasados 2/).click();
    assert.deepEqual(await nomes(), ['ZETA', 'MEGA · S002']);
    // Status do Cadastro de Projetos: coluna própria, chip só no principal, busca e select que recorta as pílulas.
    await filtro(/Todos/).click();
    await page.locator('#regOrdem').selectOption('');
    const statusDasLinhas = () => linhas.evaluateAll((els) => els.map((el) => { const td = el.querySelector('td[data-rotulo="Status"]'); return td ? td.textContent : ''; }));
    assert.deepEqual(await nomes(), ['ALFA', 'MEGA', 'S001', 'S002', 'ZETA']);
    assert.deepEqual(await statusDasLinhas(), ['Em recrutamento', 'Em acompanhamento', 'Em acompanhamento', 'Em acompanhamento', 'Em acompanhamento']);
    assert.equal(await page.locator('#regLista td[data-rotulo="Status"] .chip').count(), 3, 'o subestudo não repete o chip do principal');
    assert.equal(await page.locator('#regLista .reg-filho td[data-rotulo="Status"] .reg-sub').count(), 2);
    if (width >= 1280) assert.deepEqual(await page.locator('#regLista thead th').evaluateAll((els) => els.slice(0, 3).map((el) => el.textContent)), ['Projeto', 'Status', 'CAAE']);
    assert.deepEqual(await page.locator('#regFiltroStatus option').evaluateAll((els) => els.map((el) => [el.value, el.textContent])),
      [['', 'Todos os status'], ['Em acompanhamento', 'Em acompanhamento'], ['Em recrutamento', 'Em recrutamento']]);
    assert.equal(await filtro(/Todos 4/).count(), 1);
    await page.locator('#regFiltroStatus').selectOption('Em acompanhamento');
    assert.deepEqual(await nomes(), ['MEGA', 'S001', 'S002', 'ZETA']);
    assert.equal(await filtro(/Todos 3/).count(), 1, 'as pílulas contam só o status escolhido');
    assert.equal(await filtro(/Em andamento 3/).count(), 1);
    assert.equal(await cartao(0).locator('.stat-value').textContent(), '4', 'o cartão ignora o select, como o Dashboard');
    await foto('principal-estudos-status');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'rolagem lateral com o filtro de status ' + width);
    await page.locator('#regBarraAcoes').getByRole('button', { name: 'Imprimir' }).click();
    const folhaStatus = await page.evaluate(() => window.impressos.at(-1));
    assert.match(folhaStatus, /Todos · Status: Em acompanhamento · 3 projetos · Emitido em/);
    assert.match(folhaStatus, /<th style="width:24%">Projeto<\/th><th style="width:12%">Status<\/th><th style="width:16%">CAAE<\/th>/);
    assert.match(folhaStatus, /<td>ZETA<br>[^]*?<\/td><td>Em acompanhamento<\/td>/);
    assert.doesNotMatch(folhaStatus, /ALFA/);
    // Busca pelo status; quando é o select que esconde tudo, "Mostrar" limpa o status.
    await page.locator('#regBusca').fill('recrutamento');
    assert.equal(await linhas.count(), 0);
    assert.match(await page.locator('#regLista').innerText(), /Nenhum projeto encontrado\.[^]*Há 1 registro fora deste filtro/);
    await page.locator('#regLista').getByRole('button', { name: 'Mostrar', exact: true }).click();
    assert.equal(await page.locator('#regFiltroStatus').inputValue(), '');
    assert.deepEqual(await nomes(), ['ALFA']);
    await page.locator('#regBusca').fill('');
    // Trocar de aba limpa o status.
    await page.locator('#regFiltroStatus').selectOption('Em recrutamento');
    await page.locator('#regTabCartas').click();
    await page.locator('#regTabEstudos').click();
    assert.equal(await page.locator('#regFiltroStatus').inputValue(), '');
    assert.deepEqual(await nomes(), ['ALFA', 'MEGA', 'S001', 'S002', 'ZETA']);
    await page.locator('#regOrdem').selectOption('prazo');
    // Emenda importada depois da última versão conhecida: o app não afirma o TCLE.
    await carregar({ emendas: portfolio.emendas.concat(emenda(7, { projetoId: 'A', origem: 'importada', tcleVersao: '', submetidaEm: '2026-08-01' })) });
    await filtro(/Todos/).click();
    assert.doesNotMatch(await page.locator('#regLista').innerText(), /TCLE v/);
    // Sem emenda em andamento, o histórico; a não aprovada fica de fora.
    await carregar({ emendas: [emenda(1, { projetoId: 'A', manifestacaoEm: '2026-05-22' }), emenda(2, { projetoId: 'A' }), emenda(3, { projetoId: 'A', manifestacaoTipo: 'nao_aprovada', manifestacaoEm: '2026-07-01' })] });
    assert.match(await page.locator('#regLista').innerText(), /2 emendas concluídas\s+última em 22\/05\/2026/);
    await foto('principal-estudos-historico');
    // Quem só consulta também imprime.
    await carregar({ podeEditar: false });
    assert.equal(await page.locator('#regBarraAcoes button').count(), 1);

    // Emendas: urgência, rastro, vigência e impressão.
    const passo = (etapa, rotulo, proximo, prazo, vigenteDesde) => ({ etapa, rotulo, proximo, prazo: prazo || '', vigenteDesde: vigenteDesde || '' });
    const nova = (n, projetoId, extra) => emenda(n, Object.assign({ projetoId, papel: 'participante', origem: 'app', tcleVersao: '', recebidaEm: '', treinamentoEm: '', submetidaEm: '', manifestacaoEm: '', manifestacaoTipo: '', respostaEm: '', aprovadaCepEm: '', segurancaEm: '' }, extra));
    await carregar({
      cartas: [carta(320, 'Submissão de emenda'), carta(321, 'Cancelada', { situacao: 'cancelada' })],
      emendas: [
        nova(1, 'A', { anvisa: 'pendente', recebidaEm: '2026-11-20', treinamentoEm: '2026-11-25', aprovadaCepEm: '2026-11-28', etapa: passo('treinada', 'Equipe treinada', 'Submeter ao CEP-UCS') }),
        nova(2, 'Z', { anvisa: 'nao', papel: 'coordenador', submetidaEm: '2026-11-01', treinamentoEm: '2026-10-30', cartaId: 'carta-320', etapa: passo('submetida', 'Submetida, aguarda parecer', 'Arquivar o parecer do CEP', '2027-01-04') }),
        nova(3, 'Z', { anvisa: 'sim', papel: 'coordenador', submetidaEm: '2026-10-01', treinamentoEm: '2026-09-30', manifestacaoEm: '2026-11-25', manifestacaoTipo: 'pendencia', etapa: passo('pendencia', 'Com pendência do CEP', 'Responder a pendência', '2026-12-10') }),
        nova(4, 'S1', { papel: 'coordenador', submetidaEm: '2026-09-01', treinamentoEm: '2026-08-30', manifestacaoEm: '2026-10-01', manifestacaoTipo: 'pendencia', respostaEm: '2026-10-05', segurancaEm: '2026-08-20', cartaId: 'carta-321', etapa: passo('submetida', 'Submetida, aguarda parecer', 'Arquivar o parecer do CEP', '2026-12-04', '2026-08-20') }),
        nova(5, 'A', { origem: 'importada', submetidaEm: '2026-03-01', manifestacaoEm: '2026-03-31', manifestacaoTipo: 'ciencia', etapa: passo('concluida', 'Manifestação arquivada', '') }),
        nova(6, 'A', { anvisa: 'pendente', situacao: 'cancelada', recebidaEm: '2026-04-01', etapa: passo('cancelada', 'Cancelada', '') })
      ]
    });
    await page.locator('#regTabEmendas').click();
    await page.locator('#regFiltroTipo').selectOption('emenda');
    const titulos = () => linhas.evaluateAll((els) => els.map((el) => el.querySelector('td[data-rotulo="Submissão"] strong').textContent.slice(-1)).join(''));
    assert.equal(await titulos(), '4321', 'prazo mais urgente no topo; sem prazo depois');
    assert.deepEqual(await linhas.evaluateAll((els) => els.map((el) => el.className)), ['reg-linha-vencida', 'reg-linha-semana', '', '']);
    // ANVISA: só "Não" (vermelho) e "Pendente" (aviso) viram status; "Sim" e não informado, nada.
    assert.deepEqual(await linhas.evaluateAll((els) => els.map((el) => Array.from(el.querySelectorAll('td[data-rotulo="Etapa"] .chip')).slice(1).map((c) => c.className + ':' + c.textContent).join())),
      ['', '', 'chip chip-red:Não aprovado pela ANVISA', 'chip chip-yellow:ANVISA pendente']);
    // Sem submissão, o passo do CEP vem antes; submetida (participante), só a ANVISA pendente segura a vigência.
    assert.deepEqual(await page.evaluate(() => {
      const e = window.REG.dados.emendas.find((x) => x.id === 'emenda-1');
      const submetida = Object.assign({}, e, { submetidaEm: '2026-12-01', etapa: Object.assign({}, e.etapa, { etapa: 'submetida', rotulo: 'Submetida', vigenteDesde: '' }) });
      return [window.regResumoEmenda(e).vigencia, window.regResumoEmenda(submetida).vigencia, window.regResumoEmenda(Object.assign({}, submetida, { anvisa: 'nao' })).vigencia];
    }), ['aguarda submissão', 'aguarda ANVISA', '']);
    // O cartão conta pendência e atraso, sem o filtro de tipo da aba.
    const submissoes = page.locator('#regIndicadores .stat-card').nth(2);
    assert.match(await submissoes.locator('.proj-stat-sub').textContent(), /^1 com pendência do CEP · 1 atrasada$/);
    assert.match(await submissoes.getAttribute('class'), /stat-accent-red/);
    const linhaEmenda = async (i) => (await linhas.nth(i).innerText()).replace(/\s+/g, ' ');
    assert.match(await linhaEmenda(0), /Respondida em 05\/10\/2026 .*20\/08\/2026 por segurança .*Atrasado 3 dias até 04\/12\/2026/);
    assert.doesNotMatch(await linhaEmenda(0), /IPS\/Reg\. 321/, 'carta cancelada não entra no rastro');
    assert.match(await linhaEmenda(1), /ZETA Coordenador C-ZETA · Dra\. Fictícia .*Pendência em 25\/11\/2026 .*aguarda aprovação .*Em 3 dias até 10\/12\/2026/);
    assert.match(await linhaEmenda(2), /Subm\. 01\/11\/2026 · IPS\/Reg\. 320\/2026/);
    assert.match(await linhaEmenda(3), /Recebida em 20\/11\/2026 · Treinada em 25\/11\/2026 · CEP resp\. 28\/11\/2026 .*aguarda submissão/);
    await foto('principal-emendas');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'rolagem lateral em Emendas ' + width);
    assert.ok(await linhas.first().locator('td[data-rotulo="Submissão"] strong').evaluate((el) => el.getClientRects().length === 1), 'título curto partido em ' + width);
    await linhas.nth(1).getByRole('button', { name: 'ZETA', exact: true }).click();
    assert.equal(await page.locator('#regModalTitulo').innerText(), 'ZETA');
    await page.locator('#modalRegulatorio .modal-close').click();
    await filtro(/Com pendência 1/).click();
    assert.equal(await titulos(), '3');
    await filtro(/Todas 6/).click();
    assert.equal(await titulos(), '432165');
    // Importada sem treinamento: só "—" na célula e uma nota para a lista toda.
    assert.match(await linhaEmenda(5), /Subm\. 01\/03\/2026 · Ciência em 31\/03\/2026 — —/);
    assert.doesNotMatch(await page.locator('#regLista tbody').innerText(), /treinamento não informado/);
    assert.match(await page.locator('#regLista .reg-nota').innerText(), /— em Vigente desde: emenda importada da planilha, sem data de treinamento/);
    assert.equal(await linhas.first().locator('td[data-rotulo="Submissão"] .reg-a-emenda').count(), 1);
    // Medalhão 30×30 do tipo, título e próximo passo em 500 e células centradas, como em Cartas e Para fazer.
    const estilo = (loc, props) => loc.evaluate((el, ps) => ps.map((p) => window.getComputedStyle(el)[p]), props);
    assert.deepEqual(await estilo(linhas.first().locator('td[data-rotulo="Submissão"] .reg-assunto > .material-symbols-outlined'), ['width', 'height', 'borderRadius', 'fontSize', 'backgroundColor', 'color']),
      ['30px', '30px', '8px', '17px', 'rgb(243, 232, 253)', 'rgb(106, 27, 154)']);
    assert.deepEqual(await linhas.first().locator('td').evaluateAll((els) => [...new Set(els.map((el) => window.getComputedStyle(el).verticalAlign))]), ['middle']);
    assert.equal((await estilo(linhas.first().locator('td[data-rotulo="Submissão"] strong.reg-carta-titulo'), ['fontWeight']))[0], '500');
    assert.equal(await linhas.first().locator('td[data-rotulo="Próximo passo"] .reg-carta-titulo').innerText(), 'Arquivar o parecer do CEP');
    assert.equal((await estilo(linhas.first().locator('td[data-rotulo="Próximo passo"] .reg-carta-titulo'), ['fontWeight']))[0], '500');
    assert.equal(await linhas.nth(4).getAttribute('class'), 'reg-cancelada');
    for (const [busca, achadas] of [['320/2026', '2'], ['c-zeta', '32'], ['aguarda parecer', '42']]) {
      await page.locator('#regBusca').fill(busca);
      assert.equal(await titulos(), achadas, busca);
    }
    await page.locator('#regBusca').fill('');
    await page.locator('#regBarraAcoes').getByRole('button', { name: 'Imprimir' }).click();
    const folhaEmendas = await page.evaluate(() => window.impressos.at(-1));
    assert.match(folhaEmendas, /Regulatório · Submissões<\/h1><p>Todas · Emendas · 6 submissões · Emitido em[^]*Atrasado 3 dias · até 04\/12\/2026[^]*IPS\/Reg\. 320\/2026/);
    if (width === 1280) {
      const folha = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 1123, height: 600 } });
      await folha.setContent(folhaEmendas);
      await folha.emulateMedia({ media: 'print' });
      await folha.screenshot({ path: path.join(pasta, 'regulatorio-impressao-emendas.png') });
      await folha.close();
    }
    // Submissão inicial: conclui com a aprovação registrada; datas iguais só concluem no participante; histórico não vira pendência.
    const datas = (id, papel, dataAnuencia, dataSubmissao, dataAprovacao, extra) => ficha(id, Object.assign({ papel, dataAnuencia, dataSubmissao, dataAprovacao }, extra));
    const ids = ['I1', 'I2', 'I3', 'I4', 'I5', 'I6', 'I7', 'I8', 'I9', 'I10'];
    await carregar({
      projetos: ids.map((id) => projeto(id, id, { ativo: id !== 'I7' && id !== 'I10' })), emendas: [vigente(1, '', '2026-02-01', { projetoId: 'I1' })], cartas: [],
      relatorios: [Object.assign({}, base.relatorios[0], { projetoId: 'I8' })],
      estudos: [
        datas('I1', 'participante', '', '2026-03-10', '2026-03-10'), datas('I2', 'participante', '', '2026-03-11', ''), datas('I3', 'participante', '2026-11-03', '', ''),
        datas('I4', 'coordenador', '2026-09-01', '2026-10-01', '2026-10-01'), datas('I5', 'coordenador', '', '2026-01-05', '2026-02-06'), datas('I6', 'coordenador', '', '', ''),
        datas('I7', 'participante', '2020-01-01', '', ''), datas('I8', 'coordenador', '', '2025-01-01', '2025-01-01'), datas('I9', 'coordenador', '', '2026-11-30', '', { prazoInicial: '2027-01-27' }),
        datas('I10', 'participante', '', '2026-03-12', '')
      ],
      tarefas: [{ tipo: 'inicial', id: 'I9', projetoId: 'I9', titulo: 'Registrar a aprovação do CEP', detalhe: 'Submissão inicial', prazo: '2027-01-27', dias: 51, desde: '2026-11-30' }]
    });
    // A tarefa da submissão inicial entra em Submissões e abre o projeto.
    await page.locator('#regTabFazer').click();
    await filtro(/Submissões 1/).click();
    assert.match((await linhas.first().innerText()).replace(/\s+/g, ' '), /send Registrar a aprovação do CEP Submissão inicial/);
    await linhas.first().getByRole('button', { name: 'Abrir projeto' }).click();
    assert.equal(await page.locator('#regModalTitulo').innerText(), 'I9');
    await page.locator('#modalRegulatorio .modal-close').click();
    await page.locator('#regTabFazer').click();
    await page.locator('#regTabEmendas').click();
    assert.equal(await page.locator('#regFiltroTipo').inputValue(), '', 'trocar de aba limpa o tipo');
    const projetos = () => linhas.evaluateAll((els) => els.map((el) => el.querySelector('.reg-estudo-link').textContent).join(' '));
    assert.equal(await projetos(), 'I9 I3 I4 I2');
    assert.match(await linhaEmenda(0), /send Submissão inicial .*Submetida, em análise .*Subm\. 30\/11\/2026 .*Registrar a aprovação do CEP .*até 27\/01\/2027/);
    assert.match(await linhaEmenda(1), /Submeter ao CEP-UCS Abrir projeto\s*$/, 'sem prazo fora do coordenador em análise');
    assert.match(await linhaEmenda(1), /A submeter .*Anuência 03\/11\/2026 .*Submeter ao CEP-UCS/);
    assert.doesNotMatch(await linhaEmenda(2), /Aprov\./, 'datas iguais no coordenador não são aprovação');
    assert.match(await linhaEmenda(3), /Submetida, aguarda parecer .*Subm\. 11\/03\/2026 .*Arquivar o parecer do CEP-UCS/);
    assert.deepEqual(await estilo(linhas.first().locator('td[data-rotulo="Submissão"] .reg-a-submissao > .material-symbols-outlined'), ['width', 'height', 'backgroundColor', 'color']),
      ['30px', '30px', 'rgb(230, 244, 234)', 'rgb(19, 115, 51)']);
    assert.deepEqual(await linhas.first().locator('td').evaluateAll((els) => [...new Set(els.map((el) => window.getComputedStyle(el).verticalAlign))]), ['middle']);
    await foto('principal-submissoes');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'rolagem lateral em Submissões ' + width);
    await filtro(/Concluídas 4/).click();
    await page.locator('#regFiltroTipo').selectOption('inicial');
    assert.equal(await projetos(), 'I10 I1 I5');
    assert.match(await linhaEmenda(1), /Submetida ao CEP-UCS Subm\. 10\/03\/2026/);
    assert.match(await linhaEmenda(2), /Aprovada pelo CEP Subm\. 05\/01\/2026 · Aprov\. 06\/02\/2026/);
    await page.locator('#regBarraAcoes').getByRole('button', { name: 'Imprimir' }).click();
    assert.match(await page.evaluate(() => window.impressos.at(-1)), /Concluídas · Submissões iniciais · 3 submissões[^]*Aprovada pelo CEP/);
    await filtro(/Todas 9/).click();
    assert.match((await page.locator('#regLista').innerText()).replace(/\s+/g, ' '), /Aprovação não informada.*Submissão não informada/);
    await linhas.first().getByRole('button', { name: 'Abrir projeto', exact: true }).click();
    assert.equal(await page.locator('#regModalTitulo').innerText(), 'I9');
    await page.locator('#modalRegulatorio .modal-close').click();
    // Só concluídas: a aba abre vazia e diz onde estão.
    await carregar({ estudos: [], emendas: [vigente(1, '', '2026-02-01')] });
    await page.locator('#regTabFazer').click();
    await page.locator('#regTabEmendas').click();
    assert.match(await page.locator('#regLista').innerText(), /Há 1 registro fora deste filtro/);

    // Com 5 emendas recebidas pelo app, o cartão passa a mostrar o tempo da equipe.
    const recebidas = [2, 4, 6, 8, 90].map((dias, i) => emenda(20 + i, { recebidaEm: new Date(Date.UTC(2026, 2, 1) - dias * 86400000).toISOString().slice(0, 10) }));
    await page.evaluate(() => carregarRegulatorio());
    await responder(page, 'getRegulatorioPainel', Object.assign({}, dados, { emendas: recebidas }));
    assert.match((await cartao(3).textContent()), /emendas no IPS: 6 dias/);
    await page.evaluate(() => carregarRegulatorio());
    await responder(page, 'getRegulatorioPainel', painel({ projetos: [], estudos: [], cartas: [], relatorios: [], emendas: [], tarefas: [] }));
    assert.match((await page.locator('#regIndicadores').textContent()), /^0Projetos.*—Relatórios.*0Submissões em andamento.*—CEP: pacote inicialSem datas para calcular/);
    assert.deepEqual(erros, []);
    await page.close();
  }
});

test('Regulatório: SIV da Agenda como treinamento da submissão inicial, em segunda etapa', async () => {
  const pasta = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
  fs.mkdirSync(pasta, { recursive: true });
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  try {
    for (const width of [1280, 390]) {
      const { page, erros } = await abrir(browser, width);
      const linhas = page.locator('#regLista tbody tr');
      const texto = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ');
      const base = painel();
      const dados = painel({
        projetos: base.projetos.concat([{ id: 'P3', nome: 'GAMA', codigo: 'GAM-003', investigador: 'Dra. Fictícia', titulo: '', ativo: true, selecionado: true }]),
        estudos: [Object.assign({}, base.estudos[0], { dataAprovacao: '2026-01-20', dataTreinamento: '' }),
          Object.assign({}, base.estudos[0], { id: 'P2', caae: '', papel: 'coordenador', dataSubmissao: '2026-08-01', dataAprovacao: '2026-10-01', dataTreinamento: '', prazoRelatorio: { situacao: 'em_dia', prazo: '2027-04-30', dias: 140 } }),
          Object.assign({}, base.estudos[0], { id: 'P3', caae: '', papel: 'coordenador', dataSubmissao: '2026-08-01', dataAprovacao: '2026-10-01', dataTreinamento: '', prazoRelatorio: { situacao: 'em_dia', prazo: '2027-04-30', dias: 140 } })],
        emendas: [], tarefas: []
      });
      await page.evaluate(() => carregarRegulatorio());
      await responder(page, 'getRegulatorioPainel', dados);
      // O painel não espera a Agenda: a SIV é pedida depois, numa chamada própria.
      assert.ok(await page.evaluate(() => window.pending.some((p) => p.method === 'getProjetosSivDatas')));
      await page.locator('#regTabEmendas').click();
      await page.locator('#regFiltros').getByRole('button', { name: /Todas/ }).click();
      const linha = (nome) => linhas.filter({ hasText: nome });
      // Antes de a SIV chegar, nada é presumido.
      assert.doesNotMatch(await texto(linha('BETA')), /aguarda SIV|Treinada/);
      await responder(page, 'getProjetosSivDatas', {
        P1: { dataSiv: '02/06/2026', dataSivInicio: '01/06/2026', dataSivFim: '02/06/2026', primeiraSivInicio: '2026-02-03', primeiraSivFim: '2026-02-04', proximaSiv: '' },
        P2: { dataSiv: '', dataSivInicio: '', dataSivFim: '', primeiraSivInicio: '', primeiraSivFim: '', proximaSiv: '2026-12-15' },
        P3: { dataSiv: '20/09/2026', dataSivInicio: '20/09/2026', dataSivFim: '20/09/2026', primeiraSivInicio: '2026-09-20', primeiraSivFim: '2026-09-20', proximaSiv: '' }
      });
      assert.equal(await linha('ALFA').locator('td[data-rotulo="Vigente desde"] .reg-carta-enviada .material-symbols-outlined').innerText(), 'check_circle');
      assert.equal(await linha('BETA').locator('td[data-rotulo="Vigente desde"] .reg-carta-enviada').count(), 0, 'sem vigência, sem o ícone');
      assert.match(await texto(linha('ALFA')), /Treinada em 04\/02\/2026 \(SIV\) check_circle ?04\/02\/2026/);
      assert.match(await texto(linha('BETA')), /— SIV agendada para 15\/12\/2026/);
      assert.match(await texto(linha('GAMA')), /— warning ?Treinamento antes da aprovação: confira/);
      assert.equal(await page.locator('#regFiltros .active .proj-seg-count').innerText(), '3');
      await page.screenshot({ animations: 'disabled', path: path.join(pasta, 'regulatorio-siv-submissoes-' + width + '.png') });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'rolagem lateral ' + width);

      // Janela do projeto: a SIV na linha do tempo e na impressão; a ficha mostra a SIV como dica.
      await linha('ALFA').getByRole('button', { name: 'Abrir projeto', exact: true }).click();
      assert.match(await texto(page.locator('#regModalCorpo .reg-trilha')), /04\/02\/2026 SIV: equipe treinada/);
      await page.locator('#regModalTopo').getByRole('button', { name: 'Imprimir' }).click();
      assert.match(await page.evaluate(() => window.impressos.at(-1)), /04\/02\/2026<\/td><td>Marco<\/td><td><\/td><td>SIV: equipe treinada/);
      await page.locator('#regModalCorpo').getByRole('button', { name: 'Editar cadastro' }).click();
      assert.equal(await page.locator('#regTreinamentoFichaDica').innerText(), 'Em branco, vale a 1ª SIV concluída na Agenda. Encontrada: 04/02/2026.');
      await page.locator('#regTreinamentoFicha').fill('2026-02-10');
      await page.locator('#regPendenciaInicial').fill('2026-01-15');
      await page.locator('#regModalAcoes').getByRole('button', { name: 'Salvar cadastro' }).click();
      assert.deepEqual(await ultima(page, 'salvarRegulatorioEstudo').then((p) => [p.dataTreinamento, p.pendenciaInicialEm]), ['2026-02-10', '2026-01-15']);
      await responder(page, 'salvarRegulatorioEstudo', { ok: true, message: 'Ficha salva.' });
      // Salvar recarrega o painel e usa o cache da SIV, sem reler a Agenda; Atualizar relê.
      const chamadasSiv = () => page.evaluate(() => window.pending.filter((p) => p.method === 'getProjetosSivDatas').length);
      assert.equal(await chamadasSiv(), 1);
      await responder(page, 'getRegulatorioPainel', painel(Object.assign({}, dados, { estudos: [Object.assign({}, dados.estudos[0], { dataTreinamento: '2026-02-10' })].concat(dados.estudos.slice(1)) })));
      assert.equal(await chamadasSiv(), 1);
      assert.match(await texto(linha('ALFA')), /Treinada em 10\/02\/2026 \(cadastro\) check_circle ?10\/02\/2026/);
      await page.locator('#regRefresh').click();
      await responder(page, 'getRegulatorioPainel', dados);
      assert.equal(await chamadasSiv(), 2);
      assert.deepEqual(erros, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});

test('Regulatório: aba SUSARs, ciclo em assinatura concluído e atalho do Dashboard', async (t) => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  t.after(() => browser.close());
  const pasta = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
  fs.mkdirSync(pasta, { recursive: true });
  const base = painel();
  const ciclo = (id, competencia, situacao, extra) => Object.assign({ id, versao: '1', projetoId: 'P1', competencia, situacao, concluidoEm: '', observacoes: '' }, extra);
  const dados = painel({
    estudos: [Object.assign({}, base.estudos[0], { susarRegime: 'ata', susarPeriodicidade: '3', susarCanal: 'Investigator Space', susarObservacoes: '' }),
      { id: 'P2', versao: '1', papel: 'participante', apelidos: [], acompanhar: 'Sim', susarRegime: 'dispensado', susarPeriodicidade: '', susarCanal: '', susarObservacoes: 'Note to File do patrocinador',
        prazoRelatorio: { situacao: 'em_dia', prazo: '2027-04-30', dias: 144, origem: 'submissao', base: '2026-10-10' } }],
    susars: [ciclo('susar-ficticio-0001', '2026-08', 'concluido', { concluidoEm: '2026-09-03' }), ciclo('susar-ficticio-0002', '2026-11', 'assinatura', { observacoes: 'Na pasta para assinar' })],
    tarefas: base.tarefas.concat([{ tipo: 'susar', id: 'susar-ficticio-0002', projetoId: 'P1', titulo: 'Concluir a ata de SUSAR em assinatura', detalhe: 'Referência nov/2026 · Na pasta para assinar',
      prazo: '', dias: null, desde: '2026-11-01' }])
  });
  for (const width of [1280, 390]) {
    const { page, erros } = await abrir(browser, width);
    const foto = (nome) => page.screenshot({ animations: 'disabled', path: path.join(pasta, 'regulatorio-' + nome + '-' + width + '.png') });
    const modal = page.locator('#modalRegulatorio');
    await page.evaluate(() => carregarRegulatorio());
    await responder(page, 'getRegulatorioPainel', dados);
    // Cartão do módulo: o ciclo em assinatura. Relatório CEP atrasado (fixture) não muda a cor: a ata é independente dele.
    const cartao = page.locator('#regIndicadores .stat-card').nth(5);
    assert.deepEqual(await cartao.evaluate((el) => ['.stat-value', '.stat-label', '.proj-stat-sub'].map((s) => el.querySelector(s).textContent)),
      ['1', 'Atas SUSAR em aberto', '1 em assinatura']);
    assert.match(await cartao.getAttribute('class'), /stat-accent-teal/);
    // Para fazer: filtro SUSARs com a tarefa do ciclo.
    await page.locator('#regFiltros').getByRole('button', { name: /SUSARs/ }).click();
    assert.match(await page.locator('#regLista tbody tr').first().innerText(), /Concluir a ata de SUSAR em assinatura/);

    // Aba SUSARs pela navegação por setas, a partir de Submissões.
    await page.locator('#regTabEmendas').click();
    await page.locator('#regTabEmendas').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#regTabSusars').getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('#regPanel').getAttribute('aria-labelledby'), 'regTabSusars');
    assert.equal(await page.locator('#regFiltros [aria-pressed="true"]').textContent(), 'Em andamento 1');
    const linha = page.locator('#regLista tbody tr').first();
    assert.match(await linha.innerText(), /ALFA[^]*Investigator Space[^]*ago\/2026[^]*Concluído[^]*nov\/2026[^]*Em assinatura[^]*Na pasta para assinar/);
    // Sem cruzamento com o relatório parcial: sem coluna, aviso, destaque nem filtro dele.
    assert.doesNotMatch(await linha.innerText(), /relatório/i);
    assert.equal(await linha.getAttribute('class'), null);
    assert.doesNotMatch(await page.locator('#regLista thead').innerText(), /relatório/i);
    assert.doesNotMatch(await page.locator('#regFiltros').innerText(), /relatório CEP/);
    await page.locator('#regFiltros').getByRole('button', { name: /Dispensados/ }).click();
    assert.match(await page.locator('#regLista').innerText(), /BETA <b>[^]*Dispensado de ata \(Note to File\)[^]*Note to File do patrocinador/);
    await page.locator('#regFiltros').getByRole('button', { name: /Em andamento/ }).click();
    await foto('susars');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'rolagem lateral em SUSARs ' + width);
    // Impressão A4 paisagem com o ano e o filtro.
    await page.locator('#regBarraAcoes').getByRole('button', { name: 'Imprimir' }).click();
    const impresso = await page.evaluate(() => window.impressos.at(-1));
    assert.match(impresso, /Regulatório · SUSARs 2026/);
    assert.match(impresso, /Em andamento/);
    assert.match(impresso, /nov\/2026: Em assinatura/);
    assert.doesNotMatch(impresso, /Próximo relatório CEP|pendente para o relatório/);

    // Em assinatura → Concluído: hoje sugerido e o próximo ciclo previsto (trimestral).
    await linha.getByRole('button', { name: /nov\/2026/ }).click();
    assert.equal(await page.locator('#regModalTitulo').innerText(), 'Ata de SUSAR · nov/2026');
    assert.equal(await page.locator('#regSusarConcluido').isVisible(), false);
    await page.locator('#regSusarSituacao').selectOption('concluido');
    assert.equal(await page.locator('#regSusarConcluido').inputValue(), '2026-12-07');
    assert.equal(await page.locator('#regSusarProximoTexto').innerText(), 'Prever o próximo ciclo em fev/2027');
    await modal.getByRole('button', { name: 'Assinado, falta digitalizar' }).click();
    assert.equal(await page.locator('#regSusarObsCiclo').inputValue(), 'Assinado, falta digitalizar');
    await foto('susar-ciclo');
    await page.locator('#regModalAcoes').getByRole('button', { name: 'Salvar', exact: true }).click();
    const enviado = await ultima(page, 'salvarRegulatorioSusar');
    assert.deepEqual([enviado.id, enviado.versao, enviado.competencia, enviado.situacao, enviado.concluidoEm, enviado.observacoes],
      ['susar-ficticio-0002', '1', '2026-11', 'concluido', '2026-12-07', 'Assinado, falta digitalizar']);
    assert.match(enviado.proximoId, /^[A-Za-z0-9-]{16,64}$/);
    await responder(page, 'salvarRegulatorioSusar', { ok: true, message: 'Ciclo de nov/2026 atualizado. Próximo ciclo previsto em fev/2027.' });
    assert.equal(await modal.evaluate((el) => el.classList.contains('open')), false);
    assert.equal(await page.evaluate(() => window.snacks.at(-1)), 'Ciclo de nov/2026 atualizado. Próximo ciclo previsto em fev/2027.');
    const concluido = painel(Object.assign({}, dados, { tarefas: base.tarefas,
      susars: [dados.susars[0], Object.assign({}, dados.susars[1], { versao: '2', situacao: 'concluido', concluidoEm: '2026-12-07', observacoes: 'Assinado, falta digitalizar' }),
        ciclo('susar-ficticio-0003', '2027-02', 'previsto')] }));
    await responder(page, 'getRegulatorioPainel', concluido);
    assert.equal(await page.locator('#regTabSusars').getAttribute('aria-selected'), 'true');
    assert.match(await page.locator('#regLista tbody tr').first().innerText(), /nov\/2026[^]*Concluído/);
    assert.equal(await page.locator('#regIndicadores .stat-card').nth(5).locator('.stat-value').textContent(), '0');

    // Atalho do cartão do Dashboard (dashOpenRegulatorio → regAbrirIndicadorDashboard): abre a aba SUSARs.
    await page.locator('#regTabFazer').click();
    assert.equal(await page.evaluate(() => regAbrirIndicadorDashboard('susars')), true);
    assert.equal(await page.locator('#regTabSusars').getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('#regFiltros [aria-pressed="true"]').textContent(), 'Em andamento 1');
    // Com ciclo em aberto e o relatório atrasado, o atalho também abre em andamento: não há mais filtro de pendência do relatório.
    await page.evaluate((d) => { REG.dados = d; }, dados);
    await page.evaluate(() => regAbrirIndicadorDashboard('susars'));
    assert.equal(await page.locator('#regFiltros [aria-pressed="true"]').textContent(), 'Em andamento 1');
    assert.deepEqual(erros, []);
    await page.close();
  }
});

// 16/12/2026: a janela do ciclo grava os dados da ata e baixa o FG 170 do que ficou gravado.
test('Regulatório: ata FG 170 do ciclo de SUSAR, com SUSARs por mês, pendências e download', async (t) => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  t.after(() => browser.close());
  const pasta = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
  fs.mkdirSync(pasta, { recursive: true });
  const base = painel();
  const ciclo = (id, competencia, situacao, extra) => Object.assign({ id, versao: '1', projetoId: 'P1', competencia, situacao, concluidoEm: '', observacoes: '', contagens: {} }, extra);
  const anterior = ciclo('susar-ficticio-0001', '2026-08', 'concluido', { concluidoEm: '2026-09-03', ataEm: '2026-09-01', eagCentro: '2', investigador: 'Dra. Fictícia',
    participantes: 'Fictícia\nOutro Fictício', contagens: { '2026-06': 1, '2026-07': 0, '2026-08': 4 } });
  const dados = painel({
    estudos: [Object.assign({}, base.estudos[0], { susarRegime: 'ata', susarPeriodicidade: '3', susarCanal: 'Investigator Space', susarObservacoes: '' })],
    susars: [anterior, ciclo('susar-ficticio-0002', '2026-11', 'assinatura')],
    // Quem assina vem de Cadastros | Médicos; o gênero decide Dr./Dra.
    medicos: [{ id: 'MED-F1', nome: 'Fictícia', especialidade: 'Oncologia', genero: 'Feminino' }, { id: 'MED-F2', nome: 'Outro Fictício', especialidade: '', genero: 'Masculino' },
      { id: 'MED-F3', nome: 'Terceira Fictícia', especialidade: 'Cardiologia', genero: 'Feminino' }]
  });
  for (const width of [1280, 390]) {
    const { page, erros } = await abrir(browser, width);
    const modal = page.locator('#modalRegulatorio');
    await page.evaluate(() => carregarRegulatorio());
    await responder(page, 'getRegulatorioPainel', dados);
    await page.locator('#regTabSusars').click();
    const linha = page.locator('#regLista tbody tr').first();
    // O cartão do ciclo anterior mostra o total da contagem.
    assert.match(await linha.innerText(), /ago\/2026[^]*5 SUSARs em 3 meses/);
    await linha.getByRole('button', { name: /nov\/2026/ }).click();
    // Período sugerido: do mês seguinte ao fim da ata anterior (ago) ao mês anterior ao da ata (out). Investigador e participantes da ata anterior; EAG só como dica.
    const meses = async () => (await page.locator('#regSusarContagens label').allInnerTexts()).map((m) => m.trim());
    assert.deepEqual(await meses(), ['set/2026', 'out/2026']);
    assert.deepEqual([await page.locator('#regSusarDe').inputValue(), await page.locator('#regSusarAte').inputValue()], ['2026-09', '2026-10']);
    assert.equal(await page.locator('#regSusarDeDica').innerText(), 'Mês seguinte ao fim da ata de ago/2026.');
    const participantes = async () => (await page.locator('#regSusarParticipantes .reg-susar-participante-nome').allInnerTexts()).map((n) => n.trim());
    assert.equal(await page.locator('#regSusarInvestigador').inputValue(), 'MED-F1');
    assert.equal(await page.locator('#regSusarInvestigadorAutocompleteInput').inputValue(), 'Fictícia');
    assert.equal(await page.locator('#regSusarInvestigadorDica').innerText(), 'Sai na ata como Dra. Fictícia.');
    assert.deepEqual(await participantes(), ['Fictícia', 'Outro Fictício']);
    assert.equal(await page.locator('#regSusarEag').inputValue(), '');
    // O campo do mês não encosta na Observação; "Abrir projeto" fica no cabeçalho, não no rodapé.
    const folga = await page.evaluate(() => document.querySelector('label[for="regSusarObsCiclo"]').getBoundingClientRect().top - document.getElementById('regSusarMes').getBoundingClientRect().bottom);
    assert.ok(folga >= 12, 'espaço entre o mês e a Observação: ' + folga);
    assert.equal(await page.locator('#regModalTopo').getByRole('button', { name: 'Abrir projeto' }).count(), 1);
    assert.equal(await page.locator('#regModalAcoes').getByRole('button', { name: 'Abrir projeto' }).count(), 0);
    // Atalho da Observação: fica ativo enquanto o texto é o dele; a bandeja soma o período e avisa do último SUSAR.
    const atalho = modal.getByRole('button', { name: 'Na pasta para assinar' });
    await atalho.click();
    assert.equal(await atalho.getAttribute('aria-pressed'), 'true');
    await page.locator('#regSusarObsCiclo').fill('Outro texto');
    assert.equal(await atalho.getAttribute('aria-pressed'), 'false');
    await page.locator('#regSusarQtd_2026_09').fill('2');
    assert.match(await page.locator('#regSusarTotal').innerText(), /Total no período\s*2\s*Informe a data do último SUSAR\./);
    // Participante novo só do cadastro, pelo autocompletar (sem quem já está na lista); subir e remover reordenam.
    const adicionar = page.locator('#regSusarAddParticipanteAutocompleteInput');
    await adicionar.click();
    assert.deepEqual((await page.locator('#regSusarAddParticipanteAutocompleteList .ac-item-main').allInnerTexts()).map((n) => n.trim()), ['Terceira Fictícia']);
    await adicionar.fill('zé');
    assert.equal(await page.locator('#regSusarAddParticipanteAutocompleteList .ac-empty').innerText(), 'Nenhum médico encontrado no cadastro.');
    await adicionar.fill('terc');
    await page.locator('#regSusarAddParticipanteAutocompleteList .ac-item').first().click();
    assert.deepEqual(await participantes(), ['Fictícia', 'Outro Fictício', 'Terceira Fictícia']);
    assert.equal(await adicionar.inputValue(), '');
    await modal.getByRole('button', { name: 'Subir Terceira Fictícia na lista' }).click();
    await modal.getByRole('button', { name: 'Remover Outro Fictício' }).click();
    assert.deepEqual(await participantes(), ['Fictícia', 'Terceira Fictícia']);
    // Investigador trocado pelo autocompletar: o tratamento vem do gênero.
    await page.locator('#regSusarInvestigadorAutocompleteInput').fill('outro');
    await page.locator('#regSusarInvestigadorAutocompleteList .ac-item').first().click();
    assert.equal(await page.locator('#regSusarInvestigadorDica').innerText(), 'Sai na ata como Dr. Outro Fictício.');
    assert.equal(await page.locator('#regSusarEagDica').innerText(), 'Na ata de ago/2026: 2.');
    assert.equal(await modal.getByRole('group', { name: 'SUSARs recebidos por mês' }).count(), 1);
    // Faltando dados: nada é gravado.
    await page.locator('#regModalAcoes').getByRole('button', { name: 'Gerar FG 170' }).click();
    assert.match(await page.locator('#regModalStatus').innerText(), /Para gerar a ata, complete: data da ata, SUSARs por mês, EAGs no centro\.$/);
    assert.equal(await ultima(page, 'salvarRegulatorioSusar'), undefined);
    // Período ainda sugerido acompanha o mês da ata e mantém o que foi digitado nos meses que continuam.
    const mudar = async (sel, valor) => { await page.locator(sel).fill(valor); await page.locator(sel).dispatchEvent('change'); };
    await page.locator('#regSusarQtd_2026_10').fill('3');
    await mudar('#regSusarMes', '2026-12');
    assert.deepEqual(await meses(), ['set/2026', 'out/2026', 'nov/2026']);
    assert.equal(await page.locator('#regSusarQtd_2026_10').inputValue(), '3');
    // Período inválido: aviso no lugar das caixas.
    await mudar('#regSusarDe', '2026-12');
    assert.equal(await page.locator('#regSusarContagens').innerText(), 'O período começa depois de terminar.');
    await mudar('#regSusarDe', '2026-09');
    // Mexido à mão, o período não muda mais com o mês da ata.
    await mudar('#regSusarMes', '2026-11');
    assert.deepEqual(await meses(), ['set/2026', 'out/2026', 'nov/2026']);
    await page.locator('#regSusarQtd_2026_09').fill('0');
    await page.locator('#regSusarQtd_2026_11').fill('1');
    await page.locator('#regSusarAtaEm').fill('2026-12-01');
    await page.locator('#regSusarEag').fill('2');
    await page.locator('#regModalAcoes').getByRole('button', { name: 'Gerar FG 170' }).click();
    assert.match(await page.locator('#regModalStatus').innerText(), /Para gerar a ata, complete: data do último SUSAR\.$/);
    await page.locator('#regSusarUltimo').fill('2026-11-20');
    await page.locator('#regSusarComplemento').fill('Todos com acknowledgement.');
    await page.screenshot({ animations: 'disabled', path: path.join(pasta, 'regulatorio-susar-ata-' + width + '.png') });
    await page.locator('#regModalAcoes').getByRole('button', { name: 'Gerar FG 170' }).click();
    const enviado = await ultima(page, 'salvarRegulatorioSusar');
    assert.deepEqual([enviado.id, enviado.versao, enviado.ataEm, enviado.periodoDe, enviado.periodoAte, enviado.contagens, enviado.ultimoSusarEm, enviado.eagCentro, enviado.investigador, enviado.participantes, enviado.complemento],
      ['susar-ficticio-0002', '1', '2026-12-01', '2026-09', '2026-11', { '2026-09': '0', '2026-10': '3', '2026-11': '1' }, '2026-11-20', '2', 'Dr. Outro Fictício', 'Fictícia\nTerceira Fictícia', 'Todos com acknowledgement.']);
    assert.equal('relatoriosPatrocinador' in enviado, false, 'por mês não mexe na lista de relatórios');
    // Gravado: a janela fecha, a lista recarrega e a ata é pedida do que ficou gravado.
    await responder(page, 'salvarRegulatorioSusar', { ok: true, message: 'Ciclo de nov/2026 atualizado.' });
    assert.equal(await modal.evaluate((el) => el.classList.contains('open')), false);
    assert.equal(await page.evaluate(() => window.snacks.at(-1)), 'Ciclo de nov/2026 atualizado. Gerando a ata…');
    assert.deepEqual(await page.evaluate(() => window.pending.filter((p) => p.method === 'gerarRegulatorioSusarAta').map((p) => p.args)), [['susar-ficticio-0002']]);
    const baixado = page.waitForEvent('download');
    await responder(page, 'gerarRegulatorioSusarAta', { ok: true, fileName: 'IPS - FG 170 - ALFA_Dez26.pdf', mimeType: 'application/pdf', base64: 'UERG' });
    assert.equal((await baixado).suggestedFilename(), 'IPS - FG 170 - ALFA_Dez26.pdf');
    // Falha na geração depois de gravar: aviso na tela.
    await page.evaluate(() => regBaixarSemJanela('gerarRegulatorioSusarAta', 'susar-ficticio-0002'));
    await falhar(page, 'gerarRegulatorioSusarAta', 'Para gerar a ata, complete: participantes.');
    assert.equal(await page.evaluate(() => window.snacks.at(-1)), 'Para gerar a ata, complete: participantes.');

    // Quem só consulta: "Baixar FG 170" no ciclo completo, sem "Gerar FG 170"; campos desabilitados.
    const completo = Object.assign({}, dados.susars[1], { versao: '2', ataEm: '2026-12-01', contagens: { '2026-09': 0, '2026-10': 3, '2026-11': 1 }, ultimoSusarEm: '2026-11-20',
      eagCentro: '2', investigador: 'Dra. Fictícia', participantes: 'Fictícia' });
    await responder(page, 'getRegulatorioPainel', painel(Object.assign({}, dados, { podeEditar: false, susars: [anterior, completo] })));
    await page.locator('#regLista tbody tr').first().getByRole('button', { name: /nov\/2026/ }).click();
    assert.equal(await page.locator('#regModalAcoes').getByRole('button', { name: 'Gerar FG 170' }).count(), 0);
    assert.equal(await page.locator('#regSusarQtd_2026_10').isDisabled(), true);
    assert.equal(await page.locator('#regSusarQtd_2026_10').inputValue(), '3');
    // Sem a lista de médicos (só leitura): nomes como gravados, sem botões nem autocompletar.
    assert.equal(await page.locator('#regSusarInvestigador').inputValue(), 'Dra. Fictícia');
    assert.equal(await page.locator('#regSusarInvestigador').isDisabled(), true);
    assert.deepEqual(await participantes(), ['Fictícia']);
    assert.equal(await modal.locator('#regSusarParticipantes button').count(), 0);
    assert.equal(await page.locator('#regSusarAddParticipante').count(), 0);
    await page.locator('#regModalAcoes').getByRole('button', { name: 'Baixar FG 170' }).click();
    assert.deepEqual(await ultima(page, 'gerarRegulatorioSusarAta'), 'susar-ficticio-0002');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'rolagem lateral na ata ' + width);
    assert.deepEqual(erros, []);
    await page.close();
  }
});

// 17/12/2026: formato "Relatórios do patrocinador" nas regras do projeto; o ciclo lista os arquivos no lugar do período e da contagem.
test('Regulatório: ata FG 170 pelos relatórios do patrocinador', async (t) => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  t.after(() => browser.close());
  const pasta = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
  fs.mkdirSync(pasta, { recursive: true });
  const base = painel();
  const dados = painel({
    estudos: [Object.assign({}, base.estudos[0], { susarRegime: 'ata', susarPeriodicidade: '3', susarFormato: 'relatorios', susarCanal: 'E-mail / Servidor', susarObservacoes: '' })],
    susars: [{ id: 'susar-ficticio-0010', versao: '1', projetoId: 'P1', competencia: '2026-08', situacao: 'fazer', concluidoEm: '', observacoes: '', contagens: {},
      ataEm: '2026-08-03', eagCentro: '0', investigador: 'Dr. Fictício', participantes: 'Fictício', relatoriosPatrocinador: '' }],
    medicos: [{ id: 'MED-F1', nome: 'Fictício', especialidade: '', genero: 'Masculino' }]
  });
  for (const width of [1280, 390]) {
    const { page, erros } = await abrir(browser, width);
    const modal = page.locator('#modalRegulatorio');
    await page.evaluate(() => carregarRegulatorio());
    await responder(page, 'getRegulatorioPainel', dados);
    await page.locator('#regTabSusars').click();
    // Regras do projeto: o formato aparece com a periodicidade e é enviado na gravação.
    await page.locator('#regLista tbody tr').first().getByRole('button', { name: 'Configurar' }).click();
    assert.equal(await page.locator('#regSusarFormato').inputValue(), 'relatorios');
    await page.locator('#regSusarRegime').selectOption('dispensado');
    assert.equal(await page.locator('#regSusarFormato').isVisible(), false);
    await page.locator('#regSusarRegime').selectOption('ata');
    await page.locator('#regModalAcoes').getByRole('button', { name: 'Salvar' }).click();
    assert.equal((await ultima(page, 'salvarRegulatorioEstudo')).susarFormato, 'relatorios');
    await responder(page, 'salvarRegulatorioEstudo', { ok: true, message: 'Regras salvas.' });
    await responder(page, 'getRegulatorioPainel', dados);
    // Ciclo: lista de relatórios, sem período nem contagem; o último SUSAR é opcional.
    await page.locator('#regLista tbody tr').first().getByRole('button', { name: /ago\/2026/ }).click();
    assert.equal(await modal.locator('#regSusarContagens, #regSusarDe, #regSusarAte').count(), 0);
    await page.locator('#regModalAcoes').getByRole('button', { name: 'Gerar FG 170' }).click();
    assert.match(await page.locator('#regModalStatus').innerText(), /Para gerar a ata, complete: relatórios do patrocinador\.$/);
    await page.locator('#regSusarRelatorios').fill('PSLL_Tezspire17 Jun 2025-16 Dec 2025\nSAE Listing 02Oct2025 - 01Apr2026');
    await page.screenshot({ animations: 'disabled', path: path.join(pasta, 'regulatorio-susar-ata-relatorios-' + width + '.png') });
    await page.locator('#regModalAcoes').getByRole('button', { name: 'Gerar FG 170' }).click();
    const enviado = await ultima(page, 'salvarRegulatorioSusar');
    assert.equal(enviado.relatoriosPatrocinador, 'PSLL_Tezspire17 Jun 2025-16 Dec 2025\nSAE Listing 02Oct2025 - 01Apr2026');
    assert.deepEqual(['contagens', 'periodoDe', 'periodoAte'].filter((c) => c in enviado), [], 'por relatório não mexe no período nem na contagem');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'rolagem lateral ' + width);
    assert.deepEqual(erros, []);
    await page.close();
  }
});

test('Regulatório: grade de SUSARs com cartões por situação, slots silenciosos e faixas sem regime', async (t) => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  t.after(() => browser.close());
  const pasta = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
  fs.mkdirSync(pasta, { recursive: true });
  const base = painel();
  const projeto = (id, nome, codigo, extra) => Object.assign({ id, nome, codigo, investigador: '', titulo: '', ativo: true, selecionado: true }, extra);
  const ficha = (id, extra) => Object.assign({ id, versao: '1', papel: 'participante', apelidos: [], acompanhar: 'Sim', susarRegime: 'ata', susarPeriodicidade: '3', susarCanal: '', susarObservacoes: '',
    prazoRelatorio: { situacao: 'em_dia', prazo: '2027-04-30', dias: 144, origem: 'submissao', base: '2026-10-10' } }, extra);
  const ciclo = (id, projetoId, competencia, situacao, extra) => Object.assign({ id: 'susar-ficticio-' + id, versao: '1', projetoId, competencia, situacao, concluidoEm: '', observacoes: '' }, extra);
  const dados = painel({
    projetos: base.projetos.concat([projeto('P3', 'GAMA', 'GAM-03'), projeto('P3S', 'GAMA · SUB-1', 'SUB-1', { principalId: 'P3' }), projeto('P4', 'DELTA', 'DEL-04'), projeto('P5', 'EPSILON', 'EPS-05')]),
    estudos: [Object.assign({}, base.estudos[0], { susarRegime: 'ata', susarPeriodicidade: '3', susarCanal: 'Investigator Space', susarObservacoes: '' }),
      ficha('P2', { susarRegime: 'aguardando', susarObservacoes: 'Patrocinador ainda sem modelo' }), ficha('P3S'), ficha('P5', { susarRegime: 'encerrado' })],
    susars: [ciclo('0101', 'P1', '2026-02', 'concluido', { concluidoEm: '2026-03-05' }), ciclo('0102', 'P1', '2026-05', 'zero'), ciclo('0103', 'P1', '2026-08', 'conferir'),
      ciclo('0104', 'P1', '2026-11', 'assinatura', { observacoes: 'Na pasta para assinar' }), ciclo('0105', 'P1', '2026-12', 'previsto'),
      ciclo('0106', 'P3S', '2026-11', 'fazer'), ciclo('0107', 'P3S', '2027-02', 'previsto')]
  });
  for (const width of [1280, 390]) {
    const { page, erros } = await abrir(browser, width);
    await page.evaluate(() => carregarRegulatorio());
    await responder(page, 'getRegulatorioPainel', dados);
    await page.locator('#regTabSusars').click();
    await page.locator('#regFiltros').getByRole('button', { name: /^Todos/ }).click();
    const linha = (nome) => page.locator('#regLista tbody tr', { has: page.locator('td').first().getByText(nome, { exact: true }) });
    // Cartões: o tom acompanha a situação efetiva; previsto de dez/2026 (mês corrente) é cobrado como a fazer.
    const tons = await linha('ALFA').locator('.reg-susar-ciclo').evaluateAll((els) => els.map((el) => [el.querySelector('.reg-susar-mes').innerText.replace(/^\S+\s*/, ''), el.className.replace('reg-susar-ciclo ', '')]));
    assert.deepEqual(tons, [['fev/2026', 'reg-susar-ciclo-concluido'], ['mai/2026', 'reg-susar-ciclo-zero'], ['ago/2026', 'reg-susar-ciclo-conferir'],
      ['nov/2026', 'reg-susar-ciclo-assinatura'], ['dez/2026', 'reg-susar-ciclo-vencido']]);
    const fundo = (loc) => loc.evaluate((el) => window.getComputedStyle(el).backgroundColor);
    assert.equal(await fundo(linha('ALFA').getByRole('button', { name: /fev\/2026/ })), 'rgb(242, 250, 245)');
    assert.equal(await fundo(linha('ALFA').getByRole('button', { name: /nov\/2026/ })), 'rgb(242, 246, 255)');
    assert.equal(await fundo(linha('ALFA').getByRole('button', { name: /dez\/2026/ })), 'rgb(255, 249, 235)');
    assert.match(await linha('ALFA').getByRole('button', { name: /nov\/2026/ }).innerText(), /nov\/2026[^]*Em assinatura[^]*Na pasta para assinar/);
    // Mês e chip na mesma linha do cartão.
    const topo = await linha('ALFA').getByRole('button', { name: /fev\/2026/ }).evaluate((el) => {
      const mes = el.querySelector('.reg-susar-mes').getBoundingClientRect(), chip = el.querySelector('.chip').getBoundingClientRect();
      return Math.abs((mes.top + mes.bottom) / 2 - (chip.top + chip.bottom) / 2) < 6 && chip.left > mes.right;
    });
    assert.equal(topo, true, 'mês e chip lado a lado em ' + width);
    // Subestudo: a fazer em âmbar, previsto futuro (2027) fora do ano; o 1º trim. vazio é slot silencioso.
    const sub = page.locator('#regLista tbody tr.reg-filho');
    assert.match(await sub.locator('.reg-susar-ciclo').getAttribute('class'), /reg-susar-ciclo-fazer/);
    const slot = sub.locator('.reg-susar-novo').first();
    assert.equal(await sub.locator('.reg-susar-novo').count(), 3);
    assert.equal(await slot.evaluate((el) => [window.getComputedStyle(el).borderStyle, window.getComputedStyle(el).backgroundColor].join()), 'dashed,rgba(0, 0, 0, 0)');
    if (width === 1280) {
      await slot.hover();
      assert.equal(await fundo(slot), 'rgb(246, 249, 255)', 'o slot acende ao apontar');
      await page.mouse.move(0, 0);
    }
    // Grupo de subestudos e projeto não configurado: uma faixa, sem "+ Registrar"; encerrado em cartão interno.
    assert.equal(await linha('GAMA').locator('.reg-susar-faixa-grupo').innerText(), 'Por subestudo');
    assert.equal(await linha('DELTA').locator('.reg-susar-faixa-nao_configurado').innerText(), 'Regras de SUSAR ainda não definidas');
    for (const nome of ['GAMA', 'DELTA', 'EPSILON']) assert.equal(await linha(nome).locator('.reg-susar-novo').count(), 0, nome);
    assert.equal(await linha('DELTA').getByRole('button', { name: 'Configurar' }).count(), 1, 'Configurar só na coluna de ação');
    assert.match(await linha('EPSILON').locator('.reg-susar-faixa-encerrado').innerText(), /Não aplicável \/ finalizado/);
    assert.equal(await fundo(linha('EPSILON').locator('td.reg-susar-faixa')), await fundo(linha('EPSILON').locator('td').first()), 'a célula não é pintada de ponta a ponta');
    const aguardando = linha('BETA <b>').locator('.reg-susar-faixa-aguardando');
    assert.match(await aguardando.innerText(), /Aguardando modelo \/ 1º SUSAR[^]*Patrocinador ainda sem modelo[^]*\+ Registrar/);
    if (width === 1280) {
      // Trimestre corrente (dez/2026 → 4º) em destaque no cabeçalho, sem mudar o texto; divisória entre os trimestres.
      const ths = page.locator('#regLista thead th');
      assert.deepEqual(await ths.evaluateAll((els) => els.map((el) => el.classList.contains('reg-col-atual'))), [false, false, false, false, true, false]);
      assert.equal(await ths.nth(4).textContent(), '4º trim. (out–dez)');
      assert.equal(await fundo(ths.nth(4)), 'rgb(243, 247, 255)');
      assert.notEqual(await ths.nth(4).evaluate((el) => window.getComputedStyle(el).color), await ths.nth(3).evaluate((el) => window.getComputedStyle(el).color));
      assert.equal(await linha('ALFA').locator('td').nth(2).evaluate((el) => window.getComputedStyle(el).borderLeftStyle), 'solid');
      await page.locator('#regFiltroAno').selectOption('2027');
      assert.equal(await page.locator('#regLista thead th.reg-col-atual').count(), 0, 'outro ano: sem destaque');
      await page.locator('#regFiltroAno').selectOption('2026');
    }
    await page.screenshot({ animations: 'disabled', fullPage: true, path: path.join(pasta, 'regulatorio-susars-grade-' + width + '.png') });
    // A página rola dentro do conteúdo: a lista inteira em captura própria.
    await page.locator('#regLista').screenshot({ animations: 'disabled', path: path.join(pasta, 'regulatorio-susars-grade-lista-' + width + '.png') });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'rolagem lateral na grade de SUSARs ' + width);
    // Impressão: faixas em texto limpo.
    await page.locator('#regBarraAcoes').getByRole('button', { name: 'Imprimir' }).click();
    const impresso = await page.evaluate(() => window.impressos.at(-1));
    assert.match(impresso, /GAMA<\/td><td colspan="4"><span style="color:#5f6368">Por subestudo<\/span>/);
    assert.match(impresso, /DELTA<br>[^<]*<\/td><td colspan="4"><span style="color:#5f6368">Não configurado<\/span>|DELTA<\/td><td colspan="4"><span style="color:#5f6368">Não configurado<\/span>/);
    // Consulta: sem slots de registro.
    await page.evaluate(() => carregarRegulatorio());
    await responder(page, 'getRegulatorioPainel', painel(Object.assign({}, dados, { podeEditar: false })));
    assert.equal(await page.locator('#regLista .reg-susar-novo').count(), 0);
    assert.deepEqual(erros, []);
    await page.close();
  }
});

test('Regulatório: carta de relatório avulsa registra o relatório enviado com vínculo e data', async (t) => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  t.after(() => browser.close());
  const base = painel();
  const carta = (id, numero, data, assunto, extra) => Object.assign({}, base.cartas[0], { id, numero, data, assunto }, extra);
  const dados = painel({ cartas: base.cartas.concat([carta('carta-ficticia-0003', '305', '2026-11-01', 'Rel. Parcial', { origem: 'importada' }),
    carta('carta-ficticia-0004', '306', '2026-11-10', 'Relatório parcial', { enviadaEm: '2026-11-20' }), carta('carta-ficticia-0005', '307', '2026-05-30', 'Relatório parcial', { enviadaEm: '2026-05-30' })]) });
  const { page, erros } = await abrir(browser, 1280);
  const botao = (name) => page.locator('#modalRegulatorio').getByRole('button', { name, exact: true });
  await page.evaluate(() => carregarRegulatorio());
  await responder(page, 'getRegulatorioPainel', dados);

  // Carta de relatório sem relatório do projeto: aviso e atalho. Com relatório enviado na data dela, ou de emenda, nada.
  await page.evaluate(() => window.regAbrirCarta('carta-ficticia-0003'));
  assert.match(await page.locator('#regModalCorpo .reg-carta-relatorio').innerText(), /sem relatório registrado no projeto[^]*não atualiza o prazo de relatórios/);
  for (const id of ['carta-ficticia-0005', 'carta-ficticia-0001']) {
    await page.evaluate((cid) => window.regAbrirCarta(cid), id);
    assert.equal(await page.locator('#regModalCorpo .reg-carta-relatorio').count(), 0, id);
  }
  await page.evaluate(() => window.regAbrirCarta('carta-ficticia-0003'));
  await botao('Registrar como relatório enviado').click();
  assert.equal(await page.locator('#regModalTitulo').innerText(), 'Relatório já enviado');
  assert.equal(await page.locator('#regCartaRelatorio').inputValue(), 'carta-ficticia-0003');
  // Só as cartas livres do projeto, as de relatório primeiro; a 307 já tem relatório na data dela, mas não vínculo, então aparece.
  assert.deepEqual(await page.locator('#regCartaRelatorio option').evaluateAll((os) => os.map((o) => o.value)),
    ['', 'carta-ficticia-0003', 'carta-ficticia-0004', 'carta-ficticia-0005', 'carta-ficticia-0001']);
  assert.equal(await page.locator('#regEnviada').inputValue(), '');
  await page.locator('#regCartaRelatorio').selectOption('carta-ficticia-0004');
  assert.equal(await page.locator('#regEnviada').inputValue(), '2026-11-20', 'carta já enviada preenche a data');
  await page.locator('#regCartaRelatorio').selectOption('carta-ficticia-0003');
  await page.locator('#regEnviada').fill('2026-11-05');
  await botao('Registrar relatório').click();
  const enviado = await ultima(page, 'registrarRegulatorioRelatorioAnterior');
  assert.deepEqual([enviado.projetoId, enviado.tipo, enviado.enviadoEm, enviado.cartaId], ['P1', 'parcial', '2026-11-05', 'carta-ficticia-0003']);
  await responder(page, 'registrarRegulatorioRelatorioAnterior', { ok: true, message: 'Relatório de 05/11/2026 registrado com a carta IPS/Reg. 305/2026.' });
  await responder(page, 'getRegulatorioPainel', dados);

  // Envio preenchido na própria carta: ao salvar, abre o relatório já com a carta e a data.
  await page.evaluate(() => window.regAbrirCarta('carta-ficticia-0003'));
  await page.locator('#regEnviada').fill('2026-11-06');
  await botao('Salvar').click();
  assert.equal((await ultima(page, 'salvarRegulatorioCarta')).enviadaEm, '2026-11-06');
  await responder(page, 'salvarRegulatorioCarta', { ok: true, id: 'carta-ficticia-0003', numero: '305', ano: '2026', message: 'Carta IPS/Reg. 305/2026 atualizada.' });
  assert.equal(await page.evaluate(() => window.snacks.at(-1)), 'Carta IPS/Reg. 305/2026 atualizada.');
  assert.equal(await page.locator('#regModalTitulo').innerText(), 'Relatório já enviado');
  assert.match(await page.locator('#regModalCorpo').innerText(), /Carta salva\. Registre também o relatório enviado/);
  assert.deepEqual([await page.locator('#regCartaRelatorio').inputValue(), await page.locator('#regEnviada').inputValue()], ['carta-ficticia-0003', '2026-11-06']);
  await responder(page, 'getRegulatorioPainel', dados);
  assert.equal(await page.locator('#regModalTitulo').innerText(), 'Relatório já enviado', 'a recarga não fecha a janela');

  // Carta de emenda já submetida no projeto na data do envio: salva e fecha, como antes.
  await page.evaluate(() => window.regAbrirCarta('carta-ficticia-0001'));
  await page.locator('#regEnviada').fill('2026-12-04');
  await botao('Salvar').click();
  await responder(page, 'salvarRegulatorioCarta', { ok: true, id: 'carta-ficticia-0001', numero: '310', ano: '2026', message: 'Carta IPS/Reg. 310/2026 atualizada.' });
  assert.equal(await page.locator('#modalRegulatorio').evaluate((el) => el.classList.contains('open')), false);
  assert.deepEqual(erros, []);
  await page.close();
});

test('Regulatório: carta de relatório abre o relatório enviado pelo botão Ver relatório', async (t) => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  t.after(() => browser.close());
  const base = painel();
  const dados = painel({ cartas: base.cartas.concat([Object.assign({}, base.cartas[0], { id: 'carta-ficticia-0009', numero: '321', data: '2026-12-07', assunto: 'Rel. Parcial', enviadaEm: '2026-12-14' })]),
    relatorios: base.relatorios.concat([Object.assign({}, base.relatorios[0], { id: 'rel-ficticio-0002', enviadoEm: '2026-12-14', cartaId: 'carta-ficticia-0009' })]) });
  const { page, erros } = await abrir(browser, 1280);
  const botao = (name) => page.locator('#modalRegulatorio').getByRole('button', { name, exact: true });
  await page.evaluate(() => carregarRegulatorio());
  await responder(page, 'getRegulatorioPainel', dados);

  // Carta avulsa não tem o botão; a de relatório trava data e envio e leva ao relatório.
  await page.evaluate(() => window.regAbrirCarta('carta-ficticia-0001'));
  assert.equal(await botao('Ver relatório').count(), 0);
  await page.evaluate(() => window.regAbrirCarta('carta-ficticia-0009'));
  assert.deepEqual([await page.locator('#regData').isDisabled(), await page.locator('#regEnviada').isDisabled()], [true, true]);
  assert.match(await page.locator('#regModalCorpo').innerText(), /Os números estão em "Ver relatório"/);
  await botao('Ver relatório').click();
  assert.equal(await page.locator('#regModalTitulo').innerText(), 'Relatório parcial');
  assert.match(await page.locator('#regModalSub').innerText(), /carta IPS\/Reg\. 321\/2026 · enviado em 14\/12\/2026/);
  assert.equal(await page.locator('#regModalCorpo table.reg-totais').count(), 1, 'mostra os números enviados');
  assert.equal(await botao('Registrar errata').count(), 1);
  assert.deepEqual(erros, []);
  await page.close();
});

test('Regulatório: carta de emenda sem emenda registra a emenda com carta e submissão', async (t) => {
  const pasta = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  t.after(() => browser.close());
  const base = painel();
  const carta = (id, numero, data, assunto, extra) => Object.assign({}, base.cartas[0], { id, numero, data, assunto }, extra);
  const dados = painel({ cartas: base.cartas.concat([carta('carta-ficticia-0006', '325', '2026-12-01', 'Submissão de emenda (Celestial)', { enviadaEm: '2026-12-03' }),
    carta('carta-ficticia-0007', '326', '2026-12-02', 'Carta Submissão Emenda 3'), carta('carta-ficticia-0008', '327', '2026-12-02', 'Emenda 2', { enviadaEm: '2026-12-04' })]) });
  const { page, erros } = await abrir(browser, 1280);
  const botao = (name) => page.locator('#modalRegulatorio').getByRole('button', { name, exact: true });
  await page.evaluate(() => carregarRegulatorio());
  await responder(page, 'getRegulatorioPainel', dados);

  // Carta de emenda sem emenda: aviso e atalho. Com emenda do projeto submetida no dia do envio, ou de relatório, nada.
  await page.evaluate(() => window.regAbrirCarta('carta-ficticia-0006'));
  assert.match(await page.locator('#regModalCorpo .reg-carta-emenda').innerText(), /sem emenda registrada no projeto[^]*não leva a emenda à aba Submissões/);
  assert.equal(await page.locator('#regModalCorpo .reg-carta-relatorio').count(), 0);
  await page.evaluate(() => window.regAbrirCarta('carta-ficticia-0008'));
  assert.equal(await page.locator('#regModalCorpo .reg-carta-emenda').count(), 0, 'Emenda 2 já submetida em 04/12');
  await page.evaluate(() => window.regAbrirCarta('carta-ficticia-0006'));
  await botao('Registrar como emenda').click();
  assert.equal(await page.locator('#regModalTitulo').innerText(), 'Emenda da carta IPS/Reg. 325/2026');
  assert.deepEqual([await page.locator('#regProjeto').inputValue(), await page.locator('#regSubmetida').inputValue(), await page.locator('#regCarta').inputValue()],
    ['P1', '2026-12-03', 'carta-ficticia-0006']);
  assert.deepEqual([await page.locator('#regProjetoAutocompleteInput').isDisabled(), await page.locator('#regCarta').isDisabled()], [true, true]);
  assert.equal(await page.locator('#regProjetoAutocompleteInput').inputValue(), 'ALFA');
  assert.equal(await page.locator('#regAprovadaCep').count(), 1, 'centro participante pede a aprovação do CEP responsável');
  assert.equal(await page.locator('#regManifTipo').count(), 0);
  await page.locator('#regTitulo').fill('Emenda 4, protocolo v5.0');
  await page.locator('#regRecebida').fill('2026-11-01');
  await page.locator('#regTreinamento').fill('2026-11-20');
  await page.locator('#regAprovadaCep').fill('2026-11-15');
  // Asterisco acompanha a submissão; "Não se aplica" limpa e trava a data do treinamento.
  const exigidos = () => page.evaluate(() => ['regTreinamento', 'regAprovadaCep'].map((id) => { const el = document.getElementById(id); return !!el.closest('.field').querySelector('.required-star') && el.getAttribute('aria-required') === 'true'; }));
  assert.deepEqual(await exigidos(), [true, true]);
  await page.locator('#regSubmetida').fill('');
  assert.deepEqual(await exigidos(), [false, false]);
  await page.locator('#regSubmetida').fill('2026-12-03');
  await page.locator('#regTreinamentoNa').check();
  assert.deepEqual(await exigidos(), [false, true]);
  assert.deepEqual([await page.locator('#regTreinamento').inputValue(), await page.locator('#regTreinamento').isDisabled()], ['', true]);
  await page.screenshot({ animations: 'disabled', path: path.join(pasta, 'regulatorio-emenda-sem-treinamento-1280.png') });
  await botao('Registrar emenda').click();
  const enviada = await ultima(page, 'salvarRegulatorioEmenda');
  assert.deepEqual([enviada.treinamentoEm, enviada.treinamentoNa], ['', 'Sim']);
  assert.deepEqual([enviada.projetoId, enviada.titulo, enviada.submetidaEm, enviada.cartaId, enviada.aprovadaCepEm, enviada.versao],
    ['P1', 'Emenda 4, protocolo v5.0', '2026-12-03', 'carta-ficticia-0006', '2026-11-15', '']);
  await responder(page, 'salvarRegulatorioEmenda', { ok: true, id: enviada.id, message: 'Emenda salva.' });
  assert.equal(await page.locator('#modalRegulatorio').evaluate((el) => el.classList.contains('open')), false);
  await responder(page, 'getRegulatorioPainel', dados);

  // Envio preenchido na própria carta: ao salvar, abre a emenda já com a carta e a data.
  await page.evaluate(() => window.regAbrirCarta('carta-ficticia-0007'));
  await page.locator('#regEnviada').fill('2026-12-05');
  await botao('Salvar').click();
  await responder(page, 'salvarRegulatorioCarta', { ok: true, id: 'carta-ficticia-0007', numero: '326', ano: '2026', message: 'Carta IPS/Reg. 326/2026 atualizada.' });
  assert.equal(await page.locator('#regModalTitulo').innerText(), 'Emenda da carta IPS/Reg. 326/2026');
  assert.match(await page.locator('#regModalCorpo').innerText(), /Carta salva\. Registre também a emenda/);
  assert.equal(await page.locator('#regSubmetida').inputValue(), '2026-12-05');
  await page.screenshot({ animations: 'disabled', path: path.join(pasta, 'regulatorio-emenda-da-carta-1280.png') });
  await responder(page, 'getRegulatorioPainel', dados);
  assert.equal(await page.locator('#regModalTitulo').innerText(), 'Emenda da carta IPS/Reg. 326/2026', 'a recarga não fecha a janela');

  // Só consulta: sem o atalho.
  await page.evaluate(() => window.fecharOverlay('modalRegulatorio'));
  await page.evaluate(() => carregarRegulatorio());
  await responder(page, 'getRegulatorioPainel', Object.assign({}, dados, { podeEditar: false }));
  await page.evaluate(() => window.regAbrirCarta('carta-ficticia-0006'));
  assert.equal(await page.locator('#regModalCorpo .reg-carta-emenda').count(), 0);
  await page.evaluate(() => window.regAbrirEmenda('emenda-ficticia-01'));
  assert.deepEqual([await page.locator('#regTreinamento').isDisabled(), await page.locator('#regTreinamentoNa').isDisabled()], [true, true]);
  assert.deepEqual(erros, []);
  await page.close();
});

test('Regulatório: Currículos e GCP com cartão, filtros, janela, Para fazer, impressão, e atalho de Médicos', async (t) => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  t.after(() => browser.close());
  const pasta = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
  fs.mkdirSync(pasta, { recursive: true });
  const doc = (estado, data, vencimento, dias) => Object.assign({ estado, data: data || '' }, vencimento ? { vencimento, dias } : {});
  const prof = (id, extra) => Object.assign({ id, versao: '1', categoria: 'equipe', medicoId: '', userEmail: '', nome: '', email: '', emailGcp: '', acompanhar: 'Sim', cvSituacao: 'data', cvData: '',
    gcpSituacao: 'data', gcpData: '', observacoes: '', origem: 'app', especialidade: '', cremers: '', ativo: true, pendencia: false, dias: null }, extra);
  const dados = painel({
    medicos: [{ id: 'MED-1', nome: 'Dra. Ana Fictícia', especialidade: 'Cardiologia', cremers: '12345', email: 'ana@example.invalid' },
      { id: 'MED-2', nome: 'Dr. Bruno Fictício', especialidade: 'Oncologia', cremers: '', email: 'bruno@example.invalid' }],
    usuarios: [{ email: 'beta@example.invalid', nome: 'Pessoa Beta', ativo: true }, { email: 'nova@example.invalid', nome: 'Pessoa Nova', ativo: true }],
    especialidades: ['Cardiologia', 'Oncologia', 'Pesquisa Clínica'],
    equipe: [
      prof('gcp-ficticio-01', { nome: 'Pessoa Alfa', email: 'alfa@example.invalid', cvData: '2025-11-01', gcpData: '2026-09-09', pendencia: true, dias: -36,
        cv: doc('vencido', '2025-11-01', '2026-11-01', -36), gcp: doc('em_dia', '2026-09-09', '2027-09-09', 276) }),
      prof('gcp-ficticio-02', { categoria: 'medico', medicoId: 'MED-1', nome: 'Dra. Ana Fictícia', email: 'ana@example.invalid', especialidade: 'Cardiologia', cremers: '12345',
        cvSituacao: 'assinatura', cvData: '2025-12-20', gcpData: '2026-01-07', observacoes: 'Na pasta para assinar', pendencia: true, dias: 31,
        cv: doc('assinatura', '2025-12-20'), gcp: doc('proximo', '2026-01-07', '2027-01-07', 31) }),
      prof('gcp-ficticio-03', { nome: 'Pessoa Beta', userEmail: 'beta@example.invalid', email: 'beta@example.invalid', emailGcp: 'conta-gcp@example.invalid', cvData: '2026-09-09', gcpData: '2026-09-09',
        cv: doc('em_dia', '2026-09-09', '2027-09-09', 276), gcp: doc('em_dia', '2026-09-09', '2027-09-09', 276) }),
      prof('gcp-ficticio-04', { nome: 'Pessoa Gama <i>', acompanhar: 'Nao', ativo: false, cvSituacao: 'pendente', gcpSituacao: 'nao_aplicavel',
        cv: doc('pendente'), gcp: doc('nao_aplicavel') })
    ],
    tarefas: painel().tarefas.concat([
      { tipo: 'gcp', id: 'gcp-ficticio-01', projetoId: '', titulo: 'Renovar CV assinado', detalhe: 'CV venceu em 01/11/2026', prazo: '2026-11-01', dias: -36, desde: '' },
      { tipo: 'gcp', id: 'gcp-ficticio-02', projetoId: '', titulo: 'Colher assinatura do CV e renovar GCP E6(R3)', detalhe: 'Na pasta para assinar', prazo: '2027-01-07', dias: 31, desde: '' }])
  });
  for (const width of [1280, 390]) {
    const { page, erros } = await abrir(browser, width);
    const foto = (nome) => page.screenshot({ animations: 'disabled', path: path.join(pasta, 'regulatorio-' + nome + '-' + width + '.png') });
    const semRolagemLateral = async (onde) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'rolagem lateral em ' + onde + ' ' + width);
    const botao = (name) => page.locator('#page-regulatorio, #modalRegulatorio').getByRole('button', { name, exact: true });
    const filtro = (nome) => page.locator('#regFiltros').getByRole('button', { name: nome });
    const linhas = page.locator('#regLista tbody tr');
    const modal = page.locator('#modalRegulatorio');
    await page.evaluate(() => { window.getCurrentPage = () => 'regulatorio'; carregarRegulatorio(); });
    await responder(page, 'getRegulatorioPainel', dados);

    // 7º cartão: ativos com pendência, vermelho com vencido; abre a aba já em "Com pendência".
    const cartao = page.locator('#regIndicadores .stat-card').nth(6);
    assert.deepEqual(await cartao.evaluate((el) => ['.stat-value', '.stat-label', '.proj-stat-sub'].map((sel) => el.querySelector(sel).textContent)),
      ['2', 'Currículos e GCP', '1 vencido · 1 próximo · 1 em assinatura']);
    assert.match(await cartao.getAttribute('class'), /stat-accent-red/);
    const caixas = await page.locator('#regIndicadores .stat-card').evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => [Math.round(r.top), Math.round(r.width)]));
    const ultimaLinha = caixas.filter((c) => c[0] === caixas[6][0]);
    if (ultimaLinha.length === 1 && width > 700) assert.fail('cartão órfão na última linha em ' + width);
    await semRolagemLateral('cartões');

    // Para fazer: filtro próprio, uma tarefa por profissional e coluna Projeto / Profissional.
    await filtro(/Currículos e GCP/).click();
    assert.equal(await linhas.count(), 2);
    assert.match(await page.locator('#regLista thead').innerText(), /Projeto \/ Profissional/i);
    assert.match(await linhas.first().innerText(), /Atrasado 36 dias[^]*Pessoa Alfa[^]*Equipe IPS[^]*Renovar CV assinado/);
    assert.match(await linhas.nth(1).innerText(), /Dra\. Ana Fictícia[^]*Colher assinatura do CV/);
    // Pílula neutra vazada da categoria, como em Currículos e GCP; embaixo, CREMERS e e-mail, sem repetir a categoria.
    const celula = (n) => linhas.nth(n).locator('td[data-rotulo="Projeto / Profissional"]');
    assert.deepEqual(await celula(0).locator('.chip').evaluate((el) => [el.className, el.textContent]), ['chip reg-chip-contorno', 'Equipe IPS']);
    assert.equal(await celula(0).locator('.reg-sub').innerText(), 'alfa@example.invalid');
    assert.deepEqual(await celula(1).locator('.chip').evaluate((el) => [el.className, el.textContent]), ['chip reg-chip-contorno', 'Cardiologia']);
    assert.equal(await celula(1).locator('.reg-sub').innerText(), 'CREMERS 12345 · ana@example.invalid');
    for (const n of [0, 1]) assert.deepEqual(await estiloContorno(celula(n).locator('.chip')), ['rgba(0, 0, 0, 0)', '1px', 'solid', 'rgb(213, 220, 235)', 'rgb(95, 107, 124)', '500']);
    assert.deepEqual(await linhas.first().locator('.reg-assunto > .material-symbols-outlined').evaluate((el) => { const s = window.getComputedStyle(el); return [s.width, s.height, s.backgroundColor, s.color]; }),
      ['30px', '30px', 'rgb(224, 242, 241)', 'rgb(0, 121, 107)']);
    // A busca segue pelo contexto em texto (Médico · Cardiologia), e a impressão também.
    await page.locator('#regBusca').fill('medico · cardiologia');
    assert.equal(await linhas.count(), 1);
    await page.locator('#regBarraAcoes').getByRole('button', { name: 'Imprimir' }).click();
    assert.match(await page.evaluate(() => window.impressos.at(-1)), /Dra\. Ana Fictícia[^]*Médico · Cardiologia/);
    await page.locator('#regBusca').fill('');
    assert.equal(await linhas.count(), 2);
    await semRolagemLateral('Para fazer com profissionais');
    await foto('gcp-fazer');

    await cartao.click();
    assert.equal(await page.locator('#regTabGcp').getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('#regFiltros [aria-pressed="true"]').textContent(), 'Com pendência 2');
    assert.equal(await linhas.count(), 2);
    // Cartão do documento em duas linhas: situação e chip; embaixo, a data de origem.
    assert.match(await linhas.first().innerText(), /Pessoa Alfa[^]*Equipe IPS[^]*Venceu em 01\/11\/2026\s*Atrasado 36 dias\s*Assinado em 01\/11\/2025/);
    assert.match(await linhas.first().getAttribute('class'), /reg-linha-vencida/);
    assert.match(await linhas.nth(1).innerText(), /Dra\. Ana Fictícia[^]*Cardiologia[^]*Em assinatura[^]*Último assinado em 20\/12\/2025[^]*Vence 07\/01\/2027/);

    // Filtros com contagem, categoria e busca (inclusive pela conta GCP).
    assert.deepEqual(await page.locator('#regFiltros button').evaluateAll((els) => els.map((el) => el.textContent.replace(/\s+/g, ' ').trim())),
      ['Ativos 3', 'Com pendência 2', 'Em assinatura 1', 'Inativos 1', 'Todos 4']);
    await filtro(/^Inativos/).click();
    assert.match(await linhas.first().innerText(), /Pessoa Gama <i>[^]*Inativo[^]*Sem CV assinado[^]*Não aplicável/);
    assert.match(await linhas.first().getAttribute('class'), /reg-gcp-inativo/);
    await filtro(/^Todos/).click();
    await page.locator('#regFiltroTipo').selectOption('medico');
    assert.equal(await linhas.count(), 1);
    await page.locator('#regFiltroTipo').selectOption('');
    await page.locator('#regBusca').fill('conta-gcp');
    await page.waitForFunction(() => document.querySelectorAll('#regLista tbody tr').length === 1);
    assert.match(await linhas.first().innerText(), /Pessoa Beta[^]*Conta GCP: conta-gcp@example\.invalid/);
    await page.locator('#regBusca').fill('');
    await page.waitForFunction(() => document.querySelectorAll('#regLista tbody tr').length === 4);
    assert.deepEqual(await page.locator('#regBarraAcoes button').evaluateAll((els) => els.map((el) => el.lastChild.textContent)), ['Imprimir', 'Novo profissional']);
    await foto('gcp');
    await semRolagemLateral('Currículos e GCP');
    // Pílula neutra vazada da categoria; os chips de situação (Inativo) seguem preenchidos.
    const pilulas = page.locator('#regLista .reg-prof-texto > .chip.reg-chip-contorno');
    assert.equal(await pilulas.count(), await linhas.count());
    assert.deepEqual(await estiloContorno(pilulas.first()), ['rgba(0, 0, 0, 0)', '1px', 'solid', 'rgb(213, 220, 235)', 'rgb(95, 107, 124)', '500']);
    assert.deepEqual(await page.locator('#regLista .reg-prof-texto > .chip:not(.reg-chip-contorno)').evaluateAll((els) => els.map((el) => [el.className, el.textContent])), [['chip chip-gray', 'Inativo']]);
    // Medalhão como o tipo em Cartas; botão de ação centrado na linha; observação na grade.
    assert.deepEqual(await page.locator('#regLista .reg-prof-avatar').first().evaluate((el) => { const s = window.getComputedStyle(el); return [s.width, s.height, s.borderRadius]; }), ['30px', '30px', '8px']);
    assert.equal(await page.locator('#regLista td.reg-col-acao').first().evaluate((el) => window.getComputedStyle(el).verticalAlign), 'middle');
    assert.match(await page.locator('#regLista tbody tr', { hasText: 'Dra. Ana Fictícia' }).locator('td[data-rotulo="Profissional"]').innerText(), /Na pasta para assinar/);
    // Cartão do documento é botão: abre o profissional.
    const docAlfa = page.locator('#regLista').getByRole('button', { name: /^CV assinado de Pessoa Alfa: Atrasado 36 dias, Venceu em 01\/11\/2026, Assinado em 01\/11\/2025\. Abrir o profissional$/ });
    const topo = await docAlfa.evaluate((el) => { const t = el.querySelector('.reg-doc-topo'), c = t.querySelector('.chip').getBoundingClientRect(), p = t.querySelector('strong').getBoundingClientRect(); return [Math.abs(c.top + c.height / 2 - (p.top + p.height / 2)) < 4, c.left > p.right]; });
    assert.deepEqual(topo, [true, true], 'situação e chip na mesma linha, chip à direita');
    await docAlfa.click();
    assert.equal(await page.locator('#regModalTitulo').innerText(), 'Pessoa Alfa');
    await page.locator('#modalRegulatorio .modal-close').click();
    if (width === 1280) {
      // 1440px com o menu lateral (230px) ≈ 1210px de área: barra em uma linha em todas as abas.
      await page.setViewportSize({ width: 1210, height: 900 });
      for (const aba of ['#regTabFazer', '#regTabEstudos', '#regTabCartas', '#regTabEmendas', '#regTabSusars', '#regTabGcp', '#regTabTermos']) {
        await page.locator(aba).click();
        const topos = await page.locator('#regBarra > :is(.proj-seg, .search-wrap, .reg-barra-selects:not(:empty), .reg-barra-acoes:not(:empty)), #regBarraAcoes > *')
          .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2)));
        assert.ok(Math.max(...topos) - Math.min(...topos) <= 3, 'barra quebrou em ' + aba + ' a 1210px: ' + topos);
      }
      // O laço termina em Termos de sigilo, que não imprime: volta a Currículos e GCP.
      await page.locator('#regTabGcp').click();
      // 4 + 3 entre 701 e 1279px: divisória sob a 1ª linha e sem borda à direita na borda externa.
      await page.setViewportSize({ width: 1024, height: 900 });
      const bordas = await page.locator('#regIndicadores > .stat-card').evaluateAll((els) => els.map((el) => [window.getComputedStyle(el).borderBottomWidth, window.getComputedStyle(el).borderRightWidth]));
      assert.deepEqual(bordas, [['1px', '1px'], ['1px', '1px'], ['1px', '1px'], ['1px', '0px'], ['0px', '1px'], ['0px', '1px'], ['0px', '0px']]);
      await semRolagemLateral('Currículos e GCP a 1024px');
      await page.screenshot({ animations: 'disabled', path: path.join(pasta, 'regulatorio-gcp-1024.png') });
      await page.setViewportSize({ width: 1280, height: 900 });
      await filtro(/^Todos/).click();
    } else {
      assert.deepEqual(await page.locator('#regIndicadores > .stat-card').last().evaluate((el) => [window.getComputedStyle(el).gridColumnStart, window.getComputedStyle(el).borderRightWidth]), ['span 2', '0px']);
    }

    // Impressão do recorte exibido.
    await botao('Imprimir').click();
    const impresso = await page.evaluate(() => window.impressos.at(-1));
    assert.match(impresso, /Currículos e GCP E6\(R3\)[^]*Todos · 4 profissionais/);
    assert.match(impresso, /Pessoa Gama &lt;i&gt; \(inativo\)/);

    // Novo profissional: médico criado junto em Cadastro | Médicos.
    await botao('Novo profissional').click();
    assert.equal(await page.locator('#regModalTitulo').innerText(), 'Novo profissional');
    assert.equal(await page.locator('#regGcpBlocoMedico').isHidden(), true);
    await botao('Registrar').click();
    assert.match(await page.locator('#modalRegulatorio').innerText(), /Selecione a categoria/);
    await page.locator('#regGcpCategoria').selectOption('medico');
    assert.equal(await page.locator('#regGcpBlocoEquipe').isHidden(), true);
    assert.equal((await page.locator('#regModalStatus').innerText()).trim(), '', 'aviso da categoria sai ao escolhê-la');
    assert.deepEqual(await page.locator('#regGcpMedico option').evaluateAll((els) => els.map((el) => el.value)), ['', '__novo', 'MED-2'], 'médico já controlado fica fora da lista');
    await page.locator('#regGcpMedico').selectOption('__novo');
    await page.locator('#regGcpNovoNome').fill('Dra. Nova Fictícia');
    assert.equal(await page.locator('#regGcpNovoEspecialidade').inputValue(), 'Pesquisa Clínica');
    await page.locator('#regGcpNovoEmail').fill('nova.medica@example.invalid');
    await page.locator('#regGcpNovoGenero').selectOption('Feminino');
    await page.locator('#regGcpCvSituacao').selectOption('data');
    await page.locator('#regGcpCvData').fill('2026-12-01');
    await page.locator('#regGcpCvData').dispatchEvent('change');
    assert.match(await page.locator('#regGcpCvVence').innerText(), /Vence em 01\/12\/2027/);
    assert.equal(await page.locator('#regGcpGcpData').isVisible(), false, 'GCP pendente não pede data');
    await page.locator('#modalRegulatorio').getByRole('button', { name: 'Aguardando certificado E6(R3)' }).click();
    await foto('gcp-novo');
    await semRolagemLateral('Novo profissional');
    await botao('Registrar').click();
    const novo = await ultima(page, 'salvarRegulatorioProfissional');
    assert.deepEqual([novo.categoria, novo.medicoId, novo.novoMedico, novo.cvSituacao, novo.cvData, novo.gcpSituacao, novo.gcpData, novo.observacoes],
      ['medico', undefined, { nome: 'Dra. Nova Fictícia', especialidade: 'Pesquisa Clínica', cremers: '', email: 'nova.medica@example.invalid', genero: 'Feminino' }, 'data', '2026-12-01', 'pendente', '', 'Aguardando certificado E6(R3)']);
    await falhar(page, 'salvarRegulatorioProfissional', 'Dra. Nova Fictícia já está em Cadastro | Médicos: selecione-a na lista.');
    assert.equal(await modal.evaluate((el) => el.classList.contains('open')), true, 'erro mantém a janela aberta');
    await page.locator('#modalRegulatorio .modal-close').click();
    await page.locator('#btnConfirmUnsaved').click();

    // Atualizar: o CV volta assinado com data; equipe com usuário do app.
    await page.locator('#regLista').getByRole('button', { name: 'Atualizar' }).nth(1).click();
    assert.equal(await page.locator('#regModalTitulo').innerText(), 'Dra. Ana Fictícia');
    assert.equal(await page.locator('#regGcpCategoria').isDisabled(), true);
    assert.match(await page.locator('#regGcpCvData').evaluate((el) => el.closest('.field').querySelector('.field-label').textContent), /Último CV assinado em/);
    // "Vence em …" do GCP não encosta no rótulo Observações.
    const respiro = await page.evaluate(() => {
      const vence = document.getElementById('regGcpGcpVence').getBoundingClientRect(), rotulo = document.getElementById('regGcpObs').closest('.field').querySelector('.field-label').getBoundingClientRect();
      return Math.round(rotulo.top - vence.bottom);
    });
    assert.ok(respiro >= 12, 'respiro antes de Observações: ' + respiro + 'px');
    await page.locator('#regGcpCvSituacao').selectOption('data');
    await page.locator('#regGcpCvData').fill('2026-12-05');
    await botao('Salvar').click();
    const atualizado = await ultima(page, 'salvarRegulatorioProfissional');
    assert.deepEqual([atualizado.id, atualizado.versao, atualizado.medicoId, atualizado.cvSituacao, atualizado.cvData], ['gcp-ficticio-02', '1', 'MED-1', 'data', '2026-12-05']);
    await responder(page, 'salvarRegulatorioProfissional', { ok: true, message: 'Profissional salvo.' });
    await responder(page, 'getRegulatorioPainel', dados);

    // Cadastro | Médicos → Regulatório: médico sem controle abre o novo já vinculado.
    await page.evaluate(() => regAbrirMedicoNoRegulatorio('MED-2'));
    assert.equal(await page.locator('#regModalTitulo').innerText(), 'Novo profissional');
    assert.deepEqual([await page.locator('#regGcpCategoria').inputValue(), await page.locator('#regGcpMedico').inputValue()], ['medico', 'MED-2']);
    await page.locator('#modalRegulatorio .modal-close').click();

    // Somente consulta: sem ações e a janela travada.
    await responder(page, 'getRegulatorioPainel', painel({ podeEditar: false, equipe: dados.equipe }));
    assert.equal(await page.locator('#regBarraAcoes button').count(), 1, 'só Imprimir');
    await page.locator('#regLista').getByRole('button', { name: 'Abrir' }).first().click();
    assert.equal(await page.locator('#regGcpCvSituacao').isDisabled(), true);
    assert.equal(await page.locator('#regModalAcoes button').count(), 0);
    assert.deepEqual(erros, []);
    await page.close();
  }
});

test('Regulatório: Outros profissionais sem cadastro em outra seção e equipe desativada em Usuários fora do monitoramento', async (t) => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  t.after(() => browser.close());
  const pasta = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
  fs.mkdirSync(pasta, { recursive: true });
  const emDia = { estado: 'em_dia', data: '2026-09-09', vencimento: '2027-09-09', dias: 276 };
  const prof = (id, extra) => Object.assign({ id, versao: '1', categoria: 'equipe', medicoId: '', userEmail: '', nome: '', email: '', emailGcp: '', acompanhar: 'Sim', cvSituacao: 'data', cvData: '2026-09-09',
    gcpSituacao: 'data', gcpData: '2026-09-09', observacoes: '', origem: 'app', especialidade: '', cremers: '', ativo: true, desativadoNoApp: false, pendencia: false, dias: null, cv: emDia, gcp: emDia }, extra);
  const dados = painel({
    medicos: [{ id: 'MED-1', nome: 'Dra. Ana Fictícia', especialidade: 'Cardiologia', cremers: '', email: 'ana@example.invalid' }],
    usuarios: [{ email: 'desligada@example.invalid', nome: 'Pessoa Desligada', ativo: false }],
    especialidades: ['Pesquisa Clínica'],
    equipe: [prof('gcp-ficticio-11', { nome: 'Pessoa Desligada', userEmail: 'desligada@example.invalid', email: 'desligada@example.invalid', ativo: false, desativadoNoApp: true }),
      prof('gcp-ficticio-12', { categoria: 'outros', nome: 'Consultora Externa', email: 'consultora@example.invalid' })]
  });
  for (const width of [1280, 390]) {
    const { page, erros } = await abrir(browser, width);
    const botao = (name) => page.locator('#page-regulatorio, #modalRegulatorio').getByRole('button', { name, exact: true });
    const linhas = page.locator('#regLista tbody tr');
    await page.evaluate(() => carregarRegulatorio());
    await responder(page, 'getRegulatorioPainel', dados);
    await page.locator('#regTabGcp').click();
    assert.deepEqual(await page.locator('#regFiltros button').evaluateAll((els) => els.map((el) => el.textContent.replace(/\s+/g, ' ').trim())),
      ['Ativos 1', 'Com pendência 0', 'Em assinatura 0', 'Inativos 1', 'Todos 2']);
    assert.match(await linhas.first().innerText(), /Consultora Externa[^]*Outros profissionais/);
    await page.locator('#regFiltros').getByRole('button', { name: /^Inativos/ }).click();
    assert.match(await linhas.first().innerText(), /Pessoa Desligada[^]*Desativado no app/);
    await page.locator('#regLista').getByRole('button', { name: 'Atualizar' }).click();
    assert.match(await page.locator('#modalRegulatorio').innerText(), /desativado em Usuários: fica fora do monitoramento/);
    assert.match(await page.locator('#regModalTitulo').locator('xpath=..').innerText(), /Equipe IPS · Desativado no app/);
    await page.locator('#modalRegulatorio .modal-close').click();

    // Categoria: só nome e e-mail, sem login nem médico.
    await page.locator('#regFiltroTipo').selectOption('outros');
    await page.locator('#regFiltros').getByRole('button', { name: /^Todos/ }).click();
    assert.equal(await linhas.count(), 1);
    await botao('Novo profissional').click();
    await page.locator('#regGcpCategoria').selectOption('outros');
    assert.deepEqual(await Promise.all(['#regGcpBlocoMedico', '#regGcpBlocoUsuario', '#regGcpBlocoEquipe'].map((sel) => page.locator(sel).isHidden())), [true, true, false]);
    await page.locator('#regGcpNome').fill('Farmacêutica Externa');
    await page.locator('#regGcpEmail').fill('farma@example.invalid');
    // Sem login: gênero e titulação ficam no registro, obrigatórios.
    await page.locator('#regGcpGenero').selectOption('Feminino');
    await page.locator('#regGcpTitulacao').selectOption('Especialização');
    await page.locator('#regGcpCvSituacao').selectOption('data');
    await page.locator('#regGcpCvData').fill('2026-12-01');
    await page.screenshot({ animations: 'disabled', path: path.join(pasta, 'regulatorio-gcp-outros-' + width + '.png') });
    await botao('Registrar').click();
    const payload = await ultima(page, 'salvarRegulatorioProfissional');
    assert.deepEqual([payload.categoria, payload.userEmail, payload.medicoId, payload.novoMedico, payload.nome, payload.email, payload.genero, payload.titulacao],
      ['outros', '', undefined, undefined, 'Farmacêutica Externa', 'farma@example.invalid', 'Feminino', 'Especialização']);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    assert.deepEqual(erros, []);
    await page.close();
  }
});

test('Regulatório: Termos de sigilo alinhado ao visual do módulo em desktop e celular', async (t) => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  t.after(() => browser.close());
  const pasta = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
  fs.mkdirSync(pasta, { recursive: true });
  const emDia = { estado: 'em_dia', data: '2026-09-09', vencimento: '2027-09-09', dias: 276 };
  const prof = (id, extra) => Object.assign({ id, versao: '1', categoria: 'equipe', medicoId: '', userEmail: '', nome: '', email: '', emailGcp: '', acompanhar: 'Sim',
    cvSituacao: 'data', cvData: '2026-09-09', gcpSituacao: 'data', gcpData: '2026-09-09', observacoes: '', origem: 'app', especialidade: '', cremers: '',
    genero: 'Feminino', titulacao: 'Especialização', ativo: true, desativadoNoApp: false, pendencia: false, dias: null, cv: emDia, gcp: emDia }, extra);
  const dados = painel({
    equipe: [
      prof('gcp-t-01', { categoria: 'medico', medicoId: 'MED-1', nome: 'Dra. Fictícia', email: 'ana@example.invalid', especialidade: 'Oncologia', cremers: '12345', genero: 'Feminino', titulacao: '' }),
      prof('gcp-t-02', { nome: 'Daniela Cauzzi Rodrigues', email: 'dcrodrigues1@ucs.br', genero: 'Feminino', titulacao: 'Mestrado' }),
      prof('gcp-t-03', { categoria: 'outros', nome: 'Carlos Sem Gênero', email: 'carlos@example.invalid', genero: '', titulacao: '' })
    ],
    termos: [
      { id: 'termo-01', versao: '1', codigo: 'TS-ALF001-81C1', projetoId: 'P1', profissionalId: 'gcp-t-02', papel: 'equipe', nome: 'Daniela Cauzzi Rodrigues',
        assinatura: 'MSc. Daniela Cauzzi Rodrigues', funcao: 'Pesquisadora', email: 'dcrodrigues1@ucs.br', situacao: 'enviado', enviadoEm: '2026-12-07T10:00:00',
        diasPendente: 0, arquivoId: 'ARQ-ENV-1', assinadoArquivoId: '', assinadoEm: '', assinadoOrigem: '', canceladoMotivo: '' },
      { id: 'termo-02', versao: '1', codigo: 'TS-ALF001-92A0', projetoId: 'P1', profissionalId: 'gcp-t-01', papel: 'responsavel', nome: 'Fictícia',
        assinatura: 'Dra. Fictícia', funcao: 'Pesquisadora Responsável', email: 'ana@example.invalid', situacao: 'enviado', enviadoEm: '2026-11-15T09:00:00',
        diasPendente: 22, arquivoId: 'ARQ-ENV-2', assinadoArquivoId: '', assinadoEm: '', assinadoOrigem: '', canceladoMotivo: '' },
      { id: 'termo-03', versao: '2', codigo: 'TS-BET002-77B3', projetoId: 'P2', profissionalId: 'gcp-t-01', papel: 'responsavel', nome: 'Fictícia',
        assinatura: 'Dra. Fictícia', funcao: 'Pesquisadora Responsável', email: 'ana@example.invalid', situacao: 'assinado', enviadoEm: '2026-12-01T09:00:00',
        diasPendente: null, arquivoId: 'ARQ-ENV-3', assinadoArquivoId: 'ARQ-ASS-3', assinadoEm: '2026-12-05', assinadoOrigem: 'email', canceladoMotivo: '' },
      { id: 'termo-04', versao: '2', codigo: 'TS-BET002-11C9', projetoId: 'P2', profissionalId: 'gcp-t-02', papel: 'equipe', nome: 'Daniela Cauzzi Rodrigues',
        assinatura: 'MSc. Daniela Cauzzi Rodrigues', funcao: 'Pesquisadora', email: 'dcrodrigues1@ucs.br', situacao: 'cancelado', enviadoEm: '2026-12-01T09:00:00',
        diasPendente: null, arquivoId: 'ARQ-ENV-4', assinadoArquivoId: '', assinadoEm: '', assinadoOrigem: '', canceladoMotivo: 'Troca de papel' }
    ]
  });

  for (const width of [1280, 390]) {
    const { page, erros } = await abrir(browser, width);
    const foto = (nome) => page.screenshot({ animations: 'disabled', path: path.join(pasta, 'regulatorio-termos-' + nome + '-' + width + '.png') });
    const semRolagemLateral = async (onde) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'rolagem lateral em ' + onde + ' ' + width);
    const linhas = page.locator('#regLista tbody tr');
    await page.evaluate(() => carregarRegulatorio());
    await responder(page, 'getRegulatorioPainel', dados);
    await page.locator('#regTabTermos').click();

    assert.deepEqual(await page.locator('#regFiltros button').evaluateAll((els) => els.map((el) => el.textContent.replace(/\s+/g, ' ').trim())),
      ['Pendentes 2', 'Assinados 1', 'Cancelados 1', 'Todos 4']);
    assert.equal(await linhas.count(), 2);
    // Pendente há mais de 14 dias leva o filete vermelho do módulo; o de hoje não.
    assert.equal(await linhas.first().getAttribute('class'), 'reg-linha-vencida');
    assert.equal(await linhas.nth(1).getAttribute('class'), null);
    // Medalhão 30×30 e pílula vazada como em Currículos e GCP.
    assert.deepEqual(await page.locator('#regLista .reg-prof-avatar').first().evaluate((el) => { const s = window.getComputedStyle(el); return [s.width, s.height, s.borderRadius]; }), ['30px', '30px', '8px']);
    assert.deepEqual(await estiloContorno(page.locator('#regLista .reg-prof-texto .chip.reg-chip-contorno').first()), ['rgba(0, 0, 0, 0)', '1px', 'solid', 'rgb(213, 220, 235)', 'rgb(95, 107, 124)', '500']);

    if (width === 1280) {
      // A célula de ações continua table-cell, encostada à direita da tabela, com os botões na mesma linha.
      const geometria = await linhas.first().evaluate((tr) => {
        const tabela = tr.closest('table').getBoundingClientRect();
        const td = tr.querySelector('td.reg-col-acao');
        const botoes = [...td.querySelectorAll('.reg-termo-acoes > *')].map((el) => el.getBoundingClientRect());
        return {
          display: window.getComputedStyle(td).display,
          verticalAlign: window.getComputedStyle(td).verticalAlign,
          folgaDireita: Math.round(tabela.right - td.getBoundingClientRect().right),
          desvioVertical: Math.max(...botoes.map((r) => r.top)) - Math.min(...botoes.map((r) => r.top)),
          sublinhadoLink: window.getComputedStyle(td.querySelector('a.tc-acao')).textDecorationLine
        };
      });
      assert.equal(geometria.display, 'table-cell');
      assert.equal(geometria.verticalAlign, 'middle');
      assert.ok(Math.abs(geometria.folgaDireita) <= 2, 'ações encostadas à direita: ' + geometria.folgaDireita);
      assert.ok(geometria.desvioVertical <= 2, 'botões na mesma linha: ' + geometria.desvioVertical);
      assert.equal(geometria.sublinhadoLink, 'none');

      // Com o select de projeto visível (2 projetos), a barra ainda cabe em uma linha a 1210px.
      await page.setViewportSize({ width: 1210, height: 900 });
      const topos = await page.locator('#regBarra > :is(.proj-seg, .search-wrap, .reg-barra-selects:not(:empty), .reg-barra-acoes:not(:empty)), #regBarraAcoes > *')
        .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2)));
      assert.ok(Math.max(...topos) - Math.min(...topos) <= 3, 'barra quebrou em Termos a 1210px: ' + topos);
      await page.setViewportSize({ width: 1280, height: 900 });
    }

    await foto('pendentes');
    await semRolagemLateral('Termos pendentes');

    await page.locator('#regFiltros').getByRole('button', { name: /^Todos/ }).click();
    assert.equal(await linhas.count(), 4);
    assert.equal(await linhas.last().getAttribute('class'), 'reg-cancelada');
    await foto('todos');
    await semRolagemLateral('Termos todos');

    // Clicar no nome do profissional abre a ficha de Currículos e GCP.
    await linhas.first().getByRole('button', { name: 'Dra. Fictícia' }).click();
    assert.equal(await page.locator('#regModalTitulo').innerText(), 'Dra. Fictícia');
    await page.locator('#modalRegulatorio .modal-close').click();

    // Enviar termos: autocomplete de projeto, filtro da lista, marcar disponíveis e confirmação nativa do app.
    await page.locator('#regBarraAcoes').getByRole('button', { name: 'Enviar termos' }).click();
    assert.match(await page.locator('#regTermoPessoas .tc-empty').innerText(), /Escolha o projeto/);
    await foto('enviar-vazio');
    await escolherProjeto(page, 'regTermoProjeto', 'BET-002', 'BETA');
    assert.equal(await page.locator('#regTermoResumo').innerText(), '1 disponível');
    await page.locator('#regTermoMarcarTodos').click();
    assert.equal(await page.locator('#regTermoResumo').innerText(), '1 selecionado');
    await page.locator('#regTermoBusca').fill('carlos');
    assert.equal(await page.locator('#regTermoPessoas tbody tr:visible').count(), 1);
    assert.match(await page.locator('#regTermoPessoas tbody tr:visible').innerText(), /Falta gênero, titulação/);
    await page.locator('#regTermoBusca').fill('');
    await foto('enviar-lista');
    await semRolagemLateral('Enviar termos');
    await page.locator('#regModalAcoes').getByRole('button', { name: 'Enviar 1 termo' }).click();
    assert.equal(await page.locator('#confirmDel').evaluate((el) => el.classList.contains('open')), true);
    assert.match(await page.locator('#confirmDelMsg').innerText(), /Daniela Cauzzi Rodrigues/);
    await page.locator('#btnConfirmDel').click();
    const enviado = await ultima(page, 'enviarRegulatorioTermos');
    assert.equal(enviado.projetoId, 'P2');
    assert.equal(enviado.pessoas.length, 1);
    assert.equal(enviado.pessoas[0].profissionalId, 'gcp-t-02');
    await responder(page, 'enviarRegulatorioTermos', { ok: true, enviados: 1, message: '1 termo enviado.' });
    await responder(page, 'getRegulatorioPainel', dados);

    // Cancelar termo: botão vermelho como em Cancelar carta.
    await page.locator('#regFiltros').getByRole('button', { name: /^Pendentes/ }).click();
    await linhas.first().getByRole('button', { name: 'Cancelar' }).click();
    assert.match(await page.locator('#regModalAcoes button').getAttribute('class'), /vermelho/);
    await foto('cancelar');
    await semRolagemLateral('Cancelar termo');
    await page.locator('#modalRegulatorio .modal-close').click();

    assert.deepEqual(erros, []);
    await page.close();
  }
});

test('Regulatório: aba Treinamentos registra, seleciona a equipe, gera o FG 181 e cancela', async (t) => {
  const browser = await loadPlaywright().chromium.launch({ headless: true });
  t.after(() => browser.close());
  const pasta = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
  fs.mkdirSync(pasta, { recursive: true });
  const listas = JSON.parse(JSON.stringify(runFiles(['RegulatorioTreinamentos.gs'], {}).regTreinoListas_()));
  const emDia = { estado: 'em_dia', data: '2026-09-09', vencimento: '2027-09-09', dias: 276 };
  const prof = (id, nome, categoria, extra) => Object.assign({ id, versao: '1', categoria, medicoId: '', userEmail: '', nome, email: id + '@example.invalid', acompanhar: 'Sim', cvSituacao: 'data', cvData: '2026-09-09',
    gcpSituacao: 'data', gcpData: '2026-09-09', observacoes: '', origem: 'app', especialidade: '', cremers: '', genero: 'Feminino', titulacao: 'Graduação', ativo: true, desativadoNoApp: false, pendencia: false, dias: null, cv: emDia, gcp: emDia }, extra);
  const pessoa = (id, profissionalId, nome, extra) => Object.assign({ id, versao: '1', treinamentoId: 'treino-ficticio-01', profissionalId, nome, funcao: 'Farmacêutico(a)', data: '', aplicabilidade: 'obrigatorio', motivoDispensa: '', evidenciaRef: '', situacao: 'pendente' }, extra);
  const treino = (id, extra) => Object.assign({ id, versao: '1', situacao: 'ativo', projetoId: 'P1', tipoDocumento: 'emenda', documentoPadrao: 'Emenda ao Protocolo', documentoComplemento: 'Emenda 02', versaoDocumento: '2.1', dataDocumento: '2026-11-03',
    metodo: 'presencial', metodoOutro: '', formato: 'fg181', protocoloTexto: 'ALF-001 (ALFA)', centroNumero: '5512', instrutorNa: 'Nao', instrutorId: '', instrutorNome: '', instrutorData: '', dataPadrao: '', observacoes: '', canceladoMotivo: '',
    criadoEm: '2026-12-01T10:00:00', participantes: [] }, extra);
  const base = painel();
  Object.assign(base.projetos[0], { subinvestigadores: ['Dr. Bruno Exemplo'], centro: '5512', coordenador: 'Carla Coordenadora' });
  const dados = Object.assign(base, {
    treinoListas: listas,
    equipe: [prof('t-ana', 'Dra. Fictícia', 'medico', { especialidade: 'Oncologia' }), prof('t-bruno', 'Dr. Bruno Exemplo', 'medico'), prof('t-carla', 'Carla Coordenadora', 'equipe'), prof('t-davi', 'Davi <i>Farmácia</i>', 'equipe'),
      prof('t-elis', 'Elis Externa', 'outros'), prof('t-inativa', 'Fora da Equipe', 'equipe', { ativo: false, acompanhar: 'Nao' })],
    treinamentos: [
      treino('treino-ficticio-01', { participantes: [pessoa('part-1', 't-davi', 'Davi <i>Farmácia</i>', { data: '2026-12-01', situacao: 'realizado' }), pessoa('part-2', 't-inativa', 'Fora da Equipe'),
        pessoa('part-3', 't-elis', 'Elis Externa', { funcao: '', aplicabilidade: 'dispensado', motivoDispensa: 'Não atua', situacao: 'dispensado' })] }),
      treino('treino-ficticio-02', { projetoId: '', tipoDocumento: 'pop', documentoPadrao: 'Procedimento Operacional Padrão (POP)', documentoComplemento: 'POP 012', versaoDocumento: '', dataDocumento: '', formato: 'plataforma_externa', metodo: 'lms',
        participantes: [pessoa('part-4', 't-carla', 'Carla Coordenadora', { data: '2026-12-01', evidenciaRef: 'LMS', situacao: 'concluido' })] }),
      treino('treino-ficticio-03', { situacao: 'cancelado', canceladoMotivo: 'Projeto errado' })
    ]
  });

  for (const width of [1280, 390]) {
    const { page, erros } = await abrir(browser, width);
    const foto = (nome) => page.screenshot({ animations: 'disabled', path: path.join(pasta, 'regulatorio-treinos-' + nome + '-' + width + '.png') });
    const semRolagemLateral = async (onde) => assert.ok(await page.evaluate(() => {
      const corpo = document.getElementById('regModalCorpo');
      return document.documentElement.scrollWidth <= window.innerWidth + 1 && corpo.scrollWidth <= corpo.clientWidth + 1;
    }), 'rolagem lateral em ' + onde + ' ' + width);
    const linhas = page.locator('#regLista tbody tr'), modal = page.locator('#modalRegulatorio');
    const acao = (nome) => page.locator('#regModalAcoes').getByRole('button', { name: nome, exact: true });
    const linha = (id) => page.locator('[data-reg-treino-pessoa="' + id + '"]');
    const chamadas = (metodo) => page.evaluate((m) => window.pending.filter((p) => p.method === m).length, metodo);
    await page.evaluate(() => carregarRegulatorio());
    await responder(page, 'getRegulatorioPainel', dados);
    await page.locator('#regTabTreinos').click();

    assert.deepEqual(await page.locator('#regFiltros button').evaluateAll((els) => els.map((el) => el.textContent.replace(/\s+/g, ' ').trim())), ['Ativos 2', 'Rascunho 0', 'Cancelados 1', 'Todos 3']);
    assert.match(await linhas.first().innerText(), /Emenda ao Protocolo \(Emenda 02\) – Versão 2\.1 – Data: 03\/11\/2026[^]*ALFA[^]*FG 181[^]*2 participantes[^]*1 pendente[^]*1 dispensado/);
    // Só o formato FG 181 tem o botão do formulário.
    assert.deepEqual(await linhas.evaluateAll((trs) => trs.map((tr) => tr.querySelectorAll('[data-reg-acao="baixar-treino"]').length)), [1, 0]);
    await foto('lista');
    await semRolagemLateral('lista');
    await page.locator('#regFiltroStatus').selectOption('plataforma_externa');
    assert.equal(await linhas.count(), 1);
    await page.locator('#regFiltroStatus').selectOption('');
    // Filtro e projeto travado mostram nome e código, como os demais seletores.
    assert.deepEqual(await page.locator('#regFiltroTipo option').allInnerTexts(), ['Todos os projetos', 'ALFA — ALF-001', 'Sem projeto']);
    await page.locator('#regFiltroTipo').selectOption('__geral');
    assert.match(await linhas.first().innerText(), /POP 012[^]*Sem projeto/);
    await page.locator('#regFiltroTipo').selectOption('');

    // Novo: o projeto preenche protocolo e centro; o que foi digitado fica.
    await page.locator('#regBarraAcoes').getByRole('button', { name: 'Novo treinamento' }).click();
    await acao('Registrar').click();
    assert.match(await page.locator('#regModalStatus').innerText(), /Selecione o documento/);
    assert.equal(await chamadas('salvarRegulatorioTreinamento'), 0);
    await escolherProjeto(page, 'regTreinoProjeto', 'BET-002', 'BETA');
    assert.equal(await page.locator('#regTreinoCentro').inputValue(), '');
    await escolherProjeto(page, 'regTreinoProjeto', 'alfa', 'ALFA');
    assert.deepEqual([await page.locator('#regTreinoProtocolo').inputValue(), await page.locator('#regTreinoCentro').inputValue()], ['ALF-001 (ALFA)', '5512']);
    assert.equal(await page.locator('#regTreinoComplemento').isVisible(), false);
    await page.locator('#regTreinoTipo').selectOption('emenda');
    assert.equal(await page.locator('#regTreinoComplemento').isVisible(), true);
    await page.locator('#regTreinoComplemento').fill('Emenda 03');
    await page.locator('#regTreinoVersao').fill('v3.0');
    await page.locator('#regTreinoDataDoc').fill('2026-12-02');
    await page.locator('#regTreinoDataDoc').blur();
    assert.match(await page.locator('#regTreinoPrevia').innerText(), /Emenda ao Protocolo \(Emenda 03\) – Versão 3\.0 – Data: 02\/12\/2026/);
    await page.locator('#regTreinoMetodo').selectOption('siv');

    // Formato externo avisa e tira o botão do FG 181.
    await page.locator('#regTreinoFormato').selectOption('patrocinador');
    assert.match(await page.locator('#regTreinoAviso').innerText(), /não gera o FG 181/);
    assert.equal(await acao('Gerar FG 181 (PDF)').isVisible(), false);
    await page.locator('#regTreinoFormato').selectOption('fg181');
    assert.equal(await page.locator('#regTreinoAviso').isVisible(), false);

    // Equipe do estudo com as funções; os inativos não aparecem na lista nova.
    assert.equal(await linha('t-inativa').count(), 0);
    await page.getByRole('button', { name: 'Selecionar equipe do estudo' }).click();
    assert.equal(await page.locator('#regTreinoResumo').innerText(), '4 obrigatórios');
    assert.equal(await linha('t-ana').locator('[data-campo="funcao"]').inputValue(), 'Investigador Principal (PI)');
    assert.equal(await linha('t-bruno').locator('[data-campo="funcao"]').inputValue(), 'Subinvestigador(a)');
    assert.equal(await linha('t-carla').locator('[data-campo="funcao"]').inputValue(), 'Coordenador(a) de Estudo');
    await page.locator('#regTreinoDataPadrao').fill('2026-12-05');
    await page.locator('#regTreinoDataPadrao').blur();
    await page.getByRole('button', { name: 'Aplicar data padrão a todos' }).click();
    assert.equal(await linha('t-ana').locator('[data-campo="data"]').inputValue(), '2026-12-05');
    await linha('t-elis').locator('input[type="checkbox"]').check();
    await linha('t-elis').locator('[data-campo="aplicabilidade"]').selectOption('dispensado');
    await foto('novo');
    await linha('t-elis').scrollIntoViewIfNeeded();
    await foto('novo-pessoas');
    await semRolagemLateral('novo');
    await acao('Gerar FG 181 (PDF)').click();
    assert.match(await page.locator('#regModalStatus').innerText(), /motivo da dispensa de Elis Externa/);
    await linha('t-elis').locator('[data-campo="motivoDispensa"]').fill('Não atua neste estudo');
    await page.locator('#regTreinoNa').check();
    assert.equal(await page.locator('#regTreinoInstrutorCampos').isVisible(), false);

    // Falha e nova tentativa usam os mesmos IDs; depois de salvar, o PDF é pedido e baixado.
    await acao('Gerar FG 181 (PDF)').click();
    const primeiro = await ultima(page, 'salvarRegulatorioTreinamento');
    await falhar(page, 'salvarRegulatorioTreinamento', 'Sem conexão');
    await acao('Gerar FG 181 (PDF)').click();
    const enviado = await ultima(page, 'salvarRegulatorioTreinamento');
    assert.deepEqual(enviado, primeiro);
    assert.equal(await chamadas('gerarRegulatorioTreinamentoFg181'), 0);
    assert.deepEqual([enviado.situacao, enviado.projetoId, enviado.tipoDocumento, enviado.instrutorNa, enviado.participantes.length], ['ativo', 'P1', 'emenda', 'Sim', 5]);
    assert.deepEqual(enviado.participantes.filter((p) => p.aplicabilidade === 'dispensado').map((p) => [p.profissionalId, p.motivoDispensa]), [['t-elis', 'Não atua neste estudo']]);
    await responder(page, 'salvarRegulatorioTreinamento', { ok: true, versao: '1', message: 'Treinamento registrado.' });
    assert.equal(await ultima(page, 'gerarRegulatorioTreinamentoFg181'), enviado.id);
    const baixado = page.waitForEvent('download');
    await responder(page, 'gerarRegulatorioTreinamentoFg181', { ok: true, fileName: 'IPS - FG 181 - ALFA_Emenda 03_v3.0.pdf', mimeType: 'application/pdf', base64: 'UERG' });
    assert.equal((await baixado).suggestedFilename(), 'IPS - FG 181 - ALFA_Emenda 03_v3.0.pdf');
    await responder(page, 'getRegulatorioPainel', dados);

    // Registrado: projeto fixo, participante preso, inativo mantido e nome escapado; sem mudanças, só baixa.
    await linhas.first().getByRole('button', { name: 'Editar' }).click();
    assert.equal(await page.locator('#regTreinoProjeto').count(), 0);
    assert.equal(await page.locator('#regTreinoProjetoFixo').inputValue(), 'ALFA — ALF-001');
    assert.equal(await linha('t-davi').locator('input[type="checkbox"]').isDisabled(), true);
    assert.match(await linha('t-davi').innerText(), /Davi <i>Farmácia<\/i>[^]*Realizado/);
    assert.match(await linha('t-inativa').innerText(), /Pendente[^]*Inativo/);
    assert.equal(await acao('Salvar rascunho').count(), 0);
    await foto('editar');
    const salvos = await chamadas('salvarRegulatorioTreinamento');
    await acao('Gerar FG 181 (PDF)').click();
    assert.equal(await chamadas('salvarRegulatorioTreinamento'), salvos);
    assert.equal(await ultima(page, 'gerarRegulatorioTreinamentoFg181'), 'treino-ficticio-01');
    const deNovo = page.waitForEvent('download');
    await responder(page, 'gerarRegulatorioTreinamentoFg181', { ok: true, fileName: 'fg181.pdf', mimeType: 'application/pdf', base64: 'UERG' });
    await deNovo;

    // Cancelar exige motivo.
    if (!await modal.evaluate((el) => el.classList.contains('open'))) await linhas.first().getByRole('button', { name: 'Editar' }).click();
    await acao('Cancelar treinamento').click();
    await acao('Cancelar treinamento').click();
    assert.match(await page.locator('#regModalStatus').innerText(), /motivo/i);
    assert.equal(await chamadas('cancelarRegulatorioTreinamento'), 0);
    await page.locator('#regMotivo').fill('Registrado em duplicidade');
    await foto('cancelar');
    await acao('Cancelar treinamento').click();
    assert.deepEqual(await ultima(page, 'cancelarRegulatorioTreinamento'), { id: 'treino-ficticio-01', versao: '1', motivo: 'Registrado em duplicidade' });
    await responder(page, 'cancelarRegulatorioTreinamento', { ok: true, versao: '2', message: 'Treinamento cancelado.' });

    // Quem só consulta baixa o FG 181 e não edita.
    await responder(page, 'getRegulatorioPainel', Object.assign({}, dados, { podeEditar: false }));
    assert.equal(await page.locator('#regBarraAcoes').getByRole('button', { name: 'Novo treinamento' }).count(), 0);
    await linhas.first().getByRole('button', { name: 'Abrir' }).click();
    assert.equal(await acao('Registrar').count() + await acao('Salvar').count() + await acao('Cancelar treinamento').count(), 0);
    assert.equal(await acao('Baixar FG 181').count(), 1);
    assert.equal(await page.locator('#regModalCorpo :is(input, select, textarea):enabled').count(), 0);
    await foto('consulta');

    assert.deepEqual(erros, []);
    await page.close();
  }
});
