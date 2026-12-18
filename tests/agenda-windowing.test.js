'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readProjectFile, runFile, runHtmlScript } = require('./helpers/load-app-script');

function fakeAgenda(server, records) {
  const cfg = server.AGENDA_CFG;
  const rows = records.map((record) => {
    const row = Array(cfg.lastCol).fill('');
    row[cfg.idx.id] = record.id;
    row[cfg.idx.data] = record.data;
    row[cfg.idx.tipo] = 'Visita';
    row[cfg.idx.status] = 'Agendado';
    row[cfg.idx.participante] = record.participante;
    row[cfg.idx.idParticipante] = record.id;
    row[cfg.idx.braco] = 'A';
    return row;
  });
  return {
    getLastRow: () => rows.length + 1,
    getRange(row, column, numRows, numColumns) {
      return {
        getValues: () => rows.slice(row - 2, row - 2 + numRows)
          .map((source) => source.slice(column - 1, column - 1 + numColumns))
      };
    }
  };
}

function agendaServer(contextValues) {
  const rules = runFile('AgendaServerRules.gs').AgendaServerRules_;
  const cadastro = runFile('CadastroRules.gs').CadastroRules_;
  const server = runFile('WebApp.gs', Object.assign({ AgendaServerRules_: rules, CadastroRules_: cadastro }, contextValues || {}));
  server.codexAssertCanRead_ = () => ({ ok: true, role: 'readonly' });
  return server;
}

function sharedAgendaRuleScript(source) {
  const openingTag = '<script>';
  const closingTag = '</script>';
  const opening = source.indexOf(openingTag);
  const closing = source.indexOf(closingTag, opening + openingTag.length);
  assert.notEqual(opening, -1, 'SharedAgendaRules.html deve conter a abertura do script');
  assert.notEqual(closing, -1, 'SharedAgendaRules.html deve conter o fechamento do script');
  return source.slice(opening + openingTag.length, closing);
}

