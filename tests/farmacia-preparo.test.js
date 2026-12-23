'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readProjectFile, runFiles } = require('./helpers/load-app-script');
const { FakeSpreadsheet } = require('./helpers/fake-spreadsheet');
const { skylineRows, skylineTsv, prepContent, prepLine } = require('./helpers/farmacia-preparo-fixture');

// Protocolo e ficha de preparo (21/12/2026): substituem o cabeçalho da planilha de dispensação de cada projeto.
const COMMON = '@IPS_COMMON';
const plain = (value) => JSON.parse(JSON.stringify(value));

function servidor() {
  const ss = new FakeSpreadsheet({}), state = { uuid: 0, access: 'manage', locks: [], inside: false, permissions: [] };
  const server = runFiles(['FarmaciaEstoque.gs', 'FarmaciaLocais.gs', 'FarmaciaCatalogActions.gs', 'FarmaciaAjustes.gs', 'FarmaciaCompras.gs', 'FarmaciaPreparo.gs'], {
    Utilities: { getUuid: () => 'test-' + (++state.uuid) }, FARMACIA_COMMON_SCOPE_: COMMON, getCodexSpreadsheet_: () => ss
  });
  server.farmaciaToday_ = () => '2026-12-21';
  server.farmaciaLedgerSheetName_ = (studyId) => 'Ledger_' + studyId;
  server.codexWithDocumentLock_ = (label, fn, options) => { state.locks.push([label, options && options.lockScope]); state.inside = true; try { return fn(); } finally { state.inside = false; } };
  server.farmaciaContext_ = (studyId, restricted, permission, snapshot) => {
    state.permissions.push([permission, state.inside]);
    const levels = ['none', 'read', 'operate', 'manage'];
    if (typeof restricted !== 'boolean' || studyId === 'PROIBIDO' || levels.indexOf(state.access) < levels.indexOf(permission)) throw new Error('Seu usuário não tem permissão para esta ação na Farmácia.');
    if (snapshot) snapshot.users = { 'farm@example.invalid': { name: 'Farmacêutica Demo', registroProfissional: 'CRF-RS 1' } };
    return { ss, studyId, restricted, access: { userEmail: 'farm@example.invalid', farmaciaAccess: state.access } };
  };
  server.farmaciaReadLocations_ = () => ({ units: [] });
  let seq = 0;
  const save = (data, extra = {}) => server.salvarProtocoloPreparoFarmacia({ studyId: 'P1', restricted: false, requestId: 'prep-request-' + String(++seq).padStart(4, '0'), data: { revision: '', reason: '', content: prepContent(), ...data }, ...extra });
  const view = (studyId = 'P1', restricted = false) => server.getFarmaciaEstoque(studyId, restricted).prepProtocol;
  const rows = () => (ss.getSheetByName('Ledger_P1') || { rows: [] }).rows.length;
  return { server, state, save, view, rows };
}

test('protocolo: grava versões append-only com autor, data e motivo, sob o lock da Farmácia', () => {
  const f = servidor();
  assert.equal(f.view(), null);
  const first = f.save();
  assert.deepEqual(plain(f.state.locks), [['farmacia-prep-protocol', 'farmacia']]);
  assert.deepEqual(f.state.permissions[f.state.permissions.length - 1], ['manage', true], 'autoriza dentro da seção protegida');
  assert.equal(first.version, 1);
  const second = f.save({ revision: first.id, reason: 'Manual v4.0', content: prepContent({ manualVersion: 'v4.0' }) });
  const view = f.view();
  assert.equal(view.id, second.id);
  assert.equal(view.version, 2);
  assert.equal(view.content.manualVersion, 'v4.0');
  assert.equal(view.author, 'farm@example.invalid');
  assert.deepEqual(plain(view.history.map((h) => [h.version, h.reason])), [[2, 'Manual v4.0'], [1, '']]);
  assert.equal(f.rows(), 3, 'cabeçalho e duas revisões: nada é reescrito');
  assert.equal(f.server.getFarmaciaEstoque('P1', false).authors['farm@example.invalid'].name, 'Farmacêutica Demo');
});

