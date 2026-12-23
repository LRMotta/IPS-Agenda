'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runFiles } = require('./helpers/load-app-script');
const { FakeSheet, FakeSpreadsheet } = require('./helpers/fake-spreadsheet');
const { fakeDocumentLock } = require('./helpers/fake-document-lock');

function fixture(overrides = {}) {
  const app = new FakeSpreadsheet({ Participantes: new FakeSheet('Participantes', [
    ['ID', 'Nome', 'Nascimento', 'Idade', 'ID Participante', 'Projeto'],
    ['CAD-1', 'Nome nunca exposto', '', '', 'EST-014', 'Estudo A'],
    ['CAD-2', 'Outro estudo', '', '', 'EST-014', 'Estudo B']
  ]) });
  const state = {today:'2026-10-26',permission:'manage',uuid:0,restricted:true,location:true};
  const lock = fakeDocumentLock();
  const server = runFiles(['FarmaciaEstoque.gs','FarmaciaLocais.gs','FarmaciaCatalogActions.gs','FarmaciaCiclo.gs','FarmaciaMemorando.gs'], {
    FARMACIA_COMMON_SCOPE_:'@IPS_COMMON',
    Utilities:{getUuid:()=>String(++state.uuid)},
    getCodexSpreadsheet_:()=>app,
    codexFarmaciaStudyCatalog_:()=>[{id:'P1',nome:'Estudo A'},{id:'P2',nome:'Estudo B'}],
    codexAssertFarmaciaAccess_:(permission,studyId,restricted)=>{
      // Hierarquia real dos níveis: um nível só concede o que está igual ou abaixo dele.
      const levels=['none','read','operate','manage'];
      if (studyId!=='P1'||(restricted&&!state.restricted)||levels.indexOf(state.permission)<Math.max(1,levels.indexOf(permission))) throw new Error('Sem permissão');
      return {userEmail:'farm@example.invalid',farmaciaAccess:state.permission,role:'user',farmaciaStudy:{id:'P1',nome:'Estudo A'}};
    },
    codexAssertFarmaciaCommonAccess_:()=>{throw new Error('Sem permissão');},
    codexWithDocumentLock_:(name,fn)=>{const held=lock.LockService.getDocumentLock();if(!held.tryLock())throw new Error('Lock indisponível');try{return fn();}finally{held.releaseLock();}}
  });
  server.farmaciaToday_=()=>state.today;
  server.farmaciaRegisteredDay_=()=>state.today;
  server.farmaciaReadLocations_=()=>({configured:true,units:state.location?[{id:'UNIT-1',code:'IPS AF-01',positions:['Gaveta 1','Quarentena'],min:15,max:25,status:'active'}]:[]});
  const scope = {studyId:'P1',restricted:false};
  const product=server.cadastrarProdutoFarmacia({...scope,requestId:'product-request-0001',data:{category:'medicine',name:'Produto A',presentation:'Comprimidos',unit:'comprimido',control:'quantity',supplySource:'sponsor',storage:{min:15,max:25,instructions:''},...overrides}}).id;
  const position=server.registrarInventarioInicialFarmacia({...scope,requestId:'initial-request-0001',data:{productId:product,lot:'L1',expiry:'2027-08-31',location:'Catálogo',locationRef:{unitId:'UNIT-1',position:'Gaveta 1'},kit:overrides.control==='kit'?'KIT-1':'',physical:overrides.control==='kit'?1:140,blocked:0,countedOn:'2026-10-12',confirmed:true,note:''}}).id;
  const movement=(data,requestId='movement-request-'+(++state.uuid))=>server.registrarMovimentacaoFarmacia({...scope,requestId,data:{positionId:position,revision:stock().positions[0].revision,action:'release',from:'pending',quantity:overrides.control==='kit'?1:140,reason:'Conferência',document:'CONF-1',...data}});
  const stock=()=>server.getFarmaciaEstoque('P1',false);
  movement();
  const payload=(data,requestId='lifecycle-request-'+(++state.uuid))=>({...scope,requestId,data:{action:'dispense',positionId:position,revision:stock().positions[0].revision,occurredOn:'2026-10-26',document:'DOC-1',reason:'',quantity:30,participantId:'CAD-1',visit:'C1D1',prescription:'PRESC-1',platformReference:'IRT-'+state.uuid,validThrough:'2026-11-05',confirmed:true,...data}});
  const write=(data,requestId)=>server.registrarCicloFarmacia(payload(data,requestId));
  const sheet=()=>app.getSheetByName(server.farmaciaLedgerSheetName_('P1'));
  return {server,app,state,lock:lock.state,product,position,payload,write,stock,sheet,movement};
}

test('consulta do estoque leva o investigador do cadastro do estudo, só do estudo consultado e sem travar quando falta',()=>{
  const f=fixture();assert.equal(f.stock().studyInvestigator,'','sem a aba Projetos a consulta continua');
  f.app.sheets.Projetos=new FakeSheet('Projetos',[['ID','Nome','Código','Esp','Fase','PI','Sub1','Sub2','Centro','Patrocinador','CRO'],['P2','Estudo B','PROT-002','','','Outro PI','','','','',''],['P1','Estudo A','PROT-001','','',' PI Demo ','','','','','']]);
  assert.equal(f.stock().studyInvestigator,'PI Demo');
  f.app.sheets.Projetos.rows[2][5]='';assert.equal(f.stock().studyInvestigator,'');
});

test('dispensação baixa apenas disponível, valida participante e preserva replay/idempotência',()=>{
  const f=fixture(),p=f.payload({platformReference:'IRT-unique'}),id=f.server.registrarCicloFarmacia(p).id;
  assert.equal(f.stock().positions[0].physical,110);assert.equal(f.stock().positions[0].available,110);
  f.write({quantity:5,platformReference:'IRT-second'});
  const writes=f.sheet().writes;
  assert.equal(f.server.registrarCicloFarmacia(p).id,id);assert.equal(f.server.registrarCicloFarmacia(p).repeated,true);
  assert.equal(f.sheet().writes,writes);
  assert.throws(()=>f.server.registrarCicloFarmacia({...p,data:{...p.data,quantity:31}}),/outros dados/);
  assert.throws(()=>f.write({participantId:'CAD-2'}),/Participante/);
  assert.throws(()=>f.write({platformReference:'IRT-unique'}),/já foi registrada/);
  const participants=f.server.getFarmaciaParticipantes('P1',false).participants;
  assert.equal(participants.length,1);assert.equal(participants[0].id,'CAD-1');assert.equal(participants[0].label,'EST-014');
  assert.doesNotMatch(JSON.stringify(participants),/Nome nunca/);
});

test('dispensação aceita prescrição, referência documental e motivo vazios, mas retorno continua exigindo o documento',()=>{
  const f=fixture(),record=f.write({document:'',reason:'',prescription:''});
  assert.equal(f.stock().movements.find(r=>r.id===record.id).data.document,'');
  assert.equal(f.stock().movements.find(r=>r.id===record.id).data.prescription,'');
  const dispenseId=record.id;
  assert.throws(()=>f.write({action:'return',dispenseId,quantity:5,document:'',confirmed:true,locationRef:{unitId:'UNIT-1',position:'Quarentena'}}),/referência documental/);
});

test('retorno exige confirmação da contagem antes de gravar',()=>{
  const f=fixture(),dispenseId=f.write({quantity:30}).id,writes=f.sheet().writes;
  assert.throws(()=>f.write({action:'return',dispenseId,quantity:5,confirmed:false,locationRef:{unitId:'UNIT-1',position:'Quarentena'}}),/Confirme a contagem/);
  assert.equal(f.sheet().writes,writes);
});

test('referência da plataforma pode conter itens distintos sem permitir duplicação do mesmo item',()=>{
  const f=fixture();f.write({quantity:1,platformReference:'IRT-BATCH'});
  const second=f.server.registrarInventarioInicialFarmacia({studyId:'P1',restricted:false,requestId:'second-initial-request',data:{productId:f.product,lot:'L2',expiry:'2027-08-31',location:'Catálogo',locationRef:{unitId:'UNIT-1',position:'Gaveta 1'},kit:'',physical:20,blocked:0,countedOn:'2026-10-12',confirmed:true,note:''}}).id;
  f.movement({positionId:second,revision:second,quantity:20});
  const revision=f.stock().positions.find(p=>p.id===second).revision;
  f.write({positionId:second,revision,quantity:1,platformReference:'IRT-BATCH'});
  assert.throws(()=>f.write({quantity:1,platformReference:'IRT-BATCH'}),/já foi registrada/);
  assert.equal(f.stock().movements.filter(r=>r.type==='LIFECYCLE'&&r.data.action==='dispense').length,2);
});

test('acesso fresco sob lock, revisão e estudo/classe cruzados impedem escrita',()=>{
  const f=fixture(),p=f.payload({});const writes=f.sheet().writes;
  f.state.permission='read';assert.throws(()=>f.server.registrarCicloFarmacia(p),/permissão/);assert.equal(f.sheet().writes,writes);
  f.state.permission='manage';assert.throws(()=>f.server.registrarCicloFarmacia({...p,studyId:'P2'}),/permissão/);
  assert.throws(()=>f.server.registrarCicloFarmacia({...p,restricted:true}),/identificado|não encontrada/);
  f.write({quantity:1});assert.throws(()=>f.server.registrarCicloFarmacia(p),/saldo mudou/);
  assert.equal(f.lock.acquired,f.lock.released);
});

