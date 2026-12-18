'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runFiles } = require('./helpers/load-app-script');
const { FakeSheet, FakeSpreadsheet } = require('./helpers/fake-spreadsheet');

const FOLDER_ID = '15nYHrOky5pFb6-MUXxV4dsOkDMSwzEdJ';

function fixture(options = {}) {
  const sheet = new FakeSheet('Farmacia_Locais_v1', []);
  const ss = new FakeSpreadsheet({ Farmacia_Locais_v1:sheet });
  const state = { uuid:0, allowed:true, created:[], property:options.property === undefined ? FOLDER_ID : options.property };
  const server = runFiles(['FarmaciaEstoque.gs', 'FarmaciaLocais.gs'], {
    Utilities:{
      getUuid:() => 'cert-' + (++state.uuid),
      base64Decode:value => Array.from(Buffer.from(value, 'base64')).map(b => (b > 127 ? b - 256 : b)),
      newBlob:(bytes, mime, name) => ({ bytes, mime, name })
    },
    PropertiesService:{ getScriptProperties:() => ({ getProperty:key => (key === 'FARMACIA_CALIBRACAO_PASTA_ID' ? state.property : null) }) },
    DriveApp:{ getFolderById:id => {
      if (id !== FOLDER_ID) throw new Error('not found');
      return { getName:() => 'Certificados', createFile:blob => { state.created.push(blob); return { getId:() => 'FILE-' + state.created.length + '-abcdefghij' }; } };
    } },
    codexWithDocumentLock_:(label, callback) => callback(),
    codexAssertCanWrite_:() => {
      if (!state.allowed) throw new Error('Acesso negado');
      return { role:'admin', userEmail:'admin@example.invalid' };
    },
    codexLogPerformance_:() => {}
  });
  server.farmaciaStorage_ = () => ss;
  server.farmaciaToday_ = () => '2026-12-18';
  const unit = server.cadastrarLocalFarmacia({ requestId:'cert-unit-0000001', data:{
    code:'GEL-01',type:'refrigerator',model:'Modelo',room:'Sala',min:2,max:8,sensor:'',status:'active',positions:['P1']
  } });
  return { server, sheet, state, unitId:unit.id };
}

function probePayload(unitId, calibration) {
  return { requestId:'cert-probe-0000001', data:{ unitId, code:'S1', serial:'SER1', model:'Modelo', point:'', calibration } };
}

const pdf = Buffer.from('%PDF-1.7\nconteudo').toString('base64');

test('registro antigo com calibração "fora de uso" continua lendo e vira sonda fora de operação', () => {
  const f = fixture();
  const probe = f.server.cadastrarSondaFarmacia(probePayload(f.unitId, { status:'out_of_service', calibratedOn:'', validUntil:'', certificate:'', note:'' }));
  const saved = f.server.farmaciaReadLocations_().units[0].probes[0];
  assert.equal(saved.id, probe.id);
  assert.equal(saved.operationStatus, 'out_of_service');
  assert.equal(saved.calibrationStatus, 'out_of_service');
});

test('operação e arquivo do certificado entram na calibração e no histórico', () => {
  const f = fixture();
  const probe = f.server.cadastrarSondaFarmacia(probePayload(f.unitId, { status:'pending', operation:'in_use', calibratedOn:'', validUntil:'', certificate:'', note:'' }));
  const file = { id:'FILE-1-abcdefghij', name:'GEL-01 - S1 - Certificado 123 - 2026-12-18.pdf' };
  const result = f.server.atualizarCalibracaoSondaFarmacia({ requestId:'cert-calib-0000001', data:{ unitId:f.unitId, probeId:probe.id, revision:1,
    calibration:{ status:'current', operation:'in_use', calibratedOn:'2026-12-10', validUntil:'2027-12-10', certificate:'123', note:'', certificateFile:file } } });
  const current = result.catalog.storageUnits[0].probes[0];
  assert.equal(current.calibrationStatus, 'current');
  assert.equal(current.operationStatus, 'in_use');
  assert.equal(JSON.stringify(current.calibration.certificateFile), JSON.stringify(file));
  const out = f.server.atualizarCalibracaoSondaFarmacia({ requestId:'cert-calib-0000002', data:{ unitId:f.unitId, probeId:probe.id, revision:2,
    calibration:{ status:'current', operation:'out_of_service', calibratedOn:'2026-12-10', validUntil:'2027-12-10', certificate:'123', note:'', certificateFile:file } } });
  const reread = f.server.farmaciaReadLocations_().units[0].probes[0];
  assert.equal(out.catalog.storageUnits[0].probes[0].calibrationStatus, 'out_of_service');
  assert.equal(reread.calibrationStatus, 'out_of_service');
  assert.equal(JSON.stringify(reread.calibrationHistory[0].calibration.certificateFile), JSON.stringify(file));
});

