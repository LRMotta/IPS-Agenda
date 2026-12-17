'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readProjectFile } = require('./helpers/load-app-script');

// Carrega só as funções de apresentação, sem o restante do script da página.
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
  const ctx = vm.createContext({ esc: (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';') });
  vm.runInContext(funcoes('IndexFarmaciaScripts.html', ['farmaciaStockNumber', 'farmaciaStockQuantity']), ctx);
  vm.runInContext(funcoes('IndexFarmaciaViewScripts.html', ['farmaciaStorageNote', 'farmaciaStockQuantityCell']), ctx);
  return ctx;
}

test('estoque: unidade concorda com a quantidade; abreviaturas não variam', () => {
  const c = cliente();
  assert.equal(c.farmaciaStockQuantity(1, 'caixa'), '1 caixa');
  assert.equal(c.farmaciaStockQuantity(2, 'caixa'), '2 caixas');
  assert.equal(c.farmaciaStockQuantity(0, 'frasco'), '0 frascos');
  assert.equal(c.farmaciaStockQuantity(1.5, 'ampola'), '1,5 ampola');
  assert.equal(c.farmaciaStockQuantity(3, 'cápsula'), '3 cápsulas');
  assert.equal(c.farmaciaStockQuantity(4, 'kit'), '4 kits');
  assert.equal(c.farmaciaStockQuantity(20, 'mL'), '20 mL');
  assert.equal(c.farmaciaStockQuantity(5, 'g'), '5 g');
  assert.equal(c.farmaciaStockQuantity(5, ''), '5');
});

