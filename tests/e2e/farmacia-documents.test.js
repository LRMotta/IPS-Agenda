'use strict';
/* global document, window, FARMACIA_STOCK, farmaciaDocumentHtml, farmaciaCycleNavigate, farmaciaEstoqueReset, farmaciaAccountRows, farmaciaAdherencePeriods, farmaciaParticipantRows, FARMACIA_CYCLE, farmaciaCycleCalculate, farmaciaCycleDose, appClearUnsavedChanges, DOMParser */
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {loadPlaywright}=require('../helpers/playwright-runtime');
const {cycleFixture,cycleData}=require('../helpers/farmacia-cycle-browser-fixture');

test('impressão abre prévia de dispensação e ficha consolidada em desktop/celular sem mutações',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{for(const width of [1536,390]){
    const {page,errors}=await cycleFixture(browser,width);
    await page.evaluate(()=>{window.CURRENT_ACCESS={ok:true,name:'Profissional de Teste Completo',firstName:'Profissional',email:'impressor@example.invalid'};});
    const before=await page.evaluate(()=>JSON.stringify(FARMACIA_STOCK.data));
    await page.locator('[data-pane="dispense"]').click();
    const popupReady=page.waitForEvent('popup');await page.getByRole('button',{name:'Imprimir registro',exact:true}).click();const preview=await popupReady;
    await preview.waitForLoadState();
    assert.match(await preview.title(),/Registro de dispensação/);
    assert.match(await preview.locator('header.head').innerText(),/Emitido por Profissional de Teste Completo/);
    assert.doesNotMatch(await preview.locator('header.head').innerText(),/IPS \| UCS/);
    assert.equal(await preview.locator('.signature-name').first().innerText(),'Profissional de Teste Completo');
    assert.equal(await preview.locator('.signature-name').nth(1).innerText(),'');
    assert.equal(await preview.evaluate(()=>window.opener),null);
    assert.equal(await preview.locator('.document-logo').count(),1);
    assert.match(await preview.locator('.document-logo').getAttribute('src'),/^data:image\/png;base64,/);
    assert.match(await preview.locator('body').innerText(),/DEMO-014/);
    assert.match(await preview.locator('body').innerText(),/PRESC-DEMO-14/);
    // Sem identificadores internos: só o número curto do registro.
    assert.match(await preview.title(),/— DISP1$/);
    assert.doesNotMatch(await preview.locator('body').innerText(),/Identificador do registro|Dispensação vinculada|ID do estudo|Classe de acesso|Posição de referência|Referência da emissão/);
    assert.equal(await preview.locator('.signature').count(),2);
    assert.match(await preview.locator('.signatures').innerText(),/Nome legível/);
    await preview.evaluate(()=>{window.printed=false;window.print=()=>{window.printed=true;};});
    await preview.getByRole('button',{name:'Imprimir / Salvar em PDF',exact:true}).click();assert.equal(await preview.evaluate(()=>window.printed),true);
    await preview.emulateMedia({media:'print'});assert.equal(await preview.locator('.toolbar').isVisible(),false);
    const dir=process.env.PLAYWRIGHT_ARTIFACTS_DIR||path.join(os.tmpdir(),'ips-agenda-playwright');fs.mkdirSync(dir,{recursive:true});
    if(width===1536)await preview.pdf({path:path.join(dir,'farmacia-dispensacao.pdf'),preferCSSPageSize:true});
    await preview.emulateMedia({media:'screen'});await preview.setViewportSize({width,height:1000});
    await preview.screenshot({path:path.join(dir,'farmacia-documento-'+width+'.png'),fullPage:true});
    assert.equal(await preview.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true);
    await preview.close();
    await page.evaluate(()=>farmaciaCycleNavigate('cycle','RET1'));
    const lotReady=page.waitForEvent('popup');await page.getByRole('button',{name:'Imprimir ficha do lote / kit',exact:true}).click();const lot=await lotReady;
    assert.match(await lot.title(),/Ficha de controle/);assert.equal(await lot.locator('table').first().locator('tbody tr').count(),2);assert.equal(await lot.locator('.lot-table tbody tr').count(),4);
    assert.match(await lot.locator('body').innerText(),/RET-DEMO-01/);await lot.close();
    assert.equal(await page.evaluate(()=>JSON.stringify(FARMACIA_STOCK.data)),before);
    assert.equal(await page.evaluate(()=>window.pending.length),0);
    assert.deepEqual(errors,[]);await page.close();
  }}finally{await browser.close();}
});

