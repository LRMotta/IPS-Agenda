'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { fixture } = require('./helpers/agenda-merge-fixture');
const { readProjectFile } = require('./helpers/load-app-script');

const PROJETOS = [
  { id: 'P1', nome: 'Estudo A', codigo: 'A-01' },
  { id: 'P2', nome: 'Estudo B', codigo: 'B-02' },
  { id: 'P3', nome: 'Estudo C', codigo: 'C-03' }
];

function setup() {
  const f = fixture();
  f.c.codexLogPerformance_ = () => {};
  f.c.agendaEmailEnabled_ = () => false;
  f.c.agendaInfoParticipanteParaSalvar_ = () => null;
  f.c.getProjetoOptions_ = () => PROJETOS.slice();
  return f;
}

function monitoria(extra) {
  return Object.assign({
    tipo: 'Monitoria', data: '2027-03-10', dataFim: '2027-03-11', hora: '09:00', status: 'Agendado',
    projeto: 'Estudo A', monitorName: 'Monitor X', salaMonitoria: 'Sala 1',
    courier1: {}, courier2: {}, courier3: {}, backup: {}
  }, extra || {});
}

function linhasMonitoria(c, sheet) {
  const i = c.AGENDA_CFG.idx;
  return sheet.rows.slice(1).filter((row) => row[i.tipo] === 'Monitoria').map((row) => ({
    projeto: row[i.projeto], monitor: row[i.monitorName], sala: row[i.salaMonitoria]
  }));
}

for (const method of ['salvarNovoEventoCompleto', 'salvarNovoEventoComFeriado']) {
  test(method + ' grava um período de monitoria por estudo adicional', () => {
    const { c, sheet } = setup();
    const result = c[method](monitoria({ projetosAdicionais: ['estudo b', 'Estudo C', 'Estudo A', 'Estudo C', ''] }));
    assert.equal(result.ok, true, result.erro);
    assert.deepEqual(Array.from(result.projetos), ['Estudo A', 'Estudo B', 'Estudo C']);
    assert.equal(result.dias, 2);
    assert.equal(result.count, 6);
    const linhas = linhasMonitoria(c, sheet);
    assert.equal(linhas.length, 6);
    for (const projeto of ['Estudo A', 'Estudo B', 'Estudo C']) {
      assert.equal(linhas.filter((l) => l.projeto === projeto).length, 2, projeto);
    }
    assert.ok(linhas.every((l) => l.monitor === 'Monitor X' && l.sala === 'Sala 1'));
  });

  test(method + ' rejeita estudo adicional fora do cadastro antes de escrever', () => {
    const { c, sheet } = setup();
    const before = JSON.stringify(sheet.rows);
    const result = c[method](monitoria({ projetosAdicionais: ['Estudo B', 'Estudo Inexistente'] }));
    assert.match(String(result.erro || ''), /Estudo adicional não encontrado.*Estudo Inexistente/);
    assert.equal(JSON.stringify(sheet.rows), before);
  });

  test(method + ' sem estudos adicionais mantém a monitoria de um estudo', () => {
    const { c, sheet } = setup();
    const result = c[method](monitoria({ projetosAdicionais: [] }));
    assert.equal(result.ok, true, result.erro);
    assert.deepEqual(Array.from(result.projetos), ['Estudo A']);
    assert.equal(linhasMonitoria(c, sheet).length, 2);
  });
}

test('estudos adicionais são ignorados fora da monitoria', () => {
  const { c } = setup();
  assert.deepEqual(Array.from(c.agendaMonitoriaProjetosDoLote_({ projeto: 'Estudo A', projetosAdicionais: ['Estudo B'] }, false)), ['Estudo A']);
  assert.match(c.agendaMonitoriaProjetosDoLote_({ projeto: 'Estudo A', projetosAdicionais: 'Estudo B' }, true).erro, /inválida/);
  const muitos = Array.from({ length: 10 }, (_, n) => 'Estudo ' + n);
  assert.match(c.agendaMonitoriaProjetosDoLote_({ projeto: 'Estudo A', projetosAdicionais: muitos }, true).erro, /no máximo 10/);
});

function functionBody(source, name) {
  const start = source.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, name);
  let depth = 0;
  const open = source.indexOf('{', start);
  for (let k = open; k < source.length; k++) {
    if (source[k] === '{') depth++;
    else if (source[k] === '}' && --depth === 0) return source.slice(open + 1, k);
  }
  throw new Error('fim não encontrado: ' + name);
}

test('formulário sugere só estudos vinculados a todos os monitores escolhidos', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const elements = {
    agProjeto: { value: 'Estudo A', options: PROJETOS.map((p) => ({ value: p.nome, textContent: p.nome + ' — ' + p.codigo })) },
    agMonitor1: { value: 'Monitor X' },
    agMonitor2: { value: '' }
  };
  const context = vm.createContext({
    document: { getElementById: (id) => elements[id] || null },
    normAgenda: (v) => String(v || '').trim().toLowerCase(),
    _agendaDados: { monitores: [
      { nome: 'Monitor X', projetos: ['Estudo A', 'Estudo B', 'Estudo C', 'Estudo fora do cadastro'] },
      { nome: 'Monitor Y', projetos: ['Estudo A', 'Estudo C'] }
    ] },
    _agendaAdicionarEstudoOrigemProjeto: ''
  });
  vm.runInContext('function agendaMonitorProjetos(m) {' + functionBody(client, 'agendaMonitorProjetos') + '}', context);
  vm.runInContext('function agendaEstudosExtrasDisponiveis_() {' + functionBody(client, 'agendaEstudosExtrasDisponiveis_') + '}', context);
  assert.deepEqual(Array.from(context.agendaEstudosExtrasDisponiveis_(), (p) => p.value), ['Estudo B', 'Estudo C']);
  elements.agMonitor2.value = 'Monitor Y';
  assert.deepEqual(Array.from(context.agendaEstudosExtrasDisponiveis_(), (p) => p.value), ['Estudo C']);
  elements.agMonitor2.value = '';
  context._agendaAdicionarEstudoOrigemProjeto = 'Estudo B';
  assert.deepEqual(Array.from(context.agendaEstudosExtrasDisponiveis_(), (p) => p.value), ['Estudo C']);
});

test('menu da monitoria oferece Adicionar estudo e o envio leva os estudos marcados', () => {
  const client = readProjectFile('IndexAgendaScripts.html');
  const menu = functionBody(client, 'agendaActionMenuHtml_');
  assert.match(menu, /label: 'Adicionar estudo', action: 'abrirAgendaAdicionarEstudo\(/);
  assert.match(menu, /!past && AgendaRules\.isMonitoring\(r\) && !AgendaRules\.isCancelled\(r\)/);
  assert.match(functionBody(client, 'coletarAgendaEvento'), /projetosAdicionais: agendaEstudosExtrasParaSalvar_\(\)/);
  assert.match(functionBody(client, 'agendaEstudosExtrasAplicaveis_'), /if \(_agendaEditId\) return false/);
  assert.match(functionBody(client, 'limparAgendaForm'), /_agendaEstudosExtras = \[\]/);
  const html = readProjectFile('IndexContentAfterDashboard.html');
  assert.match(html, /id="agEstudosExtrasWrap"/);
});
