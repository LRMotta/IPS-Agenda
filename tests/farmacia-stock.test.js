'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runFiles } = require('./helpers/load-app-script');
const { FakeSheet, FakeSpreadsheet } = require('./helpers/fake-spreadsheet');
const { fakeDocumentLock } = require('./helpers/fake-document-lock');

const STANDARD = 'farmacia-standard-0000000001', RESTRICTED = 'farmacia-restricted-00000001', MAIN = 'principal-00000000000000001';
function fixture(realLocations = false) {
  const users = new FakeSheet('Users', [
    ['Email', 'Nome', 'Perfil', 'Ativo', 'Aniversário (MM-DD)', 'Formação', 'Registro no Conselho Profissional', 'Pode solicitar exames', 'Acesso à Farmácia', 'Estudos da Farmácia (JSON)', 'Acesso ao estoque comum da Farmácia', 'Escopo dos estudos da Farmácia'],
    ['farm@example.invalid', 'Farmácia', 'readonly', 'Sim', '', '', '', 'Sim', 'manage', '[{"studyId":"P1","restricted":true}]', 'manage', 'todos']
  ]);
  const app = new FakeSpreadsheet({ Users:users, Projetos:new FakeSheet('Projetos', [['ID', 'Nome', 'Código'], ['P1', 'Estudo A', 'A'], ['P2', 'Estudo B', 'B']]) });
  app.getId = () => MAIN;
  const stores = { [STANDARD]:new FakeSpreadsheet({}), [RESTRICTED]:new FakeSpreadsheet({}) };
  const lock = fakeDocumentLock();
  const state = { config:'', opened:[], today:'2026-10-21', uuid:0 };
  const server = runFiles(['WebApp.gs', 'FarmaciaEstoque.gs', 'FarmaciaLocais.gs', 'FarmaciaLocationActions.gs', 'MedicamentosNotasFiscais.gs', 'FarmaciaCatalogActions.gs'], {
    LockService:lock.LockService,
    PropertiesService:{ getScriptProperties:() => ({ getProperty:() => state.config }) },
    SpreadsheetApp:{ openById:id => { state.opened.push(id); if (!stores[id]) throw new Error('Arquivo desconhecido'); return stores[id]; } },
    Utilities:{ getUuid:() => 'uuid-' + (++state.uuid) }
  });
  server.getCodexSpreadsheet_ = () => app;
  server.codexGetActiveUserEmail_ = () => 'farm@example.invalid';
  server.codexWriteAuditLog_ = () => {};
  server.farmaciaToday_ = () => state.today;
  if (!realLocations) server.farmaciaReadLocations_ = () => ({ configured:true, units:[{id:'UNIT-1',code:'Armário 1',positions:['Prateleira 1'],min:null,max:null,status:'active'}] });
  const product = (overrides = {}) => ({ studyId:'P1', restricted:false, requestId:'product-request-0001', ...overrides,
    data:{name:'Produto A',presentation:'Frasco de teste',category:'medicine',productCode:'',barcode:'',dosageForm:'',strength:'',route:'',unit:'frasco',control:'quantity',storage:{min:null,max:null,instructions:'Conferir condição de conservação'},supplySource:'site',...overrides.data} });
  const initial = (productId, overrides = {}) => ({ studyId:'P1', restricted:false, requestId:'initial-request-0001', data:{ productId, lot:'L1', expiry:'2027-01-31', location:'Armário 1 → Prateleira 1', locationRef:{unitId:'UNIT-1',position:'Prateleira 1'}, kit:'', physical:10, blocked:2, countedOn:'2026-10-21', confirmed:true, note:'Contagem física' }, ...overrides });
  const sheet = () => app.getSheetByName(server.farmaciaLedgerSheetName_('P1'));
  return { server, app, users, stores, state, lock:lock.state, product, initial, sheet };
}

const LOCATIONS = 'farmacia-locations-0000000001';

test('equipe consulta produtos gerais sem concessão de estoque e sem receber dados operacionais', () => {
  const f=fixture();
  f.server.cadastrarProdutoFarmacia(f.product());
  f.server.cadastrarProdutoFarmacia(f.product({restricted:true,data:{name:'Produto secreto'}}));
  // Payload operacional ilegível não impede consulta; gestores mantêm a unidade bloqueada.
  f.sheet().rows.push(['FIN-segredo','INITIAL',JSON.stringify('P1'),false,'estoque-secret',JSON.stringify('2026-10-23'),'autor','payload operacional']);
  assert.equal(f.server.getFarmaciaProdutos('P1',false).restrictedAllowed,true);
  assert.equal(f.server.getFarmaciaProdutos('P1',false).products[0].hasStockHistory,true);
  assert.equal(f.server.getFarmaciaProdutos('P1',true).products[0].name,'Produto secreto');
  f.users.rows[1][9]='[]';
  const writes=f.sheet().writes;
  const catalog=f.server.getFarmaciaProdutos('P1',false);
  assert.equal(catalog.products.length,1);
  assert.equal(catalog.products[0].name,'Produto A');
  assert.equal(catalog.farmaciaAccess,'manage');
  assert.equal(catalog.restrictedAllowed,false);
  assert.equal(JSON.stringify(catalog).includes('segredo'),false);
  assert.equal(Object.hasOwn(catalog.products[0],'author'),false);
  assert.equal(f.server.getFarmaciaEstudo('P1',true).restrictedAllowed,false);
  assert.equal(f.server.getFarmaciaBootstrap().productStudies.length,3);
  assert.throws(()=>f.server.getFarmaciaProdutos('P1',true),/não autorizado/);
  assert.throws(()=>f.server.getFarmaciaEstoque('P1',true),/não autorizado/);
  assert.throws(()=>f.server.getFarmaciaProdutos('inexistente',false),/indisponível/);
  assert.equal(f.server.getFarmaciaProdutos('P2',false).products.length,0);
  assert.equal(f.sheet().writes,writes);
  assert.equal(f.app.getSheetByName(f.server.farmaciaLedgerSheetName_('P2')),null);
  // Sem 'todos' na coluna L nada é acessível, independentemente das demais colunas.
  f.users.rows[1][11]='';
  // A consulta geral do catálogo continua somente leitura, sem dados operacionais nem classe restrita.
  const revoked=f.server.getFarmaciaProdutos('P1',false);
  assert.equal(revoked.farmaciaAccess,'read'); assert.equal(revoked.restrictedAllowed,false);
  assert.equal(revoked.products[0].hasStockHistory,false);
  assert.equal(JSON.stringify(revoked).includes('segredo'),false);
  assert.throws(()=>f.server.getFarmaciaProdutos('P1',true),/permissão/);
  assert.throws(()=>f.server.getFarmaciaEstoque('P1',false),/permissão/);
  assert.throws(()=>f.server.cadastrarProdutoFarmacia(f.product()),/permissão/);
  f.users.rows[1][11]='todos';
  f.users.rows[1][3]='Não';
  assert.throws(()=>f.server.getFarmaciaProdutos('P1',false),/inativo/);
});

test('cada projeto cria sua aba apenas na escrita e mantém classes e operações isoladas', () => {
  const f=fixture();
  f.users.rows[1][9]='[{"studyId":"P1","restricted":true},{"studyId":"P2","restricted":true}]';
  f.server.getFarmaciaEstoque('P1',false);
  f.server.getFarmaciaEstoque('P2',false);
  assert.equal(f.sheet(),null);
  assert.equal(f.app.getSheetByName(f.server.farmaciaLedgerSheetName_('P2')),null);
  f.server.cadastrarProdutoFarmacia(f.product());
  f.server.cadastrarProdutoFarmacia(f.product({studyId:'P2',data:{name:'Outro projeto'}}));
  f.server.cadastrarProdutoFarmacia(f.product({restricted:true,data:{name:'Restrito'}}));
  assert.equal(f.server.getFarmaciaEstoque('P1',false).products[0].name,'Produto A');
  assert.equal(f.server.getFarmaciaEstoque('P2',false).products[0].name,'Outro projeto');
  assert.equal(f.server.getFarmaciaEstoque('P1',true).products[0].name,'Restrito');
  assert.equal(f.sheet().rows.length,3);
  assert.equal(f.app.getSheetByName(f.server.farmaciaLedgerSheetName_('P2')).rows.length,2);
  f.app.getSheetByName('Projetos').rows[1][1]='Nome alterado';
  assert.equal(f.server.getFarmaciaEstoque('P1',false).products.length,1);
  assert.notEqual(f.server.farmaciaLedgerSheetName_('@IPS_COMMON'),f.server.farmaciaLedgerSheetName_('IPS_COMMON'));
  assert.deepEqual(f.state.opened,[]);
});

test('nomes de aba aceitam IDs longos e caracteres especiais sem colidir com IDs simples', () => {
  const f=fixture();
  f.server.Utilities.DigestAlgorithm={SHA_256:'sha256'};
  f.server.Utilities.Charset={UTF_8:'utf8'};
  f.server.Utilities.computeDigest=(algorithm,value)=>Array.from(require('node:crypto').createHash(algorithm).update(value).digest());
  const first=f.server.farmaciaLedgerSheetName_('Projeto/1');
  assert.equal(first,f.server.farmaciaLedgerSheetName_('Projeto/1'));
  assert.notEqual(first,f.server.farmaciaLedgerSheetName_('Projeto:1'));
  assert.notEqual(f.server.farmaciaLedgerSheetName_('P1'),f.server.farmaciaLedgerSheetName_('p1'));
  assert.notEqual(first,f.server.farmaciaLedgerSheetName_(first.replace('Farmacia_','')));
  assert.ok(f.server.farmaciaLedgerSheetName_('x'.repeat(120)).length<=100);
  assert.doesNotMatch(first,/[\[\]*?:/\\]/);
});
test('farmacêutico user acessa o Geral e estudos não restritos, mas não informações restritas sem concessão', () => {
  const f=fixture();
  f.users.rows[1][2]='user';
  f.users.rows[1][9]='[]';
  assert.equal(f.server.getFarmaciaBootstrap().studies[0].id,'P1');
  assert.equal(f.server.getFarmaciaEstudo('P1').restrictedAllowed,false);
  assert.equal(f.server.getFarmaciaEstoque('P1',false).farmaciaAccess,'manage');
  assert.equal(f.server.getFarmaciaEstoque('P2',false).farmaciaAccess,'manage');
  assert.equal(f.server.getFarmaciaEstoque('@IPS_COMMON',false).farmaciaAccess,'manage');
  assert.deepEqual(f.state.opened,[]);
  assert.throws(()=>f.server.getFarmaciaEstoque('P1',true),/não autorizado/);
  // Entradas restricted:false em J são ignoradas; só restricted:true concede a classe restrita.
  f.users.rows[1][9]='[{"studyId":"P1","restricted":false}]';
  assert.throws(()=>f.server.getFarmaciaEstoque('P1',true),/não autorizado/);
  f.users.rows[1][9]='[{"studyId":"P1","restricted":true}]';
  assert.equal(f.server.getFarmaciaEstoque('P1',true).farmaciaAccess,'manage');
  assert.throws(()=>f.server.getFarmaciaEstoque('P2',true),/não autorizado/);
  // Sem 'todos' na coluna L, nem I/J/K concedem acesso.
  f.users.rows[1][11]='';
  assert.throws(()=>f.server.getFarmaciaEstudo('P1'),/permissão/);
  assert.throws(()=>f.server.getFarmaciaEstoque('P1',true),/permissão/);
  assert.throws(()=>f.server.getFarmaciaEstoque('@IPS_COMMON',false),/permissão/);
  assert.equal(f.users.writes,0);
});

function locationFixture() {
  const f = fixture(true);
  f.users.rows[1][2]='user';
  f.stores[LOCATIONS] = new FakeSpreadsheet({});
  f.location = (overrides = {}) => ({requestId:'location-request-0001',data:{code:'IPS AF-01',type:'cabinet',model:'Armário',room:'Farmácia',
    min:15,max:30,source:'Qualificação fictícia',version:'1',sensor:'SENSOR-01',status:'active',positions:['Prateleira 1','Prateleira 2']},...overrides});
  f.catalogSheet = () => f.app.getSheetByName(f.server.FARMACIA_LOCATIONS_SHEET_);
  f.inventory = id => {const request=f.initial(id); request.data.location='Catálogo'; request.data.locationRef={unitId:f.unitId,position:'Prateleira 1'}; return request;};
  return f;
}

test('catálogo usa o app sem configurar arquivos e leituras não criam schema', () => {
  const f = locationFixture();
  assert.equal(f.server.getFarmaciaEstoque('P1',false).storageUnits.length,0);
  assert.equal(f.catalogSheet(),null);
  assert.equal(f.server.farmaciaReadLocations_().configured,true);
  assert.deepEqual(f.state.opened,[]);
  assert.equal(f.users.writes,0);
});

