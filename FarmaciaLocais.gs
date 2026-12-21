// Catálogo físico compartilhado. Não contém ocupação, estudos, produtos ou tratamentos; a persiana de projetos
// por equipamento (getFarmaciaProjetosPorEquipamento) deriva a ocupação dos ledgers, só com o rótulo do projeto.
var FARMACIA_LOCATIONS_SHEET_ = 'Farmacia_Locais_v1';
var FARMACIA_LOCATIONS_HEADERS_ = ['ID', 'Tipo', 'Request_ID', 'Registrado_em_JSON', 'Autor_JSON', 'Dados_JSON'];

function getFarmaciaCatalogo() {
  var access = codexAssertCanRead_();
  var catalog = farmaciaReadLocations_();
  return farmaciaCatalogSnapshot_(catalog, access);
}

function farmaciaCatalogSnapshot_(catalog, access) {
  return { locationsConfigured: catalog.configured, locationsCanManage: access.role === 'admin' || access.role === 'user',
    storageUnits: catalog.units };
}

function farmaciaTemperatureRange_(min, max) {
  if (min === null && max === null) return { min: null, max: null };
  if (typeof min !== 'number' || typeof max !== 'number' || !Number.isFinite(min) || !Number.isFinite(max) ||
      min < -200 || max > 100 || min >= max || !Number.isInteger(min * 10) || !Number.isInteger(max * 10)) {
    throw new Error('Informe limites de temperatura válidos, mínimo menor que máximo, com até uma casa decimal.');
  }
  return { min: min, max: max };
}

// Material sem faixa (bolsa, coletor) não tem exigência de conservação: as instruções são opcionais.
function farmaciaConservationData_(value, preserveLegacyReferences, material) {
  if (!value || typeof value !== 'object') throw new Error('Informe as condições de conservação.');
  var range = farmaciaTemperatureRange_(value.min, value.max);
  if (range.min === null && !material && !String(value.instructions || '').trim()) {
    throw new Error('Informe a faixa de temperatura ou as instruções de conservação do produto.');
  }
  var result = { min: range.min, max: range.max,
    instructions: farmaciaText_(value.instructions, 'as instruções de conservação', 500, range.min !== null || material === true) };
  if (preserveLegacyReferences) {
    ['source', 'version'].forEach(function(key) {
      if (Object.prototype.hasOwnProperty.call(value, key)) result[key] = farmaciaText_(value[key], key === 'source' ? 'a referência documental' : 'a versão da referência', key === 'source' ? 250 : 100);
    });
  }
  return result;
}

function farmaciaLocationData_(value) {
  value = value || {};
  if (['cabinet', 'refrigerator', 'freezer', 'other'].indexOf(value.type) === -1) throw new Error('Selecione o tipo de equipamento.');
  if (['active', 'maintenance', 'unavailable'].indexOf(value.status) === -1) throw new Error('Selecione uma situação válida.');
  if (!Array.isArray(value.positions) || !value.positions.length || value.positions.length > 100) throw new Error('Informe de 1 a 100 posições.');
  var positions = value.positions.map(function(position) { return farmaciaText_(position, 'a posição', 80); });
  if (new Set(positions.map(function(position) { return position.toLowerCase(); })).size !== positions.length) throw new Error('Há posições duplicadas.');
  var range = farmaciaTemperatureRange_(value.min, value.max);
  var result = { code: farmaciaText_(value.code, 'o código interno do equipamento', 60), type: value.type,
    model: farmaciaText_(value.model, 'o fabricante e modelo', 160, true), room: farmaciaText_(value.room, 'a sala', 120),
    min: range.min, max: range.max,
    sensor: farmaciaText_(value.sensor, 'o identificador do sensor', 100, true), status: value.status, positions: positions };
  // Opcional para preservar o JSON canônico dos registros anteriores no replay.
  if (Object.prototype.hasOwnProperty.call(value, 'layout')) {
    if (value.layout === null) result.layout = null;
    else {
      var layout = value.layout;
      if (!layout || !Number.isInteger(layout.columns) || !Number.isInteger(layout.drawersPerColumn) ||
          layout.columns < 1 || layout.drawersPerColumn < 1 || layout.columns * layout.drawersPerColumn !== positions.length) {
        throw new Error('Confira as colunas e gavetas/prateleiras por coluna: o total deve corresponder às posições cadastradas (até 100).');
      }
      result.layout = { columns: layout.columns, drawersPerColumn: layout.drawersPerColumn };
    }
  }
  return result;
}

