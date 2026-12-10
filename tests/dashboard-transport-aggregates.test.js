'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { dashboardAgendaFixture } = require('./helpers/dashboard-agenda-fixture');
const { FakeSheet } = require('./helpers/fake-spreadsheet');
const { runFiles } = require('./helpers/load-app-script');
const plain = value => JSON.parse(JSON.stringify(value));
const transporte = runFiles(['TransporteCodexConfig.gs']);
const SEM = 'Destino não identificado na Agenda';
const REGISTROS_HEADERS = ['Chave', 'Agenda_ID', 'Slot', 'Dados_JSON', 'Passo', 'Versao',
  'Atualizado_Em', 'Atualizado_Por', 'Em_Preparo_Por', 'Em_Preparo_Desde'];

// Agenda do fixture (hoje = 02/10/2026) com abas auxiliares contadas: leituras por aba e nenhuma escrita.
function fixture(sheets = {}) {
  const f = dashboardAgendaFixture();
  f.rows.splice(0);
  f.server.transporteNormalizeTemperaturaFromCodex_ = transporte.transporteNormalizeTemperaturaFromCodex_;
  f.server.Logger = { log() {} };
  const lidas = {};
  const abas = {};
  function aba(name, rows) {
    const sheet = new FakeSheet(name, rows);
    const range = sheet.getRange.bind(sheet);
    sheet.getRange = (...args) => { lidas[name] = (lidas[name] || 0) + 1; return range(...args); };
    abas[name] = sheet;
    return sheet;
  }
  Object.entries(sheets).forEach(([name, rows]) => aba(name, rows));
  f.server.getCodexSpreadsheet_ = () => ({ getSheetByName: name => abas[name] || null });
  function event(data, status, slots, values = {}) {
    const row = f.row(data, 'Visita', status, values);
    ['c1', 'c2', 'c3', 'c4'].forEach((key, index) => {
      const cfg = f.server.AGENDA_CFG.idx[key], slot = slots[index] || {};
      if (!cfg) return;
      row[cfg.nome] = slot.nome || '';
      row[cfg.status] = slot.status || '';
      row[cfg.destino] = slot.destino || '';
      row[cfg.material] = slot.material || '';
      row[cfg.temp] = slot.temp || '';
      if (cfg.awb !== undefined) row[cfg.awb] = slot.awb || '';
    });
    f.rows.push(row);
    return row;
  }
  function summary() {
    f.sheet.rows.splice(1, f.sheet.rows.length - 1, ...f.rows);
    return plain(f.server.getTransportesDashboardResumo_());
  }
  const writes = () => Object.values(abas).reduce((n, sheet) => n + sheet.writes, f.sheet.writes);
  return { ...f, event, summary, lidas, abas, aba, writes };
}

function periodosDe(summary) {
  return [summary.periodos.global, ...Object.values(summary.periodos.anos), ...Object.values(summary.periodos.meses)];
}

function soma(lista, campo) {
  return (lista || []).reduce((n, item) => n + item[campo], 0);
}

// Invariante de auditoria: todo envio está nos couriers; nos laboratórios, só os identificados, e o resto na nota.
function assertInvariante(summary) {
  for (const period of periodosDe(summary)) {
    for (const field of ['value', 'realizados', 'previstos']) {
      assert.equal(soma(period.couriers, field), soma(period.transportLabs, field) + period.semDestinoIdentificado[field], field);
      assert.equal(soma(period.temperaturas, field), soma(period.couriers, field), 'temperaturas ' + field);
      assert.equal(soma(period.protocolos, field), soma(period.couriers, field), 'protocolos ' + field);
    }
    assert.equal(period.total, period.realizados + period.previstos);
    assert.equal(period.total, soma(period.couriers, 'value'));
    assert.equal(period.internacionais + period.nacionais + period.semPais, period.total);
    assert.equal(period.transportLabs.some(item => item.label === SEM || item.label === 'Sem destino informado'), false);
  }
}

