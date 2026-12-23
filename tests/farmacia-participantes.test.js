'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readProjectFile } = require('./helpers/load-app-script');

// Aba Participantes: script do ciclo inteiro, com as dependências de outros arquivos simuladas.
function cliente(data, studyId = 'P1') {
  const fonte = readProjectFile('IndexFarmaciaCiclo.html');
  const quantidade = (n, unit) => n + ' ' + unit + (n > 0 && n < 2 ? '' : 's');
  const ctx = vm.createContext({
    esc: (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';'),
    FARMACIA_STOCK: { studyId, restricted: false, data },
    farmaciaStockDate: (d) => String(d).split('-').reverse().join('/'),
    farmaciaStockNumber: (n) => String(n),
    farmaciaStockQuantity: quantidade,
    farmaciaUnitName: (n, unit) => quantidade(n, unit).slice(String(n).length).trim(),
    farmaciaLotLabel: (lot) => lot || 'Sem lote',
    farmaciaTable: (headers, rows) => '<table><tbody>' + rows + '</tbody></table>',
    farmaciaDocumentButton: (id, lot, label) => '<button data-document-id="' + id + '">' + (label || 'Imprimir registro') + '</button>',
    farmaciaDocumentGuideNumber: (id) => String(id).slice(0, 8).toUpperCase(),
    farmaciaDocumentPerson: (email) => email,
    Intl
  });
  vm.runInContext(fonte.slice(fonte.indexOf('<script>') + 8, fonte.lastIndexOf('</script>')), ctx);
  ctx.farmaciaCycleToday = () => '2026-12-21';
  return ctx;
}

const evento = (id, data, extra = {}) => ({ id, type: 'LIFECYCLE', author: 'farm@example.invalid', registeredAt: data.occurredOn + 'T12:00:00.000Z', data: { positionId: 'IN1', ...data }, ...extra });
const dispensa = (id, participantId, label, data) => evento(id, { action: 'dispense', participantId, participantLabel: label, quantity: 30, ...data });

function dados(movements) {
  return {
    configured: true, farmaciaAccess: 'manage', movements,
    products: [{ id: 'PR1', name: 'Medicamento fictício', unit: 'comprimido', category: 'medicine' }, { id: 'PR2', name: 'Infusão fictícia', unit: 'frasco', category: 'medicine' },
      { id: 'PR3', name: 'Diário fictício', unit: 'unidade', category: 'material', materialUse: 'participant' }],
    positions: [{ id: 'IN1', productId: 'PR1', lot: 'L-1', kit: 'K-1' }, { id: 'IN2', productId: 'PR2', lot: 'L-2', kit: '' }, { id: 'IN3', productId: 'PR3', lot: '', kit: '' }]
  };
}
const base = () => dados([
  dispensa('FLC-1', 'CAD-1', 'DEMO-001', { occurredOn: '2026-10-01', visit: 'C1D1', validThrough: '2026-10-28', guideId: 'guia0001-xyz' }),
  dispensa('FLC-2', 'CAD-1', 'DEMO-001', { positionId: 'IN2', quantity: 2, occurredOn: '2026-10-01', visit: 'C1D1', validThrough: '2026-10-28', guideId: 'guia0001-xyz' }),
  dispensa('FLC-3', 'CAD-2', 'DEMO-002', { occurredOn: '2026-11-05' }),
  evento('FLC-4', { action: 'return', dispenseId: 'FLC-1', quantity: 10, occurredOn: '2026-10-28', location: 'Área segregada' }, { adherenceResult: { percent: 71.4 } }),
  evento('FLC-5', { action: 'transport_departure', positionId: 'IN2', dispenseId: 'FLC-2', operation: 'administration', quantity: 1, occurredOn: '2026-10-02', departureTime: '09:00', origin: 'Farmácia', destination: 'Infusão' }),
  evento('FLC-6', { action: 'transport_arrival', positionId: 'IN2', departureId: 'FLC-5', occurredOn: '2026-10-02', arrivalTime: '09:30' }),
  evento('FLC-7', { action: 'return', dispenseId: 'FLC-3', quantity: 4, occurredOn: '2026-11-20', returnTo: 'stock', returnKind: 'not_administered', reversalReference: 'IRT-REV-1' }),
  evento('FLC-8', { action: 'return', dispenseId: 'FLC-ausente', quantity: 1, occurredOn: '2026-11-21' }),
  evento('FLC-9', { action: 'transport_departure', operation: 'storage', quantity: 5, occurredOn: '2026-11-22' })
]);
const ids = (c, id) => Array.from(c.farmaciaParticipantEvents(id), (e) => Array.from(e.records, (r) => r.id));
const corpo = (c) => c.farmaciaParticipantBodyHtml(c.farmaciaParticipantSummaries(), '');
const texto = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('participantes: eventos por participantId, guia num evento só, retorno e transporte pelo vínculo', () => {
  const c = cliente(base());
  assert.deepEqual(ids(c, 'CAD-1'), [['FLC-1', 'FLC-2'], ['FLC-5'], ['FLC-6'], ['FLC-4']]);
  assert.deepEqual(ids(c, 'CAD-2'), [['FLC-3'], ['FLC-7']], 'sem dispensação localizada ou sem vínculo, o evento fica de fora');
});

