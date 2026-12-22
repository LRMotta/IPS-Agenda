'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readProjectFile } = require('./helpers/load-app-script');

// Carrega o script do ciclo inteiro (só declara variáveis e funções) com as dependências de outros arquivos simuladas.
function cliente(data, overrides = {}) {
  const fonte = readProjectFile('IndexFarmaciaCiclo.html');
  const script = fonte.slice(fonte.indexOf('<script>') + 8, fonte.lastIndexOf('</script>'));
  const ctx = vm.createContext({
    esc: (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';'),
    FARMACIA_STOCK: { studyId: 'P1', data },
    FARMACIA_VENCE_EM_BREVE_DIAS: 30,
    farmaciaStockDate: (d) => String(d).split('-').reverse().join('/'),
    farmaciaStockNumber: (n) => String(n),
    farmaciaStockQuantity: (n, unit) => n + ' ' + unit + (n === 1 ? '' : 's'),
    farmaciaLotLabel: (lot) => lot || 'Sem lote',
    farmaciaMaterialUsePending: () => false,
    farmaciaTable: (headers, rows) => '<table><thead><tr>' + headers.map((h) => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' + rows + '</tbody></table>',
    farmaciaDocumentButton: (id, lot, label, cls) => '<button class="' + (cls || 'btn-txt') + '" data-document-id="' + id + '">' + (label || 'Imprimir registro') + '</button>',
    farmaciaDocumentPerson: (email) => email === 'farm@example.invalid' ? 'Farmacêutica Demo · CRF-RS 123' : email,
    Intl,
    ...overrides
  });
  vm.runInContext(script, ctx);
  return ctx;
}

const event = (id, data, author = 'farm@example.invalid') => ({ id, type: 'LIFECYCLE', author, registeredAt: '2026-10-26T12:00:00.000Z', data });

function dados(extra = []) {
  return {
    configured: true, farmaciaAccess: 'manage',
    products: [{ id: 'PR1', name: 'Medicamento fictício', unit: 'comprimido', category: 'medicine', supplySource: 'sponsor' }],
    positions: [{ id: 'IN1', productId: 'PR1', lot: 'DEMO-001', kit: 'KIT-0042', available: 10, physical: 10 }],
    movements: [
      event('FLC-aaaa1111-0000-4000-8000-000000000001', { action: 'dispense', positionId: 'IN1', quantity: 30, participantId: 'CAD-014', participantLabel: 'DEMO-014', visit: 'C2D1', occurredOn: '2026-10-15', prescription: 'PRESC-1', platformReference: 'IRT-9' }),
      event('FLC-bbbb2222-0000-4000-8000-000000000002', { action: 'return', positionId: 'IN1', dispenseId: 'FLC-aaaa1111-0000-4000-8000-000000000001', quantity: 5, occurredOn: '2026-10-25', returnTo: 'stock', returnKind: 'not_administered' }),
      event('FLC-cccc3333-0000-4000-8000-000000000003', { action: 'return', positionId: 'IN1', dispenseId: 'FLC-ffff9999-0000-4000-8000-00000000dead', quantity: 2, occurredOn: '2026-10-26' }, 'sem.cadastro@example.invalid'),
      event('FLC-dddd4444-0000-4000-8000-000000000004', { action: 'transport_departure', positionId: 'IN1', dispenseId: 'FLC-aaaa1111-0000-4000-8000-000000000001', operation: 'administration', quantity: 3, occurredOn: '2026-10-20', departureTime: '09:00', origin: 'Farmácia', destination: 'Centro de infusão' }),
      event('FLC-eeee5555-0000-4000-8000-000000000005', { action: 'transport_arrival', positionId: 'IN1', departureId: 'FLC-dddd4444-0000-4000-8000-000000000004', occurredOn: '2026-10-20', arrivalTime: '09:40' }),
      event('FLC-ffff6666-0000-4000-8000-000000000006', { action: 'transport_departure', positionId: 'IN1', operation: 'storage', quantity: 4, occurredOn: '2026-10-26', departureTime: '14:00', origin: 'IPS AF-01 → Gaveta 12', destination: 'IPS RB-02 → Gaveta 1' })
    ].concat(extra)
  };
}

// Linhas da tabela sem a coluna Ações (a única que pode carregar o identificador, em atributo, para abrir o documento).
function linhas(html) {
  return [...html.matchAll(/<tr data-cycle-row[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => {
    const cells = [...m[1].matchAll(/<td>([\s\S]*?)<\/td>/g)].map((c) => c[1]);
    return { cells, semAcoes: cells.slice(0, -1).join(''), texto: cells.slice(0, -1).join(' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() };
  });
}

test('retornos: vínculo mostra participante, visita e a dispensação de origem, nunca o ID FLC-', () => {
  const c = cliente(dados());
  const html = c.farmaciaCycleListHtml('return');
  assert.match(html, /<th>Participante \/ Visita<\/th>/);
  assert.doesNotMatch(html, /<th>Vínculo<\/th>/);
  const [semOrigem, comOrigem] = linhas(html);
  assert.equal(comOrigem.cells[2], '<strong>DEMO-014</strong><span class="reg-sub">Visita C2D1</span><span class="reg-sub">Dispensado em 15/10/2026 · Prescrição PRESC-1 · IRT IRT-9</span>');
  assert.match(comOrigem.cells[3], /chip-blue">Não administrado/);
  assert.match(comOrigem.cells[3], /chip-green">Voltou ao estoque/);
  assert.doesNotMatch(comOrigem.semAcoes, /FLC-/);
  // Dispensação de origem fora do que foi carregado: aviso humano, sem o identificador.
  assert.match(semOrigem.cells[2], /Dispensação de origem não localizada/);
  assert.doesNotMatch(semOrigem.semAcoes, /FLC-/);
  assert.match(semOrigem.cells[3], /chip-gray">Segregado/);
  // Responsável: nome e registro do cadastro; sem cadastro, o e-mail quebra só depois do @.
  assert.match(comOrigem.cells[4], /Farmacêutica Demo<span class="reg-sub">CRF-RS 123<\/span>/);
  assert.match(semOrigem.cells[4], /sem\.cadastro<wbr>@example\.invalid/);
});

test('dispensações: participante em destaque, kit em cápsula, medalhão e referências; busca sem ícones nem IDs', () => {
  const c = cliente(dados());
  const [linha] = linhas(c.farmaciaCycleListHtml('dispense'));
  assert.match(linha.cells[0], /^<span class="reg-assunto farmacia-evento farmacia-ev-blue"><span class="material-symbols-outlined" aria-hidden="true">medication<\/span><span><strong>Dispensação<\/strong><span class="reg-sub farmacia-num">15\/10\/2026<\/span><span class="reg-sub farmacia-num">Prescrição PRESC-1 · IRT IRT-9<\/span>/);
  assert.equal(linha.cells[1], '<strong>Medicamento fictício</strong><span class="reg-sub">Lote DEMO-001 · <span class="farmacia-kit">Kit KIT-0042</span></span>');
  assert.equal(linha.cells[2], '<strong>DEMO-014</strong><span class="reg-sub">Visita C2D1</span>');
  assert.match(linha.cells[3], /^<strong class="farmacia-num">30 comprimidos<\/strong>/);
  assert.match(linha.cells[5], /class="tc-acao"/);
  assert.doesNotMatch(linha.semAcoes, /FLC-/);
});

test('transporte: trajeto, finalidade e participante da dispensação; saída pendente com "Registrar chegada" em .tc-acao', () => {
  const c = cliente(dados());
  const html = c.farmaciaCycleListHtml('transport');
  assert.match(html, /<th>Trajeto \/ Finalidade<\/th>/);
  const [pendente, chegada, saida] = linhas(html);
  assert.equal(chegada.cells[2], '<strong>Farmácia → Centro de infusão</strong><span class="reg-sub">Administração · DEMO-014 · Visita C2D1</span>');
  assert.match(chegada.cells[0], /farmacia-ev-green.*Chegada do transporte.*20\/10\/2026 · 09:40/);
  // A chegada não tem quantidade própria: vale a da saída.
  assert.match(chegada.cells[3], /<strong class="farmacia-num">3 comprimidos<\/strong>/);
  assert.equal(saida.cells[2], chegada.cells[2]);
  assert.equal(pendente.cells[2], '<strong>IPS AF-01 → Gaveta 12 → IPS RB-02 → Gaveta 1</strong><span class="reg-sub">Armazenamento</span>');
  assert.match(pendente.cells[0], /farmacia-ev-amber/);
  assert.match(pendente.cells[3], /chip-orange">Aguardando chegada/);
  assert.match(pendente.cells[5], /class="tc-acao reg-acao-primaria" data-reference="FLC-ffff6666-0000-4000-8000-000000000006"[^>]*><span class="material-symbols-outlined" aria-hidden="true">task_alt<\/span>Registrar chegada/);
  for (const linha of [pendente, chegada, saida]) assert.doesNotMatch(linha.semAcoes, /FLC-/);
  assert.doesNotMatch(chegada.cells[3], /Aguardando chegada/);
});

test('estoque Geral: estudo do participante entra no subtítulo do retorno', () => {
  const data = dados();
  data.movements[0].data.participantStudyLabel = 'Estudo X – ABC-123';
  const c = cliente(data);
  c.FARMACIA_STOCK.studyId = '@IPS_COMMON';
  const comOrigem = linhas(c.farmaciaCycleListHtml('return'))[1];
  assert.match(comOrigem.cells[2], /<span class="reg-sub">Estudo X – ABC-123 · Visita C2D1<\/span>/);
});

test('listas do ciclo: barra única com busca, período e ação; sem h2 repetindo a aba; nota de rodapé', () => {
  const c = cliente(dados());
  const html = c.farmaciaCycleListHtml('dispense');
  assert.match(html, /^<div class="toolbar-card farmacia-cycle-toolbar"><div class="farmacia-cycle-filtros" role="search">/);
  assert.match(html, /<label for="farmaciaCycleFrom">De<\/label>/);
  assert.match(html, /data-cycle-action="dispense"[^>]*>.*Registrar dispensação/);
  assert.doesNotMatch(html, /<h2>/);
  assert.match(html, /<div class="table-card farmacia-cycle-lista"><table>[\s\S]*<p class="farmacia-cycle-nota">Medicamento e material entregues/);
  // Sem registros: a barra segue com a ação, sem busca.
  const vazio = cliente({ ...dados(), movements: [] }).farmaciaCycleListHtml('dispense');
  assert.doesNotMatch(vazio, /farmaciaCycleSearch/);
  assert.match(vazio, /Registrar dispensação[\s\S]*Nenhum registro nesta área/);
});

test('abas e indicadores: só as abas do escopo; apoio com vencimento próximo e vencidos × retornados', () => {
  const data = dados();
  data.positions.push(
    { id: 'P2', productId: 'PR1', lot: 'L2', available: 4, physical: 4, blocked: 0, expiry: '2026-10-30' },
    { id: 'P3', productId: 'PR1', lot: 'L3', available: 0, physical: 2, blocked: 2, expired: true, expiry: '2026-01-31' },
    { id: 'P4', productId: 'PR1', lot: 'L4', available: 0, physical: 1, blocked: 1, returned: true, expiry: '2027-01-31' });
  const c = cliente(data);
  c.farmaciaCycleToday = () => '2026-10-26';
  assert.deepEqual(Array.from(c.farmaciaCycleTabs(), (t) => t[0]), ['overview', 'cycle', 'dispense', 'return', 'participant', 'destination', 'transport', 'protocol', 'report']);
  const html = c.farmaciaCycleIndicatorsHtml(data.positions);
  assert.match(html, /data-filter="available"[^>]*><span class="stat-value">2<\/span><span class="stat-label">Disponível<\/span><span class="proj-stat-sub"><b class="farmacia-sub-aviso">1<\/b> vence em ≤ 30 dias<\/span>/);
  assert.match(html, /data-filter="blocked"[^>]*><span class="stat-value">2<\/span><span class="stat-label">Quarentena \/ bloqueio<\/span><span class="proj-stat-sub"><b class="farmacia-sub-alerta">1<\/b> vencido · <b>1<\/b> retornado<\/span>/);
  assert.equal((html.match(/class="stat-card /g) || []).length, 7);
  assert.match(html, /data-filter="pending"[^>]*><span class="stat-value">0<\/span><span class="stat-label">Aguardando avaliação<\/span><span class="proj-stat-sub">lotes \/ kits<\/span>/);
  c.FARMACIA_STOCK.studyId = '@IPS_COMMON';
  assert.deepEqual(Array.from(c.farmaciaCycleTabs(), (t) => t[1]), ['Estoque', 'Ciclo do lote', 'Dispensações', 'Retornos do participante', 'Participantes', 'Pedidos de compra', 'Relatório de consumo']);
});
