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
const {skylineTsv,skylineRows,prepContent,prepLine}=require('../helpers/farmacia-preparo-fixture');

const dir=process.env.PLAYWRIGHT_ARTIFACTS_DIR||path.join(os.tmpdir(),'ips-agenda-playwright');fs.mkdirSync(dir,{recursive:true});
const capture=(page,name)=>page.screenshot({animations:'disabled',fullPage:true,path:path.join(dir,'farmacia-preparo-'+name+'.png')});
const protocol=(content,extra={})=>({id:'FPP-1',version:1,registeredAt:'2026-10-20T12:00:00.000Z',author:'farm@example.invalid',content,history:[{version:1,registeredAt:'2026-10-20T12:00:00.000Z',author:'farm@example.invalid',reason:''}],...extra});
const load=(page,data)=>page.evaluate(d=>{window.pending.length=0;FARMACIA_STOCK.data=d;renderFarmaciaEstoque(d);},data);
const fits=(page)=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth);

test('importação da planilha: prévia destacada, nada gravado sem conferência, falha preservada e resposta obsoleta descartada',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{for(const width of [1536,1280,390]){
    const {page,errors}=await cycleFixture(browser,width);await installMaterialIcons(page);await page.addStyleTag({content:".material-symbols-outlined{font-size:18px!important}"});
    await load(page,cycleData({study:{id:'P1',nome:'SKYLINE-UC'}}));
    await page.getByRole('tab',{name:'Preparo',exact:true}).click();
    assert.match(await page.locator('#farmaciaCyclePane').innerText(),/ainda não cadastrado/);
    await capture(page,'vazio-'+width);
    await page.getByRole('button',{name:'Importar da planilha'}).click();
    await page.locator('#farmaciaPrepImportText').fill('sem formato');await page.getByRole('button',{name:'Ver prévia'}).click();
    assert.match(await page.locator('#farmaciaPrepStatus').innerText(),/Formato não reconhecido/);
    await page.locator('#farmaciaPrepImportInput').setInputFiles({name:'skyline.csv',mimeType:'text/csv',buffer:Buffer.from(skylineTsv(),'latin1')});
    await page.waitForFunction(()=>document.getElementById('farmaciaPrepImportText').value.includes('INSTRUÇÕES'));
    await page.getByRole('button',{name:'Ver prévia'}).click();
    assert.match(await page.locator('#farmaciaPrepImportNotice').innerText(),/nada foi gravado ainda[\s\S]*2 linhas de instrução/);
    assert.equal(await page.locator('[role="alert"]:has-text("Confira o estudo")').count(),0);
    assert.equal(await page.locator('[data-prep-line]').count(),2);
    assert.equal(await page.locator('#farmaciaPrep-irtSystem').inputValue(),'Suvoda');
    assert.equal(await page.locator('#farmaciaPrepLine-1-requiredTimes').inputValue(),'Punção do 1º frasco');
    assert.equal(await page.locator('.farmacia-prep-marca #farmaciaPrep-manualReference').count(),1);
    assert.equal(await page.locator('.farmacia-prep-marca #farmaciaPrep-irtSystem').count(),0);
    assert.equal(await fits(page),true);await capture(page,'previa-'+width);
    // Prévia não gravada: trocar de aba pede confirmação, e nada foi enviado.
    assert.equal(await page.evaluate(()=>appHasUnsavedChanges('farmaciaCyclePane')),true);
    // Dupla checagem não existe na planilha: precisa ser escolhida em cada linha.
    await page.getByRole('button',{name:'Salvar protocolo'}).click();assert.equal(await page.evaluate(()=>window.pending.length),0);
    await page.locator('#farmaciaPrep-manualReference').fill('Pharmacy Manual');assert.equal(await page.locator('.farmacia-prep-marca #farmaciaPrep-manualReference').count(),0);
    await page.locator('#farmaciaPrepLine-0-doubleCheck').selectOption('yes');await page.locator('#farmaciaPrepLine-1-doubleCheck').selectOption('no');
    await page.locator('#farmaciaPrepLine-0-supplies').fill('Seringa 3 mL\n\n NaCl 0,9% ');
    // Incluir e remover linha preserva o que foi digitado.
    await page.getByRole('button',{name:/Adicionar linha/}).click();assert.equal(await page.locator('[data-prep-line]').count(),3);
    await page.getByRole('button',{name:'Remover linha 3'}).click();assert.equal(await page.locator('#farmaciaPrepLine-0-supplies').inputValue(),'Seringa 3 mL\nNaCl 0,9%');
    await page.getByRole('button',{name:'Salvar protocolo'}).click();assert.equal(await page.evaluate(()=>window.pending.length),0,'exige a caixa de conferência');
    await page.locator('#farmaciaPrepForm [name="confirmed"]').check();await page.getByRole('button',{name:'Salvar protocolo'}).click();
    const call=await page.evaluate(()=>({method:window.pending[0].method,args:window.pending[0].args[0]}));
    assert.equal(call.method,'salvarProtocoloPreparoFarmacia');assert.equal(call.args.studyId,'P1');assert.equal(call.args.data.revision,'');
    assert.deepEqual(call.args.data.content.lines[0].supplies,['Seringa 3 mL','NaCl 0,9%']);assert.equal(call.args.data.content.lines[1].doubleCheck,false);assert.equal(call.args.data.content.showArm,false);
    await page.evaluate(()=>window.pending.shift().failure(new Error('Falha simulada.')));
    assert.match(await page.locator('#farmaciaPrepStatus').innerText(),/Falha simulada\. Os dados foram preservados/);
    await page.getByRole('button',{name:'Salvar protocolo'}).click();
    assert.equal(await page.evaluate(()=>window.pending[0].args[0].requestId),call.args.requestId);
    // Troca de estudo durante a gravação: a resposta antiga não mexe na tela nova.
    await page.evaluate(()=>{const old=window.pending.shift();farmaciaEstoqueReset();old.success({ok:true});});
    assert.equal(await page.evaluate(()=>FARMACIA_CYCLE.form),null);assert.equal(await page.evaluate(()=>window.pending.length),0);
    assert.deepEqual(errors,[]);await page.close();
  }}finally{await browser.close();}
});

