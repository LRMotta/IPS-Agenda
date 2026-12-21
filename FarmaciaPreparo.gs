// Protocolo de preparo do estudo (21/12/2026): substitui o cabeçalho e as instruções da planilha de dispensação.
// Cada revisão é um registro novo e completo (PREP_PROTOCOL) no ledger do estudo e da classe: a versão é a ordem
// da revisão, e o histórico fica com autor, data e motivo. Nada é apagado nem reescrito.
var FARMACIA_PREP_WORKSHEETS_ = ['ips', 'sponsor'];
var FARMACIA_PREP_LOGS_ = ['', 'physical', 'electronic', 'both'];
var FARMACIA_PREP_MAX_LINES_ = 20;
var FARMACIA_PREP_MAX_SUPPLIES_ = 30;
// Uma célula do Sheets aceita 50.000 caracteres; a folga cobre o motivo e o crescimento do registro.
var FARMACIA_PREP_MAX_JSON_ = 45000;
// [campo, rótulo na mensagem de erro, limite]
var FARMACIA_PREP_HEADER_FIELDS_ = [['manualReference', 'a referência do Manual de Farmácia', 200], ['manualVersion', 'a versão do manual', 60],
  ['preparationSite', 'o local de preparo', 120], ['routes', 'as vias de administração', 200], ['schedule', 'a observação do esquema', 500],
  ['cycles', 'os ciclos', 120], ['cycleInterval', 'o intervalo de ciclo', 120], ['instructionNotes', 'a observação das instruções', 1000],
  ['worksheetReference', 'a referência do worksheet', 300], ['labelRule', 'a regra da etiqueta', 200], ['labelNote', 'a observação da etiqueta', 500],
  ['irtSystem', 'o sistema IWRS/IRT', 120], ['irtActions', 'as ações no IRT', 1000], ['logDescription', 'a descrição dos LOGs', 500],
  ['evolution', 'a evolução', 1000], ['notes', 'a observação geral', 1000]];
var FARMACIA_PREP_LINE_FIELDS_ = [['route', 'a via / identificação da linha', 120], ['medicine', 'o medicamento', 300], ['dose', 'a dose', 300],
  ['presentation', 'a apresentação', 300], ['diluent', 'o diluente', 300], ['reconstitution', 'a reconstituição', 500],
  ['equilibrationTime', 'o tempo de equilíbrio', 200], ['infusionSet', 'o equipo / filtro', 300], ['infusionTime', 'o tempo de infusão', 200],
  ['storage', 'o armazenamento', 300], ['stability', 'a estabilidade / BUD', 500], ['concentration', 'a concentração final', 200],
  ['requiredTimes', 'os horários obrigatórios', 500]];

function farmaciaPrepBoolean_(value, label) {
  if (typeof value !== 'boolean') throw new Error('Informe ' + label + '.');
  return value;
}

// Texto opcional sem caracteres de controle (a colagem da planilha pode trazê-los); quebras de linha são preservadas.
function farmaciaPrepText_(value, label, max, required) {
  var text = farmaciaText_(value, label, max, !required);
  // eslint-disable-next-line no-control-regex -- A faixa de controle é justamente o que se recusa.
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) throw new Error('Informe ' + label + ' sem caracteres inválidos.');
  return text;
}

// Normalização única para a gravação e para o replay: chaves em ordem fixa e campos vazios como texto vazio.
function farmaciaPrepContentData_(value) {
  value = value || {};
  var result = {};
  FARMACIA_PREP_HEADER_FIELDS_.forEach(function(field) { result[field[0]] = farmaciaPrepText_(value[field[0]], field[1], field[2]); });
  result.effectiveOn = value.effectiveOn ? farmaciaDate_(value.effectiveOn, 'a data de vigência') : '';
  result.requiresPreparation = farmaciaPrepBoolean_(value.requiresPreparation, 'se o estudo exige preparo / manipulação');
  if (FARMACIA_PREP_WORKSHEETS_.indexOf(value.worksheetMode) === -1) throw new Error('Selecione o tipo de worksheet do estudo.');
  result.worksheetMode = value.worksheetMode;
  if (result.worksheetMode === 'sponsor' && !result.worksheetReference) throw new Error('Informe a referência do worksheet do patrocinador (documento, versão ou anexo).');
  if (FARMACIA_PREP_LOGS_.indexOf(value.logType || '') === -1) throw new Error('Selecione um tipo de LOG válido.');
  result.logType = value.logType || '';
  result.showArm = farmaciaPrepBoolean_(value.showArm, 'se a ficha pode exibir o braço / tratamento');
  if (!Array.isArray(value.lines) || value.lines.length > FARMACIA_PREP_MAX_LINES_) throw new Error('Informe até ' + FARMACIA_PREP_MAX_LINES_ + ' linhas de instrução.');
  if (!value.lines.length && result.worksheetMode === 'ips') throw new Error('Inclua ao menos uma linha de instrução de preparo.');
  result.lines = value.lines.map(function(line, index) {
    line = line || {};
    var where = ' na linha ' + (index + 1), item = {};
    FARMACIA_PREP_LINE_FIELDS_.forEach(function(field) { item[field[0]] = farmaciaPrepText_(line[field[0]], field[1] + where, field[2], field[0] === 'medicine'); });
    item.doubleCheck = farmaciaPrepBoolean_(line.doubleCheck, 'se há dupla checagem' + where);
    if (!Array.isArray(line.supplies) || line.supplies.length > FARMACIA_PREP_MAX_SUPPLIES_) throw new Error('Informe até ' + FARMACIA_PREP_MAX_SUPPLIES_ + ' insumos' + where + '.');
    item.supplies = line.supplies.map(function(name) { return farmaciaPrepText_(name, 'o insumo' + where, 160, true); });
    return item;
  });
  return result;
}