test('quantidade, validade, data futura e unidade discreta são validadas antes da primeira escrita',()=>{
  const f=fixture(),writes=f.sheet().writes;
  for(const data of [{quantity:141},{quantity:0},{quantity:1.5},{occurredOn:'2026-10-27'},{validThrough:'2028-01-01'},{confirmed:false},{validThrough:'2026-10-01'}])assert.throws(()=>f.write(data));
  assert.equal(f.sheet().writes,writes);
  f.state.today='2028-01-01';assert.throws(()=>f.write({occurredOn:'2026-10-26'}),/vencido/);
});

test('retorno cumulativo cria posição segregada sem aumentar disponível nem permitir liberação',()=>{
  const f=fixture(),dispenseId=f.write({}).id;
  const p=f.payload({action:'return',dispenseId,quantity:10,locationRef:{unitId:'UNIT-1',position:'Quarentena'}});
  const returned=f.server.registrarCicloFarmacia(p).id;
  let positions=f.stock().positions;
  assert.equal(positions.length,2);assert.equal(positions[0].physical,110);assert.equal(positions[1].physical,10);assert.equal(positions[1].blocked,10);assert.equal(positions[1].available,0);
  assert.equal(positions[1].origin,'return');assert.equal(positions[1].originalPositionId,f.position);
  assert.equal(positions[1].location,'IPS AF-01 → Quarentena');
  assert.equal(f.server.registrarCicloFarmacia(p).repeated,true);
  assert.throws(()=>f.movement({positionId:returned,revision:returned,from:'blocked',quantity:10}),/retornados/);
  f.write({action:'return',dispenseId,quantity:20,locationRef:{unitId:'UNIT-1',position:'Quarentena'}});
  assert.throws(()=>f.write({action:'return',dispenseId,quantity:1,locationRef:{unitId:'UNIT-1',position:'Quarentena'}}),/acumulada/);
  positions=f.stock().positions;assert.equal(positions.reduce((sum,p)=>sum+p.physical,0),140);assert.equal(positions.reduce((sum,p)=>sum+p.available,0),110);
});

test('retorno exige posição cadastrada e protege vínculo da dispensação de outro escopo',()=>{
  const f=fixture(),dispenseId=f.write({}).id,writes=f.sheet().writes;
  assert.throws(()=>f.write({action:'return',dispenseId,quantity:10,locationRef:{unitId:'UNIT-1',position:'Não cadastrado'}}),/cadastrados/);
  assert.throws(()=>f.write({action:'return',dispenseId:'FLC-outro',quantity:10,locationRef:{unitId:'UNIT-1',position:'Quarentena'}}),/não encontrada/);
  assert.equal(f.sheet().writes,writes);
});

test('embalagem devolvida vazia: quantidade zero explícita, com adesão, sem criar saldo e com replay íntegro',()=>{
  const f=fixture(),dispenseId=f.write({occurredOn:'2026-10-15',quantity:20}).id,ref={unitId:'UNIT-1',position:'Quarentena'};
  const adherence={dailyDose:2,firstDose:'2026-10-15',lastDose:'2026-10-24',confirmedFixedDose:true},base={action:'return',dispenseId,quantity:0,locationRef:ref};
  const writes=f.sheet().writes;
  assert.throws(()=>f.write(base),/quantidade positiva/,'zero sem a marca continua recusado');
  assert.throws(()=>f.write({...base,quantity:1,emptyContainer:true}),/quantidade zero/);
  assert.throws(()=>f.write({...base,emptyContainer:'sim'}),/quantidade positiva/);
  assert.throws(()=>f.write({...base,emptyContainer:true,returnTo:'stock',returnKind:'not_administered'}),/quantidade zero|volta ao estoque/);
  assert.throws(()=>f.write({quantity:0,emptyContainer:true}),/quantidade positiva/,'só vale para retorno');
  assert.equal(f.sheet().writes,writes);
  const p=f.payload({...base,emptyContainer:true,adherence}),id=f.server.registrarCicloFarmacia(p).id;
  assert.equal(f.server.registrarCicloFarmacia(p).id,id);assert.equal(f.server.registrarCicloFarmacia(p).repeated,true);
  const stock=f.stock(),event=stock.movements.find(r=>r.id===id);
  assert.equal(event.data.quantity,0);assert.equal(event.data.emptyContainer,true);assert.match(event.data.location,/Quarentena/);assert.equal(event.adherenceResult.percent,100);
  assert.equal(stock.positions.length,1);assert.equal(stock.positions[0].physical,120);
  // Depois de tudo retornado não há o que declarar vazio.
  const outra=f.write({quantity:10}).id;f.write({...base,dispenseId:outra,quantity:10});
  assert.throws(()=>f.write({...base,dispenseId:outra,emptyContainer:true}),/quantidade em aberto/);
});

test('embalagem vazia não vale para kit nem para unidade que já é a embalagem',()=>{
  for(const extra of [{control:'kit',unit:'kit'},{unit:'frasco'}]){
    const f=fixture(extra),dispenseId=f.write({quantity:1}).id;
    assert.throws(()=>f.write({action:'return',dispenseId,quantity:0,emptyContainer:true,locationRef:{unitId:'UNIT-1',position:'Quarentena'}}),/contado em comprimidos/);
  }
});

test('adesão de produto em caixas usa o conteúdo e a sobra total, sem mudar o estoque em caixas',()=>{
  const f=fixture({unit:'caixa',presentation:'Caixa com 21 comprimidos',dosageForm:'Comprimido'}),ref={unitId:'UNIT-1',position:'Quarentena'};
  const adherence={dailyDose:3,firstDose:'2026-10-01',lastDose:'2026-10-21',confirmedFixedDose:true,packageUnits:21,leftoverUnits:0,doseUnit:'comprimido'};
  f.state.today='2026-10-12';const base=f.stock().positions[0].physical;
  f.state.today='2026-10-26';
  const dose={...adherence,firstDose:'2026-10-13',lastDose:'2026-10-26',dailyDose:3};
  const dispenseId=f.write({quantity:3,occurredOn:'2026-10-13'}).id,back=(over,ad)=>f.write({action:'return',dispenseId,quantity:1,locationRef:ref,adherence:{...dose,...ad},...over});
  const writes=f.sheet().writes;
  assert.throws(()=>back({},{leftoverUnits:22}),/sobra informada é maior/);
  assert.throws(()=>back({},{packageUnits:0}),/em cada embalagem/);
  assert.throws(()=>back({},{packageUnits:10.5}),/Quantidade inválida/);
  assert.throws(()=>back({},{leftoverUnits:undefined}),/Quantidade inválida/);
  assert.throws(()=>back({},{doseUnit:'mL'}),/em cada embalagem/);
  assert.throws(()=>f.write({action:'return',dispenseId,quantity:1,locationRef:ref,adherence:{dailyDose:3,firstDose:dose.firstDose,lastDose:dose.lastDose,confirmedFixedDose:true}}),/exige comprimidos/,'sem o conteúdo, caixa não tem adesão');
  assert.equal(f.sheet().writes,writes);
  // 3 caixas = 63 comprimidos; 14 dias × 3 = 42. Uma caixa volta fechada ao estoque e sai da conta.
  f.write({action:'return',dispenseId,quantity:1,returnTo:'stock',returnKind:'not_administered'});
  back({},{leftoverUnits:2});
  assert.deepEqual(JSON.parse(JSON.stringify(f.stock().movements.at(-1).adherenceResult)),{days:14,consumed:40,expected:42,percent:40/42*100});
  // A sobra é o total da dispensação: a segunda caixa vem vazia e o total continua 2.
  const p=f.payload({action:'return',dispenseId,quantity:1,locationRef:ref,adherence:{...dose,leftoverUnits:0}}),id=f.server.registrarCicloFarmacia(p).id;
  assert.equal(f.server.registrarCicloFarmacia(p).id,id);
  const stock=f.stock(),last=stock.movements.find(r=>r.id===id);
  assert.equal(last.adherenceResult.percent,100);assert.equal(last.data.adherence.packageUnits,21);
  assert.equal(stock.positions[0].physical,base-2);assert.deepEqual(Array.from(stock.positions.slice(1),x=>x.physical),[1,1],'o segregado continua em caixas');
});

test('conteúdo por embalagem não vale para produto já contado em comprimidos nem para outra unidade',()=>{
  for(const unit of ['comprimido','mL']){
    const f=fixture({unit}),dispenseId=f.write({occurredOn:'2026-10-15'}).id;
    assert.throws(()=>f.write({action:'return',dispenseId,quantity:5,locationRef:{unitId:'UNIT-1',position:'Quarentena'},adherence:{dailyDose:2,firstDose:'2026-10-15',lastDose:'2026-10-24',confirmedFixedDose:true,packageUnits:21,leftoverUnits:0,doseUnit:'comprimido'}}),/exige comprimidos/);
  }
});

test('adesão usa período inclusivo, mantém acima de 100% e rejeita datas incompatíveis',()=>{
  const f=fixture(),dispenseId=f.write({occurredOn:'2026-10-15'}).id;
  const adherence={dailyDose:2,firstDose:'2026-10-15',lastDose:'2026-10-24',confirmedFixedDose:true};
  f.write({action:'return',dispenseId,quantity:5,locationRef:{unitId:'UNIT-1',position:'Quarentena'},adherence});
  const event=f.stock().movements.at(-1);assert.equal(event.adherenceResult.days,10);assert.equal(event.adherenceResult.percent,125);
  assert.throws(()=>f.write({action:'return',dispenseId,quantity:5,locationRef:{unitId:'UNIT-1',position:'Quarentena'},adherence:{...adherence,confirmedFixedDose:false}}),/dose diária fixa/);
  assert.throws(()=>f.write({action:'return',dispenseId,quantity:5,locationRef:{unitId:'UNIT-1',position:'Quarentena'},adherence:{...adherence,lastDose:'2026-10-27'}}),/período compatível/);
});