test('couriers e destinos contam transportes pelo status individual e consolidam Pinex', () => {
  const f = fixture();
  f.event('01/02/2026', 'Realizado', [
    { nome: 'Pinex (Agendamento)', status: 'Agendado', destino: 'Lab A' },
    { nome: 'Pinex', status: 'Enviado', destino: 'Lab A' },
    { nome: 'Marken', status: 'Entregue', destino: 'Lab B' }
  ]);
  f.event('02/02/2026', 'Agendado', [
    { nome: 'Pinex', status: 'Não Agendado', destino: 'Lab A' },
    { nome: 'Pinex', status: 'Confirmado', destino: 'Lab B' },
    { nome: 'Ocasa', status: 'Cancelado', destino: 'Lab C' }
  ]);
  f.event('03/02/2026', 'Realizado', [
    { nome: 'Ocasa', status: '', destino: '' },
    { nome: 'DHL', status: 'Não enviado', destino: 'Lab A' },
    { nome: 'N/A', status: 'Enviado', destino: 'Lab A' }
  ]);
  f.event('04/02/2026', 'Realizado', [{ nome: 'Ocasa', status: 'Não aplicável', destino: 'Lab C' }]);
  const summary = f.summary();
  const couriers = [
    { label: 'Pinex', value: 4, realizados: 1, previstos: 3 },
    { label: 'DHL', value: 1, realizados: 0, previstos: 1 },
    { label: 'Marken', value: 1, realizados: 1, previstos: 0 },
    { label: 'Ocasa', value: 1, realizados: 0, previstos: 1 }
  ];
  const labs = [
    { label: 'Lab A', value: 4, realizados: 1, previstos: 3 },
    { label: 'Lab B', value: 2, realizados: 1, previstos: 1 }
  ];
  for (const period of [summary.periodos.global, summary.periodos.anos['2026'], summary.periodos.meses['2026-2']]) {
    assert.deepEqual(period.couriers, couriers);
    assert.deepEqual(period.transportLabs, labs);
    assert.deepEqual(period.semDestinoIdentificado, { value: 1, realizados: 0, previstos: 1 });
    assert.equal(period.realizados, 2);
    assert.equal(period.previstos, 5);
  }
  assertInvariante(summary);
  assert.equal(summary.periodos.version, 1);
  assert.deepEqual(summary.periodos.anosDisponiveis, [2026]);
  assert.equal(f.reads(), 1);
  assert.equal(f.writes(), 0);
  assert.equal(JSON.stringify(summary).includes('P1'), false, 'sem identificação de participante');
  assert.equal(f.rows[0][f.server.AGENDA_CFG.idx.c1.nome], 'Pinex (Agendamento)');
});

test('temperatura, nacional × internacional, evolução e top protocolos respondem a Global, Ano e Mês', () => {
  const f = fixture({ LabCentral: [['ID', 'Nome', 'Completo', '', 'Cidade', '', '', '', 'País'],
    ['br', 'DASA (BARUERI)', '', '', 'Barueri, SP', '', '', '', 'Brasil'],
    ['us', 'LABCORP (INDIANAPOLIS)', '', '', 'Indianapolis, IN', '', '', '', 'Estados Unidos'],
    ['sp', 'Q2 (VALENCIA)', '', '', 'Valencia', '', '', '', '']] });
  f.event('10/01/2025', 'Realizado', [{ nome: 'Marken', status: 'Entregue', destino: 'us', temp: 'Congelado' }], { projeto: 'Aurora' });
  f.event('05/03/2026', 'Realizado', [
    { nome: 'Marken', status: 'Enviado', destino: 'us', temp: 'CONGELADO' },
    { nome: 'Marken', status: 'Entregue', destino: 'br', temp: 'Ambiente + Congelado' },
    { nome: 'Pinex', status: 'Entregue', destino: 'br', temp: 'Refrigerado (2-8 °C)' }
  ], { projeto: 'Boreal' });
  f.event('20/03/2026', 'Agendado', [
    { nome: 'Ocasa', status: 'Agendado', destino: 'sp', temp: 'Ambiente' },
    { nome: 'Ocasa', status: '', destino: '', temp: '' }
  ], { projeto: 'Aurora' });
  f.event('15/11/2026', 'Agendado', [{ nome: 'DHL', status: 'Agendado', destino: 'Fora do cadastro', temp: 'ambiente + refrigerado' }], { projeto: '' });
  const summary = f.summary();
  assertInvariante(summary);
  assert.deepEqual(summary.periodos.anosDisponiveis, [2026, 2025]);
  const ano = summary.periodos.anos['2026'];
  assert.deepEqual(ano.temperaturas, [
    { label: 'Congelado', value: 1, realizados: 1, previstos: 0 },
    { label: 'Ambiente', value: 1, realizados: 0, previstos: 1 },
    { label: 'Refrigerado', value: 1, realizados: 1, previstos: 0 },
    { label: 'Ambiente + Congelado', value: 1, realizados: 1, previstos: 0 },
    { label: 'Ambiente + Refrigerado', value: 1, realizados: 0, previstos: 1 },
    { label: 'Não informada', value: 1, realizados: 0, previstos: 1 }
  ]);
  assert.deepEqual(ano.congelados, { label: 'Congelados', value: 2, realizados: 2, previstos: 0 });
  assert.equal(ano.internacionais, 1);
  assert.equal(ano.nacionais, 2);
  // Q2 sem país (inclusive o Ocasa sem destino, inferido por Aurora + Ocasa) e o texto fora do cadastro.
  assert.equal(ano.semPais, 3);
  assert.deepEqual(ano.semDestinoIdentificado, { value: 0, realizados: 0, previstos: 0 });
  assert.equal(ano.evolucao.length, 12);
  assert.deepEqual(ano.evolucao[2], { label: 'Mar', value: 5, realizados: 3, previstos: 2 });
  assert.deepEqual(ano.evolucao[10], { label: 'Nov', value: 1, realizados: 0, previstos: 1 });
  assert.deepEqual(ano.protocolos, [
    { label: 'Boreal', value: 3, realizados: 3, previstos: 0 },
    { label: 'Aurora', value: 2, realizados: 0, previstos: 2 },
    { label: 'Sem protocolo', value: 1, realizados: 0, previstos: 1 }
  ]);
  assert.deepEqual(summary.periodos.global.evolucao, [
    { label: '2025', value: 1, realizados: 1, previstos: 0 },
    { label: '2026', value: 6, realizados: 3, previstos: 3 }
  ]);
  assert.deepEqual(summary.periodos.global.protocolos[0], { label: 'Aurora', value: 3, realizados: 1, previstos: 2 });
  assert.equal(summary.periodos.global.internacionais, 2);
  const marco = summary.periodos.meses['2026-3'];
  assert.equal(marco.total, 5);
  assert.deepEqual(marco.evolucao, [], 'o mês usa a evolução do ano no cliente');
  assert.equal(marco.temperaturas.length, 6);
  assert.equal(summary.periodos.meses['2026-11'].temperaturas.length, 5, '"Não informada" só aparece quando há envio');
  assert.deepEqual(summary.periodos.meses['2026-11'].transportLabs, [{ label: 'Fora do cadastro', value: 1, realizados: 0, previstos: 1 }]);
  assert.equal(f.lidas.LabCentral, 1);
  assert.equal(f.writes(), 0);
});

