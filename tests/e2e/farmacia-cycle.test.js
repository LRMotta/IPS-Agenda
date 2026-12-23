'use strict';
/* global document, window, FARMACIA_STOCK, FARMACIA_CYCLE, farmaciaEstoqueReset, farmaciaLifecycleRender, renderFarmaciaEstoque, farmaciaCycleNavigate, farmaciaCycleDispenseOptions, farmaciaCycleOutstanding, appClearUnsavedChanges, farmaciaDocumentHtml, farmaciaAccountRows, farmaciaAccountPeriod, farmaciaAccountPrintHtml, farmaciaAccountParticipantRows */
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {loadPlaywright}=require('../helpers/playwright-runtime');
const {cycleFixture,cycleData}=require('../helpers/farmacia-cycle-browser-fixture');
const {installMaterialIcons}=require('../helpers/material-icons');

async function capture(page,name,width){const dir=process.env.PLAYWRIGHT_ARTIFACTS_DIR||path.join(os.tmpdir(),'ips-agenda-playwright');fs.mkdirSync(dir,{recursive:true});await page.screenshot({animations:'disabled',path:path.join(dir,'farmacia-ciclo-'+name+'-'+width+'.png')});}

test('ciclo visual filtra sem somar unidades e mostra contabilidade de origem e retorno em desktop/celular',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{for(const width of [1536,390]){
    const {page,errors}=await cycleFixture(browser,width);
    assert.equal(await page.locator('#farmaciaLifecycleSummary .farmacia-life-card').count(),7);
    assert.equal(await page.locator('#farmaciaSummary').isVisible(),false);
    assert.equal(await page.locator('[data-filter="all"] .stat-value').textContent(),'1');assert.equal(await page.locator('[data-filter="all"] .proj-stat-sub').textContent(),'lote / kit');
    await capture(page,'estoque',width);
    await page.locator('[data-filter="available"]').click();assert.equal(await page.locator('#farmaciaInventoryResults tr[data-farmacia-row]:visible').count(),1);
    await page.locator('[data-filter="blocked"]').click();assert.equal(await page.locator('#farmaciaInventoryResults tr[data-farmacia-row]:visible').count(),2);
    await page.locator('[data-filter="all"]').click();await page.locator('#farmaciaSearch').fill('inexistente');assert.equal(await page.locator('#farmaciaSearchEmpty').isVisible(),true);
    await page.locator('#farmaciaSearch').fill('');await page.locator('[data-farmacia-position="IN1"] .farmacia-cycle-link').click();
    assert.equal(await page.locator('.farmacia-cycle-event').count(),4);assert.equal(await page.locator('#farmaciaLifecycleSummary').isVisible(),true);assert.equal(await page.locator('#farmaciaLifecycleSummary [aria-pressed="true"]').count(),0);assert.match(await page.locator('.farmacia-cycle-balances').textContent(),/115/);await capture(page,'historico',width);
    await page.getByRole('tab',{name:'Contabilidade',exact:true}).click();assert.match(await page.locator('#farmaciaCyclePane tbody tr').last().textContent(),/115 comprimidos/);
    await page.locator('#farmaciaCyclePosition').selectOption('RET1');assert.match(await page.locator('#farmaciaCyclePane tbody tr').last().textContent(),/115 comprimidos/);
    await page.getByRole('tab',{name:'Documentos',exact:true}).click();assert.match(await page.locator('#farmaciaCyclePane').textContent(),/RET-DEMO-01/);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true);
    assert.deepEqual(errors,[]);await page.close();
  }}finally{await browser.close();}
});