function farmaciaLocationStatusData_(value) {
  value = value || {};
  if (['active', 'maintenance', 'unavailable'].indexOf(value.status) === -1 || !Number.isInteger(value.revision) || value.revision < 1) throw new Error('Situação ou revisão do equipamento inválida.');
  return { unitId: farmaciaText_(value.unitId, 'o equipamento', 100), revision: value.revision,
    status: value.status, reason: farmaciaText_(value.reason, 'o motivo da alteração', 250) };
}

function farmaciaProbeData_(value) {
  value = value || {};
  var result = { unitId: farmaciaText_(value.unitId, 'o equipamento da sonda', 100),
    code: farmaciaText_(value.code, 'o número interno da sonda', 80),
    serial: farmaciaText_(value.serial, 'o número de série da sonda', 120),
    model: farmaciaText_(value.model, 'o fabricante e modelo da sonda', 160),
    point: farmaciaText_(value.point, 'o ponto de instalação da sonda', 120, true) };
  if (Object.prototype.hasOwnProperty.call(value, 'calibration')) result.calibration = farmaciaCalibrationData_(value.calibration);
  return result;
}

// operation e certificateFile são opcionais para preservar o JSON canônico dos registros anteriores no replay.
// Registros antigos usavam status 'out_of_service' para a sonda fora de uso; com operation, a situação da
// calibração volta a ser só 'current' ou 'pending'.
function farmaciaCalibrationData_(value) {
  value = value || {};
  var hasOperation = Object.prototype.hasOwnProperty.call(value, 'operation');
  if ((hasOperation ? ['current', 'pending'] : ['current', 'pending', 'out_of_service']).indexOf(value.status) === -1) throw new Error('Selecione a situação da calibração.');
  if (hasOperation && ['in_use', 'out_of_service'].indexOf(value.operation) === -1) throw new Error('Informe se a sonda está em operação ou fora de operação.');
  var calibratedOn = value.calibratedOn ? farmaciaDate_(value.calibratedOn, 'a data da calibração') : '';
  var validUntil = value.validUntil ? farmaciaDate_(value.validUntil, 'a validade da calibração') : '';
  var certificate = farmaciaText_(value.certificate, 'o número do certificado de calibração', 250, value.status !== 'current');
  if ((value.status === 'current' && (!calibratedOn || !validUntil)) || calibratedOn > farmaciaToday_() ||
      (calibratedOn && validUntil && calibratedOn > validUntil)) throw new Error('Confira as datas da calibração e a validade documentada, sem presumir um prazo.');
  var result = {status:value.status,calibratedOn:calibratedOn,validUntil:validUntil,certificate:certificate,note:farmaciaText_(value.note,'a observação da calibração',500,true)};
  if (hasOperation) result.operation = value.operation;
  if (Object.prototype.hasOwnProperty.call(value, 'certificateFile')) {
    var file = value.certificateFile;
    if (!file || typeof file !== 'object' || typeof file.id !== 'string' || !/^[A-Za-z0-9_-]{10,200}$/.test(file.id)) throw new Error('Arquivo do certificado inválido. Envie o arquivo novamente.');
    result.certificateFile = {id:file.id,name:farmaciaText_(file.name,'o nome do arquivo do certificado',200)};
  }
  return result;
}

// Sonda fora de operação dispensa a revisão da calibração; a situação registrada continua no histórico.
function farmaciaProbeOperation_(calibration) {
  if (!calibration) return 'in_use';
  return calibration.operation || (calibration.status === 'out_of_service' ? 'out_of_service' : 'in_use');
}

function farmaciaCalibrationUpdateData_(value) {
  value = value || {};
  if (!Number.isInteger(value.revision) || value.revision < 1) throw new Error('Revisão da sonda inválida.');
  return {unitId:farmaciaText_(value.unitId,'o equipamento',100),probeId:farmaciaText_(value.probeId,'a sonda',100),revision:value.revision,calibration:farmaciaCalibrationData_(value.calibration)};
}