test('protocolo: consulta, edição com motivo e recarga após salvar; leitura sem botões',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser);await installMaterialIcons(page);await page.addStyleTag({content:".material-symbols-outlined{font-size:18px!important}"});
    await load(page,cycleData({prepProtocol:protocol(prepContent({lines:[prepLine(),prepLine({route:'SC',doubleCheck:false,supplies:[]})]}))}));
    await page.locator('[data-pane="protocol"]').click();
    assert.match(await page.locator('#farmaciaCyclePane').innerText(),/Versão 1[\s\S]*SPY 001 ou PBO[\s\S]*SPY 001 ou PBO/);await capture(page,'consulta');
    await page.getByRole('button',{name:'Editar protocolo'}).click();await page.locator('#farmaciaPrep-manualVersion').fill('v4.0');
    await page.locator('#farmaciaPrep-worksheetMode').selectOption('sponsor');assert.equal(await page.locator('#farmaciaPrep-worksheetReference').evaluate(el=>el.required),true);await page.locator('#farmaciaPrep-worksheetMode').selectOption('ips');
    await page.locator('#farmaciaPrepReason').fill('Manual v4.0');await page.locator('#farmaciaPrepForm [name="confirmed"]').check();await capture(page,'edicao');
    await page.getByRole('button',{name:'Salvar protocolo'}).click();
    const data=await page.evaluate(()=>window.pending[0].args[0].data);assert.equal(data.revision,'FPP-1');assert.equal(data.reason,'Manual v4.0');assert.equal(data.content.manualVersion,'v4.0');
    await page.evaluate(()=>window.pending.shift().success({ok:true}));assert.equal(await page.evaluate(()=>window.pending[0].method),'getFarmaciaEstoque');
    await load(page,cycleData({farmaciaAccess:'read',prepProtocol:protocol(prepContent())}));
    assert.equal(await page.locator('#farmaciaPrepForm').count(),0);assert.equal(await page.getByRole('button',{name:'Editar protocolo'}).count(),0);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