test('ciclo do lote abre com uma linha por lote / kit, agrupada por produto, com busca e volta à lista',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{for(const width of [1536,390]){
    const {page,errors}=await cycleFixture(browser,width);await installMaterialIcons(page);
    const data=cycleData(),base=data.positions[0];
    data.products.push({...data.products[0],id:'PR0',name:'Água <b>fictícia</b>',presentation:'Ampola',unit:'ampola'});
    const add=(id,detail)=>data.positions.push({...base,id,revision:id,physical:3,available:3,blocked:0,...detail});
    // Hoje no fixture: 26/10/2026.
    add('ZERO',{lot:'A-ESG',expiry:'2026-12-01',physical:0,available:0});
    add('SOON',{lot:'C-PERTO',expiry:'2026-11-05'});
    add('OLD',{lot:'B-VENC',expiry:'2026-10-01',expired:true,available:0,blocked:3});
    add('W1',{productId:'PR0',lot:'AG-1',kit:'K-01',physical:1,available:1});add('W2',{productId:'PR0',lot:'AG-1',kit:'K-02',physical:1,available:0,pending:1});
    await page.evaluate(d=>{FARMACIA_STOCK.data=d;renderFarmaciaEstoque(d);},data);
    const calls=await page.evaluate(()=>window.pending.length);
    await page.locator('[data-pane="cycle"]').click();
    const pane=page.locator('#farmaciaCyclePane'),rows=pane.locator('tr[data-lot-position]'),search=page.locator('#farmaciaCycleLotsSearch');
    // Sem pulldown; IN1 e RET1 são o mesmo lote e a contagem é a do cartão.
    assert.equal(await pane.locator('select').count(),0);assert.equal(String(await rows.count()),await page.locator('[data-filter="all"] .stat-value').textContent());
    assert.deepEqual(await rows.locator('button').allTextContents(),['AG-1 Kit K-01','AG-1 Kit K-02','B-VENC','C-PERTO','DEMO-001','A-ESG']);
    assert.match(await pane.locator('tr.farmacia-account-group').first().textContent(),/^Água <b>fictícia<\/b> · 2 lotes \/ kits/);
    const row=text=>rows.filter({hasText:text}),chips=text=>row(text).locator('td').last().locator('.chip').allTextContents();
    assert.match(await row('DEMO-001').textContent(),/2 locais.*Gaveta 12.*Área segregada.*115 comprimidos/);assert.deepEqual(await chips('DEMO-001'),['Disponível: 100','Quarentena: 15']);
    assert.deepEqual(await chips('B-VENC'),['Vencido']);assert.equal(await row('B-VENC').getAttribute('class'),'reg-linha-vencida');
    assert.deepEqual(await chips('C-PERTO'),['Disponível']);assert.match(await row('C-PERTO').textContent(),/Vence em 10 dias/);
    assert.deepEqual(await chips('K-02'),['Aguardando avaliação']);assert.deepEqual(await chips('A-ESG'),['Esgotado']);assert.equal(await row('A-ESG').getAttribute('class'),'farmacia-account-esgotado');
    if(width===1536)assert.equal(await pane.locator('.farmacia-stock-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true);
    await capture(page,'lotes',width);
    // Busca enquanto digita, sem perder o foco.
    await search.pressSequentially('agua k-02');assert.equal(await rows.count(),1);assert.equal(await page.evaluate(()=>document.activeElement.id),'farmaciaCycleLotsSearch');
    assert.equal(await page.locator('#farmaciaCycleLotsStatus').textContent(),'1 de 6 lotes / kits');
    await search.fill('zzz');assert.match(await pane.locator('tr.empty-row').textContent(),/Nenhum lote ou kit encontrado/);
    // A linha inteira abre o ciclo pela entrada, não pelo retorno; o seletor traz só as posições do lote.
    await search.fill('demo-001');await row('DEMO-001').locator('td').nth(1).click();
    assert.match(await pane.locator('.farmacia-cycle-heading').textContent(),/Lote DEMO-001/);assert.equal(await page.evaluate(()=>document.activeElement.id),'farmaciaCycleLotsBack');
    assert.equal(await page.locator('#farmaciaCyclePosition').inputValue(),'IN1');assert.equal(await page.locator('#farmaciaCyclePosition option').count(),2);
    await capture(page,'lote-aberto',width);
    await page.getByRole('button',{name:'Todos os lotes',exact:true}).click();
    assert.equal(await search.inputValue(),'demo-001');assert.equal(await rows.count(),1);assert.equal(await page.evaluate(()=>document.activeElement.closest('tr').dataset.lotPosition),'IN1');
    await page.keyboard.press('Enter');assert.match(await pane.locator('.farmacia-cycle-heading').textContent(),/Lote DEMO-001/);
    // Estoque sem lotes: orientação, sem busca.
    await page.evaluate(d=>{FARMACIA_STOCK.data={...d,positions:[],movements:[]};farmaciaLifecycleRender();},data);
    assert.match(await pane.textContent(),/Nenhum lote ou kit neste estoque/);
    assert.equal(await page.evaluate(()=>window.pending.length),calls);assert.deepEqual(errors,[]);await page.close();
  }}finally{await browser.close();}
});

test('dispensação preserva formulário e requestId em falha e descarta respostas após trocar estudo',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);
    await page.locator('[data-pane="dispense"]').click();await page.getByRole('button',{name:'Registrar dispensação',exact:true}).click();
    assert.equal(await page.evaluate(()=>window.pending.at(-1).method),'getFarmaciaParticipantes');
    await page.evaluate(()=>window.pending.at(-1).success({participants:[{id:'CAD-014',label:'DEMO-014'}]}));
    await page.locator('[name="participantId"]').selectOption('CAD-014');await page.locator('[name="visit"]').fill('C2D1');
    assert.match(await page.locator('[name="guidePosition"] option[value="IN1"]').textContent(),/100 comprimidos disponíveis/);
    assert.equal(await page.locator('.farmacia-guide-remove').isVisible(),false);assert.equal(await page.locator('[name="platformReference"]').getAttribute('required'),null);
    await page.locator('[name="guidePosition"]').selectOption('IN1');await page.locator('[name="guideQuantity"]').fill('10');
    await page.getByRole('button',{name:'Adicionar item',exact:true}).click();assert.equal(await page.locator('.farmacia-guide-item').count(),2);
    assert.match(await page.locator('.farmacia-guide-item').nth(1).locator('[data-guide-label]').textContent(),/Item 2/);
    await page.locator('[name="guidePosition"]').nth(1).selectOption('IN1');await page.locator('[name="guideQuantity"]').nth(1).fill('5');await page.locator('[name="validThrough"]').fill('2026-11-10');await page.locator('[name="prescription"]').fill('PRESC-NOVA');await page.locator('[name="platformReference"]').fill('IRT-NOVA');await page.locator('[name="document"]').fill('DOC-NOVO');await page.locator('[name="confirmed"]').check();
    assert.equal(await page.locator('#farmaciaLifecycleSummary').isVisible(),false);
    await capture(page,'dispensacao',1536);const before=await page.evaluate(()=>window.pending.length);await page.locator('#farmaciaCycleForm [type="submit"]').click();
    assert.match(await page.locator('#farmaciaCycleSaveStatus').textContent(),/mais de uma vez/);assert.equal(await page.evaluate(()=>window.pending.length),before);
    await page.getByRole('button',{name:'Remover item 2',exact:true}).click();assert.equal(await page.locator('.farmacia-guide-item').count(),1);
    await page.locator('#farmaciaCycleForm [type="submit"]').click();
    const payload=await page.evaluate(()=>window.pending.at(-1).args[0]);assert.equal(payload.items.length,1);assert.equal(payload.items[0].revision,'OP-BLOCK');assert.equal(payload.items[0].quantity,10);assert.equal(payload.data.participantId,'CAD-014');assert.equal(payload.data.platformReference,'IRT-NOVA');
    await page.evaluate(()=>window.farmaciaStockRefresh());assert.equal(await page.locator('#confirmUnsaved').evaluate(node=>node.classList.contains('open')),false);assert.equal(await page.evaluate(()=>window.pending.at(-1).method),'registrarDispensacaoFarmacia');
    await page.evaluate(()=>window.pending.at(-1).failure({message:'Conflito de revisão'}));assert.equal(await page.locator('[name="guideQuantity"]').inputValue(),'10');assert.match(await page.locator('#farmaciaCycleSaveStatus').textContent(),/preservados/);
    await page.locator('#farmaciaCycleForm [type="submit"]').click();assert.equal(await page.evaluate(()=>window.pending.at(-1).args[0].requestId),payload.requestId);
    await page.evaluate(()=>{window.oldSave=window.pending.at(-1);farmaciaEstoqueReset();document.getElementById('farmaciaStudy').value='P2';window.oldSave.success({ok:true});});
    assert.equal(await page.locator('#farmaciaCyclePane').isVisible(),false);assert.equal(await page.locator('#farmaciaCycleForm').count(),0);
    await page.evaluate(data=>{FARMACIA_STOCK.studyId='P1';document.getElementById('farmaciaStudy').value='P1';FARMACIA_STOCK.data=data;renderFarmaciaEstoque(data);},cycleData({farmaciaAccess:'read'}));
    await page.locator('[data-pane="dispense"]').click();assert.equal(await page.getByRole('button',{name:'Registrar dispensação',exact:true}).count(),0);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

test('retorno calcula adesão acumulada e envia posição segregada; transporte mostra excursão e mantém revisão',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);
    await page.locator('[data-pane="return"]').click();await page.getByRole('button',{name:'Registrar retorno',exact:true}).click();await page.locator('[name="dispenseId"]').selectOption('DISP1');
    await page.locator('[name="returnTo"]').selectOption('quarantine');
    await page.locator('[name="quantity"]').fill('5');await page.locator('[name="unitId"]').selectOption('UNIT-1');await page.locator('[name="position"]').selectOption('Área segregada');
    await page.locator('[name="calculateAdherence"]').check();await page.locator('[name="dailyDose"]').fill('2');await page.locator('[name="firstDose"]').fill('2026-10-15');await page.locator('[name="lastDose"]').fill('2026-10-24');
    assert.match(await page.locator('#farmaciaCycleCalculation').textContent(),/100,0%/);await capture(page,'retorno',1536);
    await page.locator('[name="quantity"]').fill('0');assert.match(await page.locator('#farmaciaCycleCalculation').textContent(),/125,0%/);await page.locator('[name="quantity"]').fill('26');assert.doesNotMatch(await page.locator('#farmaciaCycleCalculation').textContent(),/%/);
    await page.locator('[name="quantity"]').fill('5');await page.locator('[name="document"]').fill('RET-NOVO');await page.locator('[name="confirmed"]').check();await page.locator('#farmaciaCycleForm [type="submit"]').click();
    const payload=await page.evaluate(()=>window.pending.at(-1).args[0]);assert.equal(payload.data.action,'return');assert.equal(payload.data.locationRef.position,'Área segregada');assert.equal(payload.data.adherence.confirmedFixedDose,true);
    await page.evaluate(()=>window.pending.at(-1).success({ok:true,id:'RET2'}));await page.evaluate(data=>window.pending.at(-1).success(data),cycleData());
    await page.locator('[data-pane="transport"]').click();await page.getByRole('button',{name:'Registrar saída',exact:true}).click();await page.locator('#farmaciaCyclePosition').selectOption('IN1');
    assert.equal(await page.locator('[name="min"]').inputValue(),'15');assert.equal(await page.locator('#farmaciaCycleDestination').isVisible(),true);
    await page.locator('[name="operation"]').selectOption('administration');assert.equal(await page.locator('#farmaciaCycleDestination').isVisible(),false);assert.equal(await page.locator('[name="dispenseId"]').getAttribute('required'),'');
    await page.evaluate(()=>{FARMACIA_CYCLE.form=null;FARMACIA_CYCLE.renderData=null;window.appClearUnsavedChanges('farmaciaCyclePane');});
    const d=cycleData();d.movements.push({id:'DEP1',type:'LIFECYCLE',registeredAt:'2026-10-26T12:00:00.000Z',author:'farm@example.invalid',data:{action:'transport_departure',positionId:'IN1',quantity:10,occurredOn:'2026-10-26',departureTime:'09:00',origin:'Farmácia',destination:'Local de teste',min:15,max:25}});
    await page.evaluate(data=>{FARMACIA_STOCK.data=data;farmaciaLifecycleRender();},d);await page.getByRole('button',{name:'Registrar chegada',exact:true}).click();await page.locator('[name="currentTemperature"]').fill('22');await page.locator('[name="minTemperature"]').fill('20');await page.locator('[name="maxTemperature"]').fill('27');
    assert.match(await page.locator('#farmaciaCycleCalculation').textContent(),/Excursão identificada/);await capture(page,'transporte',1536);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

test('quantidade inteira é válida e transporte de kit dispensado usa saldo externo; chegada inclui excursão da saída',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);
    const data=cycleData();data.products[0].unit='kit';data.products[0].control='kit';data.positions[0].physical=0;data.positions[0].available=0;data.positions[0].blocked=0;data.movements=data.movements.filter(r=>r.data.action!=='return');data.movements.find(r=>r.id==='DISP1').data.quantity=1;
    await page.evaluate(d=>{FARMACIA_STOCK.data=d;farmaciaCycleNavigate('transport');},data);
    await page.getByRole('button',{name:'Registrar saída',exact:true}).click();await page.locator('[name="dispenseId"]').selectOption('DISP1');
    await page.locator('[name="quantity"]').fill('1');assert.equal(await page.locator('[name="quantity"]').getAttribute('min'),'1');assert.equal(await page.locator('[name="quantity"]').getAttribute('max'),'1');assert.equal(await page.locator('[name="quantity"]').evaluate(el=>el.validity.valid),true);
    await page.evaluate(()=>{appClearUnsavedChanges('farmaciaCyclePane');FARMACIA_CYCLE.form=null;});
    data.movements.push({id:'DEP-HOT',type:'LIFECYCLE',author:'farm@example.invalid',registeredAt:'2026-10-26T12:00:00.000Z',data:{action:'transport_departure',positionId:'IN1',operation:'administration',quantity:1,occurredOn:'2026-10-26',departureTime:'09:00',departureTemperature:27,min:15,max:25,origin:'A',destination:'B'}});
    await page.evaluate(d=>{FARMACIA_STOCK.data=d;farmaciaLifecycleRender();},data);await page.getByRole('button',{name:'Registrar chegada',exact:true}).click();
    await page.locator('[name="currentTemperature"]').fill('22');await page.locator('[name="minTemperature"]').fill('20');await page.locator('[name="maxTemperature"]').fill('23');
    assert.match(await page.locator('#farmaciaCycleCalculation').textContent(),/Excursão identificada/);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

test('formulário sujo pede confirmação ao trocar estudo, classe, subseção ou atualizar',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);
    await page.locator('[data-pane="dispense"]').click();await page.getByRole('button',{name:'Registrar dispensação',exact:true}).click();await page.evaluate(()=>window.pending.at(-1).success({participants:[]}));
    await page.locator('[name="visit"]').fill('C2D1');
    await page.locator('#farmaciaStudy').selectOption('P2');assert.equal(await page.locator('#confirmUnsaved').evaluate(node=>node.classList.contains('open')),true);assert.equal(await page.locator('#farmaciaStudy').inputValue(),'P1');
    await page.getByRole('button',{name:'Continuar editando',exact:true}).click();assert.equal(await page.locator('[name="visit"]').inputValue(),'C2D1');
    await page.evaluate(()=>{document.getElementById('farmaciaRestrictedLabel').hidden=false;});await page.locator('#farmaciaStockRestricted').click();assert.equal(await page.locator('#confirmUnsaved').evaluate(node=>node.classList.contains('open')),true);assert.equal(await page.locator('#farmaciaStockRestricted').isChecked(),false);
    await page.getByRole('button',{name:'Continuar editando',exact:true}).click();
    await page.locator('[data-farmacia-view="products"]').click();assert.equal(await page.locator('#confirmUnsaved').evaluate(node=>node.classList.contains('open')),true);await page.getByRole('button',{name:'Continuar editando',exact:true}).click();assert.equal(await page.locator('[name="visit"]').inputValue(),'C2D1');
    await page.evaluate(()=>window.farmaciaStockRefresh());assert.equal(await page.locator('#confirmUnsaved').evaluate(node=>node.classList.contains('open')),true);await page.getByRole('button',{name:'Continuar editando',exact:true}).click();
    await page.locator('#farmaciaStudy').selectOption('P2');await page.locator('#btnConfirmUnsaved').click();assert.equal(await page.locator('#farmaciaCycleForm').count(),0);assert.equal(await page.locator('#farmaciaStudy').inputValue(),'P2');
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

test('nível Operação vê as ações de rotina e o recebimento, mas não a destinação final',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);
    const render=level=>page.evaluate(data=>{FARMACIA_STOCK.studyId='P1';document.getElementById('farmaciaStudy').value='P1';FARMACIA_STOCK.data=data;renderFarmaciaEstoque(data);},cycleData({farmaciaAccess:level}));
    await render('operate');
    assert.equal(await page.locator('#farmaciaReceiptAction').isVisible(),true);
    assert.equal(await page.locator('#farmaciaPrimaryAction').isVisible(),false);
    for(const [pane,button] of [['dispense','Registrar dispensação'],['return','Registrar retorno'],['transport','Registrar saída']]){
      await page.locator('[data-pane="'+pane+'"]').click();assert.equal(await page.getByRole('button',{name:button,exact:true}).count(),1);
    }
    await page.locator('[data-pane="overview"]').click();await page.locator('[data-farmacia-position="IN1"] .farmacia-cycle-link').click();
    assert.equal(await page.getByRole('button',{name:'Dispensar',exact:true}).count(),1);
    assert.equal(await page.getByRole('button',{name:'Devolver / destruir',exact:true}).count(),0);
    await render('manage');await page.locator('[data-pane="cycle"]').click();
    assert.equal(await page.getByRole('button',{name:'Devolver / destruir',exact:true}).count(),1);
    await render('read');
    assert.equal(await page.locator('#farmaciaReceiptAction').isVisible(),false);
    await page.locator('[data-pane="dispense"]').click();assert.equal(await page.getByRole('button',{name:'Registrar dispensação',exact:true}).count(),0);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

test('retorno com data anterior à última operação exige motivo na tela e avisa o lançamento retroativo',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);
    await page.locator('[data-pane="return"]').click();await page.getByRole('button',{name:'Registrar retorno',exact:true}).click();
    await page.locator('[name="dispenseId"]').selectOption('DISP1');
    const last=await page.evaluate(()=>FARMACIA_STOCK.data.movements.filter(r=>r.type==='LIFECYCLE'&&r.data.positionId==='IN1').reduce((max,r)=>r.data.occurredOn>max?r.data.occurredOn:max,''));
    const before=await page.evaluate(date=>new Date(Date.parse(date+'T12:00:00Z')-86400000).toISOString().slice(0,10),last);
    const notice=page.locator('#farmaciaCycleRetroNotice'),reason=page.locator('#farmaciaCycleForm [name="reason"]');
    assert.equal(await notice.isVisible(),false);
    await page.locator('[name="occurredOn"]').fill(before);
    assert.equal(await notice.isVisible(),true);assert.match(await notice.textContent(),/Lançamento retroativo/);
    assert.equal(await reason.evaluate(node=>node.required),true);
    await page.locator('[name="occurredOn"]').fill(last);
    assert.equal(await notice.isVisible(),false);assert.equal(await reason.evaluate(node=>node.required),false);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

test('formulários ocultam o que não se aplica: origem/destino no armazenamento e dispensações já devolvidas',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);
    await page.locator('[data-pane="transport"]').click();await page.getByRole('button',{name:'Registrar saída',exact:true}).click();
    await page.locator('[name="operation"]').selectOption('storage');
    assert.equal(await page.locator('[name="origin"]').isVisible(),false);assert.equal(await page.locator('[name="destination"]').isVisible(),false);
    await page.locator('[name="operation"]').selectOption('administration');
    assert.equal(await page.locator('[name="origin"]').isVisible(),true);assert.equal(await page.locator('[name="destination"]').isVisible(),true);
    assert.equal(await page.locator('[name="origin"]').getAttribute('maxlength'),'200');
    // O texto livre usa o mesmo limite do servidor.
    await page.getByRole('button',{name:'Cancelar'}).first().click().catch(()=>{});
    const before=await page.evaluate(()=>farmaciaCycleDispenseOptions('').match(/<option/g).length);
    assert.equal(before>=1,true);
    // Dispensação totalmente devolvida deixa de ser oferecida para retorno e transporte.
    const left=await page.evaluate(()=>{const d=FARMACIA_STOCK.data.movements.find(function(r){return r.type==='LIFECYCLE'&&r.data.action==='dispense';});
      FARMACIA_STOCK.data.movements.push({id:'RET-ALL',type:'LIFECYCLE',data:{action:'return',dispenseId:d.id,quantity:farmaciaCycleOutstanding(d.id),positionId:d.data.positionId,occurredOn:'2026-10-26'}});
      return {id:d.id,html:farmaciaCycleDispenseOptions('')};});
    assert.equal(left.html.indexOf('value="'+left.id+'"'),-1);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

test('revalidação no histórico do lote envia nova validade, lote e documento com a revisão atual; recebimento abre como recebimento',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);
    await page.locator('[data-farmacia-position="IN1"] [data-action="view"]').click();
    const form=page.locator('#farmaciaRevalidationForm');
    assert.equal(await form.isVisible(),true);
    assert.match(await form.textContent(),/110 comprimidos/);
    assert.equal(await page.locator('#farmaciaRevalidationLot').inputValue(),'DEMO-001');
    await page.locator('#farmaciaRevalidationExpiry').fill('2028-02-29');
    await page.locator('#farmaciaRevalidationReason').fill('Extensão de validade');
    await page.locator('#farmaciaRevalidationDocument').fill('Carta do patrocinador 20/10/2026');
    await capture(page,'revalidacao',1536);
    await form.locator('[type="submit"]').click();
    const call=await page.evaluate(()=>window.pending.at(-1));
    assert.equal(call.method,'registrarRevalidacaoFarmacia');
    assert.deepEqual(call.args[0].data,{positionId:'IN1',revision:'OP-BLOCK',lot:'DEMO-001',expiry:'2028-02-29',occurredOn:'2026-10-26',reason:'Extensão de validade',document:'Carta do patrocinador 20/10/2026'});
    await page.evaluate(()=>window.pending.at(-1).failure({message:'O saldo mudou.'}));
    assert.match(await page.locator('#farmaciaModal-positionDetail .farmacia-dialog-status').textContent(),/preservados/);
    assert.equal(await page.locator('#farmaciaRevalidationDocument').inputValue(),'Carta do patrocinador 20/10/2026');
    await page.evaluate(()=>{const data=FARMACIA_STOCK.data;data.positions[0].origin='receipt';renderFarmaciaEstoque(data);});
    await page.evaluate(()=>window.farmaciaOpenRecordAction('position','IN1','edit'));
    assert.equal(await page.locator('#farmaciaRecordActionTitle').textContent(),'Editar recebimento');
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

test('memorando de devolução / destruição: vários lotes, campos por destinação e falha preservada',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{for(const width of [1536,390]){
    const {page,errors}=await cycleFixture(browser,width);
    await page.locator('[data-pane="destination"]').click();
    assert.equal(await page.locator('#farmaciaCycleNav [aria-selected="true"]').textContent(),'Devolução e destruição');assert.equal(await page.locator('#farmaciaCyclePane h2').count(),0);
    await page.getByRole('button',{name:'Novo memorando',exact:true}).click();
    assert.match(await page.locator('[name="guidePosition"] option[value="RET1"]').textContent(),/5 comprimidos em quarentena · retornado/);
    assert.equal(await page.locator('#farmaciaCycleMemoSponsor').isVisible(),true);assert.equal(await page.locator('#farmaciaCycleMemoDisposal').isVisible(),false);
    await page.locator('[name="reasonCategory"]').selectOption('participant_return');await page.locator('[name="authorization"]').fill('E-mail CRA 20/11');await page.locator('[name="awb"]').fill('AWB-777');await page.locator('[name="document"]').fill('SOP-FARM-07');
    await page.locator('[name="guidePosition"]').selectOption('RET1');await page.locator('[name="guideQuantity"]').fill('5');await page.locator('[name="guideCondition"]').selectOption('mixed');
    assert.equal(await page.locator('[name="guideNote"]').getAttribute('required'),'');await page.locator('[name="guideNote"]').fill('3 cheios, 2 vazios');
    await page.getByRole('button',{name:'Adicionar lote / kit',exact:true}).click();assert.match(await page.locator('.farmacia-guide-item').nth(1).locator('[data-guide-label]').textContent(),/Item 2/);
    await page.locator('[name="guidePosition"]').nth(1).selectOption('IN1');await page.locator('[name="guideQuantity"]').nth(1).fill('10');await page.locator('[name="guideCondition"]').nth(1).selectOption('intact');
    assert.equal(await page.locator('[name="guideQuantity"]').nth(1).getAttribute('max'),'10');
    await page.locator('[name="confirmed"]').check();await capture(page,'memorando',width);
    await page.locator('#farmaciaCycleForm [type="submit"]').click();
    const call=await page.evaluate(()=>window.pending.at(-1));assert.equal(call.method,'registrarDestinacaoFarmacia');
    const payload=call.args[0];assert.equal(payload.items.length,2);assert.equal(payload.data.destination,'sponsor');assert.equal(payload.data.awb,'AWB-777');assert.equal(payload.data.company,undefined);
    assert.deepEqual(payload.items.map(i=>[i.positionId,i.quantity,i.from,i.condition,i.itemNote]),[['RET1',5,'blocked','mixed','3 cheios, 2 vazios'],['IN1',10,'blocked','intact','']]);
    // Destruição troca os campos de envio pelos da empresa responsável.
    await page.evaluate(()=>window.pending.at(-1).failure({message:'Falha simulada'}));
    await page.locator('[name="destination"]').selectOption('disposal');assert.equal(await page.locator('#farmaciaCycleMemoDisposal').isVisible(),true);assert.equal(await page.locator('[name="awb"]').isDisabled(),true);
    assert.equal(await page.locator('[name="method"]').inputValue(),'Incineração');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true);
    assert.deepEqual(errors,[]);await page.close();
  }}finally{await browser.close();}
});

