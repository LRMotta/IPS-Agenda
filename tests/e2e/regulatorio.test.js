'use strict';
/* global window, document, carregarRegulatorio, regAvisosTotais, REG */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readProjectFile } = require('../helpers/load-app-script');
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
      'appConfirmNavigationIfDirty', 'appOpenUnsavedConfirm', 'fecharConfirmUnsaved', 'fecharOverlay', 'appSetStatus', 'appSetInlineStatusMessage'])}
    document.addEventListener('input',function(e){var s=appEditableDirtyScope(e.target);if(s)appMarkUnsavedChanges(s);},true);
    appInitContentAccessibility();` });
  await page.addScriptTag({ content: readProjectFile('IndexRegulatorioScripts.html').replace(/^\s*<script>/i, '').replace(/<\/script>\s*$/i, '') });
  await page.evaluate(() => document.getElementById('page-regulatorio').classList.add('active'));
  return { page, erros };
}

const ultima = (page, metodo) => page.evaluate((m) => { const c = window.pending.filter((p) => p.method === m).at(-1); return c && c.args[0]; }, metodo);
const responder = (page, metodo, resposta) => page.evaluate(([m, r]) => window.pending.filter((p) => p.method === m).at(-1).success(r), [metodo, resposta]);
const falhar = (page, metodo, mensagem) => page.evaluate(([m, t]) => window.pending.filter((p) => p.method === m).at(-1).failure({ message: t }), [metodo, mensagem]);

test('Regulatório: abas, relatório, carta, emenda e importação em desktop e celular', async () => {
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
      assert.match(await page.locator('#regLista .reg-nota').innerText(), /1 estudo ativo sem ficha/);
      await foto('fazer');
      await semRolagemLateral('Para fazer');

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
      assert.equal(await page.locator('#regProximo').inputValue(), '6', 'houve eventos adversos graves');
      await page.locator('#regEag').selectOption('nao_houve');
      assert.equal(await page.locator('#regProximo').inputValue(), '12');
      await foto('envio');
      await semRolagemLateral('Envio');
      await botao('Registrar envio').click();
      assert.match(await page.locator('#confirmDelMsg').innerText(), /travados[^]*próximo relatório será em 12 meses/);
      await page.locator('#btnConfirmDel').click();
      await responder(page, 'salvarRegulatorioRelatorio', { ok: true, versao: '4' });
      assert.deepEqual(await ultima(page, 'registrarRegulatorioEnvio'), { id: salvo.id, versao: '4', enviadoEm: '2026-12-07', comprovante: '', proximoEm: '12' });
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
      assert.match(await page.locator('#regModalCorpo').innerText(), /Conta do último envio, 10\/05\/2026, mais 6 meses = 10\/11\/2026; prazo até o fim do mês/);
      assert.equal(await page.locator('.reg-linha-tempo li').count(), 4);
      await foto('estudo');
      await botao('Editar ficha').click();
      await foto('ficha');
      await page.locator('#regApelidos').fill('Alfa Um\n\nAlfa 1');
      await page.locator('#modalRegulatorio .modal-close').click();
      assert.equal(await page.locator('#confirmUnsaved').evaluate((el) => el.classList.contains('open')), true);
      await page.evaluate(() => window.fecharConfirmUnsaved());
      await botao('Salvar ficha').click();
      const ficha = await ultima(page, 'salvarRegulatorioEstudo');
      assert.deepEqual([ficha.id, ficha.versao, ficha.apelidos], ['P1', '2', ['Alfa Um', 'Alfa 1']]);
      await responder(page, 'salvarRegulatorioEstudo', { ok: true, message: 'Ficha salva.' });

      // Aguardando relatório final: campos só nessa opção, sem atraso em Para fazer, e o registro já abre como Final.
      await botao('Abrir').first().click();
      await botao('Editar ficha').click();
      assert.equal(await page.locator('#regFinalDesde').isVisible(), false);
      await page.locator('#regAcompanhar').selectOption('Final');
      await page.locator('#regFinalDesde').fill('2026-11-03');
      await page.locator('#regFinalMotivo').fill('Aguardando patrocinador, COV');
      await page.locator('#regFinalMotivo').scrollIntoViewIfNeeded();
      await foto('ficha-final');
      await botao('Salvar ficha').click();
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
      assert.equal(await botao('Relatório parcial').count(), 0);
      await foto('estudo-final');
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
      assert.match(await page.locator('#confirmDelMsg').innerText(), /encerra os prazos do estudo/);
      await page.locator('#btnConfirmDel').click();
      assert.equal('tipo' in await ultima(page, 'salvarRegulatorioRelatorio'), false);
      await responder(page, 'salvarRegulatorioRelatorio', { ok: true, versao: '3' });
      assert.deepEqual(await ultima(page, 'registrarRegulatorioEnvio'), { id: rascunhoFinal.id, versao: '3', enviadoEm: '2026-12-07', comprovante: '' });
      await responder(page, 'registrarRegulatorioEnvio', { ok: true, message: 'Envio registrado.' });
      await responder(page, 'getRegulatorioPainel', painel());

      // Subestudos: ficha própria dentro do projeto, que deixa de ser cobrado pela própria ficha.
      await page.locator('#regTabEstudos').click();
      await botao('Preencher ficha').click();
      await botao('Novo subestudo').click();
      assert.equal(await page.locator('#regModalSub').innerText(), 'BETA <b>');
      assert.equal(await botao('Novo subestudo').count(), 0);
      await page.locator('#modalRegulatorio .modal-close').click();
      await page.locator('#regTabEstudos').click();
      await botao('Abrir').first().click();
      await botao('Novo subestudo').click();
      await page.locator('#regSubestudo').fill('SUB001');
      await page.locator('#regCaae').fill('22345678900001234');
      await foto('subestudo-novo');
      await botao('Salvar ficha').click();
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
      assert.match(await page.locator('#regLista tbody tr').nth(2).innerText(), /BETA <b> · SUB001[^]*Em 16 dias/);
      await foto('estudos-subestudos');
      await semRolagemLateral('Estudos com subestudos');
      await botao('Abrir').nth(1).click();
      assert.match(await page.locator('#regModalCorpo').innerText(), /SUB001[^]*23\/12\/2026[^]*SUB002/);
      await foto('estudo-subestudos');
      await page.locator('#regModalCorpo').getByRole('button', { name: 'Ver', exact: true }).first().click();
      assert.equal(await botao('Novo subestudo').count(), 0);
      assert.match(await page.locator('#regModalCorpo').innerText(), /Subestudo de BETA <b>/);
      const contagens = await page.evaluate(() => window.pending.filter((p) => p.method === 'getRegulatorioContagem').length);
      await botao('Relatório parcial').click();
      assert.match(await page.locator('#regModalCorpo').innerText(), /não separa os participantes por subestudo/);
      assert.match(await page.locator('#regModalCorpo').innerText(), /Eventos adversos graves nos últimos 6 meses/, 'relatório anual');
      assert.equal(await page.evaluate(() => window.pending.filter((p) => p.method === 'getRegulatorioContagem').length), contagens);
      await page.locator('#modalRegulatorio .modal-close').click();
      await page.locator('#regTabFazer').click();
      assert.doesNotMatch(await page.locator('#regLista').innerText(), /sem ficha/);

      // Cartas e emendas.
      await page.locator('#regTabCartas').click();
      await page.locator('#regBusca').fill('310/2026');
      assert.equal(await page.locator('#regLista tbody tr').count(), 1);
      await foto('cartas');
      await botao('Nova carta').click();
      assert.equal(await page.locator('#regNumero').getAttribute('placeholder'), 'Automático (311)');
      // Modelo: sugere assunto e quem assina, sem trocar o que foi digitado.
      await page.locator('#regModelo').selectOption('eag');
      await page.locator('#regProjeto').selectOption('P1');
      assert.deepEqual([await page.locator('#regAssunto').inputValue(), await page.locator('#regDe').inputValue()], ['Notificação de evento adverso grave', 'Dra. Fictícia']);
      await page.locator('#regDe').fill('Dr. Digitado');
      await page.locator('#regModelo').selectOption('desvio');
      assert.deepEqual([await page.locator('#regAssunto').inputValue(), await page.locator('#regDe').inputValue()], ['Notificação de desvio de protocolo', 'Dr. Digitado']);
      await foto('carta-modelo');
      await semRolagemLateral('Carta com modelo');
      await botao('Registrar carta').click();
      const comModelo = await ultima(page, 'salvarRegulatorioCarta');
      assert.deepEqual([comModelo.modelo, comModelo.projetoId, comModelo.de], ['desvio', 'P1', 'Dr. Digitado']);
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
      await page.locator('#regTabEmendas').click();
      await foto('emendas');
      await semRolagemLateral('Emendas');
      await botao('Abrir').first().click();
      await foto('emenda');
      await page.locator('#modalRegulatorio .modal-close').click();

      // Importação: só importa exatamente o que foi simulado.
      await page.locator('#regTabCartas').click();
      await botao('Importar da planilha').click();
      await page.locator('#regColar').fill('1\t2026');
      await botao('Simular').click();
      await responder(page, 'simularRegulatorioImportacao', { ok: true, tipo: 'cartas', resumo: { nova: 2, existe: 1, diverge: 1, repetida: 0, invalida: 0, sem_vinculo: 0 }, semVinculo: [{ texto: 'Alfa "X"', linhas: 2 }],
        itens: [{ linha: 4, numero: '12', ano: '2026', estudoTexto: 'ALFA', assunto: 'EAG', situacao: 'diverge', motivo: 'Diferente no app: assunto', avisos: [] }] });
      await foto('importacao');
      await page.locator('#regVinc0').selectOption('P1');
      await botao('Importar 2 linhas novas').click();
      assert.match(await page.locator('#regModalStatus').innerText(), /Simule de novo/);
      await botao('Simular de novo').click();
      assert.deepEqual((await ultima(page, 'simularRegulatorioImportacao')).vinculos, [{ texto: 'Alfa "X"', projetoId: 'P1' }]);
      await responder(page, 'simularRegulatorioImportacao', { ok: true, tipo: 'cartas', resumo: { nova: 2 }, semVinculo: [], itens: [] });
      await botao('Importar 2 linhas novas').click();
      assert.deepEqual(await ultima(page, 'confirmarRegulatorioImportacao'), { novasEsperadas: 2, tipo: 'cartas', texto: '1\t2026', vinculos: [{ texto: 'Alfa "X"', projetoId: 'P1' }] });
      await responder(page, 'confirmarRegulatorioImportacao', { ok: true, message: '2 cartas importadas.' });

      // Prazos: todas as linhas aparecem para conferência antes de importar.
      await responder(page, 'getRegulatorioPainel', painel({ cartas: [Object.assign(painel().cartas[0], { origem: 'importada' })] }));
      assert.match(await page.locator('#regLista').innerText(), /Não informado/);
      await page.locator('#regTabEstudos').click();
      await semRolagemLateral('Estudos com importações');
      await botao('Importar prazos').click();
      assert.match(await page.locator('#modalRegulatorio').innerText(), /última data é o próximo relatório/);
      await page.locator('#regColar').fill('ALFA\t26/01/2027');
      await botao('Simular').click();
      await responder(page, 'simularRegulatorioImportacao', { ok: true, tipo: 'prazos', resumo: { nova: 1 }, semVinculo: [],
        itens: [{ linha: 1, estudoTexto: 'ALFA', assunto: 'próximo em 26/01/2027', situacao: 'nova', motivo: '', avisos: ['12 meses da aprovação, 26/01/2026'] }] });
      assert.match(await page.locator('#regSimulacao').innerText(), /12 meses da aprovação/);
      await foto('importacao-prazos');
      await botao('Importar 1 linha nova').click();
      await responder(page, 'confirmarRegulatorioImportacao', { ok: true, message: '1 linha importada.' });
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