function departure(f,extra={}) {return f.write({action:'transport_departure',quantity:20,departureTime:'10:00',origin:'Farmácia',destination:'Outro local',locationRef:{unitId:'UNIT-1',position:'Quarentena'},operation:'storage',thermometer:'TERM-1',min:15,max:25,departureTemperature:21,...extra});}
function arrival(f,departureId,extra={}) {return f.write({action:'transport_arrival',departureId,arrivalTime:'10:30',currentTemperature:22,minTemperature:20,maxTemperature:23,...extra});}

test('transporte reserva saldo sem alterar físico; chegada idempotente libera reserva',()=>{
  const f=fixture(),id=departure(f).id;
  let position=f.stock().positions[0];assert.equal(position.physical,140);assert.equal(position.available,120);assert.equal(position.inTransit,20);
  assert.throws(()=>f.write({quantity:121}),/Saldo insuficiente/);
  assert.throws(()=>f.movement({action:'block',from:'available',quantity:1}),/transporte/);
  const p=f.payload({action:'transport_arrival',departureId:id,arrivalTime:'10:30',currentTemperature:22,minTemperature:20,maxTemperature:23});
  f.server.registrarCicloFarmacia(p);assert.equal(f.server.registrarCicloFarmacia(p).repeated,true);
  const positions=f.stock().positions;position=positions[0];assert.equal(position.physical,120);assert.equal(position.available,120);assert.equal(position.inTransit,0);
  assert.equal(positions[1].origin,'transport');assert.equal(positions[1].location,'IPS AF-01 → Quarentena');assert.equal(positions[1].physical,20);assert.equal(positions[1].available,20);
  assert.equal(positions.reduce((sum,p)=>sum+p.physical,0),140);
  assert.throws(()=>arrival(f,id),/registro de saída/);
});

test('excursão na chegada bloqueia somente o estoque transportado e mantém contabilidade',()=>{
  const f=fixture(),id=departure(f).id;
  arrival(f,id,{maxTemperature:28});
  const stock=f.stock(),position=stock.positions[0],destination=stock.positions[1];assert.equal(position.physical,120);assert.equal(position.available,120);assert.equal(destination.blocked,20);assert.equal(stock.movements.at(-1).excursion,true);
  f.movement({positionId:destination.id,revision:destination.revision,action:'release',from:'blocked',quantity:20});assert.equal(f.stock().positions[1].available,20);
});

test('transporte vinculado à dispensação registra excursão sem baixar ou bloquear estoque já separado',()=>{
  const f=fixture(),dispenseId=f.write({}).id;
  const id=departure(f,{operation:'administration',dispenseId,quantity:30}).id;
  arrival(f,id,{maxTemperature:28});const position=f.stock().positions[0];
  assert.equal(position.physical,110);assert.equal(position.available,110);assert.equal(position.blocked,0);assert.equal(f.stock().movements.at(-1).excursion,true);
});

test('excursão informada na saída de medicamento dispensado permanece sinalizada após chegada normal',()=>{
  const f=fixture(),dispenseId=f.write({}).id;
  const id=departure(f,{operation:'administration',dispenseId,quantity:30,departureTemperature:27}).id;
  assert.equal(f.stock().movements.at(-1).excursion,true);
  arrival(f,id,{currentTemperature:21,minTemperature:20,maxTemperature:22});
  assert.equal(f.stock().movements.at(-1).excursion,true);
  assert.equal(f.stock().positions[0].physical,110);
});

test('temperaturas, ordem cronológica e faixa documentada não são inferidas do cliente',()=>{
  const f=fixture(),writes=f.sheet().writes;
  assert.throws(()=>departure(f,{min:2,max:8}),/condições documentadas/);
  assert.throws(()=>departure(f,{departureTemperature:30}),/fora da faixa/);
  assert.equal(f.sheet().writes,writes);
  const id=departure(f).id;
  assert.throws(()=>arrival(f,id,{arrivalTime:'09:00'}),/horário de chegada/);
  assert.throws(()=>arrival(f,id,{minTemperature:24,maxTemperature:20}),/temperaturas/);
});

test('destinação só baixa saldo segregado com motivo e autorização; vencimento preserva replay',()=>{
  const f=fixture();
  assert.throws(()=>f.write({action:'destination',quantity:5,from:'blocked',destination:'sponsor',authorization:'AUT-1',reason:'Devolução'}),/saldo segregado/);
  f.movement({action:'block',from:'available',quantity:20});
  f.write({action:'destination',quantity:5,from:'blocked',destination:'sponsor',authorization:'AUT-1',reason:'Devolução'});
  let p=f.stock().positions[0];assert.equal(p.physical,135);assert.equal(p.available,120);assert.equal(p.blocked,15);
  f.state.today='2028-01-01';
  f.write({action:'destination',occurredOn:'2028-01-01',quantity:135,from:'blocked',destination:'disposal',authorization:'AUT-2',reason:'Descarte documentado'});
  p=f.stock().positions[0];assert.equal(p.physical,0);assert.equal(p.blocked,0);assert.equal(p.available,0);
});

test('destinação de material vencido com data até a validade usa o saldo apresentado como bloqueado',()=>{
  const f=fixture();
  f.state.today='2028-01-01';
  const shown=f.stock().positions[0];assert.equal(shown.expired,true);assert.equal(shown.blocked,140);
  // Antes: "excede o saldo segregado", pois o bucket real de bloqueio era 0.
  f.write({action:'destination',occurredOn:'2027-08-31',quantity:100,from:'blocked',destination:'disposal',authorization:'AUT-1',reason:'Descarte documentado'});
  let p=f.stock().positions[0];assert.equal(p.physical,40);assert.equal(p.blocked,40);
  assert.throws(()=>f.write({action:'destination',occurredOn:'2027-08-31',quantity:41,from:'blocked',destination:'disposal',authorization:'AUT-2',reason:'x'}),/vencido deve sair/);
  // Bloqueio de material vencido recebe mensagem própria (não fala em "liberar").
  assert.throws(()=>f.movement({action:'block',from:'available',quantity:1}),/já está integralmente bloqueado/);
  assert.throws(()=>f.movement({action:'release',from:'blocked',quantity:1}),/não pode ser liberado/);
});

test('identificador numérico é recusado antes de gravar (o Sheets o converteria em número e inutilizaria o replay)',()=>{
  const f=fixture();const writes=f.sheet().writes;
  assert.throws(()=>f.write({},'123456789012'),/Identificador da operação inválido/);
  assert.throws(()=>f.write({},'1e12345678901'),/Identificador da operação inválido/);
  assert.equal(f.sheet().writes,writes);
  f.write({},'a23456789012');
  assert.equal(f.stock().movements.length>0,true);
});

test('equipamento em manutenção ou indisponível não recebe retorno nem transporte para armazenamento',()=>{
  const f=fixture();const writes=f.sheet().writes;
  ['maintenance','unavailable'].forEach(status=>{
    f.server.farmaciaReadLocations_=()=>({configured:true,units:[{id:'UNIT-1',code:'IPS AF-01',positions:['Gaveta 1','Quarentena'],min:15,max:25,status}]});
    assert.throws(()=>departure(f),/manutenção ou indisponível/);
  });
  assert.equal(f.sheet().writes,writes);
  f.server.farmaciaReadLocations_=()=>({configured:true,units:[{id:'UNIT-1',code:'IPS AF-01',positions:['Gaveta 1','Quarentena'],min:15,max:25,status:'active'}]});
  departure(f);
});

test('transporte para armazenamento não exige origem e destino do cliente; os demais continuam exigindo',()=>{
  const f=fixture();
  f.write({action:'transport_departure',quantity:5,departureTime:'10:00',operation:'storage',locationRef:{unitId:'UNIT-1',position:'Quarentena'},thermometer:'TERM-1',min:15,max:25,departureTemperature:21});
  const event=f.stock().movements.at(-1);assert.equal(event.data.origin,'IPS AF-01 → Gaveta 1');assert.equal(event.data.destination,'IPS AF-01 → Quarentena');
  assert.throws(()=>f.write({action:'transport_departure',quantity:5,departureTime:'10:00',operation:'preparation',thermometer:'TERM-1',min:15,max:25,departureTemperature:21}),/origem/);
});

test('correção/exclusão de inventário com ciclo preserva os registros originais',()=>{
  const f=fixture();f.write({quantity:5});const p=f.stock().positions[0];
  assert.throws(()=>f.server.alterarRegistroFarmacia({studyId:'P1',restricted:false,type:'INITIAL_DELETE',requestId:'delete-request-0001',data:{entityId:p.id,revision:p.revision,reason:'Excluir'}}),/preservam seu histórico/);
  assert.throws(()=>f.server.alterarRegistroFarmacia({studyId:'P1',restricted:false,type:'INITIAL_EDIT',requestId:'edit-request-0001',data:{entityId:p.id,revision:p.revision,reason:'Corrigir',data:{lot:'L2',expiry:'2027-08-31',note:''}}}),/preservam seu histórico/);
});