test('memorando impresso reúne os itens, o cadastro do estudo e as assinaturas',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);const data=cycleData();
    const common={action:'destination',occurredOn:'2026-10-26',document:'SOP-FARM-07',reason:'',from:'blocked',destination:'disposal',authorization:'AUT-9',memoId:'memo-request-0001',memoNumber:'MEM-2026-004',reasonCategory:'participant_return',company:'Empresa Licenciada Fictícia',method:'Incineração',certificate:'',memoStudy:{code:'PROT-001',sponsor:'Patrocinador Fictício',cro:'CRO Fictícia',site:'123',investigator:'Dra. Fictícia'}};
    const item=(id,positionId,quantity,extra)=>({id,type:'LIFECYCLE',author:'farm@example.invalid',registeredAt:'2026-10-26T12:00:00.000Z',data:{...common,positionId,revision:positionId,quantity,condition:'intact',itemNote:'',...extra}});
    data.movements.push(item('MEM1','RET1',5,{condition:'mixed',itemNote:'3 cheios, 2 vazios'}),item('MEM2','IN1',10));
    await page.evaluate(d=>{FARMACIA_STOCK.data=d;farmaciaCycleNavigate('destination');},data);
    assert.equal(await page.locator('#farmaciaCyclePane tbody tr').count(),1);assert.match(await page.locator('#farmaciaCyclePane tbody').innerText(),/MEM-2026-004/);
    const ready=page.waitForEvent('popup');await page.getByRole('button',{name:'Imprimir memorando',exact:true}).click();const memo=await ready;
    const text=await memo.locator('body').innerText();
    assert.match(await memo.title(),/Memorando de destruição/);assert.equal(await memo.locator('tbody tr').count(),2);
    for(const expected of [/MEM-2026-004/,/Patrocinador Fictício/,/PROT-001/,/Dra\. Fictícia/,/Retornado pelo participante DEMO-014/,/3 cheios, 2 vazios/,/Total:\s*15 comprimidos/,/Empresa Licenciada Fictícia/,/preencher após a destruição/,/Farmacêutico\(a\) responsável/,/CRF:/,/Monitor\(a\) do patrocinador/,/Certificado de destruição \/ MTR emitido/]) assert.match(text,expected);
    await memo.screenshot({path:require('node:path').join(process.env.PLAYWRIGHT_ARTIFACTS_DIR||require('node:path').join(os.tmpdir(),'ips-agenda-playwright'),'farmacia-ciclo-memorando-impresso.png'),fullPage:true});
    await memo.close();assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

test('memorando de destruição: inclui e corrige o certificado / MTR depois do registro',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{for(const width of [1536,390]){
    const {page,errors}=await cycleFixture(browser,width);const data=cycleData();
    const event={type:'LIFECYCLE',author:'farm@example.invalid',registeredAt:'2026-10-26T12:00:00.000Z'};
    const common={action:'destination',positionId:'IN1',revision:'IN1',quantity:5,condition:'intact',itemNote:'',occurredOn:'2026-10-20',document:'SOP-FARM-07',reason:'',from:'blocked',authorization:'AUT-9',reasonCategory:'expired',memoStudy:{}};
    data.movements.push({...event,id:'MEM1',data:{...common,destination:'disposal',memoId:'memo-request-0001',memoNumber:'MEM-2026-004',company:'Empresa Fictícia',method:'Incineração',certificate:''}},
      {...event,id:'MEM2',data:{...common,destination:'sponsor',memoId:'memo-request-0002',memoNumber:'MEM-2026-005'}});
    const load=d=>page.evaluate(x=>{FARMACIA_STOCK.data=x;farmaciaCycleNavigate('destination');},d),pane=page.locator('#farmaciaCyclePane');
    await load({...data,farmaciaAccess:'operate'});assert.equal(await pane.locator('[data-memo-id]').count(),0,'só o Responsável inclui');
    await load(data);assert.equal(await pane.locator('[data-memo-id]').count(),1,'devolução não tem certificado');
    assert.match(await pane.innerText(),/Certificado \/ MTR pendente/);await capture(page,'certificado-lista',width);
    await pane.locator('[data-memo-id]').click();
    assert.equal(await pane.locator('[name="reason"]').count(),0);
    await page.fill('[name="certificate"]','CDF <b>10</b>');await page.fill('[name="issuedOn"]','2026-10-25');await capture(page,'certificado-form',width);
    await pane.locator('[type="submit"]').click();
    const call=await page.evaluate(()=>window.pending.at(-1));assert.equal(call.method,'registrarCertificadoMemorandoFarmacia');
    assert.deepEqual(call.args[0].data,{memoId:'memo-request-0001',previousId:'',certificate:'CDF <b>10</b>',issuedOn:'2026-10-25',reason:''});
    await page.evaluate(()=>window.pending.pop().failure({message:'Falha simulada.'}));
    assert.match(await page.locator('#farmaciaMemoStatus').textContent(),/Falha simulada/);assert.equal(await page.inputValue('[name="certificate"]'),'CDF <b>10</b>');
    await pane.locator('[type="submit"]').click();
    assert.equal(await page.evaluate(()=>window.pending.at(-1).args[0].requestId),call.args[0].requestId);
    await page.evaluate(()=>window.pending.pop().success({ok:true}));
    const saved={...data,memoComplements:[{id:'FMC-1',author:'farm@example.invalid',registeredAt:'2026-10-26T15:00:00.000Z',data:call.args[0].data}]};
    await page.evaluate(d=>window.pending.pop().success(d),saved);
    assert.match(await pane.innerText(),/Certificado \/ MTR: CDF <b>10<\/b> · 25\/10\/2026/);assert.equal(await pane.locator('tbody b').count(),0);
    // Correção: parte do valor vigente e exige motivo.
    await pane.locator('[data-memo-id]').click();assert.match(await pane.locator('h2').textContent(),/Corrigir/);
    assert.equal(await page.inputValue('[name="issuedOn"]'),'2026-10-25');
    await page.fill('[name="certificate"]','CDF-11');await page.fill('[name="reason"]','Digitação');await pane.locator('[type="submit"]').click();
    const fix=await page.evaluate(()=>window.pending.pop());assert.equal(fix.args[0].data.previousId,'FMC-1');
    const html=await page.evaluate(([d,c])=>{FARMACIA_STOCK.saving=false;FARMACIA_CYCLE.form=null;d.memoComplements.push({id:'FMC-2',author:'farm@example.invalid',registeredAt:'2026-10-26T16:00:00.000Z',data:c});FARMACIA_STOCK.data=d;return farmaciaDocumentHtml('MEM1',false);},[saved,fix.args[0].data]);
    assert.match(html,/CDF-11 · 25\/10\/2026/);assert.match(html,/De CDF &lt;b.*para CDF-11.*Motivo: Digitação/);assert.doesNotMatch(html,/preencher após a destruição/);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true);
    assert.deepEqual(errors,[]);await page.close();
  }}finally{await browser.close();}
});