test('consulta: N/A recolhido no rodapé, chips de via e armazenamento e resumo em duas colunas no desktop',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{for(const width of [1920,1280,390]){
    const {page,errors}=await cycleFixture(browser,width);await installMaterialIcons(page);
    const na=Object.fromEntries(['diluent','reconstitution','equilibrationTime','infusionSet','infusionTime','stability','concentration'].map(k=>[k,'N/A']));
    await load(page,cycleData({prepProtocol:protocol(prepContent({lines:[
      prepLine({...na,route:'VO',medicine:'Comprimido demo',storage:'T.A.',requiredTimes:'',supplies:['N/A']}),
      prepLine({...na,route:'SC',medicine:'Injetável curto',storage:'2–8 °C',doubleCheck:false}),
      prepLine({route:'SC',storage:'REF',reconstitution:'Água para injetáveis',concentration:'150 mg/mL'}),
      prepLine({route:'IV',storage:'Congelador a -20 °C, ao abrigo da luz'})
    ]}))}));
    await page.locator('[data-pane="protocol"]').click();
    const cards=page.locator('#farmaciaCyclePane .farmacia-prep-linha'),oral=cards.nth(0),short=cards.nth(1),sc=cards.nth(2),iv=cards.nth(3);
    assert.equal(await oral.locator('.farmacia-prep-na summary').innerText(),'8 campos não aplicáveis');assert.equal(await oral.locator('.farmacia-prep-na details p').isVisible(),false);
    await oral.locator('.farmacia-prep-na summary').click();assert.equal(await oral.locator('.farmacia-prep-na details p').innerText(),'Diluente permitido, Reconstituição, Tempo de equilíbrio, Equipo / filtro, Tempo de infusão, Estabilidade / BUD, Concentração final, Insumos padrão.');
    assert.deepEqual(await oral.locator('dt').allInnerTexts(),['Dose / faixa','Apresentação','Armazenamento']);
    assert.equal(await oral.locator('p.farmacia-prep-na').first().innerText(),'Não informado: Horários obrigatórios a registrar.');
    assert.equal(await sc.locator('.farmacia-prep-na').count(),0);assert.equal(await iv.locator('.farmacia-prep-na').count(),1);
    assert.deepEqual((await cards.locator('.farmacia-prep-via').allTextContents()),['Via: VO','Via: SC','Via: SC','Via: IV']);
    assert.match(await oral.locator('.farmacia-temp-chip').innerText(),/Temperatura ambiente$/);
    assert.match(await sc.locator('.farmacia-temp-chip').innerText(),/Refrigeração$/);
    assert.match(await iv.locator('.farmacia-temp-chip').innerText(),/Congelado$/);assert.equal(await iv.locator('.farmacia-prep-armazenamento').innerText(),'Congelador a -20 °C, ao abrigo da luz');
    // Dupla checagem ao lado do nome, com ícone; cards curtos lado a lado só em tela larga, longos na largura toda.
    assert.match(await oral.locator('.farmacia-prep-linha-nome .farmacia-prep-check').innerText(),/Exige dupla checagem$/);assert.equal(await oral.locator('.farmacia-prep-check .material-symbols-outlined').count(),1);
    assert.equal(await short.locator('.farmacia-prep-linha-nome .chip-gray').innerText(),'Sem dupla checagem');
    const box=async(card)=>card.evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width};});
    const [b0,b1,b2]=[await box(oral),await box(short),await box(sc)];
    if(width>=1440){assert.equal(b0.y,b1.y);assert.ok(b1.x>b0.x);assert.ok(b2.w>b0.w*1.9);}else{assert.equal(b0.x,b1.x);assert.ok(b1.y>b0.y);}
    // IRT não se repete: sistema, ações e descrição dos LOGs só em Contatos e IRT.
    assert.deepEqual(await page.locator('.farmacia-prep-dupla .section-label').allInnerTexts(),['WORKSHEET E ETIQUETA','LOGS E CEGAMENTO']);
    assert.equal(await page.locator('#farmaciaCyclePane dt',{hasText:'Sistema IWRS / IRT'}).count(),1);
    const [worksheet,irt]=await page.locator('.farmacia-prep-dupla>.farmacia-prep-bloco').evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,bottom:r.bottom};}));
    if(width>1000){assert.equal(worksheet.y,irt.y);assert.ok(irt.x>worksheet.x);}else{assert.equal(worksheet.x,irt.x);assert.ok(irt.y>=worksheet.bottom);}
    assert.equal(await fits(page),true);await capture(page,'cards-'+width);
    assert.deepEqual(errors,[]);await page.close();
  }}finally{await browser.close();}
});