test('top protocolos agrupa excedentes em Outros preservando os totais', () => {
  const f = fixture();
  for (let n = 0; n < 18; n++) {
    f.event('01/02/2026', 'Realizado', [{ nome: 'Marken', status: n % 2 ? 'Enviado' : 'Agendado', destino: 'Lab A' }], { projeto: 'P' + String(n).padStart(2, '0') });
  }
  const protocolos = f.summary().periodos.anos['2026'].protocolos;
  assert.equal(protocolos.length, 15);
  assert.equal(protocolos.at(-1).label, 'Outros');
  assert.deepEqual([soma(protocolos, 'value'), soma(protocolos, 'realizados'), soma(protocolos, 'previstos')], [18, 9, 9]);
});

test('destino ausente fica fora das barras de laboratório e entra no contador da nota; protocolo unívoco é inferido', () => {
  const f = fixture();
  f.event('06/01/2026', 'Realizado', [
    { nome: 'Marken', status: 'Entregue' },
    { nome: 'Marken', status: 'Enviado', destino: 'Lab A' }
  ], { projeto: 'Aurora' });
  f.event('07/01/2026', 'Agendado', [{ nome: 'Ocasa', status: 'Agendado', destino: '   ' }], { projeto: 'Boreal' });
  const summary = f.summary();
  for (const period of [summary.periodos.global, summary.periodos.anos['2026'], summary.periodos.meses['2026-1']]) {
    // Aurora + Marken só levou ao Lab A: o envio sem destino é atribuído; Boreal não tem evidência.
    assert.deepEqual(period.transportLabs, [{ label: 'Lab A', value: 2, realizados: 2, previstos: 0 }]);
    assert.deepEqual(period.semDestinoIdentificado, { value: 1, realizados: 0, previstos: 1 });
    assert.equal(soma(period.couriers, 'value'), 3);
  }
  assertInvariante(summary);
  assert.deepEqual(summary.resolucao, { agenda: 1, registro: 0, material: 0, protocolo: 1, semDestino: 1 });
  assert.equal(f.rows[0][f.server.AGENDA_CFG.idx.c1.destino], '', 'a inferência fica só no resumo');
});

test('fallback usa a descrição do mesmo slot, prioriza destino explícito e lê cadastro uma vez por consulta sem escrever', () => {
  const f = fixture({ LabCentral: [['ID', 'Nome', '', '', 'Cidade'],
    ['a', 'LABCORP (INDIANAPOLIS)', '', '', 'Indianapolis, IN'],
    ['b', 'LABCORP (TORRANCE)', '', '', 'Torrance, CA'],
    ['c', 'PPD GLOBAL (HIGHLAND HEIGHTS)', '', '', 'Highland Heights, KY']] });
  f.event('06/01/2026', 'Realizado', [
    { nome: 'Marken', status: 'Entregue', material: 'Labcorp Indianápolis - Serum: 2 x 1 mL' },
    { nome: 'Marken', status: 'Entregue', material: 'FROZEN Serum: 2 x 1 mL' },
    { nome: 'Ocasa', status: 'Enviado', material: 'Envio OCASA - PPD Laboratories' }
  ]);
  f.event('07/01/2026', 'Agendado', [
    { nome: 'Marken', status: 'Agendado', destino: 'Destino explícito', material: 'Labcorp Indianápolis' },
    { nome: 'Marken', status: 'Agendado', material: 'Labcorp - Frozen' }
  ]);
  const summary = f.summary();
  assert.equal(f.lidas.LabCentral, 1);
  assert.equal(f.writes(), 0);
  assert.equal(f.rows[0][f.server.AGENDA_CFG.idx.c1.destino], '');
  for (const period of [summary.periodos.global, summary.periodos.anos['2026'], summary.periodos.meses['2026-1']]) {
    const ranking = period.transportLabs;
    assert.equal(ranking.find(item => item.label === 'LABCORP (INDIANAPOLIS)').realizados, 1);
    assert.equal(ranking.find(item => item.label === 'PPD GLOBAL (HIGHLAND HEIGHTS)').realizados, 1);
    assert.equal(ranking.find(item => item.label === 'Destino explícito').previstos, 1);
    // Aurora + Marken já levou a dois laboratórios: os dois envios sem destino não são inferidos.
    assert.deepEqual(period.semDestinoIdentificado, { value: 2, realizados: 1, previstos: 1 });
  }
  assertInvariante(summary);
  f.summary();
  assert.equal(f.lidas.LabCentral, 2, 'o cadastro é relido na próxima consulta');
});