function farmaciaPrepProtocolData_(value) {
  value = value || {};
  // revision: ID da revisão que esta substitui; vazio na primeira.
  return { revision: farmaciaText_(value.revision, 'a revisão do protocolo', 100, true), reason: farmaciaPrepText_(value.reason, 'o motivo da revisão', 500),
    content: farmaciaPrepContentData_(value.content) };
}

// Determinístico no replay: depende só dos registros anteriores do mesmo escopo.
function farmaciaApplyPrepProtocol_(ledger, record) {
  if (ledger.common) throw new Error('O protocolo de preparo é do estudo; o estoque Geral não tem.');
  var current = ledger.prepProtocols[ledger.prepProtocols.length - 1];
  if (record.data.revision !== (current ? current.id : '')) throw new Error('O protocolo de preparo mudou. Atualize a tela e confira a versão atual antes de salvar.');
  ledger.prepProtocols.push(record);
}

// Versão vigente completa e histórico leve. Mesma leitura do estoque, já restrita ao estudo e à classe autorizados.
function farmaciaPrepProtocolView_(records) {
  records = records || [];
  if (!records.length) return null;
  var history = records.map(function(record, index) {
    return { version: index + 1, registeredAt: record.registeredAt, author: record.author, reason: record.data.reason };
  });
  var last = records[records.length - 1];
  return { id: last.id, version: records.length, registeredAt: last.registeredAt, author: last.author, content: last.data.content, history: history.reverse() };
}

function salvarProtocoloPreparoFarmacia(payload) {
  payload = payload || {};
  return codexWithDocumentLock_('farmacia-prep-protocol', function() {
    // Só o Responsável pela Farmácia edita; autorização revalidada dentro da seção protegida.
    var context = farmaciaContext_(payload.studyId, payload.restricted, 'manage');
    if (context.studyId === FARMACIA_COMMON_SCOPE_) throw new Error('O protocolo de preparo é do estudo; o estoque Geral não tem.');
    if (!context.ss) throw new Error('Armazenamento deste estudo e classe ainda não configurado.');
    var requestId = farmaciaText_(payload.requestId, 'o identificador da operação', 100);
    farmaciaAssertRequestId_(requestId);
    var data = farmaciaPrepProtocolData_(payload.data), dataJson = JSON.stringify(data);
    if (dataJson.length > FARMACIA_PREP_MAX_JSON_) throw new Error('O protocolo ficou grande demais para ser gravado. Resuma os textos ou reduza as linhas.');
    var ledger = farmaciaReadLedger_(context);
    var previous = ledger.records.find(function(record) { return record.requestId === requestId; });
    if (previous) {
      if (previous.type !== 'PREP_PROTOCOL' || previous.dataJson !== dataJson) throw new Error('Esta operação já foi usada com outros dados.');
      return { ok: true, id: previous.id, repeated: true };
    }
    var current = ledger.prepProtocols[ledger.prepProtocols.length - 1];
    var record = { id: 'FPP-' + Utilities.getUuid(), type: 'PREP_PROTOCOL', data: data, registeredAt: new Date().toISOString(), author: context.access.userEmail };
    if (ledger.records.some(function(item) { return item.id === record.id; })) throw new Error('Não foi possível gerar um identificador único. Tente novamente.');
    farmaciaApplyPrepProtocol_(ledger, record);
    if (current && !data.reason) throw new Error('Informe o motivo da revisão do protocolo.');
    if (current && JSON.stringify(current.data.content) === JSON.stringify(data.content)) throw new Error('Nenhum campo do protocolo foi alterado.');
    var row = [record.id, record.type, JSON.stringify(context.studyId), context.restricted, requestId,
      JSON.stringify(record.registeredAt), JSON.stringify(record.author), dataJson];
    farmaciaAssertLedgerRowReplayable_(context, ledger, row);
    var sheet = ledger.sheet || context.ss.insertSheet(farmaciaLedgerSheetName_(context.studyId));
    if (!sheet.getLastRow()) sheet.getRange(1, 1, 2, row.length).setValues([FARMACIA_LEDGER_HEADERS_.slice(), row]);
    else sheet.getRange(sheet.getLastRow() + 1, 1, 1, row.length).setValues([row]);
    return { ok: true, id: record.id, version: ledger.prepProtocols.length, repeated: false };
  }, { lockScope: 'farmacia' });
}