test('documentos vinculam transporte, destinação e adesão histórica sem incluir retornos futuros',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);const data=cycleData({farmaciaAccess:'read'});
    const event=(id,detail)=>({id,type:'LIFECYCLE',author:'farm@example.invalid',registeredAt:'2026-10-26T12:00:00.000Z',data:{positionId:'IN1',occurredOn:'2026-10-26',...detail}});
    const ret=data.movements.find(r=>r.id==='RET1');ret.data.adherence={dailyDose:2,firstDose:'2026-10-15',lastDose:'2026-10-24',confirmedFixedDose:true};ret.adherenceResult={days:10,consumed:25,expected:20,percent:125};
    data.movements.push(event('RET-LATER',{action:'return',dispenseId:'DISP1',quantity:3}));
    data.movements.push(event('DEP1',{action:'transport_departure',operation:'administration',dispenseId:'DISP1',quantity:10,origin:'Origem A',destination:'Destino B',departureTime:'09:00',thermometer:'TERM1',min:15,max:25,departureTemperature:20}));
    data.movements.push({...event('ARR1',{action:'transport_arrival',departureId:'DEP1',arrivalTime:'10:00',currentTemperature:22,minTemperature:20,maxTemperature:27,confirmed:true}),excursion:true});
    data.movements.push(event('DEST1',{action:'destination',quantity:2,from:'blocked',destination:'disposal',authorization:'AUT-123',document:'CERT-456',reason:'Descarte documentado'}));
    await page.evaluate(d=>{FARMACIA_STOCK.data=d;},data);
    const retHtml=await page.evaluate(()=>farmaciaDocumentHtml('RET1',false));
    await page.setContent(retHtml);assert.match(await page.title(),/^Ficha de retorno de medicação — RET1$/);assert.match(await page.locator('body').innerText(),/125%/);
    // O retorno posterior (outra data) fica fora da ficha e do acumulado.
    const cells=await page.locator('table').first().locator('tbody tr td').allInnerTexts();
    assert.deepEqual(cells.slice(4),['15/10/2026','30 comprimidos','5 comprimidos','5 comprimidos','Kit utilizado: segregado']);
    assert.doesNotMatch(await page.locator('body').innerText(),/DISP1|RET-LATER|Dispensação vinculada|3 comprimido/);
    // Use another fixture: setContent deliberately removed the original app scripts.
    const next=await cycleFixture(browser);await next.page.evaluate(d=>{FARMACIA_STOCK.data=d;},data);
    const dep=await next.page.evaluate(()=>farmaciaDocumentHtml('DEP1',false));const arr=await next.page.evaluate(()=>farmaciaDocumentHtml('ARR1',false));
    await page.setContent(dep);assert.equal(await page.locator('section').count(),3);assert.match(await page.locator('body').innerText(),/Destino B/);assert.match(await page.locator('body').innerText(),/Identificada — requer avaliação/);
    await page.setContent(arr);assert.match(await page.locator('body').innerText(),/TERM1/);assert.doesNotMatch(await page.locator('body').innerText(),/Saída vinculada|ARR1/);assert.match(await page.title(),/— DEP1$/);assert.match(await page.locator('body').innerText(),/Responsável pelo recebimento/);
    await page.setContent(await next.page.evaluate(()=>farmaciaDocumentHtml('DEST1',false)));assert.match(await page.locator('body').innerText(),/AUT-123/);assert.match(await page.locator('body').innerText(),/CERT-456/);
    assert.deepEqual(errors,[]);assert.deepEqual(next.errors,[]);
  }finally{await browser.close();}
});