test('resolução pelo material rejeita duas marcas, cidades ambíguas e correspondência parcial', () => {
  const f = fixture();
  const labs = [
    { nomeAbreviado: 'IQVIA (VALENCIA)', cidade: 'Valencia' },
    { nomeAbreviado: 'IQVIA (MARIETTA)', cidade: 'Marietta' },
    { nomeAbreviado: 'DASA (BARUERI)', cidade: 'Barueri' }
  ];
  const resolve = text => f.server.agendaDashboardDestinoMaterial_(text, labs);
  assert.equal(resolve('1) IQVIA- VALÊNCIA - MARKEN'), 'IQVIA (VALENCIA)');
  assert.equal(resolve('DASA Barueri'), 'DASA (BARUERI)');
  for (const text of ['IQVIA', 'IQVIA Valencia e Marietta', 'IQVIA Valencia / DASA Barueri', 'XIQVIA Valencia', 'Serum: 2 mL']) {
    assert.equal(resolve(text), '', text);
  }
  assert.equal(f.server.agendaDashboardDestinoMaterial_('DASA Barueri', []), '');
});

test('material reconhece nome completo, sufixos institucionais e cidade única, sem escolher em conflito', () => {
  const f = fixture();
  const labs = [
    { nomeAbreviado: 'CRL (BUFFALO)', nomeCompleto: 'Covance Central Laboratory Services', cidade: 'Buffalo, NY' },
    { nomeAbreviado: 'Q SQUARED GLOBAL (VALENCIA)', nomeCompleto: 'Q Squared Solutions Laboratories', cidade: 'Valencia' },
    { nomeAbreviado: 'EUROFINS CENTRAL LABS (LANCASTER)', nomeCompleto: '', cidade: 'Lancaster' },
    { nomeAbreviado: 'BIO A (SINGAPURA)', cidade: 'Singapura' },
    { nomeAbreviado: 'BIO B (SINGAPURA)', cidade: 'Singapura' },
    { nomeAbreviado: 'AMOYDX (NORTH AMERICA)', nomeCompleto: 'AmoyDx North America', cidade: 'Buffalo' }
  ];
  const resolve = text => f.server.agendaDashboardDestinoMaterial_(text, labs);
  assert.equal(resolve('Covance Central Laboratory Services - plasma'), 'CRL (BUFFALO)');
  assert.equal(resolve('Envio Q Squared - frozen'), 'Q SQUARED GLOBAL (VALENCIA)');
  assert.equal(resolve('Eurofins: soro'), 'EUROFINS CENTRAL LABS (LANCASTER)');
  assert.equal(resolve('kit para Lancaster'), 'EUROFINS CENTRAL LABS (LANCASTER)', 'cidade de um único laboratório');
  assert.equal(resolve('amostras Singapura'), '', 'cidade de dois laboratórios');
  assert.equal(resolve('Buffalo'), '', 'cidade de dois laboratórios');
  assert.equal(resolve('AmoyDx'), 'AMOYDX (NORTH AMERICA)');
  assert.equal(resolve('Eurofins e AmoyDx'), '', 'duas marcas de laboratórios diferentes');
  assert.equal(resolve('Lancaster e Valencia'), '', 'duas cidades, dois laboratórios');
});

test('Transporte_Registros só completa o slot sem destino na Agenda, lido uma vez e sem escrita', () => {
  const f = fixture({
    LabCentral: [['ID', 'Nome', '', '', 'Cidade', '', '', '', 'País'], ['lab-x', 'LAB X', '', '', 'Recife', '', '', '', 'Brasil']],
    Transporte_Registros: [REGISTROS_HEADERS,
      ['A1|1', 'A1', '1', JSON.stringify({ destino: 'lab-x' })],
      ['A1|2', 'A1', '2', JSON.stringify({ destino: 'Outro lab salvo' })],
      ['A1|backup', 'A1', 'backup', JSON.stringify({ destino: 'Lab do backup' })],
      ['A2|1', 'A2', '1', '{json quebrado'],
      ['A3|1', 'A3', '1', JSON.stringify({ courier: 'MARKEN' })]]
  });
  const i = f.server.AGENDA_CFG.idx;
  const row = f.event('06/01/2026', 'Realizado', [
    { nome: 'Marken', status: 'Entregue' },
    { nome: 'Marken', status: 'Entregue', destino: 'Lab da Agenda' }
  ], { id: 'A1', projeto: 'Aurora' });
  row[i.cb.nome] = 'Ocasa'; row[i.cb.status] = 'Agendado';
  f.event('07/01/2026', 'Realizado', [{ nome: 'Ocasa', status: 'Entregue' }], { id: 'A2', projeto: 'Boreal' });
  f.event('08/01/2026', 'Realizado', [{ nome: 'Ocasa', status: 'Entregue' }], { id: 'A3', projeto: 'Cosmo' });
  const summary = f.summary();
  const labs = summary.periodos.global.transportLabs;
  assert.deepEqual(labs.find(item => item.label === 'LAB X'), { label: 'LAB X', value: 1, realizados: 1, previstos: 0 });
  assert.equal(labs.find(item => item.label === 'Lab da Agenda').value, 1, 'a Agenda prevalece sobre o registro');
  assert.equal(labs.some(item => item.label === 'Outro lab salvo'), false);
  assert.equal(labs.find(item => item.label === 'Lab do backup').previstos, 1);
  assert.equal(summary.periodos.global.nacionais, 1);
  assert.deepEqual(summary.periodos.global.semDestinoIdentificado, { value: 2, realizados: 2, previstos: 0 });
  assert.deepEqual(summary.resolucao, { agenda: 1, registro: 2, material: 0, protocolo: 0, semDestino: 2 });
  assertInvariante(summary);
  assert.equal(f.lidas.Transporte_Registros, 1);
  assert.equal(f.writes(), 0);
  assert.equal(f.rows[0][i.c1.destino], '');
});