test('inventário inicial com movimentações corrige só a validade e a observação, mantendo o lote',()=>{
  const f=fixture();f.write({quantity:5});const p=f.stock().positions[0];
  const before={physical:p.physical,available:p.available,blocked:p.blocked,location:p.location};
  const edit=(requestId,data,revision)=>f.server.alterarRegistroFarmacia({studyId:'P1',restricted:false,type:'INITIAL_EDIT',requestId,data:{entityId:p.id,revision,reason:'Ano da validade digitado errado',data}});
  assert.throws(()=>edit('expiry-request-0001',{lot:p.lot+'X',expiry:p.expiry,note:''},p.revision),/A validade e a observação ainda podem ser corrigidas/);
  const expiry='2026-12-31';
  const saved=edit('expiry-request-0002',{lot:p.lot,expiry,note:'Validade corrigida'},p.revision);
  const fixed=f.stock().positions.find(item=>item.id===p.id);
  assert.equal(fixed.expiry,expiry);assert.equal(fixed.note,'Validade corrigida');assert.equal(fixed.lot,p.lot);assert.equal(fixed.revision,saved.id);
  assert.deepEqual({physical:fixed.physical,available:fixed.available,blocked:fixed.blocked,location:fixed.location},before);
  assert.throws(()=>f.server.alterarRegistroFarmacia({studyId:'P1',restricted:false,type:'INITIAL_DELETE',requestId:'delete-request-0002',data:{entityId:p.id,revision:fixed.revision,reason:'Excluir'}}),/preservam seu histórico/);
});

test('kits individualizados saem e retornam uma única unidade preservando o vínculo',()=>{
  const f=fixture({control:'kit',unit:'kit'});assert.throws(()=>f.write({quantity:2}),/quantidade 1/);
  const dispenseId=f.write({quantity:1}).id;assert.throws(()=>f.write({quantity:1}),/Saldo insuficiente/);
  f.write({action:'return',dispenseId,quantity:1,locationRef:{unitId:'UNIT-1',position:'Quarentena'}});
  assert.equal(f.stock().positions[1].kit,'KIT-1');assert.equal(f.stock().positions[1].blocked,1);
});

test('vínculo ambíguo ou cadastro duplicado não autoriza dispensação',()=>{
  const f=fixture();f.app.getSheetByName('Participantes').rows.push(['CAD-1','Duplicado','','','OUTRO','Estudo A']);
  assert.equal(f.server.getFarmaciaParticipantes('P1',false).participants.length,0);
  assert.throws(()=>f.write({}),/Participante não encontrado/);
});

test('revogação ao adquirir lock é revalidada antes de ler/gravar ciclo',()=>{
  const f=fixture(),p=f.payload({}),writes=f.sheet().writes;
  f.lock.onAcquire=()=>{f.state.permission='read';};
  assert.throws(()=>f.server.registrarCicloFarmacia(p),/permissão/);
  assert.equal(f.sheet().writes,writes);assert.equal(f.lock.held,false);
});

test('vencimento durante transporte mantém partição física sem duplicar saldo em trânsito',()=>{
  const f=fixture();departure(f);f.state.today='2028-01-01';
  const p=f.stock().positions[0];assert.equal(p.available,0);assert.equal(p.blocked,120);assert.equal(p.inTransit,20);
  assert.equal(p.available+p.pending+p.blocked+p.inTransit,p.physical);
});

test('mesma quantidade dispensada não pode estar em dois transportes nem retornar durante trânsito',()=>{
  const f=fixture(),dispenseId=f.write({quantity:30}).id;
  const id=departure(f,{operation:'administration',dispenseId,quantity:30}).id;
  assert.throws(()=>departure(f,{operation:'administration',dispenseId,quantity:1}),/ainda não retornada/);
  assert.throws(()=>f.write({action:'return',dispenseId,quantity:1,locationRef:{unitId:'UNIT-1',position:'Quarentena'}}),/transporte da dispensação/);
  arrival(f,id);
  f.write({action:'return',dispenseId,quantity:30,locationRef:{unitId:'UNIT-1',position:'Quarentena'}});
  assert.throws(()=>departure(f,{operation:'administration',dispenseId,quantity:1}),/ainda não retornada/);
});

test('transporte de kit mantém uma única unidade física no destino e repete saída sem duplicar reserva',()=>{
  const f=fixture({control:'kit',unit:'kit'}),p=f.payload({action:'transport_departure',quantity:1,departureTime:'10:00',origin:'Rótulo do cliente',destination:'Outro rótulo',locationRef:{unitId:'UNIT-1',position:'Quarentena'},operation:'storage',thermometer:'TERM-1',min:15,max:25,departureTemperature:21});
  const id=f.server.registrarCicloFarmacia(p).id;assert.equal(f.server.registrarCicloFarmacia(p).repeated,true);
  const event=f.stock().movements.at(-1);assert.equal(event.data.origin,'IPS AF-01 → Gaveta 1');assert.equal(event.data.destination,'IPS AF-01 → Quarentena');
  arrival(f,id);const positions=f.stock().positions;
  assert.equal(positions[0].physical,0);assert.equal(positions[1].physical,1);assert.equal(positions[1].kit,'KIT-1');
  assert.equal(positions.filter(item=>item.kit==='KIT-1'&&item.physical>0).length,1);
});

test('código de participante acima do limite do ledger é recusado antes de gravar e não inutiliza o estoque',()=>{
  const f=fixture();
  f.app.getSheetByName('Participantes').rows[1][4]='P'.repeat(121);
  const writes=f.sheet().writes;
  assert.throws(()=>f.write({}),/código do participante no cadastro excede 120 caracteres/);
  assert.equal(f.sheet().writes,writes);
  assert.equal(f.stock().positions[0].physical,140);
});

test('rótulo derivado que o replay recusaria não é gravado no ledger do estudo',()=>{
  const f=fixture(),dispenseId=f.write({}).id;
  // Catálogo simulado fora dos limites do cadastro real: o rótulo derivado excede o aceito pelo replay.
  f.server.farmaciaReadLocations_=()=>({configured:true,units:[{id:'UNIT-1',code:'X'.repeat(190),positions:['Gaveta 1','Quarentena'],min:15,max:25,status:'active'}]});
  const writes=f.sheet().writes;
  // Retorno: rótulo derivado depois da normalização, protegido pelo replay antes da gravação.
  assert.throws(()=>f.write({action:'return',dispenseId,quantity:5,locationRef:{unitId:'UNIT-1',position:'Quarentena'}}),/Nenhum dado foi gravado/);
  assert.throws(()=>f.server.registrarInventarioInicialFarmacia({studyId:'P1',restricted:false,requestId:'initial-request-long',data:{productId:f.product,lot:'L2',expiry:'2027-08-31',location:'x',locationRef:{unitId:'UNIT-1',position:'Gaveta 1'},kit:'',physical:10,blocked:0,countedOn:'2026-10-12',confirmed:true,note:''}}),/localização válido/);
  assert.equal(f.sheet().writes,writes);
  assert.equal(f.stock().positions[0].physical,110);
});

test('nível Operação registra dispensação, retorno e transporte, mas não destinação final nem liberação',()=>{
  const f=fixture();f.state.permission='operate';
  const dispenseId=f.write({quantity:30}).id;
  f.write({action:'return',dispenseId,quantity:5,locationRef:{unitId:'UNIT-1',position:'Quarentena'}});
  arrival(f,departure(f).id);
  const writes=f.sheet().writes;
  assert.throws(()=>f.write({action:'destination',quantity:5,from:'blocked',destination:'sponsor',authorization:'AUT-1',reason:'Devolução'}),/permissão/);
  assert.throws(()=>f.write({action:'inexistente'}),/permissão/);
  assert.throws(()=>f.movement({action:'block',from:'available',quantity:1}),/permissão/);
  assert.equal(f.sheet().writes,writes);
  f.state.permission='read';
  assert.throws(()=>f.write({quantity:1}),/permissão/);
  assert.equal(f.lock.acquired,f.lock.released);
});

test('retorno não depende da revisão da origem, mas continua protegido pela dispensação e pelo acumulado',()=>{
  const f=fixture(),dispenseId=f.write({quantity:30}).id,stale=f.stock().positions[0].revision;
  f.write({quantity:5,platformReference:'IRT-depois'});
  assert.notEqual(f.stock().positions[0].revision,stale);
  const location={unitId:'UNIT-1',position:'Quarentena'};
  const returned=f.payload({action:'return',dispenseId,quantity:10,locationRef:location});returned.data.revision=stale;
  f.server.registrarCicloFarmacia(returned);
  assert.equal(f.stock().positions.at(-1).origin,'return');
  const excess=f.payload({action:'return',dispenseId,quantity:21,locationRef:location});excess.data.revision=stale;
  assert.throws(()=>f.server.registrarCicloFarmacia(excess),/acumulada/);
  const dispense=f.payload({quantity:1,platformReference:'IRT-nova'});dispense.data.revision=stale;
  assert.throws(()=>f.server.registrarCicloFarmacia(dispense),/saldo mudou/);
  assert.equal(f.stock().positions[0].physical,105);
});

