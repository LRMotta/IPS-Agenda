'use strict';
/* global monitorTelefoneTexto, abrirFormMonitor, filtrarMonitores, document, window, FARMACIA_STOCK, renderFarmaciaEstoque, farmaciaEstoqueReset, farmaciaCycleNavigate */
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {loadPlaywright}=require('../helpers/playwright-runtime');
const {cycleFixture,cycleData}=require('../helpers/farmacia-cycle-browser-fixture');
const {contentAccessibilitySource}=require('../helpers/content-accessibility-source');
const {installMaterialIcons}=require('../helpers/material-icons');
const {prepContent}=require('../helpers/farmacia-preparo-fixture');

const dir=process.env.PLAYWRIGHT_ARTIFACTS_DIR||path.join(os.tmpdir(),'ips-agenda-playwright');fs.mkdirSync(dir,{recursive:true});
const capture=(page,name)=>page.screenshot({animations:'disabled',fullPage:true,path:path.join(dir,'farmacia-contatos-'+name+'.png')});
const protocol=(content)=>({id:'FPP-1',version:1,registeredAt:'2026-10-20T12:00:00.000Z',author:'farm@example.invalid',content,history:[{version:1,registeredAt:'2026-10-20T12:00:00.000Z',author:'farm@example.invalid',reason:''}]});
const result=(extra={})=>({studyId:'P1',restricted:false,monitors:[],unresolved:0,canRegister:true,...extra});
const block=(page)=>page.locator('.farmacia-prep-contatos');
const answer=(page,value)=>page.evaluate(v=>window.contactsPending.shift().success(v),value);
async function open(browser,width,data) {
  const f=await cycleFixture(browser,width);await installMaterialIcons(f.page);
  await f.page.addStyleTag({content:'.material-symbols-outlined{font-size:18px!important}'});
  await f.page.evaluate(d=>{FARMACIA_STOCK.data=d;renderFarmaciaEstoque(d);},data);
  await f.page.locator('[data-pane="protocol"]').click();
  return f;
}

test('Contatos e IRT: monitores Blinded/Unblinded, IRT do protocolo, escape de HTML e nova tentativa',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{for(const width of [1536,390]){
    const {page,errors}=await open(browser,width,cycleData({prepProtocol:protocol(prepContent({irtSystem:'Suvoda',irtActions:'Confirmar recebimento',logDescription:'Subject <b>LOG</b>'}))}));
    assert.deepEqual(await page.evaluate(()=>window.contactsPending.map(c=>[c.method,c.args])),[['getFarmaciaContatosEstudo',['P1',false]]]);
    assert.match(await block(page).innerText(),/Carregando monitores[\s\S]*Suvoda[\s\S]*Confirmar recebimento[\s\S]*Subject <b>LOG<\/b>/);
    await page.evaluate(()=>window.contactsPending.shift().failure(new Error('Falha simulada.')));
    assert.match(await block(page).innerText(),/Não foi possível carregar os monitores\. Falha simulada\./);
    await page.getByRole('button',{name:'Tentar novamente'}).click();
    await answer(page,result({unresolved:1,monitors:[{name:'Ana <img src=x onerror=alert(1)>',email:'ana@example.invalid',phone:'54999990000',unblinded:false},{name:'Bia Demo',email:'',phone:'',unblinded:true}]}));
    const items=page.locator('.farmacia-prep-contatos li');
    assert.equal(await items.count(),2);assert.equal(await page.locator('.farmacia-prep-contatos img').count(),0);
    assert.match(await items.nth(0).innerText(),/Ana <img[\s\S]*Blinded[\s\S]*ana@example\.invalid/);assert.match(await items.nth(1).innerText(),/Bia Demo[\s\S]*Unblinded[\s\S]*Sem contato cadastrado/);
    assert.equal(await items.nth(0).locator('a[href="mailto:ana@example.invalid"]').count(),1);assert.equal(await items.nth(0).locator('a[href="tel:+5554999990000"]').count(),1);
    const [a,b]=await items.evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y};}));
    if(width>=1000){assert.equal(a.y,b.y);assert.ok(b.x>a.x);}else{assert.equal(a.x,b.x);assert.ok(b.y>a.y);}
    assert.match(await block(page).innerText(),/1 monitor cita este estudo por um nome ou código repetido/);
    assert.equal(await page.getByRole('button',{name:'Cadastrar monitor'}).count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true);await capture(page,'lista-'+width);
    // Voltar à aba reaproveita a resposta desta leitura do estoque.
    await page.evaluate(()=>{farmaciaCycleNavigate('overview');farmaciaCycleNavigate('protocol');});
    assert.equal(await items.count(),2);assert.equal(await page.evaluate(()=>window.contactsPending.length),0);
    assert.deepEqual(errors,[]);await page.close();
  }}finally{await browser.close();}
});