test('participantes: mesmo código em cadastros diferentes não se mistura nem mostra o ID', () => {
  const c = cliente(dados([
    dispensa('FLC-1', 'CAD-1', '001', { occurredOn: '2026-10-01', participantStudyLabel: 'Estudo A' }),
    dispensa('FLC-2', 'CAD-2', '001', { occurredOn: '2026-10-02', participantStudyLabel: 'Estudo B' }),
    dispensa('FLC-3', 'CAD-3', '001', { occurredOn: '2026-10-03', participantStudyLabel: 'Estudo B' })
  ]), '@IPS_COMMON');
  assert.deepEqual(Array.from(c.farmaciaParticipantSummaries(), (s) => s.text), ['001 · Estudo A', '001 · Estudo B', '001 · Estudo B (cadastro 2)']);
  assert.deepEqual(ids(c, 'CAD-2'), [['FLC-2']]);
  assert.doesNotMatch(texto(corpo(c)), /CAD-/);
});

test('participantes: guia, visita e período de uso sinalizados; ausência tratada sem "undefined"', () => {
  const c = cliente(base());
  c.farmaciaParticipantState().participant = 'CAD-1';
  let html = texto(corpo(c));
  assert.match(html, /Dispensação · Visita C1D1/);
  assert.match(html, /Guia nº GUIA0001 · 2 itens/);
  assert.match(html, /Uso previsto até 28\/10\/2026/);
  assert.match(html, /Imprimir guia/);
  assert.match(html, /Total dispensado 30 comprimidos 2 frascos/, 'unidades diferentes não se somam');
  c.farmaciaParticipantState().participant = 'CAD-2';
  html = texto(corpo(c));
  assert.match(html, /Visita não informada/);
  assert.match(html, /Período de uso não informado/);
  assert.doesNotMatch(html, /Guia nº|undefined|null|NaN/);
});