test('retorno e chegada aceitam data anterior à última operação com motivo; demais operações permanecem cronológicas',()=>{
  const f=fixture(),location={unitId:'UNIT-1',position:'Quarentena'};
  const dispenseId=f.write({occurredOn:'2026-10-14',quantity:30}).id;
  const departureId=departure(f,{occurredOn:'2026-10-16'}).id;
  f.write({occurredOn:'2026-10-20',quantity:5,platformReference:'IRT-b'});
  const writes=f.sheet().writes;
  const late={action:'return',dispenseId,quantity:10,occurredOn:'2026-10-17',locationRef:location};
  assert.throws(()=>f.write(late),/retroativo/);
  assert.throws(()=>arrival(f,departureId,{occurredOn:'2026-10-17'}),/retroativo/);
  assert.equal(f.sheet().writes,writes);
  f.write({...late,reason:'Retorno trazido pelo participante em 17/10 e lançado depois'});
  assert.equal(f.stock().movements.at(-1).retroactive,true);
  arrival(f,departureId,{occurredOn:'2026-10-17',reason:'Chegada conferida em 17/10 e lançada depois'});
  assert.equal(f.stock().movements.at(-1).retroactive,true);
  // Dispensação e saída não reduzem o disponível retroativamente: seguem em ordem.
  assert.throws(()=>f.write({occurredOn:'2026-10-18',quantity:1,platformReference:'IRT-c',reason:'x'}),/anteceder a última/);
  assert.throws(()=>departure(f,{occurredOn:'2026-10-18',reason:'x'}),/anteceder a última/);
  assert.throws(()=>f.write({...late,occurredOn:'2026-10-13',reason:'x'}),/dispensação e a data/);
  // Sem antecedência não há sinalização; o histórico continua legível ao reexecutar o ledger.
  f.write({action:'return',dispenseId,quantity:1,occurredOn:'2026-10-21',locationRef:location});
  assert.equal(f.stock().movements.at(-1).retroactive,undefined);
  // 140 iniciais − 35 dispensados + 11 retornados; a transferência por transporte não altera o físico.
  assert.equal(f.stock().positions.reduce((sum,p)=>sum+p.physical,0),116);
});

function secondLot(f,lot='L2',physical=20){
  const id=f.server.registrarInventarioInicialFarmacia({studyId:'P1',restricted:false,requestId:'initial-'+lot+'-request',data:{productId:f.product,lot,expiry:'2027-08-31',location:'Catálogo',locationRef:{unitId:'UNIT-1',position:'Gaveta 1'},kit:'',physical,blocked:0,countedOn:'2026-10-12',confirmed:true,note:''}}).id;
  f.movement({positionId:id,revision:id,quantity:physical});
  return id;
}
function guide(f,items,data={},requestId='guide-request-0001'){
  const common={occurredOn:'2026-10-26',document:'DOC-1',reason:'',participantId:'CAD-1',visit:'C1D1',prescription:'PRESC-1',platformReference:'',validThrough:'2026-11-05',confirmed:true,...data};
  const revision=id=>f.stock().positions.find(p=>p.id===id).revision;
  return {studyId:'P1',restricted:false,requestId,data:common,items:items.map(([positionId,quantity])=>({positionId,revision:revision(positionId),quantity}))};
}

test('guia de dispensação grava vários medicamentos numa única escrita, ligados pela guia, e repete sem duplicar',()=>{
  const f=fixture(),second=secondLot(f),writes=f.sheet().writes;
  const p=guide(f,[[f.position,30],[second,5]]),result=f.server.registrarDispensacaoFarmacia(p);
  assert.equal(result.ids.length,2);assert.equal(f.sheet().writes,writes+1);
  const records=f.stock().movements.filter(r=>r.type==='LIFECYCLE'&&r.data.action==='dispense');
  assert.deepEqual([...records.map(r=>r.data.guideId)],[p.requestId,p.requestId]);
  assert.deepEqual([...records.map(r=>r.data.participantLabel)],['EST-014','EST-014']);
  assert.equal(f.stock().positions.find(x=>x.id===f.position).available,110);assert.equal(f.stock().positions.find(x=>x.id===second).available,15);
  const repeated=f.server.registrarDispensacaoFarmacia(p);
  assert.equal(repeated.repeated,true);assert.deepEqual([...repeated.ids],[...result.ids]);assert.equal(f.sheet().writes,writes+1);
  assert.throws(()=>f.server.registrarDispensacaoFarmacia({...p,items:[p.items[0]]}),/outros dados/);
  assert.throws(()=>f.server.registrarDispensacaoFarmacia({...p,data:{...p.data,visit:'C2D1'}}),/outros dados/);
});

test('guia com um item sem saldo não grava nenhum dos medicamentos',()=>{
  const f=fixture(),second=secondLot(f),writes=f.sheet().writes;
  assert.throws(()=>f.server.registrarDispensacaoFarmacia(guide(f,[[f.position,30],[second,21]])),/Saldo insuficiente/);
  assert.equal(f.sheet().writes,writes);
  assert.equal(f.stock().positions.find(x=>x.id===f.position).available,140);
});

test('guia recusa o mesmo lote duas vezes, lista vazia e itens em excesso antes de gravar',()=>{
  const f=fixture(),writes=f.sheet().writes;
  assert.throws(()=>f.server.registrarDispensacaoFarmacia(guide(f,[[f.position,10],[f.position,5]])),/mais de uma vez/);
  assert.throws(()=>f.server.registrarDispensacaoFarmacia(guide(f,[])),/de 1 a 20/);
  assert.throws(()=>f.server.registrarDispensacaoFarmacia(guide(f,Array.from({length:21},()=>[f.position,1]))),/de 1 a 20/);
  assert.equal(f.sheet().writes,writes);
});

test('guia de um item não recebe identificador de guia e segue as permissões da dispensação',()=>{
  const f=fixture(),id=f.server.registrarDispensacaoFarmacia(guide(f,[[f.position,10]])).ids[0];
  assert.equal(f.stock().movements.find(r=>r.id===id).data.guideId,undefined);
  f.state.permission='read';assert.throws(()=>f.server.registrarDispensacaoFarmacia(guide(f,[[f.position,1]],{},'guide-request-0002')),/permissão/);
  f.state.permission='operate';assert.equal(f.server.registrarDispensacaoFarmacia(guide(f,[[f.position,1]],{},'guide-request-0003')).repeated,false);
});

test('transação no IRT é opcional; quando informada continua impedindo a mesma dispensação duplicada',()=>{
  const f=fixture();
  f.write({quantity:1,platformReference:''});f.write({quantity:1,platformReference:''});
  assert.equal(f.stock().movements.filter(r=>r.type==='LIFECYCLE'&&r.data.platformReference==='').length,2);
  f.write({quantity:1,platformReference:'IRT-X'});
  assert.throws(()=>f.write({quantity:1,platformReference:'IRT-X'}),/já foi registrada/);
  assert.throws(()=>f.write({quantity:1,guideId:'guide-forged-0001'}),/própria guia/);
});

function memo(f,items,data={},requestId='memo-request-0001'){
  const common={destination:'sponsor',reasonCategory:'expired',occurredOn:'2026-10-26',authorization:'AUT-1',document:'SOP-FARM-07 v2',reason:'',carrier:'Transportadora X',awb:'AWB-1',packages:'1 caixa, lacre 123',logger:'LOG-9',shipTo:'Depósito do patrocinador',...data};
  const revision=id=>f.stock().positions.find(p=>p.id===id).revision;
  return {studyId:'P1',restricted:false,requestId,data:common,items:items.map(([positionId,quantity,extra={}])=>({positionId,revision:revision(positionId),quantity,from:'blocked',condition:'intact',itemNote:'',...extra}))};
}

test('memorando de devolução grava vários lotes numa escrita, numera, guarda o cadastro do estudo e repete sem duplicar',()=>{
  const f=fixture();
  f.app.sheets.Projetos=new FakeSheet('Projetos',[['ID','Nome','Código','Esp','Fase','PI','Sub1','Sub2','Centro','Patrocinador','CRO'],['P1','Estudo A','PROT-001','','','Dra. Fictícia','','',123,'Patrocinador Fictício','CRO Fictícia']]);
  const second=secondLot(f);
  f.movement({action:'block',from:'available',quantity:20});
  f.movement({positionId:second,revision:f.stock().positions.find(p=>p.id===second).revision,action:'block',from:'available',quantity:10});
  const writes=f.sheet().writes,p=memo(f,[[f.position,5],[second,10,{condition:'mixed',itemNote:'2 frascos abertos'}]]);
  const result=f.server.registrarDestinacaoFarmacia(p);
  assert.equal(result.ids.length,2);assert.equal(result.memoNumber,'MEM-2026-001');assert.equal(f.sheet().writes,writes+1);
  const records=f.stock().movements.filter(r=>r.type==='LIFECYCLE'&&r.data.action==='destination');
  assert.deepEqual([...records.map(r=>r.data.memoId)],[p.requestId,p.requestId]);
  assert.equal(records[0].data.memoStudy.sponsor,'Patrocinador Fictício');assert.equal(records[0].data.memoStudy.site,'123');assert.equal(records[0].data.memoStudy.code,'PROT-001');
  assert.equal(records[1].data.itemNote,'2 frascos abertos');assert.equal(records[0].data.awb,'AWB-1');assert.equal(records[0].data.company,undefined);
  assert.equal(f.stock().positions.find(x=>x.id===f.position).blocked,15);assert.equal(f.stock().positions.find(x=>x.id===second).blocked,0);
  const repeated=f.server.registrarDestinacaoFarmacia(p);
  assert.equal(repeated.repeated,true);assert.equal(repeated.memoNumber,'MEM-2026-001');assert.equal(f.sheet().writes,writes+1);
  assert.throws(()=>f.server.registrarDestinacaoFarmacia({...p,items:[p.items[0]]}),/outros dados/);
  const next=f.server.registrarDestinacaoFarmacia(memo(f,[[f.position,1]],{destination:'disposal',company:'Empresa licenciada',method:'Incineração',certificate:''},'memo-request-0002'));
  assert.equal(next.memoNumber,'MEM-2026-002');
  const disposal=f.stock().movements.at(-1).data;assert.equal(disposal.company,'Empresa licenciada');assert.equal(disposal.certificate,'');assert.equal(disposal.awb,undefined);
});

