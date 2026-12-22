'use strict';
/* global document, window, FARMACIA_STOCK, FARMACIA_CYCLE, renderFarmaciaEstoque, farmaciaCountSheetHtml, farmaciaCountRecordHtml, farmaciaCycleNavigate, farmaciaOpenPosition, farmaciaAccountRows, pending */
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {loadPlaywright}=require('../helpers/playwright-runtime');
const {cycleData,cycleFixture}=require('../helpers/farmacia-cycle-browser-fixture');

async function capture(page,name,width){const dir=process.env.PLAYWRIGHT_ARTIFACTS_DIR||path.join(os.tmpdir(),'ips-agenda-playwright');fs.mkdirSync(dir,{recursive:true});await page.screenshot({animations:'disabled',fullPage:true,path:path.join(dir,'farmacia-contagem-'+name+'-'+width+'.png')});}

// IN1: 100 disponíveis e 10 bloqueados; RET1: 5 retornados; KIT1: kit em outro armário, em avaliação; IN2: em transporte.
function countData(overrides={}) {
  const data=cycleData(),base=data.positions[0];
  data.products.push({id:'PRK',name:'Kit fictício',category:'medicine',presentation:'Seringa',unit:'kit',control:'kit',supplySource:'sponsor',storage:{min:2,max:8,instructions:''}});
  data.storageUnits.push({id:'UNIT-2',code:'IPS RF-02',model:'Refrigerador',room:'Farmácia',min:2,max:8,status:'active',positions:['Prateleira 1'],probes:[]});
  data.positions.push({...base,id:'KIT1',revision:'KIT1',productId:'PRK',lot:'K-9',kit:'7001',location:'IPS RF-02 → Prateleira 1',locationRef:{unitId:'UNIT-2',position:'Prateleira 1'},physical:1,available:0,pending:1,blocked:0},
    {...base,id:'IN2',revision:'IN2',lot:'DEMO-002',physical:4,available:0,blocked:0,inTransit:4});
  return {...data,counts:[],...overrides};
}
const load=(page,data)=>page.evaluate(d=>{FARMACIA_STOCK.data=d;renderFarmaciaEstoque(d);},data);