test('ficha de retorno reúne os retornos do participante na mesma data e identifica o não administrado',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);const data=cycleData({farmaciaAccess:'read'});
    const event=(id,detail,author='farm@example.invalid')=>({id,type:'LIFECYCLE',author,registeredAt:'2026-10-26T12:00:00.000Z',data:{positionId:'IN1',occurredOn:'2026-10-26',document:'',reason:'',confirmed:true,...detail}});
    data.movements.push(event('DISP2',{action:'dispense',quantity:10,participantId:'CAD-014',participantLabel:'DEMO-014',visit:'C2D1',occurredOn:'2026-10-20'}));
    data.movements.push(event('DISP3',{action:'dispense',quantity:4,participantId:'CAD-099',participantLabel:'DEMO-099',visit:'C1D1',occurredOn:'2026-10-20'}));
    data.movements.push(event('RETA',{action:'return',dispenseId:'DISP1',quantity:6,location:'IPS AF-01 → Área segregada',document:'RET-DOC-A'}));
    data.movements.push(event('RETB',{action:'return',dispenseId:'DISP2',quantity:10,returnTo:'stock',returnKind:'not_administered',reversalReference:'IRT-REV-7'},'outra@example.invalid'));
    data.movements.push(event('RETC',{action:'return',dispenseId:'DISP3',quantity:1,location:'IPS AF-01 → Área segregada'}));
    data.authors={'farm@example.invalid':{name:'Farmacêutica Demo',registration:'CRF-RS 12345'}};
    await page.evaluate(d=>{FARMACIA_STOCK.data=d;window.CURRENT_ACCESS={ok:true,name:'Emissor Demo',registroProfissional:'CRF-RS 999'};},data);
    const read=id=>page.evaluate(id=>{const doc=new DOMParser().parseFromString(farmaciaDocumentHtml(id,false),'text/html');return {title:doc.title,text:doc.body.innerText,rows:Array.from(doc.querySelectorAll('table')[0].querySelectorAll('tbody tr')).map(tr=>Array.from(tr.cells).map(td=>td.textContent))};},id);
    // Imprimir qualquer um dos dois dá a mesma ficha; o outro participante fica de fora.
    const a=await read('RETB'),b=await read('RETA');
    assert.equal(a.title,'Ficha de retorno de medicação — RETA');assert.equal(b.title,a.title);assert.deepEqual(b.rows,a.rows);
    assert.equal(a.rows.length,2);assert.match(a.text,/Medicamentos retornados \(2\)/);assert.match(a.text,/Total retornado nesta ficha:\s*16 comprimido/);
    assert.deepEqual(a.rows[0].slice(5),['30 comprimidos','6 comprimidos','11 comprimidos','Kit utilizado: segregado em IPS AF-01 → Área segregada']);
    assert.deepEqual(a.rows[1].slice(4),['20/10/2026 · C2D1','10 comprimidos','10 comprimidos','10 comprimidos','Não administrado: volta ao estoque']);
    assert.equal(a.text.match(/DEMO-014/g).length,1);assert.doesNotMatch(a.text,/DEMO-099|RETC|DISP2|Adesão estimada|farm@example\.invalid/);
    // Autor sem cadastro em Users aparece pelo e-mail, como nos demais documentos.
    assert.match(a.text,/Registrado por\s*Farmacêutica Demo · CRF-RS 12345 · outra@example\.invalid/);
    assert.match(a.text,/Item 1\s*Referência documental: RET-DOC-A/);assert.match(a.text,/Item 2\s*Reversão no IRT \/ autorização: IRT-REV-7/);
    assert.match(a.text,/Nome legível:\s*Emissor Demo · CRF-RS 999/);
    const c=await read('RETC');assert.equal(c.rows.length,1);assert.match(c.text,/DEMO-099/);assert.equal(c.title,'Ficha de retorno de medicação — RETC');
    // A ficha do lote traz cada retorno como uma linha, com a entrada e o saldo.
    assert.match(await page.evaluate(()=>farmaciaDocumentHtml('IN1',true)),/Não administrado: voltou ao estoque \(IRT-REV-7\)/);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