test('numeração do memorando passa de 999 no ano sem truncar nem repetir',()=>{
  const f=fixture(),pad=n=>String(n).padStart(3,'0');
  const ledger=count=>({records:Array.from({length:count},(_,i)=>({type:'LIFECYCLE',data:{memoNumber:'MEM-2026-'+pad(i+1)}}))});
  for(const [count,expected] of [[0,'001'],[9,'010'],[998,'999'],[999,'1000'],[1000,'1001']])
    assert.equal(f.server.farmaciaDestinationMemoNumber_(ledger(count),false,'2026-10-26'),'MEM-2026-'+expected);
  assert.equal(f.server.farmaciaDestinationMemoNumber_(ledger(1000),true,'2026-10-26'),'MEM-R-2026-001');
  assert.equal(f.server.farmaciaDestinationMemoNumber_(ledger(1000),false,'2027-01-04'),'MEM-2027-001');
});

test('memorando valida todos os itens antes de gravar e exige o Responsável',()=>{
  const f=fixture(),second=secondLot(f);
  f.movement({action:'block',from:'available',quantity:20});
  const writes=f.sheet().writes;
  assert.throws(()=>f.server.registrarDestinacaoFarmacia(memo(f,[[f.position,5],[second,1]])),/saldo segregado/);
  assert.throws(()=>f.server.registrarDestinacaoFarmacia(memo(f,[[f.position,5],[f.position,1]])),/mais de uma vez/);
  assert.throws(()=>f.server.registrarDestinacaoFarmacia(memo(f,[])),/de 1 a 30/);
  assert.throws(()=>f.server.registrarDestinacaoFarmacia(memo(f,[[f.position,5,{condition:'mixed'}]])),/observação do item/);
  assert.throws(()=>f.server.registrarDestinacaoFarmacia(memo(f,[[f.position,5]],{reasonCategory:''})),/motivo/);
  assert.throws(()=>f.server.registrarDestinacaoFarmacia(memo(f,[[f.position,5]],{destination:'disposal',company:''})),/empresa/);
  assert.throws(()=>f.write({action:'destination',quantity:5,from:'blocked',destination:'sponsor',authorization:'AUT-1',memoId:'memo-forged-0001'}),/próprio memorando/);
  f.state.permission='operate';
  assert.throws(()=>f.server.registrarDestinacaoFarmacia(memo(f,[[f.position,5]])),/permissão/);
  assert.equal(f.sheet().writes,writes);
  assert.equal(f.stock().positions.find(x=>x.id===f.position).blocked,20);
});

test('destinação antiga, sem memorando, continua legível ao lado dos memorandos',()=>{
  const f=fixture();
  f.movement({action:'block',from:'available',quantity:20});
  f.write({action:'destination',quantity:5,from:'blocked',destination:'sponsor',authorization:'AUT-1',reason:'Devolução'});
  f.server.registrarDestinacaoFarmacia(memo(f,[[f.position,5]]));
  const records=f.stock().movements.filter(r=>r.type==='LIFECYCLE'&&r.data.action==='destination');
  assert.equal(records.length,2);assert.equal(records[0].data.memoId,undefined);assert.equal(records[1].data.memoNumber,'MEM-2026-001');
  assert.equal(f.stock().positions[0].blocked,10);
});

test('certificado / MTR é incluído e corrigido depois, sem mudar o memorando nem o saldo',()=>{
  const f=fixture();f.movement({action:'block',from:'available',quantity:20});
  f.server.registrarDestinacaoFarmacia(memo(f,[[f.position,5]],{destination:'disposal',company:'Empresa licenciada',method:'Incineração',certificate:''}));
  const before=JSON.stringify([f.stock().positions,f.stock().movements]),writes=f.sheet().writes;
  const p=(data={},requestId='memo-cert-request-1')=>({studyId:'P1',restricted:false,requestId,data:{memoId:'memo-request-0001',previousId:'',certificate:'CDF-10',issuedOn:'2026-10-26',reason:'',...data}});
  const save=(...args)=>f.server.registrarCertificadoMemorandoFarmacia(p(...args));
  assert.throws(()=>save({certificate:''}),/certificado/);
  assert.throws(()=>save({issuedOn:'2026-10-27'}),/futura/);
  assert.throws(()=>save({memoId:'memo-request-9999'}),/não encontrado/);
  f.state.permission='operate';assert.throws(()=>save(),/permissão/);f.state.permission='manage';
  assert.throws(()=>f.server.registrarCertificadoMemorandoFarmacia({...p(),restricted:true}),/não encontrado/);
  assert.equal(f.sheet().writes,writes);

  const first=save();
  assert.equal(first.memoNumber,'MEM-2026-001');assert.equal(f.sheet().writes,writes+1);
  assert.equal(save().repeated,true);assert.equal(f.sheet().writes,writes+1);
  assert.throws(()=>save({certificate:'CDF-11'}),/outros dados/);
  // Tela aberta antes da inclusão, correção sem motivo e valor igual são recusados.
  assert.throws(()=>save({certificate:'CDF-11',reason:'Digitação'},'memo-cert-request-2'),/outra pessoa/);
  assert.throws(()=>save({certificate:'CDF-11',previousId:first.id},'memo-cert-request-2'),/motivo/);
  assert.throws(()=>save({previousId:first.id,reason:'Igual'},'memo-cert-request-2'),/igual/);
  save({certificate:'CDF-11',previousId:first.id,reason:'Digitação'},'memo-cert-request-2');
  const stock=f.stock();
  assert.deepEqual([...stock.memoComplements.map(r=>r.data.certificate)],['CDF-10','CDF-11']);
  assert.equal(JSON.stringify([stock.positions,stock.movements]),before);
  assert.equal(f.lock.acquired,f.lock.released);
});

test('certificado informado no próprio memorando só muda com motivo; devolução ao patrocinador não aceita',()=>{
  const f=fixture();f.movement({action:'block',from:'available',quantity:20});
  f.server.registrarDestinacaoFarmacia(memo(f,[[f.position,5]],{destination:'disposal',company:'Empresa',method:'Incineração',certificate:'MTR-1'}));
  f.server.registrarDestinacaoFarmacia(memo(f,[[f.position,5]],{},'memo-request-0002'));
  const save=(memoId,reason)=>f.server.registrarCertificadoMemorandoFarmacia({studyId:'P1',restricted:false,requestId:'memo-cert-request-3',data:{memoId,previousId:'',certificate:'CDF-9',issuedOn:'2026-10-20',reason}});
  assert.throws(()=>save('memo-request-0002',''),/só do memorando de destruição/);
  assert.throws(()=>save('memo-request-0001',''),/motivo/);
  assert.equal(save('memo-request-0001','Certificado final').repeated,false);
});

test('memorando dispensa a observação geral, exceto quando o motivo é Outro',()=>{
  const f=fixture();
  f.movement({action:'block',from:'available',quantity:20});
  assert.throws(()=>f.server.registrarDestinacaoFarmacia(memo(f,[[f.position,5]],{reasonCategory:'other'})),/observação/);
  assert.equal(f.server.registrarDestinacaoFarmacia(memo(f,[[f.position,5]],{reasonCategory:'other',reason:'Frasco sem rótulo legível'})).repeated,false);
});

// Materiais do patrocinador: uso do material no cadastro decide se entram no ciclo.
function materialLot(f,use,suffix,extra={}){
  const data={category:'material',name:'Mochila '+suffix,presentation:'1 mochila',unit:'unidade',control:'quantity',supplySource:'sponsor',storage:{min:2,max:8,instructions:''},...extra};
  if(use!==undefined)data.materialUse=use;
  const product=f.server.cadastrarProdutoFarmacia({studyId:'P1',restricted:false,requestId:'material-product-'+suffix,data}).id;
  const id=f.server.registrarInventarioInicialFarmacia({studyId:'P1',restricted:false,requestId:'material-initial-'+suffix,data:{productId:product,lot:'N/A',expiry:'2026-11-01',location:'Catálogo',locationRef:{unitId:'UNIT-1',position:'Gaveta 1'},kit:'',physical:3,blocked:0,countedOn:'2026-10-12',confirmed:true,note:''}}).id;
  f.movement({positionId:id,revision:id,quantity:3});
  return {product,id};
}

test('material exige o uso no cadastro; medicamento não aceita uso',()=>{
  const f=fixture(),base={category:'material',name:'Bag',presentation:'1 bag',unit:'unidade',control:'quantity',supplySource:'sponsor',storage:{min:2,max:8,instructions:''}};
  assert.throws(()=>f.server.cadastrarProdutoFarmacia({studyId:'P1',restricted:false,requestId:'material-no-use-0001',data:base}),/uso do material/);
  assert.throws(()=>f.server.cadastrarProdutoFarmacia({studyId:'P1',restricted:false,requestId:'material-bad-use-0001',data:{...base,materialUse:'gift'}}),/uso do material/);
  assert.throws(()=>f.server.cadastrarProdutoFarmacia({studyId:'P1',restricted:false,requestId:'medicine-use-00001',data:{...base,category:'medicine',name:'Outro',materialUse:'loan'}}),/uso do material/);
  f.server.cadastrarProdutoFarmacia({studyId:'P1',restricted:false,requestId:'material-loan-00001',data:{...base,materialUse:'loan'}});
  assert.equal(f.stock().products.find(p=>p.name==='Bag').materialUse,'loan');
});

