'use strict';
/* global document, FARMACIA_CYCLE, farmaciaCycleNavigate, farmaciaCycleOpen */
const test=require('node:test');
const assert=require('node:assert/strict');
const {loadPlaywright}=require('../helpers/playwright-runtime');
const {cycleFixture}=require('../helpers/farmacia-cycle-browser-fixture');

// Contexto da operação com todos os itens, busca unida à lista, hora sem segundos e cabeçalho do lote.
test('ciclo: contexto por item da guia, busca junto da lista, linha do tempo sem segundos e cabeçalho do lote',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{for(const width of [1280,390]){
    const {page,errors}=await cycleFixture(browser,width);
    await page.evaluate(()=>farmaciaCycleOpen('IN1'));
    const sub=page.locator('.farmacia-cycle-heading p');
    assert.match(await sub.textContent(),/Lote DEMO-001 · Validade 31\/08\/2027 · Saldo consolidado/);
    const zero=page.locator('.farmacia-cycle-balance.zero');
    assert.equal(await zero.count(),1);
    assert.equal(await zero.locator('strong').textContent(),'—0');
    const times=await page.locator('.farmacia-cycle-event-top time').allTextContents();
    assert.ok(times.every(t=>/^(Hoje|Ontem|\d{2}\/\d{2}\/\d{4}) · \d{2}:\d{2}$/.test(t)),times.join(' | '));
    assert.match(await page.locator('.farmacia-cycle-event-top time').first().getAttribute('title'),/\d{2}:\d{2}:\d{2}/);
    if(width===1280){
      const heights=await page.locator('.farmacia-cycle-actions > button').evaluateAll(list=>list.map(b=>Math.round(b.getBoundingClientRect().height)));
      assert.ok(heights.length>=3&&heights.every(h=>h===heights[0]),heights.join(','));
    }
    await page.evaluate(()=>{FARMACIA_CYCLE.form=null;farmaciaCycleNavigate('dispense');});
    await page.locator('[data-cycle-action="dispense"]').click();
    // Busca e lista no mesmo controle: sem vão entre elas e a busca em cima.
    const gap=await page.evaluate(()=>{const s=document.querySelector('.farmacia-option-search[data-option-target^="farmaciaCycleGuidePosition"]'),l=document.getElementById(s.dataset.optionTarget);return Math.round(l.getBoundingClientRect().top-s.getBoundingClientRect().bottom);});
    assert.ok(gap<=0,'vão '+gap);
    await page.locator('[name="guidePosition"]').selectOption('IN1');
    await page.locator('[name="guideQuantity"]').fill('150');
    const ctx=page.locator('#farmaciaCycleContext');
    assert.equal(await ctx.locator('li').count(),1);
    assert.match(await ctx.textContent(),/Medicamento fictício.*DEMO-001.*Disponível 100 comprimidos.*Nesta guia: 150 comprimidos.*Quantidade acima do disponível/s);
    await page.getByRole('button',{name:'Adicionar item'}).click();
    assert.equal(await ctx.locator('li').count(),2);
    assert.match(await ctx.locator('li').nth(1).textContent(),/Item 2: lote \/ kit não escolhido/);
    await page.locator('[name="guideQuantity"]').first().fill('30');
    assert.doesNotMatch(await ctx.textContent(),/Quantidade acima/);
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
    assert.ok(overflow<=1,'rolagem lateral '+overflow);
    assert.deepEqual(errors,[]);
    await page.close();
  }}finally{await browser.close();}
});