test('material emprestado: lista de emprestados em uso, devolução ao estoque sem posição segregada e avariado segregado',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);
    const data=cycleData();
    data.products.push({id:'PR-LOAN',name:'Mochila térmica fictícia',category:'material',materialUse:'loan',presentation:'1 mochila',unit:'unidade',control:'quantity',supplySource:'sponsor',storage:{min:2,max:8,instructions:''}});
    data.positions.push({id:'IN-LOAN',revision:'DISP-LOAN',productId:'PR-LOAN',lot:'MOCH-1',expiry:'2030-12-31',location:'IPS AF-01 → Gaveta 12',locationRef:{unitId:'UNIT-1',position:'Gaveta 12'},physical:1,available:1,pending:0,blocked:0,origin:'initial',countedOn:'2026-10-12',registeredAt:'2026-10-12T16:10:00.000Z',author:'farm@example.invalid'});
    data.movements.push({id:'DISP-LOAN',type:'LIFECYCLE',registeredAt:'2026-10-20T12:00:00.000Z',author:'farm@example.invalid',data:{action:'dispense',positionId:'IN-LOAN',quantity:1,participantId:'CAD-014',participantLabel:'DEMO-014',visit:'Week 4',occurredOn:'2026-10-20',document:''}});
    await page.evaluate(d=>{FARMACIA_STOCK.data=d;renderFarmaciaEstoque(d);},data);
    await page.locator('[data-pane="return"]').click();
    const loans=page.locator('.farmacia-cycle-loans');
    assert.match(await loans.textContent(),/Materiais emprestados em uso/);assert.match(await loans.textContent(),/DEMO-014.*Mochila térmica fictícia.*há 6 dias/);
    assert.doesNotMatch(await loans.textContent(),/Medicamento fictício/);
    // Retorno de medicamento: o tipo separa o kit utilizado (segregado, com adesão) do não administrado (volta ao estoque).
    await page.getByRole('button',{name:'Registrar retorno',exact:true}).click();await page.locator('[name="dispenseId"]').selectOption('DISP1');
    assert.equal(await page.locator('[name="returnTo"]').isVisible(),true);assert.equal(await page.locator('label[for="farmaciaCycle-returnTo"]').textContent(),'Tipo de retorno');
    assert.equal(await page.locator('[name="returnTo"]').inputValue(),'');assert.equal(await page.locator('[name="reversalReference"]').isVisible(),false);
    await page.locator('[name="returnTo"]').selectOption('quarantine');
    assert.equal(await page.locator('[name="unitId"]').isVisible(),true);
    assert.equal(await page.locator('[name="dailyDose"]').isVisible(),true);assert.match(await page.locator('#farmaciaCycleNoticeText').textContent(),/segregada/);
    await page.locator('[name="returnTo"]').selectOption('stock');
    assert.equal(await page.locator('[name="unitId"]').isVisible(),false);assert.equal(await page.locator('[name="calculateAdherence"]').isVisible(),false);
    assert.equal(await page.locator('[name="reversalReference"]').isVisible(),true);assert.equal(await page.locator('[name="reversalReference"]').getAttribute('required'),null);
    assert.match(await page.locator('#farmaciaCycleReturnConfirm').textContent(),/não foi aberta/);assert.match(await page.locator('#farmaciaCycleNoticeText').textContent(),/excursão/);
    await capture(page,'retorno-nao-administrado',1536);
    await page.locator('[name="quantity"]').fill('2');await page.locator('[name="reversalReference"]').fill(' IRT-REV-9 ');await page.locator('[name="document"]').fill('RET-NA');await page.locator('[name="confirmed"]').check();
    await page.locator('#farmaciaCycleForm [type="submit"]').click();
    let medicine=await page.evaluate(()=>window.pending.at(-1).args[0]).then(p=>p.data);
    assert.equal(medicine.returnTo,'stock');assert.equal(medicine.returnKind,'not_administered');assert.equal(medicine.reversalReference,'IRT-REV-9');assert.equal(medicine.locationRef,undefined);assert.equal(medicine.adherence,undefined);
    await page.evaluate(()=>window.pending.at(-1).failure(new Error('Falha simulada')));
    // Voltando ao kit utilizado, a referência some e não vai no envio.
    await page.locator('[name="returnTo"]').selectOption('quarantine');await page.locator('[name="unitId"]').selectOption('UNIT-1');await page.locator('[name="position"]').selectOption('Área segregada');
    assert.equal(await page.locator('[name="reversalReference"]').inputValue(),'');
    await page.locator('#farmaciaCycleForm [type="submit"]').click();
    medicine=await page.evaluate(()=>window.pending.at(-1).args[0]).then(p=>p.data);
    assert.equal(medicine.returnKind,undefined);assert.equal(medicine.reversalReference,undefined);assert.equal(medicine.locationRef.position,'Área segregada');
    await page.evaluate(()=>window.pending.at(-1).failure(new Error('Falha simulada')));
    await page.evaluate(()=>{FARMACIA_CYCLE.form=null;FARMACIA_CYCLE.renderData=null;window.appClearUnsavedChanges('farmaciaCyclePane');farmaciaCycleNavigate('return');});
    await page.locator('.farmacia-cycle-loans').getByRole('button',{name:'Registrar devolução',exact:true}).click();
    assert.equal(await page.locator('[name="dispenseId"]').inputValue(),'DISP-LOAN');
    assert.equal(await page.locator('[name="returnTo"]').isVisible(),true);
    await page.locator('[name="returnTo"]').selectOption('stock');
    assert.equal(await page.locator('[name="unitId"]').isVisible(),false);assert.equal(await page.locator('[name="position"]').isVisible(),false);
    assert.equal(await page.locator('[name="calculateAdherence"]').isVisible(),false);assert.equal(await page.locator('[name="dailyDose"]').isVisible(),false);
    assert.match(await page.locator('#farmaciaCycleNoticeText').textContent(),/volta ao saldo disponível/);assert.match(await page.locator('#farmaciaCycleReturnConfirm').textContent(),/higienização/);
    await capture(page,'devolucao-emprestimo',1536);
    await page.locator('[name="quantity"]').fill('1');await page.locator('[name="document"]').fill('DEV-MOCH');await page.locator('[name="confirmed"]').check();
    await page.locator('#farmaciaCycleForm [type="submit"]').click();
    let payload=await page.evaluate(()=>window.pending.at(-1).args[0]);
    assert.equal(payload.data.returnTo,'stock');assert.equal(payload.data.locationRef,undefined);assert.equal(payload.data.positionId,'IN-LOAN');
    await page.evaluate(()=>window.pending.at(-1).failure(new Error('Falha simulada')));
    // Avariado: volta a pedir a posição segregada.
    await page.locator('[name="returnTo"]').selectOption('quarantine');
    assert.equal(await page.locator('[name="unitId"]').isVisible(),true);
    await page.locator('[name="unitId"]').selectOption('UNIT-1');await page.locator('[name="position"]').selectOption('Área segregada');
    await page.locator('#farmaciaCycleForm [type="submit"]').click();
    payload=await page.evaluate(()=>window.pending.at(-1).args[0]);
    assert.equal(payload.data.returnTo,undefined);assert.equal(payload.data.locationRef.position,'Área segregada');
    assert.deepEqual(errors,[]);await page.close();
  }finally{await browser.close();}
});

test('material do patrocinador sem uso definido: aviso na guia, atalho para o cadastro e selo em Produtos',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);
    const data=cycleData();
    data.products.push({id:'PR-BAG',name:'Bag de transporte fictícia',category:'material',presentation:'1 bag',unit:'unidade',control:'quantity',supplySource:'sponsor',storage:{min:2,max:8,instructions:''}});
    data.products.push({id:'PR-EQUIPO',name:'Equipo fictício',category:'material',materialUse:'site',presentation:'1 equipo',unit:'equipo',control:'quantity',supplySource:'sponsor',storage:{min:15,max:25,instructions:''}});
    for(const [id,productId] of [['IN-BAG','PR-BAG'],['IN-EQUIPO','PR-EQUIPO']])data.positions.push({id,revision:id,productId,lot:'',expiry:'',location:'IPS AF-01 → Gaveta 12',locationRef:{unitId:'UNIT-1',position:'Gaveta 12'},physical:1,available:1,pending:0,blocked:0,origin:'initial',countedOn:'2026-10-12',registeredAt:'2026-10-12T16:10:00.000Z',author:'farm@example.invalid'});
    await page.evaluate(d=>{FARMACIA_STOCK.data=d;renderFarmaciaEstoque(d);},data);
    await page.locator('[data-pane="dispense"]').click();
    const notice=page.locator('#farmaciaCyclePane .farmacia-material-notice');
    assert.match(await notice.textContent(),/⚠ Bag de transporte fictícia não aparece na guia porque falta definir o uso do material/);
    assert.match(await notice.textContent(),/Equipo fictício está marcado como consumido no centro/);
    await capture(page,'material-sem-uso',1536);
    // Dentro da guia o aviso só orienta: a correção recarregaria o formulário.
    await page.getByRole('button',{name:'Registrar dispensação',exact:true}).click();
    assert.match(await page.locator('#farmaciaCycleForm .farmacia-material-notice').textContent(),/Cancele a guia e use “Definir uso”/);
    assert.equal(await page.locator('#farmaciaCycleForm .farmacia-material-notice button').count(),0);
    assert.doesNotMatch(await page.locator('[name="guidePosition"]').first().innerHTML(),/Bag de transporte/);
    await page.evaluate(()=>{FARMACIA_CYCLE.form=null;FARMACIA_CYCLE.renderData=null;window.appClearUnsavedChanges('farmaciaCyclePane');farmaciaCycleNavigate('dispense');});
    await page.getByRole('button',{name:'Definir uso: Bag de transporte fictícia',exact:true}).click();
    assert.equal(await page.locator('#farmaciaModal-recordAction').isVisible(),true);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'farmaciaAction-materialUse');
    assert.equal(await page.locator('#farmaciaAction-reason').inputValue(),'Definir o uso do material');
    await page.locator('#farmaciaAction-materialUse').selectOption('participant');
    await page.locator('#farmaciaModal-recordAction [type="submit"]').click();
    const payload=await page.evaluate(()=>window.pending.at(-1).args[0]);
    assert.equal(payload.type,'PRODUCT_EDIT');assert.equal(payload.data.data.materialUse,'participant');
assert.equal(JSON.stringify(payload.data.data.storage),JSON.stringify({min:2,max:8,instructions:''}),'a edição reenvia a conservação exibida no formulário');
    // Sem o nível Responsável não há atalho; a orientação aponta quem corrige.
    await page.evaluate(d=>{FARMACIA_CYCLE.form=null;FARMACIA_CYCLE.renderData=null;FARMACIA_STOCK.saving=false;document.getElementById('farmaciaModal-recordAction').classList.remove('open');d.farmaciaAccess='operate';FARMACIA_STOCK.data=d;renderFarmaciaEstoque(d);farmaciaCycleNavigate('dispense');},data);
    assert.match(await page.locator('#farmaciaCyclePane .farmacia-material-notice').textContent(),/Peça ao Responsável pela Farmácia/);
    assert.equal(await page.locator('#farmaciaCyclePane .farmacia-material-notice button').count(),0);
    const products=await page.evaluate(()=>document.getElementById('farmaciaProductsResults').innerHTML);
    assert.ok(products.includes('Bag de transporte fictícia</strong><span class="chip chip-green">Material / dispositivo</span> <span class="chip chip-orange">⚠ Defina o uso</span>'));
    assert.match(products,/Consumido no centro/);
    assert.deepEqual(errors,[]);await page.close();
  }finally{await browser.close();}
});

