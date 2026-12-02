'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readProjectFile } = require('./helpers/load-app-script');

test('couriers usam lista expansivel e mantem acoes acessiveis', () => {
  const content = readProjectFile('IndexContentAfterDashboard.html');
  const client = readProjectFile('IndexCoreScripts.html');
  const styles = readProjectFile('IndexStyles.html');

  assert.match(content, /class="courier-list" id="bodyCouriers" aria-live="polite"/);
  assert.match(client, /return '<details class="courier-item">'/);
  assert.match(client, /data-record-action="edit"/);
  assert.match(client, /data-record-action="delete"/);
  assert.match(styles, /\.courier-item > summary/);
});

test('modal de courier segue as seções e ações padrão dos cadastros', () => {
  const html = readProjectFile('IndexExtraModals.html');
  const modal = html.slice(html.indexOf('<!-- MODAL COURIER -->'), html.indexOf('<!-- RECIBO DE RESSARCIMENTO -->'));
  const styles = readProjectFile('IndexStyles.html');

  // Mesmo desenho de Lab Central e Prestador: seções fixas com rótulo azul, selects com a seta do app e dicas discretas.
  assert.doesNotMatch(modal, /<details|courier-form-panel/);
  for (const titulo of ['Identificação', 'Empresas de remessa express', 'E-mails do pedido de coleta', 'Caixas especiais',
    'Confirmação do agendamento', 'Cobrança de confirmação', 'Regras operacionais de gelo', 'Declaração de transporte']) {
    assert.match(modal, new RegExp('<div class="section-label">[^<]*<span[^>]*>[a-z0-9_]+</span> ' + titulo + '</div>'));
  }
  assert.equal((modal.match(/<select /g) || []).length, (modal.match(/<select [^>]*class="f-input f-select"/g) || []).length);
  assert.doesNotMatch(modal, /class="field-hint"|ag-tb-btn|Fax\(1\)/);
  assert.match(modal, /id="courierCaixasList"/);
  assert.match(modal, /onclick="adicionarCourierCaixa\(\)"/);
  assert.match(modal, /> SALVAR CADASTRO<\/button>/);
  assert.match(modal, /class="courier-modal-actions extra-modal-actions"/);
  assert.match(modal, /onclick="fecharOverlay\('modalCourier'\)">Cancelar/);
  assert.match(modal, /id="btnSalvarCourier"/);
  assert.match(modal, /class="field-help courier-reminder-guidance full"/);
  assert.doesNotMatch(modal, /courierLembreteHoras|Enviar após \(horas úteis/);
  assert.match(modal, /Enviar no dia útil anterior às/);
  assert.match(modal, /horário informado é o único gatilho/);
  assert.match(modal, /e seus anexos/);
  assert.match(modal, /class="btn-new" onclick="configurarMonitorLembretesCourierFront\(true\)"/);
  assert.match(modal, /class="btn-txt" onclick="configurarMonitorLembretesCourierFront\(false\)"/);
  assert.match(styles, /\.courier-modal-actions \.btn-save/);
  assert.match(styles, /\.courier-reminder-guidance/);
  assert.match(styles, /\.courier-reminder-actions \.btn-new/);
  assert.match(styles, /\.courier-caixa \{/);
});