test('primeiro equipamento cria aba e cabeçalhos no app, preserva outras abas e recarrega sem duplicar', () => {
  const f=locationFixture();
  f.state.config='';
  const users=JSON.stringify(f.users.rows), projects=JSON.stringify(f.app.getSheetByName('Projetos').rows);
  const name=f.server.FARMACIA_LOCATIONS_SHEET_;
  assert.equal(f.server.farmaciaReadLocations_().configured,true);
  assert.equal(f.app.getSheetByName(name),null);
  const invalid=f.location(); invalid.data.positions=[];
  assert.throws(()=>f.server.cadastrarLocalFarmacia(invalid),/posições/);
  assert.equal(f.app.getSheetByName(name),null);
  const request=f.location(), created=f.server.cadastrarLocalFarmacia(request);
  const sheet=f.app.getSheetByName(name);
  assert.deepEqual(Array.from(sheet.rows[0]),Array.from(f.server.FARMACIA_LOCATIONS_HEADERS_));
  const writes=sheet.writes;
  assert.equal(f.server.cadastrarLocalFarmacia(request).repeated,true);
  assert.equal(sheet.writes,writes);
  const units=f.server.farmaciaReadLocations_().units;
  assert.equal(units.length,1); assert.equal(units[0].id,created.id); assert.equal(units[0].code,request.data.code);
  assert.equal(JSON.stringify(f.users.rows),users);
  assert.equal(JSON.stringify(f.app.getSheetByName('Projetos').rows),projects);
  assert.equal(f.catalogSheet(),sheet);
  assert.deepEqual(f.state.opened,[]);
});

test('admin e user cadastram catálogo sem concessão de estoque; readonly não grava e lock revalida perfil', () => {
  for(const role of ['admin','user']) {
    const allowed=locationFixture();
    allowed.users.rows[1][2]=role; allowed.users.rows[1][9]='[]'; allowed.users.rows[1][11]='';
    assert.equal(allowed.server.getFarmaciaCatalogo().locationsCanManage,true);
    assert.equal(allowed.server.cadastrarLocalFarmacia(allowed.location()).ok,true);
    assert.throws(()=>allowed.server.getFarmaciaEstoque('P1',false),/permissão/);
  }
  const f=locationFixture();
  f.users.rows[1][2]='readonly';
  assert.equal(f.server.getFarmaciaCatalogo().locationsCanManage,false);
  f.state.opened=[];
  assert.throws(()=>f.server.cadastrarLocalFarmacia(f.location()),/somente leitura/);
  assert.deepEqual(f.state.opened,[]);
  f.users.rows[1][2]='user';
  f.lock.onAcquire=()=>{f.users.rows[1][2]='readonly';};
  assert.throws(()=>f.server.cadastrarLocalFarmacia(f.location()),/somente leitura/);
  assert.equal(f.catalogSheet(),null);
  f.users.rows[1][2]='user';
  f.lock.onAcquire=()=>{f.users.rows[1][3]='Não';};
  f.state.opened=[];
  assert.throws(()=>f.server.cadastrarLocalFarmacia(f.location()),/inativo/);
  assert.deepEqual(f.state.opened,[]);
  assert.equal(f.catalogSheet(),null);
  assert.throws(()=>f.server.codexNormalizeFarmaciaStudies_([{studyId:'@IPS_LOCATIONS',restricted:false}]),/inválida/);
});

test('catálogo no app mantém ACL e recusa schema alheio sem sobrescrever dados', () => {
  const f=locationFixture();
  f.state.config='';
  f.users.rows[1][2]='readonly';
  assert.throws(()=>f.server.cadastrarLocalFarmacia(f.location()),/somente leitura/);
  const name=f.server.FARMACIA_LOCATIONS_SHEET_;
  assert.equal(f.app.getSheetByName(name),null);
  f.users.rows[1][2]='user';
  const sheet=f.app.insertSheet(name);
  sheet.getRange(1,1,1,2).setValues([['Dados antigos','Preservar']]);
  const before=JSON.stringify(sheet.rows), writes=sheet.writes;
  assert.throws(()=>f.server.cadastrarLocalFarmacia(f.location()),/Estrutura.*divergente/);
  assert.equal(sheet.writes,writes);
  assert.equal(JSON.stringify(sheet.rows),before);
});

test('catálogo pode ser consultado sem projeto ou estoque autorizado e não expõe produtos/saldos', () => {
  const f=locationFixture();
  f.server.cadastrarLocalFarmacia(f.location());
  f.users.rows[1][9]='[]'; f.users.rows[1][8]='none'; f.users.rows[1][10]='none'; f.users.rows[1][2]='readonly';
  f.state.opened=[];
  const result=f.server.getFarmaciaCatalogo();
  assert.equal(result.storageUnits.length,1); assert.equal(result.locationsCanManage,false);
  assert.deepEqual(Object.keys(result).sort(),['locationsCanManage','locationsConfigured','storageUnits']);
  assert.deepEqual(f.state.opened,[]);
  f.users.rows[1][10]='none'; f.users.rows[1][8]='read';
  assert.equal(f.server.getFarmaciaCatalogo().storageUnits.length,1);
  f.users.rows[1][3]='Não'; f.state.opened=[];
  assert.throws(()=>f.server.getFarmaciaCatalogo(),/inativo/);
  assert.deepEqual(f.state.opened,[]);
});

test('equipamento tem código único e posições estáveis; cadastro e situação são idempotentes e auditados', () => {
  const f=locationFixture(),created=f.server.cadastrarLocalFarmacia(f.location()); f.unitId=created.id;
  const writes=f.catalogSheet().writes;
  assert.equal(f.server.cadastrarLocalFarmacia(f.location()).id,created.id);
  assert.equal(f.catalogSheet().writes,writes);
  assert.throws(()=>f.server.cadastrarLocalFarmacia(f.location({requestId:'location-request-0002'})),/já cadastrado/);
  const update={requestId:'status-request-0001',data:{unitId:created.id,revision:1,status:'maintenance',reason:'Manutenção fictícia'}};
  const status=f.server.atualizarSituacaoLocalFarmacia(update);
  assert.equal(f.server.atualizarSituacaoLocalFarmacia(update).id,status.id);
  const unit=f.server.getFarmaciaEstoque('P1',false).storageUnits[0];
  assert.equal(unit.status,'maintenance'); assert.equal(unit.revision,2);
  assert.equal(unit.author,'farm@example.invalid'); assert.ok(unit.registeredAt);
  assert.throws(()=>f.server.atualizarSituacaoLocalFarmacia({...update,requestId:'status-request-0002'}),/equipamento mudou/);
  assert.throws(()=>f.server.atualizarSituacaoLocalFarmacia({...update,data:{...update.data,status:'active'}}),/outros dados/);
  assert.equal(f.catalogSheet().writes,writes+1);
});

test('posições e temperaturas inválidas são rejeitadas antes da primeira escrita; faixas não são inferidas', () => {
  for(const changes of [{min:30,max:15},{min:null,max:8},{min:NaN},{max:Infinity},{min:'2'}, {positions:[]},
    {positions:['A','a']},{positions:[' A ','A']},{status:'unknown'}]) {
    const f=locationFixture(),payload=f.location();
    assert.throws(()=>f.server.cadastrarLocalFarmacia({...payload,data:{...payload.data,...changes}}));
    assert.equal(f.catalogSheet(),null);
  }
  const f=locationFixture(),payload=f.location();
  f.server.cadastrarLocalFarmacia({...payload,data:{...payload.data,min:null,max:null,model:'phcbi MPR-721R-PA'}});
  const unit=f.server.getFarmaciaEstoque('P1',false).storageUnits[0];
  assert.equal(unit.min,null); assert.equal(unit.max,null);
});

test('equipamento é cadastrado sem referência documental ou versão, com retentativa idempotente', () => {
  const f=locationFixture(), payload=f.location();
  delete payload.data.source;
  delete payload.data.version;
  const created=f.server.cadastrarLocalFarmacia(payload);
  const writes=f.catalogSheet().writes;
  const unit=f.server.getFarmaciaCatalogo().storageUnits[0];
  assert.equal(unit.id,created.id);
  assert.equal(unit.min,15);
  assert.equal(unit.max,30);
  assert.equal(Object.hasOwn(unit,'source'),false);
  assert.equal(Object.hasOwn(unit,'version'),false);
  assert.equal(f.server.cadastrarLocalFarmacia(payload).repeated,true);
  assert.equal(f.catalogSheet().writes,writes);
});

test('inventário exige referências válidas, deriva rótulo no servidor e compara faixas sem alterar saldos', () => {
  const f=locationFixture(); f.unitId=f.server.cadastrarLocalFarmacia(f.location()).id;
  const storage={min:15,max:25,instructions:'Proteger da luz'};
  const product=f.server.cadastrarProdutoFarmacia(f.product({data:{...f.product().data,storage}})).id;
  const request=f.inventory(product);
  const missing={...request,data:{...request.data}}; delete missing.data.locationRef;
  assert.throws(()=>f.server.registrarInventarioInicialFarmacia(missing),/equipamento e uma posição/);
  for(const locationRef of [{unitId:'OUTRO',position:'Prateleira 1'},{unitId:f.unitId,position:'INEXISTENTE'}]) {
    assert.throws(()=>f.server.registrarInventarioInicialFarmacia({...request,data:{...request.data,locationRef}}),/equipamento e uma posição/);
  }
  f.server.registrarInventarioInicialFarmacia(request);
  assert.equal(f.server.registrarInventarioInicialFarmacia(request).repeated,true);
  const stock=f.server.getFarmaciaEstoque('P1',false),position=stock.positions[0];
  assert.equal(position.location,'IPS AF-01 → Prateleira 1'); assert.equal(position.storageCheck.status,'incompatible');
  assert.equal(position.physical,10); assert.equal(position.available,8); assert.equal(position.blocked,2);
  f.server.atualizarSituacaoLocalFarmacia({requestId:'status-request-0001',data:{unitId:f.unitId,revision:1,status:'unavailable',reason:'Revisão'}});
  const after=f.server.getFarmaciaEstoque('P1',false).positions[0];
  assert.equal(after.storageCheck.status,'unavailable'); assert.equal(after.available,8);
});

test('conservação valida faixas e instruções sem referência documental', () => {
  const f=locationFixture(); f.unitId=f.server.cadastrarLocalFarmacia(f.location()).id;
  const storage={min:15,max:30,instructions:'Não congelar'};
  for(const changes of [{min:null},{min:31},{min:'15'}]) {
    assert.throws(()=>f.server.cadastrarProdutoFarmacia(f.product({data:{...f.product().data,storage:{...storage,...changes}}})));
    assert.equal(f.sheet(),null);
  }
  assert.throws(()=>f.server.cadastrarProdutoFarmacia(f.product({data:{...f.product().data,name:'Produto sem faixa',storage:{min:null,max:null,instructions:''}}})),/instruções de conservação/);
  // Material sem faixa nem instruções (bolsa do participante) é aceito e fica compatível no armário; virar medicamento volta a exigir.
  const g=locationFixture(); g.unitId=g.server.cadastrarLocalFarmacia(g.location()).id;
  const bolsa={...g.product().data,category:'material',materialUse:'participant',name:'Bolsa preta',storage:{min:null,max:null,instructions:''}};
  const bolsaId=g.server.cadastrarProdutoFarmacia(g.product({data:bolsa})).id;
  g.server.registrarInventarioInicialFarmacia(g.inventory(bolsaId));
  const estoque=g.server.getFarmaciaEstoque('P1',false);
  assert.equal(estoque.products[0].storage.instructions,'');
  assert.equal(estoque.positions[0].storageCheck.status,'compatible');
  const semUso={...bolsa}; delete semUso.materialUse;
  assert.throws(()=>g.server.alterarRegistroFarmacia({studyId:'P1',restricted:false,requestId:'bolsa-edit-request-0001',type:'PRODUCT_EDIT',
    data:{entityId:bolsaId,revision:bolsaId,reason:'Teste',data:{...semUso,category:'medicine'}}}),/faixa de temperatura ou as instruções de conservação/);
  const id=f.server.cadastrarProdutoFarmacia(f.product({data:{...f.product().data,storage:{...storage,instructions:''}}})).id;
  f.server.registrarInventarioInicialFarmacia(f.inventory(id));
  const writes=f.sheet().writes;
  assert.equal(f.server.getFarmaciaEstoque('P1',false).positions[0].storageCheck.status,'compatible');
  assert.equal(f.sheet().writes,writes);
  assert.equal(f.server.farmaciaStorageCheck_({}, {locationRef:{unitId:f.unitId,position:'Prateleira 1'}},f.server.getFarmaciaEstoque('P1',false).storageUnits).status,'pending');
  // Material sem faixa (bolsa, coletor) não pede conferência; medicamento sem faixa e material com faixa continuam pendentes.
  const ref={locationRef:{unitId:f.unitId,position:'Prateleira 1'}},semFaixa={min:null,max:null,instructions:'Temperatura ambiente'};
  const units=f.server.getFarmaciaEstoque('P1',false).storageUnits.map(unit=>({...unit,min:null,max:null}));
  assert.equal(f.server.farmaciaStorageCheck_({category:'material',storage:semFaixa},ref,units).status,'compatible');
  assert.equal(f.server.farmaciaStorageCheck_({category:'medicine',storage:semFaixa},ref,units).status,'pending');
  assert.equal(f.server.farmaciaStorageCheck_({category:'material',storage:storage},ref,units).status,'pending');
  // A mensagem aponta o lado sem faixa: produto com faixa em armário sem faixa fala do equipamento.
  assert.match(f.server.farmaciaStorageCheck_({category:'material',storage:storage},ref,units).message,/não definida no equipamento/);
  assert.match(f.server.farmaciaStorageCheck_({category:'medicine',storage:semFaixa},ref,units).message,/não definida no produto/);
  assert.equal(f.server.farmaciaStorageCheck_({category:'material',storage:semFaixa},ref,units.map(unit=>({...unit,status:'maintenance'}))).status,'unavailable');
});