test('participantes: retorno segregado × ao estoque, não administrado, adesão fora da faixa e transporte', () => {
  const c = cliente(base());
  c.farmaciaParticipantState().participant = 'CAD-1';
  let html = corpo(c);
  assert.match(html, /chip-orange">Adesão: 71.4%/);
  assert.match(html, /chip-gray">Segregado/);
  assert.match(html, /Segregado em Área segregada/);
  assert.match(texto(html), /Adesão fora de 80–120% 1 71.4% de 1 período avaliado/);
  assert.match(html, /chip-gray">Não retornado: 20 comprimidos/, 'kit já devolvido: a diferença é consumo, não pendência');
  assert.match(html, /chip-orange">Retorno pendente: 2 frascos/);
  assert.match(texto(html), /Farmácia → Infusão · Administração/);
  assert.match(texto(html), /02\/10\/2026 · 09:30/);
  assert.doesNotMatch(html, /Aguardando chegada/);
  c.farmaciaParticipantState().participant = 'CAD-2';
  html = corpo(c);
  assert.match(html, /chip-blue">Não administrado/);
  assert.match(html, /chip-green">Voltou ao estoque/);
  assert.match(html, /Reversão no IRT \/ autorização IRT-REV-1/);
  assert.match(html, /chip-blue">Em aberto: 26 comprimidos/);
});

test('participantes: situação do retorno por tipo de produto e escopo', () => {
  const c = cliente(base());
  const med = { category: 'medicine' }, row = (extra) => ({ product: med, unit: 'comprimido', outstanding: 5, usedReturns: 0, validThrough: '2026-12-01', ...extra });
  const estado = (r) => { const s = c.farmaciaParticipantReturnState(r, '2026-12-21'); return [s.text, !!s.late]; };
  assert.deepEqual(estado(row()), ['Retorno pendente: 5 comprimidos', true]);
  assert.deepEqual(estado(row({ validThrough: '2026-12-21' })), ['Em aberto: 5 comprimidos', false], 'no último dia de uso ainda não é pendência');
  assert.deepEqual(estado(row({ usedReturns: 1 })), ['Não retornado: 5 comprimidos', false], 'kit devolvido vazio (quantidade 0) encerra a pendência');
  assert.deepEqual(estado(row({ outstanding: 0 })), ['Tudo retornado', false]);
  assert.deepEqual(estado(row({ product: { category: 'material', materialUse: 'participant' } })), ['Sem retorno previsto', false]);
  assert.deepEqual(estado(row({ product: { category: 'material', materialUse: 'loan' }, usedReturns: 1 })), ['Retorno pendente: 5 comprimidos', true]);
  c.FARMACIA_STOCK.studyId = '@IPS_COMMON';
  assert.deepEqual(estado(row()), ['Não retornado: 5 comprimidos', false], 'no Geral a devolução da sobra é opcional');
});

test('participantes: período filtra só a linha do tempo e a ordem inverte os eventos', () => {
  const c = cliente(base()), s = c.farmaciaParticipantState();
  s.participant = 'CAD-1';
  const ordem = () => [...corpo(c).matchAll(/data-event="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ordem(), ['return', 'transport_arrival', 'transport_departure', 'dispense']);
  s.order = 'asc';
  assert.deepEqual(ordem(), ['dispense', 'transport_departure', 'transport_arrival', 'return']);
  s.from = '2026-10-02'; s.to = '2026-10-27';
  assert.deepEqual(ordem(), ['transport_departure', 'transport_arrival']);
  assert.match(texto(corpo(c)), /30 comprimidos 2 frascos.*2 de 4 eventos no período/);
  s.from = '2026-12-01'; s.to = '2026-12-02';
  assert.match(corpo(c), /Nenhum evento neste período/);
});

test('participantes: rótulo, visita, referências e observação sempre escapados', () => {
  const xss = '"><img src=x onerror=alert(1)>', c = cliente(dados([
    dispensa('FLC-1', 'CAD' + xss, 'DEMO' + xss, { occurredOn: '2026-10-01', visit: xss, prescription: xss, platformReference: xss, document: xss, reason: xss, guideId: xss, participantStudyLabel: xss }),
    dispensa('FLC-2', 'CAD-2', 'DEMO-2', { occurredOn: '2026-10-01' }),
    evento('FLC-3', { action: 'return', dispenseId: 'FLC-1', quantity: 1, occurredOn: '2026-10-02', location: xss, reversalReference: xss, document: xss }),
    evento('FLC-4', { action: 'transport_departure', dispenseId: 'FLC-1', quantity: 1, occurredOn: '2026-10-02', departureTime: xss, origin: xss, destination: xss, operation: 'administration' })
  ]));
  assert.doesNotMatch(c.farmaciaParticipantHtml(), /<img/, 'seletor e lista');
  c.farmaciaParticipantState().participant = 'CAD' + xss;
  const html = c.farmaciaParticipantHtml();
  assert.match(html, /farmacia-cycle-timeline/);
  assert.doesNotMatch(html, /<img/);
});

test('participantes: trocar estudo ou classe descarta a escolha; participante ausente volta à lista', () => {
  const c = cliente(base());
  Object.assign(c.farmaciaParticipantState(), { participant: 'CAD-1', from: '2026-10-01', order: 'asc' });
  assert.match(corpo(c), /farmacia-cycle-timeline/);
  c.FARMACIA_STOCK.restricted = true;
  assert.equal(c.farmaciaParticipantState().participant, '');
  assert.equal(c.farmaciaParticipantState().from, '');
  c.farmaciaParticipantState().participant = 'CAD-1';
  c.FARMACIA_STOCK.studyId = 'P2';
  assert.equal(c.farmaciaParticipantState().participant, '');
  c.farmaciaParticipantState().participant = 'CAD-inexistente';
  assert.match(corpo(c), /Clique em um participante/);
  assert.doesNotMatch(corpo(c), /farmacia-cycle-timeline/);
});

test('participantes: um só participante abre direto; nenhum mostra aviso sem seletor', () => {
  const c = cliente(dados([dispensa('FLC-1', 'CAD-1', 'DEMO-001', { occurredOn: '2026-10-01' })]));
  assert.match(c.farmaciaParticipantHtml(), /farmacia-cycle-timeline/);
  assert.doesNotMatch(c.farmaciaParticipantHtml(), /farmacia-option-search/);
  const vazio = cliente(dados([])).farmaciaParticipantHtml();
  assert.match(vazio, /Nenhuma dispensação a participante/);
  assert.doesNotMatch(vazio, /<select/);
});

test('participantes: guia com duas posições do mesmo produto e lote distingue localização e validade', () => {
  const data = dados([
    dispensa('FLC-1', 'CAD-1', 'DEMO-001', { positionId: 'IN1', quantity: 2, guideId: 'guide_dup_123456', occurredOn: '2026-10-01' }),
    dispensa('FLC-2', 'CAD-1', 'DEMO-001', { positionId: 'IN1B', quantity: 1, guideId: 'guide_dup_123456', occurredOn: '2026-10-01' })
  ]);
  data.positions.push({ id: 'IN1B', productId: 'PR1', lot: 'L-1', kit: 'K-1', expiry: '2027-06-30', location: 'Geladeira 2 · Gaveta B' });
  data.positions[0].location = 'Geladeira 1 · Gaveta A';
  data.positions[0].expiry = '2027-01-31';
  const c = cliente(data);
  const html = c.farmaciaParticipantHtml();
  assert.match(html, /Geladeira 1 · Gaveta A · Validade 31\/01\/2027/);
  assert.match(html, /Geladeira 2 · Gaveta B · Validade 30\/06\/2027/);
  assert.match(html, /class="farmacia-part-rodape"/);
  assert.match(html, /class="farmacia-cycle-data farmacia-part-ordenar"/);
});