test('Transporte_Registros não é lido quando a Agenda já identifica todos os destinos e é ignorado com cabeçalho divergente', () => {
  const f = fixture({ Transporte_Registros: [['Outra', 'coisa', '', 'Dados'], ['A1|1', 'A1', '1', JSON.stringify({ destino: 'Lab salvo' })]] });
  f.event('06/01/2026', 'Realizado', [{ nome: 'Marken', status: 'Entregue', destino: 'Lab A' }], { id: 'A1' });
  f.summary();
  assert.equal(f.lidas.Transporte_Registros, undefined);
  f.rows[0][f.server.AGENDA_CFG.idx.c1.destino] = '';
  const summary = f.summary();
  assert.equal(f.lidas.Transporte_Registros, 1);
  assert.deepEqual(summary.periodos.global.transportLabs, []);
  assert.equal(summary.periodos.global.semDestinoIdentificado.value, 1);
  assert.equal(f.writes(), 0);
});

test('protocolo só infere o laboratório quando a chave aponta exatamente um destino', () => {
  const f = fixture({ LabCentral: [['ID', 'Nome', '', '', 'Cidade'], ['a', 'LAB A', '', '', 'Recife'],
    ['b', 'LAB B', '', '', 'Natal'], ['c', 'LAB C', '', '', 'Belém']] });
  // Aurora: Marken congelado sempre em A; Marken ambiente sempre em B (Protocolo + Courier é ambíguo).
  f.event('06/01/2026', 'Realizado', [
    { nome: 'Marken', status: 'Entregue', destino: 'a', temp: 'Congelado' },
    { nome: 'Marken', status: 'Entregue', destino: 'b', temp: 'Ambiente' }
  ], { projeto: 'Aurora' });
  f.event('07/02/2026', 'Agendado', [
    { nome: 'Marken', status: 'Agendado', temp: 'Congelado' },
    { nome: 'Marken', status: 'Agendado', temp: '' },
    { nome: 'Marken', status: 'Agendado', temp: 'Refrigerado' }
  ], { projeto: 'Aurora' });
  // Boreal: um único laboratório no protocolo inteiro, outra courier.
  f.event('08/01/2026', 'Realizado', [{ nome: 'Ocasa', status: 'Entregue', destino: 'c', temp: 'Ambiente' }], { projeto: 'Boreal' });
  f.event('09/02/2026', 'Realizado', [{ nome: 'DHL', status: 'Enviado', temp: 'Congelado' }], { projeto: 'Boreal' });
  // Cosmo: dois laboratórios no protocolo, nenhum por courier: não infere.
  f.event('10/01/2026', 'Realizado', [
    { nome: 'Ocasa', status: 'Entregue', destino: 'a' },
    { nome: 'Ocasa', status: 'Entregue', destino: 'b' }
  ], { projeto: 'Cosmo' });
  f.event('11/02/2026', 'Realizado', [{ nome: 'DHL', status: 'Entregue' }, { nome: 'Ocasa', status: 'Entregue' }], { projeto: 'Cosmo' });
  // Sem protocolo nunca é inferido.
  f.event('12/02/2026', 'Realizado', [{ nome: 'Ocasa', status: 'Entregue' }], { projeto: '' });
  const summary = f.summary();
  const fev = summary.periodos.meses['2026-2'];
  assert.deepEqual(fev.transportLabs, [
    { label: 'LAB A', value: 1, realizados: 0, previstos: 1 },
    { label: 'LAB C', value: 1, realizados: 1, previstos: 0 }
  ]);
  // Aurora sem temperatura e refrigerado (sem evidência na temperatura, courier ambígua), Cosmo x2 e sem protocolo.
  assert.deepEqual(fev.semDestinoIdentificado, { value: 5, realizados: 3, previstos: 2 });
  assert.equal(summary.resolucao.protocolo, 2);
  assertInvariante(summary);
  assert.equal(f.writes(), 0);
  assert.equal(f.lidas.LabCentral, 1);
});