test('ficha do lote mostra investigador, faixa e saldo a cada movimento, igual ao da Contabilidade',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);const data=cycleData({farmaciaAccess:'read',studyInvestigator:'Investigador(a) Demo'});
    const event=(id,detail,date='2026-10-26')=>({id,type:'LIFECYCLE',author:'farm@example.invalid',registeredAt:date+'T12:00:00.000Z',data:{positionId:'IN1',occurredOn:date,document:'',reason:'',...detail}});
    // Transporte de armazenamento: a chegada cria outra posição do mesmo lote e não muda o saldo do lote.
    data.movements.push(event('DEP1',{action:'transport_departure',operation:'storage',quantity:20,origin:'Sala A',destination:'Sala B',departureTemperature:20,min:15,max:25}));
    data.movements.push({...event('ARR1',{action:'transport_arrival',departureId:'DEP1',minTemperature:19,maxTemperature:27}),excursion:true});delete data.movements.at(-1).data.positionId;
    data.movements.push(event('DEST1',{action:'destination',quantity:5,from:'blocked',destination:'disposal',authorization:'AUT-123'}));data.movements.at(-1).data.positionId='RET1';
    // Lançamento retroativo: entra na data da atividade, não no fim.
    data.movements.push({...event('DISP0',{action:'dispense',quantity:10,participantId:'CAD-099',participantLabel:'DEMO-099',visit:'C1D1'},'2026-10-13'),retroactive:true});
    Object.assign(data.positions.find(p=>p.id==='IN1'),{physical:80,available:70,blocked:10});Object.assign(data.positions.find(p=>p.id==='RET1'),{physical:0,blocked:0});
    data.positions.push({...data.positions[0],id:'ARR1',revision:'ARR1',physical:20,available:20,blocked:0,origin:'transport',location:'Sala B'});
    await page.evaluate(d=>{FARMACIA_STOCK.data=d;},data);
    const read=()=>page.evaluate(()=>{const html=farmaciaDocumentHtml('IN1',true),doc=new DOMParser().parseFromString(html,'text/html');return {html,text:doc.body.innerText,rows:Array.from(doc.querySelectorAll('.lot-table tbody tr')).map(tr=>Array.from(tr.cells).map(td=>td.textContent)),final:farmaciaAccountRows({from:'2026-10-01',to:'2026-12-31'})[0].final};});
    const lot=await read();
    assert.match(lot.text,/Investigador\(a\) Principal\s*Investigador\(a\) Demo/);assert.match(lot.text,/Faixa de temperatura\s*15 a 25 °C/);
    assert.deepEqual(lot.rows.map(r=>[r[0],r[1],r[4],r[5],r[6]]),[
      ['12/10/2026','Saldo inicial','140','—','140'],['13/10/2026','Dispensação','—','10','130'],['15/10/2026','Dispensação','—','30','100'],
      ['25/10/2026','Retorno do participante','5','—','105'],['26/10/2026','Bloqueio','—','—','105'],['26/10/2026','Saída para transporte','—','—','105'],
      ['26/10/2026','Chegada do transporte','—','—','105'],['26/10/2026','Destinação final','—','5','100']]);
    assert.equal(lot.final,100);assert.doesNotMatch(lot.text,/difere do saldo físico/);
    assert.match(lot.rows[1][2],/DEMO-099 · C1D1/);assert.match(lot.rows[1][3],/Lançamento retroativo/);assert.match(lot.rows[6][3],/No trajeto: 19 a 27 °C\s*Excursão de temperatura/);
    // Folha A4 real, para conferência visual.
    const preview=await browser.newPage();await preview.setContent(lot.html);const dir=process.env.PLAYWRIGHT_ARTIFACTS_DIR||path.join(os.tmpdir(),'ips-agenda-playwright');fs.mkdirSync(dir,{recursive:true});
    await preview.pdf({path:path.join(dir,'farmacia-ficha-lote.pdf'),preferCSSPageSize:true});await preview.setViewportSize({width:760,height:1050});await preview.emulateMedia({media:'print'});await preview.screenshot({path:path.join(dir,'farmacia-ficha-lote.png'),fullPage:true});await preview.close();
    // Histórico que não fecha com o saldo atual é avisado; no Geral não há investigador.
    await page.evaluate(()=>{FARMACIA_STOCK.data.positions[0].physical=79;});assert.match((await read()).text,/saldo das movimentações \(100 comprimidos\) difere do saldo físico atual \(99 comprimidos\)/);
    await page.evaluate(()=>{FARMACIA_STOCK.studyId='@IPS_COMMON';});assert.doesNotMatch((await read()).text,/Investigador\(a\) Principal/);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