test('localizações históricas continuam legíveis, sem migração ou recontagem equivalente', () => {
  const f=locationFixture(); f.unitId=f.server.cadastrarLocalFarmacia(f.location()).id;
  const id=f.server.cadastrarProdutoFarmacia(f.product()).id,request=f.inventory(id);
  f.server.registrarInventarioInicialFarmacia(request);
  const historical=JSON.parse(f.sheet().rows[2][7]); delete historical.locationRef;
  f.sheet().rows[2][7]=JSON.stringify(historical);
  const before=JSON.stringify(f.sheet().rows),writes=f.sheet().writes;
  const position=f.server.getFarmaciaEstoque('P1',false).positions[0];
  assert.equal(position.location,'IPS AF-01 → Prateleira 1'); assert.equal(position.storageCheck.status,'pending');
  assert.equal(JSON.stringify(f.sheet().rows),before); assert.equal(f.sheet().writes,writes);
  assert.throws(()=>f.server.registrarInventarioInicialFarmacia({...request,requestId:'another-initial-request'}),/já possui/);
});

test('catálogo não revela ocupação restrita e registros corrompidos impedem leitura/escrita', () => {
  const f=locationFixture(); f.unitId=f.server.cadastrarLocalFarmacia(f.location()).id;
  const id=f.server.cadastrarProdutoFarmacia(f.product({restricted:true,data:{...f.product().data,name:'SEGREDO RESTRITO'}})).id;
  const payload=f.inventory(id); payload.restricted=true;
  f.server.registrarInventarioInicialFarmacia(payload);
  f.users.rows[1][9]='[{"studyId":"P1","restricted":false}]'; f.users.rows[1][10]='none';
  const standard=f.server.getFarmaciaEstoque('P1',false);
  assert.doesNotMatch(JSON.stringify(standard),/SEGREDO RESTRITO/);
  assert.equal(standard.locationsCanManage,true); assert.equal(standard.positions.length,0);
  f.catalogSheet().rows[1][5]='{}';
  assert.throws(()=>f.server.getFarmaciaEstoque('P1',false),/catálogo de locais inconsistentes/);
  f.users.rows[1][10]='manage';
  const writes=f.catalogSheet().writes;
  assert.throws(()=>f.server.cadastrarLocalFarmacia(f.location({requestId:'new-location-request'})),/catálogo de locais inconsistentes/);
  assert.equal(f.catalogSheet().writes,writes);
});

test('sondas individuais têm série/número interno exclusivos, equipamento válido e calibração documentada', () => {
  const f=locationFixture(); f.unitId=f.server.cadastrarLocalFarmacia(f.location()).id;
  const probe=(code,serial)=>({requestId:'probe-request-'+code,data:{unitId:f.unitId,code,serial,model:'Modelo fictício',point:'Ponto '+code,
    calibration:{status:'current',calibratedOn:'2026-10-01',validUntil:'2026-10-31',certificate:'CERT-FICTICIO',note:''}}});
  const first=probe('S01','SERIE-01'),second=probe('S02','SERIE-02');
  const id=f.server.cadastrarSondaFarmacia(first).id;
  assert.equal(f.server.cadastrarSondaFarmacia(first).id,id);
  f.server.cadastrarSondaFarmacia(second);
  assert.equal(f.server.getFarmaciaEstoque('P1',false).storageUnits[0].probes.length,2);
  assert.throws(()=>f.server.cadastrarSondaFarmacia({...first,requestId:'probe-duplicate-0001'}),/já cadastrado/);
  assert.throws(()=>f.server.cadastrarSondaFarmacia({...second,requestId:'probe-duplicate-0002',data:{...second.data,code:'S03',serial:'serie-01'}}),/já cadastrado/);
  assert.throws(()=>f.server.cadastrarSondaFarmacia({...first,requestId:'probe-unknown-unit-0001',data:{...first.data,unitId:'OUTRO'}}),/não encontrado/);
  const writes=f.catalogSheet().writes;
  f.users.rows[1][2]='readonly';
  assert.throws(()=>f.server.cadastrarSondaFarmacia(probe('S03','SERIE-03')),/somente leitura/);
  assert.equal(f.catalogSheet().writes,writes);
});

test('calibração vence sem escrita nem prazo presumido; atualização preserva histórico e revisão concorrente', () => {
  const f=locationFixture(); f.unitId=f.server.cadastrarLocalFarmacia(f.location()).id;
  const calibration={status:'current',calibratedOn:'2026-10-01',validUntil:'2026-10-21',certificate:'CERT-01',note:''};
  const payload={requestId:'probe-request-0001',data:{unitId:f.unitId,code:'S01',serial:'SERIE-01',model:'Modelo fictício',point:'Superior',calibration}};
  for(const changes of [{calibratedOn:''},{validUntil:''},{certificate:''},{calibratedOn:'2026-10-22'},{validUntil:'2026-09-30'}]) {
    assert.throws(()=>f.server.cadastrarSondaFarmacia({...payload,data:{...payload.data,calibration:{...calibration,...changes}}}));
  }
  const id=f.server.cadastrarSondaFarmacia(payload).id;
  assert.equal(f.server.getFarmaciaEstoque('P1',false).storageUnits[0].probes[0].calibrationStatus,'current');
  const writes=f.catalogSheet().writes;
  f.state.today='2026-10-22';
  assert.equal(f.server.getFarmaciaEstoque('P1',false).storageUnits[0].probes[0].calibrationStatus,'expired');
  assert.equal(f.catalogSheet().writes,writes);
  const update={requestId:'calibration-request-0001',data:{unitId:f.unitId,probeId:id,revision:1,
    calibration:{status:'current',calibratedOn:'2026-10-22',validUntil:'2027-02-15',certificate:'CERT-02',note:'Nova calibração'}}};
  f.server.atualizarCalibracaoSondaFarmacia(update);
  assert.equal(f.server.atualizarCalibracaoSondaFarmacia(update).repeated,true);
  assert.equal(f.catalogSheet().writes,writes+1);
  assert.throws(()=>f.server.atualizarCalibracaoSondaFarmacia({...update,requestId:'calibration-request-0002'}),/sonda mudou/);
  const probe=f.server.getFarmaciaEstoque('P1',false).storageUnits[0].probes[0];
  assert.equal(probe.revision,2); assert.equal(probe.calibrationStatus,'current'); assert.equal(probe.calibration.certificate,'CERT-02');
  assert.equal(JSON.parse(f.catalogSheet().rows[2][5]).calibration.certificate,'CERT-01');
});

test('produto novo exige conservação no servidor, mas registros antigos e replay histórico são preservados', () => {
  const f=fixture(); const request=f.product(); delete request.data.storage;
  assert.throws(()=>f.server.cadastrarProdutoFarmacia(request),/conservação/);
  const id=f.server.cadastrarProdutoFarmacia(f.product()).id;
  const old=JSON.parse(f.sheet().rows[1][7]); delete old.storage;
  f.sheet().rows[1][7]=JSON.stringify(old);
  assert.equal(f.server.getFarmaciaEstoque('P1',false).products[0].storage,undefined);
  assert.equal(f.server.cadastrarProdutoFarmacia(request).id,id);
});

test('estoque comum persiste no arquivo principal sem misturar posições e exige o escopo todos', () => {
  const f = fixture();
  const studyProduct = f.server.cadastrarProdutoFarmacia(f.product()).id;
  f.server.registrarInventarioInicialFarmacia(f.initial(studyProduct));
  const payload = f.product({studyId:'@IPS_COMMON'});
  const productId = f.server.cadastrarProdutoFarmacia(payload).id;
  f.server.registrarInventarioInicialFarmacia(f.initial(productId,{studyId:'@IPS_COMMON'}));
  assert.equal(f.server.cadastrarProdutoFarmacia(payload).id, productId);
  assert.notEqual(studyProduct, productId);
  assert.equal(f.server.getFarmaciaEstoque('@IPS_COMMON',false).positions[0].productId,productId);
  assert.equal(f.server.getFarmaciaEstoque('P1',false).positions[0].productId,studyProduct);
  f.users.rows[1][9] = '[]';
  assert.equal(f.server.getFarmaciaEstoque('@IPS_COMMON',false).farmaciaAccess,'manage');
  assert.equal(f.server.getFarmaciaEstoque('P1',false).farmaciaAccess,'manage');
  assert.throws(() => f.server.getFarmaciaEstoque('P1',true), /não autorizado/);
  assert.throws(() => f.server.getFarmaciaEstoque('@IPS_COMMON',true), /não possui classe restrita/);
  assert.throws(() => f.server.registrarInventarioInicialFarmacia(f.initial(studyProduct,{studyId:'@IPS_COMMON',requestId:'foreign-product-request'})), /Produto não encontrado/);
  // Sem 'todos' em L, nem as colunas I/K em 'manage' concedem o estoque comum ou os estudos.
  f.users.rows[1][11] = '';
  assert.throws(() => f.server.getFarmaciaEstoque('@IPS_COMMON',false), /permissão/);
  assert.throws(() => f.server.getFarmaciaEstoque('P1',false), /permissão/);
  assert.throws(() => f.server.cadastrarProdutoFarmacia(f.product({studyId:'@IPS_COMMON',requestId:'new-common-product'})), /permissão/);
});

test('estoque comum sem configuração usa a mesma base e mantém autorização própria', () => {
  const f = fixture();
  assert.equal(f.server.getFarmaciaEstoque('@IPS_COMMON',false).configured,true);
  assert.equal(f.sheet(),null);
  const created=f.server.cadastrarProdutoFarmacia(f.product({studyId:'@IPS_COMMON'}));
  assert.equal(f.server.getFarmaciaEstoque('@IPS_COMMON',false).products[0].id,created.id);
  assert.equal(f.server.getFarmaciaEstoque('P1',false).products.length,0);
  assert.deepEqual(f.state.opened,[]);
});

test('catálogo enxuto da tela Produtos traz mínimo e aquisição sob demanda do Geral', () => {
  // A correção pela tela Produtos parte deste catálogo: sem os campos, o formulário abre vazio e salvar apaga o mínimo.
  const f = fixture();
  const minimo=f.server.cadastrarProdutoFarmacia(f.product({studyId:'@IPS_COMMON',requestId:'common-minimum-0001',data:{minimumStock:30}})).id;
  const demanda=f.server.cadastrarProdutoFarmacia(f.product({studyId:'@IPS_COMMON',requestId:'common-demand-00001',data:{name:'Hialuronidase',onDemand:true}})).id;
  const products=f.server.getFarmaciaProdutos('@IPS_COMMON',false).products;
  assert.equal(products.find(p=>p.id===minimo).minimumStock,30);
  assert.equal(products.find(p=>p.id===demanda).onDemand,true);
});

test('revogação do estoque comum ao adquirir lock impede gravação e acesso a arquivos', () => {
  const f = fixture();
  f.lock.onAcquire = () => { f.users.rows[1][11] = ''; };
  assert.throws(() => f.server.cadastrarProdutoFarmacia(f.product({studyId:'@IPS_COMMON'})), /permissão/);
  assert.deepEqual(f.state.opened,[]);
});

test('sem configuração, mapa vazio e versão 2 usam principal sem criar schema na leitura', () => {
  for(const config of ['',JSON.stringify({version:1,studies:[]}),JSON.stringify({version:2,spreadsheetId:MAIN})]) {
    const f=fixture(); f.state.config=config;
    const result=f.server.getFarmaciaEstoque('P1',false);
    assert.equal(result.configured,true);
    assert.equal(result.products.length,0);
    assert.equal(f.sheet(),null);
    assert.equal(f.users.writes,0);
    assert.deepEqual(f.state.opened,[]);
    assert.equal(f.server.cadastrarProdutoFarmacia(f.product()).ok,true);
    assert.ok(f.sheet());
  }
});

test('mapa legado não bloqueia instalação nova nem abre arquivos externos', () => {
  for(const config of [
    {version:1,studies:[{studyId:'P1',standard:STANDARD,restricted:RESTRICTED}]},
    {version:1,studies:[],common:STANDARD},
    {version:1,studies:[],locations:LOCATIONS}
  ]) {
    const f=fixture(); f.state.config=JSON.stringify(config);
    assert.equal(f.server.getFarmaciaEstoque('P1',false).products.length,0);
    assert.equal(f.sheet(),null);
    assert.equal(f.server.cadastrarProdutoFarmacia(f.product()).ok,true);
    assert.ok(f.sheet());
    assert.deepEqual(f.state.opened,[]);
  }
});