function farmaciaProbeDuplicate_(units, data) {
  return units.some(function(unit) {
    return unit.probes.some(function(probe) { return probe.code.toLowerCase() === data.code.toLowerCase() || probe.serial.toLowerCase() === data.serial.toLowerCase(); });
  });
}

function farmaciaReadLocations_() {
  // Catálogo compartilhado no mesmo arquivo. Leituras não criam schema.
  var ss = farmaciaStorage_();
  var sheet = ss && ss.getSheetByName(FARMACIA_LOCATIONS_SHEET_);
  var result = { configured: !!ss, ss: ss, sheet: sheet, units: [], records: [], rows: [] };
  if (!sheet || !sheet.getLastRow()) return result;
  var rows = sheet.getDataRange().getValues();
  return farmaciaParseLocationRows_(result, rows);
}

// Replaying validated rows in memory also prepares the post-write response without another Sheets read.
function farmaciaParseLocationRows_(result, rows) {
  result.rows = rows;
  if (rows[0].length !== FARMACIA_LOCATIONS_HEADERS_.length || FARMACIA_LOCATIONS_HEADERS_.some(function(header, i) { return rows[0][i] !== header; })) throw new Error('Estrutura do catálogo de locais divergente.');
  var ids = [], requests = [];
  try {
    rows.slice(1).forEach(function(row) {
      if (row.every(function(cell) { return cell === ''; })) return;
      var data = JSON.parse(row[5]), author = JSON.parse(row[4]), at = JSON.parse(row[3]);
      // Descontinuados no equipamento; aceita também registros antigos com campos vazios.
      var equipmentData = row[1] === 'UNIT' ? data : row[1] === 'CATALOG_EDIT' && data.kind === 'unit' ? data.values : null;
      if (equipmentData) { delete equipmentData.source; delete equipmentData.version; }
      if (typeof row[0] !== 'string' || !/^FLR-[A-Za-z0-9_-]+$/.test(row[0]) || ids.indexOf(row[0]) !== -1 ||
          typeof row[2] !== 'string' || !/^[A-Za-z0-9_-]{12,100}$/.test(row[2]) || requests.indexOf(row[2]) !== -1 ||
          typeof at !== 'string' || isNaN(Date.parse(at)) || new Date(at).toISOString() !== at ||
          typeof author !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(author)) throw new Error('Registro inválido.');
      ids.push(row[0]); requests.push(row[2]);
      if (row[1] === 'UNIT') {
        if (JSON.stringify(farmaciaLocationData_(data)) !== JSON.stringify(data) || result.units.some(function(unit) { return unit.code.toLowerCase() === data.code.toLowerCase(); })) throw new Error('Equipamento inválido.');
        result.units.push(Object.assign({ id: row[0], revision: 1, author: author, registeredAt: at, probes: [] }, data));
      } else if (row[1] === 'PROBE') {
        if (JSON.stringify(farmaciaProbeData_(data)) !== row[5] || farmaciaProbeDuplicate_(result.units, data)) throw new Error('Sonda inválida ou duplicada.');
        var equipment = result.units.find(function(item) { return item.id === data.unitId; });
        if (!equipment) throw new Error('Equipamento da sonda não encontrado.');
        equipment.probes.push(Object.assign({id:row[0],revision:1,author:author,registeredAt:at,calibrationAuthor:author,calibrationRegisteredAt:at,calibrationHistory:[]},data));
      } else if (row[1] === 'CALIBRATION') {
        if (JSON.stringify(farmaciaCalibrationUpdateData_(data)) !== row[5]) throw new Error('Calibração inválida.');
        var owner = result.units.find(function(item) { return item.id === data.unitId; });
        var probe = owner && owner.probes.find(function(item) { return item.id === data.probeId; });
        if (!probe || probe.deleted || probe.revision !== data.revision) throw new Error('Revisão da sonda inválida.');
        if (probe.calibration) probe.calibrationHistory.unshift({calibration:probe.calibration,author:probe.calibrationAuthor || probe.author,registeredAt:probe.calibrationRegisteredAt || probe.registeredAt});
        probe.calibrationAuthor = author; probe.calibrationRegisteredAt = at;
        probe.calibration = data.calibration; probe.revision++; probe.author = author; probe.registeredAt = at;
      } else if (row[1] === 'CATALOG_EDIT' || row[1] === 'CATALOG_DELETE') {
        if (JSON.stringify(farmaciaCatalogChangeData_(data,row[1])) !== JSON.stringify(data)) throw new Error('Alteração inválida.');
        farmaciaApplyCatalogChange_(result.units,data,row[1],author,at);
      } else if (row[1] === 'STATUS') {
        if (JSON.stringify(farmaciaLocationStatusData_(data)) !== row[5]) throw new Error('Situação inválida.');
        var unit = result.units.find(function(item) { return item.id === data.unitId; });
        if (!unit || unit.deleted || unit.revision !== data.revision) throw new Error('Revisão inválida.');
        unit.status = data.status; unit.revision++; unit.author = author; unit.registeredAt = at;
      } else throw new Error('Tipo inválido.');
      result.records.push({ id: row[0], type: row[1], requestId: row[2], dataJson: row[5] });
    });
  } catch (error) {
    // eslint-disable-next-line preserve-caught-error -- Não expor o conteúdo bruto de registros inconsistentes.
    throw new Error('Registros do catálogo de locais inconsistentes. Revise o arquivo.');
  }
  result.units.forEach(function(unit) {
    unit.probes.forEach(function(probe) {
      var calibration = probe.calibration;
      probe.operationStatus = farmaciaProbeOperation_(calibration);
      probe.calibrationStatus = probe.operationStatus === 'out_of_service' ? 'out_of_service' : !calibration ? 'pending' : calibration.status === 'current' && calibration.validUntil < farmaciaToday_() ? 'expired' : calibration.status;
    });
  });
  return result;
}