test('protocolo: só quem gerencia grava, por estudo e classe, e o estoque Geral não tem', () => {
  const f = servidor();
  for (const access of ['read', 'operate']) { f.state.access = access; assert.throws(() => f.save(), /não tem permissão/); }
  f.state.access = 'manage';
  assert.throws(() => f.save({}, { studyId: 'PROIBIDO' }), /não tem permissão/);
  assert.throws(() => f.save({}, { studyId: COMMON }), /estoque Geral não tem/);
  assert.equal(f.rows(), 0);
  f.save();
  assert.equal(f.view('P1', true), null, 'a consulta restrita não herda o protocolo da comum');
  assert.equal(f.view('P2'), null);
  f.state.access = 'read';
  assert.equal(f.view().version, 1, 'quem lê o estudo consulta o protocolo');
});

test('protocolo: revisão obsoleta, motivo ausente, gravação sem mudança e repetição do requestId', () => {
  const f = servidor();
  const first = f.save({}, { requestId: 'prep-repeat-0001' });
  assert.deepEqual(plain(f.save({}, { requestId: 'prep-repeat-0001' })), { ok: true, id: first.id, repeated: true });
  assert.throws(() => f.save({ content: prepContent({ notes: 'outra' }) }, { requestId: 'prep-repeat-0001' }), /já foi usada com outros dados/);
  assert.throws(() => f.save({ content: prepContent({ notes: 'outra' }) }), /mudou\. Atualize/);
  assert.throws(() => f.save({ revision: first.id, content: prepContent({ notes: 'outra' }) }), /motivo da revisão/);
  assert.throws(() => f.save({ revision: first.id, reason: 'x' }), /Nenhum campo do protocolo foi alterado/);
  assert.equal(f.rows(), 2);
});

test('protocolo: valida tudo antes da primeira escrita', () => {
  const f = servidor();
  const invalid = [
    [{ requiresPreparation: null }, /exige preparo/], [{ worksheetMode: '' }, /tipo de worksheet/],
    [{ worksheetMode: 'sponsor', worksheetReference: '' }, /referência do worksheet do patrocinador/],
    [{ logType: 'papel' }, /tipo de LOG/], [{ showArm: 'sim' }, /braço/], [{ effectiveOn: '31/12/2026' }, /data de vigência/],
    [{ lines: [] }, /ao menos uma linha/], [{ lines: [prepLine({ medicine: '' })] }, /o medicamento na linha 1/],
    [{ lines: [prepLine({ doubleCheck: null })] }, /dupla checagem na linha 1/], [{ lines: [prepLine({ supplies: [''] })] }, /insumo na linha 1/],
    [{ lines: Array.from({ length: 21 }, () => prepLine()) }, /até 20 linhas/], [{ notes: 'x'.repeat(1001) }, /observação geral/],
    [{ notes: 'a\u0007b' }, /caracteres inválidos/],
    [{ lines: Array.from({ length: 20 }, () => prepLine({ reconstitution: 'x'.repeat(500), stability: 'x'.repeat(500), requiredTimes: 'x'.repeat(500), supplies: Array.from({ length: 30 }, () => 'y'.repeat(100)) })) }, /grande demais/]
  ];
  for (const [change, message] of invalid) assert.throws(() => f.save({ content: prepContent(change) }), message);
  assert.equal(f.rows(), 0);
  // Worksheet do patrocinador dispensa linhas de instrução.
  assert.equal(f.save({ content: prepContent({ worksheetMode: 'sponsor', worksheetReference: 'Annex 2 v04', lines: [] }) }).ok, true);
});