test('guia dispensa medicamento e materiais do participante juntos; material não confere validade do período de uso',()=>{
  const f=fixture(),delivered=materialLot(f,'participant','entregue'),loan=materialLot(f,'loan','emprestada');
  // Validade dos materiais (01/11) é anterior ao último dia de uso (05/11): só o medicamento confere.
  const result=f.server.registrarDispensacaoFarmacia(guide(f,[[f.position,30],[delivered.id,1],[loan.id,1]]));
  assert.equal(result.ids.length,3);
  assert.equal(f.stock().positions.find(p=>p.id===loan.id).available,2);
  f.state.today='2026-11-02';
  assert.throws(()=>f.server.registrarDispensacaoFarmacia(guide(f,[[delivered.id,1]],{occurredOn:'2026-11-02',validThrough:'2026-11-05'},'guide-expired-0001')),/vencido/);
});

test('material consumido no centro e produto sem uso não entram no ciclo',()=>{
  const f=fixture(),site=materialLot(f,'site','centro');
  assert.throws(()=>f.server.registrarDispensacaoFarmacia(guide(f,[[site.id,1]])),/ciclo exige/);
});

test('material emprestado conferido volta ao disponível da posição e pode sair de novo; avariado é segregado',()=>{
  const f=fixture(),loan=materialLot(f,'loan','emprestada'),location={unitId:'UNIT-1',position:'Quarentena'};
  const [dispenseId]=f.server.registrarDispensacaoFarmacia(guide(f,[[loan.id,2]])).ids;
  const at=()=>f.stock().positions.find(p=>p.id===loan.id);
  assert.equal(at().available,1);assert.equal(at().physical,1);
  const back=f.payload({action:'return',positionId:loan.id,revision:loan.id,dispenseId,quantity:1,occurredOn:'2026-10-26',returnTo:'stock'},'loan-return-request-01');
  f.server.registrarCicloFarmacia(back);
  assert.equal(at().available,2);assert.equal(at().physical,2);
  assert.equal(f.stock().positions.filter(p=>p.returned).length,0);
  assert.equal(f.stock().movements.at(-1).data.locationRef,undefined);
  const writes=f.sheet().writes;
  assert.equal(f.server.registrarCicloFarmacia(back).repeated,true);assert.equal(f.sheet().writes,writes);
  // A outra unidade voltou avariada: segregada, como qualquer retorno.
  f.write({action:'return',positionId:loan.id,revision:loan.id,dispenseId,quantity:1,occurredOn:'2026-10-26',locationRef:location});
  assert.equal(f.stock().positions.filter(p=>p.returned).length,1);assert.equal(at().available,2);
  assert.throws(()=>f.write({action:'return',positionId:loan.id,revision:loan.id,dispenseId,quantity:1,occurredOn:'2026-10-26',returnTo:'stock'}),/excede/);
  // O que voltou ao estoque é emprestado de novo.
  assert.equal(f.server.registrarDispensacaoFarmacia(guide(f,[[loan.id,2]],{},'guide-request-0002')).ids.length,1);
  assert.equal(at().available,0);
});

test('volta ao estoque só vale para material emprestado e dentro da validade',()=>{
  const f=fixture(),delivered=materialLot(f,'participant','entregue'),loan=materialLot(f,'loan','emprestada'),location={unitId:'UNIT-1',position:'Quarentena'};
  const [medicineDispense,deliveredDispense,loanDispense]=f.server.registrarDispensacaoFarmacia(guide(f,[[f.position,30],[delivered.id,1],[loan.id,1]])).ids;
  assert.throws(()=>f.write({action:'return',dispenseId:medicineDispense,quantity:1,returnTo:'stock'}),/Só material emprestado/);
  assert.throws(()=>f.write({action:'return',positionId:delivered.id,revision:delivered.id,dispenseId:deliveredDispense,quantity:1,returnTo:'stock'}),/Só material emprestado/);
  assert.throws(()=>f.write({action:'return',positionId:loan.id,revision:loan.id,dispenseId:loanDispense,quantity:1,returnTo:'shelf'}),/destino/);
  f.write({action:'return',positionId:delivered.id,revision:delivered.id,dispenseId:deliveredDispense,quantity:1,locationRef:location});
  assert.equal(f.stock().positions.filter(p=>p.returned).length,1);
  // Vencido (validade 01/11) não volta ao disponível.
  f.state.today='2026-11-02';
  assert.throws(()=>f.write({action:'return',positionId:loan.id,revision:loan.id,dispenseId:loanDispense,quantity:1,occurredOn:'2026-11-02',returnTo:'stock'}),/vencido/);
});

test('medicamento dispensado e não administrado volta ao disponível, sem adesão e com referência opcional',()=>{
  const f=fixture(),at=()=>f.stock().positions.find(p=>p.id===f.position);
  const dispenseId=f.write({}).id;
  assert.equal(at().available,110);
  const back=f.payload({action:'return',dispenseId,quantity:10,returnTo:'stock',returnKind:'not_administered',reversalReference:' IRT-REV-1 '},'not-administered-request-01');
  f.server.registrarCicloFarmacia(back);
  assert.equal(at().available,120);assert.equal(at().physical,120);
  assert.equal(f.stock().positions.filter(p=>p.returned).length,0);
  const saved=f.stock().movements.at(-1).data;
  assert.equal(saved.returnKind,'not_administered');assert.equal(saved.reversalReference,'IRT-REV-1');assert.equal(saved.locationRef,undefined);
  const writes=f.sheet().writes;
  assert.equal(f.server.registrarCicloFarmacia(back).repeated,true);assert.equal(f.sheet().writes,writes);
  // Referência opcional; o restante volta ao estoque e o retorno do participante segue segregado.
  f.write({action:'return',dispenseId,quantity:5,returnTo:'stock',returnKind:'not_administered'});
  assert.equal(f.stock().movements.at(-1).data.reversalReference,undefined);
  f.write({action:'return',dispenseId,quantity:5,locationRef:{unitId:'UNIT-1',position:'Quarentena'}});
  assert.equal(at().available,125);assert.equal(f.stock().positions.filter(p=>p.returned).length,1);
  assert.throws(()=>f.write({action:'return',dispenseId,quantity:11,returnTo:'stock',returnKind:'not_administered'}),/excede/);
});

test('não administrado exige volta ao estoque, sem adesão, medicamento do estudo, sem excursão e dentro da validade',()=>{
  const f=fixture();
  const dispenseId=f.write({}).id;
  assert.throws(()=>f.write({action:'return',dispenseId,quantity:1,returnKind:'not_administered',locationRef:{unitId:'UNIT-1',position:'Quarentena'}}),/não administrado/);
  assert.throws(()=>f.write({action:'return',dispenseId,quantity:1,returnTo:'stock',returnKind:'unused'}),/não administrado/);
  assert.throws(()=>f.write({action:'return',dispenseId,quantity:1,returnTo:'stock',returnKind:'not_administered',adherence:{dailyDose:1,firstDose:'2026-10-26',lastDose:'2026-10-26',confirmedFixedDose:true}}),/sem avaliação de adesão/);
  // Sem o tipo, o medicamento do estudo continua sem voltar ao estoque.
  assert.throws(()=>f.write({action:'return',dispenseId,quantity:1,returnTo:'stock'}),/Só material emprestado ou medicamento não administrado/);
  const loan=materialLot(f,'loan','emprestada');
  const [loanDispense]=f.server.registrarDispensacaoFarmacia(guide(f,[[loan.id,1]])).ids;
  assert.throws(()=>f.write({action:'return',positionId:loan.id,revision:loan.id,dispenseId:loanDispense,quantity:1,returnTo:'stock',returnKind:'not_administered'}),/medicamento do estudo/);
  // Excursão na chegada do transporte para administração impede a volta ao estoque.
  const departureId=f.write({action:'transport_departure',dispenseId,quantity:5,departureTime:'10:00',origin:'Farmácia',destination:'Sala de infusão',operation:'administration',thermometer:'TERM-1',min:15,max:25,departureTemperature:21}).id;
  f.write({action:'transport_arrival',departureId,arrivalTime:'10:30',currentTemperature:22,minTemperature:14,maxTemperature:26,confirmed:true});
  assert.throws(()=>f.write({action:'return',dispenseId,quantity:1,returnTo:'stock',returnKind:'not_administered'}),/excursão/);
  f.write({action:'return',dispenseId,quantity:1,locationRef:{unitId:'UNIT-1',position:'Quarentena'}});
  // Transporte sem excursão não impede; vencido não volta.
  const clean=f.write({quantity:5,platformReference:'IRT-clean'}).id;
  const cleanDeparture=f.write({action:'transport_departure',dispenseId:clean,quantity:5,departureTime:'11:00',origin:'Farmácia',destination:'Sala de infusão',operation:'administration',thermometer:'TERM-1',min:15,max:25,departureTemperature:21}).id;
  f.write({action:'transport_arrival',departureId:cleanDeparture,arrivalTime:'11:20',currentTemperature:21,minTemperature:20,maxTemperature:22,confirmed:true});
  f.write({action:'return',dispenseId:clean,quantity:2,returnTo:'stock',returnKind:'not_administered'});
  f.state.today='2027-09-01';
  assert.throws(()=>f.write({action:'return',dispenseId:clean,quantity:1,occurredOn:'2027-09-01',returnTo:'stock',returnKind:'not_administered'}),/Medicamento vencido/);
});