test('adesão soma os frascos do mesmo período, marca a parcial e não mistura dose, produto ou período',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);const data=cycleData({farmaciaAccess:'read',studyInvestigator:'Investigador(a) Demo'});
    data.products.push({...data.products[0],id:'PR2',name:'Outra concentração'});
    data.positions=[['A','PR1','LA'],['B','PR1','LB'],['C','PR2','LC']].map(([id,productId,lot])=>({...data.positions[0],id,revision:id,productId,lot}));data.movements=[];
    const event=(id,date,detail,extra={})=>({id,type:'LIFECYCLE',author:'farm@example.invalid',registeredAt:date+'T12:00:00.000Z',data:{occurredOn:date,document:'',reason:'',confirmed:true,...detail},...extra});
    const dispense=(id,positionId)=>event(id,'2026-08-01',{action:'dispense',positionId,quantity:30,participantId:'CAD-014',participantLabel:'DEMO-014',visit:'C1D1'});
    const dose=(over={})=>({dailyDose:1,firstDose:'2026-08-01',lastDose:'2026-09-25',confirmedFixedDose:true,...over});
    const back=(id,date,dispenseId,positionId,quantity,adherence=dose(),days=56)=>event(id,date,{action:'return',positionId,dispenseId,quantity,location:'Área segregada',adherence},{adherenceResult:{days,consumed:30-quantity,expected:days*adherence.dailyDose,percent:(30-quantity)/(days*adherence.dailyDose)*100}});
    data.movements=[dispense('D1','A'),dispense('D2','B'),dispense('D3','C'),back('R1','2026-09-26','D1','A',0),back('R2','2026-09-27','D2','B',4)];
    const run=movements=>page.evaluate(([d,m])=>{FARMACIA_STOCK.data={...d,movements:m};const p=farmaciaAdherencePeriods(m);return Object.fromEntries(Object.keys(p).map(id=>[id,[Math.round(p[id].percent*10)/10,p[id].ids.length,p[id].missing]]));},[data,movements]);
    const [d1,d2,d3,r1,r2]=data.movements;
    assert.deepEqual(await run([d1,d2,d3,r1,r2]),{D1:[100,2,0],D2:[100,2,0]},'dois frascos: 56 de 56; outra concentração fica fora');
    assert.deepEqual(await run([d1,d2,d3,r1]),{D1:[53.6,1,1]},'falta o segundo frasco');
    const cheio=event('RS','2026-09-26',{action:'return',positionId:'B',dispenseId:'D2',quantity:30,returnTo:'stock',returnKind:'not_administered'});
    assert.deepEqual(await run([d1,d2,d3,r1,cheio]),{D1:[53.6,1,0]},'o que voltou inteiro ao estoque não falta');
    assert.deepEqual(await run([d1,d2,d3,r1,back('R2','2026-09-27','D2','B',4,dose({dailyDose:2}))]),{D1:[53.6,1,1],D2:[23.2,1,1]},'dose diferente no mesmo período não soma e fica parcial');
    const first=dose({lastDose:'2026-08-30'}),second=dose({firstDose:'2026-08-31',lastDose:'2026-09-29'});
    assert.deepEqual(await run([d1,d2,d3,back('R1','2026-08-30','D1','A',0,first,30),back('R2','2026-09-29','D2','B',3,second,30)]),{D1:[100,1,0],D2:[90,1,0]},'períodos seguidos são avaliados cada um por si');
    const outro={...d2,data:{...d2.data,participantId:'CAD-099'}};assert.deepEqual((await run([d1,outro,d3,r1])).D1,[53.6,1,0],'outro participante não conta');
    // Cada ficha vale até o próprio último retorno: a primeira fica parcial; a segunda já fecha o período.
    await run(data.movements);
    const sheet=id=>page.evaluate(id=>{const doc=new DOMParser().parseFromString(farmaciaDocumentHtml(id,false),'text/html');return {text:doc.body.innerText,row:Array.from(doc.querySelectorAll('table')[1].querySelectorAll('tbody tr')).map(tr=>Array.from(tr.cells).map(td=>td.textContent))};},id);
    const a=await sheet('R1'),b=await sheet('R2');
    assert.match(a.text,/Investigador\(a\) Principal\s*Investigador\(a\) Demo/);assert.doesNotMatch(a.text,/Faixa de temperatura/);
    assert.deepEqual(a.row.map(r=>[r[0],r[7]]),[['1','53.6% (parcial: falta avaliar 1 item)']].map(r=>[r[0],r[1].replace('.',a.row[0][7].includes(',')?',':'.')]));
    assert.deepEqual(b.row.map(r=>[r[0],r[4],r[5],r[6],r[7]]),[['1 + 1 de outra ficha','56','56 comprimidos','56 comprimidos','100%']]);
    // Listas, Contabilidade e cartão do participante usam a mesma soma; o período conta uma vez.
    await page.evaluate(()=>farmaciaCycleNavigate('return'));
    assert.equal(await page.locator('.chip-green',{hasText:'Adesão: 100% · soma de 2 dispensações'}).count(),2);
    await page.evaluate(()=>{farmaciaCycleNavigate('participant');});
    assert.match(await page.locator('.farmacia-part-cards').innerText(),/0\s*de 1 período avaliado/);
    const rows=await page.evaluate(()=>farmaciaParticipantRows('CAD-014').map(r=>[r.adherence,r.adherencePartial,r.adherenceDetail]));
    assert.deepEqual(rows,[[100,false,'soma de 2 dispensações'],[100,false,'soma de 2 dispensações'],[null,false,'']]);
    await run([d1,d2,d3,r1]);await page.evaluate(()=>farmaciaCycleNavigate('return'));
    assert.equal(await page.locator('.chip-gray',{hasText:'Adesão parcial:'}).count(),1);
    // A prévia do formulário já soma o frasco avaliado antes.
    await page.evaluate(d=>{FARMACIA_STOCK.data.farmaciaAccess='manage';FARMACIA_CYCLE.form={action:'return',positionId:'B'};const f=document.createElement('form');f.id='farmaciaCycleForm';for(const [k,v] of Object.entries(d)){const i=document.createElement('input');i.name=k;i.type=/^(quantity|dailyDose)$/.test(k)?'number':k==='calculateAdherence'?'checkbox':'text';if(i.type==='checkbox')i.checked=true;else i.value=v;f.append(i);}const box=document.createElement('div');box.id='farmaciaCycleCalculation';document.body.append(f,box);farmaciaCycleCalculate();},{calculateAdherence:'',dispenseId:'D2',dailyDose:'1',quantity:'4',firstDose:'2026-08-01',lastDose:'2026-09-25',occurredOn:'2026-09-27'});
    assert.match(await page.locator('#farmaciaCycleCalculation').innerText(),/100,0%[\s\S]*Consumo estimado: 56 · soma de 2 dispensações/);assert.equal(await page.locator('.chip-orange',{hasText:'Adesão'}).count(),0);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