test('caixas especiais do projeto somam evidência: confirmam um laboratório ou tornam o protocolo ambíguo', () => {
  const projetos = [['ID', 'Nome', 'Código', 'Caixas especiais transporte (JSON)'],
    ['1', 'Aurora', 'AUR-1', JSON.stringify([{ courierId: 'C-MK', temperatura: 'CONGELADO', laboratorioId: 'a', tipoCaixa: 'X' }])],
    ['2', 'Boreal', '', JSON.stringify([{ courierId: 'C-OC', temperatura: 'AMBIENTE', laboratorioId: 'b', tipoCaixa: 'X' }])],
    ['3', 'Cosmo', '', '[]']];
  const f = fixture({
    LabCentral: [['ID', 'Nome', '', '', 'Cidade'], ['a', 'LAB A', '', '', 'Recife'], ['b', 'LAB B', '', '', 'Natal']],
    Projetos: projetos,
    Courier: [['ID', 'Courier'], ['C-MK', 'Marken'], ['C-OC', 'Ocasa']]
  });
  f.server.getCodexSheetDataByName_ = name => { f.lidas[name] = (f.lidas[name] || 0) + 1; return name === 'Projetos' ? projetos : []; };
  f.server.getAgendaCourierRows_ = () => [{ id: 'C-MK', nome: 'Marken' }, { id: 'C-OC', nome: 'Ocasa' }];
  // Aurora: nenhum histórico, só a caixa (Marken, congelado, LAB A).
  f.event('06/02/2026', 'Agendado', [
    { nome: 'Marken', status: 'Agendado', temp: 'Congelado' },
    { nome: 'Ocasa', status: 'Agendado', temp: 'Congelado' }
  ], { projeto: 'Aurora' });
  // Boreal: histórico Ocasa em LAB A e caixa Ocasa em LAB B: ambíguo, não infere.
  f.event('07/01/2026', 'Realizado', [{ nome: 'Ocasa', status: 'Entregue', destino: 'a', temp: 'Ambiente' }], { projeto: 'Boreal' });
  f.event('08/02/2026', 'Agendado', [{ nome: 'Ocasa', status: 'Agendado', temp: 'Ambiente' }], { projeto: 'Boreal' });
  const fev = f.summary().periodos.meses['2026-2'];
  assert.deepEqual(fev.transportLabs, [{ label: 'LAB A', value: 2, realizados: 0, previstos: 2 }],
    'Marken congelado pela chave completa; Ocasa pelo protocolo inteiro (só LAB A nas caixas de Aurora)');
  assert.deepEqual(fev.semDestinoIdentificado, { value: 1, realizados: 0, previstos: 1 });
  assert.equal(f.lidas.Projetos, 1);
  assert.equal(f.writes(), 0);
});

test('Projetos não é lido quando nenhum envio fica pendente após Agenda, registros e material', () => {
  const f = fixture();
  let projetos = 0;
  f.server.getCodexSheetDataByName_ = () => { projetos++; return []; };
  f.event('06/01/2026', 'Realizado', [{ nome: 'Marken', status: 'Entregue', destino: 'Lab A' }]);
  f.summary();
  assert.equal(projetos, 0);
});

test('cadastro ausente ou indisponível mantém destino desconhecido sem impedir resumo', () => {
  const f = fixture();
  f.event('06/01/2026', 'Realizado', [{ nome: 'Marken', status: 'Entregue', material: 'Labcorp Indianápolis' }], { projeto: '' });
  for (const getSheetByName of [() => null, () => { throw new Error('indisponível'); }]) {
    f.server.getCodexSpreadsheet_ = () => ({ getSheetByName });
    const summary = f.summary();
    assert.deepEqual(summary.periodos.global.transportLabs, []);
    assert.equal(summary.periodos.global.semDestinoIdentificado.value, 1);
  }
  assert.equal(f.writes(), 0);
});

test('previstos incluem datas futuras; envio explícito independe do status e data da visita', () => {
  const f = fixture();
  const slot = status => [{ nome: 'Marken', status, destino: 'Lab A' }];
  f.event('03/10/2026', 'Agendado', slot('Enviado'));
  f.event('04/10/2026', 'Agendado', slot('Entregue'));
  f.event('05/10/2026', 'Agendado', slot('Confirmado'));
  f.event('06/01/2027', 'Agendado', slot('Agendado'));
  f.event('01/02/2026', 'Cancelado', slot('Enviado'));
  f.event('02/02/2026', 'Reagendado', slot('Entregue'));
  f.event('03/02/2026', 'Realizado', slot('Enviado'), { labCentral: 'Não' });
  f.event('04/02/2026', 'Realizado', slot('Enviado'), { tipo: 'Monitoria' });
  const summary = f.summary();
  assert.deepEqual(summary.periodos.global.couriers, [{ label: 'Marken', value: 4, realizados: 2, previstos: 2 }]);
  assert.deepEqual(summary.periodos.anos['2026'].couriers, [{ label: 'Marken', value: 3, realizados: 2, previstos: 1 }]);
  assert.deepEqual(summary.periodos.anos['2027'].transportLabs, [{ label: 'Lab A', value: 1, realizados: 0, previstos: 1 }]);
  assert.equal(summary.periodos.meses['2026-2'], undefined, 'mês só com eventos excluídos não gera recorte');
  assertInvariante(summary);
});