test('material antigo sem uso: fora do ciclo até a correção, que exige o uso e depois o preserva',()=>{
  const f=fixture(),legacy=materialLot(f,undefined,'antiga',{materialUse:'site'});
  // Simula o cadastro anterior à chave: reescreve o registro do produto sem materialUse.
  const sheet=f.sheet(),row=sheet.rows.findIndex(r=>r[0]===legacy.product);
  const data=JSON.parse(sheet.rows[row][7]);delete data.materialUse;sheet.rows[row][7]=JSON.stringify(data);
  assert.equal(f.stock().products.find(p=>p.id===legacy.product).materialUse,undefined);
  assert.throws(()=>f.server.registrarDispensacaoFarmacia(guide(f,[[legacy.id,1]])),/ciclo exige/);
  const edit=(values,requestId,revision=legacy.product)=>f.server.alterarRegistroFarmacia({studyId:'P1',restricted:false,requestId,type:'PRODUCT_EDIT',data:{entityId:legacy.product,revision,reason:'Uso do material',data:{...data,...values}}});
  assert.throws(()=>edit({},'legacy-edit-request-01'),/uso do material/);
  const first=edit({materialUse:'loan'},'legacy-edit-request-02');
  // Correção seguinte sem a chave preserva o uso.
  edit({presentation:'1 mochila azul'},'legacy-edit-request-03',first.id);
  assert.equal(f.stock().products.find(p=>p.id===legacy.product).materialUse,'loan');
  assert.equal(f.server.registrarDispensacaoFarmacia(guide(f,[[legacy.id,1]])).ids.length,1);
});

// Material sem lote e sem validade: texto vazio no registro, nunca tratado como vencido.
function noLotMaterial(f,suffix,extra={}){
  const product=f.server.cadastrarProdutoFarmacia({studyId:'P1',restricted:false,requestId:'nolot-product-'+suffix,data:{category:'material',materialUse:'loan',name:'Bag '+suffix,presentation:'1 bag',unit:'unidade',control:'quantity',supplySource:'sponsor',storage:{min:2,max:8,instructions:''}}}).id;
  const id=f.server.registrarInventarioInicialFarmacia({studyId:'P1',restricted:false,requestId:'nolot-initial-'+suffix,data:{productId:product,lot:'',expiry:'',location:'Catálogo',locationRef:{unitId:'UNIT-1',position:'Gaveta 1'},kit:'',physical:2,blocked:0,countedOn:'2026-10-12',confirmed:true,note:'',...extra}}).id;
  return {product,id};
}

test('material sem lote e sem validade entra, nunca vence, é dispensado e volta ao estoque',()=>{
  const f=fixture(),bag=noLotMaterial(f,'semlote');
  const at=()=>f.stock().positions.find(p=>p.id===bag.id);
  assert.deepEqual([at().lot,at().expiry,at().expired],['','',false]);
  f.movement({positionId:bag.id,revision:bag.id,quantity:2});
  // Anos depois continua utilizável: sem validade não entra em comparação de datas.
  f.state.today='2035-01-10';
  assert.equal(at().expired,false);
  const [dispenseId]=f.server.registrarDispensacaoFarmacia(guide(f,[[bag.id,1]],{occurredOn:'2035-01-10',validThrough:'2035-02-10'})).ids;
  f.write({action:'return',positionId:bag.id,revision:bag.id,dispenseId,quantity:1,occurredOn:'2035-01-10',returnTo:'stock'});
  assert.equal(at().available,2);
});

test('sem lote / sem validade só vale para material',()=>{
  const f=fixture(),entry=data=>f.server.registrarInventarioInicialFarmacia({studyId:'P1',restricted:false,requestId:'medicine-nolot-'+(++f.state.uuid),data:{productId:f.product,lot:'L9',expiry:'2027-08-31',location:'Catálogo',locationRef:{unitId:'UNIT-1',position:'Quarentena'},kit:'',physical:1,blocked:0,countedOn:'2026-10-12',confirmed:true,note:'',...data}});
  assert.throws(()=>entry({lot:''}),/lote/);
  assert.throws(()=>entry({expiry:''}),/validade/);
  // Material com uma entrada sem lote não vira medicamento.
  const bag=noLotMaterial(f,'categoria');
  const edit=values=>f.server.alterarRegistroFarmacia({studyId:'P1',restricted:false,requestId:'nolot-edit-'+(++f.state.uuid),type:'PRODUCT_EDIT',data:{entityId:bag.product,revision:bag.product,reason:'Teste',data:{name:'Bag categoria',presentation:'1 bag',unit:'unidade',control:'quantity',supplySource:'sponsor',storage:{min:2,max:8,instructions:''},...values}}});
  assert.throws(()=>edit({category:'medicine'}),/não pode virar medicamento/);
});

test('correção do inventário apaga lote e validade fictícios de material, mas não de medicamento',()=>{
  const f=fixture(),bag=noLotMaterial(f,'correcao',{lot:'N/A',expiry:'2030-12-31'});
  const fix=(id,data)=>f.server.alterarRegistroFarmacia({studyId:'P1',restricted:false,requestId:'nolot-fix-request-'+(++f.state.uuid),type:'INITIAL_EDIT',data:{entityId:id,revision:f.stock().positions.find(p=>p.id===id).revision,reason:'Material sem lote',data}});
  fix(bag.id,{lot:'',expiry:'',note:''});
  const at=f.stock().positions.find(p=>p.id===bag.id);
  assert.deepEqual([at.lot,at.expiry],['','']);
  const medicine=f.server.registrarInventarioInicialFarmacia({studyId:'P1',restricted:false,requestId:'medicine-fix-entry-01',data:{productId:f.product,lot:'L7',expiry:'2027-08-31',location:'Catálogo',locationRef:{unitId:'UNIT-1',position:'Quarentena'},kit:'',physical:1,blocked:0,countedOn:'2026-10-12',confirmed:true,note:''}}).id;
  assert.throws(()=>fix(medicine,{lot:'',expiry:'',note:''}),/Só material/);
});

test('recebimento de material sem lote e sem validade entra aguardando avaliação, sem bloqueio por vencimento',()=>{
  const f=fixture(),material=f.server.cadastrarProdutoFarmacia({studyId:'P1',restricted:false,requestId:'nolot-receipt-product',data:{category:'material',materialUse:'participant',name:'Kit de coleta',presentation:'1 kit',unit:'unidade',control:'quantity',supplySource:'sponsor',storage:{min:15,max:25,instructions:''}}}).id;
  const id=f.server.registrarRecebimentoFarmacia({studyId:'P1',restricted:false,requestId:'nolot-receipt-0001',data:{productId:material,lot:'',expiry:'',location:'Catálogo',locationRef:{unitId:'UNIT-1',position:'Gaveta 1'},kit:'',physical:5,receivedOn:'2026-10-20',document:'Shipment 1',note:''}}).id;
  const at=f.stock().positions.find(p=>p.id===id);
  assert.deepEqual([at.lot,at.expiry,at.pending,at.blocked],['','',5,0]);
});

test('transferência parcial no ciclo: dispensação sai da parte levada; retorno dividido segue em quarentena; transporte bloqueia',()=>{
  const f=fixture(),stock=()=>f.stock().positions;
  const move=(position,data)=>f.movement({positionId:position.id,revision:position.revision,action:'transfer',location:'Catálogo',locationRef:{unitId:'UNIT-1',position:'Quarentena'},...data});
  f.write({quantity:10});
  move(stock()[0],{from:'available',quantity:40});
  let part=stock()[1];
  assert.equal(part.countedOn,'2026-10-12');
  assert.throws(()=>f.write({positionId:part.id,revision:part.revision,quantity:41}),/indisponível|excede|disponível/i);
  // A ordem das operações da origem vale também para a parte levada.
  assert.throws(()=>f.write({positionId:part.id,revision:part.revision,quantity:5,occurredOn:'2026-10-25'}),/última operação/);
  const dispensed=f.write({positionId:part.id,revision:part.revision,quantity:30});
  assert.equal(stock().map(item=>item.physical).join(),'90,10');
  f.write({action:'return',positionId:part.id,revision:stock()[1].revision,dispenseId:dispensed.id,quantity:6,locationRef:{unitId:'UNIT-1',position:'Quarentena'},location:'Catálogo',occurredOn:'2026-10-26'});
  const returned=stock()[2];
  assert.equal(returned.returned,true);
  move(returned,{from:'blocked',quantity:2,locationRef:{unitId:'UNIT-1',position:'Gaveta 1'}});
  const half=stock()[3];
  assert.equal(half.returned,true);assert.equal(half.origin,'return');assert.equal(half.dispenseId,dispensed.id);assert.equal(half.participantId,returned.participantId);
  assert.equal(half.blocked,2);assert.equal(stock()[2].physical,4);
  assert.throws(()=>f.movement({positionId:half.id,revision:half.revision,action:'release',from:'blocked',quantity:1}),/quarentena/);
  const origem=stock()[0];
  departure(f,{positionId:origem.id,revision:origem.revision,quantity:5});
  assert.throws(()=>move(stock()[0],{from:'available',quantity:5}),/transporte em andamento/);
  const kit=fixture({unit:'kit',control:'kit'});
  assert.throws(()=>kit.movement({action:'transfer',from:'available',quantity:1,location:'Catálogo',locationRef:{unitId:'UNIT-1',position:'Quarentena'}}),/registro inteiro/);
});