test('cadastro e contagem exigem Farmacêutico (todos) e concessão restrita; Admin não substitui e lock revalida', () => {
  const f = fixture();
  // Colunas I/K sozinhas não concedem nada: sem 'todos' em L o cadastro é negado.
  f.users.rows[1][11] = '';
  assert.throws(() => f.server.cadastrarProdutoFarmacia(f.product()), /permissão/);
  f.users.rows[1][2] = 'admin';
  assert.throws(() => f.server.cadastrarProdutoFarmacia(f.product()), /permissão/);
  f.users.rows[1][11] = 'todos';
  f.users.rows[1][9] = '[]';
  assert.throws(() => f.server.getFarmaciaEstoque('P1', true), /não autorizado/);
  assert.equal(f.server.getFarmaciaEstoque('P2', false).farmaciaAccess, 'manage');
  assert.throws(() => f.server.getFarmaciaEstoque('inexistente', false), /indisponível/);
  assert.throws(() => f.server.getFarmaciaEstoque('P1', 'false'), /classe/);
  f.lock.onAcquire = () => { f.users.rows[1][3] = 'Não'; };
  assert.throws(() => f.server.cadastrarProdutoFarmacia(f.product()), /inativo/);
  assert.equal(f.sheet(), null);
  assert.equal(f.lock.held, false);
});

