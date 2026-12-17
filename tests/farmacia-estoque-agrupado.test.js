'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readProjectFile } = require('./helpers/load-app-script');

// Estoque agrupado por produto: linha-mãe com a soma dos lotes / kits e linhas filhas sem repetir o produto.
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

function cliente() {
  const ctx = vm.createContext({
    esc: (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';'),
    farmaciaRecordActions: (kind, record, data, lead) => '<div class="action-btns">' + (lead || '') + '</div>',
    farmaciaCycleOpen: () => {},
    FARMACIA_VENCE_EM_BREVE_DIAS: 30,
    FARMACIA_STOCK_GROUPS_CLOSED: {},
  });
  vm.runInContext(funcoes('IndexFarmaciaScripts.html', ['farmaciaStockNumber', 'farmaciaStockQuantity', 'farmaciaLotLabel', 'farmaciaExpiryLabel', 'farmaciaStockDate']), ctx);
  vm.runInContext(funcoes('IndexFarmaciaViewScripts.html', ['farmaciaMaterialUseLabel', 'farmaciaSortPositions', 'farmaciaStorageNote', 'farmaciaExpiryChip', 'farmaciaStockQuantityCell',
    'farmaciaPositionUrgency', 'farmaciaProductBrief', 'farmaciaStockGroups', 'farmaciaStockOriginLabel', 'farmaciaStockPositionRow', 'farmaciaStockGroupCells']), ctx);
  return ctx;
}

const produtos = [
  { id: 'PB', name: 'Beta fictício', strength: '10 mg', dosageForm: 'Comprimido', presentation: 'Caixa com 30', unit: 'comprimido', control: 'quantity' },
  { id: 'PA', name: 'Alfa fictício', strength: '5 mg', dosageForm: 'Cápsula', presentation: 'Frasco', unit: 'frasco', control: 'kit' },
];
const ok = { status: 'compatible' };
const posicoes = [
  { id: 'B2', productId: 'PB', lot: 'L-2', expiry: '2031-05-01', location: 'Armário 1', physical: 10, available: 10, pending: 0, blocked: 0, storageCheck: ok },
  { id: 'A1', productId: 'PA', lot: 'LA', kit: 'K-7', expiry: '2031-01-01', location: 'Geladeira', physical: 1, available: 1, pending: 0, blocked: 0, storageCheck: ok },
  { id: 'B1', productId: 'PB', lot: 'L-1', expiry: '2030-02-01', location: 'Armário 1', physical: 6, available: 0, pending: 2, blocked: 4, storageCheck: ok, origin: 'return' },
  { id: 'B3', productId: 'PB', lot: 'L-0', expiry: '2020-01-01', expired: true, location: 'Área segregada', physical: 3, available: 0, pending: 0, blocked: 3, storageCheck: { status: 'incompatible', message: 'Fora da faixa' } },
];

test('estoque agrupado: produto em ordem alfabética e lotes por FEFO dentro do grupo', () => {
  const c = cliente();
  const grupos = c.farmaciaStockGroups(posicoes, produtos);
  assert.deepEqual(Array.from(grupos, (g) => g.productId), ['PA', 'PB']);
  assert.deepEqual(Array.from(grupos[1].positions, (p) => p.id), ['B3', 'B1', 'B2']);
});

test('estoque agrupado: linha-mãe soma os saldos, mostra a próxima validade disponível e conta os lotes', () => {
  const c = cliente();
  const grupo = c.farmaciaStockGroups(posicoes, produtos)[1];
  const html = c.farmaciaStockGroupCells(grupo.product, grupo.positions, true, false, true);
  assert.match(html, /<strong>Beta fictício<\/strong> <span class="farmacia-grupo-contagem">3 lotes<\/span>/);
  assert.match(html, /class="reg-sub">10 mg · Comprimido · Caixa com 30</);
  assert.match(html, /aria-expanded="true"/);
  // Físico 19, disponível 10, aguardando 2, bloqueado 7.
  assert.match(html, />19 <span class="farmacia-un">comprimidos<\/span>.*>10 <span class="farmacia-un">comprimidos<\/span>.*>2 <span class="farmacia-un">comprimidos<\/span>.*>7 <span class="farmacia-un">comprimidos<\/span>/s);
  // Próxima validade com saldo disponível (FEFO) é a do L-2; o vencido aparece no alerta.
  assert.match(html, /01\/05\/2031<small class="farmacia-grupo-nota">próxima validade<\/small> <span class="chip chip-red farmacia-expiry-chip">1 vencido<\/span>/);
  assert.match(html, /2 localizações/);
  assert.match(html, /Conservação a conferir em 1 entrada/);
  // Sobre só um lote filtrado: recalcula a soma e a contagem.
  const so = c.farmaciaStockGroupCells(grupo.product, [grupo.positions[2]], false, true, true);
  assert.match(so, /1 lote<\/span>/);
  assert.match(so, /aria-expanded="false"/);
  assert.match(so, / disabled /);
  assert.doesNotMatch(so, /vencido/);
});

test('estoque agrupado: kit conta kits; linha filha destaca lote e kit sem repetir o produto visível', () => {
  const c = cliente();
  const alfa = produtos[1];
  assert.match(c.farmaciaStockGroupCells(alfa, [posicoes[1], { ...posicoes[1], id: 'A2', kit: 'K-8' }], true, false, true), /2 kits/);
  // Mesmo lote em dois locais conta uma vez.
  assert.match(c.farmaciaStockGroupCells(produtos[0], [posicoes[0], { ...posicoes[0], id: 'B2b', location: 'Área segregada' }], true, false, true), /1 lote<\/span>/);
  const filho = c.farmaciaStockPositionRow(posicoes[2], produtos[0], {}, true, true, false);
  assert.match(filho, /class="reg-filho farmacia-lote-filho"/);
  assert.match(filho, /data-farmacia-grupo-de="PB"/);
  assert.match(filho, /<td class="farmacia-lote-id" colspan="2"><span class="sr-only">Beta fictício · <\/span><strong>L-1<\/strong><span class="reg-sub">Retorno do participante<\/span><\/td>/);
  assert.doesNotMatch(filho, /reg-sub">10 mg/);
  assert.match(filho, /Ver ciclo/);
  assert.match(c.farmaciaStockPositionRow(posicoes[2], produtos[0], {}, true, true, true), / hidden>/);
  const kit = c.farmaciaStockPositionRow(posicoes[1], alfa, {}, true, true, false);
  assert.match(kit, /<strong>LA<\/strong> <span class="farmacia-kit">Kit K-7<\/span>/);
  // Produto com uma entrada: linha completa, sem linha-mãe.
  const unica = c.farmaciaStockPositionRow(posicoes[1], alfa, {}, true, false, false);
  assert.match(unica, /<td class="farmacia-cycle-product"><strong>Alfa fictício<\/strong>/);
  assert.doesNotMatch(unica, /farmacia-lote-filho|data-farmacia-grupo-de/);
});