test('limite dos rankings preserva totais de realizados e previstos em Outros', () => {
  const f = fixture();
  for (let n = 0; n < 15; n++) {
    f.event('01/02/2026', 'Realizado', [{ nome: 'Courier ' + n, status: n % 2 ? 'Enviado' : '', destino: 'Lab ' + n }]);
  }
  const period = f.summary().periodos.anos['2026'];
  for (const ranking of [period.couriers, period.transportLabs]) {
    assert.equal(ranking.length, 12);
    assert.equal(ranking.at(-1).label, 'Outros');
    assert.equal(ranking.at(-1).value, 4);
    assert.deepEqual([soma(ranking, 'value'), soma(ranking, 'realizados'), soma(ranking, 'previstos')], [15, 7, 8]);
  }
});

test('Agenda vazia entrega recortes vazios sem ler outras abas', () => {
  const f = fixture({ LabCentral: [['ID', 'Nome']] });
  const summary = f.summary();
  assert.deepEqual(summary.periodos.anosDisponiveis, []);
  assert.equal(summary.periodos.global.total, 0);
  assert.deepEqual(summary.periodos.global.couriers, []);
  assert.deepEqual(summary.periodos.global.transportLabs, []);
  assert.deepEqual(summary.periodos.global.semDestinoIdentificado, { value: 0, realizados: 0, previstos: 0 });
  assert.deepEqual(summary.periodos.anos, {});
  assert.equal(f.reads(), 0);
  assert.equal(f.lidas.LabCentral, undefined);
});

test('destinos usam ID estável, resolvem nome completo legado e refletem renomeação do cadastro', () => {
  const f = fixture({ LabCentral: [['ID', 'Nome', 'Completo', '', 'Cidade'],
    ['LAB-AMOY', 'AMOYDX (BUFFALO)', 'AmoyDx (North America)', '', 'Buffalo, NY']] });
  for (const destino of ['LAB-AMOY', 'AmoyDx (North America)', 'AMOYDX (BUFFALO)']) {
    f.event('06/01/2026', 'Realizado', [{ nome: 'Marken', status: 'Entregue', destino }]);
  }
  let summary = f.summary();
  assert.deepEqual(summary.periodos.global.transportLabs, [{ label: 'AMOYDX (BUFFALO)', value: 3, realizados: 3, previstos: 0 }]);
  f.abas.LabCentral.rows[1][1] = 'Nome atual';
  summary = f.summary();
  assert.equal(summary.periodos.global.transportLabs.find(x => x.label === 'Nome atual').value, 2);
  // Sem ID persistido, um nome abreviado antigo não permite reconstruir uma renomeação arbitrária.
  assert.equal(summary.periodos.global.transportLabs.find(x => x.label === 'AMOYDX (BUFFALO)').value, 1);
  assert.equal(f.writes(), 0);
});

test('IDs distintos não se fundem por nome; nome completo ambíguo não escolhe um laboratório', () => {
  const f = fixture({ LabCentral: [['ID', 'Nome', 'Completo'], ['a', 'Lab', 'Rede'], ['b', 'Lab', 'Rede']] });
  const labs = [{ id: 'a', nomeAbreviado: 'Lab', nomeCompleto: 'Rede' }, { id: 'b', nomeAbreviado: 'Lab', nomeCompleto: 'Rede' }];
  assert.equal(f.server.agendaDashboardLaboratorio_('Rede', labs), null);
  assert.equal(f.server.agendaDashboardLaboratorio_('Lab', labs), null);
  f.event('06/01/2026', 'Realizado', [{ nome: 'Marken', status: 'Entregue', destino: 'a' }, { nome: 'Marken', status: 'Entregue', destino: 'b' }]);
  assert.deepEqual(f.summary().periodos.global.transportLabs, [
    { label: 'Lab', value: 1, realizados: 1, previstos: 0 },
    { label: 'Lab', value: 1, realizados: 1, previstos: 0 }
  ]);
});

test('JSON estruturado não apaga o laboratório descrito no material legado dos transportes e backups', () => {
  const f = fixture({ LabCentral: [['ID', 'Nome', '', '', 'Cidade'], ['c', 'LABCORP (INDIANAPOLIS)', '', '', 'Indianapolis, IN']] });
  const i = f.server.AGENDA_CFG.idx;
  f.server.codexMatBioParseJson_ = transporte.codexMatBioParseJson_;
  f.server.codexMatBioSerializeItems_ = transporte.codexMatBioSerializeItems_;
  i.backup2Dados = f.server.AGENDA_CFG.lastCol++;
  const material = 'Labcorp Indianapolis - Serum: 2 x 1 mL';
  const matBioJson = JSON.stringify({ v: 1, items: [{ key: 'soro', tipo: 'Soro', formula: '2*1', unit: 'mL' }] });
  const row = f.event('06/01/2026', 'Realizado', [{ nome: 'Marken', status: 'Entregue', material }], { projeto: '' });
  row[i.c1.matBio] = matBioJson;
  row[i.cb.nome] = 'Marken'; row[i.cb.status] = 'Enviado';
  row[i.cb.material] = material; row[i.cb.matBio] = matBioJson;
  row[i.backup2Dados] = JSON.stringify({ nome: 'Marken', status: 'Enviado', material, matBioJson });
  assert.equal(f.server.agendaCourierToObject_(row, i.c1).material.includes('Labcorp'), false);
  assert.deepEqual(f.summary().periodos.global.transportLabs,
    [{ label: 'LABCORP (INDIANAPOLIS)', value: 3, realizados: 3, previstos: 0 }]);
});