test('estoque: zero apagado; conservação compatível sem nota; incompatível e indisponível em destaque', () => {
  const c = cliente();
  // Zero é um traço silencioso; o valor fica para leitor de tela e para a busca do estoque.
  assert.equal(c.farmaciaStockQuantityCell(0, 'caixa'), '<td class="farmacia-quantity farmacia-quantity-zero"><span aria-hidden="true">—</span><span class="sr-only">0 caixas</span></td>');
  assert.equal(c.farmaciaStockQuantityCell(8, 'caixa'), '<td class="farmacia-quantity">8 <span class="farmacia-un">caixas</span></td>');
  assert.doesNotMatch(c.farmaciaStockQuantityCell(8, 'caixa'), /quantity-zero/);
  assert.equal(c.farmaciaStorageNote({ status: 'compatible', message: 'Faixas cadastradas compatíveis.' }), '');
  assert.match(c.farmaciaStorageNote({ status: 'incompatible', message: 'Faixa incompatível.' }), /class="farmacia-storage-alert">⚠ Faixa incompatível\./);
  assert.match(c.farmaciaStorageNote({ status: 'unavailable', message: 'Em manutenção.' }), /farmacia-storage-alert">⚠ Em manutenção\./);
  assert.equal(c.farmaciaStorageNote({ status: 'pending', message: 'Conferir.' }), '<small>Conferir.</small>');
  assert.equal(c.farmaciaStorageNote(null), '<small>Conservação pendente de conferência.</small>');
  assert.match(c.farmaciaStorageNote({ status: 'incompatible', message: '<b>x</b>' }), /&#60;b&#62;/);
});

test('ciclo do lote: aguardando avaliação é um indicador da faixa, com o filtro pending, sem o link solto', () => {
  const fonte = readProjectFile('IndexFarmaciaCiclo.html');
  assert.match(fonte, /\['pending','hourglass_top','Aguardando avaliação',lots\(function\(p\)\{return p\.pending>0;\}\),'lot','amber',''\]/);
  // Faixa de 7 indicadores no padrão do Regulatório.
  assert.match(readProjectFile('IndexContentAfterStock.html'), /id="farmaciaLifecycleSummary" class="stats-row content-stats-row content-stats-cols-7 reg-indicadores farmacia-indicadores"/);
  assert.doesNotMatch(fonte, /Aguardando avaliação: '\+/);
  assert.match(fonte, /filter==='pending'&&p\.pending>0/);
});

test('estoque: validade com "Vence em breve" até 30 dias; vencido continua vindo do servidor', () => {
  const ctx = vm.createContext({});
  vm.runInContext('var FARMACIA_VENCE_EM_BREVE_DIAS = 30;\n' + funcoes('IndexFarmaciaViewScripts.html', ['farmaciaExpiryChip']), ctx);
  const chip = (expiry, expired) => ctx.farmaciaExpiryChip({ expiry, expired: !!expired }, '2026-11-25');
  assert.match(chip('2026-09-30', true), /chip-red[^>]*>Vencido</);
  assert.match(chip('2026-11-30'), /chip-orange[^>]*>Vence em 5 dias</);
  assert.match(chip('2026-11-25'), />Vence hoje</);
  assert.match(chip('2026-11-26'), />Vence amanhã</);
  assert.match(chip('2026-12-25'), />Vence em 30 dias</);
  assert.equal(chip('2026-12-26'), '');
  assert.equal(chip('2027-03-31'), '');
  assert.equal(chip(''), '');
  assert.equal(chip('2026-11-24'), '', 'data passada sem vencido do servidor não inventa aviso');
});

test('estoque: "Ver ciclo" fica na mesma linha dos ícones de ação', () => {
  const ctx = vm.createContext({ esc: (v) => String(v === undefined || v === null ? '' : v), FARMACIA_STOCK: { studyId: 'P1' } });
  vm.runInContext(funcoes('IndexFarmaciaActions.html', ['farmaciaRecordActions']), ctx);
  const html = ctx.farmaciaRecordActions('position', { id: 'POS-1', lot: 'L1' }, { farmaciaAccess: 'manage' }, '<button class="farmacia-cycle-link">Ver ciclo</button>');
  assert.match(html, /^<div class="action-btns"><button class="farmacia-cycle-link">Ver ciclo<\/button><button type="button" class="icon-btn"/);
  assert.match(ctx.farmaciaRecordActions('position', { id: 'POS-1', lot: 'L1' }, { farmaciaAccess: 'view' }), /^<div class="action-btns"><button type="button" class="icon-btn"/);
  const view = readProjectFile('IndexFarmaciaViewScripts.html');
  assert.match(view, /farmaciaRecordActions\('position',position,data,typeof farmaciaCycleOpen === 'function' \? '<button type="button" class="tc-acao farmacia-cycle-link"/);
});

test('estoque: a tabela usa o aviso de validade', () => {
  assert.match(readProjectFile('IndexFarmaciaViewScripts.html'), /esc\(farmaciaExpiryLabel\(position\.expiry\)\) \+ farmaciaExpiryChip\(position\)/);
});

test('histórico do lote: modal largo, botões no próprio cartão e quantidades no plural', () => {
  const css = readProjectFile('IndexStylesAfterDashboard.html');
  assert.match(css, /#farmaciaModal-positionDetail \.farmacia-modal-box \{ max-width:min\(1040px, calc\(100vw - 32px\)\); \}/);
  assert.match(css, /#farmaciaPositionDetail form > \.farmacia-dialog-actions \{/);
  const fonte = readProjectFile('IndexFarmaciaScripts.html');
  assert.doesNotMatch(fonte, /farmaciaStockNumber\([^;]*\) \+ ' ' \+ (esc\()?(product\.)?unit/, 'quantidade com unidade sem concordância');
  assert.match(fonte, /O saldo restante \(' \+ esc\(farmaciaStockQuantity\(position\.physical, product\.unit\)\)/);
});

test('histórico do lote: topo com produto como título, dados do lote e um quadro por saldo', () => {
  const ctx = vm.createContext({ esc: (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';'),
    farmaciaProductCharacteristics: () => 'Medicamento · 100mg', farmaciaStockDate: (v) => String(v).split('-').reverse().join('/') });
  vm.runInContext(funcoes('IndexFarmaciaScripts.html', ['farmaciaStockNumber', 'farmaciaStockQuantity', 'farmaciaLotLabel', 'farmaciaExpiryLabel', 'farmaciaPositionSummaryHtml']), ctx);
  vm.runInContext('var FARMACIA_VENCE_EM_BREVE_DIAS = 30;\n' + funcoes('IndexFarmaciaViewScripts.html', ['farmaciaExpiryChip', 'farmaciaStorageNote']), ctx);
  const html = ctx.farmaciaPositionSummaryHtml({ lot: '23951/47', expiry: '2027-03-31', location: 'IPS RB-04 → Gaveta 3', physical: 2, available: 2, pending: 0, blocked: 0,
    storageCheck: { status: 'compatible' } }, { name: 'MB12 <b>', unit: 'caixa', presentation: 'Caixa com 2 frascos' });
  assert.match(html, /farmacia-lot-title"><strong>MB12 &#60;b&#62;<\/strong><small>Medicamento · 100mg · Caixa com 2 frascos<\/small>/);
  assert.match(html, /<dt>Lote<\/dt><dd>23951\/47<\/dd>.*<dt>Validade<\/dt><dd>31\/03\/2027<\/dd>.*<dt>Localização<\/dt>/);
  assert.match(html, /farmacia-lot-balance"><span>Físico<\/span><strong>2 caixas<\/strong>/);
  assert.match(html, /farmacia-lot-balance is-zero"><span>Bloqueado<\/span><strong>0 caixas<\/strong>/);
  // Material sem lote e sem validade: rótulos no lugar do vazio, sem aviso de vencimento.
  const semLote = ctx.farmaciaPositionSummaryHtml({ lot: '', expiry: '', location: 'IPS AF-01 → Gaveta 01', physical: 1, available: 1, pending: 0, blocked: 0,
    storageCheck: { status: 'compatible' } }, { name: 'Mochila', unit: 'unidade' });
  assert.match(semLote, /<dt>Lote<\/dt><dd>Sem lote<\/dd>.*<dt>Validade<\/dt><dd>Sem validade<\/dd>/);
  assert.doesNotMatch(semLote, /farmacia-expiry-chip/);
  assert.doesNotMatch(html, /farmacia-lot-storage|section-label/);
  const alerta = ctx.farmaciaPositionSummaryHtml({ lot: 'L', expiry: '2020-01-01', expired: true, location: 'X', physical: 1, storageCheck: { status: 'incompatible', message: 'Faixa incompatível.' } }, { name: 'P', unit: 'frasco' });
  assert.match(alerta, /Vencido/);
  assert.match(alerta, /farmacia-lot-storage"><small class="farmacia-storage-alert">⚠ Faixa incompatível\./);
});

test('estoque: linhas em ordem alfabética do produto, depois validade mais próxima e lote', () => {
  const ctx = vm.createContext({});
  vm.runInContext(funcoes('IndexFarmaciaViewScripts.html', ['farmaciaSortPositions']), ctx);
  const products = [{ id: 'K', name: 'MB12 ou Keytruda' }, { id: 'C', name: 'Carboplatina' }, { id: 'P', name: 'pemetrexed' }, { id: 'S', name: 'Cisplatina' }];
  const positions = [
    { id: '1', productId: 'K', lot: '23951/47', expiry: '2026-09-30' },
    { id: '2', productId: 'K', lot: '23951/47 - Revalidado', expiry: '2027-03-31' },
    { id: '3', productId: 'C', lot: '87250076AH', expiry: '2027-02-28' },
    { id: '4', productId: 'P', lot: '87250505AA', expiry: '2027-10-31' },
    { id: '5', productId: 'S', lot: '106768', expiry: '2026-07-31' },
    { id: '6', productId: 'C', lot: '87240356AI', expiry: '2026-08-31' },
    { id: '7', productId: 'K', lot: '23951/44', expiry: '2027-04-30' },
    { id: '8', productId: 'K', lot: '23951/47', expiry: '2027-03-31' }
  ];
  const ordem = Array.from(ctx.farmaciaSortPositions(positions, products)).map((p) => p.id);
  assert.deepEqual(ordem, ['6', '3', '5', '1', '8', '2', '7', '4']);
  assert.deepEqual(positions.map((p) => p.id), ['1', '2', '3', '4', '5', '6', '7', '8'], 'não altera a lista original');
});

test('última localização: entrada mais recente, transferência posterior, retorno segregado, equipamento inativo e legado', () => {
  const ctx = vm.createContext({});
  vm.runInContext(funcoes('IndexFarmaciaScripts.html', ['farmaciaLastProductLocation', 'farmaciaLastLocationMessage']), ctx);
  const units = [
    { id: 'U1', code: 'IPS AF-01', status: 'active', positions: ['Gaveta 3', 'Gaveta 4'] },
    { id: 'U2', code: 'IPS RB-02', status: 'maintenance', positions: ['Prateleira 1'] },
    { id: 'U3', code: 'IPS QT-01', status: 'active', positions: ['Quarentena'] }
  ];
  const entry = (id, at, ref, extra) => Object.assign({ id, productId: 'P1', origin: 'receipt', registeredAt: at, physical: 5,
    locationRef: ref, location: ref ? units.find((u) => u.id === ref.unitId).code + ' → ' + ref.position : 'Armário antigo' }, extra || {});
  const base = { storageUnits: units, movements: [{ id: 'E1', type: 'RECEIPT' }, { id: 'E2', type: 'INITIAL' }],
    positions: [entry('E1', '2026-11-01T10:00:00.000Z', { unitId: 'U1', position: 'Gaveta 3' }),
      entry('E2', '2026-10-01T10:00:00.000Z', { unitId: 'U1', position: 'Gaveta 4' }, { origin: 'initial' })] };

  // Recebimento mais recente vence; outro produto não interfere; sem produto, nada.
  let last = ctx.farmaciaLastProductLocation(base, 'P1');
  assert.equal(last.label, 'IPS AF-01 → Gaveta 3');
  assert.deepEqual(JSON.parse(JSON.stringify(last.locationRef)), { unitId: 'U1', position: 'Gaveta 3' });
  assert.equal(last.status, 'active');
  assert.equal(ctx.farmaciaLastProductLocation(base, 'P2'), null);
  assert.equal(ctx.farmaciaLastProductLocation(base, ''), null);
  assert.equal(ctx.farmaciaLastLocationMessage(last), 'Última localização deste produto: IPS AF-01 → Gaveta 3.');
  assert.match(ctx.farmaciaLastLocationMessage(null), /Sem localização anterior/);

  // Transferência integral posterior da entrada antiga passa a ser a mais recente.
  const transferred = JSON.parse(JSON.stringify(base));
  transferred.positions[1].locationRef = { unitId: 'U1', position: 'Gaveta 3' };
  transferred.positions[1].location = 'IPS AF-01 → Gaveta 3';
  transferred.positions[0].locationRef = { unitId: 'U1', position: 'Gaveta 4' };
  transferred.positions[0].location = 'IPS AF-01 → Gaveta 4';
  transferred.movements.push({ id: 'M1', type: 'MOVEMENT', registeredAt: '2026-12-01T10:00:00.000Z', data: { action: 'transfer', positionId: 'E2' } });
  assert.equal(ctx.farmaciaLastProductLocation(transferred, 'P1').label, 'IPS AF-01 → Gaveta 3');

  // Retorno do participante (quarentena) não é sugerido, mesmo sendo o mais recente.
  const withReturn = JSON.parse(JSON.stringify(base));
  withReturn.positions.push(entry('R1', '2026-12-05T10:00:00.000Z', { unitId: 'U3', position: 'Quarentena' }, { origin: 'return', returned: true }));
  assert.equal(ctx.farmaciaLastProductLocation(withReturn, 'P1').label, 'IPS AF-01 → Gaveta 3');

  // Chegada de transporte e revalidação contam; saldo físico zerado perde para registro com saldo.
  const lifecycle = JSON.parse(JSON.stringify(base));
  lifecycle.positions.push(entry('T1', '2026-12-02T10:00:00.000Z', { unitId: 'U1', position: 'Gaveta 4' }, { origin: 'transport' }));
  assert.equal(ctx.farmaciaLastProductLocation(lifecycle, 'P1').label, 'IPS AF-01 → Gaveta 4');
  lifecycle.positions[2].physical = 0;
  assert.equal(ctx.farmaciaLastProductLocation(lifecycle, 'P1').label, 'IPS AF-01 → Gaveta 3');

  // Equipamento em manutenção: rótulo histórico sem locationRef para pré-seleção.
  const inactive = JSON.parse(JSON.stringify(base));
  inactive.positions.push(entry('E3', '2026-12-03T10:00:00.000Z', { unitId: 'U2', position: 'Prateleira 1' }));
  last = ctx.farmaciaLastProductLocation(inactive, 'P1');
  assert.equal(last.label, 'IPS RB-02 → Prateleira 1');
  assert.equal(last.locationRef, null);
  assert.equal(last.status, 'unavailable');
  assert.match(ctx.farmaciaLastLocationMessage(last), /manutenção ou indisponível/);

  // Equipamento excluído ou posição removida do catálogo.
  const deleted = JSON.parse(JSON.stringify(inactive));
  deleted.storageUnits[1].deleted = true;
  assert.equal(ctx.farmaciaLastProductLocation(deleted, 'P1').status, 'missing');

  // Legado sem locationRef: só o rótulo histórico.
  const legacy = JSON.parse(JSON.stringify(base));
  legacy.positions.push(entry('E4', '2026-12-04T10:00:00.000Z', null));
  last = ctx.farmaciaLastProductLocation(legacy, 'P1');
  assert.equal(last.label, 'Armário antigo');
  assert.equal(last.locationRef, null);
  assert.equal(last.status, 'legacy');
});
