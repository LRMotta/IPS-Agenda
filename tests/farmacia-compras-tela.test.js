'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readProjectFile } = require('./helpers/load-app-script');

// Regras da tela de compras do Geral: situação do pedido, sugestão de compra e aviso de estoque mínimo (só no navegador).
function funcoes(arquivo, nomes) {
  const fonte = readProjectFile(arquivo).replace(/\r\n/g, '\n');
  return nomes.map((nome) => {
    const inicio = fonte.indexOf('function ' + nome + '(');
    assert.ok(inicio >= 0, nome);
    const fim = /\n\}\n/.exec(fonte.slice(inicio));
    assert.ok(fim, nome);
    return fonte.slice(inicio, inicio + fim.index + fim[0].length);
  }).join('\n');
}

function cliente(studyId) {
  const ctx = vm.createContext({ FARMACIA_ORDER_ATTENTION_DAYS: 10, FARMACIA_ORDER_LATE_DAYS: 15, FARMACIA_ORDER_HORIZON_MONTHS: 3, FARMACIA_ORDER_MARGIN: 0.2,
    FARMACIA_REPORT_COVERAGE_RED: 30, FARMACIA_REPORT_COVERAGE_AMBER: 60, FARMACIA_STOCK: { studyId: studyId || '@IPS_COMMON' },
    farmaciaCycleToday: () => '2026-12-18', esc: (v) => String(v), farmaciaStockQuantity: (n, unit) => n + ' ' + unit });
  vm.runInContext(funcoes('IndexFarmaciaCompras.html', ['farmaciaOrderRound', 'farmaciaOrderDays', 'farmaciaOrderStatus', 'farmaciaOrderPendingByProduct', 'farmaciaBelowMinimum', 'farmaciaMinimumChip', 'farmaciaOrderSuggestion']), ctx);
  vm.runInContext(funcoes('IndexFarmaciaCiclo.html', ['farmaciaCycleReportStatus']), ctx);
  return ctx;
}

test('situação do pedido: pendente, parcial, recebido, a mais e cancelado; atenção com 10–15 dias e atrasado depois', () => {
  const c = cliente();
  const st = (order) => JSON.parse(JSON.stringify(c.farmaciaOrderStatus({ quantity: 60, received: 0, orderedOn: '2026-12-15', cancelled: false, ...order }, '2026-12-18')));
  assert.deepEqual(st({}), { key: 'pending', label: 'Pendente', open: true, pending: 60, received: 0, days: 3, delay: '' });
  assert.equal(st({ received: 20 }).key, 'partial');
  assert.equal(st({ received: 20 }).pending, 40);
  assert.equal(st({ received: 60 }).key, 'received');
  assert.equal(st({ received: 65 }).key, 'over');
  assert.equal(st({ received: 65 }).pending, 0);
  assert.deepEqual([st({ cancelled: true, received: 20 }).key, st({ cancelled: true, received: 20 }).pending, st({ cancelled: true }).open], ['cancelled', 0, false]);
  assert.equal(st({ orderedOn: '2026-12-09' }).delay, '', '9 dias');
  assert.equal(st({ orderedOn: '2026-12-08' }).delay, 'attention', '10 dias');
  assert.equal(st({ orderedOn: '2026-12-03' }).delay, 'attention', '15 dias');
  assert.equal(st({ orderedOn: '2026-12-02' }).delay, 'late', '16 dias');
  assert.equal(st({ orderedOn: '2026-11-01', received: 60 }).delay, '', 'recebido não atrasa');
});

test('pendente por produto soma só pedidos abertos', () => {
  const c = cliente();
  const total = c.farmaciaOrderPendingByProduct([
    { productId: 'A', quantity: 10, received: 4, orderedOn: '2026-12-10' }, { productId: 'A', quantity: 5, received: 0, orderedOn: '2026-12-11' },
    { productId: 'A', quantity: 8, received: 0, orderedOn: '2026-12-11', cancelled: true }, { productId: 'B', quantity: 3, received: 3, orderedOn: '2026-12-01' }], '2026-12-18');
  assert.deepEqual(JSON.parse(JSON.stringify(total)), { A: 11 });
});