test('contabilidade do estudo: saldo por lote / kit no período, retornos por tipo, destinação, troca de lote, CSV e impressão',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);
    const data=cycleData();
    const event=(id,type,detail,date)=>({id,type,author:'farm@example.invalid',registeredAt:date+'T12:00:00.000Z',data:{positionId:'IN1',occurredOn:date,...detail}});
    // Fixture: 140 contados em 12/10, 30 dispensados em 15/10, 5 retornados (kit utilizado) em 25/10.
    data.movements.push(event('RET-NA','LIFECYCLE',{action:'return',dispenseId:'DISP1',quantity:3,returnTo:'stock',returnKind:'not_administered'},'2026-10-26'));
    data.movements.push(event('DEST1','LIFECYCLE',{action:'destination',positionId:'RET1',quantity:2,from:'blocked',destination:'sponsor'},'2026-10-26'));
    data.movements.push(event('FRV-1','REVALIDATION',{lot:'DEMO-002',expiry:'2028-02-29'},'2026-10-26'));
    data.positions.push({id:'FRV-1',revision:'FRV-1',productId:'PR1',lot:'DEMO-002',expiry:'2028-02-29',physical:113,available:103,pending:0,blocked:10,origin:'revalidation',location:'IPS AF-01 → Gaveta 12'});
    await page.evaluate(d=>{FARMACIA_STOCK.data=d;renderFarmaciaEstoque(d);},data);
    await page.locator('[data-pane="report"]').click();
    assert.equal(await page.locator('#farmaciaCycleNav [aria-selected="true"]').textContent(),'Contabilidade do estudo');assert.equal(await page.locator('#farmaciaCyclePane h2').count(),0);
    assert.equal(await page.locator('#farmaciaAccountFrom').inputValue(),'2026-10-12');
    const rows=()=>page.evaluate(()=>farmaciaAccountRows(farmaciaAccountPeriod()).map(r=>({lot:r.lot,initial:r.initial,received:r.received,dispensed:r.dispensed,used:r.returnedUsed,stock:r.returnedStock,sponsor:r.sponsor,relot:r.relot,final:r.final})));
    // DEMO-001: 140 − 30 + 5 + 3 − 2 = 116; a revalidação leva ao DEMO-002 o saldo da entrada original (140 − 30 + 3 = 113).
    assert.deepEqual(await rows(),[
      {lot:'DEMO-001',initial:0,received:140,dispensed:30,used:5,stock:3,sponsor:2,relot:-113,final:3},
      {lot:'DEMO-002',initial:0,received:0,dispensed:0,used:0,stock:0,sponsor:0,relot:113,final:113}]);
    // Transferência parcial antes da revalidação: total do lote igual, e só o que ficou na origem troca de lote.
    const split=await page.evaluate(()=>{const d=FARMACIA_STOCK.data,at=d.movements.findIndex(r=>r.id==='FRV-1'),count=d.positions.length;
      d.movements.splice(at,0,{id:'FMV-1',type:'MOVEMENT',author:'farm@example.invalid',registeredAt:'2026-10-26T12:00:00.000Z',data:{positionId:'IN1',action:'transfer',from:'available',quantity:13,location:'IPS AF-01 → Gaveta 2'}});
      d.positions.push({...d.positions.find(p=>p.id==='IN1'),id:'FMV-1',origin:'transfer',physical:13,available:13,pending:0,blocked:0});
      const out=farmaciaAccountRows(farmaciaAccountPeriod()).map(r=>[r.received,r.dispensed,r.relot,r.final]);
      d.movements.splice(at,1);d.positions.length=count;return out;});
    assert.deepEqual(split,[[140,30,-100,16],[0,0,100,100]]);
    // Coluna de troca de lote aparece porque houve revalidação; ajustes não.
    const headers=await page.locator('#farmaciaCyclePane thead th').allInnerTexts();
    assert.ok(headers.some(h=>/Troca de lote/i.test(h)));assert.ok(!headers.some(h=>/^Ajustes$/i.test(h)));
    await capture(page,'contabilidade',1536);
    // Período a partir de 16/10: a dispensação vira saldo inicial; até 20/10: o retorno de 25/10 fica de fora.
    await page.locator('#farmaciaAccountFrom').fill('2026-10-16');await page.locator('#farmaciaAccountFrom').dispatchEvent('change');
    await page.locator('#farmaciaAccountTo').fill('2026-10-20');await page.locator('#farmaciaAccountTo').dispatchEvent('change');
    assert.deepEqual((await rows())[0],{lot:'DEMO-001',initial:110,received:0,dispensed:0,used:0,stock:0,sponsor:0,relot:0,final:110});
    const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Exportar planilha'}).click()]);
    assert.equal(download.suggestedFilename(),'contabilidade-estudo-demonstrativo-a-2026-10-16-a-2026-10-20.csv');
    const csv=fs.readFileSync(await download.path(),'utf8');
    assert.equal(csv.charCodeAt(0),0xFEFF);assert.match(csv,/Contabilidade do produto do estudo · Estudo demonstrativo A/);
    assert.match(csv,/Medicamento fictício · Comprimidos de demonstração;comprimido;DEMO-001;;31\/08\/2027;110;0;0;0;0;0;0;110;100;15/);
    const html=await page.evaluate(()=>farmaciaAccountPrintHtml());
    assert.match(html,/Monitor\(a\) do patrocinador \(CRA\)/);assert.match(html,/16\/10\/2026 a 20\/10\/2026/);
    // Escape: nome de produto não injeta HTML na impressão.
    await page.evaluate(()=>{FARMACIA_STOCK.data.products[0].name='<img src=x onerror="window.bad=1">';});
    assert.doesNotMatch(await page.evaluate(()=>farmaciaAccountPrintHtml()),/<img src=x/);
    assert.deepEqual(errors,[]);await page.close();
  }finally{await browser.close();}
});

test('contabilidade na tela: grupo por produto com subtotal, zeros suaves, vencido, validade próxima, esgotado, busca, filtro e ciclo do lote',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{for(const width of [1536,1280,390]){
    const {page,errors}=await cycleFixture(browser,width);await installMaterialIcons(page);
    const data=cycleData();
    // Hoje no fixture: 26/10/2026.
    data.products.push({...data.products[0],id:'PR2',name:'Água fictícia <img src=x onerror="window.bad=1">',presentation:'Frasco de 10 mL',unit:'frasco'});
    const add=(id,productId,lot,kit,expiry,initial,now)=>{
      data.positions.push({id,revision:id,productId,lot,kit,expiry,physical:0,available:0,pending:0,blocked:0,origin:'initial',countedOn:'2026-10-12',location:'IPS AF-01 → Gaveta 12',...now});
      data.movements.push({id,type:'INITIAL',author:'farm@example.invalid',registeredAt:'2026-10-12T16:10:00.000Z',data:{physical:initial,productId,lot,kit,countedOn:'2026-10-12'}});
    };
    add('VENC','PR2','AG-VENC','K-01','2026-09-30',4,{physical:4,blocked:4,expired:true});
    add('PROX','PR2','AG-PROX','K-02','2026-11-10',6,{physical:6,available:3,pending:1,inTransit:2});
    add('NOV','PR2','AG-ATEN','K-03','2026-12-31',5,{physical:5,available:5});
    add('ESG','PR2','AG-ESG','K-04','2026-09-30',2,{expired:true});
    data.movements.push({id:'ESG-D',type:'LIFECYCLE',author:'farm@example.invalid',registeredAt:'2026-10-13T12:00:00.000Z',data:{action:'destination',positionId:'ESG',quantity:2,destination:'disposal',occurredOn:'2026-10-13'}});
    await page.evaluate(d=>{FARMACIA_STOCK.data=d;renderFarmaciaEstoque(d);},data);
    await page.locator('[data-pane="report"]').click();
    const table=page.locator('#farmaciaCyclePane table'),lot=name=>page.locator('#farmaciaCyclePane tr[data-account-lot]').filter({hasText:name});
    const cells=row=>row.locator('td').evaluateAll(all=>all.map(td=>Array.from(td.childNodes).filter(n=>!(n.classList&&n.classList.contains('sr-only'))).map(n=>n.textContent).join('|')));
    assert.equal(await page.locator('.farmacia-cycle-dias').textContent(),'15 dias');
    assert.deepEqual(await table.locator('tr.farmacia-report-grupos th').allTextContents(),['Identificação','Movimento no período','Saldo hoje']);
    assert.equal(await table.locator('thead tr').last().locator('th').count(),await lot('AG-VENC').locator('td').count());
    // Um grupo por produto, com subtotal só da própria unidade: 4 + 6 + 5 + 2 frascos; 140 comprimidos à parte.
    const groups=table.locator('tr.farmacia-account-group');assert.equal(await groups.count(),2);
    assert.match(await groups.nth(0).textContent(),/· 4 lotes \/ kitsFrasco de 10 mL · frasco/);assert.match(await groups.nth(1).textContent(),/Medicamento fictício · 1 lote \/ kitComprimidos/);
    assert.deepEqual((await cells(groups.nth(0))).slice(1),['—','17','—','—','—','—','2','15','8','5']);
    assert.deepEqual((await cells(groups.nth(1))).slice(1),['—','140','30','5','—','—','—','115','100','15']);
    assert.equal(await page.evaluate(()=>window.bad),undefined);assert.equal(await page.locator('#farmaciaCyclePane img').count(),0);
    // Zero: traço na tela, 0 para leitor de tela.
    assert.equal(await lot('AG-VENC').locator('td').nth(2).locator('.sr-only').textContent(),'0');
    assert.equal(await lot('AG-VENC').getAttribute('class'),'reg-linha-vencida');assert.equal(await lot('AG-VENC').locator('.chip-red').textContent(),'Vencido');
    assert.equal(await lot('AG-PROX').getAttribute('class'),'reg-linha-semana');assert.equal(await lot('AG-PROX').locator('.chip-red').textContent(),'Vence em 15 dias');
    assert.deepEqual((await cells(lot('AG-PROX'))).slice(-2),['3|2 em trânsito','1|1 aguard. avaliação']);assert.equal(await lot('AG-PROX').locator('.farmacia-account-quarentena').count(),1);
    assert.equal(await lot('AG-ATEN').getAttribute('class'),null);assert.equal(await lot('AG-ATEN').locator('.chip-orange').textContent(),'Vence em 66 dias');
    assert.equal(await lot('AG-ESG').getAttribute('class'),'farmacia-account-esgotado');assert.equal(await lot('AG-ESG').locator('.chip').allTextContents().then(t=>t.join('|')),'Esgotado');
    // A partir de 1280 px a tabela cabe sem rolagem lateral, com Quarentena à vista.
    if(width>=1280)assert.equal(await page.locator('#farmaciaAccountResults .farmacia-stock-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
    await capture(page,'contabilidade-grupos',width);
    // Situação e busca locais; o foco fica no campo e a planilha continua completa.
    const calls=await page.evaluate(()=>window.pending.length),shown=()=>page.locator('#farmaciaCyclePane tr[data-account-lot]').count(),status=page.locator('#farmaciaAccountFilterStatus');
    assert.deepEqual(await page.locator('#farmaciaAccountSituation option').allTextContents(),['Todos (5)','Com saldo hoje (4)','Vencidos / quarentena (3)']);
    await page.locator('#farmaciaAccountSituation').selectOption('balance');assert.equal(await shown(),4);assert.equal(await lot('AG-ESG').count(),0);
    await page.locator('#farmaciaAccountSituation').selectOption('attention');assert.equal(await shown(),3);
    assert.match(await groups.nth(0).textContent(),/· 2 de 4 lotes \/ kits/);assert.equal((await cells(groups.nth(0)))[8],'10');
    await page.locator('#farmaciaAccountSituation').selectOption('');
    await page.locator('#farmaciaAccountSearch').pressSequentially('agua K-02');assert.equal(await shown(),1);assert.match(await status.textContent(),/^1 de 5 lotes \/ kits/);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'farmaciaAccountSearch');
    assert.equal(await page.evaluate(()=>farmaciaAccountRows(farmaciaAccountPeriod()).length),5);assert.match(await page.evaluate(()=>farmaciaAccountPrintHtml()),/AG-VENC/);
    // Mudar o período mantém a busca; busca sem resultado avisa.
    await page.locator('#farmaciaAccountTo').fill('2026-10-25');await page.locator('#farmaciaAccountTo').dispatchEvent('change');
    assert.equal(await page.locator('#farmaciaAccountSearch').inputValue(),'agua K-02');assert.equal(await shown(),1);assert.equal(await page.locator('.farmacia-cycle-dias').textContent(),'14 dias');
    await page.locator('#farmaciaAccountSearch').fill('inexistente');assert.match(await table.locator('tr.empty-row').textContent(),/Nenhum lote ou kit/);
    await page.locator('#farmaciaAccountSearch').fill('demo-001');
    assert.equal(await page.evaluate(()=>window.pending.length),calls);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true);
    // Ciclo do lote: abre a entrada, não o retorno do mesmo lote; ao voltar, a busca continua.
    await page.getByRole('button',{name:'Abrir ciclo do lote: DEMO-001'}).click();
    assert.equal(await page.locator('#farmaciaCycleNav [aria-selected="true"]').textContent(),'Ciclo do lote');assert.equal(await page.locator('#farmaciaCyclePosition').inputValue(),'IN1');
    await page.locator('[data-pane="report"]').click();assert.equal(await page.locator('#farmaciaAccountSearch').inputValue(),'demo-001');
    assert.deepEqual(errors,[]);await page.close();
  }}finally{await browser.close();}
});