test('Contatos e IRT: troca de estudo ou de classe descarta a resposta anterior',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await open(browser,1280,cycleData());
    const switchTo=(studyId,restricted,data)=>page.evaluate(([id,r,d])=>{farmaciaEstoqueReset();document.getElementById('farmaciaStudy').value=id;FARMACIA_STOCK.studyId=id;FARMACIA_STOCK.restricted=r;FARMACIA_STOCK.data=d;renderFarmaciaEstoque(d);if(id!=='@IPS_COMMON')farmaciaCycleNavigate('protocol');},[studyId,restricted,data]);
    await switchTo('P2',false,cycleData({study:{id:'P2',nome:'Outro estudo fictício'}}));
    await answer(page,result({monitors:[{name:'Monitor de P1',email:'',phone:'',unblinded:false}]}));
    assert.doesNotMatch(await block(page).innerText(),/Monitor de P1/);assert.match(await block(page).innerText(),/Carregando/);
    await switchTo('P2',true,cycleData({study:{id:'P2',nome:'Outro estudo fictício'}}));
    await answer(page,result({studyId:'P2',monitors:[{name:'Resposta da classe comum',email:'',phone:'',unblinded:false}]}));
    assert.doesNotMatch(await block(page).innerText(),/Resposta da classe comum/);
    assert.deepEqual(await page.evaluate(()=>window.contactsPending[0].args),['P2',true]);
    await answer(page,result({studyId:'P2',restricted:true,monitors:[{name:'Monitor atual',email:'',phone:'',unblinded:true}]}));
    assert.match(await block(page).innerText(),/Monitor atual/);
    // O estoque Geral não tem Preparo nem consulta contatos.
    await switchTo('@IPS_COMMON',false,cycleData({study:{id:'@IPS_COMMON',nome:'Geral (Farmácia)'}}));
    assert.equal(await page.locator('[data-pane="protocol"]').count(),0);
    assert.equal(await page.evaluate(()=>window.contactsPending.length),0);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

test('estado vazio: Cadastrar monitor abre Cadastros › Monitores com o projeto escolhido; readonly não vê',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await open(browser,1280,cycleData());
    await answer(page,result({canRegister:false}));
    assert.match(await block(page).innerText(),/Nenhum monitor vinculado a este estudo/);
    assert.equal(await page.getByRole('button',{name:'Cadastrar monitor'}).count(),0);
    // Rota, bootstrap e formulário reais de Cadastros › Monitores.
    await page.addScriptTag({content:`
      var CURRENT_ACCESS={ok:true,role:'readonly',farmaciaAccess:'manage'},CADASTROS_BOOTSTRAP_CACHE={},CADASTROS_BOOTSTRAP_IN_FLIGHT={},CADASTROS_BOOTSTRAP_CACHE_TTL_MS=60000,APP_USER_NAVIGATED=false;
      var _monitores=[],_monProjetos=[],_monNovoProjetoId='',_autocompleteProjetoAtivo={},CodexAccessRules={isModuleVisible:function(){return true;}};
      function isEmbeddedModuleEnabled(){return false;} function setCurrentPage(p){return currentPage=p;} function getRoutePageConfig(p){return {label:p,icon:''};}
      function resetAppScrollPosition(){} function updateFloatingAddButton(){} function snack(){} function atualizarAgendaMonitoresAposCadastro(){}
      function codexRunSearchFilter(id,key,fn){fn();}
      ${contentAccessibilitySource(['irPara','abrirNovoMonitorDoProjeto','carregarMonitores','getCadastrosBootstrapCached','cadastroBootstrapCacheValid','sortCadastroByField','appServerRun','appRequiredFeedback','appSetButtonBusy','limparErro','codexNormText','normSelectValue','formatarTelefoneBrasileiro','telefoneBrasileiroCompleto','monitorTelefoneTexto','bindTableRecordActions',
        'preencherSelectMonitorProjeto','monitorProjetoSelecionado','ativarAutocompleteProjeto','limparAutocompleteProjetoVazio','opcoesAutocompleteProjeto','renderAutocompleteProjeto','selecionarAutocompleteProjeto','sincronizarAutocompleteProjeto','navegarAutocompleteProjeto',
        'monitorUnblindedValor','monitorProjetosDetalhes','monitorProjetos','renderMonitores','filtrarMonitores','renderTabelaMonitores','abrirFormMonitor','salvarMonitorApp'])}
      function normAgenda(v){return normSelectValue(v);}
    `});
    await page.evaluate(()=>window.abrirNovoMonitorDoProjeto('P1'));assert.equal(await page.evaluate(()=>window.currentPage),'farmacia','sem perfil de escrita o atalho não navega');
    await page.evaluate(()=>{window.CURRENT_ACCESS.role='user';const d={...FARMACIA_STOCK.data};FARMACIA_STOCK.data=d;renderFarmaciaEstoque(d);});
    await answer(page,result());await capture(page,'vazio');
    await page.getByRole('button',{name:'Cadastrar monitor'}).click();
    assert.equal(await page.locator('#page-monitores').isVisible(),true);assert.equal(await page.locator('#page-farmacia').isVisible(),false);
    const boot={projetos:[{id:'P0',nome:'HOMÔNIMO',codigo:'COD-0'},{id:'P1',nome:'HOMÔNIMO',codigo:'COD-1'}],data:[
      {id:'MON-1',nome:'Ana',email:'',telefone:'',projeto1:'HOMÔNIMO',unblinded1:'Sim',idProjeto1:'',vinculos:[{slot:1,projeto:'HOMÔNIMO',idProjeto:'',unblinded:'Sim',naoResolvido:true}]}]};
    await page.evaluate(b=>{const call=window.pending.pop();if(call.method!=='getCadastrosBootstrapData'||call.args[0]!=='monitores')throw new Error(call.method);call.success(b);},boot);
    assert.equal(await page.locator('#modalMonitor').evaluate(el=>el.classList.contains('open')),true);
    assert.equal(await page.locator('#monProjeto1').inputValue(),'P1');assert.equal(await page.locator('#monProjeto1AutocompleteInput').inputValue(),'HOMÔNIMO');await capture(page,'cadastro');
    await page.locator('#monNome').fill('Monitor fictício');
    // Telefone com máscara do app; sem DDD não salva, vazio é aceito.
    const phone=page.locator('#monTelefone');await phone.pressSequentially('32181234');await page.locator('#btnSalvarMonitor').click();
    assert.equal(await page.evaluate(()=>window.pending.length),0);assert.equal(await page.locator('#errMonTelefone').isVisible(),true);
    await phone.fill('');await phone.pressSequentially('54999991234');assert.equal(await phone.inputValue(),'(54) 99999 1234');assert.equal(await page.locator('#errMonTelefone').isVisible(),false);
    await capture(page,'telefone');await page.locator('#btnSalvarMonitor').click();
    const saved=await page.evaluate(()=>{const c=window.pending.pop();c.success('ok');return {method:c.method,data:c.args[0]};});
    assert.equal(saved.method,'salvarDadosMonitor');assert.deepEqual([saved.data.projeto1,saved.data.idProjeto1,saved.data.projeto2,saved.data.idProjeto2],['HOMÔNIMO','P1','','']);assert.equal(saved.data.telefone,'(54) 99999 1234');
    // Recarga após salvar não reabre o formulário, e o vínculo ambíguo aparece sinalizado.
    await page.evaluate(b=>window.pending.pop().success(b),boot);
    assert.equal(await page.locator('#modalMonitor').evaluate(el=>el.classList.contains('open')),false);
    assert.match(await page.locator('#bodyMonitores').innerText(),/HOMÔNIMO · Unblinded · não identificado/);
    await page.locator('#bodyMonitores [data-record-action="edit"]').click();
    assert.equal(await page.locator('#monProjeto1').inputValue(),'rotulo:HOMÔNIMO');
    // Cadastros antigos: completo ganha a máscara; sem DDD ou estrangeiro aparece como gravado, sem perder dígitos.
    assert.deepEqual(await page.evaluate(()=>['54999991234','+55 (54) 3218-1234','3218-1234','+1 415 555 0100','(54) 3218-1234 r. 22','',null].map(monitorTelefoneTexto)),
      ['(54) 99999 1234','(54) 3218 1234','3218-1234','+1 415 555 0100','(54) 3218-1234 r. 22','','']);
    await page.evaluate(()=>abrirFormMonitor({id:'MON-2',nome:'Bia',telefone:'3218-1234',projeto1:'HOMÔNIMO',idProjeto1:'P1'}));
    assert.equal(await phone.inputValue(),'3218-1234');await page.locator('#btnSalvarMonitor').click();
    assert.equal(await page.evaluate(()=>window.pending.pop().args[0].telefone),'3218-1234','telefone antigo sem alteração não bloqueia a edição');
    // Busca por dígitos encontra o telefone gravado com ou sem máscara.
    assert.deepEqual(await page.evaluate(()=>{window._monitores=[{id:'A',nome:'Com máscara',telefone:'(54) 99999 1234'},{id:'B',nome:'Sem máscara',telefone:'54988887777'}];
      return ['5499999','(54) 98888','maria'].map(q=>{document.getElementById('searchMonitores').value=q;filtrarMonitores(true);return document.getElementById('bodyMonitores').innerText.match(/(Com|Sem) máscara/g);});}),[['Com máscara'],['Sem máscara'],null]);
    assert.deepEqual(errors,['Atencao: preencha os campos obrigatorios: Telefone com DDD.'],'só o aviso do telefone sem DDD');
  }finally{await browser.close();}
});
