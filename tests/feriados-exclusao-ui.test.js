'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readProjectFile } = require('./helpers/load-app-script');

function extractFunction(source, name) {
  const start = source.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name + ' nao encontrado');
  let depth = 0;
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error('Fim de ' + name + ' nao encontrado');
}

function setup() {
  const source = readProjectFile('IndexCoreScripts.html');
  const el = () => ({ disabled: false, innerHTML: 'Excluir', textContent: '', onclick: null, classList: { add() {}, remove() {} } });
  const nodes = { confirmFeriadoNome: el(), btnConfirmExcluirFeriado: el(), confirmFeriado: el() };
  const cancel = el();
  const calls = { server: [], render: [], closed: 0, reload: 0, errors: 0 };
  const context = {
    _feriados: [{ id: 'F1', nome: 'Sexta-Feira Santa', dataIso: '2027-03-26' }, { id: 'F2', nome: 'Natal', dataIso: '2027-12-25' }],
    document: {
      getElementById: (id) => nodes[id],
      querySelector: (sel) => (sel === '#confirmFeriado .confirm-actions .btn-txt' ? cancel : null)
    },
    feriadoDataBr_: (iso) => iso,
    appServerRun: (opts) => calls.server.push(opts),
    fecharOverlay: () => { calls.closed++; },
    renderFeriados: (lista) => calls.render.push(lista.map((item) => item.id)),
    getCadastrosBootstrapCached: () => { calls.reload++; },
    appErrorMessage: (e) => String(e),
    snack: () => {},
    snackErro: () => { calls.errors++; }
  };
  vm.createContext(context);
  vm.runInContext(extractFunction(source, 'confirmarExcluirFeriado') + '\n' + extractFunction(source, 'feriadoExclusaoOcupada_'), context);
  return { context, nodes, cancel, calls };
}

test('excluir feriado mostra andamento, bloqueia clique duplo e tira a linha na hora', () => {
  const { context, nodes, cancel, calls } = setup();
  context.confirmarExcluirFeriado('F1');
  const btn = nodes.btnConfirmExcluirFeriado;
  btn.onclick();
  assert.equal(btn.disabled, true);
  assert.equal(cancel.disabled, true);
  assert.match(btn.innerHTML, /Excluindo/);
  btn.onclick();
  assert.equal(calls.server.length, 1, 'clique duplo nao repete a RPC');

  calls.server[0].onSuccess('ok');
  assert.equal(btn.disabled, false);
  assert.equal(cancel.disabled, false);
  assert.equal(btn.innerHTML, 'Excluir');
  assert.equal(calls.closed, 1);
  assert.deepEqual(calls.render[0], ['F2']);
  assert.equal(calls.reload, 1);
});

test('falha na exclusao de feriado libera os botoes e mantem a confirmacao aberta', () => {
  const { context, nodes, cancel, calls } = setup();
  context.confirmarExcluirFeriado('F1');
  nodes.btnConfirmExcluirFeriado.onclick();
  calls.server[0].onFailure(new Error('falhou'));
  assert.equal(nodes.btnConfirmExcluirFeriado.disabled, false);
  assert.equal(cancel.disabled, false);
  assert.equal(calls.closed, 0);
  assert.equal(calls.render.length, 0);
  assert.equal(calls.errors, 1);
});