test('embalagem vazia: formulário envia zero, encerra a pendência e aparece nas listas e fichas',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{for(const width of [1536,390]){
    const {page,errors}=await cycleFixture(browser,width);const data=cycleData();
    data.movements=data.movements.filter(r=>r.id!=='RET1');data.positions=data.positions.filter(p=>p.id!=='RET1');
    const d=data.movements.find(r=>r.id==='DISP1').data;d.quantity=20;d.validThrough='2026-10-24';data.positions[0].physical=120;data.positions[0].available=110;
    await page.evaluate(x=>{FARMACIA_STOCK.data=x;farmaciaCycleNavigate('participant');},data);
    assert.match(await page.locator('#farmaciaParticipantBody').innerText(),/Retorno pendente/);
    await page.evaluate(()=>farmaciaCycleNavigate('return'));await page.getByRole('button',{name:'Registrar retorno',exact:true}).click();
    const empty=page.locator('[name="emptyContainer"]');assert.equal(await empty.isVisible(),false);
    await page.locator('[name="dispenseId"]').selectOption('DISP1');await page.locator('[name="returnTo"]').selectOption('stock');assert.equal(await empty.isVisible(),false,'não administrado não volta vazio');
    await page.locator('[name="returnTo"]').selectOption('quarantine');await empty.check();
    const quantity=page.locator('[name="quantity"]');assert.equal(await quantity.inputValue(),'0');assert.equal(await quantity.evaluate(e=>e.readOnly&&e.min==='0'),true);
    await empty.uncheck();assert.equal(await quantity.inputValue(),'');await quantity.fill('0');assert.equal(await quantity.evaluate(e=>e.checkValidity()),false);await empty.check();
    await page.locator('[name="unitId"]').selectOption('UNIT-1');await page.locator('[name="position"]').selectOption('Área segregada');
    await page.locator('[name="calculateAdherence"]').check();await page.locator('[name="dailyDose"]').fill('2');await page.locator('[name="firstDose"]').fill('2026-10-15');await page.locator('[name="lastDose"]').fill('2026-10-24');
    assert.match(await page.locator('#farmaciaCycleCalculation').innerText(),/100,0%/);assert.match(await page.locator('#farmaciaCycleReturnConfirm').innerText(),/sem nenhuma unidade/);
    await page.locator('[name="document"]').fill('RET-VAZIO');await page.locator('[name="confirmed"]').check();
    const dir=process.env.PLAYWRIGHT_ARTIFACTS_DIR||path.join(os.tmpdir(),'ips-agenda-playwright');fs.mkdirSync(dir,{recursive:true});await page.screenshot({path:path.join(dir,'farmacia-retorno-vazio-'+width+'.png'),fullPage:true});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true);
    await page.locator('#farmaciaCycleForm [type="submit"]').click();
    const sent=await page.evaluate(()=>window.pending.at(-1).args[0].data);assert.equal(sent.quantity,0);assert.equal(sent.emptyContainer,true);assert.equal(sent.adherence.dailyDose,2);
    data.movements.push({id:'RETV',type:'LIFECYCLE',author:'farm@example.invalid',registeredAt:'2026-10-26T12:00:00.000Z',data:{...sent,location:'IPS AF-01 → Área segregada'},adherenceResult:{days:10,consumed:20,expected:20,percent:100}});
    await page.evaluate(x=>{FARMACIA_STOCK.saving=false;FARMACIA_CYCLE.form=null;FARMACIA_STOCK.data=x;appClearUnsavedChanges('farmaciaCyclePane');farmaciaCycleNavigate('return');},data);
    assert.equal(await page.locator('.chip',{hasText:'Embalagem vazia'}).count(),1);assert.equal(await page.locator('.chip-green',{hasText:'Adesão: 100%'}).count(),1);
    await page.evaluate(()=>farmaciaCycleNavigate('participant'));const text=await page.locator('#farmaciaParticipantBody').innerText();
    assert.match(text,/Embalagem devolvida vazia/);assert.doesNotMatch(text,/Retorno pendente: \d|\d retornos? pendentes?/i);
    const docs=await page.evaluate(()=>['RETV','IN1'].map(id=>new DOMParser().parseFromString(farmaciaDocumentHtml(id,id==='IN1'),'text/html').body.innerText));
    assert.match(docs[0],/0 comprimidos?[\s\S]*Embalagem vazia: segregada em IPS AF-01/);assert.match(docs[1],/Embalagem devolvida vazia, em IPS AF-01/);assert.doesNotMatch(docs[1],/difere do saldo/);
    assert.deepEqual(errors,[]);await page.close();
  }}finally{await browser.close();}
});

