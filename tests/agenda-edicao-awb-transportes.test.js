'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runFiles } = require('./helpers/load-app-script');
const { FakeSheet, FakeSpreadsheet } = require('./helpers/fake-spreadsheet');

const LARGURA = 60;

// Conta as leituras da Agenda: varias linhas (varredura) e linha ou celula avulsa.
function comContagem(aba) {
  const getRange = aba.getRange.bind(aba);
  aba.varreduras = 0;
  aba.avulsas = 0;
  aba.getRange = (row, col, nr, nc) => {
    const range = getRange(row, col, nr, nc);
    const getValues = range.getValues.bind(range);
    range.getValues = () => {
      if (nr > 1) aba.varreduras++;
      else aba.avulsas++;
      return getValues();
    };
    return range;
  };
  return aba;
}

function fixture() {
  const agenda = comContagem(new FakeSheet('Agenda', [Array(LARGURA).fill('')]));
  const ss = new FakeSpreadsheet({ Agenda: agenda });
  const c = runFiles(['AgendaServerRules.gs', 'WebApp.gs'], {
    Logger: { log() {} },
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, flush() {} },
    LockService: { getDocumentLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: { formatDate: () => '21/10/2026' }
  });
  Object.assign(c.AGENDA_CFG.idx, { backup2Dados: 53 });
  Object.assign(c.AGENDA_CFG.col, { backup2Dados: 54 });
  c.AGENDA_CFG.lastCol = 54;
  c.codexWriteAuditChanges_ = () => {};
  const i = c.AGENDA_CFG.idx;
  function row(id, { awb = '', slot = 1, courier = 'MARKEN', temp = 'CONGELADO', status = 'Agendado', courierStatus = 'Agendado', campos = {} } = {}) {
    const r = Array(LARGURA).fill('');
    const s = [i.c1, i.c2, i.c3][slot - 1];
    Object.assign(r, { [i.id]: id, [i.participante]: 'Pessoa ' + id, [i.projeto]: 'Estudo', [i.data]: '21/10/2026', [i.status]: status,
      [s.awb]: awb, [s.nome]: courier, [s.temp]: temp, [s.status]: courierStatus }, campos);
    agenda.rows.push(r);
    return r;
  }
  const comLock = (fn) => c.codexWithDocumentLock_('teste', fn);
  const semear = () => comLock(() => c.agendaAwbReservar_(c.agendaAwbContexto_(agenda), [], false));
  const ledger = () => ss.getSheetByName('AWB_Utilizadas');
  const validar = (dados, id, r) => {
    agenda.varreduras = 0;
    return comLock(() => c.agendaAwbValidarPayload_(agenda, dados, id, r.slice()));
  };
  return { c, i, agenda, row, comLock, semear, ledger, validar };
}

test('edicao que mantem a AWB consulta so o historico, sem ler a Agenda inteira', () => {
  const f = fixture();
  const r = f.row('A', { awb: '620X41337652' });
  f.row('B', { awb: '620X99999999' });
  f.semear();
  const antes = JSON.stringify(f.ledger().rows);
  for (const courier1 of [undefined, { nome: 'MARKEN', awb: '620X41337652', awbTouched: false }, { nome: 'MARKEN', awb: '', awbTouched: false },
    { nome: 'MARKEN', awb: ' 620x-41337652 ', awbTouched: true }, { nome: 'MARKEN', awb: '620X41337652', status: 'Cancelado' }]) {
    assert.equal(f.validar(courier1 ? { courier1 } : {}, 'A', r).length, 0);
    assert.equal(f.agenda.varreduras, 0, JSON.stringify(courier1));
  }
  assert.equal(JSON.stringify(f.ledger().rows), antes);
});

test('AWB alterada, limpa ou ausente do historico usa a Agenda inteira e repoe o historico', () => {
  const f = fixture();
  const r = f.row('A', { awb: '620X41337652' });
  f.row('B', { awb: '620X99999999' });
  f.validar({}, 'A', r);
  assert.equal(f.agenda.varreduras, 1, 'sem AWB_Utilizadas');
  assert.equal(f.ledger().rows.length, 3);

  f.ledger().rows.splice(1, 1);
  f.validar({}, 'A', r);
  assert.equal(f.agenda.varreduras, 1, 'AWB propria fora do historico');
  assert.equal(f.ledger().rows.length, 3);

  assert.throws(() => f.validar({ courier1: { nome: 'MARKEN', awb: '620X99999999', awbTouched: true } }, 'A', r), /já foi utilizada/);
  assert.throws(() => f.validar({ courier2: { nome: 'MARKEN', awb: '620X41337652', awbTouched: true } }, 'A', r), /já foi utilizada/);
  f.validar({ courier1: { nome: 'MARKEN', awb: '', awbTouched: true } }, 'A', r);
  assert.equal(f.agenda.varreduras, 1, 'limpeza');
});

test('duplicidade antiga continua avisando e reativacao de AWB reutilizada continua bloqueada', () => {
  const f = fixture();
  const dup = f.row('A', { awb: '620X41337652' });
  f.row('B', { awb: '620X41337652', slot: 2 });
  const cancelada = f.row('C', { awb: '620X22222222', courierStatus: 'Cancelado' });
  f.row('D', { awb: '620X22222222' });
  f.semear();
  const avisos = f.validar({}, 'A', dup);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /Agendamento B/);
  assert.throws(() => f.validar({ courier1: { nome: 'MARKEN', awb: '620X22222222', awbTouched: false, status: 'Agendado' } }, 'C', cancelada), /já foi utilizada/);
});