// ── Cliente ──
function cliente({ content = prepContent(), data = {}, studyId = 'P1' } = {}) {
  const script = (file) => { const s = readProjectFile(file); return s.slice(s.indexOf('<script>') + 8, s.lastIndexOf('</script>')); };
  const ctx = vm.createContext({
    esc: (v) => String(v === undefined || v === null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    document: { querySelector: () => null }, Intl,
    CURRENT_ACCESS: { ok: true, name: 'Emissor Demo', email: 'emissor@example.invalid' },
    farmaciaStockDate: (d) => String(d).split('-').reverse().join('/'),
    farmaciaStockQuantity: (n, unit) => n + ' ' + unit,
    farmaciaLotLabel: (lot) => lot || 'Sem lote',
    farmaciaRangeLabel: (s) => s ? s.min + ' a ' + s.max + ' °C' : 'Faixa não definida',
    farmaciaCurrentStudyLabel: () => 'SKYLINE-UC – SPY123-201',
    FARMACIA_STOCK: { studyId, restricted: false, data: {
      configured: true, farmaciaAccess: 'manage', study: { nome: 'SKYLINE-UC', codigo: 'SPY123-201' },
      prepProtocol: content && { id: 'FPP-1', version: 3, registeredAt: '2026-12-21T12:00:00.000Z', author: 'farm@example.invalid', content, history: [{ version: 3, registeredAt: '2026-12-21T12:00:00.000Z', author: 'farm@example.invalid', reason: '' }] },
      products: [{ id: 'PR1', name: 'SPY fictício', presentation: 'Frasco', unit: 'frasco', category: 'medicine', storage: { min: 2, max: 8 } }, { id: 'PR2', name: 'Diário', unit: 'unidade', category: 'material' }],
      positions: [{ id: 'IN1', productId: 'PR1', lot: 'L-1', kit: 'K-77', expiry: '2027-08-31' }, { id: 'IN2', productId: 'PR1', lot: 'L-2', kit: 'K-78', expiry: '2027-09-30' }, { id: 'IN3', productId: 'PR2', lot: '' }],
      movements: [['FLC-aaaa1111-0000', 'IN1'], ['FLC-bbbb2222-0000', 'IN2'], ['FLC-cccc3333-0000', 'IN3']].map(([id, positionId]) => ({ id, type: 'LIFECYCLE', author: 'farm@example.invalid', registeredAt: '2026-12-21T12:00:00.000Z',
        data: { action: 'dispense', guideId: 'guia-demo-0001', positionId, quantity: 1, participantId: 'CAD-NOME-INTERNO', participantName: 'Nome Que Não Pode Sair', participantLabel: 'BR-014', visit: 'W0', occurredOn: '2026-12-21', platformReference: 'IRT-9' } })),
      ...data
    } }
  });
  ctx.farmaciaProductTempIcon = (t) => '<span class="material-symbols-outlined" aria-hidden="true">' + (t === 'frozen' ? 'severe_cold' : 'ac_unit') + '</span>'; // de IndexFarmaciaViewScripts.html
  for (const file of ['IndexFarmaciaCiclo.html', 'IndexFarmaciaPreparo.html', 'IndexFarmaciaDocumentos.html']) vm.runInContext(script(file), ctx);
  return ctx;
}

test('importação: TSV da planilha preenche cabeçalho, as duas linhas e a documentação', () => {
  const c = cliente(), r = plain(c.farmaciaPrepParse(skylineTsv()));
  assert.equal(r.title, 'SKYLINE-UC');
  assert.equal(c.farmaciaPrepTitleMatches(r.title), true);
  assert.equal(c.farmaciaPrepTitleMatches('CROSSING'), false);
  assert.deepEqual(r.content, { requiresPreparation: true, preparationSite: 'IPS', routes: 'Infusão EV + SC', schedule: 'W0 e W4 - EV | Demais weeks - SC', cycles: '97 weeks',
    worksheetMode: 'ips', labelRule: 'Colar etiqueta', labelNote: 'Na folha de dispensação (e-mail). · Somente etiqueta da caixa.', irtSystem: 'Suvoda', logType: 'both', logDescription: 'Subject e Accountability',
    evolution: 'Descrever preparo e destruição dos frascos.', notes: 'Preencher no Suvoda "On site destruction" após monitoria e reconciliação' });
  assert.equal(r.lines.length, 2);
  assert.deepEqual(r.lines[0], { medicine: 'SPY 001 ou SPY 002\nou SPY 003 ou PBO', dose: '300mg ou 360mg ou 400mg', presentation: 'Fr para sol. injetável', diluent: 'Cloreto de sódio 0,9% ou Glicose 5%', reconstitution: 'N/A',
    equilibrationTime: '30 min', infusionSet: 'COM filtro 0,2 micra', infusionTime: '1h (EV)', storage: '2º a 8º C', stability: '4h T.A OU 24h REF', concentration: 'N/A', requiredTimes: 'Refrigerador e diluição' });
  assert.equal(r.lines[1].requiredTimes, 'Punção do 1º frasco');
  assert.deepEqual(r.unrecognized, []);
  assert.equal(r.ignored, 0);
});

test('importação: CSV com vírgula ou ponto e vírgula e JSON de linhas dão o mesmo resultado do TSV', () => {
  const c = cliente(), rows = skylineRows(), expected = plain(c.farmaciaPrepParse(skylineTsv()));
  const csv = (d) => rows.map((row) => row.map((v) => /["\n,;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v).join(d)).join('\r\n');
  assert.deepEqual(plain(c.farmaciaPrepParse('\ufeff' + csv(','))), expected);
  assert.deepEqual(plain(c.farmaciaPrepParse(csv(';'))), expected);
  assert.deepEqual(plain(c.farmaciaPrepParse(JSON.stringify(rows))), expected);
});

test('importação: dispensações abaixo do bloco nunca são lidas nem exibidas', () => {
  const c = cliente(), below = [['', '', 'DISPENSAÇÕES'], ['Participante', 'Medicamento:', 'Obs.:'], ['Fulana de Tal', 'SPY 001', 'segredo']];
  const semObservacao = skylineRows().slice(0, -1);
  const semDocumentacao = skylineRows().slice(0, 9);
  for (const base of [skylineRows(), semObservacao, semDocumentacao]) {
    const r = plain(c.farmaciaPrepParse(JSON.stringify(base.concat(below))));
    assert.equal(r.ignored, 3);
    assert.equal(r.lines.length, 2);
    assert.doesNotMatch(JSON.stringify(r), /Fulana|segredo/);
  }
});

test('importação: worksheet do patrocinador, valores desconhecidos e formato inválido', () => {
  const c = cliente(), rows = skylineRows();
  rows[2][1] = 'Depende'; rows[6][11] = 'Coluna nova'; rows[11][1] = 'Annex 2 v04'; rows[14][1] = 'Planilha';
  const r = plain(c.farmaciaPrepParse(JSON.stringify(rows)));
  assert.equal(r.content.worksheetMode, 'sponsor');
  assert.equal(r.content.worksheetReference, 'Annex 2 v04');
  assert.equal(r.content.requiresPreparation, undefined);
  assert.equal(r.content.logType, undefined);
  assert.deepEqual(r.unrecognized, ['Preparo/manipulação: Depende', 'Linha 1, coluna “Coluna nova”: Refrigerador e diluição', 'Linha 2, coluna “Coluna nova”: Punção do 1º frasco', 'LOGs: Planilha']);
  assert.throws(() => c.farmaciaPrepParse('qualquer\ttexto'), /Formato não reconhecido/);
  assert.throws(() => c.farmaciaPrepParse('   '), /Cole as células/);
  assert.throws(() => c.farmaciaPrepParse('{"a":'), /JSON não pôde ser lido/);
  const object = plain(c.farmaciaPrepParse(JSON.stringify({ ...prepContent(), logType: 'constructor', extra: 'x' })));
  assert.equal(object.content.manualVersion, 'v3.0');
  assert.deepEqual(object.unrecognized, ['logType: constructor', 'extra: x']);
});

test('importação: prévia destaca o vazio, mantém o que a planilha não traz e escapa o conteúdo', () => {
  const current = prepContent({ manualReference: 'Pharmacy Manual', lines: [prepLine({ medicine: 'SPY 001 ou SPY 002 ou SPY 003 ou PBO', route: 'EV', doubleCheck: true, supplies: ['Seringa 3 mL'] })] });
  const c = cliente({ content: current }), snapshot = { action: 'prep_import', revision: 'FPP-1' }, rows = skylineRows();
  rows[0][3] = '<img src=x onerror=alert(1)>'; rows[7][1] = '</textarea><script>alert(2)</script>'; rows[13][3] = '"><svg onload=alert(3)>'; rows[1].push('<b>solto</b>');
  c.farmaciaPrepApplyImport(snapshot, c.farmaciaPrepParse(JSON.stringify(rows)), current);
  const { content, importInfo } = plain(snapshot);
  assert.equal(content.manualReference, 'Pharmacy Manual');
  assert.equal(content.lines.length, 2);
  assert.deepEqual([content.lines[0].route, content.lines[0].doubleCheck, content.lines[0].supplies], ['EV', true, ['Seringa 3 mL']]);
  assert.deepEqual([content.lines[1].route, content.lines[1].doubleCheck], ['', null], 'nada é inferido na linha nova');
  assert.equal(importInfo.imported.manualReference, undefined);
  const html = c.farmaciaPrepFormHtml(snapshot);
  assert.doesNotMatch(html, /<img|<script|<svg|<b>solto/i);
  assert.match(html, /Prévia da importação: nada foi gravado ainda/);
  assert.match(html, /Confira o estudo/);
  assert.match(html, /farmacia-prep-marca"><label class="field-label" for="farmaciaPrep-manualReference">[\s\S]*?mantido da versão atual/);
  assert.match(html, /farmacia-prep-marca"><label class="field-label" for="farmaciaPrep-cycleInterval">[\s\S]*?Vazio na importação/);
  assert.match(html, /<div class="field"><label class="field-label" for="farmaciaPrep-irtSystem">/);
  assert.match(html, /name="confirmed" type="checkbox" required/);
});

test('importação: linha herda via, dupla checagem e insumos do par certo, mesmo reordenada', () => {
  const c = cliente(), importar = (current, rows) => {
    const snapshot = {}; c.farmaciaPrepApplyImport(snapshot, c.farmaciaPrepParse(JSON.stringify(rows)), current);
    return plain(snapshot.content.lines).map((l) => [l.route, l.doubleCheck, l.supplies]);
  };
  const rows = skylineRows(), base = {}; c.farmaciaPrepApplyImport(base, c.farmaciaPrepParse(JSON.stringify(rows)), null);
  const [ev, sc] = plain(base.content.lines);
  const current = prepContent({ lines: [{ ...ev, route: 'EV', doubleCheck: true, supplies: ['Equipo'] }, { ...sc, route: 'SC', doubleCheck: false, supplies: ['Seringa'] }] });
  const EV = ['EV', true, ['Equipo']], SC = ['SC', false, ['Seringa']], VAZIA = ['', null, []];
  assert.deepEqual(importar(current, rows), [EV, SC]);
  const trocada = skylineRows(); [trocada[7], trocada[8]] = [trocada[8], trocada[7]]; trocada[8][5] = '45 min';
  assert.deepEqual(importar(current, trocada), [SC, EV], 'mesmo medicamento em ordem trocada, com um campo revisado');
  const nova = skylineRows(); nova.splice(7, 0, ['Outro produto', '10 mg']);
  assert.deepEqual(importar(current, nova), [VAZIA, EV, SC], 'linha nova no topo');
  const ambigua = prepContent({ lines: [{ ...ev, route: 'EV' }, { ...ev, route: 'SC' }] });
  assert.deepEqual(importar(ambigua, rows)[0], VAZIA, 'sem par único nada é herdado');
});

test('aba: consulta mostra versão, linhas e histórico; edição só para quem gerencia', () => {
  const c = cliente();
  let html = c.farmaciaPrepViewHtml();
  assert.match(html, /<b>Versão 3<\/b>/);
  assert.match(html, /Editar protocolo/);
  assert.match(html, /Importar da planilha/);
  c.FARMACIA_STOCK.data.farmaciaAccess = 'operate';
  html = c.farmaciaPrepViewHtml();
  assert.doesNotMatch(html, /Editar protocolo|Importar da planilha/);
  c.FARMACIA_STOCK.data.prepProtocol = null;
  assert.match(c.farmaciaPrepViewHtml(), /ainda não cadastrou/);
  assert.match(cliente({ content: prepContent({ worksheetMode: 'sponsor', worksheetReference: 'Annex 2 v04' }) }).farmaciaPrepViewHtml(), /Usar Annex 2 v04 do patrocinador[\s\S]*não gera a Ficha de preparo IPS/);
});

test('ficha: reúne os medicamentos da guia, sem material, IDs internos, e-mail ou nome do participante', () => {
  const c = cliente(), html = c.farmaciaPrepSheetHtml('FLC-aaaa1111-0000', 0);
  const text = html.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(text, /Nº GUIADEMO · Protocolo de preparo versão 3 · Modelo da ficha v1/);
  for (const part of ['BR-014', 'W0', '21/12/2026', 'K-77', 'K-78', 'L-1', 'L-2', '31/08/2027', '2 a 8 °C', 'IRT-9', 'Refrigerador e diluição', 'Seringa Luer Lock 3 mL', 'BUD / limite de uso', 'Colar aqui a etiqueta', 'Destruído', 'Quarentena', 'Rejeitado / Descartado', 'Operador', 'Revisor / Dupla checagem', 'Obrigatória no protocolo', 'Nome legível / CRF', 'Proibido corretivo líquido']) assert.ok(text.includes(part), part);
  assert.doesNotMatch(html, /FLC-|FPP-|CAD-NOME|Nome Que|Diário|@example|guia-demo-0001/);
  assert.match(html, /@page\{margin:12mm 12mm 14mm 25mm\}/);
  assert.match(html, /"Página " counter\(page\) " de " counter\(pages\)/);
  assert.equal(c.farmaciaPrepSheetHtml('FLC-cccc3333-0000', 0), html, 'qualquer item da guia abre a mesma ficha');
});

test('ficha: braço só quando o protocolo habilita e linha escolhida entre várias vias', () => {
  assert.doesNotMatch(cliente().farmaciaPrepSheetHtml('FLC-aaaa1111-0000', 0), /Braço/);
  const c = cliente({ content: prepContent({ showArm: true, lines: [prepLine({ route: 'EV' }), prepLine({ route: 'SC', requiredTimes: 'Punção do 1º frasco', supplies: [], doubleCheck: false })] }) });
  const sc = c.farmaciaPrepSheetHtml('FLC-aaaa1111-0000', 1);
  assert.match(sc, /Braço \/ tratamento/);
  assert.match(sc, /Instruções do protocolo: SC · SPY/);
  assert.match(sc, /Punção do 1º frasco/);
  assert.match(sc, /Não exigida no protocolo/);
  assert.doesNotMatch(sc, /Refrigerador e diluição|Seringa Luer/);
  assert.equal(c.farmaciaPrepSheetHtml('FLC-aaaa1111-0000', 5), '');
});

test('ficha: não sai com worksheet do patrocinador, sem protocolo ou no Geral', () => {
  assert.equal(cliente({ content: prepContent({ worksheetMode: 'sponsor', worksheetReference: 'Annex 2 v04' }) }).farmaciaPrepSheetHtml('FLC-aaaa1111-0000', 0), '');
  assert.equal(cliente({ content: null }).farmaciaPrepSheetHtml('FLC-aaaa1111-0000', 0), '');
  const geral = cliente({ studyId: COMMON });
  assert.equal(geral.farmaciaPrepSheetHtml('FLC-aaaa1111-0000', 0), '');
  assert.equal(geral.farmaciaPrepSheetButton('FLC-aaaa1111-0000'), '');
});

test('ficha e consulta escapam o conteúdo do protocolo e do estoque', () => {
  const evil = '<img src=x onerror=alert(1)>', c = cliente({ content: prepContent({ notes: evil, worksheetReference: evil, labelRule: evil, lines: [prepLine({ route: evil, medicine: evil, requiredTimes: evil, supplies: [evil] })] }) });
  c.FARMACIA_STOCK.data.products[0].name = evil;
  c.FARMACIA_STOCK.data.movements.forEach((m) => { m.data.participantLabel = evil; });
  for (const html of [c.farmaciaPrepSheetHtml('FLC-aaaa1111-0000', 0), c.farmaciaPrepViewHtml()]) {
    assert.ok(html.includes('&lt;img'));
    assert.doesNotMatch(html, /<img src=x/);
  }
});

test('aba e ficha exibem N/A e NA como Não aplicável, preservando vazio como Não informado', () => {
  const c = cliente({ content: prepContent({ preparationSite: 'N/A', lines: [prepLine({ diluent: 'N/A', reconstitution: 'NA', concentration: '', requiredTimes: 'N.A.' })] }) });
  const view = c.farmaciaPrepViewHtml();
  assert.match(view, /<dt>Local de preparo padrão<\/dt><dd class="farmacia-cycle-muted">Não aplicável<\/dd>/, 'os blocos de resumo mantêm o campo');
  assert.match(view, /<summary>3 campos não aplicáveis<\/summary><p>Diluente permitido, Reconstituição, Horários obrigatórios a registrar\.<\/p>/);
  assert.doesNotMatch(view, /<dt>(Diluente permitido|Reconstituição|Horários obrigatórios a registrar)<\/dt>/);
  assert.match(view, /<p class="farmacia-prep-na"><b>Não informado:<\/b> Concentração final\.<\/p>/);
  const sheet = c.farmaciaPrepSheetHtml('FLC-aaaa1111-0000', 0);
  assert.match(sheet, /<b>Não aplicável:<\/b> Diluente permitido, Reconstituição, Horários obrigatórios a registrar\./);
  assert.match(sheet, /<dt>Concentração final<\/dt><dd>Não informado<\/dd>/);
  assert.match(sheet, /<dt>Local de preparo<\/dt><dd>Não aplicável<\/dd>/);
  assert.doesNotMatch(sheet, /Obrigatórios no protocolo:/, 'horário N/A não vira obrigação na seção 4');
});

test('card da aba: N/A no rodapé só quando existe, via em chip e card inteiro N/A sem grade vazia', () => {
  const c = cliente(), card = (extra) => c.farmaciaPrepLineCardHtml(prepLine({ reconstitution: 'Água', concentration: '1 mg/mL', ...extra }), 0);
  assert.doesNotMatch(card({}), /farmacia-prep-na/);
  assert.match(card({ supplies: ['N/A'] }), /<b>Não aplicável:<\/b> Insumos padrão\.<\/p>/);
  assert.match(card({ route: 'SC' }), /<strong>SPY 001 ou PBO<\/strong><span class="chip chip-blue farmacia-prep-via"><span class="sr-only">Via: <\/span>SC<\/span>/);
  assert.match(card({ route: '' }), /<strong>Linha 1 · SPY 001 ou PBO<\/strong><span class="chip chip-orange farmacia-prep-check">/);
  assert.match(card({ route: 'N/A' }), /<strong>Linha 1 · SPY[\s\S]*Não aplicável:<\/b> Via de administração\./);
  const all = { supplies: [] };
  for (const key of Object.keys(prepLine())) if (!['medicine', 'doubleCheck', 'supplies'].includes(key)) all[key] = 'N/A';
  assert.doesNotMatch(card(all), /<dl/);
});

test('armazenamento: chip por conservação, pela primeira condição e sem contar proibições', () => {
  const c = cliente();
  for (const [text, expected] of [
    ['REF', 'cold'], ['2º a 8º C', 'cold'], ['2–8 °C', 'cold'], ['2 °C a 8 °C', 'cold'], ['Geladeira', 'cold'], ['Refrigerado (2-8°C). Não congelar.', 'cold'], ['2 a 8 °C; até 30 dias em T.A.', 'cold'], ['Proteger da luz e refrigerar', 'cold'], ['Descongelado, 2 a 8 °C', 'cold'],
    ['Congelador', 'frozen'], ['-20 °C', 'frozen'], ['Entre -25 °C e -15 °C', 'frozen'], ['Freezer; após descongelar, 2 a 8 °C', 'frozen'],
    ['T.A.', 'ambient'], ['TA', 'ambient'], ['15–25 °C', 'ambient'], ['15 °C -25 °C', 'ambient'], ['12 a 18 °C', ''], ['T.A. ou REF', 'ambient'], ['Temperatura ambiente. Não refrigerar ou congelar', 'ambient'], ['Não deve ser congelado', ''], ['Proteger do congelamento', ''], ['Conforme o manual', ''], ['', '']
  ]) assert.equal(c.farmaciaPrepStorageTemp(text), expected, text);
  const long = 'Refrigerado entre 2 °C e 8 °C, <b>protegido da luz</b>';
  assert.match(c.farmaciaPrepStorageHtml('Refrigeração'), /chip-blue[\s\S]*ac_unit<\/span>Refrigeração<\/span>$/);
  assert.match(c.farmaciaPrepStorageHtml(long), /Refrigeração<\/span><span class="farmacia-prep-armazenamento">Refrigerado entre[\s\S]*&lt;b/);
  assert.match(c.farmaciaPrepStorageHtml('Temperatura ambiente'), /chip-gray[\s\S]*device_thermostat<\/span>Temperatura ambiente<\/span>$/);
  assert.equal(c.farmaciaPrepStorageHtml('Conforme o manual'), '');
});

test('siglas de conservação por extenso na consulta, na ficha, na edição e na importação, sem mudar o protocolo lido', () => {
  const content = prepContent({ lines: [prepLine({ storage: 'REF', stability: '4h T.A OU 24h REF', dose: 'TA 10' })] }), c = cliente({ content });
  for (const [text, expected] of [
    ['REF', 'Refrigeração'], ['T.A.', 'Temperatura ambiente'], ['TA', 'Temperatura ambiente'], ['T.A. ou REF', 'Temperatura ambiente ou refrigeração'],
    ['4h T.A OU 24h REF', '4h em temperatura ambiente OU 24h em refrigeração'], ['2 a 8 °C; até 30 dias em T.A.', '2 a 8 °C; até 30 dias em temperatura ambiente'],
    ['Até 4h em T.A. Não congelar', 'Até 4h em temperatura ambiente. Não congelar'], ['Ver ref. 3 do manual', 'Ver ref. 3 do manual'], ['REF: 123', 'REF: 123'], ['TABELA 2', 'TABELA 2'], ['N/A', 'N/A'], ['', '']
  ]) { assert.equal(c.farmaciaPrepTempText(text), expected, text); assert.equal(c.farmaciaPrepTempText(expected), expected, 'repetir não altera'); }
  const view = c.farmaciaPrepViewHtml();
  assert.match(view, /ac_unit<\/span>Refrigeração<\/span>/);
  assert.match(view, /4h em temperatura ambiente OU 24h em refrigeração/);
  assert.match(view, /<dd>TA 10<\/dd>/, 'só os campos de temperatura');
  const importar = (current) => { const s = {}; c.farmaciaPrepApplyImport(s, { title: '', content: {}, lines: [{ medicine: 'SPY 001 ou PBO', storage: 'T.A.' }], unrecognized: [], ignored: 0 }, current); return s.content.lines[0]; };
  assert.equal(importar(null).storage, 'Temperatura ambiente');
  assert.deepEqual([importar(content).storage, importar(content).stability], ['Temperatura ambiente', '4h em temperatura ambiente OU 24h em refrigeração']);
  assert.equal(content.lines[0].storage, 'REF', 'a versão gravada não é reescrita');
});

test('manual na barra da versão e contatos com links só quando o formato permite', () => {
  const c = cliente(), contact = (email, phone) => c.farmaciaPrepContactHtml({ email, phone });
  assert.match(c.farmaciaPrepViewHtml(), /farmacia-prep-manual">Manual: <b>Pharmacy Manual<\/b> · v3\.0 · vigência 01\/11\/2026<\/span>/);
  assert.doesNotMatch(c.farmaciaPrepViewHtml(), /<dt>(Manual de Farmácia|Versão do manual|Data de vigência)/);
  assert.match(c.farmaciaPrepManualHtml({ manualReference: '', manualVersion: '3.0', effectiveOn: '' }), /Manual de Farmácia não informado · versão 3\.0 · vigência não informada/);
  assert.match(c.farmaciaPrepManualHtml({ manualReference: 'N/A' }), /não aplicável/);
  assert.equal(contact('', ''), 'Sem contato cadastrado');
  assert.match(contact('ana@example.invalid', '(54) 99999-0000'), /href="mailto:ana@example\.invalid"[\s\S]*href="tel:\+5554999990000"/);
  assert.equal(contact('ana@x.invalid?bcc=b@x.invalid', ''), 'ana@x.invalid?bcc=b@x.invalid · Telefone não informado');
  assert.doesNotMatch(contact('"><img src=x>@x.invalid', 'ramal 12'), /<img|<a/);
});

test('consulta: dupla checagem junto do nome, card longo na largura toda e IRT só em Contatos e IRT', () => {
  const c = cliente(), short = { diluent: 'N/A', reconstitution: 'N/A', equilibrationTime: 'N/A', infusionSet: 'N/A', infusionTime: 'N/A', stability: 'N/A', concentration: 'N/A' };
  assert.match(c.farmaciaPrepLineCardHtml(prepLine(), 0), /^<div class="farmacia-prep-linha larga">[\s\S]*farmacia-prep-linha-nome">[^]*?chip-orange farmacia-prep-check[^]*?Exige dupla checagem<\/span><\/div><\/div>/);
  assert.match(c.farmaciaPrepLineCardHtml(prepLine({ ...short, doubleCheck: false }), 0), /^<div class="farmacia-prep-linha">[^]*?<span class="chip chip-gray">Sem dupla checagem<\/span><\/div><\/div>/);
  const view = c.farmaciaPrepViewHtml(), dupla = view.slice(view.indexOf('farmacia-prep-dupla'));
  assert.match(view, /<div class="farmacia-prep-linhas">/);
  assert.match(dupla, /LOGs e cegamento/);
  assert.doesNotMatch(dupla, /IRT, LOGs e cegamento|Sistema IWRS|Ações obrigatórias no IRT|Descrição dos LOGs/);
  assert.equal(view.match(/<dt>Sistema IWRS \/ IRT<\/dt>/g).length, 1);
});
