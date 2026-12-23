'use strict';

const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');
const { decodeHtml, removeAppsScriptTemplates } = require('../tools/validate-syntax');
const { projectRoot, readProjectFile } = require('./helpers/load-app-script');

const BUILTIN_CALLS = new Set([
  'Array', 'Boolean', 'Date', 'Number', 'Object', 'Promise', 'RegExp', 'String',
  'alert', 'clearInterval', 'clearTimeout', 'confirm', 'decodeURIComponent',
  'encodeURIComponent', 'function', 'if', 'isFinite', 'isNaN', 'open', 'parseFloat', 'parseInt',
  'requestAnimationFrame', 'setInterval', 'setTimeout'
]);

function htmlSources() {
  return fs.readdirSync(projectRoot)
    .filter((fileName) => fileName.endsWith('.html'))
    .map((fileName) => ({ fileName, source: readProjectFile(fileName) }));
}

function clientFunctionNames(files) {
  const names = new Set();
  files.forEach(({ source }) => {
    const clean = removeAppsScriptTemplates(source);
    for (const match of clean.matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/g)) names.add(match[1]);
    for (const match of clean.matchAll(/\b(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*function\b/g)) names.add(match[1]);
    for (const match of clean.matchAll(/\bwindow\.([A-Za-z_$][\w$]*)\s*=/g)) names.add(match[1]);
  });
  return names;
}