function agendaDateOnlyUtc(iso) {
  const match = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  assert.ok(match, `data ISO esperada: ${iso}`);
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function agendaCalendarDaysBetween(startIso, endIso) {
  return (agendaDateOnlyUtc(endIso) - agendaDateOnlyUtc(startIso)) / 86400000;
}

function fakeAgendaRows(server, rows, calls = []) {
  return {
    getLastRow: () => rows.length + 1,
    getRange(row, column, numRows = 1, numColumns = 1) {
      calls.push({ row, column, numRows, numColumns });
      const values = rows.slice(row - 2, row - 2 + numRows)
        .map((source) => source.slice(column - 1, column - 1 + numColumns));
      return {
        getValue: () => (values[0] || [])[0] || '',
        getValues: () => values
      };
    }
  };
}

function agendaRow(server, values) {
  const row = Array(server.AGENDA_CFG.lastCol).fill('');
  const i = server.AGENDA_CFG.idx;
  Object.keys(values || {}).forEach((key) => {
    if (key === 'courier1Material') row[i.c1.material] = values[key];
    else if (key === 'courier1Json') row[i.c1.matBio] = values[key];
    else if (key === 'backupMaterial') row[i.cb.material] = values[key];
    else if (Object.prototype.hasOwnProperty.call(i, key) && typeof i[key] === 'number') row[i[key]] = values[key];
  });
  return row;
}

test('versao editavel usa valores semanticos e ignora representacoes auxiliares equivalentes', () => {
  const server = agendaServer();
  const before = agendaRow(server, {
    id: 'EVT-SEMANTICO',
    status: 'Realizado',
    poloTrial: '2026-08-13T10:00:00',
    courier1Material: 'Soro',
    courier1Json: '{"volume":2,"unidade":"mL"}'
  });
  const after = agendaRow(server, {
    id: 'EVT-SEMANTICO',
    status: 'Realizado',
    poloTrial: '2026-08-13T10:01:00',
    courier1Material: 'Soro',
    courier1Json: '{"unidade":"mL","volume":2}'
  });

  assert.notEqual(server.agendaRecordVersionFromRow_(before), server.agendaRecordVersionFromRow_(after));
  assert.equal(server.agendaEditableRecordVersionFromRow_(before), server.agendaEditableRecordVersionFromRow_(after));
});

test('versao editavel continua detectando alteracao real no formulario', () => {
  const server = agendaServer();
  const before = agendaRow(server, { id: 'EVT-REAL', status: 'Enviado' });
  const after = agendaRow(server, { id: 'EVT-REAL', status: 'Entregue' });

  assert.notEqual(server.agendaEditableRecordVersionFromRow_(before), server.agendaEditableRecordVersionFromRow_(after));
});

test('salvamento envia a linha aberta e o servidor revalida ID e rowIndex', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const server = readProjectFile('WebApp.gs');
  const save = functionBody(client, 'salvarAgendaEvento');
  const update = functionBody(server, 'atualizarAgendaEventoCompleto');

  assert.match(save, /payload\._rowIndex\s*=\s*Number\(eventoEditado\s*&&\s*eventoEditado\.rowIndex/);
  // A linha sugerida é lida uma vez e só é aceita se o ID dela for o do payload.
  assert.match(update, /var linhaSugerida = Number\(dados\._rowIndex\)/);
  assert.match(update, /String\(rowSugerida\[AGENDA_CFG\.idx\.id\] \|\| ''\) === idEdicao/);
  assert.match(update, /if \(!linha\) linha = agendaLocalizarLinhaPorId_\(agenda, idEdicao\)/);
});

test('monitores externos consultam Gmail e DHL antes de adquirir o bloqueio de escrita', () => {
  const source = readProjectFile('WebApp.gs');
  const dhl = functionBody(source, 'monitorarEntregasDhlLote_');
  const courier = functionBody(source, 'monitorarConfirmacoesCourierAgendadas_');

  assert.ok(dhl.indexOf('consultarEntregaDhl_') < dhl.indexOf("codexWithDocumentLock_('monitorarEntregasDhlAgendadas'"));
  assert.ok(courier.indexOf('buscarConfirmacoesCourierNoGmail_') < courier.indexOf("codexWithDocumentLock_('monitorarConfirmacoesCourierAgendadas'"));
  assert.match(dhl, /agendaAutomationSnapshot_\(agendaAtual\)/);
  assert.match(courier, /agendaAutomationSnapshot_\(agendaAtual\)/);
  assert.match(dhl, /agendaAutomationFindRow_\(snapshot, item\.agendaId\)/);
  assert.match(courier, /agendaAutomationFindRow_\(snapshot, item\.agendaId\)/);
  // Telemetria por etapa: envios, leitura da Agenda, Gmail por regra e lock.
  for (const stage of [/'envios'/, /'agenda_leitura'/, /'agenda_reaproveitada'/, /'gmail_' \+ ruleKey/, /'_novas'/, /'lock'/]) assert.match(courier, stage);
});

function validAgendaReferenceData(overrides = {}) {
  return Object.assign({
    participantes: [],
    medicos: [],
    prestadores: [],
    projetos: [],
    laboratorios: [],
    couriers: [],
    courierConfig: {},
    projectCourierMap: {},
    feriados: [],
    temperaturas: [],
    statusCourier: [],
    laboratoriosDestino: [],
    kitsColeta: [],
    tiposEvento: [],
    salasMonitoria: [],
    status: [],
    procedimentoChips: [],
    monitores: [],
    emailLabAtivo: false,
    hojeIso: '2026-08-02'
  }, overrides);
}

function functionBody(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${name} nao encontrada`);
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, index);
    }
  }
  throw new Error(`Corpo incompleto de ${name}`);
}

test('consultas da Agenda usam getter sem migracoes ou escritas na planilha', () => {
  const server = readProjectFile('WebApp.gs');
  const readGetter = functionBody(server, 'getAgendaSheetForRead_');
  const writeGetter = functionBody(server, 'getAgendaSheet_');
  const readFunctions = [
    'getAgendaEventos',
    'agendaGetEventosPorPeriodo_',
    'pesquisarAgendaHistorico',
    'getAgendaMateriaisAnteriores',
    'getAgendaPeriodoOperacionalPorEventoId',
    'agendaLerEventoPorId_',
    'getDashboardAgendaSheetForRead_',
    'getUltimasVisitasParticipantesAgendaMap_'
  ];

  assert.match(readGetter, /agendaResolveBackupTemperaturaColumnForRead_\(sh(?:, headers)?\)/);
  assert.match(readGetter, /agendaResolveParticipanteCadastroColumnForRead_\(sh(?:, headers)?\)/);
  assert.doesNotMatch(readGetter, /ensureAgendaDestinoLabColumns_|alinharStatusRequisicaoLegadoAgenda_|setValue|insertColumns/);
  assert.match(writeGetter, /ensureAgendaDestinoLabColumns_\(sh\)/);
  assert.match(writeGetter, /alinharStatusRequisicaoLegadoAgenda_\(sh\)/);
  readFunctions.forEach((name) => {
    assert.match(functionBody(server, name), /getAgendaSheetForRead_\(\)/, `${name} deve usar leitura sem efeitos externos`);
  });
  ['getDashboardPendencias_', 'getAgendaDashboardResumo_', 'getProjetosSivPorProjeto_'].forEach(name => {
    const body = functionBody(server, name);
    assert.match(body, /getDashboardAgendaSheetForRead_\(\)/, `${name} deve reutilizar o getter somente leitura`);
    assert.doesNotMatch(body, /getAgendaSheet_\(|setValue|insertColumns/);
  });
  assert.doesNotMatch(functionBody(server, 'getDashboardAgendaSheetForRead_'), /getAgendaSheet_\(|setValue|insertColumns/);
});

test('intervalos da agenda aceitam somente datas ISO validas', () => {
  const server = agendaServer();
  assert.equal(server.agendaParseIsoBoundary_('2026-07-17', 'inicio').getDate(), 17);
  assert.throws(() => server.agendaParseIsoBoundary_('2026-02-30', 'inicio'), /invalida/);
  assert.throws(() => server.agendaParseIsoBoundary_('</script>', 'inicio'), /invalida/);
});

test('carga principal restaura os ultimos 5.000 eventos', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const server = readProjectFile('WebApp.gs');
  assert.match(client, /\.getAgendaEventos\(5000\)/);
  assert.match(server, /function getAgendaEventos\(limite\)/);
  assert.match(server, /Math\.min\(Number\(limite \|\| 80\), lastRow - 1\)/);
});

test('carga tardia do formulario preserva os selects de um agendamento aberto', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const apply = functionBody(client, 'applyAgendaFormData');
  const lock = functionBody(client, 'agendaFormDataAplicacaoBloqueadaPorEdicao');
  assert.match(apply, /agendaCurrentValues\(agendaFormDataSelectIds\(\)\)/);
  assert.match(apply, /agendaFormDataAplicacaoBloqueadaPorEdicao\(\)/);
  assert.match(apply, /agendaRestoreValues\(atuais\)/);
  assert.match(lock, /_agendaEditId/);
  assert.match(lock, /classList\.contains\('open'\)/);
  assert.match(client, /function agendaEditValuesFromRecord_\(r\)/);
  assert.match(client, /function agendaRestoreEditRecordValues_\(restaurarTransportes\)/);
  assert.match(client, /agendaRestoreEditRecordValues_\(true\)/);
  assert.match(client, /agendaRestoreEditRecordValues_\(false\)/);
  assert.match(client, /sincronizarAutocompleteProjeto\('agProjeto'\)/);
  assert.match(client, /agendaEditTransportValuesFromRecord_\(r\)/);
  assert.match(client, /preencherAgendaCourierEdit\('agC1'/);
  assert.match(client, /preencherAgendaCourierEdit\('agC3'/);
  assert.match(client, /agendaMatBioLoad\('agBackup'/);
});

test('autocomplete de projeto nao converte os demais selects da Agenda', () => {
  const core = readProjectFile('IndexCoreScripts.html');
  const init = functionBody(core, 'iniciarAutocompletesProjetoDinamicos');
  assert.match(init, /ativarAutocompletesProjetoDinamicos\(select\.parentNode \|\| document\)/);
  assert.doesNotMatch(init, /if \(select\) ativarAutocompleteProjeto\(select\.id\)/);
});

test('servidor retorna somente a janela solicitada e informa truncamento', () => {
  const server = agendaServer();
  server.getAgendaSheetForRead_ = () => fakeAgenda(server, [
    { id: '1', data: '2026-07-10', participante: 'Fora' },
    { id: '2', data: '2026-07-14', participante: 'Alpha' },
    { id: '3', data: '2026-07-16', participante: 'Beta' },
    { id: '4', data: '2026-07-18', participante: 'Gamma' },
    { id: '5', data: '2026-07-25', participante: 'Fora' }
  ]);
  const result = server.getAgendaEventosPorPeriodo('2026-07-14', '2026-07-21', 2, true);
  assert.equal(result.total, 3);
  assert.equal(result.items.length, 2);
  assert.equal(result.truncated, true);
  assert.deepEqual(Array.from(result.items, (item) => item.id), ['2', '3']);
});

test('janela le primeiro somente datas e usa uma leitura contigua no caminho normal', () => {
  const server = agendaServer();
  const rows = [
    agendaRow(server, { id: 'FORA-1', data: '2026-07-10', idParticipante: 'P-0', braco: 'A' }),
    agendaRow(server, { id: 'EVT-1', data: '2026-07-14', idParticipante: 'P-1', braco: 'A' }),
    agendaRow(server, { id: 'EVT-2', data: '2026-07-16', idParticipante: 'P-2', braco: 'B' }),
    agendaRow(server, { id: 'EVT-3', data: '2026-07-18', idParticipante: 'P-3', braco: 'C' }),
    agendaRow(server, { id: 'FORA-2', data: '2026-07-25', idParticipante: 'P-4', braco: 'D' })
  ];
  const calls = [];
  server.getAgendaSheetForRead_ = () => fakeAgendaRows(server, rows, calls);

  const result = server.getAgendaEventosPorPeriodo('2026-07-14', '2026-07-21', 5000, true);
  assert.deepEqual(Array.from(result.items, (item) => item.id), ['EVT-1', 'EVT-2', 'EVT-3']);
  assert.equal(result.outOfOrder, false);
  assert.deepEqual(calls[0], { row: 2, column: server.AGENDA_CFG.col.data, numRows: rows.length, numColumns: 1 });
  assert.deepEqual(calls.filter((call) => call.numColumns === server.AGENDA_CFG.lastCol), [
    { row: 3, column: 1, numRows: 3, numColumns: server.AGENDA_CFG.lastCol }
  ]);
});

test('janela encontra linhas fora de ordem sem ler registros alheios nem perder eventos', () => {
  const server = agendaServer();
  const rows = [
    agendaRow(server, { id: 'EVT-1', data: '2026-07-14', idParticipante: 'P-1', braco: 'A' }),
    agendaRow(server, { id: 'FORA-1', data: '2026-08-14', idParticipante: 'P-X', braco: 'X' }),
    agendaRow(server, { id: 'EVT-2', data: '2026-07-16', idParticipante: 'P-2', braco: 'B' }),
    agendaRow(server, { id: 'FORA-2', data: '2026-06-10', idParticipante: 'P-Y', braco: 'Y' }),
    agendaRow(server, { id: 'EVT-3', data: '2026-07-18', idParticipante: 'P-3', braco: 'C' })
  ];
  const calls = [];
  server.getAgendaSheetForRead_ = () => fakeAgendaRows(server, rows, calls);

  const result = server.getAgendaEventosPorPeriodo('2026-07-14', '2026-07-21', 5000, true);
  assert.deepEqual(Array.from(result.items, (item) => item.id), ['EVT-1', 'EVT-2', 'EVT-3']);
  assert.equal(result.outOfOrder, true);
  assert.deepEqual(calls.filter((call) => call.numColumns === server.AGENDA_CFG.lastCol).map((call) => call.row), [2, 4, 6]);
});

test('janela aceita mais de 200 eventos e mantem teto equivalente ao caminho legado', () => {
  const server = agendaServer();
  const rows = Array.from({ length: 205 }, (_, index) => agendaRow(server, {
    id: `EVT-${index + 1}`,
    data: '2026-07-15',
    idParticipante: `P-${index + 1}`,
    braco: 'A'
  }));
  server.getAgendaSheetForRead_ = () => fakeAgendaRows(server, rows);
  const result = server.getAgendaEventosPorPeriodo('2026-07-14', '2026-07-21', 5000, true);
  assert.equal(server.AGENDA_WINDOW_MAX_RECORDS_, 5000);
  assert.equal(result.items.length, 205);
  assert.equal(result.total, 205);
  assert.equal(result.truncated, false);
});

test('comparacao administrativa confirma IDs e campos sem expor o payload', () => {
  const logs = [];
  const server = agendaServer({ Logger: { log: (message) => logs.push(message) } });
  const rows = [
    agendaRow(server, { id: 'EVT-SIGILOSO-1', data: '2026-07-15', participante: 'Pessoa sigilosa', idParticipante: 'P-1', braco: 'A' }),
    agendaRow(server, { id: 'EVT-SIGILOSO-2', data: '2026-08-15', participante: 'Outra pessoa', idParticipante: 'P-2', braco: 'B' })
  ];
  let authorized = 0;
  server.codexAssertAdmin_ = () => { authorized += 1; return { ok: true, role: 'admin' }; };
  server.getAgendaSheetForRead_ = () => fakeAgendaRows(server, rows);
  server.getCodexSheetDataByName_ = () => [[]];

  const result = server.compararAgendaWindowComCargaCompleta('2026-07-14', '2026-07-21');

  assert.equal(authorized, 1);
  assert.equal(result.ok, true);
  assert.equal(result.windowCount, 1);
  assert.equal(result.fullFilteredCount, 1);
  assert.equal(result.idsEqual, true);
  assert.equal(result.criticalFieldsEqual, true);
  assert.equal(result.windowTruncated, false);
  assert.equal(result.legacyTruncated, false);
  assert.equal(typeof result.durationMs.window, 'number');
  const serialized = JSON.stringify({ result, logs });
  assert.doesNotMatch(serialized, /2026-07|EVT-SIGILOSO|Pessoa sigilosa|Outra pessoa|P-1/);
});

test('comparacao administrativa detecta evento ou campo divergente e preserva falhas', () => {
  const logs = [];
  const server = agendaServer({ Logger: { log: (message) => logs.push(message) } });
  server.codexAssertAdmin_ = () => ({ ok: true, role: 'admin' });
  server.agendaGetEventosPorPeriodo_ = () => ({
    items: [{ id: 'MESMO-ID', status: 'Cancelado' }, { id: 'EXTRA', status: 'Agendado' }],
    total: 2,
    truncated: false,
    outOfOrder: false
  });
  server.getAgendaEventos = () => [{ id: 'MESMO-ID', dataIso: '2026-07-15', status: 'Agendado' }];
  server.getAgendaSheetForRead_ = () => ({ getLastRow: () => 2 });

  const result = server.compararAgendaWindowComCargaCompleta('2026-07-14', '2026-07-21');
  assert.equal(result.ok, false);
  assert.equal(result.idsEqual, false);
  assert.equal(result.criticalFieldsEqual, false);
  assert.equal(result.extraCount, 1);
  assert.equal(result.criticalMismatchCount, 1);

  server.agendaGetEventosPorPeriodo_ = () => { throw new Error('falha original'); };
  assert.throws(
    () => server.compararAgendaWindowComCargaCompleta('2026-07-14', '2026-07-21'),
    /falha original/
  );
  assert.match(logs.at(-1), /"success":false/);
  assert.doesNotMatch(logs.at(-1), /falha original|2026-07/);
});

test('comparacao administrativa atual usa exatamente tres semanas sem parametros', () => {
  const server = agendaServer({
    Session: { getScriptTimeZone: () => 'America/Sao_Paulo' },
    Utilities: {
      formatDate: (date) => [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0')
      ].join('-')
    }
  });
  let authorized = 0;
  let received = null;
  server.codexAssertAdmin_ = () => { authorized += 1; return { ok: true, role: 'admin' }; };
  server.compararAgendaWindowComCargaCompleta = (inicio, fim) => {
    received = { inicio, fim };
    return { ok: true };
  };

  const result = server.compararAgendaWindowAtual();
  const inicio = new Date(`${received.inicio}T00:00:00`);
  const fim = new Date(`${received.fim}T00:00:00`);
  assert.equal(result.ok, true);
  assert.equal(authorized, 1);
  assert.equal(new Date(agendaDateOnlyUtc(received.inicio)).getUTCDay(), 1);
  assert.equal(agendaCalendarDaysBetween(received.inicio, received.fim), 21);
  assert.ok(Date.now() >= inicio.getTime());
  assert.ok(Date.now() < fim.getTime());
});

test('bootstrap negado interrompe antes de datas, referencias e planilhas', () => {
  const logs = [];
  const server = agendaServer({ Logger: { log: (message) => logs.push(message) } });
  server.codexGetCurrentUserAccess = () => ({ ok: false, message: 'Acesso negado.' });
  server.agendaGetReferenceData_ = () => { throw new Error('nao deve ler referencias'); };
  server.getAgendaSheetForRead_ = () => { throw new Error('nao deve ler agenda'); };

  const result = server.getAgendaBootstrap('data-invalida', 'tambem-invalida', true);
  assert.equal(result.access.ok, false);
  assert.equal(result.referenceData, null);
  assert.deepEqual(Array.from(result.events), []);
  assert.equal(result.range, null);
  const stages = logs.map((message) => JSON.parse(message.replace(/^\[CODEX_PERF\]\s*/, '')).stage);
  assert.deepEqual(stages, ['access', 'total']);
});

test('bootstrap retorna referencias completas e janela atomica', () => {
  const logs = [];
  const server = agendaServer({ Logger: { log: (message) => logs.push(message) } });
  const referenceData = validAgendaReferenceData({ participantes: ['Pessoa sigilosa'] });
  let forced = null;
  server.codexGetCurrentUserAccess = () => ({ ok: true, role: 'admin' });
  server.agendaGetReferenceData_ = (forceRefresh) => {
    forced = forceRefresh;
    return referenceData;
  };
  server.getAgendaSheetForRead_ = () => fakeAgenda(server, [
    { id: 'EVT-SIGILOSO', data: '2026-07-15', participante: 'Pessoa sigilosa' }
  ]);
  const result = server.getAgendaBootstrap('2026-07-14', '2026-07-21', true);

  assert.equal(forced, false);
  assert.equal(typeof result, 'object');
  assert.equal(typeof result.access, 'object');
  assert.equal(result.access.ok, true);
  assert.equal(result.referenceData, referenceData);
  assert.equal(typeof result.referenceData, 'object');
  Object.keys(validAgendaReferenceData()).forEach((key) => {
    assert.equal(Object.prototype.hasOwnProperty.call(result.referenceData, key), true, `referenceData.${key}`);
  });
  assert.equal(Array.isArray(result.events), true);
  assert.equal(result.events.length, 1);
  assert.deepEqual(Object.assign({}, result.range), {
    start: '2026-07-14',
    endExclusive: '2026-07-21',
    loadedStart: '2026-07-14',
    loadedEndExclusive: '2026-07-21',
    total: 1,
    loaded: 1,
    outOfOrder: false
  });
  assert.match(result.revision, /^agenda-bootstrap-v1-[0-9a-f]{8}$/);
  assert.equal(typeof result.revision, 'string');
  assert.equal(typeof result.complete, 'boolean');
  assert.equal(typeof result.truncated, 'boolean');
  assert.equal(typeof result.partialError, 'boolean');
  assert.equal(result.complete, true);
  assert.equal(result.truncated, false);
  assert.equal(server.CODEX_CACHE_BYPASS_READS_, false);
  const entries = logs.filter((message) => /^\[CODEX_PERF\]/.test(message))
    .map((message) => JSON.parse(message.replace(/^\[CODEX_PERF\]\s*/, '')));
  assert.deepEqual(entries.map((entry) => entry.stage), [
    'access', 'reference', 'date_index', 'date_lookup', 'date_scan',
    'row_read', 'hydrate_convert', 'hydrate', 'revision', 'total'
  ]);
  assert.equal(logs.some((message) => /2026-07|EVT-SIGILOSO|Pessoa sigilosa/.test(message)), false);
  assert.match(readProjectFile('IndexAgendaScripts.html'), /\.getAgendaBootstrap\([\s\S]*requestedRange\.start,[\s\S]*requestedRange\.endExclusive,[\s\S]*forcar === true,[\s\S]*refreshReason/);
});

test('feature de janela nasce desligada e, quando habilitada, atende todo perfil autorizado', () => {
  const property = { value: null };
  const server = agendaServer({
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: () => property.value })
    },
    ScriptApp: { getService: () => ({ getUrl: () => 'https://example.invalid/exec' }) }
  });
  let formReads = 0;
  server.codexGetUserOAuthStatus_ = () => ({});
  server.codexGetAppVersion_ = () => ({});
  server.getDadosFormularioAgenda = () => { formReads += 1; return { legado: true }; };
  server.codexGetTeamBirthdays_ = () => [];

  server.codexGetPageLoadAccess_ = () => ({ ok: true, role: 'admin' });
  const defaultAdmin = server.getAppBootstrapData();
  assert.equal(server.AGENDA_WINDOWED_LOADING_V2, false);
  assert.equal(defaultAdmin.features, undefined);
  assert.deepEqual(Object.assign({}, defaultAdmin.agendaFormData), { legado: true });

  property.value = 'true';
  server.codexGetPageLoadAccess_ = () => ({ ok: true, role: 'readonly' });
  const readonly = server.getAppBootstrapData();
  assert.deepEqual(Object.assign({}, readonly.features), { agendaWindowedLoadingV2: true });
  assert.equal(readonly.agendaFormData, null);

  server.codexGetPageLoadAccess_ = () => ({ ok: true, role: 'admin' });
  const admin = server.getAppBootstrapData();
  assert.deepEqual(Object.assign({}, admin.features), { agendaWindowedLoadingV2: true });
  assert.equal(admin.agendaFormData, null);
  assert.equal(formReads, 1);
});

test('bootstrap inicial da Agenda reúne acesso, referências e janela em uma única RPC', () => {
  const property = { value: 'true' };
  const logs = [];
  const server = agendaServer({
    Logger: { log: (message) => logs.push(message) },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: () => property.value })
    },
    ScriptApp: { getService: () => ({ getUrl: () => 'https://example.invalid/exec' }) }
  });
  const referenceData = validAgendaReferenceData();
  const calls = [];
  let accessReads = 0;
  server.codexGetPageLoadAccess_ = () => {
    accessReads += 1;
    return { ok: true, role: 'readonly' };
  };
  server.codexGetUserOAuthStatus_ = () => ({});
  server.codexGetAppVersion_ = () => ({});
  server.codexGetTeamBirthdays_ = () => [];
  server.agendaGetBootstrapForAccess_ = (access, start, endExclusive, forceRefresh) => {
    calls.push({ access, start, endExclusive, forceRefresh });
    return { access: { ok: true }, referenceData, events: [], range: { start, endExclusive } };
  };

  const result = server.getAppBootstrapData({
    page: 'agenda',
    agendaRange: { start: '2026-09-07', endExclusive: '2026-09-28' },
    traceId: 'bootstrap-test-001'
  });

  assert.deepEqual(calls, [{
    access: { ok: true, role: 'readonly' },
    start: '2026-09-07', endExclusive: '2026-09-28', forceRefresh: false
  }]);
  assert.equal(accessReads, 1);
  assert.equal(result.agendaFormData, null);
  assert.equal(result.bootstrapTraceId, 'bootstrap-test-001');
  assert.equal(result.agendaBootstrap.referenceData, referenceData);
  assert.deepEqual(Object.assign({}, result.features), { agendaWindowedLoadingV2: true });
  const entries = logs.filter((message) => /^\[CODEX_PERF\]/.test(message))
    .map((message) => JSON.parse(message.replace(/^\[CODEX_PERF\]\s*/, '')));
  assert.deepEqual(entries.map((entry) => entry.stage), [
    'access', 'auth', 'version', 'web_app_url', 'agenda_bootstrap', 'team_birthdays', 'serialize', 'total'
  ]);
  assert.equal(entries.every((entry) => entry.traceId === 'bootstrap-test-001'), true);
  const serialization = entries.find((entry) => entry.stage === 'serialize');
  if (serialization.responseBytesMeasured) assert.ok(serialization.responseBytes > 0);
  else assert.equal(Object.hasOwn(serialization, 'responseBytes'), false);
  assert.equal(entries.find((entry) => entry.stage === 'total').responseBytes, entries.find((entry) => entry.stage === 'serialize').responseBytes);
  assert.equal(server.agendaBootstrapRequestRange_({ page: 'agenda', agendaRange: { start: 'inválida', endExclusive: '2026-09-28' } }), null);
});

test('kill switch global exige administrador, mas habilita a carga por período para todos', () => {
  const property = { value: null, writes: [] };
  const logs = [];
  const server = agendaServer({
    Logger: { log: (message) => logs.push(message) },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: () => property.value,
        setProperty: (key, value) => {
          property.value = value;
          property.writes.push({ key, value });
        }
      })
    }
  });
  let authorized = 0;
  server.codexAssertAdmin_ = () => { authorized += 1; return { ok: true, role: 'admin' }; };

  assert.deepEqual(Object.assign({}, server.ativarAgendaWindowedLoadingV2Admin()), { globalEnabled: true, adminOnly: false });
  assert.equal(server.agendaWindowedLoadingV2GlobalEnabled_(), true);
  assert.deepEqual(Object.assign({}, server.desativarAgendaWindowedLoadingV2Admin()), { globalEnabled: false, adminOnly: false });
  assert.equal(server.agendaWindowedLoadingV2GlobalEnabled_(), false);
  assert.equal(authorized, 2);
  assert.deepEqual(property.writes, [
    { key: 'AGENDA_WINDOWED_LOADING_V2', value: 'true' },
    { key: 'AGENDA_WINDOWED_LOADING_V2', value: 'false' }
  ]);
  assert.equal(logs.every((entry) => /\[CODEX_AGENDA_WINDOWED_LOADING\]/.test(entry)), true);
  assert.equal(logs.some((entry) => /@|nome|userEmail|participant/i.test(entry)), false);
});

test('cliente mantem caminho legado fora do canario e integra bootstrap apenas sob a feature', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const load = functionBody(client, 'carregarAgendaEventos');
  const init = functionBody(client, 'initAgendaV1');
  assert.match(load, /!options\.forceLegacyFull && agendaWindowedLoadingAtivo_\(\)/);
  assert.match(load, /carregarAgendaEventosPorJanela_\(forcar, callback, options\)/);
  assert.match(load, /\.getAgendaEventos\(5000\)/);
  assert.match(init, /if \(agendaWindowedLoadingAtivo_\(\)\) return/);
  assert.match(init, /agendaCarregarFormDataLegado_\(\)/);
});

test('janela cliente cobre tres semanas, valida resposta atomica e rejeita truncamento', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const context = vm.createContext({
    Date,
    _agendaWeekOffset: 0,
    _agendaEventosScope: 'full',
    _agendaEventosRange: null,
    agendaHojeIso_: () => '2026-09-30',
    agendaDateFromIso: (iso) => new Date(iso + 'T00:00:00'),
    agendaIso: (date) => [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0')
    ].join('-')
  });
  ['agendaReferenceDataValidation_', 'agendaWeekStartForOffset_', 'agendaWindowForWeekOffset_', 'agendaWindowContainsWeekOffset_',
    'agendaBootstrapReferenceDataValido_', 'agendaBootstrapWindowValido_'].forEach((name) => {
    vm.runInContext(`function ${name}(${name === 'agendaReferenceDataValidation_' || name === 'agendaBootstrapReferenceDataValido_' ? 'data' : name === 'agendaWeekStartForOffset_' || name === 'agendaWindowForWeekOffset_' || name === 'agendaWindowContainsWeekOffset_' ? 'weekOffset' : 'response, requestedRange'}) {${functionBody(client, name)}}`, context);
  });

  const range = context.agendaWindowForWeekOffset_(0);
  assert.equal(agendaCalendarDaysBetween(range.start, range.endExclusive), 21);
  context._agendaEventosScope = 'window';
  context._agendaEventosRange = { inicio: range.start, fim: range.endExclusive };
  assert.equal(context.agendaWindowContainsWeekOffset_(-1), true);
  assert.equal(context.agendaWindowContainsWeekOffset_(0), true);
  assert.equal(context.agendaWindowContainsWeekOffset_(1), true);
  assert.equal(context.agendaWindowContainsWeekOffset_(2), false);

  [-520, -52, 52, 520].forEach((offset) => {
    const arbitrary = context.agendaWindowForWeekOffset_(offset);
    assert.equal(agendaCalendarDaysBetween(arbitrary.start, arbitrary.endExclusive), 21);
  });

  const response = {
    access: { ok: true },
    referenceData: validAgendaReferenceData(),
    events: [],
    range: {
      start: range.start,
      endExclusive: range.endExclusive,
      loadedStart: range.start,
      loadedEndExclusive: range.endExclusive,
      total: 0,
      loaded: 0
    },
    revision: 'agenda-bootstrap-v1-12345678',
    truncated: false,
    complete: true,
    partialError: false
  };
  assert.equal(context.agendaBootstrapWindowValido_(response, range), true);
  response.truncated = true;
  response.complete = false;
  assert.equal(context.agendaBootstrapWindowValido_(response, range), false);
});

test('cache de janelas vive somente em memoria, clona eventos e mantem as tres mais recentes', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const context = vm.createContext({
    JSON,
    Object,
    _agendaWindowMemoryCache: {},
    _agendaWindowMemoryCacheOrder: [],
    AGENDA_WINDOW_MEMORY_CACHE_LIMIT: 3,
    AGENDA_EVENTOS_TTL_MS: 3 * 60 * 1000,
    agendaBootstrapWindowValido_: (response, range) => !!response && response.complete === true &&
      response.truncated === false && response.range.start === range.start &&
      response.range.endExclusive === range.endExclusive
  });
  [
    'agendaWindowMemoryCacheKey_', 'agendaWindowMemoryCacheCloneResponse_',
    'agendaWindowMemoryCacheRemoveKey_', 'agendaWindowMemoryCachePut_',
    'agendaWindowMemoryCacheGet_', 'agendaWindowMemoryCacheClear_',
    'agendaWindowMemoryCacheUpdateReferenceData_'
  ].forEach((name) => {
    const arg = name === 'agendaWindowMemoryCacheKey_' ? 'range' :
      name === 'agendaWindowMemoryCacheGet_' ? 'requestedRange' :
      name === 'agendaWindowMemoryCacheCloneResponse_' ? 'response' :
      name === 'agendaWindowMemoryCacheRemoveKey_' ? 'key' :
      name === 'agendaWindowMemoryCacheUpdateReferenceData_' ? 'referenceData' :
      name === 'agendaWindowMemoryCachePut_' ? 'response, requestedRange' : '';
    vm.runInContext(`function ${name}(${arg}) {${functionBody(client, name)}}`, context);
  });
  const range = (start, end) => ({ start, endExclusive: end });
  const response = (start, end, id) => ({
    access: { ok: true },
    referenceData: validAgendaReferenceData(),
    events: [{ id, status: 'Agendado', courier1: { awb: '' } }],
    range: { start, endExclusive: end, loadedStart: start, loadedEndExclusive: end, total: 1, loaded: 1 },
    revision: `rev-${id}`,
    truncated: false,
    complete: true,
    partialError: false
  });
  const aRange = range('2026-07-27', '2026-08-17');
  const a = response(aRange.start, aRange.endExclusive, 'A');
  assert.equal(context.agendaWindowMemoryCachePut_(a, aRange), true);
  a.events[0].status = 'ALTERADO-FORA';
  const firstRead = context.agendaWindowMemoryCacheGet_(aRange);
  assert.equal(firstRead.events[0].status, 'Agendado');
  firstRead.events[0].courier1.awb = 'ALTERADO-LOCAL';
  assert.equal(context.agendaWindowMemoryCacheGet_(aRange).events[0].courier1.awb, '');

  [
    ['2026-08-10', '2026-08-31', 'B'],
    ['2026-08-24', '2026-09-14', 'C'],
    ['2026-09-07', '2026-09-28', 'D']
  ].forEach(([start, end, id]) => context.agendaWindowMemoryCachePut_(response(start, end, id), range(start, end)));
  assert.equal(context._agendaWindowMemoryCacheOrder.length, 3);
  assert.equal(context.agendaWindowMemoryCacheGet_(aRange), null);
  assert.equal(Object.keys(context._agendaWindowMemoryCache).length, 3);
  const referenciasNovas = validAgendaReferenceData({ medicos: ['Médico recém-cadastrado'] });
  context.agendaWindowMemoryCacheUpdateReferenceData_(referenciasNovas);
  assert.equal(Object.values(context._agendaWindowMemoryCache).every((entry) => entry.referenceData === referenciasNovas), true);
  context.agendaWindowMemoryCacheClear_();
  assert.equal(Object.keys(context._agendaWindowMemoryCache).length, 0);
  assert.equal(context._agendaWindowMemoryCacheOrder.length, 0);

  const cacheSource = [
    functionBody(client, 'agendaWindowMemoryCachePut_'),
    functionBody(client, 'agendaWindowMemoryCacheGet_'),
    functionBody(client, 'agendaWindowMemoryCacheClear_'),
    functionBody(client, 'agendaWindowMemoryCacheUpdateReferenceData_')
  ].join('\n');
  assert.doesNotMatch(cacheSource, /localStorage|sessionStorage|CacheService|google\.script/);
});

test('voltar a uma janela validada reaplica eventos sem nova RPC', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  let rpcReads = 0;
  let applied = null;
  let rendered = 0;
  let callbacks = 0;
  const cached = {
    referenceData: validAgendaReferenceData(),
    events: [{ id: 'CACHE-1' }],
    range: { loadedStart: '2026-07-27', loadedEndExclusive: '2026-08-17' },
    truncated: false
  };
  const context = vm.createContext({
    Number,
    document: { getElementById: () => null },
    google: { script: { get run() { rpcReads += 1; throw new Error('RPC inesperada'); } } },
    _agendaEventos: [{ id: 'OUTRA-JANELA' }],
    _agendaWeekOffset: 0,
    _agendaNavPendente: null,
    _agendaEventosRequestId: 0,
    agendaUpdatePeriod: () => {},
    agendaWindowForWeekOffset_: () => ({ start: '2026-07-27', endExclusive: '2026-08-17' }),
    agendaWindowMemoryCacheGet_: () => cached,
    agendaWindowMemoryCacheClear_: () => { throw new Error('cache nao deve ser limpo'); },
    agendaFormularioEstaPronto_: () => true,
    applyAgendaFormData: () => { throw new Error('referencias ja estavam prontas'); },
    agendaReferenceDataValidation_: () => ({ ok: true }),
    agendaAplicarEventos_: (events, scope, range, truncated) => { applied = { events, scope, range, truncated }; },
    agendaRenderAposCarga_: () => { rendered += 1; },
    agendaFallbackCargaCompleta_: () => { throw new Error('fallback inesperado'); }
  });
  vm.runInContext(`function carregarAgendaEventosPorJanela_(forcar, callback, options) {${functionBody(client, 'carregarAgendaEventosPorJanela_')}}`, context);

  context.carregarAgendaEventosPorJanela_(false, () => { callbacks += 1; }, {
    targetWeekOffset: 0,
    onComplete: () => { callbacks += 1; }
  });
  assert.equal(rpcReads, 0);
  assert.equal(context._agendaEventosRequestId, 1);
  assert.deepEqual(Array.from(applied.events, (item) => item.id), ['CACHE-1']);
  assert.equal(applied.scope, 'window');
  assert.deepEqual(Object.assign({}, applied.range), { inicio: '2026-07-27', fim: '2026-08-17' });
  assert.equal(applied.truncated, false);
  assert.equal(rendered, 1);
  assert.equal(callbacks, 2);
});

test('escopo explicito nunca confunde janela nao truncada com colecao completa', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const context = vm.createContext({
    _agendaEventosScope: 'full',
    _agendaEventosRange: null,
    _agendaEventosTruncated: false
  });
  vm.runInContext(`function agendaSetEventosScope_(scope, range, truncated) {${functionBody(client, 'agendaSetEventosScope_')}}`, context);
  vm.runInContext(`function agendaEventosSaoColecaoCompleta_() {${functionBody(client, 'agendaEventosSaoColecaoCompleta_')}}`, context);

  context.agendaSetEventosScope_('window', { inicio: '2026-08-01', fim: '2026-08-22' }, false);
  assert.equal(context._agendaEventosScope, 'window');
  assert.deepEqual(Object.assign({}, context._agendaEventosRange), { inicio: '2026-08-01', fim: '2026-08-22' });
  assert.equal(context._agendaEventosTruncated, false);
  assert.equal(context.agendaEventosSaoColecaoCompleta_(), false);

  context.agendaSetEventosScope_('full', null, true);
  assert.equal(context.agendaEventosSaoColecaoCompleta_(), false);
  context.agendaSetEventosScope_('full', null, false);
  assert.equal(context.agendaEventosSaoColecaoCompleta_(), true);
  assert.equal(context._agendaEventosRange, null);
});

test('cliente preserva janela anterior, descarta respostas tardias e faz fallback completo na sessao', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const windowLoad = functionBody(client, 'carregarAgendaEventosPorJanela_');
  const fallback = functionBody(client, 'agendaFallbackCargaCompleta_');
  const navigation = functionBody(client, 'agendaNavigateToWeekOffset_');
  assert.match(windowLoad, /var requestId = \+\+_agendaEventosRequestId/);
  assert.match(windowLoad, /if \(requestId !== _agendaEventosRequestId\) \{[\s\S]*options\.onComplete/);
  assert.match(windowLoad, /agendaBootstrapWindowValido_\(response, requestedRange\)/);
  assert.match(windowLoad, /agendaFallbackCargaCompleta_\(callback, options, agendaBootstrapFallbackCode_/);
  assert.match(windowLoad, /agendaFallbackCargaCompleta_\(callback, options, 'rpc_failure'\)/);
  assert.match(windowLoad, /agendaAplicarEventos_\(response\.events, 'window'/);
  assert.match(fallback, /_agendaWindowedLoadingDisabledForSession = true/);
  assert.match(fallback, /forceLegacyFull: true/);
  assert.match(fallback, /silent: _agendaEventos\.length > 0/);
  assert.doesNotMatch(fallback, /_agendaEventosScope\s*=\s*'full'/);
  assert.doesNotMatch(fallback, /_agendaEventosRange\s*=\s*null/);
  assert.match(navigation, /agendaWindowContainsWeekOffset_\(targetWeekOffset\)/);
  assert.match(navigation, /carregarAgendaEventosPorJanela_\(false, null, \{ silent: true, targetWeekOffset: targetWeekOffset \}\)/);
  assert.doesNotMatch(windowLoad, /_agendaEventos\s*=.*before.*agendaBootstrapWindowValido_/s);
});

test('resposta atrasada nao substitui a janela solicitada mais recentemente', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const requests = [];
  const applied = [];
  let cacheClears = 0;
  const runFactory = () => {
    const request = {};
    return {
      withSuccessHandler(handler) { request.success = handler; return this; },
      withFailureHandler(handler) { request.failure = handler; return this; },
      getAgendaBootstrap(start, endExclusive, forceRefresh) {
        request.start = start;
        request.endExclusive = endExclusive;
        request.forceRefresh = forceRefresh;
        requests.push(request);
      }
    };
  };
  const context = vm.createContext({
    Number,
    document: { getElementById: () => null },
    google: { script: { get run() { return runFactory(); } } },
    _agendaEventos: [{ id: 'ANTERIOR' }],
    _agendaWeekOffset: 0,
    _agendaNavPendente: null,
    _agendaEventosRequestId: 0,
    agendaUpdatePeriod: () => {},
    agendaWindowForWeekOffset_: (offset) => ({ start: `inicio-${offset}`, endExclusive: `fim-${offset}` }),
    agendaWindowMemoryCacheGet_: () => null,
    agendaWindowMemoryCachePut_: () => true,
    agendaWindowMemoryCacheClear_: () => { cacheClears += 1; },
    agendaFormularioEstaPronto_: () => true,
    agendaBootstrapWindowValido_: () => true,
    applyAgendaFormData: () => true,
    agendaReferenceDataValidation_: () => ({ ok: true }),
    agendaAplicarEventos_: (events) => applied.push(events.map((item) => item.id)),
    agendaRenderAposCarga_: () => {},
    agendaFallbackCargaCompleta_: () => { throw new Error('fallback inesperado'); }
  });
  vm.runInContext(`function carregarAgendaEventosPorJanela_(forcar, callback, options) {${functionBody(client, 'carregarAgendaEventosPorJanela_')}}`, context);

  context.carregarAgendaEventosPorJanela_(false, null, { targetWeekOffset: 1 });
  context.carregarAgendaEventosPorJanela_(true, null, { targetWeekOffset: 8 });
  assert.equal(requests.length, 2);
  assert.equal(requests[1].forceRefresh, true);
  assert.equal(cacheClears, 1);
  requests[1].success({ referenceData: {}, events: [{ id: 'NOVA' }], range: { loadedStart: 'inicio-8', loadedEndExclusive: 'fim-8' }, truncated: false });
  requests[0].success({ referenceData: {}, events: [{ id: 'ATRASADA' }], range: { loadedStart: 'inicio-1', loadedEndExclusive: 'fim-1' }, truncated: false });
  assert.deepEqual(applied, [['NOVA']]);
});

test('falha do bootstrap e relancada e restaura o bypass de cache da execucao', () => {
  const logs = [];
  const server = agendaServer({ Logger: { log: (message) => logs.push(message) } });
  const failure = new Error('falha contendo dado sensivel');
  server.codexGetCurrentUserAccess = () => ({ ok: true, role: 'admin' });
  server.agendaGetReferenceData_ = () => { throw failure; };

  assert.throws(
    () => server.getAgendaBootstrap('2026-07-14', '2026-07-21', true),
    (error) => error === failure
  );
  assert.equal(server.CODEX_CACHE_BYPASS_READS_, false);
  const entries = logs.filter((message) => /^\[CODEX_PERF\]/.test(message))
    .map((message) => JSON.parse(message.replace(/^\[CODEX_PERF\]\s*/, '')));
  assert.deepEqual(entries.map((entry) => [entry.stage, entry.success]), [
    ['access', true],
    ['reference', false],
    ['total', false]
  ]);
  assert.equal(logs.some((message) => message.includes('dado sensivel')), false);
});

test('barreira do formulario valida todos os datasets antes de alterar selects', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const context = vm.createContext({ Object, Array });
  vm.runInContext(`function agendaReferenceDataValidation_(data) {${functionBody(client, 'agendaReferenceDataValidation_')}}`, context);

  assert.equal(context.agendaReferenceDataValidation_(validAgendaReferenceData()).ok, true);
  const missing = validAgendaReferenceData();
  delete missing.projetos;
  assert.deepEqual(Object.assign({}, context.agendaReferenceDataValidation_(missing)), {
    ok: false,
    code: 'reference_incomplete'
  });
  assert.equal(context.agendaReferenceDataValidation_(validAgendaReferenceData({ couriers: null })).code, 'invalid_payload');

  const apply = functionBody(client, 'applyAgendaFormData');
  const update = functionBody(client, 'atualizarAgendaFormDataOpcoes');
  const applyInitial = functionBody(client, 'agendaAplicarBootstrapInicial_');
  assert.ok(apply.indexOf('agendaReferenceDataValidation_(d)') < apply.indexOf('agendaCurrentValues'));
  assert.ok(apply.indexOf('if (!validation.ok) return false') < apply.indexOf('setAgendaFormDataState'));
  assert.ok(apply.indexOf('agendaFormDataAplicacaoBloqueadaPorEdicao') < apply.indexOf('setAgendaFormDataState'));
  assert.ok(apply.lastIndexOf('_agendaReferenceDataConfirmed = true') > apply.indexOf("preencherAgendaSelect('agParticipante'"));
  assert.ok(update.indexOf('if (!validation.ok) return false') < update.indexOf('setAgendaFormDataState'));
  assert.ok(update.lastIndexOf('_agendaReferenceDataConfirmed = true') > update.indexOf("preencherAgendaSelect('agParticipante'"));
  assert.match(applyInitial, /!applyAgendaFormData\(response\.referenceData\) \|\| !agendaFormularioEstaPronto_\(\)/);
  assert.ok(applyInitial.indexOf('agendaFormularioEstaPronto_()') < applyInitial.indexOf('agendaWindowMemoryCachePut_'));
});

test('barreira mantem o formulario fechado e libera somente a ultima abertura solicitada', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const calls = [];
  const context = vm.createContext({
    Object,
    Array,
    _agendaReferenceDataConfirmed: false,
    _agendaDados: null,
    _agendaFormReadyQueue: [],
    agendaMostrarFormularioBloqueado_: () => calls.push('blocked'),
    agendaFallbackCargaCompleta_: () => calls.push('fallback'),
    agendaCargaInicialEmCurso_: () => false
  });
  ['agendaReferenceDataValidation_', 'agendaFormularioEstaPronto_', 'agendaComFormularioPronto_', 'agendaLiberarFilaFormulario_']
    .forEach((name) => {
      const args = name === 'agendaReferenceDataValidation_' ? 'data' : name === 'agendaComFormularioPronto_' ? 'callback' : '';
      vm.runInContext(`function ${name}(${args}) {${functionBody(client, name)}}`, context);
    });
  context.agendaComFormularioPronto_(() => calls.push('first'));
  context.agendaComFormularioPronto_(() => calls.push('second'));
  assert.deepEqual(calls, ['blocked', 'fallback', 'blocked', 'fallback']);
  context._agendaDados = validAgendaReferenceData();
  context._agendaReferenceDataConfirmed = true;
  context.agendaLiberarFilaFormulario_();
  assert.deepEqual(calls, ['blocked', 'fallback', 'blocked', 'fallback', 'second']);
});

test('clique durante a carga inicial aguarda as referencias sem acionar a carga completa', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const core = readProjectFile('IndexCoreScripts.html');
  const calls = [];
  const state = { windowBootstrap: false };
  const context = vm.createContext({
    Object,
    Array,
    window: {},
    _agendaReferenceDataConfirmed: false,
    _agendaDados: null,
    _agendaFormReadyQueue: [],
    _agendaFormDataLegacyLoading: false,
    agendaBootstrapEstaEmCurso_: () => state.windowBootstrap,
    agendaMostrarFormularioBloqueado_: () => calls.push('blocked'),
    agendaFallbackCargaCompleta_: () => calls.push('fallback')
  });
  ['agendaReferenceDataValidation_', 'agendaFormularioEstaPronto_', 'agendaComFormularioPronto_',
    'agendaLiberarFilaFormulario_', 'agendaCargaInicialEmCurso_']
    .forEach((name) => {
      const args = name === 'agendaReferenceDataValidation_' ? 'data' : name === 'agendaComFormularioPronto_' ? 'callback' : '';
      vm.runInContext(`function ${name}(${args}) {${functionBody(client, name)}}`, context);
    });

  // RPC inicial do app ainda sem resposta.
  context.window.APP_BOOTSTRAP_PENDING = true;
  assert.equal(context.agendaComFormularioPronto_(() => calls.push('opened')), false);
  assert.deepEqual(calls, ['blocked']);
  // Bootstrap da janela e carga legada do formulario tambem seguram a fila.
  context.window.APP_BOOTSTRAP_PENDING = false;
  state.windowBootstrap = true;
  context.agendaComFormularioPronto_(() => calls.push('opened'));
  state.windowBootstrap = false;
  vm.runInContext('_agendaFormDataLegacyLoading = true', context);
  context.agendaComFormularioPronto_(() => calls.push('opened'));
  assert.deepEqual(calls, ['blocked', 'blocked', 'blocked']);

  // As referencias confirmadas liberam somente a ultima abertura pedida.
  context._agendaDados = validAgendaReferenceData();
  context._agendaReferenceDataConfirmed = true;
  context.agendaLiberarFilaFormulario_();
  assert.deepEqual(calls, ['blocked', 'blocked', 'blocked', 'opened']);

  // Sem resposta pendente, o clique volta a acionar a carga completa.
  context._agendaReferenceDataConfirmed = false;
  vm.runInContext('_agendaFormDataLegacyLoading = false', context);
  context.agendaComFormularioPronto_(() => calls.push('late'));
  assert.deepEqual(calls.slice(-2), ['blocked', 'fallback']);

  // O sinal e ligado antes da RPC inicial e desligado em sucesso e em falha.
  const start = functionBody(core, 'startCodexAppOnce');
  assert.ok(start.indexOf('window.APP_BOOTSTRAP_PENDING = true') < start.indexOf('google.script.run'));
  // Desligado na resposta da RPC (sucesso e falha) e ao aplicar o bootstrap embutido.
  assert.equal(start.split('window.APP_BOOTSTRAP_PENDING = false').length - 1, 3);
});

test('criacao, edicao, link direto e outros modulos passam pela prontidao central', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const pending = readProjectFile('IndexPendenciasScripts.html');
  const transport = readProjectFile('TransporteApp.html');
  assert.match(functionBody(client, 'toggleAgendaCreate'), /agendaComFormularioPronto_\(function\(\)/);
  assert.match(functionBody(client, 'abrirAgendaCreatePanelNovo'), /agendaComFormularioPronto_\(agendaAbrirCreatePanelNovoPronto_\)/);
  assert.match(functionBody(client, 'abrirAgendaEdicao'), /agendaComFormularioPronto_\(function\(\)/);
  assert.match(functionBody(client, 'abrirAgendaEdicaoComRegistro_'), /agendaComFormularioPronto_\(function\(\)/);
  assert.match(functionBody(client, 'agendaAbrirPendenteAposCarga'), /abrirAgendaEdicao\(id\)/);
  assert.match(pending, /agendaFetchEventoPorId_\(agendaId/);
  assert.match(pending, /aplicarAgendaNaRequisicao\(dados, 0\)/);
  assert.match(transport, /openerWin\.abrirAgendaRegistroPorId\(agendaId\)/);
});

test('novo agendamento abre sem aguardar a revalidacao remota e ignora cliques repetidos', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const toggle = functionBody(client, 'toggleAgendaCreate');
  const open = functionBody(client, 'agendaAbrirCreatePanelNovoPronto_');
  assert.match(toggle, /agendaCreatePanelJaAberto_\(\)\) return/);
  // Abre primeiro e revalida somente referencias vencidas: a revalidacao
  // forcada a cada abertura refazia as listas com o formulario em uso.
  assert.ok(toggle.indexOf('agendaAbrirCreatePanelNovoPronto_();') < toggle.indexOf('agendaRevalidarFormDataEmBackground(false);'));
  assert.doesNotMatch(toggle, /agendaRevalidarFormDataEmBackground\(true\)/);
  assert.match(functionBody(client, 'agendaRevalidarFormDataEmBackground'), /!force && !agendaFormDataEstaDesatualizado\(\)/);
  assert.doesNotMatch(toggle, /onComplete/);
  assert.match(open, /agendaCreatePanelJaAberto_\(\)\) return/);
});

test('listas do formulario sao montadas com uma unica atribuicao de HTML', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const select = { innerHTML: 'antigo', value: '', options: [], writes: 0 };
  Object.defineProperty(select, 'innerHTML', {
    set(value) { this.writes++; this.html = value; },
    get() { return this.html; }
  });
  select.insertAdjacentHTML = () => { throw new Error('nao deve inserir opcao por opcao'); };
  const context = vm.createContext({
    document: { getElementById: () => select },
    esc: (value) => String(value == null ? '' : value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
  });
  vm.runInContext(`function preencherAgendaSelect(id, lista, placeholder) {${functionBody(client, 'preencherAgendaSelect')}}`, context);

  select.writes = 0;
  context.preencherAgendaSelect('agParticipante', [
    { id: 'P-1', nome: 'Ana <b>', projeto: 'Alpha', numId: '001' },
    { id: 'P-2', nome: 'Bia', projeto: '', numId: '' }
  ], '');
  assert.equal(select.writes, 1);
  assert.equal(select.html,
    '<option value=""></option>' +
    '<option value="P-1" data-id="P-1" data-nome="Ana &lt;b>" data-participante-id="001">Ana &lt;b> — Alpha — ID 001</option>' +
    '<option value="P-2" data-id="P-2" data-nome="Bia" data-participante-id="">Bia</option>');

  select.writes = 0;
  context.preencherAgendaSelect('agMedico', ['Dr. A'], null);
  assert.equal(select.writes, 1);
  assert.equal(select.html, '<option value="Dr. A">Dr. A</option>');
});

test('escritas pontuais na Agenda invalidam o cache de janelas de validade longa', () => {
  const server = readProjectFile('WebApp.gs');
  assert.match(server, /var AGENDA_WINDOW_CACHE_TTL_SECONDS_ = 300;/);
  assert.match(server, /var AGENDA_DATE_INDEX_CACHE_TTL_SECONDS_ = 300;/);
  const vincular = functionBody(server, 'vincularReservaKitAgenda');
  assert.ok(vincular.indexOf('AGENDA_CFG.col.id).setValue(agendaId)') < vincular.indexOf('agendaInvalidateWindowCache_()'));
  const notificar = functionBody(server, 'verificarNotificacoes_');
  assert.match(notificar, /if \(controleGravado\) agendaInvalidateWindowCache_\(\);/);
  assert.equal(notificar.split('controleGravado = true').length - 1, 3);
});

test('fallback do formulario usa carga completa, legado validado e somente codigos permitidos', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const fallback = functionBody(client, 'agendaFallbackCargaCompleta_');
  const legacy = functionBody(client, 'agendaCarregarFormDataLegado_');
  assert.match(fallback, /forceLegacyFull: true/);
  assert.match(fallback, /agendaCarregarFormDataLegado_\(\{ fallbackAttempt: true \}\)/);
  assert.match(legacy, /agendaReferenceDataValidation_\(d\)/);
  assert.match(legacy, /validation\.ok && applyAgendaFormData\(d\)/);
  assert.match(legacy, /if \(!options\.fallbackAttempt\) agendaFallbackCargaCompleta_/);
  assert.match(legacy, /\.getDadosFormularioAgenda\(true\)/);

  const strictCalls = [];
  const strictServer = agendaServer({
    Utilities: { formatDate: () => '20260804' },
    Session: { getScriptTimeZone: () => 'America/Sao_Paulo' }
  });
  strictServer.agendaGetDadosFormularioAgendaCached_ = (key, forceRefresh, strict) => {
    strictCalls.push({ key, forceRefresh, strict });
    return {};
  };
  strictServer.getDadosFormularioAgenda();
  strictServer.getDadosFormularioAgenda(true);
  assert.deepEqual(strictCalls, [
      { key: 'AgendaFormData:v12:20260804', forceRefresh: false, strict: false },
      { key: 'AgendaFormDataStrict:v6:20260804', forceRefresh: false, strict: true }
  ]);
  assert.match(functionBody(readProjectFile('WebApp.gs'), 'getAppBootstrapData'), /getDadosFormularioAgenda\(true\)/);

  const logs = [];
  const server = agendaServer({ Logger: { log: (message) => logs.push(message) } });
  server.codexGetCurrentUserAccess = () => ({ ok: true, role: 'admin' });
  assert.equal(server.agendaWindowFallbackLog('truncated'), true);
  assert.equal(server.agendaWindowFallbackLog('segredo-nao-permitido'), true);
  assert.deepEqual(logs.map((message) => JSON.parse(message.replace(/^\[CODEX_AGENDA_FALLBACK\]\s*/, '')).code), [
    'truncated',
    'invalid_payload'
  ]);
  assert.equal(logs.some((message) => message.includes('segredo-nao-permitido')), false);
});

test('atualizacao administrativa renova somente referencias e preserva as janelas de eventos', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const core = readProjectFile('IndexCoreScripts.html');
  const notify = functionBody(client, 'notificarAgendaReferenciasAlteradas');
  const refresh = functionBody(client, 'agendaAtualizarReferenciasPendentes_');
  const configInvalidation = functionBody(client, 'invalidarAgendaConfigCache');
  const applyOptions = functionBody(client, 'atualizarAgendaFormDataOpcoes');

  assert.match(notify, /referenceDataDirty = true/);
  assert.match(notify, /APP_BOOTSTRAP_DATA\.agendaFormData = null/);
  assert.match(refresh, /getAgendaReferenceDataFresh\(true\)/);
  assert.match(refresh, /atualizarAgendaFormDataOpcoes\(data, \{ preservarValoresAtuais: true \}\)/);
  assert.match(refresh, /agendaWindowMemoryCacheUpdateReferenceData_\(data\)/);
  assert.doesNotMatch(refresh, /carregarAgendaEventos|agendaWindowMemoryCacheClear_/);
  assert.match(applyOptions, /if \(options\.preservarValoresAtuais\)[\s\S]*agendaRestoreValues\(atuais\)[\s\S]*else[\s\S]*agendaRestoreEditRecordValues_\(true\)/);
  assert.match(configInvalidation, /invalidateCadastroBootstrapCache\(\)/);
  assert.match(functionBody(core, 'salvarMedicoApp'), /notificarAgendaReferenciasAlteradas\(\)/);
  assert.match(functionBody(core, 'atualizarAgendaMonitoresAposCadastro'), /notificarAgendaReferenciasAlteradas/);
});

test('servidor invalida todos os caches de referencias e oferece leitura fresca autorizada', () => {
  const removed = [];
  const server = agendaServer({
    Utilities: { formatDate: () => '20260817' },
    Session: { getScriptTimeZone: () => 'America/Sao_Paulo' }
  });
  server.codexCacheRemoveAll_ = (keys) => removed.push(...keys);
  server.codexCacheRemove_ = (key) => removed.push(key);
  server.clearCodexRuntimeCaches_();
  assert.ok(removed.includes('AgendaFormDataStrict:v3:20260817'));
  assert.ok(removed.includes('AgendaBootstrapReferenceData:v3:20260817'));
  assert.ok(removed.includes('AgendaBootstrapReferenceRevalidated:v2:20260817'));

  let forceRefresh = null;
  server.codexGetCurrentUserAccess = () => ({ ok: true, role: 'admin' });
  server.agendaGetReferenceData_ = (force) => {
    forceRefresh = force;
    return validAgendaReferenceData();
  };
  const result = server.getAgendaReferenceDataFresh();
  assert.equal(forceRefresh, true);
  assert.deepEqual(Array.from(result.medicos), []);
  assert.equal(server.CODEX_CACHE_BYPASS_READS_, false);

  server.codexGetCurrentUserAccess = () => ({ ok: false, message: 'Negado' });
  assert.throws(() => server.getAgendaReferenceDataFresh(), /Negado/);
});

test('revalidacao inicial da referencia e coalescida sem trocar a leitura fresca administrativa', () => {
  const writes = [];
  const server = agendaServer({
    Utilities: { formatDate: () => '20260817' },
    Session: { getScriptTimeZone: () => 'America/Sao_Paulo' }
  });
  server.codexGetCurrentUserAccess = () => ({ ok: true, role: 'admin' });
  server.agendaWindowedLoadingV2EnabledForAccess_ = () => true;
  server.codexCacheGet_ = () => null;
  server.codexCachePut_ = (key, value, ttl) => writes.push({ key, value, ttl });
  const refreshes = [];
  server.agendaGetReferenceData_ = (forceRefresh, useCanaryCache) => {
    refreshes.push({ forceRefresh, useCanaryCache });
    return validAgendaReferenceData();
  };

  assert.deepEqual(server.getAgendaReferenceDataBackgroundRevalidate().medicos, []);
  assert.deepEqual(refreshes, [{ forceRefresh: true, useCanaryCache: true }]);
  assert.equal(writes[0].key, 'AgendaBootstrapReferenceRevalidated:v2:20260817');
  assert.equal(writes[0].ttl, server.AGENDA_REFERENCE_BACKGROUND_REVALIDATE_TTL_SECONDS_);
  assert.equal(server.CODEX_CACHE_BYPASS_READS_, false);

  refreshes.length = 0;
  writes.length = 0;
  server.codexCacheGet_ = () => ({ refreshed: true });
  server.getAgendaReferenceDataBackgroundRevalidate();
  assert.deepEqual(refreshes, [{ forceRefresh: false, useCanaryCache: true }]);
  assert.equal(writes.length, 0);

  const client = readProjectFile('IndexAgendaScripts.html');
  const refresh = functionBody(client, 'agendaAtualizarReferenciasPendentes_');
  const schedule = functionBody(client, 'agendaAgendarRevalidacaoInicialReferencias_');
  const loadWindow = functionBody(client, 'carregarAgendaEventosPorJanela_');
  assert.match(refresh, /options\.background === true[\s\S]*getAgendaReferenceDataBackgroundRevalidate\(\)/);
  assert.match(refresh, /getAgendaReferenceDataFresh\(true\)/);
  assert.match(schedule, /window\.setTimeout[\s\S]*agendaFormularioEstaPronto_[\s\S]*agendaAtualizarReferenciasPendentes_\(\{ background: true \}\)/);
  assert.doesNotMatch(schedule, /carregarAgendaEventos|agendaWindowMemoryCacheClear_/);
  assert.match(loadWindow, /options\.initialLoad && forcar !== true\) agendaAgendarRevalidacaoInicialReferencias_\(\)/);
});

test('validacao distingue listas vazias validas de datasets ausentes ou com falha', () => {
  const server = agendaServer();
  const valid = validAgendaReferenceData();
  assert.equal(server.agendaValidateReferenceData_(valid), valid);
  const missing = validAgendaReferenceData();
  delete missing.participantes;
  assert.throws(() => server.agendaValidateReferenceData_(missing), /participantes/);
  assert.throws(() => server.agendaValidateReferenceData_(validAgendaReferenceData({ monitores: null })), /monitores/);
  assert.throws(() => server.agendaValidateReferenceData_(validAgendaReferenceData({ courierConfig: [] })), /courierConfig/);
});

test('referencias do bootstrap preservam campos, aliases e ordem do formulario atual', () => {
  const server = agendaServer({
    SpreadsheetApp: { getActiveSpreadsheet: () => ({}) }
  });
  server.getSheetByPossibleNames_ = () => ({ getLastRow: () => 1 });
  server.getProjetoOptions_ = () => [];
  server.getAgendaLaboratorios_ = () => [];
  server.getAgendaCouriers_ = () => [];
  server.getAgendaCourierConfigs_ = () => ({});
  server.getAgendaProjetoCourierMap_ = () => ({});
  server.getAgendaFeriadosOperacionais_ = () => [];
  server.getAgendaTemperaturas_ = () => [];
  server.getAgendaCourierStatuses_ = () => [];
  server.getAgendaKitsEstoque_ = () => [];
  server.getAgendaEventTypes_ = () => [];
  server.getAgendaMonitoriaSalas_ = () => [];
  server.getAgendaStatuses_ = () => [];
  server.getAgendaProcedimentoChips_ = () => [];
  // 10/12: monitores e laboratórios custavam ~3 s cada por reautorizar (releitura de Users) dentro do bootstrap.
  server.codexAssertCanRead_ = () => { throw new Error('referencias nao devem reautorizar'); };
  server.getLabCentralDados_ = () => [{ nomeAbreviado: 'Q2' }, { nomeAbreviado: 'LabCorp' }, { nomeAbreviado: 'q2' }];
  server.getMonitoresDados_ = () => [{ id: 'M1', nome: 'Monitor' }];
  server.agendaEmailEnabled_ = () => false;

  const result = server.agendaBuildDadosFormularioAgenda_(true);
  assert.deepEqual(result.laboratoriosDestino, ['LabCorp', 'Q2']);
  assert.deepEqual(result.monitores.map(m => m.id), ['M1']);
  // As funções públicas continuam autorizando antes de ler.
  assert.throws(() => server.getMonitores(), /reautorizar/);
  assert.throws(() => server.getLabCentral(), /reautorizar/);
  assert.deepEqual(Object.keys(result), [
    'participantes', 'medicos', 'prestadores', 'projetos', 'laboratorios', 'couriers',
    'courierConfig', 'projectCourierMap', 'feriados', 'temperaturas', 'statusCourier', 'laboratoriosDestino', 'kitsColeta',
    'tiposEvento', 'salasMonitoria', 'status', 'procedimentoChips', 'monitores',
    'emailLabAtivo', 'hojeIso'
  ]);
  assert.match(functionBody(readProjectFile('WebApp.gs'), 'getDadosFormularioAgenda'), /agendaGetDadosFormularioAgendaCached_\(cacheKey, false, false\)/);
  server.getSheetByPossibleNames_ = () => null;
  assert.throws(() => server.agendaBuildDadosFormularioAgenda_(true), /Dataset obrigatorio/);
});

test('bootstrap torna truncamento impeditivo e nao declara intervalo incompleto como carregado', () => {
  const server = agendaServer();
  server.codexGetCurrentUserAccess = () => ({ ok: true, role: 'admin' });
  server.agendaGetReferenceData_ = () => validAgendaReferenceData();
  server.agendaGetEventosPorPeriodo_ = () => ({
    items: [{ id: 'EVT-1', rowIndex: 2, recordVersion: 'R1', editRecordVersion: 'E1' }],
    total: 5001,
    truncated: true,
    outOfOrder: false
  });

  const result = server.getAgendaBootstrap('2026-07-14', '2026-07-21', false);
  assert.equal(result.truncated, true);
  assert.equal(result.complete, false);
  assert.equal(result.range.loadedStart, '');
  assert.equal(result.range.loadedEndExclusive, '');
  assert.equal(result.range.total, 5001);
  assert.equal(result.range.loaded, 1);
});

test('forceRefresh ignora o cache proprio sem remove-lo globalmente', () => {
  const server = agendaServer();
  let reads = 0;
  let writes = 0;
  server.codexCacheGet_ = () => {
    reads += 1;
    return { origem: 'cache' };
  };
  server.codexCachePut_ = () => { writes += 1; };
  server.agendaBuildDadosFormularioAgenda_ = () => ({ origem: 'planilha' });

  assert.equal(server.agendaGetDadosFormularioAgendaCached_('chave', false, false).origem, 'cache');
  assert.equal(server.agendaGetDadosFormularioAgendaCached_('chave', true, true).origem, 'planilha');
  assert.equal(reads, 1);
  assert.equal(writes, 1);
  assert.doesNotMatch(functionBody(readProjectFile('WebApp.gs'), 'agendaGetDadosFormularioAgendaCached_'), /codexCacheRemove_|remove\(/);
});

test('referencias do bootstrap usam TTL proprio, telemetria sem dados e evitam cache acima do limite', () => {
  const logs = [];
  const server = agendaServer({
    Logger: { log: (message) => logs.push(message) },
    Utilities: {
      formatDate: () => '20260910',
      newBlob: (value) => ({ getBytes: () => Array.from(Buffer.from(value, 'utf8')) })
    },
    Session: { getScriptTimeZone: () => 'America/Sao_Paulo' }
  });
  let writes = 0;
  let markers = 0;
  server.codexCacheGet_ = () => null;
  server.codexCachePut_ = (key, value, ttl) => {
    // A carga fresca tambem grava o marcador que dispensa a revalidacao imediata.
    if (/^AgendaBootstrapReferenceRevalidated:v2:/.test(key)) {
      markers += 1;
      assert.equal(ttl, server.AGENDA_REFERENCE_BACKGROUND_REVALIDATE_TTL_SECONDS_);
      assert.deepEqual(Object.assign({}, value), { refreshed: true });
      return true;
    }
    writes += 1;
    assert.match(key, /^AgendaBootstrapReferenceData:v3:/);
    assert.equal(ttl, server.AGENDA_REFERENCE_CACHE_TTL_SECONDS_);
    return true;
  };
  server.agendaBuildDadosFormularioAgenda_ = () => validAgendaReferenceData();

  assert.deepEqual(server.agendaGetReferenceData_(false, true).medicos, []);
  assert.equal(writes, 1);
  assert.equal(markers, 1);
  const telemetry = logs.map((message) => JSON.parse(message.replace(/^\[CODEX_AGENDA_REFERENCE_CACHE\]\s*/, '')));
  assert.deepEqual(telemetry.map((entry) => entry.outcome), ['miss', 'stored']);
  assert.equal(telemetry.every((entry) => Object.keys(entry).sort().join(',') === 'bytes,forceRefresh,outcome,ttlSeconds'), true);
  assert.equal(logs.some((message) => /Pessoa|sigilosa|medicos/i.test(message)), false);

  logs.length = 0;
  writes = 0;
  server.AGENDA_REFERENCE_CACHE_MAX_BYTES_ = 1;
  server.agendaGetReferenceData_(false, true);
  assert.equal(writes, 0);
  assert.match(logs.join('\n'), /"skip_oversize"/);
});

test('telemetria do bootstrap registra motivo seguro e subetapas sem identificar usuario', () => {
  const logs = [];
  const server = agendaServer({ Logger: { log: (message) => logs.push(message) } });

  server.agendaLogBootstrapRequest_({ ok: true, role: 'readonly', userEmail: 'sigiloso@example.test' }, true, 'entrada-nao-confiavel', true);
  const entry = JSON.parse(logs[0].replace(/^\[CODEX_AGENDA_BOOTSTRAP_REQUEST\]\s*/, ''));
  assert.deepEqual(entry, {
    forceRefresh: true,
    refreshReason: 'forced_refresh',
    role: 'readonly',
    windowedLoading: true
  });
  assert.doesNotMatch(logs[0], /sigiloso|example/i);

  const source = readProjectFile('WebApp.gs');
  const build = functionBody(source, 'agendaBuildDadosFormularioAgenda_');
  ['participantes', 'projetos', 'courier_config', 'kits_coleta', 'monitores'].forEach((stage) => {
    assert.match(build, new RegExp("measureReference\\('" + stage + "'"));
  });
  assert.match(functionBody(source, 'agendaGetBootstrapForAccess_'), /agendaGetReferenceData_\(false, canaryEnabled, function/);
});

test('cliente nao revalida formulario durante bootstrap da janela', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const refresh = functionBody(client, 'agendaRevalidarFormDataEmBackground');
  const loadWindow = functionBody(client, 'carregarAgendaEventosPorJanela_');
  assert.match(client, /var _agendaBootstrapInFlightRequestId = 0;/);
  assert.match(client, /function agendaBootstrapEstaEmCurso_\(\)/);
  assert.match(refresh, /!force && agendaWindowedLoadingAtivo_\(\) && agendaBootstrapEstaEmCurso_\(\)/);
  assert.match(loadWindow, /_agendaBootstrapInFlightRequestId = requestId/);
  assert.match(loadWindow, /concluirBootstrap\(\)/);
});

test('hidratação indexada preserva a proteção contra participantes ambíguos', () => {
  const server = agendaServer();
  server.getCodexSheetDataByName_ = (name) => {
    assert.equal(name, 'Participantes');
    return [
      ['ID', 'Nome', '', '', 'ID Participante', 'Projeto', 'Braço'],
      ['CAD-1', 'Pessoa única', '', '', 'P-001', 'Projeto A', 'A'],
      ['CAD-2', 'Pessoa duplicada', '', '', 'P-002', 'Projeto A', 'B'],
      ['CAD-3', 'Pessoa duplicada', '', '', 'P-002', 'Projeto A', 'C']
    ];
  };
  const eventos = [
    { participante: 'Pessoa única', participanteCadastroId: '', idParticipante: '', projeto: 'Projeto A', braco: '' },
    { participante: 'Pessoa duplicada', participanteCadastroId: '', idParticipante: '', projeto: 'Projeto A', braco: '' }
  ];

  server.agendaHydrateParticipantFields_(eventos);

  assert.deepEqual(eventos[0], {
    participante: 'Pessoa única', participanteCadastroId: 'CAD-1', idParticipante: 'P-001', projeto: 'Projeto A', braco: 'A'
  });
  assert.deepEqual(eventos[1], {
    participante: 'Pessoa duplicada', participanteCadastroId: '', idParticipante: '', projeto: 'Projeto A', braco: ''
  });
});

test('diretório de hidratação cacheado é usado pelo bootstrap por período', () => {
  const server = agendaServer();
  let cached = null;
  let reads = 0;
  server.codexCacheGet_ = () => cached;
  server.codexCachePut_ = (_key, value) => {
    cached = value;
    return true;
  };
  server.getCodexSpreadsheet_ = () => ({
    getSheetByName: (name) => {
      assert.equal(name, 'Participantes');
      return {
        getLastRow: () => 3,
        getRange: (_row, _column, rows, columns) => ({
          getValues: () => {
            reads += 1;
            assert.equal(rows, 2);
            assert.equal(columns, 7);
            return [
              ['CAD-1', 'Pessoa histórica', '', '', 'P-001', 'Projeto A', 'Braço A'],
              ['CAD-2', 'Pessoa inativa', '', '', 'P-002', 'Projeto A', 'Braço B']
            ];
          }
        })
      };
    }
  });
  const first = [{ participante: 'Pessoa histórica', participanteCadastroId: '', idParticipante: '', projeto: 'Projeto A', braco: '' }];
  const second = [{ participante: 'Pessoa inativa', participanteCadastroId: '', idParticipante: '', projeto: 'Projeto A', braco: '' }];

  server.agendaHydrateParticipantFields_(first, { useCanaryCache: true });
  assert.equal(cached.version, 1);
  assert.ok(cached.byCadastro['CAD-1']);
  server.agendaParticipantHydrationRows_ = () => { throw new Error('o índice de participantes deve atender a carga quente'); };
  server.agendaHydrateParticipantFields_(second, { useCanaryCache: true });

  assert.equal(reads, 1);
  assert.equal(first[0].braco, 'Braço A');
  assert.equal(second[0].participanteCadastroId, 'CAD-2');

  const bootstrap = functionBody(readProjectFile('WebApp.gs'), 'agendaGetBootstrapForAccess_');
  assert.match(bootstrap, /var canaryEnabled = agendaWindowedLoadingV2EnabledForAccess_\(access\)/);
  assert.match(bootstrap, /useCanaryCache: canaryEnabled, useCanaryDateIndex: canaryEnabled/);
  assert.match(functionBody(readProjectFile('WebApp.gs'), 'clearCodexRuntimeCaches_'), /agendaInvalidateParticipantHydrationCache_\(\)/);
});

test('índice de datas é cacheado na carga por período e é invalidado após escrita da Agenda', () => {
  const server = agendaServer();
  const rows = [
    agendaRow(server, { id: 'EVT-1', data: '2026-07-14', idParticipante: 'P-1', braco: 'A' }),
    agendaRow(server, { id: 'EVT-2', data: '2026-07-16', idParticipante: 'P-2', braco: 'B' })
  ];
  const calls = [];
  const cache = new Map();
  server.getAgendaSheetForRead_ = () => fakeAgendaRows(server, rows, calls);
  server.codexCacheGet_ = (key) => cache.get(key) || null;
  server.codexCachePut_ = (key, value) => {
    cache.set(key, value);
    return true;
  };
  server.codexCacheRemoveAll_ = (keys) => keys.forEach((key) => cache.delete(key));
  server.codexCacheRemove_ = (key) => cache.delete(key);

  server.agendaGetEventosPorPeriodo_('2026-07-14', '2026-07-21', 5000, true, null, { useCanaryDateIndex: true });
  server.agendaGetEventosPorPeriodo_('2026-07-14', '2026-07-21', 5000, true, null, { useCanaryDateIndex: true });
  const dateReads = () => calls.filter((call) => call.column === server.AGENDA_CFG.col.data && call.numColumns === 1).length;
  assert.equal(dateReads(), 1);
  const cachedIndex = cache.get(server.agendaDateIndexCacheKey_());
  assert.equal(Array.isArray(cachedIndex.entries), true);
  assert.equal(cachedIndex.entries.length, 2);
  assert.equal(server.agendaDateIndexLowerBound_(cachedIndex.entries, new Date('2026-07-15').getTime()), 1);

  server.agendaInvalidateDateIndexCache_();
  server.agendaGetEventosPorPeriodo_('2026-07-14', '2026-07-21', 5000, true, null, { useCanaryDateIndex: true });
  assert.equal(dateReads(), 2);

  server.agendaGetEventosPorPeriodo_('2026-07-14', '2026-07-21', 5000, true, null, { useCanaryDateIndex: false });
  assert.equal(dateReads(), 3);

  const source = readProjectFile('WebApp.gs');
  assert.match(functionBody(source, 'clearCodexRuntimeCaches_'), /agendaInvalidateDateIndexCache_\(\)/);
  assert.match(functionBody(source, 'atualizarAgendaEventoCompleto'), /agendaInvalidateDateIndexCache_\(\)/);
  assert.match(functionBody(source, 'agendaAtualizarPeriodoEvento_'), /agendaInvalidateDateIndexCache_\(\)/);
  assert.match(functionBody(source, '_gravarLinhaEvento'), /agendaInvalidateDateIndexCache_\(\)/);
  assert.match(functionBody(source, 'agendaGetEventosPorPeriodo_'), /agendaDateIndexLowerBound_/);
});

test('shell da Agenda aparece antes do bootstrap unificado, sem iniciar RPC separada', () => {
  const source = readProjectFile('IndexCoreScripts.html');
  const agendaClient = readProjectFile('IndexAgendaScripts.html');
  const nav = readProjectFile('IndexContent.html');
  const start = functionBody(source, 'startCodexAppOnce');
  const shell = functionBody(source, 'abrirShellInicialAgendaCanario_');
  const initialRequest = functionBody(source, 'appInitialBootstrapRequest_');
  const initialPage = functionBody(source, 'abrirPaginaInicialApp');
  const route = functionBody(source, 'irPara');
  const init = functionBody(agendaClient, 'initAgendaV1');
  const applyInitial = functionBody(agendaClient, 'agendaAplicarBootstrapInicial_');

  assert.ok(start.indexOf('abrirShellInicialAgendaCanario_()') < start.indexOf('.getAppBootstrapData(bootstrapRequest)'));
  assert.match(shell, /irPara\('agenda', \{ initial: true, shellOnly: true \}\)/);
  assert.match(initialRequest, /page: 'agenda', agendaRange:/);
  assert.match(initialPage, /goToday: \(pagina \|\| 'agenda'\) === 'agenda'/);
  assert.match(route, /options\.goToday && typeof agendaEntrarNoHoje_ === 'function'/);
  assert.match(nav, /onclick="irPara\('agenda', \{ goToday: true \}\)"/);
  assert.ok(route.indexOf('if (options.shellOnly)') < route.indexOf("if (pagina === 'agenda') {"));
  assert.ok(init.indexOf('agendaAplicarBootstrapInicial_()') < init.indexOf('carregarAgendaEventos(false'));
  assert.match(applyInitial, /window\.APP_BOOTSTRAP_DATA && window\.APP_BOOTSTRAP_DATA\.agendaBootstrap/);
  assert.match(agendaClient, /agendaRenderAposCarga_\(\)/);
  assert.match(readProjectFile('Index.html'), /INDEX_INITIAL_AGENDA_CANARY_SHELL/);
  assert.match(readProjectFile('WebApp.gs'), /tplIndex\.agendaCanaryShell = tplIndex\.paginaInicial === 'agenda'/);
});

test('entrada da Agenda no Hoje preserva a semantica do botao Hoje', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const enter = functionBody(client, 'agendaEntrarNoHoje_');
  const afterLoad = functionBody(client, 'agendaRenderAposCarga_');
  const calls = [];
  const input = { value: '' };
  const context = vm.createContext({
    Date,
    STATE: { agenda: { eventsLoadedAt: 123 } },
    _agendaWeekOffset: 4,
    _agendaFocarHojeAposCarga: false,
    _agendaEventosLoadedAt: 123,
    document: { getElementById: () => input },
    agendaIso: () => '2026-09-18',
    agendaHojeIso_: () => '2026-09-18',
    agendaNavigateToWeekOffset_: (offset, callback) => {
      calls.push(offset);
      context._agendaWeekOffset = offset;
      if (callback) callback();
    },
    agendaScrollToToday: () => calls.push('scroll'),
    setTimeout: (callback) => callback()
  });
  vm.runInContext(`function agendaEntrarNoHoje_() {${enter}}`, context);

  context.agendaEntrarNoHoje_();

  assert.equal(context._agendaWeekOffset, 0);
  assert.equal(input.value, '2026-09-18');
  assert.deepEqual(calls, [0, 'scroll']);
  assert.equal(context._agendaFocarHojeAposCarga, false);

  const pendingCalls = [];
  const pendingContext = vm.createContext({
    Date,
    STATE: { agenda: { eventsLoadedAt: 0 } },
    _agendaWeekOffset: 3,
    _agendaFocarHojeAposCarga: false,
    _agendaEventosLoadedAt: 0,
    document: { getElementById: () => input },
    agendaIso: () => '2026-09-18',
    agendaHojeIso_: () => '2026-09-18',
    renderAgendaOperacional: () => pendingCalls.push('render'),
    agendaScrollToToday: () => pendingCalls.push('scroll'),
    setTimeout: (callback) => callback()
  });
  vm.runInContext(`function agendaEntrarNoHoje_() {${enter}}`, pendingContext);
  vm.runInContext(`function agendaRenderAposCarga_() {${afterLoad}}`, pendingContext);

  pendingContext.agendaEntrarNoHoje_();
  assert.equal(pendingContext._agendaFocarHojeAposCarga, true);
  assert.equal(pendingContext._agendaWeekOffset, 0);
  assert.deepEqual(pendingCalls, []);
  pendingContext.agendaRenderAposCarga_();
  assert.deepEqual(pendingCalls, ['render', 'scroll']);
  assert.equal(pendingContext._agendaFocarHojeAposCarga, false);
});

test('Dashboard fornece a flag do shell canario exigida pelo template Index', () => {
  let dashboardTemplate;
  const output = {
    addMetaTag() { return this; },
    setTitle() { return this; }
  };
  const server = agendaServer({
    HtmlService: {
      createTemplateFromFile() {
        dashboardTemplate = {};
        dashboardTemplate.evaluate = () => output;
        return dashboardTemplate;
      }
    }
  });
  server.codexAuthorizeWebAppRequestSafe_ = () => ({ ok: true });

  server.doGet({ parameter: { page: 'dashboard' } });

  assert.equal(dashboardTemplate.agendaCanaryShell, false);
});

test('pesquisa historica e paginada em lotes sem serializar toda a agenda', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const server = readProjectFile('WebApp.gs');
  assert.match(client, /\.pesquisarAgendaHistorico\(query, null, 25\)/);
  assert.match(client, /\.pesquisarAgendaHistorico\(query, secao\.nextCursor, 25, direcao\)/);
  assert.match(client, /function agendaHistoricoVerMais\(direcao\)/);
  assert.match(server, /var batchSize = 200/);
  assert.match(server, /Math\.min\(Number\(pageSize \|\| 25\), 50\)/);
  assert.match(server, /nextCursor/);
});

function pesquisaServer(records, hojeIso) {
  const server = agendaServer();
  server.agendaParticipantHydrationRows_ = () => [];
  const calls = [];
  const sheet = fakeAgenda(server, records);
  const getRange = sheet.getRange;
  sheet.getRange = (...args) => { calls.push(args); return getRange(...args); };
  server.getAgendaSheetForRead_ = () => sheet;
  const [y, m, d] = hojeIso.split('-').map(Number);
  server.agendaPesquisaHojeTimestamp_ = () => new Date(y, m - 1, d).getTime();
  return { server, calls };
}

test('pesquisa historica separa proximos a partir de hoje e anteriores do mais recente', () => {
  const { server } = pesquisaServer([
    { id: '1', data: '2026-01-10', participante: 'Alpha' },
    { id: '2', data: '2026-11-20', participante: 'Alpha' },
    { id: '3', data: '2026-12-03', participante: 'Alpha' },
    { id: '4', data: '2026-12-10', participante: 'Outro' },
    { id: '5', data: '2027-02-01', participante: 'Alpha' },
    { id: '6', data: '2028-06-01', participante: 'Alpha' }
  ], '2026-12-03');
  const result = server.pesquisarAgendaHistorico('Alpha', null, 25);
  assert.deepEqual(Array.from(result.proximos.items, (r) => r.id), ['3', '5', '6']);
  assert.deepEqual(Array.from(result.anteriores.items, (r) => r.id), ['2', '1']);
  assert.equal(result.proximos.nextCursor, null);
  assert.equal(result.anteriores.nextCursor, null);
});

test('cursor da pesquisa historica continua cada secao sem repetir nem perder resultados', () => {
  const { server } = pesquisaServer([
    { id: '1', data: '2026-07-10', participante: 'Alpha' },
    { id: '2', data: '2026-07-11', participante: 'Outro' },
    { id: '3', data: '2026-07-12', participante: 'Alpha' },
    { id: '4', data: '2026-07-13', participante: 'Alpha' },
    { id: '5', data: '2026-07-14', participante: 'Outro' },
    { id: '6', data: '2026-07-15', participante: 'Alpha' }
  ], '2026-07-13');
  const first = server.pesquisarAgendaHistorico('Alpha', null, 1);
  assert.deepEqual(Array.from(first.proximos.items, (r) => r.id), ['4']);
  assert.deepEqual(Array.from(first.anteriores.items, (r) => r.id), ['3']);
  const proximos = server.pesquisarAgendaHistorico('Alpha', first.proximos.nextCursor, 1, 'proximos');
  const anteriores = server.pesquisarAgendaHistorico('Alpha', first.anteriores.nextCursor, 1, 'anteriores');
  assert.equal(proximos.anteriores, null);
  assert.deepEqual(Array.from(proximos.proximos.items, (r) => r.id), ['6']);
  assert.equal(proximos.proximos.nextCursor, null);
  assert.deepEqual(Array.from(anteriores.anteriores.items, (r) => r.id), ['1']);
  assert.equal(anteriores.anteriores.nextCursor, null);
  assert.throws(() => server.pesquisarAgendaHistorico('Alpha', 0, 1, 'lateral'), /Direcao da pesquisa invalida/);
  assert.throws(() => server.pesquisarAgendaHistorico('Alpha', null, 1, 'proximos'), /Cursor da pesquisa invalido/);
});

test('pesquisa historica ordena por data mesmo com registros fora de ordem na planilha', () => {
  const { server, calls } = pesquisaServer([
    { id: 'a', data: '2026-03-01', participante: 'Alpha' },
    { id: 'b', data: '2027-01-05', participante: 'Alpha' },
    { id: 'c', data: '2026-12-20', participante: 'Alpha' },
    { id: 'd', data: '2026-05-01', participante: 'Alpha' }
  ], '2026-12-03');
  const result = server.pesquisarAgendaHistorico('Alpha', null, 25);
  assert.deepEqual(Array.from(result.proximos.items, (r) => r.id), ['c', 'b']);
  assert.deepEqual(Array.from(result.anteriores.items, (r) => r.id), ['d', 'a']);
  // Indice de datas (1 coluna) + um intervalo por secao.
  assert.equal(calls.filter((args) => args[3] !== 1).length, 2);
});

test('abertura direta busca somente o evento solicitado', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const server = readProjectFile('WebApp.gs');
  assert.match(client, /function agendaFetchEventoPorId_\(id, rowIndex, onSuccess, onFailure\)/);
  assert.match(client, /\.getAgendaEventoPorId\(id, rowIndex \|\| undefined\)/);
  assert.match(client, /agendaFetchEventoPorId_\(agendaId, 0/);
  assert.match(server, /function getAgendaEventoPorId\(id, rowIndex\)/);
});

test('link para evento fora da janela busca por ID e abre o registro retornado', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const calls = [];
  const context = vm.createContext({
    String,
    _agendaAbrirAposCarga: '',
    irPara: (page) => calls.push(['page', page]),
    agendaFindEventoLocal_: () => null,
    agendaFetchEventoPorId_: (id, rowIndex, onSuccess) => {
      calls.push(['fetch', id, rowIndex]);
      onSuccess({ id, rowIndex: 999 });
    },
    agendaAbrirPendenteAposCarga: () => calls.push(['open']),
    snackErro: (message) => calls.push(['error', message]),
    appErrorMessage: (error) => String(error)
  });
  vm.runInContext(`function abrirAgendaRegistroPorId(agendaId) {${functionBody(client, 'abrirAgendaRegistroPorId')}}`, context);

  assert.equal(context.abrirAgendaRegistroPorId('EVT-FORA'), true);
  assert.deepEqual(calls, [
    ['page', 'agenda'],
    ['fetch', 'EVT-FORA', 0],
    ['open']
  ]);
});

test('projeto do participante sincroniza o autocomplete por nome, codigo ou ID estavel', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const body = functionBody(client, 'setAgendaSelectValue');
  const option = {
    value: 'Projeto Alpha',
    text: 'Projeto Alpha — PA',
    getAttribute: (name) => ({ 'data-codigo': 'PA', 'data-id': 'PROJ-1' })[name] || ''
  };
  const select = {
    options: [option],
    value: '',
    insertAdjacentHTML: () => { throw new Error('nao deve criar alias avulso'); }
  };
  const syncCalls = [];
  const context = vm.createContext({
    document: { getElementById: () => select },
    normAgenda: (value) => String(value || '').trim().toLowerCase(),
    esc: (value) => String(value || ''),
    sincronizarAutocompleteProjeto: (id) => syncCalls.push(id)
  });
  vm.runInContext(`function setAgendaSelectValue(id, value) {${body}}`, context);

  context.setAgendaSelectValue('agProjeto', 'PA');
  assert.equal(select.value, 'Projeto Alpha');
  context.setAgendaSelectValue('agProjeto', 'PROJ-1');
  assert.equal(select.value, 'Projeto Alpha');
  assert.deepEqual(syncCalls, ['agProjeto', 'agProjeto']);
  assert.match(functionBody(client, 'preencherAgendaSelect'), /data-codigo/);
  assert.match(functionBody(client, 'preencherAgendaSelect'), /data-id/);
});

test('projeto de visita ou consulta fica bloqueado no autocomplete enquanto o participante e carregado', () => {
  const agenda = readProjectFile('IndexAgendaScripts.html');
  const core = readProjectFile('IndexCoreScripts.html');
  const participantChange = functionBody(agenda, 'onAgendaParticipanteChange');
  assert.match(participantChange, /atualizarAgendaProjetoLock\(\);/);
  assert.match(participantChange, /getElementById\('agParticipante'\).*value !== referencia/);
  assert.match(functionBody(agenda, 'agendaTipoVisitaSelecionado'), /agendaTipoVisitaOuConsulta/);
  assert.match(functionBody(agenda, 'atualizarAgendaProjetoLock'), /sincronizarAutocompleteProjeto\('agProjeto'\)/);
  const sync = functionBody(core, 'sincronizarAutocompleteProjeto');
  assert.match(sync, /input\.disabled = !!select\.disabled/);
  assert.match(sync, /input\.classList\.toggle\('auto-fill', select\.classList\.contains\('auto-fill'\)\)/);
  assert.match(sync, /selectId === 'agProjeto' && select\.disabled/);
  assert.match(sync, /Preenchido pelo participante/);
  assert.match(readProjectFile('IndexContentAfterDashboard.html'), /for="agProjeto">Protocolo/);
});

test('Agenda sugere próximas visitas SoA e pendências sem vínculo sem bloquear visita livre ou projetos legados', () => {
  const agenda = readProjectFile('IndexAgendaScripts.html');
  const content = readProjectFile('IndexContentAfterDashboard.html');
  const server = runFile('WebApp.gs');
  const load = functionBody(agenda, 'atualizarAgendaVisitasSoA');
  assert.match(content, /id="agVisita"[^>]*list="agVisitaSoAList"/);
  assert.match(content, /id="agVisitaSoAList"/);
  assert.match(content, /Informe uma visita livre/);
  assert.match(load, /method: 'getAgendaVisitasSoASugeridas'/);
  assert.match(load, /visita livre continua permitida/i);
  assert.match(load, /projeto não possui Cronograma de Avaliações/i);
  assert.match(load, /até o último vínculo com o Cronograma de Avaliações foram ocultada\(s\)/i);
  assert.match(functionBody(agenda, 'onAgendaProjetoChange'), /atualizarAgendaVisitasSoA\(\)/);
  assert.match(functionBody(agenda, 'atualizarAgendaFormDataOpcoes'), /atualizarAgendaVisitasSoA\(\)/);
  assert.deepEqual(JSON.parse(JSON.stringify(server.agendaSoAFiltrarSugestoesParticipante_([
    { idSoA: 'TRI', nome: 'Triagem', ativo: true },
    { idSoA: 'C1D1', nome: 'Dia 1 do Ciclo 1', ativo: true },
    { idSoA: 'C2D1', nome: 'Dia 1 do Ciclo 2', ativo: true }
  ], [
    { id: 'A1', concluida: true },
    { id: 'A2', concluida: true },
    { id: 'A3', concluida: false }
  ], { A1: 'TRI', A3: 'C1D1' }))), {
    visitas: [
      { idSoA: 'C2D1', nome: 'Dia 1 do Ciclo 2', ativo: true }
    ],
    concluidasOcultadas: 1,
    historicasSemVinculo: 1,
    visitasAnterioresOcultadas: 2
  });
});

test('resumo do participante e exibido de imediato e atualiza a ultima visita em segundo plano', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const server = readProjectFile('WebApp.gs');
  const change = functionBody(client, 'onAgendaParticipanteChange');
  assert.match(change, /agendaParticipanteInfoPrecarregada_\(referencia\)/);
  assert.match(change, /agendaAplicarParticipanteInfo_\(infoPrecarregada, options\)/);
  assert.match(change, /_ultimaVisitaPendente/);
  assert.match(functionBody(client, 'agendaParticipanteInfoHtml_'), /ag-part-info-row/);
  assert.match(functionBody(client, 'agendaParticipanteInfoHtml_'), /Nascimento/);
  assert.match(functionBody(client, 'agendaParticipanteInfoHtml_'), /Intervalo desde a última visita/);
  assert.match(functionBody(client, 'agendaIntervaloDesdeUltimaVisita_'), /ultimaVisitaDataIso/);
  assert.match(functionBody(client, 'agendaIntervaloDesdeUltimaVisita_'), /86400000/);
  assert.match(functionBody(server, 'agendaParticipantesFormulario_'), /calcularIdadeAgenda_/);
  assert.match(functionBody(server, 'agendaBuildDadosFormularioAgenda_'), /participantes:\s*measureReference\('participantes'/);
  assert.match(functionBody(server, 'getInfoParticipante'), /ultimaVisitaDataIso/);
  assert.match(readProjectFile('IndexContentAfterDashboard.html'), /atualizarAgendaIntervaloUltimaVisita\(\)/);
});

test('descoberta readonly do ID de cadastro preserva Agenda legada sem escrever', () => {
  const server = agendaServer();
  let writes = 0;
  const headers = Array(52).fill('');
  headers[51] = 'Backup - Temperatura';
  const sheet = {
    getLastColumn: () => headers.length,
    getRange: () => ({
      getValues: () => [headers],
      setValue: () => { writes += 1; throw new Error('readonly'); },
      setValues: () => { writes += 1; throw new Error('readonly'); }
    }),
    insertColumnsAfter: () => { writes += 1; throw new Error('readonly'); }
  };
  assert.equal(server.agendaResolveParticipanteCadastroColumnForRead_(sheet), 0);
  assert.equal(server.AGENDA_CFG.idx.participanteCadastroId, -1);
  assert.equal(writes, 0);
});

test('nova ou edição de visita na mesma data exige confirmação e mantém saída sem salvar em destaque', () => {
  const server = agendaServer({ CadastroRules_: runFile('CadastroRules.gs').CadastroRules_ });
  const existing = agendaRow(server, {
    id: 'EVT-EXISTENTE', data: new Date(2026, 7, 28), tipo: 'Visita',
    participante: 'Pessoa A', idParticipante: 'P-001', projeto: 'Projeto A'
  });
  const agenda = fakeAgendaRows(server, [existing]);

  const duplicate = server.agendaVisitaCriadaNaMesmaData_(agenda, {
    tipo: 'Visita', participante: 'Pessoa A', participanteId: 'P-001', projeto: 'Projeto A'
  }, new Date(2026, 7, 28, 14, 30));
  assert.equal(duplicate.visitaMesmaData, true);
  assert.equal(duplicate.quantidade, 1);
  assert.match(duplicate.mensagem, /Já existe uma visita criada/);

  assert.equal(server.agendaVisitaCriadaNaMesmaData_(agenda, {
    tipo: 'Visita', participante: 'Pessoa B', participanteId: 'P-002', projeto: 'Projeto A'
  }, new Date(2026, 7, 28)), null);
  assert.equal(server.agendaVisitaCriadaNaMesmaData_(agenda, {
    tipo: 'Consulta', participante: 'Pessoa A', participanteId: 'P-001', projeto: 'Projeto A'
  }, new Date(2026, 7, 28)), null);
  assert.equal(server.agendaVisitaCriadaNaMesmaData_(agenda, {
    id: 'EVT-EXISTENTE', tipo: 'Visita', participante: 'Pessoa A', participanteId: 'P-001', projeto: 'Projeto A'
  }, new Date(2026, 7, 28)), null, 'a edição não deve alertar sobre o próprio evento');
  assert.equal(server.agendaVisitaCriadaNaMesmaData_(agenda, {
    id: 'ID-LEGADO-DIVERGENTE', tipo: 'Visita', participante: 'Pessoa A', participanteId: 'P-001', projeto: 'Projeto A'
  }, new Date(2026, 7, 28), 'EVT-EXISTENTE'), null,
  'a edição deve priorizar o ID da linha localizada ao salvar atualização parcial');

  const calls = [];
  const measuredAgenda = fakeAgendaRows(server, [existing], calls);
  server.agendaVisitaCriadaNaMesmaData_(measuredAgenda, {
    tipo: 'Visita', participante: 'Pessoa A', participanteId: 'P-001', projeto: 'Projeto A'
  }, new Date(2026, 7, 28));
  assert.equal(calls[0].column, server.AGENDA_CFG.col.data);
  assert.equal(calls[0].numColumns, 1);
  assert.equal(calls[1].column, 1);
  assert.equal(calls[1].numColumns, Math.max(server.AGENDA_CFG.col.projeto, server.AGENDA_CFG.col.participanteCadastroId || 0));

  const client = readProjectFile('IndexAgendaScripts.html');
  const serverSource = readProjectFile('WebApp.gs');
  const markup = readProjectFile('IndexContentAfterDashboard.html');
  ['salvarNovoEventoCompleto', 'salvarNovoEventoComFeriado'].forEach((name) => {
    const save = functionBody(serverSource, name);
    assert.match(save, /agendaVisitaCriadaNaMesmaData_\(agenda, dados, d\)/);
    assert.match(save, /dados\.salvarVisitaMesmaDataConfirmado !== true/);
  });
  const update = functionBody(serverSource, 'atualizarAgendaEventoCompleto');
  assert.match(update, /agendaVisitaCriadaNaMesmaData_\(agenda, dados, d, rowAnterior\[AGENDA_CFG\.idx\.id\]\)/);
  assert.match(update, /dados\.salvarVisitaMesmaDataConfirmado !== true/);
  assert.match(functionBody(client, 'salvarAgendaEvento'), /payload\.salvarVisitaMesmaDataConfirmado = true/);
  assert.match(functionBody(client, 'salvarAgendaEvento'), /res && res\.visitaMesmaData/);
  assert.match(markup, /id="btnAgendaSalvarVisitaMesmaData"[^>]*>Salvar mesmo assim<\/button>/);
  assert.match(markup, /class="btn-save"[^>]*id="btnAgendaSairVisitaMesmaData"[\s\S]*?Sair sem salvar/);
});

test('alterar somente o status do transporte nao dispara alerta de visita duplicada', () => {
  const server = agendaServer();
  const row = agendaRow(server, {
    id: 'EVT-TRANSPORTE',
    data: new Date(2026, 7, 28),
    tipo: 'Visita',
    participante: 'Pessoa A',
    idParticipante: 'P-001',
    projeto: 'Projeto A'
  });

  assert.equal(server.agendaVisitaIdentidadeAlterada_(row, {
    data: '2026-08-28',
    tipo: 'Visita',
    participante: 'Pessoa A',
    participanteId: 'P-001',
    projeto: 'Projeto A',
    status: 'Agendado',
    courier1: { status: 'Entregue' }
  }), false);
  const rowLegada = agendaRow(server, {
    id: 'EVT-TRANSPORTE-LEGADO',
    data: new Date(2026, 7, 28),
    tipo: 'Visita',
    participante: 'Pessoa A',
    projeto: 'Projeto A'
  });
  assert.equal(server.agendaVisitaIdentidadeAlterada_(rowLegada, {
    data: '2026-08-28',
    tipo: 'Visita',
    participante: 'Pessoa A',
    participanteId: 'P-001',
    projeto: 'Projeto A',
    courier1: { status: 'Entregue' }
  }), false);
  assert.equal(server.agendaVisitaIdentidadeAlterada_(row, {
    data: '2026-08-29',
    tipo: 'Visita',
    participante: 'Pessoa A',
    participanteId: 'P-001',
    projeto: 'Projeto A',
    status: 'Agendado',
    courier1: { status: 'Entregue' }
  }), true);

  const update = functionBody(readProjectFile('WebApp.gs'), 'atualizarAgendaEventoCompleto');
  assert.match(update, /var visitaMesmaData = visitaIdentidadeAlterada\n\s+\? agendaVisitaCriadaNaMesmaData_/);
});

test('selecao da Agenda oculta participacoes encerradas', () => {
  const server = agendaServer();
  assert.equal(server.agendaParticipanteDisponivelFormulario_('Ativo'), true);
  assert.equal(server.agendaParticipanteDisponivelFormulario_('Em seguimento'), true);
  assert.equal(server.agendaParticipanteDisponivelFormulario_('Óbito'), false);
  assert.equal(server.agendaParticipanteDisponivelFormulario_('Obito'), false);
  assert.equal(server.agendaParticipanteDisponivelFormulario_(' Descontinuado '), false);
  assert.equal(server.agendaParticipanteDisponivelFormulario_('Falha de Triagem'), false);
  assert.equal(server.agendaParticipanteDisponivelFormulario_('Falha de Pré-Triagem'), false);

  const source = readProjectFile('WebApp.gs');
  assert.match(functionBody(source, 'agendaParticipantesFormulario_'),
    /agendaParticipanteDisponivelFormulario_\(row\[8\]\)/);
  assert.match(functionBody(source, 'getDadosFormularioAgenda'),
    /AgendaFormDataStrict:v6:.*AgendaFormData:v12:/s);
});

test('Agenda seleciona e persiste a participacao por ID estavel', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const server = readProjectFile('WebApp.gs');
  assert.match(functionBody(client, 'preencherAgendaSelect'), /id === 'agParticipante'/);
  assert.match(functionBody(client, 'preencherAgendaSelect'), /v\.id \|\| v\.nome/);
  assert.match(functionBody(client, 'coletarAgendaEvento'), /participanteCadastroId/);
  assert.match(functionBody(server, 'agendaParticipantesFormulario_'), /id: String\(row\[0\]/);
  assert.match(functionBody(server, 'agendaRowToObject_'), /participanteCadastroId/);
  assert.match(functionBody(server, 'agendaWriteInitialEventRow_'), /idx\.participanteCadastroId/);
  assert.match(functionBody(server, 'atualizarAgendaEventoCompleto'), /col\.participanteCadastroId/);
  assert.match(functionBody(server, 'getAgendaSheet_'), /ensureAgendaDestinoLabColumns_\(sh\)/);
  assert.match(functionBody(server, 'ensureAgendaDestinoLabColumns_'), /agendaEnsureParticipanteCadastroColumn_\(sh\)/);
});

test('edicao operacional dispensa participantes mesmo com identidade legada incompleta', () => {
  const server = agendaServer({ Logger: { log: () => {} } });
  server.agendaUseParticipanteCadastroColumn_(server.AGENDA_CFG.lastCol + 1);
  server.agendaParticipantHydrationIndex_ = () => { throw new Error('consulta de participantes indevida'); };
  for (const tipo of ['Monitoria', 'SIV', 'Site initiation visit', 'Close-out', 'Closeout', 'Auditoria']) {
    const row = agendaRow(server, { id: 'LEGADO', tipo, data: '2026-10-01', projeto: 'PA', participante: 'Nome historico', participanteCadastroId: 'CAD-LEGADO', kit: 'Kit historico' });
    server.getAgendaSheetForRead_ = () => fakeAgendaRows(server, [row]);
    const actual = server.getAgendaEdicaoContexto('LEGADO', 2, false).evento;
    assert.equal(actual.participante, 'Nome historico');
    assert.equal(actual.participanteCadastroId, 'CAD-LEGADO');
    assert.equal(actual.idParticipante, '');
    assert.equal(actual.braco, '');
    assert.equal(actual.kit, 'Kit historico');
    assert.equal(actual.projeto, 'PA');
  }
});

test('hidratacao de evento completo com ID de cadastro nao le participantes nem altera campos', () => {
  const server = agendaServer();
  server.agendaParticipantHydrationIndex_ = () => { throw new Error('leitura redundante de participantes'); };
  const evento = { participanteCadastroId: 'CAD-1', participante: 'Pessoa', projeto: 'Projeto A', idParticipante: 'P-1', braco: 'A' };
  const before = { ...evento };
  server.agendaHydrateParticipantFields_([evento]);
  assert.deepEqual(evento, before);
});

test('hidratacao de evento com ID de cadastro ainda completa cada campo ausente sem trocar valores historicos', () => {
  const server = agendaServer();
  let reads = 0;
  server.agendaParticipantHydrationIndex_ = () => {
    reads++;
    return { byCadastro: { 'CAD-1': { id: 'CAD-1', nome: 'Pessoa', projeto: 'Projeto A', idParticipante: 'P-1', braco: 'A' } }, byChave: {}, byNome: {} };
  };
  ['participante', 'projeto', 'idParticipante', 'braco'].forEach(campo => {
    const evento = { participanteCadastroId: 'CAD-1', participante: 'Pessoa', projeto: 'Projeto A', idParticipante: 'P-1', braco: 'A' };
    const esperado = { ...evento };
    evento[campo] = '';
    server.agendaHydrateParticipantFields_([evento]);
    assert.deepEqual(evento, esperado);
  });
  assert.equal(reads, 4);
});

test('Agenda oculta o identificador sintetico de eventos legados no titulo', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const context = {};
  vm.runInNewContext(`function agendaEventoTitulo_(r, fallback) {${functionBody(client, 'agendaEventoTitulo_')}}`, context);
  assert.equal(context.agendaEventoTitulo_({ participante: 'legacy-event:01e12b5a' }, 'Evento'), 'Evento legado');
  assert.equal(context.agendaEventoTitulo_({ participante: 'legacy-event:01e12b5a', tipo: 'Visita' }, 'Evento'), 'Visita');
  assert.equal(context.agendaEventoTitulo_({ participante: 'Pessoa A', tipo: 'Visita' }, 'Evento'), 'Pessoa A');
});

test('servidor bloqueia participacao encerrada em novo evento e preserva edicao historica', () => {
  const server = agendaServer();
  server.agendaInfoParticipanteParaSalvar_ = () => ({
    id: '81', nome: 'Pessoa A', numId: 'P-001', idParticipante: 'P-001',
    projeto: 'Estudo Aurora', braco: 'A', nascimento: '01/01/1980',
    disponivelNovoAgendamento: false
  });
  const novo = { participanteCadastroId: '81', participante: 'Pessoa A' };
  assert.match(server.agendaSincronizarProjetoDoParticipante_(novo, { isVisit: true, type: 'visita' }).erro, /participação está encerrada/);

  const historico = agendaRow(server, {
    participante: 'Pessoa A', idParticipante: 'P-001', projeto: 'Estudo Aurora'
  });
  const edicao = { participanteCadastroId: '81', participante: 'Pessoa A' };
  assert.equal(server.agendaSincronizarProjetoDoParticipante_(edicao, { isVisit: true, type: 'visita' }, historico), null);
  assert.equal(edicao.projeto, 'Estudo Aurora');
  assert.equal(edicao.participanteCadastroId, '81');
});

test('salvamento recusa ID de cadastro divergente sem trocar a identidade da visita', () => {
  const server = agendaServer();
  server.agendaInfoParticipanteParaSalvar_ = () => ({
    id: '81231565', nome: 'Ezio Gonçalves dos Reis', numId: 'PSCR-055018-002',
    projeto: 'BGB-58067-101', braco: 'Fase 1b Parte D',
    nascimento: '20/05/1949', disponivelNovoAgendamento: true
  });
  const historico = agendaRow(server, {
    participanteCadastroId: '81231565', participante: 'Margarida de Fátima Skonetzky',
    idParticipante: '', projeto: 'TROPION-Lung07'
  });
  const dados = {
    participanteCadastroId: '81231565', participante: 'Margarida de Fátima Skonetzky',
    idParticipante: '', projeto: 'TROPION-Lung07'
  };
  assert.match(server.agendaSincronizarProjetoDoParticipante_(dados, { isVisit: true }, historico).erro, /vínculo do participante/);
  assert.equal(dados.participante, 'Margarida de Fátima Skonetzky');
  assert.equal(dados.projeto, 'TROPION-Lung07');

  const trocaExplicita = {
    participanteCadastroId: '81231565', participante: 'Ezio Gonçalves dos Reis',
    idParticipante: 'PSCR-055018-002', projeto: 'BGB-58067-101'
  };
  assert.equal(server.agendaSincronizarProjetoDoParticipante_(trocaExplicita, { isVisit: true }, historico), null);
  assert.equal(trocaExplicita.participante, 'Ezio Gonçalves dos Reis');

  const outroProtocolo = {
    participanteCadastroId: '81231565', participante: 'Ezio Gonçalves dos Reis',
    idParticipante: 'PSCR-055018-002', projeto: 'TROPION-Lung07'
  };
  assert.match(server.agendaSincronizarProjetoDoParticipante_(outroProtocolo, { isVisit: true }).erro, /vínculo do participante/);

  const numeroDeOutroCadastro = {
    participante: 'Margarida de Fátima Skonetzky',
    idParticipante: 'PSCR-055018-002', projeto: 'BGB-58067-101'
  };
  assert.match(server.agendaSincronizarProjetoDoParticipante_(numeroDeOutroCadastro, { isVisit: true }).erro, /vínculo do participante/);
});

test('fallback legado nao escolhe arbitrariamente entre participacoes ambiguas', () => {
  const rows = [
    ['81', 'Pessoa A', '', '', '', 'Estudo Aurora', '', '', 'Pré-triagem'],
    ['82', 'Pessoa A', '', '', '', 'Estudo Aurora', '', '', 'Falha de Pré-Triagem']
  ];
  const sheet = {
    getLastRow: () => rows.length + 1,
    getLastColumn: () => 9,
    getRange: () => ({ getValues: () => rows })
  };
  const server = agendaServer({
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => sheet }) }
  });
  assert.equal(server.agendaParticipantePorReferencia_({ nome: 'Pessoa A', projeto: 'Estudo Aurora' }), null);
  assert.equal(server.agendaParticipantePorReferencia_({ idCadastro: '82' }).row[0], '82');
});

test('modal de agendamento acomoda o resumo completo em telas desktop', () => {
  const styles = readProjectFile('IndexStylesAfterDashboard.html');
  assert.match(styles, /\.ag-create-box\{[^}]*width:min\(1280px,96vw\)/);
});

test('visita cancelada com Lab Central usa erlenmeyer vermelho suave', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const styles = readProjectFile('IndexStylesAfterDashboard.html');
  const card = functionBody(client, 'agendaCardHtml');

  assert.match(card, /st-' \+ st[\s\S]*?labSim \? ' lab-central' : ''/);
  assert.match(card, /labSim \? '<div class="ag-lab-watermark"/);
  assert.match(styles, /\.ag-lab-watermark\{[^}]*color:#64748b;opacity:\.085/);
  assert.match(styles, /\.ag-appt\.st-cancelado\.lab-central \.ag-lab-watermark\{color:#b3261e\}/);
});

test('lista agrupa monitorias e SIV no topo com local alinhado e acoes reais da Agenda', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const styles = readProjectFile('IndexStylesAfterDashboard.html');
  const groups = functionBody(client, 'agendaSepararLinhasDoDia_');
  const dayRows = functionBody(client, 'agendaDayRowsHtml');
  const compact = functionBody(client, 'agendaMonitoriaCompactaHtml');
  const cancelledGroup = functionBody(client, 'agendaCanceladosGrupoHtml');
  const cancelledCompact = functionBody(client, 'agendaCanceladoCompactoHtml');
  const operationalStatus = functionBody(client, 'agendaStatusChipOp');
  const actionMenu = functionBody(client, 'agendaActionMenuHtml_');
  const actionMenuDismiss = functionBody(client, 'agendaInstallActionMenuDismissHandlers_');
  const actionMenuToggle = functionBody(client, 'agendaToggleActionMenu');

  assert.match(groups, /var cancelados = rows\.filter\(AgendaRules\.isCancelled\)/);
  assert.match(groups, /!AgendaRules\.isCancelled\(r\) && \(AgendaRules\.isOperationalPeriod\(r\) \|\| AgendaRules\.isCloseout\(r\)\)/);
  assert.match(groups, /!AgendaRules\.isCancelled\(r\) && !AgendaRules\.isOperationalPeriod\(r\)/);
  assert.match(dayRows, /agendaSepararLinhasDoDia_\(dayRows\)/);
  assert.match(dayRows, /agendaMonitoriasGrupoHtml\(grupos\.monitorias, iso\)/);
  assert.match(dayRows, /agendaAuditoriasGrupoHtml\(grupos\.auditorias, iso\)/);
  assert.match(dayRows, /agendaCanceladosGrupoHtml\(grupos\.cancelados, iso\)/);
  assert.match(dayRows, /ag-list-section-title">Visitas/);
  const render = functionBody(client, 'renderAgendaLista');
  assert.match(render, /var gruposDia = agendaSepararLinhasDoDia_\(dayRows\)/);
  assert.match(render, /html \+= agendaDayHeader\(d, dayRows, \{ livre: !dayRows\.length \}\);\s*html \+= agendaBirthdayBannerHtml\(d, false\);\s*var gruposDia = agendaSepararLinhasDoDia_\(dayRows\)/);
  assert.match(render, /agendaMonitoriasGrupoHtml\(gruposDia\.monitorias, iso\)/);
  assert.match(render, /agendaAuditoriasGrupoHtml\(gruposDia\.auditorias, iso\)/);
  assert.match(render, /agendaCanceladosGrupoHtml\(gruposDia\.cancelados, iso\)/);
  assert.match(render, /html \+= agendaBirthdayBannerHtml\(d, false\)/);
  const dayHeader = functionBody(client, 'agendaDayHeader');
  assert.match(dayHeader, /var cancelados = todos\.filter\(AgendaRules\.isCancelled\)\.length/);
  assert.match(dayHeader, /ag-dpill ag-dp-cancel/);
  assert.match(compact, /agendaActionMenuHtml_\(r, id, past\)/);
  assert.match(compact, /agendaToggleDetail/);
  assert.doesNotMatch(compact, /expand_more|title="Detalhes"/);
  assert.match(actionMenu, /abrirAgendaEdicao/);
  assert.match(actionMenu, /calendar_add_on/);
  assert.match(actionMenu, /cancelarAgendaEvento/);
  assert.match(actionMenu, /picture_in_picture/);
  assert.match(actionMenu, /aria-haspopup="menu"/);
  assert.match(actionMenu, /if \(!past && !options\.hideCancel\)/);
  assert.match(actionMenuDismiss, /event\.key === 'Escape'/);
  assert.match(actionMenuDismiss, /ArrowDown\|ArrowUp\|Home\|End/);
  assert.match(actionMenuToggle, /firstItem\.focus\(\{ preventScroll: true \}\)/);
  assert.match(compact, /st-cancelado/);
  assert.match(compact, /agendaStatusChipOp\(r\.status, r\.tipo\)/);
  assert.match(operationalStatus, /AgendaRules\.statusChipClass\(status\)/);
  assert.match(compact, /agendaTipoLabel\(tipo\)/);
  assert.match(compact, /agendaTipoAccentClass\(tipo\)/);
  assert.match(cancelledGroup, /agendaToggleCanceladosDia/);
  assert.match(cancelledGroup, /aria-label="Cancelados do dia"/);
  assert.match(cancelledGroup, /<strong>Cancelados<\/strong>/);
  assert.doesNotMatch(cancelledGroup, /ag-cancelados-count/);
  const operationalGroup = functionBody(client, 'agendaMonitoriasGrupoHtml');
  assert.match(operationalGroup, /<strong>Monitorias, SIV e Close-outs<\/strong>/);
  assert.doesNotMatch(operationalGroup, /ag-monitorias-count/);
  const auditGroup = functionBody(client, 'agendaAuditoriasGrupoHtml');
  assert.match(auditGroup, /<strong>Auditorias<\/strong>/);
  assert.match(auditGroup, /agendaCardHtml\(r, iso \+ '-auditoria-' \+ idx, \{ groupedAudit: true \}\)/);
  const auditCard = functionBody(client, 'agendaCardHtml');
  assert.match(auditCard, /var isAuditoria = AgendaRules\.isType\(r\.tipo, 'auditoria'\)/);
  assert.match(auditCard, /groupedAudit \? '<span class="ag-appt-name">'/);
  assert.match(auditCard, /isAuditoria \? '' :[\s\S]*?ag-context-identity[\s\S]*?ag-context-signals/);
  assert.match(auditCard, /ag-auditoria-card/);
  assert.match(auditCard, /agendaTipoAccentClass\(r\.tipo\)/);
  assert.match(auditCard, /isAuditoria && !groupedAudit && r\.obs/);
  assert.match(auditCard, /agendaChip\(r\.projeto, 'ag-proj-chip', 'folder_open'\) \+ tipoLabel/);
  const typeAccentClass = functionBody(client, 'agendaTipoAccentClass');
  assert.match(typeAccentClass, /agendaTipoClass\(tipo\).*replace\(\/\^ag-type-\/, 'ag-event-'\)/);
  assert.match(dayHeader, /ag-dpill ag-dp-n/);
  assert.match(cancelledCompact, /st-cancelado/);
  assert.match(cancelledCompact, /agendaTipoAccentClass\(r\.tipo\)/);
  assert.match(cancelledCompact, /agendaStatusChipOp\(r\.status, r\.tipo\)/);
  assert.match(cancelledCompact, /agendaToggleDetail/);
  assert.match(cancelledCompact, /agendaActionMenuHtml_\(r, id, past, \{ hideCancel: true \}\)/);
  assert.doesNotMatch(cancelledCompact, /cancelarAgendaEvento/);
  assert.doesNotMatch(cancelledCompact, /abrirEventoNoGoogleCalendar/);
  assert.match(styles, /\.ag-monitoria-compact-main\{[^}]*grid-template-columns:46px minmax\(0,1fr\) 64px/);
  assert.match(styles, /\.ag-monitoria-compact-main\{[^}]*column-gap:28px/);
  assert.match(styles, /\.ag-monitoria-project\{gap:8px 12px;flex-wrap:wrap\}/);
  assert.match(styles, /\.ag-monitoria-compact \.ag-appt-actions\{width:64px;justify-content:flex-end/);
  assert.match(styles, /\.ag-monitoria-compact \.ag-appt-time\{width:46px;min-width:46px;margin:0;justify-self:start\}/);
  assert.match(styles, /\.ag-monitorias-head,\.ag-auditorias-head,\.ag-cancelados-head\{min-height:0;padding:6px 24px;[^}]*background:#f8fbff;border-bottom:1px solid #dce6f5\}/);
  assert.match(styles, /\.ag-monitorias-title,\.ag-auditorias-title,\.ag-cancelados-title\{[^}]*color:#6d89a6;font-size:10px;font-weight:800;letter-spacing:\.9px;text-transform:uppercase\}/);
  assert.match(styles, /@media\(max-width:900px\)\{\.ag-cancelado-compact-main\{grid-template-columns:46px minmax\(0,1fr\) 64px;gap:8px 22px\}\.ag-monitoria-compact-main \.ag-appt-time::after,\.ag-cancelado-compact-main \.ag-appt-time::after\{right:-8px\}/);
  assert.match(styles, /\.ag-monitorias-group\{border-left:0;border-bottom:1px solid #e7e3f5;background:#fff\}/);
  assert.match(styles, /\.ag-auditorias-group\{border-left:0;border-bottom:1px solid #f3dfd2;background:#fff\}/);
  assert.match(styles, /\.ag-cancelados-group\{border-left:0;border-bottom:1px solid #f1dada;background:#fff\}/);
  assert.match(styles, /\.ag-appt\{position:relative;border-bottom:1px solid #f0f4f8;--ag-event-accent:#6c757d\}/);
  assert.match(styles, /\.ag-appt::before\{[^}]*top:2px;bottom:2px;width:3px;[^}]*background:var\(--ag-event-accent,#6c757d\)/);
  assert.match(styles, /\.ag-appt\.ag-event-visita\{--ag-event-accent:#0b4fa3\}/);
  assert.match(styles, /\.ag-appt-main\{[^}]*gap:29px/);
  assert.match(styles, /\.ag-appt-time::after\{[^}]*right:-14px;[^}]*width:2px;[^}]*background:var\(--ag-event-accent,#6c757d\)/);
  assert.match(styles, /\.ag-monitoria-compact-main\{[^}]*column-gap:28px/);
  assert.match(styles, /\.ag-cancelado-compact-main\{[^}]*column-gap:28px/);
  assert.match(styles, /\.ag-appt-main\{gap:22px;align-items:flex-start\}\s+\.ag-appt-main \.ag-appt-time::after\{right:-8px\}/);
  assert.doesNotMatch(styles, /--ag-time-marker/);
  assert.doesNotMatch(styles, /\.ag-monitoria-compact\{border-left:0\}/);
  assert.doesNotMatch(styles, /\.ag-cancelado-compact\{border-left:0/);
  assert.match(styles, /\.ag-appt-time\{[^}]*font-size:13px/);
  assert.match(styles, /\.ag-proj-chip\{background:transparent;color:var\(--primary\);border:0;padding:0;font-weight:600\}/);
  assert.match(styles, /\.ag-dp-cancel\{background:#fde7e7;color:#b3261e\}/);
  assert.match(styles, /\.ag-cancelado-compact-main\{display:grid;grid-template-columns:46px minmax\(300px,1\.05fr\) minmax\(240px,\.95fr\) minmax\(220px,\.9fr\) 64px;align-items:center;column-gap:28px/);
});

test('cancelados ficam em grupo proprio sem duplicar monitorias ou visitas ativas', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const body = functionBody(client, 'agendaSepararLinhasDoDia_');
  const context = vm.createContext({
    Array,
    AgendaRules: {
      isCancelled: row => row.status === 'Cancelado',
      isOperationalPeriod: row => ['Monitoria', 'SIV'].includes(row.tipo),
      isCloseout: row => row.tipo === 'Close-out',
      isType: (value, type) => type === 'auditoria' && String(value).toLowerCase() === 'auditoria'
    }
  });
  vm.runInContext(`function agendaSepararLinhasDoDia_(dayRows) {${body}}`, context);

  const groups = context.agendaSepararLinhasDoDia_([
    { id: 'M1', tipo: 'Monitoria', status: 'Agendado' },
    { id: 'M2', tipo: 'Monitoria', status: 'Cancelado' },
    { id: 'S1', tipo: 'SIV', status: 'Agendado' },
    { id: 'C1', tipo: 'Close-out', status: 'Agendado', participante: 'legacy-event:01e12b5a' },
    { id: 'C2', tipo: 'Close-out', status: 'Cancelado' },
    { id: 'A1', tipo: 'Auditoria', status: 'Agendado' },
    { id: 'A2', tipo: 'Auditoria', status: 'Cancelado' },
    { id: 'V1', tipo: 'Visita', status: 'Agendado' },
    { id: 'V2', tipo: 'Visita', status: 'Cancelado' }
  ]);

  assert.deepEqual(groups.monitorias.map(row => row.id), ['M1', 'S1', 'C1']);
  assert.deepEqual(groups.auditorias.map(row => row.id), ['A1']);
  assert.deepEqual(groups.cancelados.map(row => row.id), ['M2', 'C2', 'A2', 'V2']);
  assert.deepEqual(groups.demais.map(row => row.id), ['V1']);
  assert.equal(new Set(groups.monitorias.concat(groups.auditorias, groups.cancelados, groups.demais).map(row => row.id)).size, 9);
});

test('grade semanal prioriza monitorias e SIV e separa cancelados no rodape', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const weekly = functionBody(client, 'agendaWeekDayRowsHtml');
  const cancelled = functionBody(client, 'agendaWeekCanceladosHtml');
  const printWeekly = functionBody(client, 'agendaPrintSemanaDayHtml');
  const card = functionBody(client, 'agendaWeekCardHtml');

  assert.match(weekly, /agendaSepararLinhasDoDia_\(dayRows\)/);
  assert.match(weekly, /grupos\.monitorias\.slice\(\)\.sort\(agendaSortRows\)/);
  assert.match(weekly, /grupos\.auditorias\.slice\(\)\.sort\(agendaSortRows\)/);
  assert.match(weekly, /ag-wk-section-auditorias/);
  assert.match(weekly, /grupos\.demais\.slice\(\)\.sort\(agendaSortRows\)/);
  assert.match(weekly, /agendaWeekCanceladosHtml\(cancelados, iso\)/);
  assert.match(cancelled, /_agendaCanceladosExpandidosPorSemana\[iso\] === true/);
  assert.match(cancelled, /agendaToggleCanceladosSemana/);
  assert.match(printWeekly, /section\('Monitorias, SIV e Close-outs', 'week-section-operational', grupos\.monitorias\)/);
  assert.match(printWeekly, /section\('Auditorias', 'week-section-auditorias', grupos\.auditorias\)/);
  assert.match(printWeekly, /section\('Cancelados', 'week-section-cancelados', grupos\.cancelados\)/);
  assert.match(card, /AgendaRules\.isCancelled\(r\)/);
  assert.match(card, /ag-wk-cancel-badge/);

  const context = vm.createContext({
    agendaSepararLinhasDoDia_: rows => ({
      monitorias: rows.filter(row => row.group === 'monitoria'),
      auditorias: rows.filter(row => row.group === 'auditoria'),
      demais: rows.filter(row => row.group === 'visita'),
      cancelados: rows.filter(row => row.group === 'cancelado')
    }),
    agendaSortRows: (a, b) => a.hora.localeCompare(b.hora),
    agendaWeekCardHtml: row => '[' + row.id + ']',
    agendaWeekCanceladosHtml: rows => '<cancelados>' + rows.map(row => row.id).join(',') + '</cancelados>',
    esc: value => String(value)
  });
  vm.runInContext(`function agendaWeekDayRowsHtml(dayRows, iso) {${weekly}}`, context);
  const html = context.agendaWeekDayRowsHtml([
    { id: 'V2', group: 'visita', hora: '14:00' },
    { id: 'M2', group: 'monitoria', hora: '15:00' },
    { id: 'A1', group: 'auditoria', hora: '11:00' },
    { id: 'C1', group: 'cancelado', hora: '08:00' },
    { id: 'M1', group: 'monitoria', hora: '09:00' },
    { id: 'V1', group: 'visita', hora: '10:00' }
  ], '2026-09-18');
  assert.ok(html.indexOf('[M1][M2]') < html.indexOf('[V1][V2]'));
  assert.ok(html.indexOf('[M1][M2]') < html.indexOf('[A1]'));
  assert.ok(html.indexOf('[A1]') < html.indexOf('[V1][V2]'));
  assert.ok(html.indexOf('[V1][V2]') < html.indexOf('<cancelados>C1</cancelados>'));
});

test('resumos de material biologico alinham colunas entre transportes', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const styles = readProjectFile('IndexStylesAfterDashboard.html');
  const summary = functionBody(client, 'agendaMatBioSummaryHtml');

  assert.match(summary, /<col class="ag-mat-col-subst"><col class="ag-mat-col-tubos"><col class="ag-mat-col-volume"><col class="ag-mat-col-total"><col class="ag-mat-col-ensaio">/);
  assert.match(styles, /\.ag-mat-table\{[^}]*table-layout:fixed/);
  assert.match(styles, /\.ag-mat-col-subst\{width:18%\}\.ag-mat-col-tubos\{width:7%\}\.ag-mat-col-volume\{width:44%\}\.ag-mat-col-total\{width:9%\}\.ag-mat-col-ensaio\{width:22%\}/);
  assert.match(styles, /@media\(max-width:1180px\)\{[\s\S]*?\.ag-mat-table\{min-width:680px\}\}/);
});

test('campos automáticos desabilitados mantêm a mesma cor azul', () => {
  const styles = readProjectFile('IndexStyles.html');
  assert.match(styles, /select\.f-input\.auto-fill:disabled\s*\{[^}]*color: #1a5276/);
  assert.match(styles, /-webkit-text-fill-color: #1a5276/);
});

test('edição de agendamento também carrega o resumo do participante', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const edit = functionBody(client, 'agendaAbrirEdicaoComRegistroPronto_');
  assert.match(edit, /onAgendaParticipanteChange\(\{ preservarCampos: true \}\)/);
});

test('cancelamento de Monitoria e SIV não exige motivo, mas pede confirmação', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const server = readProjectFile('WebApp.gs');
  assert.match(functionBody(client, 'agendaExigeMotivoCancelamento_'), /AgendaRules\.isOperationalPeriod/);
  assert.match(functionBody(client, 'agendaCancelamentoSemMotivo_'), /AgendaRules\.isOperationalPeriod/);
  assert.match(functionBody(client, 'cancelarAgendaEvento'), /abrirConfirmacaoDestrutiva/);
  assert.match(functionBody(server, 'cancelarAgendaEvento'), /cancelamentoOperacional/);
});

test('novo agendamento fixa o status em Agendado e bloqueia estados finais no futuro', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const server = readProjectFile('WebApp.gs');
  const statusLock = functionBody(client, 'atualizarAgendaStatusNovoLock_');
  assert.match(statusLock, /setAgendaSelectValue\('agStatus', 'Agendado'\)/);
  assert.match(statusLock, /statusEl\.disabled = novo/);
  assert.match(statusLock, /classList\.toggle\('auto-fill', novo\)/);
  assert.match(functionBody(client, 'validarAgendaRealizadoFuturo'), /AgendaRules\.isCompleted/);
  assert.match(functionBody(server, 'agendaRealizadoFuturoErro_'), /AgendaServerRules_\.isCompleted/);
  assert.match(functionBody(server, 'salvarNovoEventoCompleto'), /dados\.status = 'Agendado'/);
  assert.match(functionBody(server, 'salvarNovoEventoComFeriado'), /dados\.status = 'Agendado'/);
});

test('servidor substitui o projeto informado pelo projeto do participante em visitas e consultas', () => {
  const server = agendaServer();
  server.agendaInfoParticipanteParaSalvar_ = (ref) => ref && ref.nome === 'Pessoa A'
    ? { id: '81', nome: 'Pessoa A', numId: 'P-001', projeto: 'Projeto Correto', disponivelNovoAgendamento: true }
    : null;
  const dados = { participante: 'Pessoa A', projeto: 'Projeto Indevido' };
  const erro = server.agendaSincronizarProjetoDoParticipante_(dados, { isVisit: true });
  assert.equal(erro, null);
  assert.equal(dados.projeto, 'Projeto Correto');
  const consulta = { participante: 'Pessoa A', projeto: 'Projeto Indevido' };
  assert.equal(server.agendaSincronizarProjetoDoParticipante_(consulta, { isVisit: false, type: 'consulta' }), null);
  assert.equal(consulta.projeto, 'Projeto Correto');
  const legadoComNumero = { participante: 'Pessoa A', idParticipante: 'P-001', projeto: 'Projeto Indevido' };
  assert.equal(server.agendaSincronizarProjetoDoParticipante_(legadoComNumero, { isVisit: true }), null);
  assert.equal(legadoComNumero.projeto, 'Projeto Correto');
  assert.equal(server.agendaSincronizarProjetoDoParticipante_({ participante: 'Pessoa A', projeto: 'Livre' }, { isVisit: false, type: 'evento' }), null);
});

test('salvamento de visita evita varrer a Agenda e grava o ID do cadastro na escrita inicial', () => {
  const server = readProjectFile('WebApp.gs');
  const sync = functionBody(server, 'agendaSincronizarProjetoDoParticipante_');
  const lookup = functionBody(server, 'agendaInfoParticipanteParaSalvar_');
  const writeInitial = functionBody(server, 'agendaWriteInitialEventRow_');
  const save = functionBody(server, '_gravarLinhaEvento');

  assert.match(sync, /agendaInfoParticipanteParaSalvar_/);
  assert.doesNotMatch(sync, /getInfoParticipante\(/);
  assert.doesNotMatch(lookup, /getUltimaVisitaParticipanteAgenda_/);
  // A data de nascimento do salvamento nao pode acionar a varredura de ultima visita.
  ['agendaNascimentoFromDados_', 'agendaIdParticipanteFromDados_', 'agendaBracoFromDados_'].forEach((nome) => {
    assert.doesNotMatch(functionBody(server, nome), /getInfoParticipante\(/, nome);
    assert.match(functionBody(server, nome), /agendaInfoParticipanteParaSalvar_\(/, nome);
  });
  assert.match(writeInitial, /Math\.max\(AGENDA_CFG\.col\.carroRequerido, AGENDA_CFG\.col\.participanteCadastroId \|\| 0\)/);
  assert.match(writeInitial, /row\[AGENDA_CFG\.idx\.participanteCadastroId\] = dados\.participanteCadastroId \|\| ''/);
  assert.doesNotMatch(save, /participanteCadastroId\)\.setValue/);
});

test('abertura direta valida rowIndex e le somente a linha completa solicitada', () => {
  const server = agendaServer({ Logger: { log: () => {} } });
  const rows = [Array(server.AGENDA_CFG.lastCol).fill(''), Array(server.AGENDA_CFG.lastCol).fill('')];
  rows[0][server.AGENDA_CFG.idx.id] = 'EVT-1';
  rows[1][server.AGENDA_CFG.idx.id] = 'EVT-2';
  rows[1][server.AGENDA_CFG.idx.idParticipante] = 'P-2';
  rows[1][server.AGENDA_CFG.idx.braco] = 'A';
  const calls = [];
  const sheet = {
    getLastRow: () => 3,
    getRange(row, column, numRows = 1, numColumns = 1) {
      calls.push({ row, column, numRows, numColumns });
      const values = rows.slice(row - 2, row - 2 + numRows)
        .map((source) => source.slice(column - 1, column - 1 + numColumns));
      return {
        getValue: () => (values[0] || [])[0] || '',
        getValues: () => values
      };
    }
  };
  server.getAgendaSheetForRead_ = () => sheet;

  const event = server.getAgendaEventoPorId('EVT-2', 3);
  assert.equal(event.id, 'EVT-2');
  assert.equal(calls.some((call) => call.row === 2 && call.numRows === 2 && call.numColumns === 1), false);
  assert.equal(calls.some((call) => call.row === 3 && call.column === 1 && call.numColumns === 1), false);
  assert.equal(calls.filter((call) => call.numColumns === server.AGENDA_CFG.lastCol).length, 1);
});

test('abertura direta sem rowIndex procura apenas na coluna de IDs e preserva evento inexistente', () => {
  const server = agendaServer({ Logger: { log: () => {} } });
  const rows = [Array(server.AGENDA_CFG.lastCol).fill(''), Array(server.AGENDA_CFG.lastCol).fill('')];
  rows[0][server.AGENDA_CFG.idx.id] = 'EVT-1';
  rows[1][server.AGENDA_CFG.idx.id] = 'EVT-2';
  rows[0][server.AGENDA_CFG.idx.idParticipante] = 'P-1';
  rows[0][server.AGENDA_CFG.idx.braco] = 'A';
  const calls = [];
  const sheet = {
    getLastRow: () => 3,
    getRange(row, column, numRows = 1, numColumns = 1) {
      calls.push({ row, column, numRows, numColumns });
      const values = rows.slice(row - 2, row - 2 + numRows)
        .map((source) => source.slice(column - 1, column - 1 + numColumns));
      return {
        getValue: () => (values[0] || [])[0] || '',
        getValues: () => values
      };
    }
  };
  server.getAgendaSheetForRead_ = () => sheet;

  assert.equal(server.getAgendaEventoPorId('EVT-1').id, 'EVT-1');
  assert.equal(calls.filter((call) => call.column === server.AGENDA_CFG.col.id && call.numColumns === 1 && call.numRows === 2).length, 1);
  assert.equal(calls.filter((call) => call.numColumns === server.AGENDA_CFG.lastCol).length, 1);
  calls.length = 0;
  assert.equal(server.getAgendaEventoPorId('INEXISTENTE'), null);
  assert.equal(calls.filter((call) => call.numColumns === server.AGENDA_CFG.lastCol).length, 0);
});

test('instrumentacao registra somente metadados e relanca a falha original', () => {
  const logs = [];
  const server = agendaServer({ Logger: { log: (message) => logs.push(message) } });
  assert.equal(server.codexMeasurePerformance_('operacao', 'etapa', { rowCount: 7, segredo: 'nao-logar' }, () => 'ok'), 'ok');
  const failure = new Error('conteudo sensivel');
  assert.throws(() => server.codexMeasurePerformance_('operacao', 'falha', { rowCount: 3 }, () => { throw failure; }), (error) => error === failure);

  const entries = logs.map((message) => JSON.parse(message.replace(/^\[CODEX_PERF\]\s*/, '')));
  assert.deepEqual(Object.keys(entries[0]).sort(), ['durationMs', 'operation', 'responseBytes', 'rowCount', 'stage', 'success']);
  assert.equal(entries[0].success, true);
  assert.equal(entries[1].success, false);
  assert.equal(logs.some((message) => message.includes('segredo') || message.includes('conteudo sensivel')), false);
});

test('salvamento de novo evento registra etapas sem incluir dados do participante', () => {
  const source = readProjectFile('WebApp.gs');
  const save = functionBody(source, 'salvarNovoEventoCompleto');
  const write = functionBody(source, '_gravarLinhaEvento');

  ['total', 'setup', 'backup_origin_check', 'duplicate_visit_check', 'operational_alerts', 'backup_link'].forEach((stage) => {
    assert.match(save, new RegExp("codexMeasurePerformance_\\(operation, '" + stage + "'"));
  });
  ['participant_sync', 'initial_row_write', 'initial_flush_verify', 'transport_fields',
    'format_row', 'notifications', 'backup_link', 'sort_agenda', 'final_flush'].forEach((stage) => {
    assert.match(write, new RegExp("agendaMeasureSaveStage_\\(performanceOperation, '" + stage + "'"));
  });
  assert.match(functionBody(source, 'codexWithDocumentLock_'), /'document_lock'/);
  assert.match(save, /\{ operation: operation \}/);
  assert.doesNotMatch(save, /participante\s*:\s*dados\.participante/);
  assert.match(write, /agendaWriteInitialEventRow_/);
  assert.match(save, /deferMonitoriaFinalize/);
  assert.match(source, /function agendaFinalizarLoteMonitoria_/);
});

test('edicao busca o registro atual por ID antes de abrir e carrega o contexto operacional', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const open = functionBody(client, 'abrirAgendaEdicao');
  const readyOpen = functionBody(client, 'agendaAbrirEdicaoPronta_');
  const contextualOpen = functionBody(client, 'agendaAbrirEdicaoComContexto_');
  assert.match(client, /function abrirAgendaEdicao\(id, rowIndex\)/);
  assert.match(open, /agendaComFormularioPronto_/);
  assert.match(readyOpen, /agendaFetchEdicaoContexto_\(id, rowIndex/);
  assert.match(readyOpen, /contexto\.periodo/);
  assert.doesNotMatch(readyOpen, /agendaPreloadPeriodoEdicao_|agendaFetchEventoPorId_/);
  assert.match(client, /agendaLoadPeriodoOperacional_\(r/);
  assert.match(client, /function abrirAgendaEdicaoComRegistro_\(r, perf\)/);
  assert.match(contextualOpen, /abrirAgendaEdicaoComRegistro_\(r, perf\)/);
  assert.doesNotMatch(contextualOpen, /getAgendaEventoPorId|versaoAberta|Feche e reabra/);
  assert.match(client, /abrirAgendaEdicao.*Number\(r\.rowIndex \|\| 0\)/);
});

test('edicao nao abre a versao armazenada em cache quando existe uma linha atual no servidor', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const calls = [];
  const cached = { id: 'EVT-1', rowIndex: 7, recordVersion: 'cache-antigo' };
  const fresh = { id: 'EVT-1', rowIndex: 7, recordVersion: 'servidor-atual' };
  const context = vm.createContext({
    agendaFindEventoLocal_: () => cached,
    agendaComFormularioPronto_: callback => callback(),
    _agendaPeriodosPorEventoId: {},
    agendaFetchEdicaoContexto_: (id, rowIndex, onSuccess) => {
      calls.push(['fetch', id, rowIndex]);
      onSuccess({ evento: fresh });
    },
    AgendaRules: { isMultiDay: () => false },
    agendaStoreEventoLocal_: row => row,
    agendaLogEditOpenPerformance_: () => {},
    agendaAbrirEdicaoResolverPeriodo_: (row, id) => calls.push(['open', row, id]),
    snackErro: (message) => calls.push(['error', message]),
    appErrorMessage: (error) => String(error)
  });
  vm.runInContext(`function agendaAbrirEdicaoPronta_(id, rowIndex, perf) {${functionBody(client, 'agendaAbrirEdicaoPronta_')}}`, context);

  context.agendaAbrirEdicaoPronta_('EVT-1', 7);

  assert.deepEqual(calls, [
    ['fetch', 'EVT-1', 7],
    ['open', fresh, 'EVT-1']
  ]);
});

test('versao editavel ignora somente alteracoes auxiliares toleradas pela Agenda', () => {
  const server = agendaServer();
  const base = agendaRow(server, {
    id: 'EVT-1',
    participante: 'Participante A',
    controle: 'Pendente',
    reqStatus: ''
  });
  const auxiliar = base.slice();
  auxiliar[server.AGENDA_CFG.idx.controle] = 'Notificado';
  auxiliar[server.AGENDA_CFG.idx.reqStatus] = 'Enviado';
  const negocio = base.slice();
  negocio[server.AGENDA_CFG.idx.participante] = 'Participante B';

  assert.notEqual(server.agendaRecordVersionFromRow_(base), server.agendaRecordVersionFromRow_(auxiliar));
  assert.equal(server.agendaEditableRecordVersionFromRow_(base), server.agendaEditableRecordVersionFromRow_(auxiliar));
  assert.notEqual(server.agendaEditableRecordVersionFromRow_(base), server.agendaEditableRecordVersionFromRow_(negocio));
});

test('materiais anteriores usam consulta especifica, IDs estaveis e limitam cinco visitas por transporte', () => {
  const server = agendaServer({ Logger: { log: () => {} } });
  const i = server.AGENDA_CFG.idx;
  const rows = [];
  for (let day = 1; day <= 7; day += 1) {
    const values = {
      id: `EVT-${day}`,
      data: `2026-07-0${day}`,
      hora: '08:00',
      tipo: 'Visita',
      status: 'Agendado',
      participante: 'Paciente Historico',
      idParticipante: day === 6 ? '' : 'PART-1',
      projeto: day % 2 ? 'Projeto Alpha' : 'PA',
      visita: `V${day}`,
      courier1Material: `Material ${day}`
    };
    rows.push(agendaRow(server, values));
  }
  rows.push(agendaRow(server, {
    id: 'OUTRO', data: '2026-07-08', hora: '08:00', tipo: 'Visita', status: 'Agendado',
    participante: 'Outro', idParticipante: 'PART-2', projeto: 'Projeto Alpha', courier1Material: 'Ignorar'
  }));
  const calls = [];
  server.getAgendaSheetForRead_ = () => fakeAgendaRows(server, rows, calls);
  server.getCodexSheetDataByName_ = (name) => name === 'Projetos'
    ? [['Id', 'Nome', 'Codigo'], ['PROJ-1', 'Projeto Alpha', 'PA']]
    : [[]];

  const response = server.getAgendaMateriaisAnteriores({ participanteId: 'PART-1', excluirEventoId: 'EVT-7', limite: 80 });
  assert.equal(response.limit, 5);
  assert.deepEqual(Array.from(response.items, (item) => item.id), ['EVT-5', 'EVT-4', 'EVT-3', 'EVT-2', 'EVT-1']);
  assert.equal(response.items[0].idParticipante, 'PART-1');
  assert.equal(response.items[0].projetoId, 'PROJ-1');
  assert.equal(response.items[0].courier1.material, 'Material 5');
  assert.equal(calls.some((call) => call.row === 2 && call.numRows === rows.length && call.numColumns === server.AGENDA_CFG.lastCol), false);
  assert.equal(calls.some((call) => call.column === 1 && call.numColumns === Math.max(server.AGENDA_CFG.col.visita, server.AGENDA_CFG.idx.labCentral + 1)), true);
  assert.equal(calls.some((call) => call.column === i.c1.material + 1 && call.numColumns === i.cb.matBio - i.c1.material + 1), true);
});

test('materiais anteriores por projeto aceitam nome e codigo sem devolver mais de cinco registros', () => {
  const server = agendaServer({ Logger: { log: () => {} } });
  const rows = [
    agendaRow(server, { id: 'NOME', data: '2026-07-01', tipo: 'Visita', labCentral: 'Sim', projeto: 'Projeto Alpha', backupMaterial: 'A' }),
    agendaRow(server, { id: 'CODIGO', data: '2026-07-02', tipo: 'Visita', labCentral: 'Sim', projeto: 'PA', backupMaterial: 'B' }),
    agendaRow(server, { id: 'OUTRO', data: '2026-07-03', tipo: 'Visita', labCentral: 'Sim', projeto: 'Outro Projeto', backupMaterial: 'C' })
  ];
  server.getAgendaSheetForRead_ = () => fakeAgendaRows(server, rows);
  server.getCodexSheetDataByName_ = (name) => name === 'Projetos'
    ? [['Id', 'Nome', 'Codigo'], ['PROJ-1', 'Projeto Alpha', 'PA'], ['PROJ-2', 'Outro Projeto', 'OP']]
    : [[]];
  const response = server.getAgendaMateriaisAnteriores({ projetoId: 'PROJ-1', limite: 5 });
  assert.deepEqual(Array.from(response.items, (item) => item.id), ['CODIGO', 'NOME']);
  assert.equal(response.items.every((item) => item.projetoId === 'PROJ-1'), true);
});

function materiaisEstudoServer(rows, projetos) {
  const server = agendaServer({ Logger: { log: () => {} } });
  server.getAgendaSheetForRead_ = () => fakeAgendaRows(server, rows(server));
  server.getCodexSheetDataByName_ = (name) => name === 'Projetos'
    ? [['Id', 'Nome', 'Codigo']].concat(projetos || [['PROJ-1', 'Projeto Alpha', 'PA'], ['PROJ-2', 'Outro Projeto', 'OP']])
    : [[]];
  return server;
}

test('materiais anteriores do estudo separam o participante e agrupam materiais iguais', () => {
  const server = materiaisEstudoServer((s) => [
    agendaRow(s, { id: 'P-ANTIGO', data: '2026-07-01', tipo: 'Visita', projeto: 'Projeto Alpha', idParticipante: '001', visita: 'V1', courier1Material: 'Kit proprio' }),
    agendaRow(s, { id: 'P-IGUAL', data: '2026-07-05', tipo: 'Visita', projeto: 'PA', idParticipante: '001', visita: 'V2', courier1Material: 'Kit compartilhado' }),
    agendaRow(s, { id: 'O-1', data: '2026-07-02', tipo: 'Visita', projeto: 'Projeto Alpha', participante: 'Outra Pessoa', idParticipante: '002', visita: 'V1', courier1Material: 'Kit compartilhado' }),
    agendaRow(s, { id: 'O-2', data: '2026-07-08', tipo: 'Visita', projeto: 'Projeto Alpha', participante: 'Terceira Pessoa', idParticipante: '003', visita: 'V3', courier1Material: 'Kit de outros' }),
    agendaRow(s, { id: 'O-3', data: '2026-07-09', tipo: 'Visita', projeto: 'Projeto Alpha', participante: 'Quarta Pessoa', idParticipante: '004', visita: 'V4', courier1Material: 'Kit de outros' }),
    agendaRow(s, { id: 'OUTRO-ESTUDO', data: '2026-07-10', tipo: 'Visita', projeto: 'Outro Projeto', idParticipante: '001', courier1Material: 'Nao deve aparecer' })
  ]);
  const response = server.getAgendaMateriaisAnteriores({ participanteId: '001', projetoId: 'PROJ-1' });
  assert.deepEqual(Array.from(response.items, (item) => item.id), ['O-3', 'P-IGUAL', 'P-ANTIGO'],
    'material ja listado para o participante nao se repete; o igual de outros vira um unico grupo no evento mais recente');
  const porId = Object.fromEntries(response.items.map((item) => [item.id, item]));
  assert.equal(porId['O-3'].mesmoParticipante, false);
  assert.equal(porId['O-3'].materialUsos.courier1, 2, 'dois participantes usaram o mesmo material');
  assert.equal(porId['O-3'].courier1.material, 'Kit de outros');
  assert.equal(porId['P-IGUAL'].mesmoParticipante, true);
  assert.equal(porId['P-IGUAL'].idParticipante, '001');
  assert.equal(porId['P-IGUAL'].materialUsos.courier1, 1, 'uso por outro participante nao entra na contagem do grupo do participante');
  assert.deepEqual(JSON.parse(JSON.stringify(porId['O-3'].materialVisitas.courier1)), [['V4', ''], ['V3', '']]);
  assert.equal(response.items.every((item) => item.projetoId === 'PROJ-1'), true);
});

test('materiais anteriores do estudo nao expoem nome nem ID de outros participantes e mantem cancelados', () => {
  const server = materiaisEstudoServer((s) => [
    agendaRow(s, { id: 'CANCELADO', data: '2026-07-03', tipo: 'Visita', status: 'Cancelado', projeto: 'Projeto Alpha', participante: 'Pessoa Sigilosa', idParticipante: '777', courier1Material: 'Material de cancelado' })
  ]);
  const response = server.getAgendaMateriaisAnteriores({ participanteId: '001', projetoId: 'PROJ-1' });
  assert.deepEqual(Array.from(response.items, (item) => item.id), ['CANCELADO'], 'evento cancelado continua sendo origem valida');
  assert.equal(response.items[0].participante, '');
  assert.equal(response.items[0].idParticipante, '');
  assert.doesNotMatch(JSON.stringify(response), /Pessoa Sigilosa|777/);
});

test('materiais anteriores limitam grupos do participante a cinco e do estudo a vinte por transporte', () => {
  const server = materiaisEstudoServer((s) => {
    const rows = [];
    for (let n = 1; n <= 7; n += 1) rows.push(agendaRow(s, { id: 'P' + n, data: '2026-06-0' + n, tipo: 'Visita', projeto: 'Projeto Alpha', idParticipante: '001', courier1Material: 'Proprio ' + n }));
    for (let n = 1; n <= 25; n += 1) rows.push(agendaRow(s, { id: 'O' + n, data: '2026-07-' + String(n).padStart(2, '0'), tipo: 'Visita', projeto: 'Projeto Alpha', idParticipante: '9' + n, courier1Material: 'Estudo ' + n }));
    return rows;
  });
  const response = server.getAgendaMateriaisAnteriores({ participanteId: '001', projetoId: 'PROJ-1' });
  const ids = Array.from(response.items, (item) => item.id);
  assert.equal(ids.filter((id) => id[0] === 'P').length, 5);
  assert.equal(ids.filter((id) => id[0] === 'O').length, 20);
  assert.ok(ids.includes('P7') && !ids.includes('P1'));
  assert.ok(ids.includes('O25') && !ids.includes('O1'));
});

test('materiais anteriores com estudo desconhecido mantem o historico do participante e sem ID usam o nome', () => {
  const server = materiaisEstudoServer((s) => [
    agendaRow(s, { id: 'MEU', data: '2026-07-01', tipo: 'Visita', projeto: 'Projeto Alpha', participante: 'Pessoa Sem ID', idParticipante: '', courier1Material: 'Meu kit' }),
    agendaRow(s, { id: 'OUTRO', data: '2026-07-02', tipo: 'Visita', projeto: 'Projeto Alpha', participante: 'Outra', idParticipante: '', courier1Material: 'Kit alheio' }),
    agendaRow(s, { id: 'COM-ID', data: '2026-07-03', tipo: 'Visita', projeto: 'Projeto Alpha', idParticipante: '001', courier1Material: 'Kit com ID' })
  ]);
  const porNome = server.getAgendaMateriaisAnteriores({ participanteNome: 'Pessoa Sem ID', projetoId: 'PROJ-1' });
  const meu = porNome.items.find((item) => item.id === 'MEU');
  assert.equal(meu.mesmoParticipante, true);
  assert.equal(meu.participante, 'Pessoa Sem ID');
  assert.equal(porNome.items.find((item) => item.id === 'OUTRO').mesmoParticipante, false);
  const desconhecido = server.getAgendaMateriaisAnteriores({ participanteId: '001', projetoId: 'PROJ-INEXISTENTE' });
  assert.deepEqual(Array.from(desconhecido.items, (item) => item.id), ['COM-ID']);
  assert.equal(server.getAgendaMateriaisAnteriores({ projetoId: 'PROJ-INEXISTENTE' }).items.length, 0);
});

test('periodo operacional por ID preserva dias consecutivos e regra de cancelamento de SIV', () => {
  const server = agendaServer({ Logger: { log: () => {} } });
  const rows = [
    agendaRow(server, { id: 'M1', data: '2026-07-31', tipo: 'Monitoria', status: 'Agendado', projeto: 'PA', monitorName: 'Monitor A', salaMonitoria: 'Sala 1' }),
    agendaRow(server, { id: 'M2', data: '2026-08-01', tipo: 'Monitoria', status: 'Cancelado', projeto: 'PA', monitorName: 'Monitor A', salaMonitoria: 'Sala 1' }),
    agendaRow(server, { id: 'M3', data: '2026-08-02', tipo: 'Monitoria', status: 'Agendado', projeto: 'PA', monitorName: 'Monitor A', salaMonitoria: 'Sala 1' }),
    agendaRow(server, { id: 'M5', data: '2026-08-04', tipo: 'Monitoria', status: 'Agendado', projeto: 'PA', monitorName: 'Monitor A', salaMonitoria: 'Sala 1' }),
    agendaRow(server, { id: 'S1', data: '2026-08-01', tipo: 'SIV', status: 'Agendado', projeto: 'PA', monitorName: 'Monitor A', salaMonitoria: 'Sala 1' }),
    agendaRow(server, { id: 'S2', data: '2026-08-02', tipo: 'SIV', status: 'Cancelado', projeto: 'PA', monitorName: 'Monitor A', salaMonitoria: 'Sala 1' }),
    agendaRow(server, { id: 'S3', data: '2026-08-03', tipo: 'SIV', status: 'Agendado', projeto: 'PA', monitorName: 'Monitor A', salaMonitoria: 'Sala 1' })
  ];
  const calls = [];
  server.getAgendaSheetForRead_ = () => fakeAgendaRows(server, rows, calls);
  server.getCodexSheetDataByName_ = () => [['Id', 'Nome', 'Codigo'], ['PROJ-1', 'Projeto Alpha', 'PA']];

  const monitoria = server.getAgendaPeriodoOperacionalPorEventoId('M2', 3);
  assert.deepEqual(Array.from(monitoria.ids), ['M1', 'M2', 'M3']);
  assert.equal(monitoria.inicio, '2026-07-31');
  assert.equal(monitoria.fim, '2026-08-02');
  assert.equal(monitoria.projetoId, 'PROJ-1');
  const siv = server.getAgendaPeriodoOperacionalPorEventoId('S1', 6);
  assert.deepEqual(Array.from(siv.ids), ['S1']);
  assert.equal(siv.inicio, '2026-08-01');
  assert.equal(siv.fim, '2026-08-01');
  assert.equal(calls.some((call) => call.row === 2 && call.numRows === rows.length && call.numColumns === server.AGENDA_CFG.lastCol), false);
});

test('contexto de edicao compartilha autorizacao, schema e linha atual sem mudar o periodo legado', () => {
  const server = agendaServer({ Logger: { log: () => {} } });
  const rows = [
    agendaRow(server, { id: 'M1', data: '2026-10-01', tipo: 'Monitoria', projeto: 'PA', monitorName: 'Monitor A', salaMonitoria: 'Sala 1' }),
    agendaRow(server, { id: 'M2', data: '2026-10-02', tipo: 'Monitoria', projeto: 'PA', monitorName: 'Monitor A', salaMonitoria: 'Sala 1' }),
    agendaRow(server, { id: 'M3', data: '2026-10-03', tipo: 'Monitoria', projeto: 'PA', monitorName: 'Outro', salaMonitoria: 'Sala 1' })
  ];
  const calls = [];
  let authorization = 0;
  let schema = 0;
  server.codexAssertCanRead_ = () => { authorization++; };
  server.getAgendaSheetForRead_ = () => { schema++; return fakeAgendaRows(server, rows, calls); };
  server.getCodexSheetDataByName_ = () => [['Id', 'Nome', 'Codigo'], ['PROJ-1', 'Projeto Alpha', 'PA']];
  const legado = server.getAgendaPeriodoOperacionalPorEventoId('M2', 3);
  calls.length = 0;
  schema = authorization = 0;
  const result = server.getAgendaEdicaoContexto('M2', 3);
  assert.equal(authorization, 1);
  assert.equal(schema, 1);
  assert.equal(result.evento.id, 'M2');
  assert.equal(result.evento.rowIndex, 3);
  assert.equal(result.evento.recordVersion, server.agendaRecordVersionFromRow_(rows[1]));
  assert.deepEqual(result.periodo, legado);
  assert.equal(calls.filter(c => c.row === 3 && c.numColumns === server.AGENDA_CFG.lastCol).length, 1);
  assert.equal(calls.some(c => c.numColumns === 1 && c.row === 3), false, 'nao rele o ID');
  assert.equal(calls.filter(c => c.row === 2 && c.numRows === rows.length).length, 4, 'indice fresco e fallback estreito quando a janela cobre todo o historico');

  calls.length = 0;
  const completo = server.getAgendaEdicaoContexto('M2', 3, false);
  assert.equal(completo.periodo, null);
  assert.equal(calls.length, 1, 'colecao completa calcula periodo no cliente sem varredura');
});

test('materiais anteriores preservam o Backup mesmo quando existe apenas uma visita', () => {
  const server = agendaServer();
  const rows = [agendaRow(server, {
    id: 'BACKUP-UNICO', data: '2026-07-01', tipo: 'Visita', labCentral: 'Sim',
    idParticipante: 'PART-1', backupMaterial: 'Plasma de Backup'
  })];
  const calls = [];
  server.getAgendaSheetForRead_ = () => fakeAgendaRows(server, rows, calls);
  server.getCodexSheetDataByName_ = () => [[]];

  const response = server.getAgendaMateriaisAnteriores({ participanteId: 'PART-1' });
  assert.equal(response.items.length, 1);
  assert.equal(response.items[0].backup.material, 'Plasma de Backup', 'a consulta preserva o campo necessario para aplicar a regra do Backup');
  assert.equal(calls.length, 2, 'continua usando apenas as duas leituras existentes da Agenda');
});

test('materiais de Backup inaplicavel nao ocultam historico valido nem consomem o limite', () => {
  const server = agendaServer();
  const rows = [agendaRow(server, {
    id: 'BACKUP-VALIDO', data: '2026-07-01', tipo: 'Visita', labCentral: 'Sim',
    idParticipante: 'PART-1', backupMaterial: 'Backup valido'
  })];
  for (let day = 2; day <= 8; day += 1) {
    rows.push(agendaRow(server, {
      id: `BACKUP-INAPLICAVEL-${day}`, data: `2026-07-${String(day).padStart(2, '0')}`,
      tipo: day % 2 ? 'Visita' : 'SIV', labCentral: day % 2 ? 'Não' : 'Sim',
      idParticipante: 'PART-1', backupMaterial: 'Campo legado que nao deve aparecer'
    }));
  }
  server.getAgendaSheetForRead_ = () => fakeAgendaRows(server, rows);
  server.getCodexSheetDataByName_ = () => [[]];

  const response = server.getAgendaMateriaisAnteriores({ participanteId: 'PART-1' });
  assert.deepEqual(Array.from(response.items, (item) => item.id), ['BACKUP-VALIDO']);
  assert.equal(response.items[0].backup.material, 'Backup valido');
});

test('materiais anteriores preservam Backup antigo apesar de mais de cinco transportes recentes', () => {
  const server = agendaServer();
  const rows = [agendaRow(server, {
    id: 'BACKUP-ANTIGO', data: '2026-07-01', hora: '08:00', tipo: 'Visita', labCentral: 'Sim',
    participante: 'Paciente Historico', idParticipante: 'PART-1', projeto: 'Projeto Alpha', backupMaterial: 'Backup preservado'
  })];
  for (let day = 2; day <= 8; day += 1) {
    rows.push(agendaRow(server, {
      id: `TRANSPORTE-${day}`, data: `2026-07-${String(day).padStart(2, '0')}`, hora: '08:00', tipo: 'Visita',
      participante: 'Paciente Historico', idParticipante: 'PART-1', projeto: 'Projeto Alpha', courier1Material: `Material ${day}`
    }));
  }
  const calls = [];
  server.getAgendaSheetForRead_ = () => fakeAgendaRows(server, rows, calls);
  server.getCodexSheetDataByName_ = () => [['Id', 'Nome', 'Codigo'], ['PROJ-1', 'Projeto Alpha', 'PA']];

  const response = server.getAgendaMateriaisAnteriores({ participanteId: 'PART-1', limite: 5 });
  assert.equal(response.limit, 5);
  assert.equal(response.items.length, 6, 'cinco registros de Transporte I mais um evento com Backup');
  assert.ok(response.items.some((item) => item.id === 'BACKUP-ANTIGO' && item.backup.material === 'Backup preservado'));
  assert.deepEqual(Array.from(response.items.slice(0, 5), (item) => item.id), [
    'TRANSPORTE-8', 'TRANSPORTE-7', 'TRANSPORTE-6', 'TRANSPORTE-5', 'TRANSPORTE-4'
  ]);
});

test('periodo por datas frescas le detalhes proximos e preserva dias, grupos e legado', () => {
  const server = agendaServer({ Logger: { log: () => {} } });
  server.getCodexSheetDataByName_ = () => [['Id', 'Nome', 'Codigo'], ['PROJ-1', 'Projeto Alpha', 'PA']];
  const history = Array.from({ length: 400 }, (_, i) => agendaRow(server, { id: 'H' + i, data: '2020-01-01', tipo: 'Visita', projeto: 'Outro' }));
  const near = [
    { id: 'M3', data: '2026-10-03' },
    { id: 'M1', data: '2026-10-01' },
    { id: 'M2', data: '2026-10-02' },
    { id: 'M5', data: '2026-10-05' },
    { id: 'OUTRO', data: '2020-10-04', monitorName: 'Outro' },
    { id: 'SALA', data: '2026-10-04', salaMonitoria: 'Outra' },
    { id: 'PROJ', data: '2026-10-04', projeto: 'Outro' }
  ].map(data => agendaRow(server, { tipo: 'Monitoria', projeto: 'PA', monitorName: 'Monitor historico', salaMonitoria: 'Sala historica', ...data }));
  const rows = history.concat(near);
  const calls = [];
  const sheet = fakeAgendaRows(server, rows, calls);
  const actual = server.agendaPeriodoOperacionalDaLinha_(sheet, 'M2', 404, near[2], 'test', {});
  assert.deepEqual(Array.from(actual.ids), ['M1', 'M2', 'M3']);
  assert.equal(calls.length, 2, 'uma coluna de datas e uma faixa de detalhes');
  assert.equal(calls[0].column, server.AGENDA_CFG.col.data);
  assert.equal(calls[0].numColumns, 1);
  assert.equal(calls[1].numRows, near.length);
  const legacy = server.agendaPeriodoOperacionalDaLinha_(sheet, 'M2', 404, near[2], 'test', {}, { attempts: 2 });
  assert.deepEqual(actual, legacy);
  // A quantidade de linhas permanece igual: uma data editada deve ser visivel
  // imediatamente, sem a validade aparente de um indice em cache.
  near[4][server.AGENDA_CFG.idx.monitorName] = 'Monitor historico';
  rows[404][server.AGENDA_CFG.idx.data] = '2026-10-04';
  const changed = server.agendaPeriodoOperacionalDaLinha_(sheet, 'M2', 404, near[2], 'test', {});
  assert.deepEqual(Array.from(changed.ids), ['M1', 'M2', 'M3', 'OUTRO', 'M5']);
});

test('busca de periodo expande limites e conserva equivalencia com duplicados e registros dispersos', () => {
  const server = agendaServer({ Logger: { log: () => {} } });
  server.getCodexSheetDataByName_ = () => [['Id', 'Nome', 'Codigo'], ['PROJ-1', 'Projeto Alpha', 'PA']];
  for (const layout of ['longo', 'duplicado', 'disperso', 'siv']) {
    const history = Array.from({ length: 500 }, (_, i) => agendaRow(server, { id: 'H' + i, data: '2020-01-01', tipo: 'Visita' }));
    const near = Array.from({ length: 35 }, (_, i) => agendaRow(server, {
      id: 'M' + i, data: '2026-10-' + String(i + 1).padStart(2, '0'),
      tipo: layout === 'siv' ? 'SIV' : 'Monitoria', status: layout === 'siv' && i === 9 ? 'Cancelado' : 'Agendado',
      projeto: 'PA', monitorName: 'Monitor historico', salaMonitoria: 'Sala historica'
    }));
    // Datas validas por calendario, incluindo periodo maior que 14 dias.
    near.forEach((row, i) => { row[server.AGENDA_CFG.idx.data] = new Date(Date.UTC(2026, 9, i + 1)).toISOString().slice(0, 10); });
    if (layout === 'duplicado') near.splice(8, 0, agendaRow(server, { id: 'DUP', data: '2026-10-08', tipo: 'Monitoria', projeto: 'PA', monitorName: 'Monitor historico', salaMonitoria: 'Sala historica' }));
    const rows = layout === 'disperso' ? history.flatMap((row, i) => i < near.length ? [row, near[i]] : [row]) : history.concat(near);
    const ref = near.find(row => row[server.AGENDA_CFG.idx.id] === 'M10');
    const rowIndex = rows.indexOf(ref) + 2;
    const calls = [];
    const sheet = fakeAgendaRows(server, rows, calls);
    const actual = server.agendaPeriodoOperacionalDaLinha_(sheet, 'M10', rowIndex, ref, 'test', {});
    if (layout === 'longo') assert.ok(calls.filter(c => c.numColumns > 1).length > 1, 'expande ou recupera leitura completa');
    const legacy = server.agendaPeriodoOperacionalDaLinha_(sheet, 'M10', rowIndex, ref, 'test', {}, { attempts: 2 });
    assert.deepEqual(actual, legacy, layout);
  }
});

test('contexto de edicao valida linha sugerida obsoleta, ausencia e tipo atual no servidor', () => {
  const server = agendaServer({ Logger: { log: () => {} } });
  const rows = [
    agendaRow(server, { id: 'OUTRO', tipo: 'Monitoria' }),
    agendaRow(server, { id: 'EVT-1', data: '2026-10-01', tipo: 'Consulta', participanteCadastroId: 'CAD-1', participante: 'Pessoa', projeto: 'PA', idParticipante: 'P-1', braco: 'A' })
  ];
  const calls = [];
  server.getAgendaSheetForRead_ = () => fakeAgendaRows(server, rows, calls);
  server.getCodexSheetDataByName_ = () => { throw new Error('nao deve ler participantes nem projetos'); };
  const response = server.getAgendaEdicaoContexto('EVT-1', 2);
  assert.equal(response.evento.id, 'EVT-1');
  assert.equal(response.evento.rowIndex, 3);
  assert.equal(response.periodo, null);
  assert.equal(server.getAgendaEdicaoContexto('INEXISTENTE', 2), null);
});

test('falha ao resolver periodo conserva evento atual para fallback e telemetria nao inclui identidade', () => {
  const logs = [];
  const server = agendaServer({ Logger: { log: message => logs.push(message) } });
  const rows = [agendaRow(server, { id: 'ID-SIGILOSO', tipo: 'Monitoria', projeto: 'SEGREDO' })];
  server.getAgendaSheetForRead_ = () => fakeAgendaRows(server, rows);
  server.agendaPeriodoOperacionalDaLinha_ = () => { throw new Error('erro sensivel'); };
  const response = server.getAgendaEdicaoContexto('ID-SIGILOSO', 2);
  assert.equal(response.evento.id, 'ID-SIGILOSO');
  assert.equal(response.periodo, null);
  ['authorization', 'sheet', 'locate', 'read', 'hydrate', 'event_total', 'period', 'period_unavailable', 'total'].forEach(stage => {
    assert.ok(logs.some(log => log.includes('"stage":"' + stage + '"')), stage);
  });
  assert.doesNotMatch(logs.join('\n'), /ID-SIGILOSO|SEGREDO|erro sensivel/);
});

test('cliente preserva carga completa mas consumidores usam consultas especificas com fallback', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const materialPrevious = functionBody(client, 'agendaMatBioPreviousEvents_');
  const materialLoad = functionBody(client, 'agendaMatBioLoadPreviousOptions_');
  const materialRecovery = functionBody(client, 'agendaMatBioRecoverFromSpecificFailure_');
  const monitorPayload = functionBody(client, 'agendaMonitoriaDisplayPayload');
  const periodFromRow = functionBody(client, 'agendaPeriodoFromRow');
  const periodFallback = functionBody(client, 'agendaPeriodoFallbackLocal_');
  const periodLoad = functionBody(client, 'agendaLoadPeriodoOperacional_');
  const fullLoad = functionBody(client, 'carregarAgendaEventos');
  assert.match(client, /\.getAgendaEventos\(5000\)/);
  assert.match(client, /\.getAgendaMateriaisAnteriores\([\s\S]*limite: 5/);
  assert.match(functionBody(client, 'agendaMatBioGroups_'), /ordenar\(mesmo, 5\)[\s\S]*ordenar\(estudo, 20\)/);
  assert.match(materialLoad, /projetoId: context\.projetoId/);
  assert.doesNotMatch(client, /\.slice\(-80\)\.reverse\(\)/);
  assert.match(client, /function agendaMatBioFindPreviousEvent_\(id\)/);
  assert.match(client, /function agendaLoadPeriodoOperacional_\(r, onSuccess, onFailure\)/);
  assert.match(client, /\.getAgendaPeriodoOperacionalPorEventoId\(id, r\.rowIndex\)/);
  assert.match(client, /function abrirDisplayMonitoriaAgendaCard\(id, rowIndex\)/);
  assert.match(client, /function agendaEventoAtualEditado_\(\)/);
  assert.match(client, /return _agendaEditRecord \|\| agendaFindEventoLocal_\(_agendaEditId\)/);
  assert.match(materialPrevious, /agendaEventosSaoColecaoCompleta_\(\) \? agendaMatBioFallbackEvents_\(\) : \[\]/);
  assert.match(materialLoad, /agendaEventosSaoColecaoCompleta_\(\).*agendaMatBioHistoryEquivalent_/s);
  assert.match(materialLoad, /!response \|\| !Array\.isArray\(response\.items\)/);
  assert.match(materialRecovery, /agendaFallbackCargaCompleta_\(aplicarFallbackCompleto, \{ silent: true \}, code\)/);
  assert.match(monitorPayload, /var periodo = agendaPeriodoFromRow\(r\)/);
  assert.doesNotMatch(monitorPayload, /agendaMonitoriaPeriodo\(|agendaSivPeriodo\(/);
  assert.match(periodFromRow, /agendaEventosSaoColecaoCompleta_\(\).*agendaMonitoriaPeriodoFromRow/s);
  assert.match(periodFallback, /agendaEventosSaoColecaoCompleta_\(\).*agendaMonitoriaPeriodoFromRow/s);
  assert.match(periodLoad, /agendaEventosSaoColecaoCompleta_\(\).*String\(local\.inicio/s);
  assert.match(periodLoad, /agendaFallbackCargaCompleta_\(function\(\)/);
  assert.match(periodLoad, /agendaFindEventoLocal_\(id, r\.rowIndex\) \|\| r/);
  assert.match(periodLoad, /if \(!periodo\) \{[\s\S]*recuperarConsultaEspecifica\(new Error/);
  assert.match(periodLoad, /\.withFailureHandler\(function\(error\) \{[\s\S]*recuperarConsultaEspecifica\(error\)/);
  assert.match(fullLoad, /agendaAplicarEventos_\(rows, 'full', null, Array\.isArray\(rows\) && rows\.length >= 5000\)/);
  assert.doesNotMatch(client, /_agendaWindowedRange/);
});

test('edicao multidia recebe evento atual e periodo numa unica consulta e ignora respostas obsoletas', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const calls = [];
  let eventSuccess;
  const periodo = { inicio: '2026-10-01', fim: '2026-10-02', ids: ['EVT-1', 'EVT-2'] };
  const fresh = { id: 'EVT-1', rowIndex: 7, tipo: 'Monitoria', recordVersion: 'servidor-atual' };
  const context = vm.createContext({
    _agendaEditOpenRequestId: 1,
    agendaComFormularioPronto_: callback => callback(),
    AgendaRules: { isMultiDay: () => true },
    agendaEventosSaoColecaoCompleta_: () => false,
    agendaStoreEventoLocal_: row => { calls.push(['store', row]); return row; },
    agendaFetchEdicaoContexto_: (id, rowIndex, onSuccess) => {
      calls.push(['context-fetch', id, rowIndex]);
      eventSuccess = onSuccess;
    },
    agendaLogEditOpenPerformance_: () => {},
    agendaAbrirEdicaoConcluirPeriodo_: (row, id, perf, receivedPeriod) => calls.push(['resolve', row, id, receivedPeriod]),
    agendaAbrirEdicaoResolverPeriodo_: () => { throw new Error('consulta duplicada de periodo'); },
    snackErro: () => {},
    appErrorMessage: (error) => String(error)
  });
  vm.runInContext(`function agendaAbrirEdicaoPronta_(id, rowIndex, perf) {${functionBody(client, 'agendaAbrirEdicaoPronta_')}}`, context);

  context.agendaAbrirEdicaoPronta_('EVT-1', 7, { requestId: 1 });
  assert.deepEqual(calls, [['context-fetch', 'EVT-1', 7]]);
  eventSuccess({ evento: fresh, periodo });
  assert.deepEqual(calls[2], ['resolve', fresh, 'EVT-1', periodo]);
  calls.length = 0;
  context._agendaEditOpenRequestId = 2;
  eventSuccess({ evento: fresh, periodo });
  assert.deepEqual(calls, [], 'resposta antiga nao modifica nem o indice local nem o modal');
});

test('telemetria da abertura de edição mede barreira, RPCs e abertura sem dados do evento', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const telemetry = functionBody(client, 'agendaLogEditOpenPerformance_');
  const open = functionBody(client, 'abrirAgendaEdicao');
  const readyOpen = functionBody(client, 'agendaAbrirEdicaoPronta_');
  const resolvePeriod = functionBody(client, 'agendaAbrirEdicaoResolverPeriodo_');
  const readyRecord = functionBody(client, 'agendaAbrirEdicaoComRegistroPronto_');

  assert.match(open, /agendaEditOpenPerformanceStart_\(\)/);
  assert.match(open, /form_barrier_release/);
  assert.match(readyOpen, /event_rpc_start/);
  assert.match(readyOpen, /event_rpc_complete/);
  assert.match(readyOpen, /event_rpc_failure/);
  assert.match(readyOpen, /agendaFetchEdicaoContexto_/);
  assert.match(resolvePeriod, /period_resolve_start/);
  assert.match(resolvePeriod, /period_rpc_failure/);
  assert.match(readyOpen, /agendaAbrirEdicaoConcluirPeriodo_/);
  assert.match(readyRecord, /edit_ready/);
  assert.match(telemetry, /formReadyAtClick/);
  assert.match(telemetry, /formReadyNow/);
  assert.doesNotMatch(telemetry, /participante|agendaId|recordId|\.id\b/);
});

test('edição com coleção completa resolve período local e emite telemetria própria sem RPC', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const periodLoad = functionBody(client, 'agendaLoadPeriodoOperacional_');
  const resolvePeriod = functionBody(client, 'agendaAbrirEdicaoResolverPeriodo_');

  assert.match(periodLoad, /if \(agendaEventosSaoColecaoCompleta_\(\)\) \{[\s\S]*agendaStorePeriodoOperacional_\(r, agendaPeriodoFallbackLocal_\(r\)\)[\s\S]*onSuccess\(localCompleto, 'local_complete'\)[\s\S]*return;/);
  assert.match(periodLoad, /\.getAgendaPeriodoOperacionalPorEventoId\(id, r\.rowIndex\)/);
  assert.match(resolvePeriod, /agendaAbrirEdicaoConcluirPeriodo_\(r, id, perf, periodo, source\)/);
});

test('periodo de auditoria por ID preserva dias consecutivos sem exigir sala ou monitor', () => {
  const server = agendaServer({ Logger: { log: () => {} } });
  const rows = [
    agendaRow(server, { id: 'A1', data: '2026-08-10', tipo: 'Auditoria', status: 'Agendado', obs: 'Auditoria anual' }),
    agendaRow(server, { id: 'A2', data: '2026-08-11', tipo: 'Auditoria', status: 'Agendado', obs: 'Auditoria anual' }),
    agendaRow(server, { id: 'A3', data: '2026-08-12', tipo: 'Auditoria', status: 'Agendado', obs: 'Auditoria anual' })
  ];
  server.getAgendaSheetForRead_ = () => fakeAgendaRows(server, rows);
  const periodo = server.getAgendaPeriodoOperacionalPorEventoId('A2', 3);
  assert.deepEqual(Array.from(periodo.ids), ['A1', 'A2', 'A3']);
  assert.equal(periodo.inicio, '2026-08-10');
  assert.equal(periodo.fim, '2026-08-12');
  assert.equal(periodo.tipo, 'Auditoria');
});

test('status fisico de courier futuro e bloqueado no cliente e no servidor sem quebrar legado inalterado', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const server = agendaServer();
  const cfg = server.AGENDA_CFG;
  const oldRow = Array(cfg.lastCol).fill('');
  oldRow[cfg.idx.c1.status] = 'Entregue';

  assert.match(
    server.agendaCourierStatusFuturoErro_({ courier1: { status: 'Entregue' } }, '2099-09-03', null),
    /antes da data da visita/
  );
  assert.equal(
    server.agendaCourierStatusFuturoErro_({ courier1: { status: 'Entregue' } }, '2099-09-03', oldRow),
    ''
  );
  assert.equal(
    server.agendaCourierStatusFuturoErro_({ courier1: { status: 'Confirmado' } }, '2099-09-03', null),
    ''
  );
  assert.match(functionBody(client, 'atualizarAgendaCourierStatusData_'), /opt\.disabled/);
  assert.match(functionBody(client, 'validarAgendaCourierStatusData_'), /courierStatusRequiresEventDate/);
  assert.match(functionBody(client, 'salvarAgendaEvento'), /validarAgendaCourierStatusData_\(\)/);
  assert.match(functionBody(readProjectFile('WebApp.gs'), 'atualizarAgendaEventoCompleto'), /agendaCourierStatusFuturoErro_/);
});

test('display de Close-Out segue o fluxo institucional sem exigir participante', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const classifier = functionBody(client, 'agendaUsaDisplayOperacional_');
  const fromForm = functionBody(client, 'abrirDisplayAgendaFromForm');
  const payload = functionBody(client, 'agendaMonitoriaDisplayPayload');
  const patient = functionBody(client, 'abrirDisplayPacienteFromAgendaForm');
  const cardActions = functionBody(client, 'agendaActionMenuHtml_');
  const details = functionBody(client, 'agendaDetailHtml');

  assert.match(classifier, /AgendaRules\.isOperationalPeriod\(eventOrType\) \|\| AgendaRules\.isCloseout\(eventOrType\)/);
  assert.match(fromForm, /agendaUsaDisplayOperacional_\(tipo\)/);
  assert.match(fromForm, /abrirDisplayMonitoriaFromAgendaForm\(\)/);
  assert.match(payload, /AgendaRules\.isCloseout\(r\) \? 'Close-Out'/);
  assert.match(patient, /Selecione um participante para gerar o display/);
  assert.match(cardActions, /var showDisplay = usaDisplayOperacional \? r\.projeto : r\.participante/);
  assert.match(cardActions, /abrirDisplayMonitoriaAgendaCard/);
  assert.match(cardActions, /abrirDisplayPaciente/);
  assert.doesNotMatch(details, /Gerar display|picture_in_picture/);
});

test('compatibilidades da janela usam fontes autoritativas fora do periodo visivel', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const directOpen = functionBody(client, 'abrirAgendaRegistroPorId');
  const materialPrevious = functionBody(client, 'agendaMatBioPreviousEvents_');
  const periodLoad = functionBody(client, 'agendaLoadPeriodoOperacional_');
  const historyLoad = functionBody(client, 'agendaCarregarHistorico');

  assert.match(directOpen, /agendaFetchEventoPorId_\(agendaId, 0/);
  assert.match(functionBody(client, 'agendaFetchEventoPorId_'), /\.getAgendaEventoPorId\(id, rowIndex \|\| undefined\)/);
  assert.match(materialPrevious, /agendaEventosSaoColecaoCompleta_\(\) \? agendaMatBioFallbackEvents_\(\) : \[\]/);
  assert.match(client, /\.getAgendaMateriaisAnteriores\([\s\S]*limite: 5/);
  assert.match(periodLoad, /\.getAgendaPeriodoOperacionalPorEventoId\(id, r\.rowIndex\)/);
  assert.match(historyLoad, /\.pesquisarAgendaHistorico\(query, null, 25\)/);
});

test('fallback concorrente aciona uma unica carga completa e desliga a janela na sessao', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  let fullLoads = 0;
  let pendingCallback = null;
  let pendingOptions = null;
  let cacheClears = 0;
  const context = vm.createContext({
    _agendaFallbackEventWaiters: [],
    _agendaWindowedLoadingDisabledForSession: false,
    _agendaEventosRequestId: 0,
    _agendaFallbackCargaEmAndamento: false,
    _agendaEventos: [{ id: 'VISIBLE' }],
    agendaRegistrarFallback_: () => {},
    agendaFormularioEstaPronto_: () => true,
    agendaCarregarFormDataLegado_: () => {},
    agendaWindowMemoryCacheClear_: () => { cacheClears += 1; },
    carregarAgendaEventos: (force, callback, options) => {
      assert.equal(force, true);
      assert.equal(options.forceLegacyFull, true);
      fullLoads += 1;
      pendingCallback = callback;
      pendingOptions = options;
    }
  });
  vm.runInContext(`function agendaFallbackCargaCompleta_(callback, options, code) {${functionBody(client, 'agendaFallbackCargaCompleta_')}}`, context);

  context.agendaFallbackCargaCompleta_(() => {}, { silent: true }, 'truncated');
  context.agendaFallbackCargaCompleta_(() => {}, { silent: true }, 'rpc_failure');
  assert.equal(fullLoads, 1);
  assert.equal(cacheClears, 2);
  assert.equal(context._agendaWindowedLoadingDisabledForSession, true);
  assert.equal(context._agendaFallbackCargaEmAndamento, true);
  pendingCallback();
  pendingOptions.onComplete();
  assert.equal(context._agendaFallbackCargaEmAndamento, false);
});

test('mutacoes recarregam o escopo corrente sem cache e Transporte avisa a Agenda', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const transport = readProjectFile('TransporteApp.html');
  const refresh = functionBody(client, 'agendaRecarregarJanelaAtual_');
  const windowLoad = functionBody(client, 'carregarAgendaEventosPorJanela_');
  const publicRefresh = functionBody(client, 'recarregarAgendaJanelaAtual');
  const save = functionBody(client, 'salvarAgendaEvento');
  const cancel = functionBody(client, 'cancelarAgendaEvento');
  const requestUpdate = functionBody(client, 'marcarAgendaRequisicaoEnviadaLocal');
  const transportSave = functionBody(transport, 'saveData');
  const transportSaveAndRun = functionBody(transport, 'saveAndRun');
  const transportSync = functionBody(transport, 'syncData');

  assert.match(refresh, /carregarAgendaEventos\(true, callback, options \|\| \{\}\)/);
  assert.match(windowLoad, /if \(forcar === true\) \{[\s\S]*agendaWindowMemoryCacheClear_\(\)/);
  assert.match(publicRefresh, /agendaRecarregarJanelaAtual_\(null, \{ silent: true \}\)/);
  assert.match(save, /agendaMostrarSalvosERecarregar_\(\[res && res\.evento\]\)/);
  // O cancelamento passa pelo pedido ao servidor, que pode antes pedir a decisão sobre o aviso à courier.
  assert.match(cancel, /agendaCancelarEventoServidor_\(id, (null|motivo)\)/);
  assert.match(functionBody(client, 'agendaCancelarEventoServidor_'), /agendaAposCancelamento_\(res\)/);
  assert.match(functionBody(client, 'agendaAposCancelamento_'), /agendaMostrarSalvosERecarregar_/);
  assert.match(functionBody(client, 'agendaMostrarSalvosERecarregar_'), /agendaRecarregarJanelaAtual_\(null, \{ silent: true \}\)[\s\S]*agendaRecarregarJanelaAtual_\(\)/);
  assert.match(requestUpdate, /aplicarStatusRequisicaoAgendaLocal\([\s\S]*agendaRecarregarJanelaAtual_\(null, \{ silent: true \}\)/);
  assert.match(functionBody(transport, 'refreshAgendaInOpener'), /transportAgendaContext\(\)\.id[\s\S]*openerWin\.recarregarAgendaJanelaAtual\(\)/);
  assert.match(transportSave, /refreshAgendaInOpener\(\)/);
  assert.match(transportSaveAndRun, /refreshAgendaInOpener\(\)/);
  assert.match(transportSync, /refreshAgendaInOpener\(\)/);
});

test('conversao de volumes para DHL na Agenda exige acao explicita', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const courierChange = functionBody(client, 'onAgendaCourierChange');
  const itemLoad = functionBody(client, 'agendaMatBioConvertItemForPrefix');
  const converter = functionBody(client, 'agendaMatBioConvertDhlVolumes');
  const serialize = functionBody(client, 'agendaMatBioSerialize');

  assert.doesNotMatch(courierChange, /agendaMatBioConvertFormulaUnit/);
  assert.doesNotMatch(itemLoad, /agendaMatBioConvertFormulaUnit/);
  assert.match(client, /MatConvertDhl/);
  assert.match(converter, /agendaCourierUnit\(prefix\) !== 'L'/);
  assert.match(converter, /agendaMatBioConvertFormulaUnit\(formula\.value, 'mL', 'L'\)/);
  assert.match(converter, /row\.dataset\.formulaUnit = 'L'/);
  assert.match(serialize, /row\.dataset\.formulaUnit \|\| agendaMatBioDisplayUnit/);
});

test('compatibilidade nao altera contratos publicos de Transporte ou documentos', () => {
  const server = readProjectFile('TransporteCodexConfig.gs');
  const transport = readProjectFile('TransporteApp.html');
  assert.match(server, /function getTransporteBootstrapFromAgenda\(idAgenda, slot\)/);
  assert.match(server, /function getTransporteBootstrap\(\)/);
  assert.match(server, /function importarTransporteCodex\(codexPayload, contextoInterno\)/);
  assert.match(server, /function salvarTransporte\(payload, options\)/);
  assert.match(server, /function gerarPdfTransporte\(options\)/);
  assert.match(transport, /serverCall\('salvarTransporte', \[payload, \{ returnBootstrap: false, returnPreparedRecord: true, preencherDocumentos: false \}\]/);
  assert.match(transport, /serverCall\('sincronizarTransporte', \[\]/);
});

test('consulta exige medico no cliente e no servidor', () => {
  const clientRules = runHtmlScript('SharedAgendaRules.html');
  const serverRules = runFile('AgendaServerRules.gs').AgendaServerRules_;
  const client = readProjectFile('IndexAgendaScripts.html');
  const content = readProjectFile('IndexContentAfterDashboard.html');
  const server = readProjectFile('WebApp.gs');
  assert.equal(clientRules.AgendaRules.formPolicy('Consulta').requiresDoctor, true);
  assert.equal(clientRules.AgendaRules.formPolicy('Visita').requiresDoctor, false);
  assert.equal(serverRules.formPolicy('Consulta').requiresDoctor, true);
  assert.equal(serverRules.formPolicy('Visita').requiresDoctor, false);
  assert.match(content, /id="agMedicoRequired"/);
  assert.match(content, /id="errAgMedico"/);
  assert.match(client, /if \(policy\.requiresDoctor\)/);
  assert.match(client, /validarAgendaCampo\('agMedico', 'errAgMedico'/);
  assert.match(server, /if \(policy\.requiresDoctor && !String\(dados\.medico \|\| ''\)\.trim\(\)\)/);
});

test('feriados nao aparecem como tipos de evento selecionaveis no servidor', () => {
  const server = agendaServer();
  server.getConfigAppValuesByKeys_ = () => ['Visita', 'Feriado', 'SIV'];
  assert.deepEqual(Array.from(server.getAgendaEventTypes_()), ['Visita', 'SIV']);
});

test('composicao operacional preserva texto escapado, status e rótulos conforme o contexto', () => {
  const source = readProjectFile('IndexAgendaScripts.html');
  const styles = readProjectFile('IndexStylesAfterDashboard.html');
  const context = vm.createContext({
    AgendaRules: runFile('AgendaServerRules.gs').AgendaServerRules_,
    Date,
    esc: value => String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    codexNormText: value => String(value || '').toLowerCase(),
    normAgenda: value => String(value || '').toLowerCase()
  });
  context.window = context;
  vm.runInContext(sharedAgendaRuleScript(readProjectFile('SharedAgendaRules.html')), context);
  vm.runInContext(source.match(/^  function \w+\([^\n]*\) \{[\s\S]*?^  \}/gm).join('\n'), context);
  context.agendaDetailHtml = () => '';
  context.agendaPostVisitIcons = () => '';
  context.agendaSidePanelHtml = () => '';
  const row = { id: 'test', rowIndex: 2, tipo: 'Monitoria', projeto: '<Projeto>', status: 'Agendado', salaMonitoria: 'Sala A', monitorName: '<Responsavel>', hora: '08:00' };
  const monitoria = context.agendaMonitoriaCompactaHtml(row, 'test');
  assert.match(monitoria, /ag-appt-name">&lt;Projeto&gt;/);
  assert.match(monitoria, /ag-monitoria-meta/);
  assert.match(monitoria, /&lt;Responsavel&gt;/);
  assert.match(monitoria, /ag-event-type[^>]*>.*Monitoria/);
  assert.match(monitoria, /Agendado/);
  assert.match(monitoria, /more_vert/);
  assert.match(monitoria, /aria-haspopup="menu"/);
  assert.match(monitoria, /Adicionar ao Google Agenda/);
  assert.match(monitoria, /Cancelar/);
  assert.doesNotMatch(monitoria, /expand_more|title="Detalhes"/);
  context.agendaDisplayPayload = event => ({ participante: event.participante });
  const patientActions = context.agendaActionMenuHtml_({ ...row, tipo: 'Visita', participante: 'Pessoa A' }, 'patient', false);
  assert.match(patientActions, /Gerar display/);
  assert.match(patientActions, /abrirDisplayPaciente/);
  assert.equal((patientActions.match(/role="menuitem"/g) || []).length, 5);
  assert.match(patientActions, /Histórico do agendamento/);
  const pastPatientActions = context.agendaActionMenuHtml_({ ...row, tipo: 'Visita', participante: 'Pessoa A' }, 'past-patient', true);
  assert.doesNotMatch(pastPatientActions, /cancelarAgendaEvento/);
  const siv = context.agendaMonitoriaCompactaHtml({ ...row, tipo: 'SIV' }, 'test');
  assert.match(siv, /ag-event-type[^>]*>.*SIV/);
  const audit = { ...row, tipo: 'Auditoria', obs: '<Auditoria interna> - Laboratorio - Norma' };
  const grouped = context.agendaCardHtml(audit, 'test', { groupedAudit: true });
  assert.doesNotMatch(grouped, /ag-event-type/);
  assert.match(grouped, /ag-appt-name">&lt;Auditoria interna&gt; - Laboratorio - Norma/);
  assert.match(grouped, /Agendado/);
  assert.match(context.agendaCardHtml(audit, 'test'), /ag-event-type/);
  assert.match(context.agendaCardHtml({ ...audit, obs: '' }, 'test', { groupedAudit: true }), /ag-appt-name">Auditoria/);
  for (const dados of [{ nascimento: '27/jan/1962', idade: '64' }, { idade: '64' }, { idParticipante: 'P-001' }, {}]) {
    const html = context.agendaCardHtml({ ...row, ...dados, tipo: 'Visita', medico: 'Medico Teste' }, 'separador');
    const linha = html.match(/<div class="ag-l3">([\s\S]*?)<\/div>/)[1];
    assert.equal((linha.match(/class="sep"/g) || []).length, Object.keys(dados).length ? 1 : 0);
    assert.match(linha, /stethoscope/);
  }
  const visitaComIndicadores = context.agendaCardHtml({ ...row, tipo: 'Visita', participante: 'Pessoa A', carroRequerido: true, servTerc: 'Prestador', statusRequisicao: 'Enviada' }, 'visita');
  assert.match(visitaComIndicadores, /ag-context-identity ag-context-has-project[^>]*>[\s\S]*?&lt;Projeto&gt;[\s\S]*?ag-event-type[^>]*>[\s\S]*?Visita[\s\S]*?<\/span><\/span><span class="ag-context-signals ag-context-after-identity"[^>]*>[\s\S]*?Carro requerido[\s\S]*?Req\. enviada/);
  assert.doesNotMatch(context.agendaCardHtml({ ...row, tipo: 'Visita', participante: 'Pessoa A' }, 'sem-indicadores'), /ag-context-signals/);
  assert.match(styles, /\.ag-context-signals\.ag-context-after-identity\{border-left:1px solid/);
  assert.match(styles, /@media\(max-width:600px\)\{\.ag-context-signals\.ag-context-after-identity\{width:100%;border-left:0;border-top:1px solid/);
  assert.equal(context.AgendaRules.typeClass('Consulta'), 'ag-type-consulta');
  assert.equal(context.AgendaRules.typeClass('Contato telefônico'), 'ag-type-default');
  assert.match(context.agendaTipoLabel('Consulta'), /ag-event-type ag-type-consulta/);
  assert.match(context.agendaTipoLabel('Contato telefônico'), /ag-event-type ag-type-default/);
  assert.doesNotMatch(context.agendaTipoLabel('Consulta'), /ag-type-chip/);
  assert.deepEqual(Array.from(context.agendaTiposEventoSelecionaveis_(['Visita', 'Feriado', 'SIV'])), ['Visita', 'SIV']);
  assert.match(styles, /\.ag-appt \.ag-proj-chip,\.ag-appt \.ag-event-type\{font-size:12px/);
  assert.match(styles, /\.ag-type-consulta\{color:#000\}/);
  assert.match(styles, /\.ag-type-default\{color:#374151\}/);
  assert.match(styles, /\.ag-event-type\{[^}]*font-size:12px/);
  assert.match(styles, /\.ag-wk-proj\{font-size:12px/);
  assert.match(styles, /\.ag-wk-type\{font-size:12px/);
});

test('formatacao de datas repetidas reutiliza o resultado dentro da mesma execucao', () => {
  let calls = 0;
  const server = agendaServer({
    Utilities: {
      formatDate: (date, tz, pattern) => {
        calls += 1;
        assert.equal(tz, 'America/Sao_Paulo');
        const pad = (n) => String(n).padStart(2, '0');
        return ({
          dd: pad(date.getDate()), M: String(date.getMonth() + 1), yyyy: String(date.getFullYear()),
          'HH:mm': pad(date.getHours()) + ':' + pad(date.getMinutes()),
          'dd/MM/yyyy HH:mm': pad(date.getDate()) + '/' + pad(date.getMonth() + 1) + '/' + date.getFullYear() + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
        })[pattern];
      }
    },
    Session: { getScriptTimeZone: () => 'America/Sao_Paulo' }
  });
  // Datas do mesmo realm do servidor simulado, para satisfazer instanceof Date.
  const ServerDate = vm.runInContext("Date", server);
  const a = new ServerDate(2026, 10, 16, 9, 30);
  const sameInstant = new ServerDate(a.getTime());
  const b = new ServerDate(2026, 10, 17, 14, 5);

  assert.equal(server.formatarDataSafe(a), '16/nov./2026');
  assert.equal(calls, 3);
  assert.equal(server.formatarDataSafe(sameInstant), '16/nov./2026');
  assert.equal(server.formatarDataMesCurtoPt_(sameInstant, '-'), '16-nov.-2026');
  assert.equal(calls, 3);
  assert.equal(server.formatarHoraSafe_(a), '09:30');
  assert.equal(server.formatarHoraSafe_(sameInstant), '09:30');
  assert.equal(server.formatAgendaDateTimeSafe_(a), '16/11/2026 09:30');
  assert.equal(server.formatAgendaDateTimeSafe_(sameInstant), '16/11/2026 09:30');
  assert.equal(calls, 5);
  // Outro instante nunca reaproveita o resultado anterior.
  assert.equal(server.formatarDataSafe(b), '17/nov./2026');
  assert.equal(server.formatarHoraSafe_(b), '14:05');
  assert.equal(calls, 9);
});


function inlineBootstrapServer(overrides = {}) {
  const calls = [];
  const server = agendaServer({
    ScriptApp: { getService: () => ({ getUrl: () => 'https://example.test/exec' }) },
    Utilities: { formatDate: () => '20260910' },
    Session: { getScriptTimeZone: () => 'America/Sao_Paulo' }
  });
  const referenceData = validAgendaReferenceData();
  const state = Object.assign({
    referenceData,
    generation: 'GEN',
    access: { ok: true, role: 'user' },
    enabled: true,
    window: { items: [{ rowIndex: 2, id: 'EVT-1', recordVersion: 'v1', editRecordVersion: 'e1' }], total: 1, truncated: false, outOfOrder: false }
  }, overrides);
  server.codexCacheGet_ = (key) => { calls.push('reference'); assert.match(key, /^AgendaBootstrapReferenceData:v3:/); return state.referenceData; };
  server.agendaWindowCacheGeneration_ = (create) => { assert.equal(create, false); return state.generation; };
  server.codexGetPageLoadAccess_ = (snapshot) => { snapshot.users = { 'a@example.test': {} }; return state.access; };
  server.agendaWindowedLoadingV2EnabledForAccess_ = () => state.enabled;
  server.getAgendaSheetForRead_ = () => { calls.push('sheet'); return { getLastRow: () => 10 }; };
  server.agendaWindowCacheKey_ = (lastRow, start, end, max) => {
    assert.equal(lastRow, 10);
    assert.equal(max, server.AGENDA_WINDOW_MAX_RECORDS_);
    return ['key', start, end].join(':');
  };
  server.agendaWindowCacheGet_ = (key) => { calls.push('window'); assert.match(key, /^key:\d{4}-\d{2}-\d{2}:\d{4}-\d{2}-\d{2}$/); return state.window; };
  server.codexGetUserOAuthStatus_ = () => ({ ok: true });
  server.codexGetTeamBirthdays_ = (users) => { assert.ok(users); return []; };
  // O bootstrap embutido nunca pode cair nas leituras de planilha da RPC.
  server.agendaGetReferenceData_ = () => { throw new Error('nao deve reconstruir referencias'); };
  server.agendaGetEventosPorPeriodo_ = () => { throw new Error('nao deve ler eventos'); };
  return { server, calls, state, referenceData };
}

test('doGet embute o bootstrap da Agenda somente com referencias e janela em cache', () => {
  const warm = inlineBootstrapServer();
  const meta = {};
  const out = warm.server.codexDoGetInlineBootstrap_('trace-inline-0001', meta);
  const range = warm.server.agendaInitialWindowRange_();
  assert.deepEqual(warm.calls, ['reference', 'sheet', 'window']);
  assert.equal(out.bootstrapTraceId, 'trace-inline-0001');
  assert.equal(out.access.ok, true);
  assert.equal(out.webAppUrl, 'https://example.test/exec');
  assert.deepEqual(Object.assign({}, out.features), { agendaWindowedLoadingV2: true });
  assert.equal(out.agendaBootstrap.referenceData, warm.referenceData);
  assert.equal(out.agendaBootstrap.events.length, 1);
  assert.deepEqual(Object.assign({}, out.agendaBootstrap.range), {
    start: range.start, endExclusive: range.endExclusive,
    loadedStart: range.start, loadedEndExclusive: range.endExclusive,
    total: 1, loaded: 1, outOfOrder: false
  });
  assert.match(out.agendaBootstrap.revision, /^agenda-bootstrap-v1-[0-9a-f]{8}$/);
  assert.equal(out.agendaBootstrap.complete, true);
  assert.equal(out.agendaBootstrap.truncated, false);
  assert.equal(out.agendaBootstrap.partialError, false);
  assert.equal(meta.cacheHit, true);
  assert.equal(meta.rowCount, 1);
  // Mesma revisao que a RPC produziria com esses dados.
  assert.equal(out.agendaBootstrap.revision,
    warm.server.agendaBootstrapRevision_(warm.referenceData, warm.state.window.items, range.start, range.endExclusive));

  // Sem referencias ou sem geracao de janelas, nem abre a planilha.
  const noReference = inlineBootstrapServer({ referenceData: null });
  assert.equal(noReference.server.codexDoGetInlineBootstrap_('trace-inline-0002', {}), null);
  assert.deepEqual(noReference.calls, ['reference']);
  const noGeneration = inlineBootstrapServer({ generation: null });
  assert.equal(noGeneration.server.codexDoGetInlineBootstrap_('trace-inline-0003', {}), null);
  assert.deepEqual(noGeneration.calls, ['reference']);

  // Janela ausente, truncada ou parcial, acesso negado, recurso desligado e
  // referencias invalidas mantem a abertura pela RPC.
  [
    { window: null },
    { window: { items: [], total: 0, truncated: true } },
    { window: { items: [{ id: 'A' }], total: 2, truncated: false } },
    { access: { ok: false } },
    { enabled: false },
    { referenceData: { participantes: [] } }
  ].forEach((override) => {
    const cold = inlineBootstrapServer(override);
    const coldMeta = {};
    assert.equal(cold.server.codexDoGetInlineBootstrap_('trace-inline-0004', coldMeta), null);
    assert.equal(coldMeta.cacheHit, false);
  });
  const bypass = inlineBootstrapServer();
  bypass.server.CODEX_CACHE_BYPASS_READS_ = true;
  assert.equal(bypass.server.codexDoGetInlineBootstrap_('trace-inline-0005', {}), null);
  assert.deepEqual(bypass.calls, []);
  const failing = inlineBootstrapServer();
  failing.server.getAgendaSheetForRead_ = () => { throw new Error('planilha indisponivel'); };
  assert.equal(failing.server.codexDoGetInlineBootstrap_('trace-inline-0006', {}), null);
});

test('doGet fornece inlineBootstrap ao template em todas as rotas do Index', () => {
  const templates = [];
  const output = { addMetaTag() { return this; }, setTitle() { return this; } };
  const server = agendaServer({
    HtmlService: {
      createTemplateFromFile() {
        const template = { evaluate: () => output };
        templates.push(template);
        return template;
      }
    }
  });
  server.codexAuthorizeWebAppRequestSafe_ = () => ({ ok: true });
  server.codexEstoqueCongelado_ = () => false;
  const inline = { marker: true };
  let enabled = true;
  server.agendaWindowedLoadingV2EnabledForAccess_ = () => enabled;
  server.codexDoGetInlineBootstrap_ = () => inline;

  server.doGet({ parameter: {} });
  assert.equal(templates[0].agendaCanaryShell, true);
  assert.equal(templates[0].inlineBootstrap, inline);
  // Outras paginas e a carga por janela desligada nao recebem dados embutidos.
  server.doGet({ parameter: { pagina: 'participantes' } });
  assert.equal(templates[1].inlineBootstrap, null);
  enabled = false;
  server.doGet({ parameter: {} });
  assert.equal(templates[2].inlineBootstrap, null);
  server.doGet({ parameter: { page: 'dashboard' } });
  assert.equal(templates[3].inlineBootstrap, null);
  server.doGet({ parameter: { page: 'estoque' } });
  assert.equal(templates[4].inlineBootstrap, null);

  const index = readProjectFile('Index.html');
  assert.match(index, /window\.INDEX_INLINE_BOOTSTRAP = JSON\.parse\(<\?= codexJsonForScript_\(inlineBootstrap \|\| null\) \?>\);/);
});

test('cliente usa o bootstrap embutido somente para a Agenda e com o mesmo periodo', () => {
  const core = readProjectFile('IndexCoreScripts.html');
  const context = vm.createContext({
    Array, Date,
    window: { INDEX_INITIAL_PAGE: 'agenda' },
    isEmbeddedModuleEnabled: () => false
  });
  vm.runInContext(`function appInlineBootstrapUsavel_(data, request) {${functionBody(core, 'appInlineBootstrapUsavel_')}}`, context);
  vm.runInContext(`function appInitialBootstrapRequest_() {${functionBody(core, 'appInitialBootstrapRequest_')}}`, context);
  const request = context.appInitialBootstrapRequest_();
  const data = (overrides = {}) => Object.assign({
    access: { ok: true },
    agendaBootstrap: {
      complete: true, events: [],
      range: { start: request.agendaRange.start, endExclusive: request.agendaRange.endExclusive }
    }
  }, overrides);

  assert.equal(context.appInlineBootstrapUsavel_(data(), request), true);
  assert.equal(context.appInlineBootstrapUsavel_(null, request), false);
  assert.equal(context.appInlineBootstrapUsavel_(data({ access: { ok: false } }), request), false);
  assert.equal(context.appInlineBootstrapUsavel_(data(), { page: 'participantes' }), false);
  assert.equal(context.appInlineBootstrapUsavel_(data({ agendaBootstrap: null }), request), false);
  assert.equal(context.appInlineBootstrapUsavel_(data({
    agendaBootstrap: { complete: true, events: [], range: { start: '2000-01-03', endExclusive: '2000-01-24' } }
  }), request), false);
  assert.equal(context.appInlineBootstrapUsavel_(data({
    agendaBootstrap: { complete: false, events: [], range: request.agendaRange }
  }), request), false);

  // O servidor calcula a mesma janela que o navegador pede no mesmo fuso.
  const serverRange = agendaServer().agendaInitialWindowRange_();
  assert.deepEqual(Object.assign({}, serverRange), Object.assign({}, request.agendaRange));

  const start = functionBody(core, 'startCodexAppOnce');
  assert.ok(start.indexOf('abrirShellInicialAgendaCanario_()') < start.indexOf('appInlineBootstrapUsavel_(inlineBootstrap, bootstrapRequest)'));
  assert.ok(start.indexOf('appInlineBootstrapUsavel_(inlineBootstrap, bootstrapRequest)') < start.indexOf('.getAppBootstrapData(bootstrapRequest)'));
  assert.match(start, /window\.INDEX_INLINE_BOOTSTRAP = null;/);
  assert.match(start, /window\.setTimeout\(function\(\) \{\s*window\.APP_BOOTSTRAP_PENDING = false;/);
});