test('sugestão de compra: média × 3 meses + 20% − disponível − pedido, nunca abaixo do que falta para o mínimo', () => {
  const c = cliente();
  // Dexametasona amp da planilha: 7,5/mês × 3,6 = 27 → 27 − 20 disponível = 7.
  assert.equal(c.farmaciaOrderSuggestion({ monthly: 7.5, available: 20, minimum: 0, ordered: 0 }, 'ampola'), 7);
  assert.equal(c.farmaciaOrderSuggestion({ monthly: 7.5, available: 20, minimum: 0, ordered: 10 }, 'ampola'), 0);
  assert.equal(c.farmaciaOrderSuggestion({ monthly: 2.666, available: 1, minimum: 0, ordered: 0 }, 'comprimido'), 9, 'arredonda para cima');
  assert.equal(c.farmaciaOrderSuggestion({ monthly: 0, available: 5, minimum: 30, ordered: 0 }, 'comprimido'), 25, 'sem consumo, volta ao mínimo');
  assert.equal(c.farmaciaOrderSuggestion({ monthly: 0, available: 5, minimum: 30, ordered: 25 }, 'comprimido'), 0);
  assert.equal(c.farmaciaOrderSuggestion({ monthly: 1, available: -2, minimum: 0, ordered: 0 }, 'frasco'), 4, 'saldo negativo conta como zero');
  assert.equal(c.farmaciaOrderSuggestion({ monthly: 10, available: 0, minimum: 0, ordered: 0 }, 'mL'), 36);
  assert.equal(c.farmaciaOrderSuggestion({ monthly: 0.5, available: 0, minimum: 0, ordered: 0 }, 'mL'), 1.8);
});

test('estoque mínimo: disponível no mínimo ou abaixo pede compra; sem mínimo não alerta', () => {
  const c = cliente();
  assert.equal(c.farmaciaBelowMinimum({ minimumStock: 30 }, 30), true);
  assert.equal(c.farmaciaBelowMinimum({ minimumStock: 30 }, 31), false);
  assert.equal(c.farmaciaBelowMinimum({ minimumStock: null }, 0), false);
  assert.match(c.farmaciaMinimumChip({ minimumStock: 30, unit: 'comprimido' }, [{ available: 10 }, { available: 15 }]), /Abaixo do mínimo/);
  assert.equal(c.farmaciaMinimumChip({ minimumStock: 30, unit: 'comprimido' }, [{ available: 31 }]), '');
  assert.equal(cliente('P1').farmaciaMinimumChip({ minimumStock: 30, unit: 'comprimido' }, [{ available: 1 }]), '', 'só no Geral');
});

test('relatório: abaixo do mínimo deixa a linha vermelha e entra em "precisa de atenção"', () => {
  const c = cliente();
  const st = (row) => c.farmaciaCycleReportStatus({ available: 20, coverage: 200, nextExpiry: '', minimum: 0, ...row }, '2026-12-18');
  assert.deepEqual([st({}).level, st({}).belowMinimum], ['', false]);
  assert.deepEqual([st({ minimum: 20 }).level, st({ minimum: 20 }).belowMinimum, st({ minimum: 20 }).attention], ['red', true, true]);
  assert.equal(st({ minimum: 19 }).level, '');
});

test('aquisição sob demanda não fica abaixo do mínimo nem gera alerta no relatório', () => {
  const c = cliente();
  // Hialuronidase e Cavilon: estoque de 1, reposto só ao usar ou vencer (Letícia, 18/12/2026).
  assert.equal(c.farmaciaBelowMinimum({ minimumStock: 1, onDemand: true }, 1), false);
  assert.equal(c.farmaciaBelowMinimum({ minimumStock: 1 }, 1), true, 'sem a marca, o mínimo continua valendo');
  assert.equal(c.farmaciaMinimumChip({ minimumStock: 1, onDemand: true, unit: 'ampola' }, [{ available: 0 }]), '');
  const st = c.farmaciaCycleReportStatus({ onDemand: true, available: 0, minimum: 0, coverage: 3, nextExpiry: '2026-12-19' }, '2026-12-18');
  assert.deepEqual([st.level, st.attention, st.noStock, st.belowMinimum, st.tone, st.expiryRisk], ['', false, false, false, '', false]);
  assert.equal(c.farmaciaCycleReportStatus({ available: 0, minimum: 0, coverage: null }, '2026-12-18').level, 'red', 'sem saldo continua alertando nos demais');
});
