'use strict';
/* global document, window, FARMACIA_STOCK, FARMACIA_CYCLE, renderFarmaciaEstoque, farmaciaEstoqueReset, appHasUnsavedChanges */
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {loadPlaywright}=require('../helpers/playwright-runtime');
const {cycleFixture,cycleData}=require('../helpers/farmacia-cycle-browser-fixture');
const {installMaterialIcons}=require('../helpers/material-icons');

// Farmácia › Previsão de dispensações no estudo aberto: regra (Preparo) e participante (Participantes).
const dir=process.env.PLAYWRIGHT_ARTIFACTS_DIR||path.join(os.tmpdir(),'ips-agenda-playwright');fs.mkdirSync(dir,{recursive:true});
const capture=(page,name)=>page.screenshot({animations:'disabled',fullPage:true,path:path.join(dir,'farmacia-previsao-'+name+'.png')});
const fits=page=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth);
const load=(page,data)=>page.evaluate(d=>{window.pending.length=0;FARMACIA_STOCK.data=d;renderFarmaciaEstoque(d);},data);
const rule={id:'FPD-1',mode:'interval',intervalDays:21,quantity:30,leadDays:14};
const person=extra=>({participantId:'CAD-014',participant:'DEMO-014',revision:'',basisId:'DISP1',lastDate:'2026-10-15',lastQuantity:30,useDays:20,state:'active',reason:'',adjusted:false,quantity:30,firstDue:'2026-11-05',...extra});
const row=extra=>({date:'2026-11-05',source:'agenda',visit:'C2D1',late:false,from:'2026-10-15',participantId:'CAD-014',participant:'DEMO-014',quantity:30,missing:0,balance:70,expiring:0,...extra});
const forecast=(product={},extra={})=>({today:'2026-10-26',limits:{horizon:90,agendaDays:7,staleDays:30},agendaUnavailable:false,incomplete:[],products:[{studyId:'P1',restricted:false,studyLabel:'Estudo demonstrativo A',studyCode:'A',productId:'PR1',title:'Medicamento fictício',presentation:'Comprimidos de demonstração',unit:'comprimido',relevant:true,pending:0,usable:100,rule,rows:[row()],participants:[person()],...product}],...extra});
const answer=(page,result,failed)=>page.evaluate(([value,bad])=>{const call=window.forecastPending.pop();window.forecastPending.length=0;if(bad)call.failure(new Error(value));else call.success(value);return call.args;},[result,failed===true]);
const sent=page=>page.evaluate(()=>{const c=window.pending.find(x=>x.method==='salvarPrevisaoFarmacia');return c&&c.args[0];});
const settle=(page,error)=>page.evaluate(message=>{const i=window.pending.findIndex(x=>x.method==='salvarPrevisaoFarmacia'),c=window.pending.splice(i,1)[0];if(message)c.failure(new Error(message));else c.success({ok:true,id:'FPD-2'});},error||'');

async function open(browser,width){
  const opened=await cycleFixture(browser,width);await installMaterialIcons(opened.page);
  await opened.page.evaluate(()=>{window.snack=value=>{window.lastSnack=value;};});
  await load(opened.page,cycleData());return opened;
}

