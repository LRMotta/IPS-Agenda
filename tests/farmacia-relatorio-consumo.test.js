'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readProjectFile } = require('./helpers/load-app-script');

// Relatório de consumo do Geral: cobertura legível, alertas de compra e ordem por cobertura (só na tela).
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
  const ctx = vm.createContext({ FARMACIA_REPORT_COVERAGE_RED: 30, FARMACIA_REPORT_COVERAGE_AMBER: 60, farmaciaCycleToday: () => '2026-10-26' });
  vm.runInContext(funcoes('IndexFarmaciaCiclo.html', ['farmaciaCycleReportStatus', 'farmaciaCycleReportCoverageText', 'farmaciaCycleReportSorted']), ctx);
  return ctx;
}

test('cobertura aparece em dias até 60, em meses até um ano e "> 12 meses" acima disso', () => {
  const c = cliente();
  const texto = (coverage) => c.farmaciaCycleReportCoverageText({ coverage });
  assert.equal(texto(null), '');
  assert.equal(texto(1), '1 dia');
  assert.equal(texto(30), '30 dias');
  assert.equal(texto(60), '60 dias');
  assert.equal(texto(231), '≈ 8 meses');
  assert.equal(texto(3780), '> 12 meses');
});

test('alertas: sem saldo e cobertura < 30 em vermelho, até 60 ou validade antes do fim em âmbar', () => {
  const c = cliente();
  const st = (row) => JSON.parse(JSON.stringify(c.farmaciaCycleReportStatus(row, '2026-10-26')));
  assert.deepEqual(st({ available: 0, coverage: null, nextExpiry: '' }), { noStock: true, belowMinimum: false, tone: '', expiryRisk: false, level: 'red', attention: true });
  assert.equal(st({ available: 5, coverage: 29, nextExpiry: '' }).level, 'red');
  assert.equal(st({ available: 5, coverage: 30, nextExpiry: '' }).tone, 'amber');
  assert.equal(st({ available: 5, coverage: 61, nextExpiry: '' }).attention, false);
  // Cimetidina: 126 unidades duram ~10 anos, mas vencem em 31/12/2026.
  assert.equal(st({ available: 126, coverage: 3780, nextExpiry: '2026-12-31' }).expiryRisk, true);
  assert.equal(st({ available: 126, coverage: 3780, nextExpiry: '2026-12-31' }).level, 'amber');
  // Sem consumo no período não tem fim de cobertura: a validade sozinha não alerta.
  assert.equal(st({ available: 5, coverage: null, nextExpiry: '2026-11-01' }).attention, false);
});

test('ordem por menor cobertura: sem saldo primeiro, sem consumo no fim, empate mantém o nome', () => {
  const c = cliente();
  const rows = [
    { product: { name: 'A' }, available: 5, coverage: null },
    { product: { name: 'B' }, available: 10, coverage: 200 },
    { product: { name: 'C' }, available: 0, coverage: null },
    { product: { name: 'D' }, available: 3, coverage: 20 },
    { product: { name: 'E' }, available: 4, coverage: 200 },
  ];
  assert.deepEqual(Array.from(c.farmaciaCycleReportSorted(rows, 'coverage'), (r) => r.product.name), ['C', 'D', 'B', 'E', 'A']);
  assert.equal(c.farmaciaCycleReportSorted(rows, 'name'), rows);
});

test('tela do relatório: grupos de colunas, zero como travessão, filtro de atenção e exportação inalterada', () => {
  const fonte = readProjectFile('IndexFarmaciaCiclo.html');
  const html = fonte.slice(fonte.indexOf('function farmaciaCycleReportHtml('), fonte.indexOf('function farmaciaCycleReportChange('));
  for (const trecho of ['Saldo agora', 'Movimento no período', 'Planejamento', 'farmaciaCycleReportNumCell', 'Só o que precisa de atenção', 'Vence antes de acabar', 'Nada precisa de atenção neste período.', 'farmaciaProductBrief(p)']) {
    assert.ok(html.includes(trecho), trecho);
  }
  // Planilha e PDF seguem com os números completos (cobertura em dias).
  assert.match(fonte, /header\[11\]='Cobertura do disponível \(dias\)'/);
  assert.match(fonte, /row\.coverage===null\?'':row\.coverage/);
});