function publicServerFunctionNames() {
  const names = new Set();
  fs.readdirSync(projectRoot).filter((fileName) => fileName.endsWith('.gs')).forEach((fileName) => {
    for (const match of readProjectFile(fileName).matchAll(/^function\s+([A-Za-z_$][\w$]*)\s*\(/gm)) {
      if (!match[1].endsWith('_')) names.add(match[1]);
    }
  });
  return names;
}

function chainMethods(source, startIndex) {
  const methods = [];
  let index = startIndex;
  const skipSpace = () => { while (/\s/.test(source[index] || '')) index += 1; };
  skipSpace();
  while (source[index] === '.') {
    index += 1;
    const nameMatch = source.slice(index).match(/^([A-Za-z_$][\w$]*)/);
    if (!nameMatch) break;
    const name = nameMatch[1];
    index += name.length;
    skipSpace();
    if (source[index] !== '(') break;
    let depth = 0;
    let quote = '';
    for (; index < source.length; index += 1) {
      const char = source[index];
      const next = source[index + 1];
      if (quote) {
        if (char === '\\') index += 1;
        else if (char === quote) quote = '';
        continue;
      }
      if (char === '"' || char === "'" || char === '`') {
        quote = char;
        continue;
      }
      if (char === '/' && next === '/') {
        index = source.indexOf('\n', index + 2);
        if (index < 0) return methods;
        continue;
      }
      if (char === '/' && next === '*') {
        index = source.indexOf('*/', index + 2);
        if (index < 0) return methods;
        index += 1;
        continue;
      }
      if (char === '(') depth += 1;
      if (char === ')') {
        depth -= 1;
        if (depth === 0) {
          index += 1;
          break;
        }
      }
    }
    methods.push(name);
    skipSpace();
  }
  return methods;
}

function referencedRpcNames(files) {
  const names = new Set();
  files.forEach(({ source }) => {
    for (const match of source.matchAll(/\bserverCall\s*\(\s*(['"])([A-Za-z_$][\w$]*)\1/g)) names.add(match[2]);
    for (const match of source.matchAll(/\bmethod\s*:\s*(['"])([A-Za-z_$][\w$]*)\1/g)) names.add(match[2]);
    for (const match of source.matchAll(/google\.script\.run/g)) {
      chainMethods(source, match.index + match[0].length).forEach((name) => {
        if (!name.startsWith('with')) names.add(name);
      });
    }
  });
  return names;
}

test('manipuladores inline dos botoes chamam funcoes cliente existentes', () => {
  const files = htmlSources();
  const defined = clientFunctionNames(files);
  const unresolved = [];
  const handlerPattern = /\s(on[a-z][\w:-]*)\s*=\s*(["'])([\s\S]*?)\2/gi;

  files.forEach(({ fileName, source }) => {
    for (const handler of source.matchAll(handlerPattern)) {
      const code = removeAppsScriptTemplates(decodeHtml(handler[3]));
      for (const call of code.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)\s*\(/g)) {
        const name = call[1];
        if (!BUILTIN_CALLS.has(name) && !defined.has(name)) unresolved.push(`${fileName}:${handler[1]} -> ${name}`);
      }
    }
  });

  assert.deepEqual(unresolved, []);
});

test('seletores de arquivo usam o componente do app, sem o botao nativo do navegador', () => {
  const inputs = [];
  htmlSources().forEach(({ fileName, source }) => {
    for (const match of source.matchAll(/<input\b[^>]*\btype=["']file["'][^>]*>/gi)) inputs.push({ fileName, tag: match[0], source });
  });
  assert.ok(inputs.length > 0);
  inputs.forEach(({ fileName, tag, source }) => {
    const id = (tag.match(/\bid="([^"]+)"/) || [])[1];
    assert.ok(id, fileName + ': input de arquivo sem id');
    assert.match(tag, /\bclass="file-picker-input"/, fileName + ' #' + id + ' precisa da classe file-picker-input');
    assert.ok(source.includes('class="file-picker-btn" for="' + id + '"'), fileName + ' #' + id + ' precisa do botao do app');
    assert.ok(source.includes('id="' + id + 'Nome"'), fileName + ' #' + id + ' precisa exibir o nome do arquivo');
  });
});

test('RPCs referenciadas pela interface continuam publicas no servidor', () => {
  const rpcNames = referencedRpcNames(htmlSources());
  const publicFunctions = publicServerFunctionNames();
  const missing = Array.from(rpcNames).filter((name) => !publicFunctions.has(name)).sort();
  assert.deepEqual(missing, []);
  assert.ok(rpcNames.size >= 40, `poucas RPCs detectadas: ${rpcNames.size}`);
});

test('nomes privatizados nao permanecem referenciados pela interface', () => {
  const html = htmlSources().map(({ source }) => source).join('\n');
  const internalNames = [
    'performContentDeletion', 'criarRascunhoEmail', 'criarRascunhoTransporte',
    'atualizarAbasDependentesDeclaracao', 'atualizarOcasaProformaTipoAmostra',
    'manageSheetVisibilityUnified', 'aplicarLogicaCancelamento',
    'enviarEmailAgendamento', 'enviarEmailCancelamento', 'enviarEmailReagendamento',
    'gerarHtmlCouriers', 'gerarListaDestinatarios',
    'verificarNotificacoes', 'rastrearEMoverFoco', 'calcularTotalTubos', 'calcularExpressaoLinha'
  ];

  internalNames.forEach((name) => {
    assert.doesNotMatch(html, new RegExp(`\\b${name}_?\\s*\\(`), name);
  });
});

test('recebimentos e movimentações da Farmácia mantêm RPCs públicas usadas pelo cliente', () => {
  const publicFunctions = publicServerFunctionNames();
  const source = readProjectFile('IndexFarmaciaScripts.html');
  for (const name of ['registrarRecebimentoFarmacia', 'registrarMovimentacaoFarmacia']) {
    assert.ok(publicFunctions.has(name), name);
    assert.ok(source.includes('runner.' + name + '(payload)'), name);
  }
});

test('Farmácia: o Painel só chama uma RPC pública de leitura e suas auxiliares são privadas', () => {
  const publicFunctions = publicServerFunctionNames();
  const rpcNames = referencedRpcNames([{ fileName: 'IndexFarmaciaPainel.html', source: readProjectFile('IndexFarmaciaPainel.html') }]);
  assert.deepEqual([...rpcNames], ['getFarmaciaPainel']);
  assert.deepEqual([...publicFunctions].filter((name) => /farmaciaPainel/i.test(name)), ['getFarmaciaPainel']);
  assert.ok(readProjectFile('Index.html').includes("include('IndexFarmaciaPainel')"));
});

test('Farmácia: a previsão lê e grava por RPCs públicas próprias e as auxiliares são privadas', () => {
  const publicFunctions = publicServerFunctionNames();
  const rpcNames = referencedRpcNames([{ fileName: 'IndexFarmaciaPrevisao.html', source: readProjectFile('IndexFarmaciaPrevisao.html') }]);
  assert.deepEqual([...rpcNames].sort(), ['getFarmaciaParticipantes', 'getFarmaciaPrevisao', 'salvarPrevisaoFarmacia']);
  for (const name of rpcNames) assert.ok(publicFunctions.has(name), name);
  assert.deepEqual([...publicFunctions].filter((name) => /forecast/i.test(name)), []);
  assert.ok(readProjectFile('Index.html').includes("include('IndexFarmaciaPrevisao')"));
});

test('Farmácia: a gravação do protocolo e a leitura dos contatos são públicas e as auxiliares são privadas', () => {
  const publicFunctions = publicServerFunctionNames();
  const rpcNames = referencedRpcNames([{ fileName: 'IndexFarmaciaPreparo.html', source: readProjectFile('IndexFarmaciaPreparo.html') }]);
  assert.deepEqual([...rpcNames].sort(), ['getFarmaciaContatosEstudo', 'salvarProtocoloPreparoFarmacia']);
  for (const name of rpcNames) assert.ok(publicFunctions.has(name), name);
  assert.deepEqual([...publicFunctions].filter((name) => /^farmacia.*Prep/.test(name)), []);
});

test('Regulatório: RPCs das atas de SUSAR são públicas e chamadas pelo módulo', () => {
  const publicFunctions = publicServerFunctionNames();
  const rpcNames = referencedRpcNames([{ fileName: 'IndexRegulatorioScripts.html', source: readProjectFile('IndexRegulatorioScripts.html') }]);
  for (const name of ['salvarRegulatorioSusar', 'excluirRegulatorioSusar']) {
    assert.ok(publicFunctions.has(name), name + ' não é pública');
    assert.ok(rpcNames.has(name), name + ' não é chamada pelo módulo');
  }
});

test('Regulatório: RPCs de Currículos e GCP são públicas, chamadas pelo módulo e privadas as auxiliares', () => {
  const publicFunctions = publicServerFunctionNames();
  const rpcNames = referencedRpcNames([{ fileName: 'IndexRegulatorioScripts.html', source: readProjectFile('IndexRegulatorioScripts.html') }]);
  for (const name of ['salvarRegulatorioProfissional']) {
    assert.ok(publicFunctions.has(name), name + ' não é pública');
    assert.ok(rpcNames.has(name), name + ' não é chamada pelo módulo');
  }
  for (const name of ['regResumoMedicos_', 'regMedicosBootstrap_', 'regGravarMedicos_']) assert.equal(publicFunctions.has(name), false, name);
  // Cadastro | Médicos abre o controle pelo Regulatório, que fica no mesmo app.
  assert.match(readProjectFile('IndexCoreScripts.html'), /regAbrirMedicoNoRegulatorio\(item\.id\)/);
  assert.match(readProjectFile('IndexRegulatorioScripts.html'), /function regAbrirMedicoNoRegulatorio\(medicoId\)/);
});

test('Dashboard: cada aba tem RPC pública própria, autorizada e medida no servidor', () => {
  const rpcNames = referencedRpcNames([{ fileName: 'IndexDashboard.html', source: readProjectFile('IndexDashboard.html') }]);
  const publicFunctions = publicServerFunctionNames();
  const webapp = readProjectFile('WebApp.gs');
  const corpo = (nome) => webapp.slice(webapp.indexOf('function ' + nome + '('), webapp.indexOf('\n}\n', webapp.indexOf('function ' + nome + '(')));
  assert.match(corpo('getDashboardData'), /codexAssertCanRead_\(\)/);
  assert.match(corpo('getDashboardData'), /codexMeasureReadPerformance_\('getDashboardData'/);
  assert.match(corpo('dashboardSecaoRpc_'), /measure\('access', function\(\) \{ codexAssertCanRead_\(leitura\); \}\)/);
  // O Regulatório usa a mesma leitura de Users da autorização (equipe desativada no app), sem reler a aba.
  assert.match(corpo('getDashboardRegulatorioData'), /getRegulatorioDashboardResumo_\(leitura\.users\)/);
  assert.match(corpo('dashboardSecaoRpc_'), /codexMeasureReadPerformance_\(operation, 'total'/);
  for (const name of ['getDashboardData', 'getDashboardAgendaData', 'getDashboardTransportesData', 'getDashboardRegulatorioData', 'getDashboardEstoqueData']) {
    assert.ok(rpcNames.has(name), 'interface não chama ' + name);
    assert.ok(publicFunctions.has(name), name + ' não é pública');
    if (name !== 'getDashboardData') assert.ok(corpo(name).includes("dashboardSecaoRpc_('" + name + "'"), name);
  }
  // A abertura (aba inicial) não lê Agenda, Estoque nem Regulatório.
  assert.doesNotMatch(corpo('getDashboardData'), /getAgendaDashboardResumo_|getEstoqueDashboardResumo_|getRegulatorioDashboardResumo_|getTransportesDashboardResumo_/);
  // Agenda e Transportes têm resumos separados: a Agenda não lê o cadastro de laboratórios nem agrega destinos.
  assert.ok(corpo('getDashboardTransportesData').includes('getTransportesDashboardResumo_()'));
  assert.doesNotMatch(corpo('getDashboardAgendaData'), /getTransportesDashboardResumo_/);
  assert.doesNotMatch(corpo('getAgendaDashboardResumo_'), /LabCentral|dashboardLerLaboratoriosDestino_|transportLabs/);
});