test('backup I e II diretos entram nos gráficos, espelhos vinculados e legados não duplicam envio', () => {
  const f = fixture(), cfg = f.server.AGENDA_CFG, i = cfg.idx;
  i.backup2Dados = cfg.lastCol++;
  const first = f.event('06/01/2026', 'Realizado', []);
  first[i.cb.nome] = 'Marken'; first[i.cb.status] = 'Enviado'; first[i.cb.destino] = 'Lab A';
  first[i.backup2Dados] = JSON.stringify({ nome: 'Ocasa', status: 'Agendado', destino: 'Lab B' });
  const mirror = f.event('07/01/2026', 'Realizado', []);
  mirror[i.cb.nome] = 'Marken'; mirror[i.cb.status] = 'Enviado'; mirror[i.cb.destino] = 'Lab A';
  mirror[i.backupAgendaRef] = JSON.stringify([{ id: 'destino', slot: 'II' }]);
  mirror[i.backup2Dados] = JSON.stringify({ nome: 'Ocasa', status: 'Adicionado à Agenda', destino: 'Lab B' });
  const legacy = f.event('08/01/2026', 'Realizado', []);
  legacy[i.cb.nome] = 'Marken'; legacy[i.cb.status] = 'Adicionado à agenda';
  f.event('09/02/2026', 'Realizado', [{}, { nome: 'Marken', status: 'Entregue', destino: 'Lab A' }], { id: 'destino' });
  let summary = f.summary();
  assert.deepEqual(summary.periodos.anos['2026'].couriers, [
    { label: 'Marken', value: 2, realizados: 2, previstos: 0 },
    { label: 'Ocasa', value: 1, realizados: 0, previstos: 1 }
  ]);
  assert.deepEqual(summary.periodos.anos['2026'].transportLabs, [
    { label: 'Lab A', value: 2, realizados: 2, previstos: 0 },
    { label: 'Lab B', value: 1, realizados: 0, previstos: 1 }
  ]);
  assert.equal(summary.periodos.meses['2026-1'].total, 2);
  assert.equal(summary.periodos.meses['2026-2'].couriers[0].realizados, 1);
  f.rows.at(-1)[i.status] = 'Cancelado';
  summary = f.summary();
  assert.equal(summary.periodos.anos['2026'].couriers[0].value, 1, 'cancelamento do destino não ressuscita o espelho');
  assert.equal(f.writes(), 0);
});

test('fotografia de hoje: em trânsito, coletas não agendadas e aguardando confirmação, com alerta só na janela recente', () => {
  const f = fixture();
  // Hoje: 02/10/2026.
  f.event('10/03/2025', 'Realizado', [{ nome: 'Marken', status: 'Enviado' }, { nome: 'Marken', status: 'Não agendado' }]);
  f.event('20/09/2026', 'Realizado', [{ nome: 'Marken', status: 'Não Agendado' }, { nome: 'Marken', status: 'Entregue' }]);
  f.event('02/10/2026', 'Agendado', [{ nome: 'Ocasa', status: '' }, { nome: 'Ocasa', status: 'Agendado' }]);
  f.event('15/10/2026', 'Agendado', [{ nome: 'DHL', status: 'Não agendado' }, { nome: 'DHL', status: 'Agendado' },
    { nome: 'DHL', status: 'Confirmado' }, { nome: 'DHL', status: '', awb: '123' }]);
  f.event('16/10/2026', 'Cancelado', [{ nome: 'DHL', status: 'Não agendado' }]);
  const foto = f.summary().fotografia;
  assert.deepEqual(foto, { emTransito: 1, naoAgendadas: 2, aguardandoConfirmacao: 2, naoAgendadasVencidas: 2, janelaVencidasDias: 30 });
});

test('RPC da aba Transportes autoriza, mede e devolve só a própria seção sem alterar abas', () => {
  const f = fixture({ LabCentral: [['ID', 'Nome'], ['a', 'LAB A']] });
  const calls = [];
  f.server.codexAssertCanRead_ = () => calls.push('auth');
  f.server.codexMeasureReadPerformance_ = (operation, stage, meta, fn) => { calls.push(operation + ':' + stage); return fn(); };
  f.event('06/01/2026', 'Realizado', [{ nome: 'Marken', status: 'Entregue', destino: 'a' }]);
  f.sheet.rows.splice(1, f.sheet.rows.length - 1, ...f.rows);
  const out = plain(f.server.getDashboardTransportesData({}));
  assert.equal(out.secao, 'transportes');
  assert.deepEqual(out.secoes, { transportes: true });
  assert.equal(out.agendaResumo, undefined);
  assert.equal(out.transportesResumo.periodos.global.transportLabs[0].label, 'LAB A');
  assert.ok(calls.indexOf('auth') > -1 && calls.indexOf('auth') < calls.indexOf('getDashboardTransportesData:transportes'));
  assert.equal(f.writes(), 0);
});
