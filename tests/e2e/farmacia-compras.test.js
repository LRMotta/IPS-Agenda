'use strict';
/* global document, FARMACIA_STOCK, renderFarmaciaEstoque, farmaciaCycleNavigate, farmaciaOpenReceipt, farmaciaOpenRecordAction, appClearUnsavedChanges, pending */
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {loadPlaywright}=require('../helpers/playwright-runtime');
const {cycleFixture}=require('../helpers/farmacia-cycle-browser-fixture');

async function capture(page,name,width){const dir=process.env.PLAYWRIGHT_ARTIFACTS_DIR||path.join(os.tmpdir(),'ips-agenda-playwright');fs.mkdirSync(dir,{recursive:true});await page.screenshot({animations:'disabled',fullPage:true,path:path.join(dir,'farmacia-compras-'+name+'-'+width+'.png')});}

// Estoque Geral fictício (relógio da fixture: 26/10/2026): dexametasona com mínimo 30 e dois pedidos abertos;
// cimetidina sem mínimo, com um pedido cancelado; hialuronidase de aquisição sob demanda, sem saldo.
function comprasData() {
  const event=(id,type,data,date)=>({id,type,data,author:'farm@example.invalid',registeredAt:date});
  const dexa={id:'PRD1',name:'Dexametasona fictícia',category:'medicine',presentation:'4 mg comprimido',unit:'comprimido',control:'quantity',supplySource:'site',minimumStock:30,storage:{min:15,max:30,instructions:'Ambiente'}};
  const cime={id:'PRD2',name:'Cimetidina fictícia',category:'medicine',presentation:'200 mg comprimido',unit:'comprimido',control:'quantity',supplySource:'site',minimumStock:null,storage:{min:15,max:30,instructions:'Ambiente'}};
  const hial={id:'PRD3',name:'Hialuronidase fictícia',category:'medicine',presentation:'150 UTR ampola',unit:'ampola',control:'quantity',supplySource:'site',onDemand:true,minimumStock:null,storage:{min:2,max:8,instructions:''}};
  return {configured:true,farmaciaAccess:'operate',locationsConfigured:true,locationsCanManage:false,study:{id:'@IPS_COMMON',nome:'Geral (Farmácia)'},
    storageUnits:[{id:'UNIT-1',code:'IPS AF-01',status:'active',positions:['Gaveta 1'],probes:[]}],products:[dexa,cime,hial],
    positions:[{id:'RCD1',revision:'DSD1',productId:'PRD1',lot:'DX-01',expiry:'2027-05-31',location:'IPS AF-01 → Gaveta 1',locationRef:{unitId:'UNIT-1',position:'Gaveta 1'},physical:20,available:20,pending:0,blocked:0,origin:'receipt',receivedOn:'2026-08-01'},
      {id:'RCC1',revision:'RCC1',productId:'PRD2',lot:'CM-01',expiry:'2027-05-31',location:'IPS AF-01 → Gaveta 1',locationRef:{unitId:'UNIT-1',position:'Gaveta 1'},physical:200,available:200,pending:0,blocked:0,origin:'receipt',receivedOn:'2026-08-01'}],
    movements:[event('RCD1','RECEIPT',{productId:'PRD1',lot:'DX-01',physical:110,receivedOn:'2026-08-01',document:'NF-1'},'2026-08-01T12:00:00.000Z'),
      event('RCC1','RECEIPT',{productId:'PRD2',lot:'CM-01',physical:200,receivedOn:'2026-08-01',document:'NF-1'},'2026-08-01T12:00:00.000Z'),
      event('DSD1','LIFECYCLE',{action:'dispense',positionId:'RCD1',quantity:90,participantId:'CAD-1',participantLabel:'A-014',participantStudyId:'P1',participantStudyLabel:'Estudo demonstrativo A',visit:'',occurredOn:'2026-09-15',validThrough:''},'2026-09-15T12:00:00.000Z')],
    purchaseOrders:[
      {id:'FPC-1',productId:'PRD1',quantity:60,orderedOn:'2026-10-05',orderNumber:'19269',studies:'Talisman e Trilogy-4',note:'',author:'farm@example.invalid',registeredAt:'2026-10-05T12:00:00.000Z',received:20,receipts:['RCX'],lastReceivedOn:'2026-10-12',cancelled:false},
      {id:'FPC-2',productId:'PRD1',quantity:10,orderedOn:'2026-10-20',orderNumber:'19300',studies:'',note:'',author:'farm@example.invalid',registeredAt:'2026-10-20T12:00:00.000Z',received:0,receipts:[],lastReceivedOn:'',cancelled:false},
      {id:'FPC-3',productId:'PRD2',quantity:12,orderedOn:'2026-09-01',orderNumber:'18000',studies:'',note:'',author:'farm@example.invalid',registeredAt:'2026-09-01T12:00:00.000Z',received:0,receipts:[],lastReceivedOn:'',cancelled:true,cancelReason:'Fornecedor sem estoque'}]};
}

