'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readProjectFile } = require('./helpers/load-app-script');

// Tela Produtos: A–Z, cartões-filtro, conservação em destaque, código TOTVS RM e só o que varia na linha.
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
    farmaciaRecordActions: () => '<div class="action-btns"></div>',
    farmaciaProductCategoryLabel: (c) => (c === 'medicine' ? 'Medicamento' : 'Material / dispositivo'),
    farmaciaMaterialUseLabel: () => 'Consumido no centro',
    farmaciaMaterialUseChip: () => '',
    FARMACIA_PRODUCT_FILTER: 'all',
  });
  vm.runInContext(funcoes('IndexFarmaciaScripts.html', ['farmaciaRangeLabel', 'farmaciaSupplyLabel']), ctx);
  vm.runInContext('var FARMACIA_PRODUCT_CARDS = ' + /var FARMACIA_PRODUCT_CARDS = (\[[^\n]*\]);/.exec(readProjectFile('IndexFarmaciaViewScripts.html'))[1] + ';', ctx);
  vm.runInContext(funcoes('IndexFarmaciaViewScripts.html', ['farmaciaProductsSorted', 'farmaciaProductTemperature', 'farmaciaProductTags', 'farmaciaProductCommonSupply',
    'farmaciaProductConservationCell', 'farmaciaProductTempIcon', 'farmaciaProductRowHtml', 'farmaciaProductSummaryHtml']), ctx);
  return ctx;
}

const amb = { min: 15, max: 25, instructions: '' };
const produtos = [
  { id: 'B', name: 'beta fictício', category: 'medicine', unit: 'comprimido', control: 'quantity', supplySource: 'site', storage: amb, totvsCode: '1.023.00001', strength: '10 mg', dosageForm: 'Comprimido' },
  { id: 'A', name: 'Álcool fictício', category: 'material', materialUse: 'site', unit: 'frasco', control: 'quantity', supplySource: 'site', storage: amb, totvsCode: '' },
  { id: 'G', name: 'Gelado fictício', category: 'medicine', unit: 'unidade', control: 'kit', supplySource: 'sponsor', storage: { min: 2, max: 8, instructions: 'Não congelar' }, totvsCode: '1.023.00002' },
  { id: 'C', name: 'Congelado fictício', category: 'medicine', unit: 'unidade', control: 'quantity', supplySource: 'site', storage: { min: -25, max: -15 }, totvsCode: ' ' },
];

test('produtos em ordem A–Z sem diferenciar acento e maiúscula', () => {
  const c = cliente();
  assert.deepEqual(Array.from(c.farmaciaProductsSorted(produtos), (p) => p.id), ['A', 'B', 'C', 'G']);
});

test('faixa de conservação e etiquetas de filtro', () => {
  const c = cliente();
  assert.equal(c.farmaciaProductTemperature(amb), 'ambient');
  assert.equal(c.farmaciaProductTemperature({ min: 2, max: 8 }), 'cold');
  assert.equal(c.farmaciaProductTemperature({ min: -25, max: -15 }), 'frozen');
  assert.equal(c.farmaciaProductTemperature(null), 'none');
  assert.deepEqual(Array.from(c.farmaciaProductTags(produtos[1])), ['material', 'norm']);
  assert.deepEqual(Array.from(c.farmaciaProductTags(produtos[2])), ['medicine', 'cold']);
  assert.deepEqual(Array.from(c.farmaciaProductTags(produtos[3])), ['medicine', 'cold', 'norm']);
  const cards = c.farmaciaProductSummaryHtml(produtos);
  const valor = (f) => new RegExp('data-filter="' + f + '"[^>]*><span class="stat-value">(\\d+)<').exec(cards)[1];
  assert.deepEqual(['all', 'medicine', 'material', 'cold', 'norm'].map(valor), ['4', '3', '1', '2', '2']);
});

test('linha mostra só o que varia: sem etiqueta Medicamento visível, origem comum oculta, kit e refrigerado em destaque', () => {
  const c = cliente();
  const comum = c.farmaciaProductCommonSupply(produtos);
  assert.equal(comum, 'site');
  const beta = c.farmaciaProductRowHtml(produtos[0], {}, comum);
  assert.doesNotMatch(beta, /class="chip[^"]*">Medicamento/);
  assert.match(beta, /<span class="sr-only"> · Medicamento<\/span>/);
  assert.match(beta, /RM 1\.023\.00001/);
  assert.doesNotMatch(beta, /Próprio do IPS/);
  assert.match(beta, /<small>por quantidade<\/small>/);
  const gelado = c.farmaciaProductRowHtml(produtos[2], {}, comum);
  assert.match(gelado, /Fornecido pelo patrocinador/);
  assert.match(gelado, /Kit individualizado/);
  assert.match(gelado, /chip chip-blue farmacia-temp-chip">.*Refrigerado · 2 a 8 °C/);
  assert.match(gelado, /<small>Não congelar<\/small>/);
  const alcool = c.farmaciaProductRowHtml(produtos[1], {}, comum);
  assert.match(alcool, /chip-green">Material \/ dispositivo/);
  assert.match(alcool, /Sem código RM/);
  assert.match(alcool, /data-farmacia-product-tags="material norm"/);
});