test('ficha A4: uma via abre direto, várias pedem a escolha, worksheet do patrocinador só avisa',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{for(const width of [1536,390]){
    const {page,errors}=await cycleFixture(browser,width);await installMaterialIcons(page);await page.addStyleTag({content:".material-symbols-outlined{font-size:18px!important}"});
    const button=()=>page.getByRole('button',{name:'Ficha de preparo',exact:true});
    await load(page,cycleData({prepProtocol:protocol(prepContent())}));await page.locator('[data-pane="dispense"]').click();await capture(page,'dispensacoes-'+width);
    let ready=page.waitForEvent('popup');await button().click();let preview=await ready;await preview.waitForLoadState();
    assert.match(await preview.title(),/^Ficha de preparo — DISP1$/);assert.match(await preview.locator('body').innerText(),/DEMO-014[\s\S]*Seringa Luer Lock 3 mL[\s\S]*Assinaturas manuscritas/);
    assert.equal(await fits(preview),true);
    if(width===1536){
      const pdf=await preview.pdf({path:path.join(dir,'farmacia-ficha-preparo.pdf'),preferCSSPageSize:true});
      assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,2,'frente e verso');
    }
    await preview.screenshot({path:path.join(dir,'farmacia-ficha-'+width+'.png'),fullPage:true});await preview.close();
    // Aba Participantes: mesmo botão na linha do tempo.
    await page.locator('[data-pane="participant"]').click();assert.equal(await button().count(),1);
    // Várias vias: escolha explícita, sem opção marcada.
    await load(page,cycleData({prepProtocol:protocol(prepContent({lines:[prepLine(),prepLine({route:'SC',requiredTimes:'Punção do 1º frasco'})]}))}));
    await button().click();const modal=page.locator('#farmaciaModal-prepSheet');assert.equal(await modal.locator('input:checked').count(),0);
    await modal.getByRole('radio').nth(1).check();await capture(page,'escolha-'+width);
    ready=page.waitForEvent('popup');await modal.getByRole('button',{name:'Abrir ficha'}).click();preview=await ready;
    assert.match(await preview.locator('body').innerText(),/SC · SPY 001 ou PBO/);await preview.close();assert.equal(await modal.evaluate(el=>el.classList.contains('open')),false);
    // Protocolo trocado com a janela aberta: a escolha antiga é recusada.
    await button().click();await modal.getByRole('radio').first().check();await page.evaluate(()=>{FARMACIA_STOCK.data.prepProtocol.id='FPP-2';});
    await modal.getByRole('button',{name:'Abrir ficha'}).click();assert.match(await modal.innerText(),/O protocolo ou o estudo mudou/);
    await modal.locator('.farmacia-dialog-actions').getByRole('button',{name:'Fechar'}).click();assert.equal(await modal.evaluate(el=>el.classList.contains('open')),false);
    let popups=0;page.on('popup',()=>popups++);
    await load(page,cycleData({prepProtocol:protocol(prepContent({worksheetMode:'sponsor',worksheetReference:'Annex 2 v04'}))}));
    await button().click();assert.match(await modal.innerText(),/Usar Annex 2 v04 do patrocinador[\s\S]*não gera uma ficha substituta/);await capture(page,'patrocinador-'+width);
    await modal.getByRole('button',{name:'Ver protocolo'}).click();assert.equal(await page.locator('[data-pane="protocol"]').getAttribute('aria-selected'),'true');
    await load(page,cycleData());await page.locator('[data-pane="dispense"]').click();await button().click();assert.match(await modal.innerText(),/Protocolo de preparo não cadastrado/);
    assert.equal(popups,0);assert.deepEqual(errors,[]);await page.close();
  }}finally{await browser.close();}
});

test('conteúdo hostil colado não executa na prévia nem na ficha',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{
    const {page,errors}=await cycleFixture(browser),evil='<img src=x onerror="window.compromised=true">',rows=skylineRows();
    rows[0][3]=evil;rows[7][0]='</textarea>'+evil;rows[13][1]='">'+evil;
    await load(page,cycleData());await page.locator('[data-pane="protocol"]').click();await page.getByRole('button',{name:'Importar da planilha'}).click();
    await page.locator('#farmaciaPrepImportText').fill(JSON.stringify(rows));await page.getByRole('button',{name:'Ver prévia'}).click();
    assert.equal(await page.locator('#farmaciaCyclePane img').count(),0);assert.equal(await page.locator('#farmaciaPrepLine-0-medicine').inputValue(),'</textarea>'+evil);
    assert.match(await page.locator('#farmaciaCyclePane [role="alert"]').innerText(),/Confira o estudo/);
    assert.equal(await page.evaluate(()=>window.compromised),undefined);assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});