test('saldo inicial tem autoria/data, totais corretos e retentativas não duplicam produto nem posição', () => {
  const f = fixture();
  const created = f.server.cadastrarProdutoFarmacia(f.product());
  const writes = f.sheet().writes;
  assert.equal(f.server.cadastrarProdutoFarmacia(f.product()).id, created.id);
  assert.equal(f.sheet().writes, writes);
  const request = f.initial(created.id);
  const counted = f.server.registrarInventarioInicialFarmacia(request);
  assert.equal(f.server.registrarInventarioInicialFarmacia(request).id, counted.id);
  assert.equal(f.sheet().writes, writes + 1);
  const position = f.server.getFarmaciaEstoque('P1', false).positions[0];
  assert.equal(position.physical, 10); assert.equal(position.available, 8); assert.equal(position.blocked, 2);
  assert.equal(position.author, 'farm@example.invalid'); assert.equal(position.countedOn, '2026-10-21');
  assert.match(position.registeredAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.throws(() => f.server.registrarInventarioInicialFarmacia({ ...request, requestId:'initial-request-0002' }), /já possui/);
  assert.throws(() => f.server.registrarInventarioInicialFarmacia({ ...request, requestId:'initial-request-0002', data:{ ...request.data, expiry:'2028-01-31' } }), /já possui/);
  assert.throws(() => f.server.registrarInventarioInicialFarmacia({ ...request, data:{ ...request.data, physical:20 } }), /outros dados/);
  assert.throws(() => f.server.cadastrarProdutoFarmacia({ ...f.product(), requestId:'product-request-0002' }), /já está cadastrado/);
});

test('resposta perdida após gravação não duplica inventário no retry', () => {
  const f = fixture(), productId = f.server.cadastrarProdutoFarmacia(f.product()).id;
  const sheet = f.sheet(), getRange = sheet.getRange.bind(sheet), request = f.initial(productId);
  let fail = true;
  sheet.getRange = (...args) => {
    const range = getRange(...args), setValues = range.setValues.bind(range);
    range.setValues = values => {
      const result = setValues(values);
      if (fail) { fail = false; throw new Error('Resposta perdida após gravar'); }
      return result;
    };
    return range;
  };
  assert.throws(() => f.server.registrarInventarioInicialFarmacia(request), /Resposta perdida/);
  const writes = sheet.writes;
  assert.equal(f.server.registrarInventarioInicialFarmacia(request).repeated, true);
  assert.equal(sheet.writes, writes);
  assert.equal(f.server.getFarmaciaEstoque('P1', false).positions.length, 1);
});

test('principal preserva outras abas e corrupção de inventário não é corrigida na leitura', () => {
  const occupied = fixture();
  const legacy=occupied.app.insertSheet('Estoque legado'); legacy.appendRow(['Dado existente']);
  assert.equal(occupied.server.getFarmaciaEstoque('P1',false).configured,true);
  assert.deepEqual(legacy.rows,[['Dado existente']]);
  for (const changes of [{ productId:'PRODUTO-AUSENTE' }, { blocked:99 }]) {
    const f = fixture(), productId = f.server.cadastrarProdutoFarmacia(f.product()).id;
    f.server.registrarInventarioInicialFarmacia(f.initial(productId));
    const row = f.sheet().rows[2]; row[7] = JSON.stringify({ ...JSON.parse(row[7]), ...changes });
    const writes = f.sheet().writes;
    assert.throws(() => f.server.getFarmaciaEstoque('P1', false), /inconsistentes/);
    assert.throws(() => f.server.registrarInventarioInicialFarmacia(f.initial(productId)), /inconsistentes/);
    assert.equal(f.sheet().writes, writes);
  }
});

test('kits individualizados valem uma unidade e não podem ser contados de novo em outro produto ou local', () => {
  const f = fixture();
  const kitData = { name:'Kit cego A', presentation:'Caixa de teste', unit:'kit', control:'kit' };
  const created = f.server.cadastrarProdutoFarmacia(f.product({ data:kitData }));
  const base = f.initial(created.id);
  assert.throws(() => f.server.registrarInventarioInicialFarmacia(base), /kit válido|saldo físico/);
  const request = { ...base, data:{ ...base.data, physical:1, blocked:0, kit:'K-001' } };
  f.server.registrarInventarioInicialFarmacia(request);
  const other = f.server.cadastrarProdutoFarmacia(f.product({ requestId:'product-request-0002', data:{ ...kitData, name:'Kit cego B' } }));
  assert.throws(() => f.server.registrarInventarioInicialFarmacia({ ...request, requestId:'initial-request-0002', data:{ ...request.data, productId:other.id, location:'Outro armário', lot:'L2' } }), /já possui/);
});

test('quantidades, calendário, conferência e produto são validados antes da escrita', () => {
  const f = fixture(), productId = f.server.cadastrarProdutoFarmacia(f.product()).id;
  const request = f.initial(productId), writes = f.sheet().writes;
  for (const data of [
    { physical:'' }, { physical:NaN }, { physical:Infinity }, { physical:-1 }, { physical:0 }, { physical:1.5 },
    { blocked:11 }, { expiry:'2026-02-30' }, { countedOn:'2026-10-22' }, { confirmed:false },
    { productId:'OUTRO' }, { kit:'KIT-INDEVIDO' }, { locationRef:{unitId:'OUTRO',position:'Prateleira 1'} }, { expiry:'2026-01-01', blocked:0 }
  ]) assert.throws(() => f.server.registrarInventarioInicialFarmacia({ ...request, data:{ ...request.data, ...data } }));
  assert.equal(f.sheet().writes, writes);
  f.server.registrarInventarioInicialFarmacia({ ...request, data:{ ...request.data, expiry:'2026-01-01', blocked:10 } });
  assert.equal(f.server.getFarmaciaEstoque('P1', false).positions[0].available, 0);
});

test('vencimento posterior zera disponível sem alterar o registro e replay original continua idempotente', () => {
  const f = fixture(), productId = f.server.cadastrarProdutoFarmacia(f.product()).id;
  const request = f.initial(productId);
  f.server.registrarInventarioInicialFarmacia(request);
  const writes = f.sheet().writes;
  f.state.today = '2027-02-01';
  const position = f.server.getFarmaciaEstoque('P1', false).positions[0];
  assert.equal(position.available, 0); assert.equal(position.blocked, 10); assert.equal(position.initialBlocked, 2);
  assert.equal(f.server.registrarInventarioInicialFarmacia(request).repeated, true);
  assert.equal(f.sheet().writes, writes);
});

test('classes compartilham arquivo e leitura padrão não expõe conteúdo restrito', () => {
  const f = fixture();
  f.server.cadastrarProdutoFarmacia(f.product({ restricted:true, data:{ ...f.product().data, name:'Restrito' } }));
  f.state.opened = [];
  const standard = f.server.getFarmaciaEstoque('P1', false);
  assert.equal(standard.products.length, 0);
  assert.deepEqual(f.state.opened, []);
  assert.equal(f.server.getFarmaciaEstoque('P1', true).products[0].name, 'Restrito');
});

test('abas por projeto e comum isolam registros preservando requestId por classe', () => {
  const f=fixture();
  f.users.rows[1][9]='[{"studyId":"P1","restricted":true},{"studyId":"P2","restricted":true}]';
  const scopes=[['P1',false],['P1',true],['P2',false],['P2',true],['@IPS_COMMON',false]];
  const created=scopes.map(([studyId,restricted],index)=>{
    const request=f.product({studyId,restricted,data:{name:'Produto '+index}});
    const result=f.server.cadastrarProdutoFarmacia(request);
    assert.equal(f.server.cadastrarProdutoFarmacia(request).id,result.id);
    return result.id;
  });
  assert.equal(new Set(created).size,5);
  assert.equal(f.sheet().rows.length,3);
  assert.equal(f.app.getSheetByName(f.server.farmaciaLedgerSheetName_('P2')).rows.length,3);
  assert.equal(f.app.getSheetByName(f.server.farmaciaLedgerSheetName_('@IPS_COMMON')).rows.length,2);
  scopes.forEach(([studyId,restricted],index)=>{
    const stock=f.server.getFarmaciaEstoque(studyId,restricted);
    assert.equal(stock.products.length,1);
    assert.equal(stock.products[0].id,created[index]);
    assert.equal(stock.products[0].name,'Produto '+index);
  });
  const writes=f.sheet().writes;
  for(const [studyId,restricted] of scopes.slice(1)) {
    assert.throws(()=>f.server.registrarInventarioInicialFarmacia(f.initial(created[0],{studyId,restricted})),/Produto não encontrado/);
  }
  assert.equal(f.sheet().writes,writes);
  assert.deepEqual(f.state.opened,[]);
});

test('payload restrito inválido não é interpretado nem exposto na leitura padrão', () => {
  const f=fixture();
  const standard=f.server.cadastrarProdutoFarmacia(f.product()).id;
  f.server.cadastrarProdutoFarmacia(f.product({restricted:true,data:{name:'Produto restrito'}}));
  f.sheet().rows[2][7]='{payload-restrito-inválido';
  f.users.rows[1][9]='[{"studyId":"P1","restricted":false}]';
  const stock=f.server.getFarmaciaEstoque('P1',false);
  assert.equal(stock.products.length,1);
  assert.equal(stock.products[0].id,standard);
  assert.equal(JSON.stringify(stock).includes('payload-restrito'),false);
  assert.throws(()=>f.server.getFarmaciaEstoque('P1',true),/não autorizado/);
  f.users.rows[1][9]='[{"studyId":"P1","restricted":true}]';
  assert.throws(()=>f.server.getFarmaciaEstoque('P1',true),/inconsistentes/);
});

test('schema e registros inconsistentes bloqueiam leitura e escrita sem normalizar saldo', () => {
  for (const corrupt of [
    sheet => { sheet.rows[0][0] = 'Outra coluna'; },
    sheet => { sheet.rows[1][2] = 'null'; },
    sheet => { sheet.rows[1][7] = '{}'; },
    sheet => { sheet.rows.push(sheet.rows[1].slice()); }
  ]) {
    const f = fixture(); f.server.cadastrarProdutoFarmacia(f.product());
    corrupt(f.sheet());
    const writes = f.sheet().writes;
    assert.throws(() => f.server.getFarmaciaEstoque('P1', false), /divergente|inconsistentes/);
    assert.throws(() => f.server.cadastrarProdutoFarmacia(f.product({ requestId:'product-request-0002' })), /divergente|inconsistentes/);
    assert.equal(f.sheet().writes, writes);
  }
});

test('campos textuais são persistidos em JSON seguro contra fórmulas e unidades fracionárias mantêm precisão', () => {
  const f = fixture();
  const productId = f.server.cadastrarProdutoFarmacia(f.product({ data:{ name:'=HYPERLINK("teste")', presentation:'@rótulo', unit:'mL', control:'quantity' } })).id;
  const base = f.initial(productId);
  f.server.registrarInventarioInicialFarmacia({ ...base, data:{ ...base.data, lot:'=LOTE', location:'+LOCAL', physical:0.125, blocked:0.025 } });
  assert.equal(f.server.getFarmaciaEstoque('P1', false).positions[0].available, 0.1);
  assert.ok(f.sheet().rows.slice(1).every(row => row[7].startsWith('{') && row[6].startsWith('"') && row[2].startsWith('"')));
});

function lifecycleFixture(data = {}) {
  const f = fixture();
  f.productId = f.server.cadastrarProdutoFarmacia(f.product({data:{supplySource:'sponsor',...data}})).id;
  f.stock = () => f.server.getFarmaciaEstoque('P1',false);
  f.receipt = (overrides = {}) => ({studyId:'P1',restricted:false,requestId:'receipt-request-0001',data:{productId:f.productId,
    lot:'L2',expiry:'2027-01-31',location:'Catálogo',locationRef:{unitId:'UNIT-1',position:'Prateleira 1'},kit:'',physical:10,
    receivedOn:'2026-10-21',document:'REMESSA-001',note:'Conferência do recebimento',...overrides}});
  f.move = (position, overrides = {}) => ({studyId:'P1',restricted:false,requestId:'movement-request-'+(++f.state.uuid),
    data:{positionId:position.id,revision:position.revision,action:'release',quantity:2,from:'pending',reason:'Avaliação registrada',document:'DOC-001',...overrides}});
  return f;
}

test('origem do fornecimento é explícita em novos produtos; histórico permanece sem origem presumida', () => {
  const f=fixture(), request=f.product(); delete request.data.supplySource;
  assert.throws(()=>f.server.cadastrarProdutoFarmacia(request),/origem/);
  assert.throws(()=>f.server.cadastrarProdutoFarmacia(f.product({data:{supplySource:'inferida'}})),/origem/);
  assert.equal(f.sheet(),null);
  const id=f.server.cadastrarProdutoFarmacia(f.product()).id;
  const row=f.sheet().rows[1], data=JSON.parse(row[7]); delete data.supplySource; row[7]=JSON.stringify(data);
  assert.equal(f.server.getFarmaciaEstoque('P1',false).products[0].supplySource,undefined);
  assert.equal(f.server.cadastrarProdutoFarmacia(request).id,id);
  const receipt=lifecycleFixture().receipt(); receipt.data.productId=id;
  assert.throws(()=>f.server.registrarRecebimentoFarmacia(receipt),/exclusivos/);
  const writes=f.sheet().writes;
  assert.throws(()=>f.server.cadastrarProdutoFarmacia(f.product({studyId:'@IPS_COMMON',requestId:'sponsored-common-product',data:{supplySource:'sponsor'}})),/estoque do estudo/);
  assert.equal(f.sheet().writes,writes);
});

test('saldo inicial do patrocinador não presume liberação; recebimento mantém origem e autoria distintas', () => {
  const f=lifecycleFixture();
  const initial=f.server.registrarInventarioInicialFarmacia(f.initial(f.productId));
  const receipt=f.server.registrarRecebimentoFarmacia(f.receipt());
  const stock=f.stock(), position=stock.positions.find(item=>item.id===initial.id), received=stock.positions.find(item=>item.id===receipt.id);
  assert.equal(position.available,0); assert.equal(position.pending,8); assert.equal(position.blocked,2);
  assert.equal(position.origin,'initial'); assert.equal(position.revision,initial.id);
  assert.equal(received.origin,'receipt'); assert.equal(received.pending,10); assert.equal(received.blocked,0);
  assert.equal(received.document,'REMESSA-001'); assert.equal(received.location,'Armário 1 → Prateleira 1');
  assert.equal(stock.movements.length,2); assert.equal(stock.movements[1].type,'RECEIPT');
  assert.equal(stock.movements[1].author,'farm@example.invalid');
  assert.match(stock.movements[1].registeredAt,/^\d{4}-\d{2}-\d{2}T/);
  const tampered=f.initial(f.productId); tampered.requestId='initial-pending-tamper'; tampered.data.pending=0;
  assert.throws(()=>f.server.registrarInventarioInicialFarmacia(tampered),/aguarda avaliação/);
});

test('liberação e bloqueio parciais preservam físico e histórico; revisão obsoleta e excesso não gravam', () => {
  const f=lifecycleFixture(); f.server.registrarRecebimentoFarmacia(f.receipt());
  const original=f.stock().positions[0], release=f.move(original);
  const released=f.server.registrarMovimentacaoFarmacia(release), writes=f.sheet().writes;
  let position=f.stock().positions[0];
  assert.equal(position.physical,10); assert.equal(position.available,2); assert.equal(position.pending,8);
  assert.equal(position.revision,released.id);
  assert.throws(()=>f.server.registrarMovimentacaoFarmacia({...release,requestId:'stale-movement-request'}),/saldo mudou/);
  assert.throws(()=>f.server.registrarMovimentacaoFarmacia(f.move(position,{quantity:9})),/excede/);
  assert.throws(()=>f.server.registrarMovimentacaoFarmacia(f.move(position,{action:'block',from:'blocked',quantity:1})),/situação/);
  assert.throws(()=>f.server.registrarMovimentacaoFarmacia(f.move(position,{action:'release',from:'available',quantity:1})),/situação/);
  assert.equal(f.sheet().writes,writes);
  f.server.registrarMovimentacaoFarmacia(f.move(position,{action:'block',from:'available',quantity:1}));
  position=f.stock().positions[0]; assert.equal(position.available,1); assert.equal(position.blocked,1);
  f.server.registrarMovimentacaoFarmacia(f.move(position,{action:'block',from:'pending',quantity:3}));
  position=f.stock().positions[0]; assert.equal(position.pending,5); assert.equal(position.blocked,4);
  f.server.registrarMovimentacaoFarmacia(f.move(position,{from:'blocked',quantity:2}));
  position=f.stock().positions[0]; assert.equal(position.available,3); assert.equal(position.blocked,2); assert.equal(position.pending,5);
  assert.equal(f.stock().movements.length,5);
  assert.equal(f.stock().movements[0].data.physical,10);
});

test('movimentações exigem motivo, documento, unidade válida e registro do mesmo escopo antes de gravar', () => {
  const f=lifecycleFixture(); f.server.registrarRecebimentoFarmacia(f.receipt());
  const position=f.stock().positions[0], writes=f.sheet().writes;
  for(const data of [{reason:''},{document:''},{quantity:0},{quantity:NaN},{quantity:Infinity},{quantity:1.5},{positionId:'FIN-OUTRO'},
    {action:'dispense'},{from:'available'},{quantity:-1},{revision:''}]) {
    assert.throws(()=>f.server.registrarMovimentacaoFarmacia(f.move(position,data)));
  }
  assert.equal(f.sheet().writes,writes);
  assert.throws(()=>f.server.registrarMovimentacaoFarmacia({...f.move(position),restricted:true}),/exclusivas/);
  assert.equal(f.stores[RESTRICTED].getSheets().length,0);
});

test('recebimento valida data, documento, produto, kit e localização antes de criar entrada', () => {
  const f=lifecycleFixture(), writes=f.sheet().writes;
  for(const data of [{receivedOn:'2026-10-22'},{receivedOn:'2026-02-30'},{document:''},{physical:0},{physical:1.5},
    {kit:'INDEVIDO'},{productId:'OUTRO'},{locationRef:{unitId:'OUTRO',position:'Prateleira 1'}}]) {
    assert.throws(()=>f.server.registrarRecebimentoFarmacia(f.receipt(data)));
  }
  assert.equal(f.sheet().writes,writes);
  f.server.registrarRecebimentoFarmacia(f.receipt());
  assert.throws(()=>f.server.registrarRecebimentoFarmacia({...f.receipt(),requestId:'receipt-request-newid'}),/já foi registrado/);
  assert.equal(f.stock().positions.length,1);
});

test('inventário inicial convive com recebimento do mesmo lote e posição; segundo inventário continua recusado', () => {
  const f=lifecycleFixture(), received=f.server.registrarRecebimentoFarmacia(f.receipt());
  // GZBO 04/12: a remessa de 02/12 entrou antes do inventário do estoque que já estava no IPS, mesmo lote e posição.
  const counted=f.initial(f.productId,{requestId:'initial-beside-receipt'}); counted.data.lot='L2';
  const initial=f.server.registrarInventarioInicialFarmacia(counted);
  let stock=f.stock();
  assert.equal(stock.positions.length,2);
  assert.equal(stock.positions.map(item=>item.origin).sort().join(),'initial,receipt');
  assert.equal(stock.positions.find(item=>item.id===initial.id).physical,10);
  assert.equal(stock.positions.find(item=>item.id===received.id).physical,10);
  const writes=f.sheet().writes;
  assert.throws(()=>f.server.registrarInventarioInicialFarmacia({...counted,requestId:'initial-beside-receipt-2'}),/já possui inventário inicial/);
  assert.equal(f.sheet().writes,writes);
  // As duas entradas seguem corrigíveis (validade) sem acusar a outra como saldo duplicado.
  const action=(entityId,requestId)=>({studyId:'P1',restricted:false,requestId,type:'INITIAL_EDIT',data:{entityId,revision:entityId,reason:'Validade digitada incorretamente',data:{lot:'L2',expiry:'2027-02-28',note:''}}});
  f.server.alterarRegistroFarmacia(action(received.id,'receipt-expiry-edit-01'));
  f.server.alterarRegistroFarmacia(action(initial.id,'initial-expiry-edit-01'));
  stock=f.stock();
  assert.equal(stock.positions.map(item=>item.expiry).join(),'2027-02-28,2027-02-28');
});

test('recebimento sem movimentações aceita correção de lote e validade; exclusão e lote movimentado continuam bloqueados', () => {
  const f=lifecycleFixture(), received=f.server.registrarRecebimentoFarmacia(f.receipt());
  const action=(type,revision,data,requestId)=>({studyId:'P1',restricted:false,requestId,type,data:{entityId:received.id,revision,reason:'Lote digitado incorretamente',...(data?{data}:{})}});
  assert.throws(()=>f.server.alterarRegistroFarmacia(action('INITIAL_DELETE',received.id,null,'receipt-delete-00001')),/Recebimentos não podem ser excluídos/);
  const saved=f.server.alterarRegistroFarmacia(action('INITIAL_EDIT',received.id,{lot:'L9',expiry:'2027-03-31',note:''},'receipt-edit-000001'));
  let position=f.stock().positions[0];
  assert.equal(position.origin,'receipt'); assert.equal(position.lot,'L9'); assert.equal(position.expiry,'2027-03-31');
  assert.equal(position.physical,10); assert.equal(position.pending,10); assert.equal(position.document,'REMESSA-001'); assert.equal(position.revision,saved.id);
  assert.equal(f.stock().movements[0].data.lot,'L2');
  assert.throws(()=>f.server.registrarRecebimentoFarmacia({...f.receipt({lot:'L9'}),requestId:'receipt-after-correction'}),/já foi registrado/);
  f.server.registrarMovimentacaoFarmacia(f.move(position));
  position=f.stock().positions[0];
  assert.throws(()=>f.server.alterarRegistroFarmacia(action('INITIAL_EDIT',position.revision,{lot:'L10',expiry:'2027-03-31',note:''},'receipt-edit-000002')),/movimentações preservam/);
  assert.equal(f.stock().positions[0].lot,'L9');
});

test('kit recebido é único entre recebimentos e inventário e produto local não recebe ciclo do patrocinador', () => {
  const f=lifecycleFixture({unit:'kit',control:'kit'});
  f.server.registrarRecebimentoFarmacia(f.receipt({physical:1,kit:'KIT-01'}));
  assert.throws(()=>f.server.registrarRecebimentoFarmacia({...f.receipt({physical:1,kit:'KIT-01',document:'OUTRA'}),requestId:'receipt-kit-duplicate'}),/já possui/);
  assert.throws(()=>f.server.registrarInventarioInicialFarmacia({...f.initial(f.productId),data:{...f.initial(f.productId).data,physical:1,blocked:0,kit:'KIT-01'}}),/já possui/);
  const local=fixture(), product=local.server.cadastrarProdutoFarmacia(local.product()).id;
  local.server.registrarInventarioInicialFarmacia(local.initial(product));
  assert.throws(()=>local.server.registrarMovimentacaoFarmacia(f.move(local.server.getFarmaciaEstoque('P1',false).positions[0],{from:'blocked',quantity:1})),/exclusivas/);
});

test('vencimento bloqueia DTO e liberação sem reescrever histórico; retry anterior continua idempotente', () => {
  const f=lifecycleFixture(); f.server.registrarRecebimentoFarmacia(f.receipt());
  const request=f.move(f.stock().positions[0]); f.server.registrarMovimentacaoFarmacia(request);
  const writes=f.sheet().writes; f.state.today='2027-02-01';
  const position=f.stock().positions[0];
  assert.equal(position.blocked,10); assert.equal(position.available,0); assert.equal(position.pending,0);
  assert.throws(()=>f.server.registrarMovimentacaoFarmacia(f.move(position)),/vencido/);
  assert.equal(f.server.registrarMovimentacaoFarmacia(request).repeated,true);
  assert.equal(f.server.registrarRecebimentoFarmacia(f.receipt()).repeated,true);
  assert.equal(f.sheet().writes,writes);
  const expired=lifecycleFixture(); expired.server.registrarRecebimentoFarmacia(expired.receipt({expiry:'2026-10-20'}));
  assert.equal(expired.stock().positions[0].blocked,10);
});

test('transferência integral altera localização atual e preserva origem, situações e documentos no histórico', () => {
  const f=lifecycleFixture(); f.server.farmaciaReadLocations_=()=>({configured:true,units:[{id:'UNIT-1',code:'Armário 1',positions:['Prateleira 1','Prateleira 2'],min:null,max:null,status:'active'}]});
  f.server.registrarRecebimentoFarmacia(f.receipt());
  const position=f.stock().positions[0], request=f.move(position,{action:'transfer',quantity:10,from:'',location:'Catálogo',locationRef:{unitId:'UNIT-1',position:'Prateleira 2'}});
  assert.throws(()=>f.server.registrarMovimentacaoFarmacia({...request,data:{...request.data,quantity:5}}),/todo o saldo/);
  assert.throws(()=>f.server.registrarMovimentacaoFarmacia({...request,data:{...request.data,locationRef:{unitId:'UNIT-1',position:'Prateleira 1'}}}),/diferente/);
  assert.throws(()=>f.server.registrarMovimentacaoFarmacia({...request,data:{...request.data,locationRef:{unitId:'UNIT-1',position:'Ausente'}}}),/posição cadastrados/);
  const result=f.server.registrarMovimentacaoFarmacia(request), writes=f.sheet().writes;
  const stock=f.stock(), transferred=stock.positions[0];
  assert.equal(transferred.location,'Armário 1 → Prateleira 2'); assert.equal(transferred.pending,10); assert.equal(transferred.physical,10);
  assert.equal(transferred.revision,result.id); assert.equal(stock.movements[0].data.location,'Armário 1 → Prateleira 1');
  assert.equal(stock.movements[1].data.location,'Armário 1 → Prateleira 2');
  assert.equal(f.server.registrarMovimentacaoFarmacia(request).repeated,true); assert.equal(f.sheet().writes,writes);
  assert.throws(()=>f.server.registrarMovimentacaoFarmacia({...request,data:{...request.data,reason:'Outro'}}),/outros dados/);
  // O recebimento transferido continua sendo recebimento: o estoque anterior do mesmo lote pode ser inventariado ao lado.
  f.server.registrarInventarioInicialFarmacia({...f.initial(f.productId),data:{...f.initial(f.productId).data,lot:'L2',locationRef:{unitId:'UNIT-1',position:'Prateleira 2'}}});
  assert.equal(f.stock().positions.map(item=>item.origin).sort().join(),'initial,receipt');
});

function splitFixture(data) {
  const f=lifecycleFixture(data); f.server.farmaciaReadLocations_=()=>({configured:true,units:[{id:'UNIT-1',code:'Armário 1',positions:['Prateleira 1','Prateleira 2'],min:null,max:null,status:'active'}]});
  f.split=(position,overrides)=>f.move(position,{action:'transfer',quantity:4,from:'pending',location:'Catálogo',locationRef:{unitId:'UNIT-1',position:'Prateleira 2'},...overrides});
  f.server.farmaciaRegisteredDay_=()=>f.state.today;
  f.balances=()=>Array.from(f.stock().positions,item=>[item.location.slice(-1),item.physical,item.available,item.pending,item.blocked]);
  return f;
}

test('transferência parcial divide o registro em linhas separadas, na mesma situação e sem somar ao destino', () => {
  const f=splitFixture(); const receipt=f.server.registrarRecebimentoFarmacia(f.receipt());
  f.server.registrarMovimentacaoFarmacia(f.move(f.stock().positions[0],{quantity:3}));
  const position=f.stock().positions[0], writes=f.sheet().writes;
  assert.throws(()=>f.server.registrarMovimentacaoFarmacia(f.split(position,{from:''})),/qual situação/);
  assert.throws(()=>f.server.registrarMovimentacaoFarmacia(f.split(position,{from:'outra'})),/situação de origem/);
  assert.throws(()=>f.server.registrarMovimentacaoFarmacia(f.split(position,{from:'available'})),/excede o saldo na situação/);
  assert.throws(()=>f.server.registrarMovimentacaoFarmacia(f.split(position,{quantity:11})),/excede o saldo deste registro/);
  assert.throws(()=>f.server.registrarMovimentacaoFarmacia(f.split(position,{quantity:10})),/registro inteiro/);
  assert.throws(()=>f.server.registrarMovimentacaoFarmacia(f.split(position,{locationRef:{unitId:'UNIT-1',position:'Prateleira 1'}})),/diferente/);
  assert.equal(f.sheet().writes,writes);
  const request=f.split(position), saved=f.server.registrarMovimentacaoFarmacia(request);
  assert.deepEqual(f.balances(),[['1',6,3,3,0],['2',4,0,4,0]]);
  const part=f.stock().positions[1];
  assert.equal(part.id,saved.id); assert.equal(part.origin,'transfer'); assert.equal(part.lot,'L2'); assert.equal(part.expiry,'2027-01-31');
  assert.equal(part.receivedOn,'2026-10-21'); assert.equal(part.originalPositionId,receipt.id); assert.equal(part.sourcePositionId,receipt.id);
  assert.equal(f.stock().positions[0].revision,saved.id);
  assert.equal(f.server.registrarMovimentacaoFarmacia(request).repeated,true); assert.equal(f.stock().positions.length,2);
  // Segunda parte para o mesmo local: outra linha.
  f.server.registrarMovimentacaoFarmacia(f.split(f.stock().positions[0],{quantity:2,from:'available'}));
  assert.deepEqual(f.balances(),[['1',4,1,3,0],['2',4,0,4,0],['2',2,2,0,0]]);
  // Cada parte segue com o próprio saldo.
  f.server.registrarMovimentacaoFarmacia(f.move(f.stock().positions[1],{quantity:4}));
  assert.deepEqual(f.balances()[1],['2',4,4,0,0]); assert.deepEqual(f.balances()[0],['1',4,1,3,0]);
});

test('documento é opcional só na transferência; liberar e bloquear continuam exigindo, e o motivo vale para todas', () => {
  const f=splitFixture(); f.server.registrarRecebimentoFarmacia(f.receipt());
  const position=f.stock().positions[0];
  for(const action of ['release','block']) assert.throws(()=>f.server.registrarMovimentacaoFarmacia(f.move(position,{action,document:''})),/referência documental/);
  assert.throws(()=>f.server.registrarMovimentacaoFarmacia(f.split(position,{document:'',reason:''})),/motivo/);
  f.server.registrarMovimentacaoFarmacia(f.split(position,{document:''}));
  f.server.registrarMovimentacaoFarmacia(f.split(f.stock().positions[0],{document:'',from:'',quantity:6}));
  assert.deepEqual(f.balances(),[['2',6,0,6,0],['2',4,0,4,0]]);
  assert.equal(f.stock().movements.at(-1).data.document,'');
});

test('transferência parcial: vencido sai como bloqueado e fração vale só para mL e g', () => {
  const f=splitFixture(); f.server.registrarRecebimentoFarmacia(f.receipt());
  assert.throws(()=>f.server.registrarMovimentacaoFarmacia(f.split(f.stock().positions[0],{quantity:1.5})));
  f.state.today='2027-02-01';
  assert.throws(()=>f.server.registrarMovimentacaoFarmacia(f.split(f.stock().positions[0],{from:'pending'})),/vencido/i);
  f.server.registrarMovimentacaoFarmacia(f.split(f.stock().positions[0],{from:'blocked'}));
  assert.deepEqual(f.balances(),[['1',6,0,0,6],['2',4,0,0,4]]);
  const liquid=splitFixture({unit:'mL'}); liquid.server.registrarRecebimentoFarmacia(liquid.receipt());
  liquid.server.registrarMovimentacaoFarmacia(liquid.split(liquid.stock().positions[0],{quantity:2.5}));
  assert.deepEqual(liquid.balances(),[['1',7.5,0,7.5,0],['2',2.5,0,2.5,0]]);
});

test('movimentações e recebimentos revalidam ACL sob lock sem substituir permissões por perfil geral', () => {
  for(const method of ['registrarRecebimentoFarmacia','registrarMovimentacaoFarmacia']) {
    const f=lifecycleFixture(); f.server.registrarRecebimentoFarmacia(f.receipt());
    const payload=method==='registrarRecebimentoFarmacia'?{...f.receipt({document:'OUTRA'}),requestId:'receipt-permission-check'}:f.move(f.stock().positions[0]);
    // Sem 'todos' em L o acesso é negado (I/K em 'manage' não bastam) e o perfil Admin não o substitui.
    const writes=f.sheet().writes; f.users.rows[1][11]='';
    assert.throws(()=>f.server[method](payload),/permissão/);
    f.users.rows[1][2]='admin'; assert.throws(()=>f.server[method](payload),/permissão/);
    f.users.rows[1][11]='todos'; f.lock.onAcquire=()=>{f.users.rows[1][11]='';};
    assert.throws(()=>f.server[method](payload),/permissão/);
    assert.equal(f.sheet().writes,writes); assert.equal(f.lock.held,false);
  }
});

test('resposta perdida após movimento não duplica saldo; retentativa usa payload e revisão originais', () => {
  const f=lifecycleFixture(); f.server.registrarRecebimentoFarmacia(f.receipt());
  const request=f.move(f.stock().positions[0]), sheet=f.sheet(), getRange=sheet.getRange.bind(sheet);
  let fail=true;
  sheet.getRange=(...args)=>{
    const range=getRange(...args), setValues=range.setValues.bind(range);
    range.setValues=values=>{const result=setValues(values); if(fail){fail=false;throw new Error('Resposta perdida');}return result;};
    return range;
  };
  assert.throws(()=>f.server.registrarMovimentacaoFarmacia(request),/Resposta perdida/);
  const writes=sheet.writes; assert.equal(f.server.registrarMovimentacaoFarmacia(request).repeated,true);
  assert.equal(sheet.writes,writes); assert.equal(f.stock().positions[0].available,2);
  assert.equal(f.stock().movements.length,2);
});

test('replay do ledger recusa movimento corrompido sem corrigir saldos nem gravar', () => {
  for(const changes of [{quantity:99},{revision:'FMV-ausente'},{positionId:'FIN-ausente'},{from:'available'},{reason:''}]) {
    const f=lifecycleFixture(); f.server.registrarRecebimentoFarmacia(f.receipt());
    f.server.registrarMovimentacaoFarmacia(f.move(f.stock().positions[0]));
    const row=f.sheet().rows.at(-1); row[7]=JSON.stringify({...JSON.parse(row[7]),...changes});
    const writes=f.sheet().writes;
    assert.throws(()=>f.stock(),/inconsistentes/);
    assert.throws(()=>f.server.registrarRecebimentoFarmacia({...f.receipt({document:'OUTRA'}),requestId:'receipt-after-corrupt'}),/inconsistentes/);
    assert.equal(f.sheet().writes,writes);
  }
});

test('liberação fracionária mantém precisão e texto documental permanece em JSON seguro', () => {
  const f=lifecycleFixture({unit:'mL'}); f.server.registrarRecebimentoFarmacia(f.receipt({physical:0.125,document:'=REMESSA'}));
  f.server.registrarMovimentacaoFarmacia(f.move(f.stock().positions[0],{quantity:0.025,reason:'=Motivo',document:'@DOCUMENTO'}));
  const stock=f.stock(); assert.equal(stock.positions[0].available,0.025); assert.equal(stock.positions[0].pending,0.1);
  assert.equal(stock.movements[1].data.reason,'=Motivo');
  assert.ok(f.sheet().rows.slice(1).every(row=>row[7].startsWith('{')&&row[6].startsWith('"')));
});


test('correções e exclusões do catálogo preservam calibrações, IDs e concorrência', () => {
  const f=locationFixture();
  f.unitId=f.server.cadastrarLocalFarmacia(f.location()).id;
  const created=f.server.cadastrarSondaFarmacia({requestId:'probe-actions-0001',data:{unitId:f.unitId,code:'S1',serial:'SER1',model:'M1',calibration:{status:'current',calibratedOn:'2026-10-01',validUntil:'2027-10-01',certificate:'CERT-1',note:'Primeira'}}});
  const change={requestId:'probe-edit-actions-0001',data:{kind:'probe',unitId:f.unitId,probeId:created.id,revision:1,values:{...created.catalog.storageUnits[0].probes[0],model:'M2'}}};
  const edited=f.server.editarRegistroCatalogoFarmacia(change);
  assert.equal(edited.catalog.storageUnits[0].probes[0].model,'M2');
  assert.equal(f.server.editarRegistroCatalogoFarmacia(change).repeated,true);
  assert.throws(()=>f.server.editarRegistroCatalogoFarmacia({...change,requestId:'stale-edit-actions-0001'}),/mudou/);
  f.server.atualizarCalibracaoSondaFarmacia({requestId:'calibration-actions-0001',data:{unitId:f.unitId,probeId:created.id,revision:2,calibration:{status:'current',calibratedOn:'2026-10-21',validUntil:'2027-10-21',certificate:'CERT-2',note:'Segunda'}}});
  const probe=f.server.getFarmaciaCatalogo().storageUnits[0].probes[0];
  assert.equal(probe.calibrationHistory.length,1);
  assert.equal(probe.calibrationHistory[0].calibration.certificate,'CERT-1');
  assert.equal(probe.calibrationHistory[0].calibration.note,'Primeira');
  assert.throws(()=>f.server.excluirRegistroCatalogoFarmacia({requestId:'delete-unit-actions-0001',data:{kind:'unit',unitId:f.unitId,revision:1}}),/sondas vinculadas/);
  const deleted=f.server.excluirRegistroCatalogoFarmacia({requestId:'delete-probe-actions-0001',data:{kind:'probe',unitId:f.unitId,probeId:created.id,revision:3}});
  assert.equal(deleted.catalog.storageUnits[0].probes[0].deleted,true);
  assert.equal(deleted.catalog.storageUnits[0].probes[0].calibrationHistory[0].calibration.certificate,'CERT-1');
  f.users.rows[1][2]='readonly';
  assert.throws(()=>f.server.excluirRegistroCatalogoFarmacia({requestId:'forbidden-unit-actions-0001',data:{kind:'unit',unitId:f.unitId,revision:1}}),/somente leitura/);
});


test('edição acrescenta posições com histórico, idempotência e vínculos de estoque preservados', () => {
  const f=locationFixture(), created=f.server.cadastrarLocalFarmacia(f.location()); f.unitId=created.id;
  const product=f.server.cadastrarProdutoFarmacia(f.product()).id;
  f.server.registrarInventarioInicialFarmacia(f.inventory(product));
  const before=JSON.stringify(f.catalogSheet().rows), original=created.catalog.storageUnits[0];
  const payload={requestId:'unit-add-position-0001',data:{kind:'unit',unitId:created.id,revision:1,values:{...original,positions:[...original.positions,'Gaveta 39']}}};
  const saved=f.server.editarRegistroCatalogoFarmacia(payload);
  assert.deepEqual(Array.from(saved.catalog.storageUnits[0].positions),['Prateleira 1','Prateleira 2','Gaveta 39']);
  assert.equal(saved.catalog.storageUnits[0].id,created.id);
  assert.equal(saved.catalog.storageUnits[0].revision,2);
  assert.equal(JSON.stringify(f.catalogSheet().rows.slice(0,-1)),before);
  assert.equal(f.server.editarRegistroCatalogoFarmacia(payload).repeated,true);
  assert.equal(f.server.getFarmaciaEstoque('P1',false).positions[0].locationRef.position,'Prateleira 1');
  const writes=f.catalogSheet().writes;
  assert.throws(()=>f.server.editarRegistroCatalogoFarmacia({...payload,requestId:'unit-add-stale-0001'}),/mudou/);
  for (const positions of [['Prateleira 1','Gaveta 39'],['prateleira 1','Prateleira 2','Gaveta 39'],['Prateleira 1','Prateleira 2','Gaveta 39','gaveta 39'],Array.from({length:101},(_,i)=>'Gaveta '+i)]) {
    assert.throws(()=>f.server.editarRegistroCatalogoFarmacia({...payload,requestId:'unit-invalid-0001',data:{...payload.data,revision:2,values:{...original,positions}}}),/Preserve|duplicadas|1 a 100/);
  }
  f.users.rows[1][2]='readonly';
  assert.throws(()=>f.server.editarRegistroCatalogoFarmacia({...payload,requestId:'unit-forbidden-0001',data:{...payload.data,revision:2}}),/somente leitura/);
  assert.equal(f.catalogSheet().writes,writes);
});

test('equipamento grava colunas e gavetas, edita e reconstrói layout sem alterar posições antigas', () => {
  const f=locationFixture(), request=f.location();
  request.data.positions=Array.from({length:5},(_,i)=>String(i+1));
  request.data.layout={columns:1,drawersPerColumn:5};
  const created=f.server.cadastrarLocalFarmacia(request), unit=created.catalog.storageUnits[0];
  assert.deepEqual({...unit.layout},{columns:1,drawersPerColumn:5});
  assert.equal(Object.hasOwn(unit,'source'),false); assert.equal(Object.hasOwn(unit,'version'),false);
  const original=JSON.stringify(f.catalogSheet().rows);
  const payload={requestId:'layout-edit-request-0001',data:{kind:'unit',unitId:unit.id,revision:1,values:{...unit,positions:Array.from({length:39},(_,i)=>String(i+1)),layout:{columns:3,drawersPerColumn:13}}}};
  const saved=f.server.editarRegistroCatalogoFarmacia(payload);
  assert.equal(saved.catalog.storageUnits[0].positions.length,39);
  assert.equal(f.server.editarRegistroCatalogoFarmacia(payload).repeated,true);
  assert.deepEqual({...f.server.getFarmaciaCatalogo().storageUnits[0].layout},{columns:3,drawersPerColumn:13});
  assert.equal(JSON.stringify(f.catalogSheet().rows.slice(0,-1)),original);
  const writes=f.catalogSheet().writes;
  for (const layout of [{columns:0,drawersPerColumn:39},{columns:3,drawersPerColumn:12},{columns:1.5,drawersPerColumn:26},{columns:'3',drawersPerColumn:13}]) {
    assert.throws(()=>f.server.editarRegistroCatalogoFarmacia({...payload,requestId:'invalid-layout-request',data:{...payload.data,revision:2,values:{...payload.data.values,layout}}}),/colunas/);
  }
  const values={...payload.data.values,positions:[...payload.data.values.positions,'40']}; delete values.layout;
  assert.throws(()=>f.server.editarRegistroCatalogoFarmacia({...payload,requestId:'missing-layout-request',data:{...payload.data,revision:2,values}}),/colunas/);
  assert.equal(f.catalogSheet().writes,writes);
});

test('marca é opcional, independente da descrição e distingue produtos de marcas diferentes', () => {
  const f=fixture(), request=f.product({data:{brand:'  Marca A  '}});
  const first=f.server.cadastrarProdutoFarmacia(request);
  assert.equal(f.server.getFarmaciaEstoque('P1',false).products[0].id,first.id);
  assert.equal(f.server.cadastrarProdutoFarmacia(request).repeated,true);
  assert.equal(f.server.getFarmaciaEstoque('P1',false).products[0].brand,'Marca A');
  assert.equal(f.server.getFarmaciaProdutos('P1',false).products[0].brand,'Marca A');
  f.server.cadastrarProdutoFarmacia(f.product({requestId:'second-brand-request',data:{brand:'Marca B'}}));
  assert.equal(f.server.getFarmaciaProdutos('P1',false).products.length,2);
  assert.throws(()=>f.server.cadastrarProdutoFarmacia(f.product({requestId:'duplicate-brand-request',data:{brand:'marca a'}})),/já está cadastrado/);
  const writes=f.sheet().writes;
  assert.throws(()=>f.server.cadastrarProdutoFarmacia(f.product({requestId:'invalid-brand-request',data:{brand:'x'.repeat(121)}})),/marca/);
  assert.equal(f.sheet().writes,writes);
  const legacy=fixture();legacy.server.cadastrarProdutoFarmacia(legacy.product());
  assert.equal(Object.hasOwn(legacy.server.getFarmaciaEstoque('P1',false).products[0],'brand'),false);
});

test('categoria, código de barras e características farmacêuticas persistem no produto geral', () => {
  const f=fixture(), characteristics={category:'medicine',productCode:'IMP-001',barcode:'7891234567890',dosageForm:'Comprimido',strength:'10 mg',route:'Oral'};
  const request=f.product({data:characteristics});
  const created=f.server.cadastrarProdutoFarmacia(request);
  assert.equal(f.server.cadastrarProdutoFarmacia(request).repeated,true);
  const listed=f.server.getFarmaciaEstoque('P1',false).products.find(item=>item.id===created.id);
  for (const key of Object.keys(characteristics)) assert.equal(listed[key],characteristics[key]);
  assert.throws(()=>f.server.cadastrarProdutoFarmacia({...request,requestId:'duplicate-strength-0001'}),/já.*cadastrado/);
  f.server.cadastrarProdutoFarmacia(f.product({requestId:'second-strength-0001',data:{...characteristics,strength:'20 mg'}}));
  assert.equal(f.server.getFarmaciaEstoque('P1',false).products.length,2);
  const sheet=f.sheet(), writes=sheet.writes;
  for (const [key,max] of [['productCode',80],['barcode',80],['dosageForm',80],['strength',120],['route',80]]) {
    assert.throws(()=>f.server.cadastrarProdutoFarmacia(f.product({requestId:'invalid-strength-0001',data:{...characteristics,[key]:'x'.repeat(max+1)}})));
    assert.throws(()=>f.server.cadastrarProdutoFarmacia(f.product({requestId:'invalid-strength-0001',data:{...characteristics,[key]:{text:'inválido'}}})));
  }
  assert.equal(sheet.writes,writes);
  const material=fixture(), equipo=material.product({data:{category:'material',materialUse:'site',name:'Equipo macrogotas',presentation:'Unidade',unit:'equipo',barcode:'07891234567890'}});
  const materialId=material.server.cadastrarProdutoFarmacia(equipo).id;
  const listedMaterial=material.server.getFarmaciaEstoque('P1',false).products.find(item=>item.id===materialId);
  assert.equal(listedMaterial.category,'material'); assert.equal(listedMaterial.unit,'equipo');
  assert.equal(listedMaterial.barcode,'07891234567890'); assert.equal(listedMaterial.dosageForm,'');
  const kitId=material.server.cadastrarProdutoFarmacia(material.product({requestId:'kit-product-request-0001',data:{category:'material',materialUse:'participant',name:'Kit de material',presentation:'Kit individualizado',unit:'kit',control:'kit',barcode:'7891111111111'}})).id;
  const kitInitial=material.initial(kitId,{requestId:'kit-initial-request-0001',data:{...material.initial(kitId).data,kit:'KIT-INDIVIDUAL-001',physical:1,blocked:0}});
  material.server.registrarInventarioInicialFarmacia(kitInitial);
  const individual=material.server.getFarmaciaEstoque('P1',false).positions.find(item=>item.productId===kitId);
  assert.equal(individual.kit,'KIT-INDIVIDUAL-001');
  assert.equal(Object.hasOwn(individual,'barcode'),false);
  for (const data of [{category:'material',dosageForm:'Comprimido'},{category:'medicine',dosageForm:'forma não padronizada'},{category:'tipo-inválido'}]) {
    assert.throws(()=>material.server.cadastrarProdutoFarmacia(material.product({requestId:'invalid-category-0001',data:{...material.product().data,...data}})),/categoria|farmacêuticos|forma farmacêutica/i);
  }
});

test('equipamento excluído não recebe novas entradas e edição não contorna motivo de situação', () => {
  const f=locationFixture();
  const unit=f.server.cadastrarLocalFarmacia(f.location());f.unitId=unit.id;
  const values={...unit.catalog.storageUnits[0],status:'maintenance'};
  assert.throws(()=>f.server.editarRegistroCatalogoFarmacia({requestId:'unit-status-bypass-0001',data:{kind:'unit',unitId:unit.id,revision:1,values}}),/situação com motivo/);
  const product=f.server.cadastrarProdutoFarmacia(f.product()).id;
  f.server.excluirRegistroCatalogoFarmacia({requestId:'unit-delete-guard-0001',data:{kind:'unit',unitId:unit.id,revision:1}});
  assert.throws(()=>f.server.registrarInventarioInicialFarmacia(f.inventory(product)),/equipamento.*posição/);
  assert.equal(f.server.getFarmaciaCatalogo().storageUnits[0].deleted,true);
});


test('produto aceita unidade caixa e rejeita quantidade fracionária nessa unidade', () => {
  const f=fixture();
  const created=f.server.cadastrarProdutoFarmacia(f.product({data:{unit:'caixa'}}));
  assert.equal(f.server.getFarmaciaProdutos('P1',false).products[0].unit,'caixa');
  assert.throws(()=>f.server.farmaciaInitialData_({physical:1.5,blocked:0}, {id:created.id,data:{unit:'caixa',control:'quantity'}}, false),/Quantidade/);
});

test('formas farmacêuticas Spray e Ampola são aceitas e as listas do servidor, cliente e formulário coincidem', () => {
  const fs = require('node:fs'), path = require('node:path'), root = path.join(__dirname, '..');
  const f = fixture();
  ['Spray', 'Ampola'].forEach((dosageForm, index) => {
    const id = f.server.cadastrarProdutoFarmacia(f.product({ requestId:'dosage-form-request-000' + index, data:{ category:'medicine', name:'Produto ' + dosageForm, dosageForm } })).id;
    assert.equal(f.server.getFarmaciaEstoque('P1', false).products.find(item => item.id === id).dosageForm, dosageForm);
  });
  const read = file => fs.readFileSync(path.join(root, file), 'utf8');
  const parseList = (source, name) => JSON.parse(source.match(new RegExp('var ' + name + ' = (\\[[^\\]]*\\]);'))[1].replace(/'/g, '"'));
  const server = parseList(read('FarmaciaEstoque.gs'), 'FARMACIA_PRODUCT_DOSAGE_FORMS_');
  const client = parseList(read('IndexFarmaciaViewScripts.html'), 'FARMACIA_PRODUCT_DOSAGE_FORM_OPTIONS');
  const select = read('IndexContentAfterStock.html').match(/<select class="f-input f-select" id="farmaciaProductDosageForm">([\s\S]*?)<\/select>/)[1];
  const html = [...select.matchAll(/<option>([^<]+)<\/option>/g)].map(match => match[1]);
  assert.deepEqual(client, server);
  assert.deepEqual(html, server);
  for (const item of ['Spray', 'Spray nasal', 'Ampola']) assert.ok(server.includes(item), item);
});

test('recebimento guarda nota fiscal, remetente e valor unitário; registros antigos continuam sem nota',()=>{
  const f=lifecycleFixture();
  const old=f.server.registrarRecebimentoFarmacia(f.receipt()).id;
  const invoice={number:'000123',sender:'Marken Ltda',unitValue:12.5};
  const withInvoice=f.server.registrarRecebimentoFarmacia({...f.receipt({document:'REMESSA-002',invoice}),requestId:'receipt-request-0002'}).id;
  const pendingNote=f.server.registrarRecebimentoFarmacia({...f.receipt({document:'REMESSA-003',invoice:{number:'',sender:'',unitValue:null}}),requestId:'receipt-request-0003'}).id;
  const positions=f.stock().positions;
  assert.equal(Object.hasOwn(positions.find(p=>p.id===old),'invoice'),false);
  assert.equal(JSON.stringify(positions.find(p=>p.id===withInvoice).invoice),JSON.stringify(invoice));
  assert.equal(JSON.stringify(positions.find(p=>p.id===pendingNote).invoice),JSON.stringify({number:'',sender:'',unitValue:null}));
  assert.equal(f.server.registrarRecebimentoFarmacia({...f.receipt({document:'REMESSA-002',invoice}),requestId:'receipt-request-0002'}).repeated,true);
});

test('com número da nota, remetente e valor unitário são obrigatórios e validados antes de gravar',()=>{
  const f=lifecycleFixture(); f.server.registrarRecebimentoFarmacia(f.receipt());
  const writes=f.sheet().writes;
  const attempt=(invoice,n)=>()=>f.server.registrarRecebimentoFarmacia({...f.receipt({document:'NF-'+n,invoice}),requestId:'receipt-invalid-000'+n});
  assert.throws(attempt({number:'123',sender:'',unitValue:1},1),/remetente/);
  assert.throws(attempt({number:'123',sender:'Marken',unitValue:null},2),/valor unitário/);
  assert.throws(attempt({number:'123',sender:'Marken',unitValue:1.005},3),/duas casas/);
  assert.throws(attempt({number:'123',sender:'Marken',unitValue:-1},4),/duas casas/);
  assert.throws(attempt({number:'sem número',sender:'Marken',unitValue:1},5),/número de nota/);
  assert.equal(f.sheet().writes,writes);
  assert.equal(f.server.registrarRecebimentoFarmacia({...f.receipt({document:'NF-6',invoice:{number:'123',sender:'Marken',unitValue:0}}),requestId:'receipt-valid-0006'}).repeated,false);
});

test('estoque Geral recebe produto próprio do IPS já disponível; estudo continua aceitando só patrocinador',()=>{
  const f=fixture();
  const common=f.server.cadastrarProdutoFarmacia(f.product({studyId:'@IPS_COMMON',requestId:'common-product-0001'})).id;
  const receipt={studyId:'@IPS_COMMON',restricted:false,requestId:'common-receipt-0001',data:{productId:common,lot:'G1',expiry:'2027-01-31',location:'Catálogo',locationRef:{unitId:'UNIT-1',position:'Prateleira 1'},kit:'',physical:30,receivedOn:'2026-10-21',document:'NF 555',note:'',invoice:{number:'555',sender:'Distribuidora',unitValue:3.2}}};
  f.server.registrarRecebimentoFarmacia(receipt);
  const position=f.server.getFarmaciaEstoque('@IPS_COMMON',false).positions[0];
  assert.equal(position.available,30);assert.equal(position.pending,0);assert.equal(position.origin,'receipt');
  assert.throws(()=>f.server.registrarRecebimentoFarmacia({...receipt,requestId:'common-receipt-0002'}),/já foi registrado/);
  const expired=f.server.registrarRecebimentoFarmacia({...receipt,requestId:'common-receipt-0003',data:{...receipt.data,lot:'G2',expiry:'2026-10-01'}}).id;
  const blocked=f.server.getFarmaciaEstoque('@IPS_COMMON',false).positions.find(p=>p.id===expired);
  assert.equal(blocked.available,0);assert.equal(blocked.blocked,30);
  const site=f.server.cadastrarProdutoFarmacia(f.product()).id;
  assert.throws(()=>f.server.registrarRecebimentoFarmacia({...receipt,studyId:'P1',requestId:'site-receipt-0001',data:{...receipt.data,productId:site}}),/patrocinador/);
});

test('sugestões de remetente vêm do Cadastro de Medicamentos, sem repetição e só para quem acessa a Farmácia',()=>{
  const f=fixture();
  f.app.sheets['💊 Medicamentos']=new FakeSheet('💊 Medicamentos',[
    ['ID','Data','Projeto','RM','NF','Remetente'],
    ['M1','','P1','Sim','1','Marken Ltda'],['M2','','P1','Sim','2','marken ltda'],['M3','','P1','Sim','3','  Almac   Group '],['M4','','P1','Sim','4',''],
    ['M5','','P1','Sim','5','THERMO FISHER S BRASIL'],['M6','','P1','Sim','6','Thermo Fisher Brasil'],['M7','','P1','Sim','7','Thermo Fisher Brasil'],['M8','','P1','Sim','8','ISP- Innovative Pharma']
  ]);
  assert.equal(JSON.stringify(f.server.getFarmaciaRemetentesNotas().remetentes),JSON.stringify(['Almac Group','ISP- Innovative Pharma','Marken Ltda','Thermo Fisher Brasil']));
  f.users.rows[1][11]='';
  assert.throws(()=>f.server.getFarmaciaRemetentesNotas(),/permissão/);
});

test('nota fiscal informada depois fica no histórico, vale para o recebimento e preserva o registro original',()=>{
  const f=lifecycleFixture();
  const receiptId=f.server.registrarRecebimentoFarmacia(f.receipt({invoice:{number:'',sender:'',unitValue:null}})).id;
  const original=f.sheet().rows.find(row=>row[0]===receiptId)[7];
  const edit=(invoice,requestId='invoice-request-0001',reason='Nota chegou depois da carga')=>({studyId:'P1',restricted:false,requestId,data:{receiptId,invoice,reason}});
  const first=f.server.registrarNotaRecebimentoFarmacia(edit({number:'321',sender:'Marken',unitValue:4.5}));
  let position=f.stock().positions.find(p=>p.id===receiptId);
  assert.equal(JSON.stringify(position.invoice),JSON.stringify({number:'321',sender:'Marken',unitValue:4.5}));
  assert.equal(f.stock().movements.find(m=>m.id===first.id).type,'RECEIPT_INVOICE');
  assert.equal(f.server.registrarNotaRecebimentoFarmacia(edit({number:'321',sender:'Marken',unitValue:4.5})).repeated,true);
  assert.throws(()=>f.server.registrarNotaRecebimentoFarmacia(edit({number:'321',sender:'Marken',unitValue:4.5},'invoice-request-0002')),/igual à atual/);
  f.server.registrarNotaRecebimentoFarmacia(edit({number:'3210',sender:'Marken',unitValue:4.5},'invoice-request-0003','Número digitado errado'));
  position=f.stock().positions.find(p=>p.id===receiptId);
  assert.equal(position.invoice.number,'3210');
  assert.equal(f.sheet().rows.find(row=>row[0]===receiptId)[7],original,'o recebimento original não muda');
});

test('recebimento lançado como inventário inicial recebe a nota depois, no histórico, sem mudar o registro original',()=>{
  const f=lifecycleFixture();
  const initialId=f.server.registrarInventarioInicialFarmacia(f.initial(f.productId)).id;
  const original=f.sheet().rows.find(row=>row[0]===initialId)[7];
  const result=f.server.registrarNotaRecebimentoFarmacia({studyId:'P1',restricted:false,requestId:'invoice-initial-0001',data:{receiptId:initialId,invoice:{number:'42246',sender:'Marken',unitValue:604.33},reason:'Recebimento lançado como inventário'}});
  const position=f.stock().positions.find(p=>p.id===initialId);
  assert.equal(position.origin,'initial');
  assert.equal(JSON.stringify(position.invoice),JSON.stringify({number:'42246',sender:'Marken',unitValue:604.33}));
  assert.equal(f.stock().movements.find(m=>m.id===result.id).data.receiptId,initialId);
  assert.equal(f.sheet().rows.find(row=>row[0]===initialId)[7],original);
});

test('nota do inventário inicial pode ter quantidade menor que a contada, sem mudar o estoque; recebimento não aceita',()=>{
  const f=lifecycleFixture();
  const initialId=f.server.registrarInventarioInicialFarmacia(f.initial(f.productId)).id;
  const send=(requestId,quantity,receiptId=initialId)=>()=>f.server.registrarNotaRecebimentoFarmacia({studyId:'P1',restricted:false,requestId,data:{receiptId,invoice:{number:'41931',sender:'Marken',unitValue:616.33,quantity},reason:'Nota com parte do lote'}});
  const writes=f.sheet().writes;
  assert.throws(send('invoice-qty-0001',11),/maior que a do inventário/);
  assert.throws(send('invoice-qty-0002',0),/positiva/);
  assert.throws(send('invoice-qty-0003',-1),/Quantidade inválida/);
  const receiptId=f.server.registrarRecebimentoFarmacia(f.receipt()).id;
  const afterReceipt=f.sheet().writes;
  assert.throws(send('invoice-qty-0004',1,receiptId),/só pode ser informada em entradas de inventário inicial/);
  assert.equal(f.sheet().writes,afterReceipt);
  assert.ok(afterReceipt>writes);
  send('invoice-qty-0005',2)();
  const position=f.stock().positions.find(p=>p.id===initialId);
  assert.equal(JSON.stringify(position.invoice),JSON.stringify({number:'41931',sender:'Marken',unitValue:616.33,quantity:2}));
  assert.equal(position.physical,10,'o estoque continua com a quantidade contada');
  f.server.registrarNotaRecebimentoFarmacia({studyId:'P1',restricted:false,requestId:'invoice-qty-0006',data:{receiptId:initialId,invoice:{number:'41931',sender:'Marken',unitValue:616.33,quantity:''},reason:'Vale o inventário inteiro'}});
  assert.equal(JSON.stringify(f.stock().positions.find(p=>p.id===initialId).invoice),JSON.stringify({number:'41931',sender:'Marken',unitValue:616.33}));
});

test('nota informada depois exige número, remetente, valor e motivo, e só vale para entradas do mesmo estoque',()=>{
  const f=lifecycleFixture();
  const receiptId=f.server.registrarRecebimentoFarmacia(f.receipt()).id;
  const writes=f.sheet().writes;
  const attempt=(data,n)=>()=>f.server.registrarNotaRecebimentoFarmacia({studyId:'P1',restricted:false,requestId:'invoice-invalid-000'+n,data});
  const ok={number:'1',sender:'Marken',unitValue:1};
  assert.throws(attempt({receiptId,invoice:{number:'',sender:'',unitValue:null},reason:'x'},1),/número da nota/);
  assert.throws(attempt({receiptId,invoice:ok,reason:''},2),/motivo/);
  assert.throws(attempt({receiptId,invoice:{number:'1',sender:'',unitValue:1},reason:'x'},3),/remetente/);
  assert.throws(attempt({receiptId:'FIN-inexistente',invoice:ok,reason:'x'},4),/Entrada não encontrada/);
  assert.throws(()=>f.server.registrarNotaRecebimentoFarmacia({studyId:'P1',restricted:true,requestId:'invoice-other-class',data:{receiptId,invoice:ok,reason:'x'}}),/Entrada não encontrada|configurado/);
  assert.equal(f.sheet().writes,writes);
});

test('mesma remessa e lote em itens diferentes da nota fiscal entram como recebimentos separados', () => {
  const f=lifecycleFixture(), invoice=(number,unitValue)=>({number,sender:'Distribuidora',unitValue});
  f.server.registrarRecebimentoFarmacia(f.receipt({physical:2,invoice:invoice('43594',310.95)}));
  f.server.registrarRecebimentoFarmacia({...f.receipt({physical:2,invoice:invoice('43594',295.4)}),requestId:'receipt-second-item'});
  assert.equal(f.stock().positions.length,2);
  assert.throws(()=>f.server.registrarRecebimentoFarmacia({...f.receipt({physical:2,invoice:invoice('43594',295.4)}),requestId:'receipt-same-item'}),/já foi registrado.*item/);
  assert.throws(()=>f.server.registrarRecebimentoFarmacia({...f.receipt({physical:2,invoice:invoice('',null)}),requestId:'receipt-no-invoice'}),/já foi registrado/);
  assert.equal(f.stock().positions.length,2);
});

test('estoque devolve nome e registro dos autores lendo Users uma vez, só da autorização', () => {
  const f=fixture();
  f.users.rows[1][6]='CRF-RS 12345';
  f.server.cadastrarProdutoFarmacia(f.product());
  const original=f.server.codexGetAllowedUsers_;let reads=0;
  f.server.codexGetAllowedUsers_=()=>{reads++;return original();};
  const data=f.server.getFarmaciaEstoque('P1',false);
  assert.equal(reads,1);
  assert.deepEqual(JSON.parse(JSON.stringify(data.authors)),{'farm@example.invalid':{name:'Farmácia',registration:'CRF-RS 12345'}});
  // E-mail fora de Users fica sem entrada (o documento mostra o e-mail); a busca ignora maiúsculas.
  const authors=f.server.farmaciaAuthors_([{author:'saiu@example.invalid'},{author:'FARM@example.invalid'}],{'farm@example.invalid':{name:'Farmácia',registroProfissional:''}});
  assert.deepEqual(JSON.parse(JSON.stringify(authors)),{'farm@example.invalid':{name:'Farmácia',registration:''}});
});