function farmaciaWriteLocation_(payload, type) {
  payload = payload || {};
  var operation = 'farmacia-location-' + type, startedAt = Date.now(), success = false, rowCount = 0;
  try {
  var result = codexWithDocumentLock_(operation, function() {
    var access = codexAssertCanWrite_('farmacia-location-' + type, 'Farmacia_Locais');
    var readStartedAt = Date.now();
    var catalog = farmaciaReadLocations_();
    rowCount = catalog.records.length;
    codexLogPerformance_(operation, 'read_catalog', Date.now() - readStartedAt, { rowCount: rowCount }, true);
    if (!catalog.configured) throw new Error('Catálogo de locais ainda não configurado.');
    var requestId = farmaciaText_(payload.requestId, 'o identificador da operação', 100);
    farmaciaAssertRequestId_(requestId);
    var data = type === 'CATALOG_EDIT' || type === 'CATALOG_DELETE' ? farmaciaCatalogChangeData_(payload.data,type) : type === 'UNIT' ? farmaciaLocationData_(payload.data) : type === 'PROBE' ? farmaciaProbeData_(payload.data) : type === 'CALIBRATION' ? farmaciaCalibrationUpdateData_(payload.data) : farmaciaLocationStatusData_(payload.data);
    var dataJson = JSON.stringify(data);
    var previous = catalog.records.find(function(record) { return record.requestId === requestId; });
    if (previous) {
      if (previous.type !== type || previous.dataJson !== dataJson) throw new Error('Esta operação já foi usada com outros dados.');
      return { ok: true, id: previous.id, repeated: true, catalog: farmaciaCatalogSnapshot_(catalog, access) };
    }
    if (type === 'UNIT' && catalog.units.some(function(unit) { return unit.code.toLowerCase() === data.code.toLowerCase(); })) throw new Error('Código de equipamento já cadastrado.');
    if (type === 'PROBE') {
      if (!data.calibration) throw new Error('Informe a situação de calibração da sonda.');
      if (!catalog.units.some(function(unit) { return unit.id === data.unitId && !unit.deleted; })) throw new Error('Equipamento da sonda não encontrado.');
      if (farmaciaProbeDuplicate_(catalog.units, data)) throw new Error('Número interno ou número de série da sonda já cadastrado em um equipamento.');
    }
    if (type === 'CALIBRATION') {
      var owner = catalog.units.find(function(item) { return item.id === data.unitId; });
      var probe = owner && owner.probes.find(function(item) { return item.id === data.probeId; });
      if (!probe || probe.revision !== data.revision) throw new Error('A sonda mudou. Atualize o estoque antes de alterar a calibração.');
    }
    if (type === 'STATUS') {
      var unit = catalog.units.find(function(item) { return item.id === data.unitId; });
      if (!unit || unit.revision !== data.revision) throw new Error('O equipamento mudou. Atualize o estoque antes de alterar sua situação.');
    }
    if (type === 'CATALOG_EDIT' || type === 'CATALOG_DELETE') farmaciaApplyCatalogChange_(catalog.units,data,type,access.userEmail,new Date().toISOString());
    var id = 'FLR-' + Utilities.getUuid();
    if (catalog.records.some(function(record) { return record.id === id; })) throw new Error('Identificador não exclusivo. Tente novamente.');
    var row = [id, type, requestId, JSON.stringify(new Date().toISOString()), JSON.stringify(access.userEmail), dataJson];
    var rows = catalog.rows.length ? catalog.rows.concat([row]) : [FARMACIA_LOCATIONS_HEADERS_.slice(), row];
    var updated = farmaciaParseLocationRows_({ configured: true, units: [], records: [] }, rows);
    var snapshot = farmaciaCatalogSnapshot_(updated, access);
    var persistStartedAt = Date.now();
    var sheet = catalog.sheet || catalog.ss.insertSheet(FARMACIA_LOCATIONS_SHEET_);
    var lastRow = catalog.rows.length;
    if (!lastRow) sheet.getRange(1, 1, 2, row.length).setValues([FARMACIA_LOCATIONS_HEADERS_.slice(), row]);
    else sheet.getRange(lastRow + 1, 1, 1, row.length).setValues([row]);
    codexLogPerformance_(operation, 'persist', Date.now() - persistStartedAt, { rowCount: rowCount + 1 }, true);
    return { ok: true, id: id, repeated: false, catalog: snapshot };
  }, { lockScope: 'farmacia', operation: operation });
  success = true;
  return result;
  } finally {
    codexLogPerformance_(operation, 'total', Date.now() - startedAt, { rowCount: rowCount }, success);
  }
}