test('contagem física: folha, lançamento às cegas, divergência, saldo que mudou e registro',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{for(const width of [1536,1280,390]){
    const {page,errors}=await cycleFixture(browser,width);
    await load(page,countData());
    await capture(page,'estoque',width);
    await page.locator('#farmaciaCountAction').click();
    const pane=page.locator('#farmaciaCyclePane');
    assert.match(await pane.textContent(),/Nenhuma contagem registrada/);
    assert.equal(await page.locator('#farmaciaCycleTab-overview').getAttribute('aria-selected'),'true');
    await page.getByRole('button',{name:'Nova contagem'}).click();
    // Uma linha por situação; o que está em transporte fica de fora, com aviso.
    assert.equal(await pane.locator('[data-count-row]').count(),4);
    assert.match(await pane.textContent(),/1 registro em transporte fica de fora/);
    assert.equal(await pane.locator('td.farmacia-count-saldo').first().isVisible(),false,'saldo oculto por padrão');
    await page.check('#farmaciaCountShow');assert.equal(await pane.locator('td.farmacia-count-saldo').first().isVisible(),true);await page.uncheck('#farmaciaCountShow');

    const available=pane.locator('[data-count-key="IN1|available"]'),blocked=pane.locator('[data-count-key="IN1|blocked"]'),kit=pane.locator('[data-count-key="KIT1|pending"]');
    await blocked.fill('10');
    assert.match(await pane.locator('[data-count-row="IN1|blocked"]').textContent(),/Confere/);
    await available.fill('98');
    assert.match(await pane.locator('[data-count-row="IN1|available"]').textContent(),/Diferença −2 comprimidos · sistema 100/);
    assert.equal(await page.locator('#farmaciaCountProgress').textContent(),'2 de 4 itens contados · 1 divergência');
    await page.fill('#farmaciaCountResponsible','Equipe fictícia');
    if(width===390){assert.equal(await pane.locator('.farmacia-count-table').evaluate(t=>t.scrollWidth<=t.parentElement.clientWidth),true,'itens empilhados no celular');await blocked.scrollIntoViewIfNeeded();}
    await capture(page,'lancamento',width);

    // Validações sem chamar o servidor.
    const submit=page.getByRole('button',{name:'Registrar contagem'}),status=page.locator('#farmaciaCountStatus');
    await kit.fill('2');await submit.click();assert.match(await status.textContent(),/informe 1 se encontrou/);await kit.fill('');
    await submit.click();assert.match(await status.textContent(),/justificativa de cada divergência/);
    await pane.locator('[data-count-reason="IN1|available"]').fill('Dois comprimidos quebrados');
    await submit.click();assert.match(await status.textContent(),/Confirme a contagem/);
    assert.equal(await page.evaluate(()=>pending.length),0);

    // Trocar de local e buscar não perdem o digitado.
    await page.selectOption('#farmaciaCountUnit','UNIT-2');assert.equal(await pane.locator('[data-count-row]').count(),1);
    await page.selectOption('#farmaciaCountUnit','');assert.equal(await available.inputValue(),'98');
    await page.fill('#farmaciaCountSearch','7001');assert.equal(await pane.locator('[data-count-row]:visible').count(),1);await page.fill('#farmaciaCountSearch','');
    // Enter vai ao próximo item, sem enviar.
    await available.focus();await page.keyboard.press('Enter');assert.notEqual(await page.evaluate(()=>document.activeElement.dataset.countKey),'IN1|available');

    // Folha em branco não revela o saldo; com a opção, mostra.
    const sheets=await page.evaluate(()=>[farmaciaCountSheetHtml('',false),farmaciaCountSheetHtml('',true)]);
    assert.doesNotMatch(sheets[0],/Saldo do sistema|100 comprimidos/);assert.match(sheets[1],/Saldo do sistema.*100 comprimidos/s);

    await page.locator('#farmaciaCountForm [name="confirmed"]').check();await submit.click();
    let call=await page.evaluate(()=>{const c=pending[pending.length-1];return {method:c.method,payload:c.args[0]};});
    assert.equal(call.method,'registrarContagemFarmacia');
    assert.deepEqual(call.payload.items,[{positionId:'IN1',from:'available',expected:100,counted:98,reason:'Dois comprimidos quebrados'},{positionId:'IN1',from:'blocked',expected:10,counted:10,reason:''}]);
    const requestId=call.payload.requestId;

    // Saldo mudou: atualiza e mantém o que foi contado.
    await page.evaluate(()=>pending.pop().failure({message:'O saldo mudou durante a contagem: Medicamento fictício.'}));
    await page.getByRole('button',{name:'Atualizar saldos e manter a contagem'}).click();
    const changed=countData();Object.assign(changed.positions[0],{physical:108,available:98,revision:'NEW'});
    await page.evaluate(d=>{const c=pending.pop();if(c.method!=='getFarmaciaEstoque')throw new Error(c.method);c.success(d);},changed);
    assert.equal(await available.inputValue(),'98');
    assert.match(await pane.locator('[data-count-row="IN1|available"]').textContent(),/Confere/);
    await available.fill('97');await pane.locator('[data-count-reason="IN1|available"]').fill('Um quebrado');
    await page.locator('#farmaciaCountForm [name="confirmed"]').check();await submit.click();
    call=await page.evaluate(()=>({payload:pending[pending.length-1].args[0]}));
    assert.equal(call.payload.items[0].expected,98);assert.equal(call.payload.requestId,requestId);
    await page.evaluate(()=>pending.pop().success({ok:true,id:'FCT-1',number:'CNT-2026-001',divergences:1}));
    const event={author:'farm@example.invalid',registeredAt:'2026-10-26T15:00:00.000Z'};
    const saved=countData({counts:[{id:'FCT-1',...event,data:{number:'CNT-2026-001',occurredOn:'2026-10-26',responsible:'Equipe <b>fictícia</b>',checkedBy:'',unitId:'',note:'Contagem mensal',uncounted:2,items:[['IN1','available',98,97],['IN1','blocked',10,10]]}}]});
    Object.assign(saved.positions[0],{physical:107,available:97});
    saved.movements.push({id:'FAJ-1',type:'ADJUSTMENT',...event,adjustmentDelta:-1,data:{positionId:'IN1',kind:'recount',from:'available',quantity:97,occurredOn:'2026-10-26',responsible:'Equipe fictícia',reason:'Um quebrado',document:'CNT-2026-001',countId:'FCT-1'}});
    await page.evaluate(d=>pending.pop().success(d),saved);
    const row=await pane.locator('tbody tr').first().textContent();
    assert.match(row,/CNT-2026-001/);assert.match(row,/2 itens contados/);assert.match(row,/1 divergência/);assert.match(row,/2 não contados/);
    assert.equal(await pane.locator('tbody b').count(),0,'texto digitado não vira HTML');
    await capture(page,'lista',width);
    const doc=await page.evaluate(()=>farmaciaCountRecordHtml('FCT-1'));
    assert.match(doc,/CNT-2026-001/);assert.match(doc,/−1 comprimido/);assert.match(doc,/Um quebrado/);assert.match(doc,/Equipe &lt;b/);
    if(width===1536)for(const [name,html] of [['folha',sheets[0]],['registro',doc]]){const p=await browser.newPage({viewport:{width:1000,height:900}});await p.setContent(html);await capture(p,name,width);await p.close();}

    // Ajuste avulso no estudo: perda e recontagem, sem consumo.
    await page.evaluate(()=>{farmaciaCycleNavigate('overview');farmaciaOpenPosition('KIT1');});
    assert.deepEqual(await page.locator('#farmaciaAdjustmentKind option').evaluateAll(o=>o.map(x=>x.value)),['loss','recount']);
    assert.equal(await page.locator('#farmaciaAdjustmentFrom').inputValue(),'pending');
    // Material consumido no centro: o estudo oferece Consumo e a contabilidade mostra coluna própria.
    const site=countData(),material={...site.products[0],id:'SITE',name:'Equipo fictício',category:'material',materialUse:'site',unit:'unidade'};
    site.products.push(material);site.positions.push({...site.positions[0],id:'EQ1',revision:'EQ1',productId:'SITE',lot:'EQ-1',physical:7,available:7,blocked:0});
    site.movements.push({id:'EQ1',type:'INITIAL',...event,data:{productId:'SITE',lot:'EQ-1',physical:10,countedOn:'2026-10-20'}},
      {id:'FAJ-9',type:'ADJUSTMENT',...event,adjustmentDelta:-3,data:{positionId:'EQ1',kind:'consumption',from:'available',quantity:3,occurredOn:'2026-10-26',responsible:'Equipe fictícia',reason:'Uso na visita',document:''}});
    await load(page,site);
    const account=await page.evaluate(()=>farmaciaAccountRows({from:'2026-10-01',to:'2026-10-31'}).find(r=>r.product.id==='SITE'));
    assert.deepEqual([account.received,account.consumed,account.adjusted,account.final],[10,3,0,7]);
    await page.evaluate(()=>{farmaciaOpenPosition('EQ1');});
    assert.deepEqual(await page.locator('#farmaciaAdjustmentKind option').evaluateAll(o=>o.map(x=>x.value)),['consumption','loss','recount']);
    await capture(page,'consumo',width);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'sem rolagem lateral da página');
    assert.deepEqual(errors,[]);await page.close();
  }}finally{await browser.close();}
});

test('contagem: quem só consulta vê a lista, sem lançar; sair com contagem digitada pede confirmação',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);
    await load(page,countData({farmaciaAccess:'read'}));
    await page.locator('#farmaciaCountAction').click();
    assert.equal(await page.getByRole('button',{name:'Nova contagem'}).count(),0);
    await load(page,countData());
    await page.getByRole('button',{name:'Nova contagem'}).click();
    await page.locator('[data-count-key="IN1|available"]').fill('100');
    await page.locator('#farmaciaCycleTab-dispense').click();
    assert.equal(await page.evaluate(()=>FARMACIA_CYCLE.pane),'count');
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});