test('contabilidade por participante na tela: retorno pendente, contexto, busca, filtro, participante e ciclo do lote',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{for(const width of [1536,1280,390]){
    const {page,errors}=await cycleFixture(browser,width);await installMaterialIcons(page);
    const data=cycleData();
    // Hoje no fixture: 26/10/2026. Kit do lote DEMO-001 / K-77 para conferir busca e atalho.
    data.positions.push({...data.positions[0],id:'KIT',revision:'KIT',lot:'KT-9',kit:'K-77',physical:3,available:3,blocked:0});
    const event=(id,detail,date,extra={})=>data.movements.push({id,type:'LIFECYCLE',author:'farm@example.invalid',registeredAt:date+'T12:00:00.000Z',data:{positionId:'IN1',occurredOn:date,...detail},...extra});
    const dispense=(id,participant,date,detail)=>event(id,{action:'dispense',quantity:10,participantId:'CAD-'+participant,participantLabel:'DEMO-'+participant,visit:'C1D1',...detail},date);
    dispense('LATE','099','2026-10-16',{validThrough:'2026-10-22',prescription:'<img src=x onerror="window.bad=1">',platformReference:'IRT-551'});
    dispense('USE','099','2026-10-20',{validThrough:'2026-11-02',positionId:'KIT',visit:'C2D1'});
    dispense('DONE','099','2026-10-20',{validThrough:'2026-10-22',visit:'C3D1'});event('DONE-R',{action:'return',dispenseId:'DONE',quantity:10},'2026-10-25',{adherenceResult:{days:4,consumed:0,expected:10,percent:0}});
    await page.evaluate(d=>{FARMACIA_STOCK.data=d;renderFarmaciaEstoque(d);},data);
    await page.locator('[data-pane="report"]').click();await page.locator('#farmaciaAccountView').selectOption('participant');
    const table=page.locator('#farmaciaCyclePane table'),row=text=>page.locator('#farmaciaCyclePane tr[data-account-dispense]').filter({hasText:text}),shown=()=>page.locator('#farmaciaCyclePane tr[data-account-dispense]').count();
    assert.deepEqual(await table.locator('tr.farmacia-report-grupos th').allTextContents(),['Dispensação','Movimento e retorno','Avaliação']);
    assert.equal(await table.locator('thead tr').last().locator('th').count(),await row('IRT-551').locator('td').count());assert.equal(await page.locator('#farmaciaCyclePane h2').count(),0);
    // Pendente: uso encerrado em 22/10 e nada devolvido. Em uso e tudo retornado não são cobrados.
    assert.equal(await row('IRT-551').getAttribute('class'),'reg-linha-semana');assert.equal(await row('IRT-551').locator('.chip-red').textContent(),'Retorno pendente');
    assert.deepEqual(await row('IRT-551').locator('td').nth(1).locator('.reg-sub').allTextContents(),['Uso até 22/10/2026','Prescrição <img src=x onerror="window.bad=1">','IRT IRT-551']);
    assert.equal(await page.evaluate(()=>window.bad),undefined);assert.equal(await page.locator('#farmaciaCyclePane img').count(),0);
    assert.equal(await row('C2D1').getAttribute('class'),null);assert.equal(await row('C2D1').locator('.chip').count(),0);assert.deepEqual(await row('C2D1').locator('td').nth(1).locator('.reg-sub').allTextContents(),['Uso até 02/11/2026']);
    assert.equal(await row('C3D1').locator('.chip-green').textContent(),'Tudo retornado');assert.equal(await row('C3D1').locator('.chip-orange').textContent(),'0%');
    const groups=table.locator('tr.farmacia-account-group');assert.deepEqual(await groups.allTextContents(),['DEMO-014 · 1 dispensação','DEMO-099 · 3 dispensações1 retorno pendente']);
    if(width>=1280)assert.equal(await page.locator('#farmaciaAccountResults .farmacia-stock-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
    await capture(page,'contabilidade-participante-situacao',width);
    // Filtro e busca locais, sem chamada ao servidor; planilha e impressão seguem completas.
    const calls=await page.evaluate(()=>window.pending.length),mostrar=page.locator('#farmaciaAccountSituation'),search=page.locator('#farmaciaAccountSearch'),status=page.locator('#farmaciaAccountFilterStatus');
    assert.deepEqual(await mostrar.locator('option').allTextContents(),['Todas (4)','Retorno pendente (1)','Em aberto (3)','Adesão fora da faixa (1)']);
    await mostrar.selectOption('late');assert.equal(await shown(),1);assert.match(await groups.textContent(),/· 1 de 3 dispensações/);assert.match(await status.textContent(),/^1 de 4 dispensações\. A planilha e a impressão trazem todas/);
    await mostrar.selectOption('open');assert.equal(await shown(),3);await mostrar.selectOption('adherence');assert.equal(await shown(),1);await mostrar.selectOption('');
    await search.pressSequentially('irt-551');assert.equal(await shown(),1);assert.equal(await page.evaluate(()=>document.activeElement.id),'farmaciaAccountSearch');
    assert.equal(await page.evaluate(()=>farmaciaAccountParticipantRows(farmaciaAccountPeriod()).length),4);assert.match(await page.evaluate(()=>farmaciaAccountPrintHtml()),/C3D1/);assert.doesNotMatch(await page.evaluate(()=>farmaciaAccountPrintHtml()),/Retorno pendente|Uso até/);
    await search.fill('CAD-099');assert.equal(await shown(),0);assert.match(await table.locator('tr.empty-row').textContent(),/Nenhuma dispensação encontrada/);
    // Período que termina antes do retorno: o que voltou depois não é cobrado como pendente.
    await search.fill('');await page.locator('#farmaciaAccountTo').fill('2026-10-24');await page.locator('#farmaciaAccountTo').dispatchEvent('change');
    assert.equal(await row('C3D1').getAttribute('class'),null);assert.equal(await row('C3D1').locator('.chip').textContent(),'Retornado após o período');
    // Lote abre o ciclo da entrada dispensada; a busca continua ao voltar. Trocar de visão recomeça a busca.
    await search.fill('k-77');assert.equal(await shown(),1);await page.getByRole('button',{name:'Abrir ciclo do lote: KT-9 / K-77'}).click();
    assert.equal(await page.locator('#farmaciaCycleNav [aria-selected="true"]').textContent(),'Ciclo do lote');assert.match(await page.locator('.farmacia-cycle-heading').textContent(),/Lote KT-9 · Kit K-77/);assert.equal(await page.locator('#farmaciaCyclePosition').count(),0);
    await page.locator('[data-pane="report"]').click();assert.equal(await search.inputValue(),'k-77');
    await page.locator('#farmaciaAccountView').selectOption('lot');assert.equal(await search.inputValue(),'');await page.locator('#farmaciaAccountView').selectOption('participant');
    await page.getByRole('button',{name:'Abrir linha do tempo de DEMO-099'}).click();
    assert.equal(await page.locator('#farmaciaCycleNav [aria-selected="true"]').textContent(),'Participantes');assert.equal(await page.locator('#farmaciaParticipantSelect').inputValue(),'CAD-099');
    assert.equal(await page.evaluate(()=>window.pending.length),calls);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true);
    assert.deepEqual(errors,[]);await page.close();
  }}finally{await browser.close();}
});

test('contabilidade por participante: dispensações por visita, retornos por tipo, adesão destacada, filtro, CSV e impressão',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);
    const data=cycleData();
    const event=(id,detail,date,extra={})=>({id,type:'LIFECYCLE',author:'farm@example.invalid',registeredAt:date+'T12:00:00.000Z',data:{positionId:'IN1',occurredOn:date,...detail},...extra});
    data.movements.find(r=>r.id==='RET1').adherenceResult={days:10,consumed:25,expected:25,percent:100};
    data.movements.push(event('DISP2',{action:'dispense',quantity:10,participantId:'CAD-099',participantLabel:'DEMO-099',visit:'C1D1'},'2026-10-20'));
    data.movements.push(event('RET2',{action:'return',dispenseId:'DISP2',quantity:2},'2026-10-24',{adherenceResult:{days:4,consumed:8,expected:10.666,percent:75}}));
    data.movements.push(event('RET-NA',{action:'return',dispenseId:'DISP1',quantity:3,returnTo:'stock',returnKind:'not_administered'},'2026-10-26'));
    await page.evaluate(d=>{FARMACIA_STOCK.data=d;renderFarmaciaEstoque(d);},data);
    await page.locator('[data-pane="report"]').click();
    await page.locator('#farmaciaAccountView').selectOption('participant');
    assert.match(await page.locator('#farmaciaCyclePane .farmacia-cycle-nota').textContent(),/Por participante/);
    const rows=()=>page.evaluate(()=>farmaciaAccountParticipantRows(FARMACIA_CYCLE.accountability).map(r=>[r.participant,r.visit,r.date,r.dispensed,r.used,r.back,r.outstanding,r.adherence,r.returnedOn]));
    assert.deepEqual(await rows(),[['DEMO-014','','2026-10-15',30,5,3,22,100,'2026-10-26'],['DEMO-099','C1D1','2026-10-20',10,2,0,8,75,'2026-10-24']]);
    // Um grupo por participante; adesão fora de 80–120% em destaque.
    assert.deepEqual(await page.locator('#farmaciaCyclePane tr.farmacia-account-group').allInnerTexts(),['DEMO-014 · 1 dispensação','DEMO-099 · 1 dispensação']);
    assert.equal(await page.locator('#farmaciaCyclePane .chip-orange').allInnerTexts().then(t=>t.join('|')),'75%');
    // Zero em traço nas colunas numéricas; o 0 segue para o leitor de tela.
    assert.equal(await page.locator('#farmaciaCyclePane tbody tr').last().locator('td.farmacia-num-zero').innerText().then(t=>t.replace(/\s/g,'')),'—0');
    assert.equal(await page.locator('.farmacia-cycle-dias').textContent(),'15 dias');
    // 22/12/2026: esta visão também ganhou busca e filtro (antes o campo não existia aqui). Sem retorno pendente, a faixa segue só com o resumo.
    assert.equal(await page.locator('#farmaciaAccountSearch').count(),1);assert.equal(await page.locator('#farmaciaCyclePane tr.farmacia-account-group .chip').count(),0);
    await capture(page,'contabilidade-participante',1536);
    // Filtro por participante e fim do período antes do retorno não administrado.
    await page.locator('#farmaciaAccountParticipant').selectOption('CAD-099');
    assert.deepEqual((await rows()).map(r=>r[0]),['DEMO-099']);
    await page.locator('#farmaciaAccountParticipant').selectOption('');
    await page.locator('#farmaciaAccountTo').fill('2026-10-25');await page.locator('#farmaciaAccountTo').dispatchEvent('change');
    assert.deepEqual((await rows())[0],['DEMO-014','','2026-10-15',30,5,0,25,100,'2026-10-25']);
    assert.equal(await page.locator('#farmaciaAccountView').inputValue(),'participant');
    const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Exportar planilha'}).click()]);
    assert.equal(download.suggestedFilename(),'contabilidade-estudo-demonstrativo-a-participantes-2026-10-12-a-2026-10-25.csv');
    const csv=fs.readFileSync(await download.path(),'utf8');
    assert.match(csv,/Contabilidade por participante · Estudo demonstrativo A/);
    assert.match(csv,/DEMO-099;C1D1;20\/10\/2026;Medicamento fictício · Comprimidos de demonstração;comprimido;DEMO-001;;10;2;0;8;75;24\/10\/2026/);
    const html=await page.evaluate(()=>farmaciaAccountPrintHtml());
    assert.match(html,/<h1>Contabilidade por participante<\/h1>/);assert.match(html,/Participante: Todos/);assert.match(html,/75% ⚠/);assert.doesNotMatch(html,/CAD-0/);
    // De volta à visão por lote.
    await page.locator('#farmaciaAccountView').selectOption('lot');assert.equal(await page.locator('#farmaciaAccountParticipant').count(),0);
    assert.match(await page.locator('#farmaciaCyclePane thead').innerText(),/SALDO INICIAL/i);
    assert.deepEqual(errors,[]);await page.close();
  }finally{await browser.close();}
});