function cadastrarLocalFarmacia(payload) {
  return farmaciaWriteLocation_(payload, 'UNIT');
}

function atualizarSituacaoLocalFarmacia(payload) {
  return farmaciaWriteLocation_(payload, 'STATUS');
}

function cadastrarSondaFarmacia(payload) {
  return farmaciaWriteLocation_(payload, 'PROBE');
}

function atualizarCalibracaoSondaFarmacia(payload) {
  return farmaciaWriteLocation_(payload, 'CALIBRATION');
}

// Certificados de calibração das sondas ficam na pasta central (propriedade do script, com o ID ou o link).
// O envio vem antes da gravação da calibração e fora do lock: a gravação só guarda o ID e o nome do arquivo.
var FARMACIA_CALIBRACAO_PASTA_PROP_ = 'FARMACIA_CALIBRACAO_PASTA_ID';
var FARMACIA_CALIBRACAO_MAX_BYTES_ = 10 * 1024 * 1024;

function farmaciaCalibracaoPasta_() {
  var valor;
  try { valor = String(PropertiesService.getScriptProperties().getProperty(FARMACIA_CALIBRACAO_PASTA_PROP_) || '').trim(); } catch (erro) { valor = ''; }
  var url = valor.match(/\/folders\/([A-Za-z0-9_-]{10,})/);
  var id = url ? url[1] : /^[A-Za-z0-9_-]{10,}$/.test(valor) ? valor : '';
  if (!id) throw new Error('A pasta dos certificados de calibração não está configurada (propriedade ' + FARMACIA_CALIBRACAO_PASTA_PROP_ + '). Fale com quem administra o app.');
  try {
    var pasta = DriveApp.getFolderById(id);
    pasta.getName();
    return pasta;
  } catch (erro) {
    // eslint-disable-next-line preserve-caught-error -- O erro do Drive não diz o que fazer; a mensagem diz.
    throw new Error('Sem acesso à pasta dos certificados de calibração no Drive. Peça acesso de edição a quem administra a pasta.');
  }
}