test('estoque Geral: mínimo, pedidos de compra, sugestão no relatório e pedido escolhido no recebimento',async()=>{
  const browser=await loadPlaywright().chromium.launch({headless:true});
  try{for(const width of [1536,390]){
    const {page,errors}=await cycleFixture(browser,width);
    await page.evaluate(data=>{const select=document.getElementById('farmaciaStudy');select.innerHTML='<option value="@IPS_COMMON">Geral (Farmácia)</option>';FARMACIA_STOCK.studyId='@IPS_COMMON';FARMACIA_STOCK.data=data;renderFarmaciaEstoque(data);},comprasData());
    assert.match(await page.locator('#farmaciaCycleNav').textContent(),/Pedidos de compra.*Relatório de consumo/);
    // Estoque: disponível 20 com mínimo 30.
    assert.match(await page.locator('#farmaciaInventoryResults').textContent(),/Dexametasona fictícia.*Abaixo do mínimo/);
    assert.equal(await page.locator('#farmaciaInventoryResults .farmacia-minimo-chip').count(),1);
    await capture(page,'estoque',width);

    // Pedidos: em aberto, o mais antigo primeiro; 21 dias = atrasado, 6 dias = sem aviso.
    await page.evaluate(()=>farmaciaCycleNavigate('orders'));
    const pane=page.locator('#farmaciaCyclePane');
    assert.deepEqual(await pane.locator('tbody tr td:first-child strong').allTextContents(),['Mov. RM 000019269','Mov. RM 000019300']);
    const first=await pane.locator('tbody tr').first().textContent();
    assert.match(first,/Parcial/);assert.match(first,/Atrasado · 21 dias/);assert.match(first,/40 comprimidos/);assert.match(first,/Protocolos: Talisman e Trilogy-4/);
    assert.match(await pane.locator('tbody tr').nth(1).textContent(),/6 dias em aberto/);
    await page.selectOption('#farmaciaOrdersShow','all');
    assert.equal(await pane.locator('tbody tr').count(),3);
    assert.match(await pane.locator('tbody tr').nth(2).textContent(),/Cancelado.*Fornecedor sem estoque/);
    await page.fill('#farmaciaCycleSearch','19300');
    assert.equal(await pane.locator('tbody tr:not([hidden])').count(),1);
    await page.fill('#farmaciaCycleSearch','');
    await capture(page,'pedidos',width);

    // Novo pedido.
    await page.getByRole('button',{name:'Novo pedido'}).click();
    await page.selectOption('#farmaciaOrder-productId','PRD2');
    assert.equal(await page.getAttribute('#farmaciaOrder-orderNumber','pattern'),'\\d{1,9}');
    assert.match(await page.locator('#farmaciaOrder-orderNumberHelp').textContent(),/790 → 000000790/);
    await page.fill('#farmaciaOrder-quantity','24');await page.fill('#farmaciaOrder-orderNumber','20001');await page.fill('#farmaciaOrder-studies','SUNSCAPE-1');
    await capture(page,'novo-pedido',width);
    await page.locator('#farmaciaModal-purchaseOrder [type="submit"]').click();
    const created=await page.evaluate(()=>pending.find(c=>c.method==='registrarPedidoCompraFarmacia').args[0]);
    assert.deepEqual(created,{studyId:'@IPS_COMMON',restricted:false,requestId:created.requestId,action:'create',data:{productId:'PRD2',quantity:24,orderedOn:'2026-10-26',orderNumber:'20001',studies:'SUNSCAPE-1',note:''}});
    await page.evaluate(()=>{pending.find(c=>c.method==='registrarPedidoCompraFarmacia').failure(new Error('Este produto já tem um pedido aberto com esta OC.'));});
    assert.match(await page.locator('#farmaciaModal-purchaseOrder .farmacia-dialog-status').textContent(),/já tem um pedido aberto/);
    assert.equal(await page.inputValue('#farmaciaOrder-orderNumber'),'20001','dados preservados na falha');
    await page.evaluate(()=>{pending.length=0;appClearUnsavedChanges('farmaciaModal-purchaseOrder');document.querySelector('#farmaciaModal-purchaseOrder .btn-txt').click();});

    // Cancelar pedido aberto.
    await page.selectOption('#farmaciaOrdersShow','open');
    await pane.locator('tbody tr').nth(1).getByRole('button',{name:'Cancelar'}).click();
    assert.match(await page.locator('#farmaciaModal-purchaseOrder .farmacia-order-resumo').textContent(),/Mov\. RM 000019300 · Dexametasona fictícia · pedido 10 comprimidos/);
    await page.fill('#farmaciaOrder-reason','Não será mais necessário');
    await page.locator('#farmaciaModal-purchaseOrder [type="submit"]').click();
    const cancelled=await page.evaluate(()=>pending.find(c=>c.method==='registrarPedidoCompraFarmacia').args[0]);
    assert.deepEqual([cancelled.action,cancelled.data],['cancel',{orderId:'FPC-2',reason:'Não será mais necessário'}]);
    // Sem resposta do servidor no teste: libera o "salvando" para fechar a janela sem gravar.
    await page.evaluate(()=>{pending.length=0;FARMACIA_STOCK.saving=false;const m=document.getElementById('farmaciaModal-purchaseOrder');m.dataset.extraSaving='0';appClearUnsavedChanges(m.id);m.querySelector('.btn-txt').click();});

    // Relatório: dexametasona consumiu 90 em 90 dias (30/mês) → 30 × 3,6 = 108 − 20 disponível − 50 pedido = 38.
    await page.evaluate(()=>farmaciaCycleNavigate('report',null,true));
    const dexa=pane.locator('tbody tr',{hasText:'Dexametasona fictícia'});
    const cells=await dexa.locator('td').allTextContents();
    assert.deepEqual(cells.slice(-3),['30Abaixo do mínimo','50','38Pedir']);
    assert.match(await dexa.getAttribute('class'),/reg-linha-vencida/);
    const cime=await pane.locator('tbody tr',{hasText:'Cimetidina fictícia'}).locator('td').allTextContents();
    assert.deepEqual(cime.slice(-3),['—Sem mínimo','—0','—Nada a comprar']);
    // Sob demanda: sem saldo e sem alerta, sugestão ou destaque da linha.
    const hial=pane.locator('tbody tr',{hasText:'Hialuronidase fictícia'});
    assert.deepEqual((await hial.locator('td').allTextContents()).slice(-3),['Sob demanda','—0','—Nada a comprar']);
    assert.equal(await hial.getAttribute('class'),null);
    assert.doesNotMatch(await hial.textContent(),/Sem saldo/);
    await capture(page,'relatorio',width);
    await dexa.getByRole('button',{name:'Registrar pedido de Dexametasona fictícia'}).click();
    assert.equal(await page.inputValue('#farmaciaOrder-productId'),'PRD1');assert.equal(await page.inputValue('#farmaciaOrder-quantity'),'38');
    assert.match(await page.locator('#farmaciaOrder-unit').textContent(),/Já pedido e não recebido: 50 comprimidos \(Mov\. RM 000019269, Mov\. RM 000019300\)/);
    await page.evaluate(()=>{appClearUnsavedChanges('farmaciaModal-purchaseOrder');document.querySelector('#farmaciaModal-purchaseOrder .btn-txt').click();});

    // Recebimento: com dois pedidos abertos, nada vem marcado; o escolhido vai no payload.
    await page.evaluate(()=>{document.getElementById('farmaciaReceiptAction').hidden=false;document.getElementById('farmaciaReceiptAction').disabled=false;farmaciaOpenReceipt();});
    await page.selectOption('#farmaciaReceiptProduct','PRD1');
    assert.equal(await page.locator('#farmaciaReceiptOrderField').isVisible(),true);
    assert.deepEqual(await page.locator('#farmaciaReceiptOrder option').allTextContents(),['Sem pedido (compra avulsa ou doação)','Mov. RM 000019269 · 05/10/2026 · pendente 40 comprimidos','Mov. RM 000019300 · 20/10/2026 · pendente 10 comprimidos']);
    assert.equal(await page.inputValue('#farmaciaReceiptOrder'),'');
    await page.selectOption('#farmaciaReceiptOrder','FPC-1');
    await page.fill('#farmaciaReceiptLot','DX-02');await page.fill('#farmaciaReceiptExpiry','2027-09-30');
    await page.selectOption('#farmaciaReceiptUnit','UNIT-1');await page.selectOption('#farmaciaReceiptLocation','Gaveta 1');
    await page.fill('#farmaciaReceiptPhysical','40');await page.fill('#farmaciaReceiptDocument','NF 555');
    await capture(page,'recebimento',width);
    await page.locator('#farmaciaReceiptForm [type="submit"]').click();
    const receipt=await page.evaluate(()=>pending.find(c=>c.method==='registrarRecebimentoFarmacia').args[0]);
    assert.equal(receipt.data.purchaseOrderId,'FPC-1');assert.equal(receipt.data.physical,40);
    // Produto com um só pedido aberto: já vem marcado; sem pedido aberto: campo desabilitado.
    await page.evaluate(()=>{FARMACIA_STOCK.data.purchaseOrders[1].cancelled=true;pending.find(c=>c.method==='registrarRecebimentoFarmacia').failure(new Error('Falha simulada.'));pending.length=0;});
    assert.equal(await page.inputValue('#farmaciaReceiptOrder'),'FPC-1','falha preserva o pedido escolhido');
    await page.selectOption('#farmaciaReceiptProduct','PRD2');
    assert.equal(await page.locator('#farmaciaReceiptOrder').isDisabled(),true);
    await page.selectOption('#farmaciaReceiptProduct','PRD1');
    assert.equal(await page.inputValue('#farmaciaReceiptOrder'),'FPC-1');
    await page.evaluate(()=>{pending.length=0;FARMACIA_STOCK.saving=false;appClearUnsavedChanges('farmaciaModal-receipt');document.querySelector('#farmaciaModal-receipt .btn-txt').click();});

    // Correção do produto: sob demanda desativa o mínimo; voltar ao mínimo envia onDemand false.
    await page.evaluate(()=>{FARMACIA_STOCK.data.farmaciaAccess='manage';farmaciaOpenRecordAction('product','PRD3','edit');});
    assert.equal(await page.inputValue('#farmaciaAction-onDemand'),'1');
    assert.equal(await page.locator('#farmaciaAction-minimumStock').isDisabled(),true);
    await page.locator('#farmaciaAction-onDemand').scrollIntoViewIfNeeded();
    await capture(page,'produto-sob-demanda',width);
    await page.selectOption('#farmaciaAction-onDemand','');
    assert.equal(await page.locator('#farmaciaAction-minimumStock').isDisabled(),false);
    await page.fill('#farmaciaAction-minimumStock','1');
    await page.fill('#farmaciaModal-recordAction [name="reason"]','Revisão do estoque mínimo');
    await page.locator('#farmaciaModal-recordAction [type="submit"]').click();
    const edited=await page.evaluate(()=>pending.find(c=>c.method==='alterarRegistroFarmacia').args[0]);
    assert.deepEqual([edited.data.data.onDemand,edited.data.data.minimumStock],[false,1]);
    assert.deepEqual(errors,[]);
    await page.close();
  }}finally{await browser.close();}
});