test('busca nas abas do ciclo e por kit nos formulários: texto visível, período, aba nova limpa e seleção única',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);
    await page.evaluate(()=>{const d=FARMACIA_STOCK.data,base=d.positions[0];
      d.positions.push({...base,id:'K1',revision:'K1',kit:'KIT-0042',physical:2,available:2,blocked:0});
      d.movements.push({id:'DISP2',type:'LIFECYCLE',author:'farm@example.invalid',registeredAt:'2026-10-20T12:00:00.000Z',data:{action:'dispense',positionId:'K1',quantity:1,participantId:'CAD-021',participantLabel:'DEMO-021',visit:'C3D1',platformReference:'IRT-777',occurredOn:'2026-10-20',document:'DOC-21'}});
      renderFarmaciaEstoque(d);});
    await page.locator('[data-pane="dispense"]').click();
    const rows=page.locator('#farmaciaCyclePane tr[data-cycle-row]');
    assert.equal(await rows.count(),2);assert.match(await rows.first().textContent(),/Kit KIT-0042/);assert.match(await rows.first().textContent(),/Visita C3D1/);
    const search=page.locator('#farmaciaCycleSearch'),status=page.locator('#farmaciaCycleFilterStatus');
    for(const [term,expected] of [['kit-0042','DEMO-021'],['irt-777','DEMO-021'],['c3d1 demo','DEMO-021'],['PRESC-DEMO-14','DEMO-014'],['prescricao','DEMO-014']]){
      await search.fill(term);assert.equal(await rows.filter({visible:true}).count(),1,term);assert.match(await rows.filter({visible:true}).textContent(),new RegExp(expected),term);
    }
    assert.match(await status.textContent(),/1 de 2 registros/);
    // ID interno da posição não aparece na linha: a busca não o encontra.
    await search.fill('K1');assert.equal(await rows.filter({visible:true}).count(),0);assert.match(await status.textContent(),/Nenhum registro/);
    await search.fill('');assert.equal(await status.textContent(),'');
    await page.locator('#farmaciaCycleFrom').fill('2026-10-16');assert.equal(await rows.filter({visible:true}).count(),1);assert.match(await rows.filter({visible:true}).textContent(),/DEMO-021/);
    await page.locator('#farmaciaCycleTo').fill('2026-10-10');assert.match(await status.textContent(),/data inicial é depois/);
    await page.locator('[data-pane="return"]').click();await page.locator('[data-pane="dispense"]').click();
    assert.equal(await search.inputValue(),'');assert.equal(await page.locator('#farmaciaCycleFrom').inputValue(),'');assert.equal(await rows.filter({visible:true}).count(),2);
    await page.locator('[data-pane="destination"]').click();assert.equal(await page.locator('#farmaciaCycleSearch').count(),0);
    // Formulário: participante pelo código e item pelo número do kit do IRT.
    await page.locator('[data-pane="dispense"]').click();await page.getByRole('button',{name:'Registrar dispensação',exact:true}).click();
    const participantSearch=page.getByRole('searchbox',{name:'Buscar em Participante no estudo'});await participantSearch.fill('021');
    await page.evaluate(()=>window.pending.at(-1).success({participants:[{id:'CAD-014',label:'DEMO-014'},{id:'CAD-021',label:'DEMO-021'}]}));
    assert.equal(await page.locator('[name="participantId"]').inputValue(),'CAD-021');
    const kitSearch=page.getByRole('searchbox',{name:'Buscar lote ou kit do item'});
    await kitSearch.fill('0042');assert.equal(await page.locator('[name="guidePosition"]').inputValue(),'K1');assert.equal(await page.locator('[name="guideQuantity"]').getAttribute('max'),'2');
    assert.match(await page.locator('.farmacia-option-status').last().textContent(),/selecionada/);
    const before=await page.evaluate(()=>window.pending.length);await kitSearch.press('Enter');assert.equal(await page.evaluate(()=>window.pending.length),before);
    await kitSearch.fill('demo-001');assert.equal(await page.locator('[name="guidePosition"]').inputValue(),'K1','vários resultados mantêm a escolha que continua visível');
    await kitSearch.fill('zzz');assert.equal(await page.locator('[name="guidePosition"]').inputValue(),'');assert.match(await page.locator('.farmacia-option-status').last().textContent(),/Nenhuma opção/);
    await page.evaluate(()=>{FARMACIA_CYCLE.form=null;FARMACIA_CYCLE.renderData=null;window.appClearUnsavedChanges('farmaciaCyclePane');});
    await page.locator('[data-pane="return"]').click();await page.getByRole('button',{name:'Registrar retorno',exact:true}).click();
    await page.getByRole('searchbox',{name:'Buscar em Dispensação de origem'}).fill('kit-0042');assert.equal(await page.locator('[name="dispenseId"]').inputValue(),'DISP2');
    assert.deepEqual(errors,[]);await page.close();
    const mobile=await cycleFixture(browser,390);await mobile.page.locator('[data-pane="dispense"]').click();
    assert.equal(await mobile.page.locator('#farmaciaCycleSearch').isVisible(),true);await capture(mobile.page,'busca',390);
    assert.equal(await mobile.page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true);
    assert.deepEqual(mobile.errors,[]);
  }finally{await browser.close();}
});

test('retorno mostra participante e dispensação de origem; abas por teclado; topo com Atualizar e horário',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);
    assert.equal(await page.locator('#farmaciaContext #farmaciaRefreshAction').isVisible(),true);
    assert.equal(await page.locator('.farmacia-view-toolbar button[aria-label="Atualizar estoque"]').count(),0);
    assert.equal(await page.locator('#farmaciaCycleNav').getAttribute('role'),'tablist');
    await page.locator('[data-pane="dispense"]').click();
    const tab=page.locator('#farmaciaCycleNav [aria-selected="true"]');
    assert.equal(await tab.textContent(),'Dispensações');assert.equal(await tab.getAttribute('tabindex'),'0');
    await tab.focus();await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#farmaciaCycleNav [aria-selected="true"]').textContent(),'Retornos do participante');
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.pane),'return');
    const row=page.locator('#farmaciaCyclePane tr[data-cycle-row]').first();
    assert.equal(await page.locator('#farmaciaCyclePane thead th').nth(2).textContent(),'Participante / Visita');
    assert.equal(await row.locator('td').nth(2).innerText(),'DEMO-014\nDispensado em 15/10/2026 · Prescrição PRESC-DEMO-14');
    await page.locator('#farmaciaCycleSearch').fill('presc-demo-14');assert.equal(await row.isVisible(),true);
    await page.locator('#farmaciaCycleSearch').fill('assignment_return');assert.equal(await row.isVisible(),false,'nome do ícone não entra na busca');
    await page.locator('#farmaciaCycleSearch').fill('DISP1');assert.equal(await row.isVisible(),false,'identificador interno não entra na busca');
    await page.keyboard.press('Home');assert.equal(await page.locator('#farmaciaCycleNav [aria-selected="true"]').textContent(),'Retornos do participante','Home só vale nas abas');
    await page.locator('#farmaciaCycleNav [aria-selected="true"]').focus();await page.keyboard.press('Home');
    assert.equal(await page.locator('#farmaciaCycleNav [aria-selected="true"]').textContent(),'Estoque');
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

test('estoque agrupado por produto: linha-mãe soma lotes, recolhe, abre na busca e recalcula no filtro',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{for(const width of [1280,390]){
    const {page,errors}=await cycleFixture(browser,width);
    const grupo=page.locator('#farmaciaInventoryResults tr[data-farmacia-grupo="PR1"]'),toggle=grupo.locator('.farmacia-grupo-toggle');
    assert.equal(await grupo.isVisible(),true);
    assert.match(await grupo.innerText(),/Medicamento fictício\s*1 lote\b/);
    assert.match(await grupo.innerText(),/115 comprimidos.*100 comprimidos.*15 comprimidos/s);
    assert.equal(await page.locator('#farmaciaInventoryResults tr.farmacia-lote-filho').count(),2);
    assert.match(await page.locator('[data-farmacia-position="RET1"] .farmacia-lote-id').innerText(),/DEMO-001\nRetorno do participante$/);
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    assert.equal(await page.locator('#farmaciaInventoryResults tr.farmacia-lote-filho:visible').count(),0);
    assert.equal(await page.evaluate(()=>document.activeElement.classList.contains('farmacia-grupo-toggle')),true);
    assert.match(await grupo.getAttribute('class'),/reg-linha-semana|farmacia-grupo-fechado/);
    await page.locator('#farmaciaSearch').fill('segregada');
    assert.equal(await toggle.getAttribute('aria-expanded'),'true');assert.equal(await toggle.isDisabled(),true);
    assert.equal(await page.locator('[data-farmacia-position="RET1"]').isVisible(),true);assert.equal(await page.locator('[data-farmacia-position="IN1"]').isVisible(),false);
    assert.match(await grupo.innerText(),/1 lote\b/);
    await page.locator('#farmaciaSearch').fill('Medicamento fictício');
    assert.equal(await page.locator('#farmaciaInventoryResults tr.farmacia-lote-filho:visible').count(),2);
    await page.locator('#farmaciaSearch').fill('');
    assert.equal(await page.locator('#farmaciaInventoryResults tr.farmacia-lote-filho:visible').count(),0);
    await toggle.click();assert.equal(await toggle.getAttribute('aria-expanded'),'true');
    await page.locator('[data-filter="available"]').click();
    assert.match(await grupo.innerText(),/1 lote\b/);assert.match(await grupo.innerText(),/110 comprimidos/);
    await page.locator('[data-filter="all"]').click();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true);
    assert.deepEqual(errors,[]);await page.close();
  }}finally{await browser.close();}
});