test('produto em caixas: conteúdo sugerido pela apresentação, sobra em comprimidos e soma dos lotes',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{for(const width of [1536,390]){
    const {page,errors}=await cycleFixture(browser,width);const data=cycleData();
    data.products[0]={...data.products[0],name:'Ribo fictício',unit:'caixa',presentation:'Caixa com 21 comprimidos',dosageForm:'Comprimido'};
    data.products.push({...data.products[0],id:'PR2',name:'Injetável',unit:'frasco',presentation:'Caixa com 1 frasco',dosageForm:'Solução injetável'});
    data.positions=[{...data.positions[0],physical:10,available:10,blocked:0},{...data.positions[0],id:'IN2',revision:'IN2',lot:'DEMO-002',physical:5,available:5,blocked:0},{...data.positions[0],id:'IN3',revision:'IN3',productId:'PR2',lot:'INJ',physical:5,available:5,blocked:0}];
    const base=data.movements.find(r=>r.id==='DISP1');const disp=(id,positionId,quantity)=>({...base,id,data:{...base.data,positionId,quantity,occurredOn:'2026-10-01',visit:'C1D1'}});
    data.movements=[disp('D1','IN1',2),disp('D2','IN2',1),disp('D3','IN3',1)];
    await page.evaluate(x=>{FARMACIA_STOCK.data=x;farmaciaCycleNavigate('return');},data);
    const dose=await page.evaluate(()=>['Caixa com 21 comprimidos','Frasco com 1.000 comprimidos','Caixa com 3 blisters de 7 comprimidos','1 frasco com 31 cápsulas','Comprimido revestido'].map(presentation=>{const d=farmaciaCycleDose({category:'medicine',control:'quantity',unit:'caixa',presentation});return [d.unit,d.units];}).concat([farmaciaCycleDose({category:'medicine',control:'quantity',unit:'frasco',presentation:'Caixa com 1 frasco',dosageForm:'Solução injetável'}),farmaciaCycleDose({category:'material',control:'quantity',unit:'caixa',presentation:'Porta-comprimidos'})]));
    assert.deepEqual(dose,[['comprimido',21],['comprimido',1000],['comprimido',''],['cápsula',31],['comprimido',''],null,null]);
    await page.getByRole('button',{name:'Registrar retorno',exact:true}).click();
    const field=name=>page.locator('#farmaciaCycleForm [name="'+name+'"]'),calc=page.locator('#farmaciaCycleCalculation');
    assert.equal(await field('packageUnits').isVisible(),false);
    await field('dispenseId').selectOption('D3');assert.equal(await field('calculateAdherence').isDisabled(),true);assert.equal(await field('packageUnits').isVisible(),false);
    await field('dispenseId').selectOption('D1');await field('returnTo').selectOption('quarantine');
    assert.equal(await page.locator('#farmaciaCycleEmptyLabel').isVisible(),false);assert.match(await page.locator('#farmaciaCyclePackageHint').innerText(),/contado em caixas: inclua as embalagens vazias/);
    assert.equal(await page.getByLabel('Comprimidos por caixa').inputValue(),'21');
    await field('quantity').fill('1');await field('unitId').selectOption('UNIT-1');await field('position').selectOption('Área segregada');
    await field('calculateAdherence').check();await field('dailyDose').fill('3');await field('firstDose').fill('2026-10-01');await field('lastDose').fill('2026-10-21');
    assert.doesNotMatch(await calc.innerText(),/%/,'sem a sobra não calcula');await field('leftoverUnits').fill('22');assert.doesNotMatch(await calc.innerText(),/%/);
    await field('leftoverUnits').fill('0');assert.match(await calc.innerText(),/parcial: falta avaliar 1 item · 1 caixa sem devolução/);
    await field('quantity').fill('2');await field('leftoverUnits').fill('5');assert.match(await calc.innerText(),/58,7%[\s\S]*Consumo estimado: 37/);
    await field('document').fill('RET-CX');await field('confirmed').check();
    const dir=process.env.PLAYWRIGHT_ARTIFACTS_DIR||path.join(os.tmpdir(),'ips-agenda-playwright');fs.mkdirSync(dir,{recursive:true});await page.screenshot({path:path.join(dir,'farmacia-retorno-caixa-'+width+'.png'),fullPage:true});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true);
    await page.locator('#farmaciaCycleForm [type="submit"]').click();
    const sent=await page.evaluate(()=>window.pending.at(-1).args[0].data);
    assert.deepEqual(sent.adherence,{dailyDose:3,firstDose:'2026-10-01',lastDose:'2026-10-21',confirmedFixedDose:true,packageUnits:21,leftoverUnits:5,doseUnit:'comprimido'});assert.equal(sent.quantity,2);assert.equal(sent.emptyContainer,undefined);
    const back=(id,d,consumed)=>({id,type:'LIFECYCLE',author:'farm@example.invalid',registeredAt:'2026-10-26T12:00:00.000Z',data:{...sent,...d,location:'Área segregada'},adherenceResult:{days:21,consumed,expected:63,percent:consumed/63*100}});
    data.movements.push(back('R1',{},37),back('R2',{positionId:'IN2',dispenseId:'D2',quantity:1,adherence:{...sent.adherence,leftoverUnits:0}},21));
    await page.evaluate(x=>{FARMACIA_STOCK.saving=false;FARMACIA_CYCLE.form=null;FARMACIA_STOCK.data=x;appClearUnsavedChanges('farmaciaCyclePane');farmaciaCycleNavigate('return');},data);
    assert.equal(await page.locator('.chip-green',{hasText:'Adesão: 92'}).count(),2);
    await page.evaluate(()=>farmaciaCycleNavigate('participant'));assert.match(await page.locator('#farmaciaParticipantBody').innerText(),/Sobraram 5 comprimidos \(21 por caixa\)[\s\S]*|Sem sobra de comprimidos \(21 por caixa\)/);
    const doc=await page.evaluate(()=>new DOMParser().parseFromString(farmaciaDocumentHtml('R2',false),'text/html').body.innerText);
    assert.match(doc,/3 comprimidos/);assert.match(doc,/58 comprimidos/);assert.match(doc,/63 comprimidos/);assert.match(doc,/Contagem para a adesão: Sobraram 5 comprimidos \(21 por caixa\)/);assert.match(doc,/Sem sobra de comprimidos/);assert.match(doc,/Total retornado nesta ficha: 3 caixas/);
    assert.deepEqual(errors,[]);await page.close();
  }}finally{await browser.close();}
});