test('mesma AWB em dois transportes da propria linha continua avisando', () => {
  const f = fixture();
  const r = f.row('A', { awb: '620X41337652', campos: { [f.i.c2.awb]: '620X41337652', [f.i.c2.nome]: 'MARKEN' } });
  f.semear();
  assert.equal(f.validar({}, 'A', r).length, 2);
});

test('AWB espelhada no Backup fora do historico e reposta; registrada, dispensa a Agenda', () => {
  const f = fixture();
  const r = f.row('A', { campos: { [f.i.cb.nome]: 'MARKEN', [f.i.cb.status]: 'Agendado',
    [f.i.backupAgendaRef]: JSON.stringify({ id: 'DESTINO', slot: 'II', awb: '620X55555555' }) } });
  f.row('B', { awb: '620X99999999' });
  f.semear();
  f.validar({}, 'A', r);
  assert.equal(f.agenda.varreduras, 0);
  f.ledger().rows = f.ledger().rows.filter((linha) => linha[0] !== '620X55555555');
  f.validar({}, 'A', r);
  assert.equal(f.agenda.varreduras, 1);
  assert.ok(f.ledger().rows.some((linha) => linha[0] === '620X55555555' && linha[1] === 'AGD:DESTINO:2'));
});

test('courier trocado para OCASA com AWB antiga fora do formato continua recusado', () => {
  const f = fixture();
  const r = f.row('A', { awb: 'A1234567', courier: 'DHL' });
  f.semear();
  assert.throws(() => f.validar({ courier1: { nome: 'OCASA', awb: 'A1234567', awbTouched: false } }, 'A', r), /formato digital/);
});

function gravar(comLinha, dados, campos, lab = 'Sim') {
  const f = fixture();
  const r = f.row('A', { awb: '620X41337652', campos: campos(f.i) });
  f.row('B', { awb: '620X99999999' });
  f.semear();
  f.agenda.avulsas = 0;
  const anterior = r.slice();
  f.comLock(() => f.c.agendaGravarTransportesDoEvento_(f.agenda, 2, dados, lab, false, comLinha ? anterior : undefined));
  return { linhas: JSON.stringify(f.agenda.rows), historico: JSON.stringify(f.ledger().rows.map((l) => l.slice(0, 10))), avulsas: f.agenda.avulsas };
}

test('transportes gravados com a linha ja lida ficam iguais e sem releituras entre escritas', () => {
  const vinculado = (i) => ({ [i.cb.nome]: 'DHL', [i.cb.status]: 'Agendado',
    [i.backupAgendaRef]: JSON.stringify({ id: 'B', slot: 'I', awb: '620X99999999' }),
    [i.backup2Dados]: JSON.stringify({ nome: 'MARKEN', status: 'Agendado', agendamentos: [{ id: 'B', slot: 'I', awb: '620X99999999' }] }) });
  const courier1 = { nome: 'MARKEN', temperatura: 'CONGELADO', status: 'Agendado', awb: '620X41337652', awbTouched: false };
  const casos = [
    [{ tipo: 'Visita', courier1, backup: {}, backup2: {} }, () => ({})],
    [{ tipo: 'Visita', courier1, backup: { nome: 'DHL', status: 'Agendado' }, backup2: { nome: 'MARKEN', status: 'Agendado' } }, vinculado],
    [{ tipo: 'Visita', courier1, backup: { nome: 'DHL', status: 'Não Agendado' }, backup2: { nome: 'MARKEN', status: 'Não Agendado' } }, vinculado],
    [{ tipo: 'Visita', courier1 }, vinculado, 'Não']
  ];
  casos.forEach(([dados, campos, lab], indice) => {
    const relendo = gravar(false, dados, campos, lab);
    const comLinha = gravar(true, dados, campos, lab);
    assert.equal(comLinha.linhas, relendo.linhas, 'caso ' + indice);
    assert.equal(comLinha.historico, relendo.historico, 'caso ' + indice);
    assert.ok(relendo.avulsas > 0);
    assert.equal(comLinha.avulsas, 0, 'caso ' + indice);
  });
});

test('AWB gravada com Backup vinculado a propria linha rele o vinculo sincronizado', () => {
  const f = fixture();
  const r = f.row('A', { campos: { [f.i.backup2Dados]: JSON.stringify({ nome: 'MARKEN', status: 'Agendado', agendamentos: [{ id: 'A', slot: 'II', awb: '' }] }) } });
  f.c.agendaSetAwbValue_ = (range, awb) => range.setValue(awb);
  f.comLock(() => f.c.agendaGravarTransportesDoEvento_(f.agenda, 2, { tipo: 'Visita',
    courier2: { nome: 'MARKEN', awb: '620X77777777', awbTouched: true }, backup: {}, backup2: { nome: 'MARKEN', status: 'Agendado' } }, 'Sim', false, r.slice()));
  assert.equal(JSON.parse(f.agenda.rows[1][f.i.backup2Dados]).agendamentos[0].awb, '620X77777777');
});