test('participantes: lista de escolha, busca sem perder o foco, linha do tempo, atalhos e troca de escopo',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{for(const width of [1536,1280,390]){
    const {page,errors}=await cycleFixture(browser,width);await installMaterialIcons(page);await page.addStyleTag({content:'.material-symbols-outlined{font-size:18px!important}'});
    const event=(id,detail,date,extra={})=>({id,type:'LIFECYCLE',author:'farm@example.invalid',registeredAt:date+'T12:00:00.000Z',data:{positionId:'IN1',occurredOn:date,...detail},...extra});
    const data=cycleData(),guide={action:'dispense',participantId:'CAD-099',participantLabel:'DEMO-099',visit:'C1D1',validThrough:'2026-10-22',guideId:'0a1b2c3d-guia-demo',prescription:'PRESC-99',platformReference:'IRT-99'};
    data.products.push({...data.products[0],id:'PR2',name:'Infusão fictícia',unit:'frasco'});
    data.positions.push({...data.positions[0],id:'IN2',productId:'PR2',lot:'DEMO-002',kit:'KIT-7',physical:5,available:5,blocked:0});
    data.movements.push(event('DISP2',{...guide,quantity:20},'2026-10-16'),event('DISP3',{...guide,positionId:'IN2',quantity:2},'2026-10-16'),
      event('DEP1',{action:'transport_departure',positionId:'IN2',dispenseId:'DISP3',operation:'administration',quantity:1,departureTime:'09:00',origin:'Farmácia',destination:'Centro de infusão'},'2026-10-17'),
      event('RET2',{action:'return',dispenseId:'DISP2',quantity:8},'2026-10-22',{adherenceResult:{percent:75}}));
    await page.evaluate(d=>{FARMACIA_STOCK.data=d;renderFarmaciaEstoque(d);},data);
    const pane=page.locator('#farmaciaCyclePane'),select=page.locator('#farmaciaParticipantSelect'),search=pane.locator('.farmacia-option-search'),events=pane.locator('.farmacia-cycle-event');
    const calls=await page.evaluate(()=>window.pending.length);
    await page.locator('#farmaciaCycleTab-return').click();await page.locator('#farmaciaCycleTab-return').focus();
    if(width>=1280)assert.equal(await page.locator('#farmaciaCycleNav').evaluate(n=>n.scrollWidth<=n.clientWidth),true,'as nove abas cabem sem rolagem');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.pane),'participant');
    assert.match(await pane.innerText(),/Clique em um participante/);assert.equal(await pane.locator('tbody tr').count(),2);assert.equal(await page.locator('#farmaciaParticipantClear').isVisible(),false,'sem escolha, sem X');assert.equal(await pane.locator('thead th').last().evaluate(n=>window.getComputedStyle(n).textAlign),'left');await capture(page,'participantes-lista',width);
    await search.pressSequentially('demo-09');
    assert.equal(await select.inputValue(),'CAD-099');assert.equal(await search.inputValue(),'demo-09');assert.equal(await search.evaluate(n=>n===document.activeElement),true);
    assert.equal(await events.count(),3);assert.equal(await events.last().locator('.farmacia-part-itens li').count(),2);
    assert.match(await events.last().innerText(),/Dispensação · Visita C1D1[\s\S]*Guia nº 0A1B2C3D · 2 itens[\s\S]*Uso previsto até 22\/10\/2026[\s\S]*Retorno pendente: 2 frascos/);
    assert.match(await events.nth(1).innerText(),/Aguardando chegada/);
    assert.doesNotMatch(await pane.innerText(),/CAD-099|DISP2/);
    await capture(page,'participantes',width);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true);
    await page.locator('#farmaciaParticipantOrder').selectOption('asc');assert.equal(await events.first().getAttribute('data-event'),'dispense');
    await page.locator('#farmaciaParticipantFrom').fill('2026-10-20');await page.locator('#farmaciaParticipantFrom').dispatchEvent('change');
    assert.equal(await events.count(),1);assert.match(await pane.innerText(),/1 de 3 eventos no período/);
    // Digitar outro código solta a escolha anterior e filtra a lista.
    await search.fill('demo');assert.equal(await select.inputValue(),'CAD-099');
    await search.fill('zzz');assert.equal(await select.inputValue(),'');assert.match(await pane.innerText(),/Nenhum participante encontrado/);
    await search.fill('');assert.equal(await pane.locator('tbody tr').count(),2);
    // A linha inteira abre; "Todos os participantes" volta à lista com o foco no mesmo participante; Enter abre pelo teclado.
    const linha=pane.locator('tr[data-participant-id="CAD-099"]');
    await linha.locator('td').nth(1).click();
    assert.equal(await page.evaluate(()=>document.activeElement.id),'farmaciaParticipantSelect');assert.equal(await select.inputValue(),'CAD-099');
    await pane.getByRole('button',{name:'Todos os participantes',exact:true}).click();
    assert.equal(await select.inputValue(),'');assert.equal(await pane.locator('tbody tr').count(),2);assert.equal(await page.evaluate(()=>document.activeElement.closest('tr').dataset.participantId),'CAD-099');
    await page.keyboard.press('Enter');assert.equal(await select.inputValue(),'CAD-099');
    // O X do seletor também volta à lista e limpa a busca; escolher pelo próprio seletor o mostra de novo.
    const limpar=page.getByRole('button',{name:'Limpar participante e voltar à lista'});
    await search.fill('demo-09');assert.equal(await limpar.isVisible(),true);await capture(page,'participantes-x',width);await limpar.click();
    assert.equal(await select.inputValue(),'');assert.equal(await search.inputValue(),'');assert.equal(await pane.locator('tbody tr').count(),2);assert.equal(await limpar.isVisible(),false);
    assert.equal(await page.evaluate(()=>document.activeElement.closest('tr').dataset.participantId),'CAD-099');
    await select.selectOption('CAD-099');assert.equal(await limpar.isVisible(),true);
    // Atalhos: documento e Ciclo do lote; ao voltar, a escolha continua.
    await pane.getByRole('button',{name:'Imprimir registro'}).first().click();await page.keyboard.press('Escape');
    await page.locator('#farmaciaParticipantFrom').fill('');await page.locator('#farmaciaParticipantFrom').dispatchEvent('change');
    await pane.getByRole('button',{name:/Abrir ciclo do lote de Infusão fictícia/}).first().click();
    assert.equal(await page.locator('#farmaciaCycleNav [aria-selected="true"]').textContent(),'Ciclo do lote');assert.match(await pane.innerText(),/Lote DEMO-002 · Kit KIT-7/);
    await page.locator('#farmaciaCycleTab-participant').click();assert.equal(await select.inputValue(),'CAD-099');
    assert.equal(await page.evaluate(()=>window.pending.length),calls,'nenhuma chamada ao servidor');
    // Recarga sem o participante escolhido: volta a lista, e a busca continua filtrando.
    await page.evaluate(d=>{const outro=d.movements.find(r=>r.id==='DISP1');
      const movements=d.movements.filter(r=>!['DISP2','DISP3','DEP1','RET2'].includes(r.id)).concat(['DEMO-021','DEMO-022','OUTRO-1'].map((label,i)=>({...outro,id:'NOVO'+i,data:{...outro.data,participantId:'NOVO-'+i,participantLabel:label}})));
      FARMACIA_STOCK.data={...d,movements};renderFarmaciaEstoque(FARMACIA_STOCK.data);},data);
    assert.equal(await select.inputValue(),'');assert.equal(await pane.locator('tbody tr').count(),4);
    await search.fill('demo-02');assert.equal(await pane.locator('tbody tr').count(),2);
    await search.fill('zzz');assert.match(await pane.innerText(),/Nenhum participante encontrado/);
    // Outro estudo com o mesmo participantId não herda a escolha.
    await page.evaluate(d=>{farmaciaEstoqueReset();FARMACIA_STOCK.studyId='P2';FARMACIA_STOCK.data=d;renderFarmaciaEstoque(d);},data);
    await page.locator('#farmaciaCycleTab-participant').click();assert.equal(await select.inputValue(),'');assert.equal(await events.count(),0);
    assert.deepEqual(errors,[]);await page.close();
  }}finally{await browser.close();}
});

test('listas de registros não espremem o evento: palavras inteiras no celular, sem rolagem no computador, botões alinhados e emprestados no padrão',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{for(const width of [1536,1280,768,390]){
    const {page,errors}=await cycleFixture(browser,width);await installMaterialIcons(page);
    const d=cycleData(),add=(id,data)=>d.movements.push({id,type:'LIFECYCLE',registeredAt:'2026-10-26T12:00:00.000Z',author:'farm@example.invalid',data});
    d.products.push({id:'PR-LOAN',name:'Mochila térmica fictícia',category:'material',materialUse:'loan',presentation:'1 mochila',unit:'unidade',control:'quantity',supplySource:'sponsor',storage:{min:2,max:8,instructions:''}});
    d.positions.push({id:'IN-LOAN',revision:'DISP-LOAN',productId:'PR-LOAN',lot:'MOCH-1',expiry:'2030-12-31',location:'IPS AF-01 → Gaveta 12',locationRef:{unitId:'UNIT-1',position:'Gaveta 12'},physical:1,available:1,pending:0,blocked:0,origin:'initial',countedOn:'2026-10-12',registeredAt:'2026-10-12T16:10:00.000Z',author:'farm@example.invalid'});
    add('DISP-LOAN',{action:'dispense',positionId:'IN-LOAN',quantity:1,participantId:'CAD-014',participantLabel:'DEMO-014',visit:'Week 4',occurredOn:'2026-10-20',document:''});
    add('DEP1',{action:'transport_departure',operation:'administration',positionId:'IN1',quantity:10,occurredOn:'2026-10-26',departureTime:'09:00',origin:'Farmácia',destination:'Local de teste',min:15,max:25});
    add('ARR1',{action:'transport_arrival',departureId:'DEP1',positionId:'IN1',occurredOn:'2026-10-26',arrivalTime:'09:40',currentTemperature:22});
    add('DEP2',{action:'transport_departure',operation:'administration',positionId:'IN1',quantity:5,occurredOn:'2026-10-26',departureTime:'10:00',origin:'Farmácia',destination:'Ambulatório',min:15,max:25});
    add('DES1',{action:'destination',memoId:'M1',memoNumber:'MEMO-DEMO-01',destination:'sponsor',reasonCategory:'expired',positionId:'IN1',quantity:3,authorization:'AUT-1',occurredOn:'2026-10-26'});
    await page.evaluate(data=>{FARMACIA_STOCK.data=data;renderFarmaciaEstoque(data);},d);
    for(const pane of ['dispense','return','destination','transport']){
      await page.locator('[data-pane="'+pane+'"]').click();
      const m=await page.evaluate(()=>({
        rows:Array.from(document.querySelectorAll('#farmaciaCyclePane tbody tr')).map(r=>r.offsetHeight),
        text:Array.from(document.querySelectorAll('#farmaciaCyclePane .farmacia-evento>span:last-child')).map(e=>e.offsetWidth),
        tops:Array.from(document.querySelectorAll('#farmaciaCyclePane tbody tr')).map(r=>Array.from(r.querySelectorAll('td:last-child .tc-acao')).map(b=>Math.round(b.getBoundingClientRect().top))),
        scroll:Array.from(document.querySelectorAll('#farmaciaCyclePane .farmacia-stock-scroll')).map(s=>s.scrollWidth-s.clientWidth),
        page:document.documentElement.scrollWidth-document.documentElement.clientWidth}));
      const at=pane+' '+width+' '+JSON.stringify(m);
      assert.ok(m.rows.length&&m.rows.every(h=>h<=125),'linha alta demais: '+at);assert.ok(m.text.every(w=>w>=120),'evento espremido: '+at);
      assert.ok(m.tops.every(t=>t.length<2||t[1]===t[0]||t[1]-t[0]>=30),'botões desalinhados: '+at);assert.ok(m.page<=0,at);if(width>=1280)assert.ok(m.scroll.every(n=>n<=0),'rolagem lateral: '+at);
      await capture(page,'lista-'+pane,width);
    }
    await page.locator('[data-pane="return"]').click();
    const loan=page.locator('.farmacia-cycle-loans tbody tr');assert.equal(await loan.locator('.farmacia-evento').count(),1);assert.match(await loan.textContent(),/Week 4.*Lote MOCH-1.*1 unidade/);
    await page.locator('.farmacia-cycle-loans').scrollIntoViewIfNeeded();await capture(page,'emprestados',width);
    assert.deepEqual(errors,[]);await page.close();
  }}finally{await browser.close();}
});
