'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { runFiles } = require('./helpers/load-app-script');

// 30/11: o monitor de courier segurou o lock do documento por mais de 70 s e o cadastro de
// produto da Farmácia falhou esperando por ele. A Farmácia grava só nas próprias abas e usa
// o lock de script, que é outro lock quando o script está vinculado à planilha.
function fakeLock(name, state) {
  return {
    tryLock() {
      if (state[name].busy || state[name].held) return false;
      state[name].held = true;
      state[name].acquired++;
      return true;
    },
    releaseLock() { state[name].held = false; }
  };
}

function setup({ bound = true } = {}) {
  const state = { document: { busy: false, held: false, acquired: 0 }, script: { busy: false, held: false, acquired: 0 } };
  const documentLock = fakeLock('document', state);
  const scriptLock = fakeLock('script', state);
  const server = runFiles(['WebApp.gs'], {
    LockService: { getDocumentLock: () => (bound ? documentLock : null), getScriptLock: () => scriptLock }
  });
  return { server, state };
}

test('gravação da Farmácia não espera o lock do documento ocupado por outro módulo', () => {
  const { server, state } = setup();
  state.document.busy = true;
  let profundidadeDocumento = null;
  const result = server.codexWithDocumentLock_('farmacia-PRODUCT', () => {
    profundidadeDocumento = server.CODEX_DOCUMENT_LOCK_REENTRANT_DEPTH_;
    return 'ok';
  }, { lockScope: 'farmacia' });
  assert.equal(result, 'ok');
  assert.equal(state.script.acquired, 1);
  assert.equal(state.script.held, false, 'libera o lock da Farmácia');
  assert.equal(state.document.acquired, 0);
  // Os caches da Agenda condicionados ao lock do documento não valem dentro da Farmácia.
  assert.equal(profundidadeDocumento, 0);
});

test('duas gravações da Farmácia continuam exclusivas entre si', () => {
  const { server, state } = setup();
  state.script.busy = true;
  let error = null;
  try {
    server.codexWithDocumentLock_('farmacia-PRODUCT', () => assert.fail('não deveria gravar'), { lockScope: 'farmacia' });
  } catch (e) { error = e; }
  assert.ok(error);
  assert.equal(server.codexIsDocumentLockBusyError_(error), true, 'mesma mensagem tratada pelo cliente');
});

test('demais módulos seguem no lock do documento, sem disputar com a Farmácia', () => {
  const { server, state } = setup();
  state.script.busy = true;
  assert.equal(server.codexWithDocumentLock_('transporteMonitorarEnviosPorEmail', () => 'ok'), 'ok');
  assert.equal(state.document.acquired, 1);
  assert.equal(state.script.acquired, 0);
});

test('sem lock de documento, a Farmácia volta ao lock global', () => {
  const { server, state } = setup({ bound: false });
  let profundidadeDocumento = null;
  server.codexWithDocumentLock_('farmacia-PRODUCT', () => { profundidadeDocumento = server.CODEX_DOCUMENT_LOCK_REENTRANT_DEPTH_; }, { lockScope: 'farmacia' });
  assert.equal(state.script.acquired, 1);
  assert.equal(profundidadeDocumento, 1, 'o lock de script é o global nesse caso');
});

test('toda gravação sob lock nos arquivos da Farmácia declara o escopo próprio', () => {
  const root = path.join(__dirname, '..');
  const files = fs.readdirSync(root).filter(file => /^Farmacia.*\.gs$/.test(file));
  let total = 0;
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    const calls = source.split('codexWithDocumentLock_(').length - 1;
    const scoped = (source.match(/lockScope: 'farmacia'/g) || []).length;
    assert.equal(scoped, calls, file + ': chamada sem lockScope farmacia');
    total += calls;
  }
  assert.equal(total, 14); // 11ª: salvarProtocoloPreparoFarmacia (FarmaciaPreparo.gs, 21/12/2026); 12ª: registrarContagemFarmacia (FarmaciaContagem.gs, 22/12/2026); 13ª: registrarCertificadoMemorandoFarmacia (FarmaciaMemorando.gs, 22/12/2026); 14ª: salvarPrevisaoFarmacia (FarmaciaPrevisao.gs, 23/12/2026)
});