test('com operação informada, situação "fora de uso" e arquivo inválido são recusados', () => {
  const f = fixture();
  assert.throws(() => f.server.cadastrarSondaFarmacia(probePayload(f.unitId, { status:'out_of_service', operation:'out_of_service', calibratedOn:'', validUntil:'', certificate:'', note:'' })), /situação da calibração/);
  assert.throws(() => f.server.cadastrarSondaFarmacia(probePayload(f.unitId, { status:'pending', operation:'parada', calibratedOn:'', validUntil:'', certificate:'', note:'' })), /em operação/);
  assert.throws(() => f.server.cadastrarSondaFarmacia(probePayload(f.unitId, { status:'pending', operation:'in_use', calibratedOn:'', validUntil:'', certificate:'', note:'', certificateFile:{ id:'../x', name:'a.pdf' } })), /Arquivo do certificado/);
  assert.throws(() => f.server.cadastrarSondaFarmacia(probePayload(f.unitId, { status:'current', operation:'in_use', calibratedOn:'2026-12-01', validUntil:'2027-12-01', certificate:'', note:'' })), /número do certificado/);
  assert.equal(f.sheet.writes, 1);
});

test('certificado vai para a pasta configurada com nome do equipamento, sonda e número', () => {
  const f = fixture();
  const probe = f.server.cadastrarSondaFarmacia(probePayload(f.unitId, { status:'pending', operation:'in_use', calibratedOn:'', validUntil:'', certificate:'', note:'' }));
  const sent = f.server.enviarCertificadoCalibracaoFarmacia({ unitId:f.unitId, probeId:probe.id, certificate:'CAL/2026-55', calibratedOn:'2026-03-10', base64:pdf });
  // Data da calibração, não a do envio (farmaciaToday_ = 2026-12-18).
  assert.equal(sent.file.name, 'GEL-01 - S1 - Certificado CAL-2026-55 - 2026-03-10.pdf');
  assert.equal(f.state.created[0].mime, 'application/pdf');
  const newProbe = f.server.enviarCertificadoCalibracaoFarmacia({ unitId:f.unitId, probeCode:'S2', certificate:'', base64:Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString('base64') });
  assert.equal(newProbe.file.name, 'GEL-01 - S2 - Certificado.jpg');
  assert.throws(() => f.server.enviarCertificadoCalibracaoFarmacia({ unitId:f.unitId, probeId:probe.id, certificate:'1', calibratedOn:'10/03/2026', base64:pdf }), /data da calibração/);
});

test('envio do certificado exige permissão, pasta configurada e PDF/imagem', () => {
  const f = fixture();
  assert.throws(() => f.server.enviarCertificadoCalibracaoFarmacia({ unitId:f.unitId, probeCode:'S1', certificate:'1', base64:Buffer.from('texto').toString('base64') }), /PDF, JPG ou PNG/);
  f.state.allowed = false;
  assert.throws(() => f.server.enviarCertificadoCalibracaoFarmacia({ unitId:f.unitId, probeCode:'S1', certificate:'1', base64:pdf }), /Acesso negado/);
  f.state.allowed = true;
  f.state.property = '';
  assert.throws(() => f.server.enviarCertificadoCalibracaoFarmacia({ unitId:f.unitId, probeCode:'S1', certificate:'1', base64:pdf }), /FARMACIA_CALIBRACAO_PASTA_ID/);
  f.state.property = 'https://drive.google.com/drive/folders/' + FOLDER_ID + '?usp=drive_link';
  assert.equal(f.server.enviarCertificadoCalibracaoFarmacia({ unitId:f.unitId, probeCode:'S1', certificate:'1', base64:pdf }).ok, true);
  assert.equal(f.state.created.length, 1);
});