function farmaciaCalibracaoTipoArquivo_(bytes) {
  // Assinatura dos primeiros bytes; base64Decode devolve bytes com sinal no Apps Script.
  function comeca(assinatura) { return assinatura.every(function(valor, i) { return bytes.length > i && (bytes[i] & 255) === valor; }); }
  if (comeca([0x25, 0x50, 0x44, 0x46, 0x2d])) return { mime: 'application/pdf', ext: 'pdf' };
  if (comeca([0xff, 0xd8, 0xff])) return { mime: 'image/jpeg', ext: 'jpg' };
  if (comeca([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: 'image/png', ext: 'png' };
  return null;
}

// payload: { unitId, probeId, certificate, base64 }. Devolve { id, name } para a calibração.
function enviarCertificadoCalibracaoFarmacia(payload) {
  codexAssertCanWrite_('farmacia-calibration-certificate', 'Farmacia_Locais');
  payload = payload || {};
  var catalog = farmaciaReadLocations_();
  var unit = catalog.units.find(function(item) { return item.id === payload.unitId && !item.deleted; });
  var probe = unit && unit.probes.find(function(item) { return item.id === payload.probeId && !item.deleted; });
  if (payload.probeId && !probe) throw new Error('Sonda não encontrada. Atualize o estoque.');
  if (!unit) throw new Error('Equipamento da sonda não encontrado.');
  var codigo = probe ? probe.code : farmaciaText_(payload.probeCode, 'o número interno da sonda', 80);
  var numero = farmaciaText_(payload.certificate, 'o número do certificado de calibração', 250, true);
  // Decisão de 18/12/2026: o nome leva a data da calibração (não a do envio); sem data informada, fica sem data.
  var calibradaEm = payload.calibratedOn ? farmaciaDate_(payload.calibratedOn, 'a data da calibração') : '';
  var base64 = String(payload.base64 || '');
  if (!base64) throw new Error('Escolha o arquivo do certificado.');
  if (base64.length > Math.ceil(FARMACIA_CALIBRACAO_MAX_BYTES_ / 3) * 4) throw new Error('O certificado deve ter no máximo 10 MB.');
  var bytes = Utilities.base64Decode(base64);
  var tipo = farmaciaCalibracaoTipoArquivo_(bytes);
  if (!tipo) throw new Error('Envie o certificado em PDF, JPG ou PNG.');
  var nome = [unit.code, codigo, numero ? 'Certificado ' + numero : 'Certificado', calibradaEm].filter(Boolean).join(' - ')
    .replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 190) + '.' + tipo.ext;
  var arquivo = farmaciaCalibracaoPasta_().createFile(Utilities.newBlob(bytes, tipo.mime, nome));
  return { ok: true, file: { id: arquivo.getId(), name: nome } };
}

function farmaciaStorageCheck_(product, position, units) {
  var ref = position.locationRef;
  var unit = ref && units.find(function(item) { return item.id === ref.unitId; });
  if (!unit || unit.positions.indexOf(ref.position) === -1) return { status: 'pending', message: 'Localização histórica ou sem vínculo com o catálogo. Conferir.' };
  if (unit.status !== 'active') return { status: 'unavailable', message: 'Equipamento em manutenção ou indisponível. Revisar armazenamento.' };
  var storage = product.storage;
  // Decisão de 18/12/2026: material sem faixa de temperatura (bolsa, coletor) não pede conferência em qualquer
  // equipamento ativo, inclusive armário sem faixa. Medicamento sem faixa continua pendente.
  if (product.category === 'material' && storage && storage.min === null) return { status: 'compatible', message: 'Material sem exigência de temperatura.' };
  // 18/12/2026: a mensagem diz qual lado não tem faixa; com o produto em 15–30 °C num armário sem faixa, o aviso
  // antigo parecia dizer que o produto estava sem temperatura.
  if (!storage || storage.min === null) return { status: 'pending', message: 'Faixa de temperatura não definida no produto. Conferir condições de conservação.' };
  if (unit.min === null) return { status: 'pending', message: 'Faixa de temperatura não definida no equipamento. Conferir se ele atende à conservação do produto.' };
  if (unit.min < storage.min || unit.max > storage.max) return { status: 'incompatible', message: 'Faixa do equipamento incompatível com a faixa do produto. Revisar armazenamento.' };
  return { status: 'compatible', message: 'Faixas cadastradas compatíveis. Não comprova temperatura medida nem outras condições.' };
}

// Persiana da aba Equipamentos: projetos com saldo físico em cada equipamento. Decisão de 03/12/2026: saber que
// um projeto tem material no equipamento não quebra o cego, então vale o mesmo público do catálogo. Devolve só o
// rótulo do projeto, sem lote, quantidade, posição ou classe; o estoque comum e o restrito do estudo viram um projeto.
// Uma leitura em lote de todos os ledgers (como nas notas fiscais); o cliente guarda o resultado enquanto está na aba.
function getFarmaciaProjetosPorEquipamento() {
  var operacao = 'getFarmaciaProjetosPorEquipamento';
  codexAssertCanRead_();
  var ss = farmaciaStorage_();
  var escopos = {};
  codexMeasurePerformance_(operacao, 'catalogo_estudos', {}, function() { return codexFarmaciaStudyCatalog_(); }).forEach(function(study) {
    escopos[farmaciaLedgerSheetName_(study.id)] = { id: study.id, label: String(study.nome || study.codigo || study.id) };
  });
  escopos[farmaciaLedgerSheetName_(FARMACIA_COMMON_SCOPE_)] = { id: FARMACIA_COMMON_SCOPE_, label: 'Geral', common: true };
  var nomes = ss.getSheets().map(function(sheet) { return sheet.getName(); }).filter(function(nome) { return Object.prototype.hasOwnProperty.call(escopos, nome); });
  var ledgers = codexMeasurePerformance_(operacao, 'ledgers_farmacia', { rowCount: nomes.length }, function() { return medNfLerLedgers_(ss, nomes); });
  var porEquipamento = {}, semReferencia = [], ilegiveis = 0;
  function marcar(unitId, escopo) {
    var lista = Object.prototype.hasOwnProperty.call(porEquipamento, unitId) ? porEquipamento[unitId] : (porEquipamento[unitId] = []);
    if (!lista.some(function(item) { return item.id === escopo.id; })) lista.push({ id: escopo.id, label: escopo.label, common: escopo.common === true });
  }
  nomes.forEach(function(nome, indice) {
    var escopo = escopos[nome], rows = ledgers[indice] || [], escopoJson = JSON.stringify(escopo.id);
    if (rows.length < 2) return;
    try {
      [false, true].forEach(function(restricted) {
        if (!rows.some(function(row, i) { return i > 0 && row[2] === escopoJson && row[3] === restricted; })) return;
        farmaciaParseLedgerRows_({ studyId: escopo.id, restricted: restricted }, null, rows).positions.forEach(function(position) {
          if (!(position.physical > 0)) return;
          if (position.locationRef && position.locationRef.unitId) marcar(position.locationRef.unitId, escopo);
          else if (position.location) semReferencia.push({ location: String(position.location), escopo: escopo });
        });
      });
    } catch (error) {
      // Estoque inconsistente não derruba a persiana dos demais; o cliente avisa que a lista pode estar incompleta.
      ilegiveis++;
    }
  });
  // Entradas antigas sem referência ao catálogo: o rótulo gravado pelo servidor é "código → posição".
  if (semReferencia.length) {
    var units = codexMeasurePerformance_(operacao, 'catalogo_locais', {}, function() { return farmaciaReadLocations_().units; });
    semReferencia.forEach(function(item) {
      var unit = units.find(function(candidate) { return !candidate.deleted && item.location.indexOf(candidate.code + ' → ') === 0; });
      if (unit) marcar(unit.id, item.escopo);
    });
  }
  Object.keys(porEquipamento).forEach(function(unitId) {
    porEquipamento[unitId].sort(function(a, b) { return (a.common ? 1 : 0) - (b.common ? 1 : 0) || a.label.localeCompare(b.label, 'pt-BR', { sensitivity: 'base', numeric: true }); });
  });
  return { units: porEquipamento, incomplete: ilegiveis > 0 };
}