for(const width of [1280,390])test('Preparo: regra do medicamento, prévia, campos por tipo e falha preservada em '+width+' px',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await open(browser,width);
    await page.getByRole('tab',{name:'Preparo',exact:true}).click();
    const section=page.locator('#farmaciaForecastSection');
    assert.match(await section.innerText(),/Calculando previsão/);
    assert.deepEqual(await answer(page,'Fora do ar.',true),['P1',false]);
    assert.match(await section.innerText(),/Fora do ar/);
    await section.getByRole('button',{name:'Tentar novamente'}).click();
    await answer(page,forecast({rule:null,rows:[]}));
    assert.match(await section.innerText(),/Sem regra de previsão/);
    assert.equal(await section.getByRole('button',{name:/Incluir participante/}).count(),0,'inclusão só depois da regra');
    await section.getByRole('button',{name:/Definir regra/}).click();
    assert.equal(await page.evaluate(()=>document.activeElement.name),'mode');
    await page.getByLabel('A cada quantos dias').fill('21');
    assert.match(await page.locator('#farmaciaForecastPreview').innerText(),/1 participante · 30 comprimidos nos próximos 30 dias/);
    await page.getByLabel(/Quantidade habitual/).fill('30');await page.getByLabel(/Prazo de reposição/).fill('14');
    assert.equal(await fits(page),true);await capture(page,'regra-'+width);
    await page.getByLabel('Como prever').selectOption('use_end');
    assert.equal(await page.getByLabel('A cada quantos dias').isVisible(),false);
    await page.getByLabel('Como prever').selectOption('none');
    assert.equal(await page.getByLabel(/Quantidade habitual/).isVisible(),false);
    await page.getByLabel('Como prever').selectOption('interval');
    assert.equal(await page.evaluate(()=>appHasUnsavedChanges('farmaciaCyclePane')),true);
    await page.getByRole('button',{name:'Salvar regra'}).click();
    const call=await sent(page);
    assert.deepEqual(call.data,{kind:'rule',productId:'PR1',revision:'',mode:'interval',intervalDays:21,quantity:30,leadDays:14});
    await settle(page,'Falha simulada.');
    assert.match(await page.locator('#farmaciaForecastStatus').innerText(),/Falha simulada\. O que foi digitado continua/);
    assert.equal(await page.getByLabel('A cada quantos dias').inputValue(),'21');
    await page.getByRole('button',{name:'Salvar regra'}).click();
    assert.equal((await sent(page)).requestId,call.requestId,'nova tentativa é a mesma operação');
    await settle(page);
    assert.equal(await page.evaluate(()=>FARMACIA_CYCLE.form),null);
    assert.equal(await page.evaluate(()=>window.pending.some(c=>c.method==='getFarmaciaEstoque')),true,'relê o estoque');
    await load(page,cycleData());await answer(page,forecast());
    assert.match(await section.innerText(),/A cada 21 dias · 30 comprimidos por dispensação · reposição em 14 dias/);
    assert.equal(await fits(page),true);await capture(page,'preparo-'+width);
    await section.getByRole('button',{name:/Incluir participante/}).click();
    await page.evaluate(()=>{const i=window.pending.findIndex(c=>c.method==='getFarmaciaParticipantes');window.pending.splice(i,1)[0].success({participants:[{id:'CAD-014',label:'DEMO-014'},{id:'CAD-020',label:'DEMO-020'}]});});
    assert.deepEqual(await page.locator('#farmaciaCycle-participantId option').allInnerTexts(),['Selecione o participante','DEMO-020']);
    await page.locator('#farmaciaCycle-participantId').selectOption('CAD-020');await page.getByLabel('Data da primeira dispensação').fill('2026-11-03');
    await page.getByRole('button',{name:'Incluir',exact:true}).click();
    assert.deepEqual((await sent(page)).data,{kind:'participant',productId:'PR1',revision:'',participantId:'CAD-020',action:'adjust',basisId:'',nextDate:'2026-11-03',quantity:30,reason:''});
    // Troca de estudo durante a gravação: a resposta antiga não mexe na tela nova.
    await page.evaluate(()=>{const c=window.pending.find(x=>x.method==='salvarPrevisaoFarmacia');farmaciaEstoqueReset();window.pending.length=0;c.success({ok:true});});
    assert.equal(await page.evaluate(()=>window.pending.length),0);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

for(const width of [1280,390])test('Participantes: próxima dispensação, ajuste, suspensão e reativação em '+width+' px',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await open(browser,width);
    await page.getByRole('tab',{name:'Participantes',exact:true}).click();
    if(!await page.locator('#farmaciaForecastParticipant').count())await page.locator('#farmaciaCyclePane').getByText('DEMO-014').first().click();
    const block=page.locator('#farmaciaForecastParticipant');
    await answer(page,forecast());
    assert.match(await block.innerText(),/05\/11\/2026 · 30 comprimidos[\s\S]*C2D1[\s\S]*Previsão ativa[\s\S]*Agendada/);
    assert.equal(await fits(page),true);await capture(page,'participante-'+width);
    await block.getByRole('button',{name:/^Ajustar/}).click();
    assert.equal(await page.getByLabel('Data prevista').inputValue(),'2026-11-05');
    await page.getByLabel('Data prevista').fill('2026-11-09');assert.equal(await fits(page),true);await capture(page,'ajuste-'+width);
    await page.getByRole('button',{name:'Salvar ajuste'}).click();
    assert.deepEqual((await sent(page)).data,{kind:'participant',productId:'PR1',revision:'',participantId:'CAD-014',action:'adjust',basisId:'DISP1',nextDate:'2026-11-09',quantity:30,reason:''});
    await settle(page);await load(page,cycleData());
    await answer(page,forecast({participants:[person({revision:'FPD-2',adjusted:true})],rows:[row({date:'2026-11-09',source:'adjusted',visit:''})]}));
    assert.match(await block.innerText(),/Data ajustada pela Farmácia[\s\S]*Ajustada[\s\S]*Desfazer ajuste/);
    await block.getByRole('button',{name:/^Suspender previsão/}).click();
    await page.locator('#farmaciaCycle-reason').fill('   ');await page.getByRole('button',{name:'Suspender',exact:true}).click();
    assert.match(await page.locator('#farmaciaForecastStatus').innerText(),/Informe o motivo/);
    await page.locator('#farmaciaCycle-reason').fill('Pausa do tratamento');await page.getByRole('button',{name:'Suspender',exact:true}).click();
    const suspend=(await sent(page)).data;assert.deepEqual([suspend.action,suspend.revision,suspend.reason],['suspend','FPD-2','Pausa do tratamento']);
    await settle(page);await load(page,cycleData());
    await answer(page,forecast({participants:[person({revision:'FPD-3',state:'suspended',reason:'<b>Pausa</b>'})],rows:[]}));
    assert.match(await block.innerText(),/Fora da previsão: suspensa: <b>Pausa<\/b>/);
    await block.getByRole('button',{name:/^Reativar previsão/}).click();
    assert.equal((await sent(page)).data.action,'resume');assert.equal(await block.getByRole('button',{name:/^Reativar/}).isDisabled(),true);
    await settle(page);
    // Consulta e tratamento encerrado: sem botões.
    await load(page,cycleData({farmaciaAccess:'read'}));await answer(page,forecast());
    assert.equal(await block.getByRole('button').count(),0);
    await load(page,cycleData());await answer(page,forecast({participants:[person({state:'ended',reason:'Descontinuado'})],rows:[]}));
    assert.match(await block.innerText(),/Fora da previsão: Descontinuado/);assert.equal(await block.getByRole('button').count(),0);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});