test('impressão escapa conteúdo e rejeita referências ausentes ou consulta encerrada',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page}=await cycleFixture(browser);
    await page.evaluate(()=>{window.CURRENT_ACCESS={ok:true,name:'<img src=x onerror=alert(1)>'};FARMACIA_STOCK.data.products[0].name='<img src=x onerror="window.compromised=true">';FARMACIA_STOCK.data.movements[1].data.reason='</dd><script>window.compromised=true</script>';});
    const html=await page.evaluate(()=>farmaciaDocumentHtml('DISP1',false));
    assert.equal(await page.evaluate(()=>farmaciaDocumentHtml('missing',false)),'');
    await page.evaluate(()=>farmaciaEstoqueReset());assert.equal(await page.evaluate(()=>farmaciaDocumentHtml('DISP1',false)),'');
    await page.setContent(html);assert.equal(await page.locator('img[onerror],script').count(),0);assert.equal(await page.evaluate(()=>window.compromised),undefined);
  }finally{await browser.close();}
});

test('guia de dispensação imprime todos os medicamentos gravados juntos',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);const data=cycleData({farmaciaAccess:'read'});
    const item=(id,quantity)=>({id,type:'LIFECYCLE',author:'farm@example.invalid',registeredAt:'2026-10-26T12:00:00.000Z',data:{action:'dispense',positionId:'IN1',occurredOn:'2026-10-26',quantity,participantId:'CAD-014',participantLabel:'DEMO-014',visit:'C3D1',prescription:'PRESC-GUIA',platformReference:'',validThrough:'2026-11-05',confirmed:true,guideId:'guide-demo-0001',document:'',reason:''}});
    data.movements.push(item('GUIDE-A',4),item('GUIDE-B',6));
    data.authors={'farm@example.invalid':{name:'Farmacêutica Demo',registration:'CRF-RS 12345'}};
    await page.evaluate(d=>{FARMACIA_STOCK.data=d;window.CURRENT_ACCESS={ok:true,name:'Emissor Demo',registroProfissional:'CRF-RS 999'};},data);
    const text=await page.evaluate(()=>{const html=farmaciaDocumentHtml('GUIDE-B',false);const doc=new DOMParser().parseFromString(html,'text/html');return doc.title+'\n'+doc.body.innerText;});
    assert.match(text,/^Guia de dispensação — GUIDEDEM/);
    assert.match(text,/Guia nº\s*GUIDEDEM/);
    assert.match(text,/Medicamentos \(2\)/);
    // Pessoas aparecem por nome · registro profissional; o e-mail fica só como reserva.
    assert.match(text,/Registrado por\s*Farmacêutica Demo · CRF-RS 12345/);assert.doesNotMatch(text,/farm@example\.invalid/);
    assert.match(text,/Nome legível:\s*Emissor Demo · CRF-RS 999/);
    assert.match(text,/4 comprimido/);assert.match(text,/6 comprimido/);assert.match(text,/Total:\s*10 comprimido/);
    // Dados comuns da guia aparecem uma vez; códigos internos e campos vazios ficam de fora.
    assert.equal(text.match(/DEMO-014/g).length,1);assert.equal(text.match(/PRESC-GUIA/g).length,1);
    assert.doesNotMatch(text,/Identificador do registro|Dispensação vinculada|ID do estudo|Classe de acesso|GUIDE-A|guide-demo-0001|Transação no IRT|Não informado|Kit/);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});
