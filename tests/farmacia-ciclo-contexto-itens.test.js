'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readProjectFile } = require('./helpers/load-app-script');

// Contexto da operação com todos os itens da guia e hora dos eventos sem segundos (só leitura, no navegador).
function funcoes(arquivo, nomes) {
  const fonte = readProjectFile(arquivo);
  return nomes.map((nome) => {
    const inicio = fonte.indexOf('function ' + nome + '(');
    assert.ok(inicio >= 0, nome);
    const fim = /\r?\n\}\r?\n/.exec(fonte.slice(inicio));
    assert.ok(fim, nome);
    return fonte.slice(inicio, inicio + fim.index + fim[0].length);
  }).join('\n');
}

const produtos = { PA: { id: 'PA', name: 'Alfa fictício', unit: 'comprimido' }, PB: { id: 'PB', name: 'Beta fictício', unit: 'frasco' } };
const posicoes = {
  L1: { id: 'L1', productId: 'PA', lot: 'A-1', expiry: '2026-11-10', location: 'Armário 1', available: 20, blocked: 4, pending: 1 },
  L2: { id: 'L2', productId: 'PB', lot: 'B-1', kit: 'K-9', expiry: '2027-06-30', location: 'Geladeira', available: 2, blocked: 0, pending: 0 },
};

function cliente() {
  const ctx = vm.createContext({
    esc: (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';'),
    farmaciaCyclePosition: (id) => posicoes[id] || null,
    farmaciaCycleProduct: (p) => (p ? produtos[p.productId] : null),
    FARMACIA_VENCE_EM_BREVE_DIAS: 30,
  });
  vm.runInContext(funcoes('IndexFarmaciaScripts.html', ['farmaciaStockNumber', 'farmaciaStockQuantity', 'farmaciaLotLabel', 'farmaciaExpiryLabel', 'farmaciaStockDate']), ctx);
  vm.runInContext(funcoes('IndexFarmaciaViewScripts.html', ['farmaciaExpiryChip']), ctx);
  vm.runInContext(funcoes('IndexFarmaciaCiclo.html', ['farmaciaCycleContextItems', 'farmaciaCycleContextItemsHtml', 'farmaciaCycleEventTimeText']), ctx);
  return ctx;
}

test('guia com dois itens: cada um com lote, saldo e local; avisos de quantidade e de validade antes do último dia de uso', () => {
  const c = cliente();
  const form = { action: 'dispense', items: [{ positionId: 'L1', quantity: '25' }, { positionId: 'L2', quantity: '1' }, { positionId: '' }] };
  const itens = JSON.parse(JSON.stringify(c.farmaciaCycleContextItems(form, '2026-11-20', '2026-10-26')));
  assert.equal(itens.length, 3);
  assert.equal(itens[0].name, 'Alfa fictício');
  assert.equal(itens[0].balance, 'Disponível 20 comprimidos');
  assert.equal(itens[0].requested, '25 comprimidos');
  assert.deepEqual(itens[0].warnings, ['Quantidade acima do disponível', 'Vence antes do último dia de uso']);
  assert.match(itens[0].expiryChip, /Vence em 15 dias/);
  assert.equal(itens[1].lot, 'B-1 · Kit K-9');
  assert.deepEqual(itens[1].warnings, []);
  assert.deepEqual(itens[2], { n: 3, empty: true });
  const html = c.farmaciaCycleContextItemsHtml(c.farmaciaCycleContextItems(form, '2026-11-20', '2026-10-26'));
  assert.equal((html.match(/<li /g) || []).length, 3);
  assert.match(html, /Item 3: lote \/ kit não escolhido/);
  assert.match(html, /Nesta guia: <b>25 comprimidos<\/b>/);
});

test('memorando confere a quantidade contra a origem escolhida (quarentena ou avaliação) e não olha o último dia de uso', () => {
  const c = cliente();
  const itens = c.farmaciaCycleContextItems({ action: 'destination', items: [{ positionId: 'L1', quantity: '3', from: 'blocked' }, { positionId: 'L1', quantity: '2', from: 'pending' }] }, '2027-01-01', '2026-10-26');
  assert.equal(itens[0].balance, 'Em quarentena 4 comprimidos');
  assert.deepEqual(Array.from(itens[0].warnings), []);
  assert.deepEqual(Array.from(itens[1].warnings), ['Quantidade acima do saldo em avaliação']);
});

test('hora do evento sem segundos, no fuso de São Paulo, com Hoje e Ontem', () => {
  const c = cliente();
  assert.equal(c.farmaciaCycleEventTimeText('2026-10-26T12:00:00.000Z', '2026-10-26'), 'Hoje · 09:00');
  assert.equal(c.farmaciaCycleEventTimeText('2026-10-26T02:30:00.000Z', '2026-10-26'), 'Ontem · 23:30');
  assert.equal(c.farmaciaCycleEventTimeText('2026-10-12T16:10:00.000Z', '2026-10-26'), '12/10/2026 · 13:10');
  assert.equal(c.farmaciaCycleEventTimeText('inválido', '2026-10-26'), '');
});
