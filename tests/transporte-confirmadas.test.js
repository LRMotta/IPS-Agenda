'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runFiles, readProjectFile } = require('./helpers/load-app-script');

const plano = (v) => JSON.parse(JSON.stringify(v));

class FakeDate extends Date {
  constructor(...args) { super(...(args.length ? args : [2026, 9, 2, 12])); } // sexta 02/10/2026
}

const ARQUIVOS = ['AgendaServerRules.gs', 'WebApp.gs', 'TransporteCodexConfig.gs', 'TransporteRegistros.gs', 'TransporteTarefas.gs',
  'TransporteEmails.gs', 'TransporteEnvio.gs', 'TransportePeticionamento.gs', 'CourierLembretes.gs', 'TransporteConfirmadas.gs'];

function mensagem(id, opcoes) {
  const o = Object.assign({ from: 'eu@ucs.example', to: 'coleta@marken.example', cc: '', corpo: '', data: new Date(2026, 9, 1, 10), assunto: 'Pedido de coleta' }, opcoes);
  return {
    getId: () => id, getFrom: () => o.from, getTo: () => o.to, getCc: () => o.cc, getDate: () => o.data,
    isDraft: () => false, isInTrash: () => false, getPlainBody: () => o.corpo, getBody: () => '<p>' + o.corpo + '</p>', getSubject: () => o.assunto,
    getThread: () => o.thread
  };
}

function cenario(ajustar) {
  const enviados = [];
  const auditorias = [];
  const mensagens = [];
  const thread = { getId: () => 'T1', getMessages: () => mensagens };
  const ctx = {
    Date: FakeDate,
    Logger: { log() {} },
    Utilities: { formatDate: (d) => d.toISOString().slice(0, 10) },
    Session: { getActiveUser: () => ({ getEmail: () => 'eu@ucs.example' }) },
    GmailApp: {
      getAliases: () => [],
      getMessageById: (id) => { const m = mensagens.find((x) => x.getId() === id); if (!m) throw new Error('sem acesso'); return m; },
      search: () => [thread]
    },
    SpreadsheetApp: { flush() {} }
  };
  const s = runFiles(ARQUIVOS, ctx);
  const i = s.AGENDA_CFG.idx;
  const row = Array(s.AGENDA_CFG.lastCol).fill('');
  row[i.id] = 'ag1'; row[i.data] = '06/10/2026'; row[i.hora] = '09:00'; row[i.status] = 'Agendado';
  row[i.participante] = 'Pessoa'; row[i.projeto] = 'Estudo X'; row[i.visita] = 'V1';
  row[i.c1.nome] = 'MARKEN'; row[i.c1.status] = 'Confirmado'; row[i.c1.awb] = '123456'; row[i.c1.temp] = 'CONGELADO'; row[i.c1.destino] = 'LAB X';
  const sheet = {
    getRange(linha, coluna) {
      return {
        getDisplayValues: () => [row.map((v) => String(v))],
        setValue: (v) => { row[coluna - 1] = v; }
      };
    }
  };
  const ref = 'IPS-TRP-AG1-T1';
  mensagens.push(mensagem('m1', { corpo: 'Pedido ' + ref, thread }));
  mensagens.push(mensagem('m2', { from: 'Marken <coleta@marken.example>', to: 'eu@ucs.example', cc: 'equipe@ucs.example', corpo: 'Confirmado AWB 123456', data: new Date(2026, 9, 1, 15), assunto: 'RE: Pedido de coleta', thread }));
  Object.assign(s, {
    transporteAssertOperador_: () => ({ ok: true, role: 'admin', userEmail: 'eu@ucs.example' }),
    codexAssertCanWrite_: () => ({ ok: true, role: 'admin' }),
    getAgendaSheetForRead_: () => sheet,
    getAgendaSheet_: () => sheet,
    encontrarLinhaPorId: (_sh, id) => (id === 'ag1' ? 2 : null),
    getAgendaCourierRows_: () => [{ nome: 'MARKEN', email: 'coleta@marken.example', emailAmbiente: '', emailCongelado: '' }],
    transporteOperacoesRows_: () => [{ agendaId: 'ag1', slot: '1', gmailMessageId: 'm1' }],
    codexWithDocumentLock_: (_n, fn) => fn(),
    codexWriteAuditChanges_: (...args) => auditorias.push(args),
    agendaInvalidateWindowCache_: () => {},
    courierLembreteAssinaturaHtml_: () => '',
    CodexExternalEffects_: { replyAll: (m, corpo, opcoes) => { enviados.push({ id: m.getId(), corpo, opcoes }); } }
  });
  if (ajustar) ajustar({ s, row, i, mensagens, thread });
  return { s, row, i, enviados, auditorias, mensagens, thread };
}

test('aba Confirmadas: Confirmado de qualquer data, sem prazo vermelho; ações conforme a data; Coletado e Agendado ficam fora', () => {
  const s = runFiles(ARQUIVOS, { Date: FakeDate, Logger: { log() {} }, Utilities: { formatDate: (d) => d.toISOString().slice(0, 10) } });
  const i = s.AGENDA_CFG.idx;
  const linha = (id, data, status) => {
    const r = Array(s.AGENDA_CFG.lastCol).fill('');
    r[i.id] = id; r[i.data] = data; r[i.hora] = '09:00'; r[i.status] = 'Agendado'; r[i.participante] = 'P ' + id;
    r[i.c1.nome] = 'MARKEN'; r[i.c1.status] = status; r[i.c1.awb] = '9' + id.length;
    ['c2', 'c3', 'c4'].forEach((c) => { r[i[c].nome] = ''; });
    return r;
  };
  const hoje = new FakeDate();
  const r = plano(s.transporteTarefasConstruir_({ hoje, agora: hoje, feriados: {}, operacoes: [], preparos: {}, nomes: {}, linhas: [
    linha('a', '06/10/2026', 'Confirmado'),
    linha('b', '02/10/2026', 'Confirmado'),
    linha('c', '01/10/2026', 'Confirmado'),
    linha('d', '06/10/2026', 'Coletado'),
    linha('e', '06/10/2026', 'Agendado'),
    linha('f', '06/10/2026', 'Cancelado')
  ] }));
  // Futura: só cancelar. Hoje: enviar e cancelar. Passada (coleta feita, falta marcar): só enviar.
  assert.deepEqual(r.acompanhar.confirmadas.map((x) => [x.agendaId, x.slotRotulo, x.podeEnviar, x.podeCancelar, x.prazoLabel]).sort(),
    [['a', 'Transporte I', false, true, ''], ['b', 'Transporte I', true, true, ''], ['c', 'Transporte I', true, false, '']]);
  assert.deepEqual(r.acompanhar.confirmacao.map((x) => x.agendaId), ['e']);
  assert.deepEqual(r.tarefas, []);
});

test('prévia: responde à última mensagem com a courier entre os destinatários e sugere o texto', () => {
  const { s } = cenario();
  const p = plano(s.getTransporteCancelamento('ag1', '1'));
  assert.equal(p.ok, true);
  assert.equal(p.mensagemId, 'm2');
  assert.deepEqual(p.destinatarios, ['coleta@marken.example', 'equipe@ucs.example']);
  assert.match(p.texto, /cancelamento da coleta agendada para 06\/10\/2026, às 09:00 \(AWB 123456\)/);
});

test('confirmar: envia o texto padrão em resposta a todos, grava Cancelado e audita', () => {
  const { s, row, i, enviados, auditorias } = cenario();
  const r = plano(s.cancelarTransporteConfirmado('ag1', '1', 'm2'));
  assert.equal(r.ok, true);
  assert.equal(r.emailEnviado, true);
  assert.equal(row[i.c1.status], 'Cancelado');
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].id, 'm2');
  assert.match(enviados[0].corpo, /^Prezados,\n\nSolicitamos o cancelamento da coleta agendada para 06\/10\/2026, às 09:00 \(AWB 123456\)[\s\S]*Ref\. IPS: IPS-TRP-AG1-T1\nCancelamento IPS: ag1:1/);
  assert.match(enviados[0].opcoes.htmlBody, /Cancelamento IPS: ag1:1/);
  assert.equal(auditorias.length, 1);
  assert.deepEqual(plano(auditorias[0][3]), [{ field: 'Transporte I - Status', oldValue: 'Confirmado', newValue: 'Cancelado' }]);
});

test('mensagem nova na conversa depois da prévia: não envia nem grava', () => {
  const { s, row, i, enviados, mensagens, thread } = cenario();
  mensagens.push(mensagem('m3', { from: 'coleta@marken.example', to: 'eu@ucs.example', corpo: 'Atualização AWB 123456', data: new Date(2026, 9, 2, 9), thread }));
  const r = plano(s.cancelarTransporteConfirmado('ag1', '1', 'm2'));
  assert.equal(r.conflito, true);
  assert.equal(enviados.length, 0);
  assert.equal(row[i.c1.status], 'Confirmado');
});

test('status mudou (Coletado) ou data passada: recusa sem e-mail', () => {
  const coletado = cenario(({ row, i }) => { row[i.c1.status] = 'Coletado'; });
  assert.equal(plano(coletado.s.cancelarTransporteConfirmado('ag1', '1', 'm2')).conflito, true);
  assert.equal(coletado.enviados.length, 0);
  const passado = cenario(({ row, i }) => { row[i.data] = '01/10/2026'; });
  assert.match(plano(passado.s.getTransporteCancelamento('ag1', '1')).erro, /já passou/);
});

test('falha no envio não grava Cancelado; nova tentativa com o marcador já na conversa não repete o e-mail', () => {
  const { s, row, i, mensagens, thread } = cenario();
  s.CodexExternalEffects_ = { replyAll: () => { throw new Error('Gmail indisponível'); } };
  assert.throws(() => s.cancelarTransporteConfirmado('ag1', '1', 'm2'), /Gmail indisponível/);
  assert.equal(row[i.c1.status], 'Confirmado');
  // O Gmail aceitou a mensagem antes do erro: o marcador aparece na conversa.
  mensagens.push(mensagem('m4', { corpo: 'Texto\n\nCancelamento IPS: ag1:1', data: new Date(2026, 9, 2, 10), thread }));
  const enviados = [];
  s.CodexExternalEffects_ = { replyAll: () => enviados.push(1) };
  const previa = plano(s.getTransporteCancelamento('ag1', '1'));
  assert.equal(previa.jaEnviado, true);
  const r = plano(s.cancelarTransporteConfirmado('ag1', '1', ''));
  assert.equal(r.ok, true);
  assert.equal(r.emailEnviado, false);
  assert.equal(enviados.length, 0);
  assert.equal(row[i.c1.status], 'Cancelado');
});

test('Agendado (aba Acompanhar): cancela respondendo ao próprio pedido, com o texto de coleta solicitada', () => {
  const { s, row, i, enviados, auditorias } = cenario(({ row: r, i: idx, mensagens }) => { r[idx.c1.status] = 'Agendado'; mensagens.length = 1; });
  const p = plano(s.getTransporteCancelamento('ag1', '1'));
  assert.equal(p.mensagemId, 'm1');
  assert.deepEqual(p.destinatarios, ['coleta@marken.example']);
  assert.match(p.texto, /cancelamento da coleta solicitada para 06\/10\/2026/);
  assert.equal(plano(s.cancelarTransporteConfirmado('ag1', '1', 'm1')).emailEnviado, true);
  assert.equal(enviados[0].id, 'm1');
  assert.equal(row[i.c1.status], 'Cancelado');
  assert.deepEqual(plano(auditorias[0][3]), [{ field: 'Transporte I - Status', oldValue: 'Agendado', newValue: 'Cancelado' }]);
});

test('PINEX aguardando os números: cancela em "Docs gerados"; nas demais couriers esse status é recusado', () => {
  const pinex = cenario(({ s: srv, row, i, mensagens, thread }) => {
    row[i.c1.nome] = 'Pinex'; row[i.c1.status] = 'Docs gerados'; row[i.c1.awb] = '';
    mensagens.length = 0;
    mensagens.push(mensagem('f1', { to: 'coleta@pinex.example', corpo: 'Formulário IPS-TRP-AG1-T1', thread }));
    srv.getAgendaCourierRows_ = () => [{ nome: 'PINEX', email: 'coleta@pinex.example', emailAmbiente: '', emailCongelado: '' }];
    srv.transporteOperacoesRows_ = () => [{ agendaId: 'ag1', slot: '1', courier: 'PINEX (Agendamento)', estado: 'INATIVA', gmailMessageId: 'f1' }];
  });
  assert.equal(plano(pinex.s.getTransporteCancelamento('ag1', '1')).mensagemId, 'f1');
  assert.equal(plano(pinex.s.cancelarTransporteConfirmado('ag1', '1', 'f1')).ok, true);
  assert.equal(pinex.row[pinex.i.c1.status], 'Cancelado');
  const marken = cenario(({ row, i }) => { row[i.c1.status] = 'Docs gerados'; });
  assert.equal(plano(marken.s.cancelarTransporteConfirmado('ag1', '1', 'm2')).conflito, true);
  assert.equal(marken.enviados.length, 0);
});

test('coleta pedida de novo depois de um cancelamento: o e-mail antigo não dispensa o novo', () => {
  const { s, row, i, enviados, mensagens, thread } = cenario(({ row: r, i: idx }) => { r[idx.c1.status] = 'Agendado'; });
  mensagens.push(mensagem('m4', { corpo: 'Cancelamento IPS: ag1:1', data: new Date(2026, 9, 1, 16), thread }));
  // A resposta da courier ao cancelamento não é um pedido novo.
  mensagens.push(mensagem('m5', { from: 'coleta@marken.example', to: 'eu@ucs.example', corpo: 'Cancelado', data: new Date(2026, 9, 1, 17), thread }));
  assert.equal(plano(s.getTransporteCancelamento('ag1', '1')).jaEnviado, true);
  mensagens.push(mensagem('m6', { from: 'colega@ucs.example', cc: 'eu@ucs.example', corpo: 'Novo pedido IPS-TRP-AG1-T1', data: new Date(2026, 9, 2, 8), thread }));
  assert.equal(plano(s.getTransporteCancelamento('ag1', '1')).mensagemId, 'm6');
  assert.equal(plano(s.cancelarTransporteConfirmado('ag1', '1', 'm6')).emailEnviado, true);
  assert.equal(enviados.length, 1);
  assert.equal(row[i.c1.status], 'Cancelado');
});

test('Marcar como enviada continua só para Confirmado', () => {
  const { s, row, i } = cenario(({ row: r, i: idx }) => { r[idx.c1.status] = 'Agendado'; r[idx.data] = '02/10/2026'; });
  assert.equal(plano(s.marcarTransporteConfirmadoEnviado('ag1', '1', '123456')).conflito, true);
  assert.equal(row[i.c1.status], 'Agendado');
});

test('sem conversa com a courier no Gmail de quem cancela: orienta cancelar pelo Gmail', () => {
  const { s, enviados } = cenario(({ s: srv, mensagens }) => {
    mensagens.length = 0;
    srv.transporteOperacoesRows_ = () => [];
  });
  assert.match(plano(s.getTransporteCancelamento('ag1', '1')).erro, /Não encontrei/);
  assert.match(plano(s.cancelarTransporteConfirmado('ag1', '1', 'm2')).erro, /Não encontrei/);
  assert.equal(enviados.length, 0);
});

test('contratos: RPCs públicas com admin no servidor, chamadas pela tela, ícone de cancelar e caixa de confirmação', () => {
  const fonte = readProjectFile('TransporteConfirmadas.gs');
  assert.match(fonte, /^function getTransporteCancelamento\(agendaId, slot\) \{\n  transporteAssertOperador_\(\);/m);
  assert.match(fonte, /^function cancelarTransporteConfirmado\(agendaId, slot, mensagemId\) \{\n  transporteAssertOperador_\(\);\n  codexAssertCanWrite_\(/m);
  assert.doesNotMatch(fonte, /(?<!CodexExternalEffects_)\.replyAll\(/,'o envio passa pelo adaptador simulável');
  assert.match(fonte, /CodexExternalEffects_\.replyAll\(/);
  const tela = readProjectFile('IndexTransporteCentralScripts.html');
  assert.ok(tela.includes('.getTransporteCancelamento('));
  assert.ok(tela.includes('.cancelarTransporteConfirmado('));
  assert.match(tela, /transpCentralIcone\('tc-icone-perigo', 'cancel', 'Cancelar transporte'/);
  const modais = readProjectFile('IndexExtraModals.html');
  assert.match(modais, /id="modalCancelarTransporteCentral"[^>]*data-accessible-dialog/);
  assert.match(modais, /Deseja mesmo cancelar este transporte\?/);
  assert.match(modais, /class="btn-danger tc-canc-confirmar"/);
  assert.ok(readProjectFile('IndexTransporteCentralContent.html').includes('data-tc-tab="confirmadas"'));
});

test('marcar como enviada: grava Enviado e audita; recusa antes da data, com status ou AWB diferentes', () => {
  const { s, row, i, auditorias, enviados } = cenario(({ row: r, i: idx }) => { r[idx.data] = '02/10/2026'; });
  s.agendaDateIsAfterToday_ = (d) => d.getTime() > new Date(2026, 9, 2, 23, 59).getTime();
  assert.equal(plano(s.marcarTransporteConfirmadoEnviado('ag1', '1', '999')).conflito, true, 'AWB diferente');
  assert.equal(row[i.c1.status], 'Confirmado');
  const r = plano(s.marcarTransporteConfirmadoEnviado('ag1', '1', '123456'));
  assert.equal(r.ok, true);
  assert.equal(row[i.c1.status], 'Enviado');
  assert.equal(enviados.length, 0, 'não envia e-mail');
  assert.deepEqual(plano(auditorias[0][3]), [{ field: 'Transporte I - Status', oldValue: 'Confirmado', newValue: 'Enviado' }]);
  assert.equal(plano(s.marcarTransporteConfirmadoEnviado('ag1', '1', '123456')).conflito, true, 'já não está Confirmado');
  const futuro = cenario();
  futuro.s.agendaDateIsAfterToday_ = (d) => d.getTime() > new Date(2026, 9, 2, 23, 59).getTime();
  assert.match(plano(futuro.s.marcarTransporteConfirmadoEnviado('ag1', '1', '123456')).erro, /a partir da data da visita/);
  assert.equal(futuro.row[i.c1.status], 'Confirmado');
  const fonte = readProjectFile('TransporteConfirmadas.gs');
  assert.match(fonte, /^function marcarTransporteConfirmadoEnviado\(agendaId, slot, awb\) \{\n  transporteAssertOperador_\(\);\n  codexAssertCanWrite_\(/m);
  assert.ok(readProjectFile('IndexTransporteCentralScripts.html').includes('.marcarTransporteConfirmadoEnviado('));
});

test('data passada sem desfecho: foi enviada exige AWB; não foi enviada grava Cancelado sem e-mail', () => {
  const passado = (status, awb) => cenario(({ s, row, i }) => {
    row[i.data] = '01/10/2026'; row[i.c1.status] = status; row[i.c1.awb] = awb;
    s.agendaDateIsAfterToday_ = () => false;
    s.agendaDateIsBeforeToday_ = (v) => v === '01/10/2026';
  });
  const enviada = passado('Agendado', '123456');
  assert.equal(plano(enviada.s.marcarTransporteConfirmadoEnviado('ag1', '1', '123456')).ok, true);
  assert.equal(enviada.row[enviada.i.c1.status], 'Enviado');
  const semAwb = passado('Não Agendado', '');
  assert.match(plano(semAwb.s.marcarTransporteConfirmadoEnviado('ag1', '1', '')).erro, /Informe a AWB/);
  assert.equal(plano(semAwb.s.encerrarTransporteNaoEnviado('ag1', '1', '')).ok, true);
  assert.equal(semAwb.row[semAwb.i.c1.status], 'Cancelado');
  assert.equal(semAwb.enviados.length, 0);
  assert.match(semAwb.auditorias[0][4], /não foi enviado/);
  assert.equal(plano(passado('Confirmado', '123456').s.encerrarTransporteNaoEnviado('ag1', '1', '123456')).conflito, true);
  assert.equal(plano(passado('Agendado', '123456').s.encerrarTransporteNaoEnviado('ag1', '1', '9')).conflito, true);
  const futuro = cenario(({ s, row, i }) => { row[i.c1.status] = 'Agendado'; s.agendaDateIsBeforeToday_ = () => false; });
  assert.equal(plano(futuro.s.encerrarTransporteNaoEnviado('ag1', '1', '123456')).conflito, true);
  assert.equal(futuro.row[futuro.i.c1.status], 'Agendado');
});

test('várias enviadas: cada uma pela marcação individual; conflito não impede as outras; erro inesperado encerra o lote', () => {
  const real = cenario(({ row, i }) => { row[i.data] = '02/10/2026'; });
  real.s.agendaDateIsAfterToday_ = () => false;
  const r1 = plano(real.s.marcarTransportesConfirmadosEnviados([{ agendaId: 'ag1', slot: '1', awb: '999' }, { agendaId: 'ag1', slot: '1', awb: '123456' }, { agendaId: '', slot: '1' }]));
  assert.deepEqual(r1.resultados.map((x) => x.ok), [false, true, false]);
  assert.match(r1.resultados[0].erro, /AWB deste transporte mudou/);
  assert.equal(real.row[real.i.c1.status], 'Enviado');
  assert.equal(real.auditorias.length, 1);

  const { s } = cenario();
  const chamadas = [];
  s.marcarTransporteConfirmadoEnviado = (id, slot, awb) => {
    chamadas.push([id, slot, awb]);
    if (id === 'b') throw new Error('lock');
    return { ok: true };
  };
  const item = (agendaId, slot = '1') => ({ agendaId, slot, awb: 'A' + agendaId });
  const r = plano(s.marcarTransportesConfirmadosEnviados([item('a', '2'), item('b'), item('c')]));
  assert.deepEqual(chamadas, [['a', '2', 'Aa'], ['b', '1', 'Ab']]);
  assert.deepEqual(r.resultados.map((x) => x.ok), [true, false, false]);
  assert.match(r.resultados[2].erro, /Não foi tentado/);
  assert.ok(plano(s.marcarTransportesConfirmadosEnviados([])).erro);
  assert.match(plano(s.marcarTransportesConfirmadosEnviados(Array.from({ length: 31 }, () => item('a')))).erro, /no máximo 30/);
  assert.match(readProjectFile('TransporteConfirmadas.gs'), /function marcarTransportesConfirmadosEnviados\([^)]*\) \{\r?\n  transporteAssertOperador_\(\);\r?\n  codexAssertCanWrite_\(/);
});

function cobranca(registros, ajustar) {
  const linhas = registros;
  const c = cenario((x) => {
    x.row[x.i.c1.status] = 'Agendado';
    x.s.courierLembreteRows_ = () => linhas.map((l) => Object.assign({}, l));
    x.s.courierLembreteSalvar_ = (item, estado, detalhe, thread) => {
      Object.assign(item, { estado, detalhe, thread, atualizado: new Date() });
      const n = linhas.findIndex((l) => l.key === item.key);
      if (n >= 0) linhas[n] = Object.assign({}, item); else linhas.push(Object.assign({}, item));
    };
    if (ajustar) ajustar(x);
  });
  return Object.assign(c, { linhas });
}
const registro = (extra) => Object.assign({ key: 'ag1:1', agendaId: 'ag1', slot: '1', gerado: new Date(2026, 9, 1), base: 'b', estado: 'BASE', atualizado: new Date(2026, 9, 1) }, extra);

test('Cobrar agora: prévia, envio na conversa, registro ENVIADO (o monitor não repete) e auditoria', () => {
  const c = cobranca([registro()]);
  const p = plano(c.s.getTransporteCobranca('ag1', '1'));
  assert.equal(p.ok, true);
  assert.equal(p.courierRespondeu, true, 'a última mensagem é da courier');
  assert.match(p.texto, /confirmação da coleta prevista para 06\/10\/2026 \(AWB: 123456\)/);
  assert.equal(c.enviados.length, 0);
  assert.equal(plano(c.s.cobrarCourierTransporte('ag1', '1', p.mensagemId, p.versao)).ok, true);
  assert.equal(c.enviados.length, 1);
  assert.match(c.enviados[0].corpo, /Ref\. IPS: IPS-TRP-AG1-T1\nCobrança IPS: ag1:1/);
  assert.doesNotMatch(c.enviados[0].corpo, /Cancelamento IPS/);
  assert.deepEqual([c.linhas.length, c.linhas[0].estado, c.linhas[0].thread], [1, 'ENVIADO', 'T1']);
  assert.equal(c.row[c.i.c1.status], 'Agendado');
  assert.equal(c.auditorias.length, 1);
  // Outra pessoa com a prévia antiga não envia uma segunda cobrança.
  assert.equal(plano(c.s.cobrarCourierTransporte('ag1', '1', p.mensagemId, p.versao)).conflito, true);
  assert.equal(c.enviados.length, 1);
  assert.ok(plano(c.s.getTransporteCobranca('ag1', '1')).cobradaEm);
});

test('Cobrar agora: sem registro cria um; e-mail novo, confirmado, data passada e envio em andamento recusam', () => {
  const novo = cobranca([]);
  assert.equal(plano(novo.s.cobrarCourierTransporte('ag1', '1', 'm2', '')).ok, true);
  assert.equal(novo.linhas[0].estado, 'ENVIADO');
  assert.equal(plano(novo.s.cobrarCourierTransporte('ag1', '1', 'm1', '')).conflito, true);
  for (const mudar of [(x) => { x.row[x.i.c1.status] = 'Confirmado'; }, (x) => { x.row[x.i.data] = '01/10/2026'; }]) {
    const c = cobranca([registro()], mudar);
    assert.equal(plano(c.s.cobrarCourierTransporte('ag1', '1', 'm2', '')).conflito, true);
    assert.equal(c.enviados.length, 0);
  }
  const andamento = cobranca([registro({ estado: 'TENTATIVA', atualizado: new Date() })], (x) => { x.s.Date.now = () => Date.now(); });
  assert.match(plano(andamento.s.getTransporteCobranca('ag1', '1')).erro, /sendo enviada agora/);
});

test('Cobrar agora: falha do Gmail fica INCERTO, sem liberar a cobrança automática', () => {
  const c = cobranca([registro()]);
  c.s.CodexExternalEffects_ = { replyAll: () => { throw new Error('tempo esgotado'); } };
  const p = plano(c.s.getTransporteCobranca('ag1', '1'));
  assert.match(plano(c.s.cobrarCourierTransporte('ag1', '1', p.mensagemId, p.versao)).erro, /não confirmou o envio/);
  assert.equal(c.linhas[0].estado, 'INCERTO');
  assert.equal(c.auditorias.length, 0);
});

test('situação da cobrança: vale o registro do vínculo mais recente', () => {
  const { s } = cenario();
  const r = plano(s.courierLembreteResumo_([registro({ estado: 'ENVIADO' }), registro({ key: 'ag1:1:V2', gerado: new Date(2026, 9, 2), estado: 'REVISAO', detalhe: 'Revisar' })]));
  assert.deepEqual(r, { 'ag1|1': { estado: 'REVISAO', texto: 'Revisar' } });
});

test('contratos: Cobrar agora e Não foi enviada autorizam no servidor', () => {
  assert.match(readProjectFile('CourierLembretes.gs'), /function cobrarCourierTransporte\([^)]*\) \{\r?\n  var access = transporteAssertOperador_\(\);\r?\n  codexAssertCanWrite_\(/);
  assert.match(readProjectFile('CourierLembretes.gs'), /function getTransporteCobranca\([^)]*\) \{\r?\n  transporteAssertOperador_\(\);/);
  assert.match(readProjectFile('TransporteConfirmadas.gs'), /function encerrarTransporteNaoEnviado\([^)]*\) \{\r?\n  transporteAssertOperador_\(\);\r?\n  codexAssertCanWrite_\(/);
});

// Agenda: cancelar o transporte pela edição do agendamento (ou cancelar a visita) não pode deixar a coleta pedida.
function aplicarAgenda(c, statusNovo, agendamentoCancelando, decisoes) {
  const preparo = c.s.agendaTransporteCancelamentoPreparar_('ag1', decisoes);
  if (preparo.erro) return plano(preparo);
  const row = c.row.slice();
  return plano(c.s.agendaTransporteCancelamentoAplicar_(c.s.getAgendaSheet_(), 2, row, (slot) => (slot === '1' ? statusNovo : row[c.i['c' + slot].status]), agendamentoCancelando, preparo));
}

test('Agenda: transporte com coleta pedida passando a Cancelado sem decisão devolve a pendência, sem e-mail', () => {
  const c = cenario();
  const r = aplicarAgenda(c, 'Cancelado', false);
  assert.match(r.erro, /coleta pedida à courier/);
  assert.deepEqual(r.transporteCancelamentoPendente.map((p) => [p.slot, p.slotRotulo, p.courier, p.awb, p.data]), [['1', 'Transporte I', 'MARKEN', '123456', '06/10/2026']]);
  assert.equal(c.enviados.length, 0);
  // Visita cancelada com o transporte ainda Confirmado: mesma pendência.
  assert.equal(aplicarAgenda(c, 'Confirmado', true).transporteCancelamentoPendente.length, 1);
  // Sem mudança no transporte nem na visita: nada a decidir e nada lido.
  assert.deepEqual(aplicarAgenda(c, 'Confirmado', false), { cancelar: [], nota: '' });
});

test('Agenda: sem coleta a cancelar (data passada, Coletado, visita já cancelada) não pede decisão', () => {
  [({ row, i }) => { row[i.data] = '01/10/2026'; }, ({ row, i }) => { row[i.c1.status] = 'Coletado'; }, ({ row, i }) => { row[i.status] = 'Cancelado'; }]
    .forEach((ajuste) => {
      const c = cenario(ajuste);
      assert.deepEqual(aplicarAgenda(c, 'Cancelado', true), { cancelar: [], nota: '' });
    });
});

test('Agenda: com o envio confirmado, responde a todos na conversa uma vez e marca o transporte para Cancelado', () => {
  const c = cenario();
  const r = aplicarAgenda(c, 'Cancelado', false, [{ slot: '1', enviar: true, mensagemId: 'm2' }]);
  assert.deepEqual(r.cancelar, ['1']);
  assert.match(r.nota, /Transporte I: cancelamento pedido à courier por e-mail \(resposta à mensagem m2\)/);
  assert.equal(c.enviados.length, 1);
  assert.equal(c.enviados[0].id, 'm2');
  assert.match(c.enviados[0].corpo, /Solicitamos o cancelamento da coleta agendada[\s\S]*Cancelamento IPS: ag1:1/);
});

test('Agenda: "Já avisei a courier" cancela sem e-mail e registra na nota', () => {
  const c = cenario();
  const r = aplicarAgenda(c, 'Confirmado', true, [{ slot: '1', semEmail: true }]);
  assert.deepEqual(r.cancelar, ['1']);
  assert.match(r.nota, /Transporte I: sem e-mail pelo app/);
  assert.equal(c.enviados.length, 0);
});

test('Agenda: mensagem nova na conversa ou transporte alterado depois da prévia não envia', () => {
  const nova = cenario(({ mensagens, thread }) => {
    mensagens.push(mensagem('m3', { from: 'coleta@marken.example', to: 'eu@ucs.example', corpo: 'AWB 123456', data: new Date(2026, 9, 2, 9), thread }));
  });
  assert.match(aplicarAgenda(nova, 'Cancelado', false, [{ slot: '1', enviar: true, mensagemId: 'm2' }]).erro, /chegou um e-mail novo/);
  assert.equal(nova.enviados.length, 0);
  const alterado = cenario();
  const preparo = alterado.s.agendaTransporteCancelamentoPreparar_('ag1', [{ slot: '1', enviar: true, mensagemId: 'm2' }]);
  alterado.row[alterado.i.c1.status] = 'Agendado';
  const r = plano(alterado.s.agendaTransporteCancelamentoAplicar_(alterado.s.getAgendaSheet_(), 2, alterado.row.slice(), () => 'Cancelado', false, preparo));
  assert.match(r.erro, /o transporte mudou/);
  assert.equal(alterado.enviados.length, 0);
});

test('contratos da Agenda: edição e cancelamento da visita pedem a decisão antes de gravar', () => {
  const web = readProjectFile('WebApp.gs');
  const edicao = web.slice(web.indexOf('function atualizarAgendaEventoCompleto('), web.indexOf('function cancelarAgendaEvento('));
  assert.ok(edicao.indexOf('agendaTransporteCancelamentoPreparar_(') < edicao.indexOf('codexWithDocumentLock_('), 'Gmail fora do lock');
  assert.ok(edicao.indexOf('agendaTransporteCancelamentoAplicar_(') > -1 && edicao.indexOf('agendaTransporteCancelamentoAplicar_(') < edicao.indexOf('.setValues([['), 'decisão antes da primeira escrita');
  const cancelar = web.slice(web.indexOf('function cancelarAgendaEvento('), web.indexOf('function atualizarStatusRequisicaoAgenda('));
  assert.ok(cancelar.indexOf('agendaTransporteCancelamentoAplicar_(') > -1 && cancelar.indexOf('agendaTransporteCancelamentoAplicar_(') < cancelar.indexOf(".setValue('Cancelado')"));
  const agenda = readProjectFile('IndexAgendaScripts.html');
  assert.match(agenda, /payload\.transporteCancelamentos = opts\.transporteCancelamentos/);
  assert.match(agenda, /res\.transporteCancelamentoPendente[\s\S]*transpCentralCancelamentoPelaAgenda\(/);
  assert.match(agenda, /\.cancelarAgendaEvento\(id, motivo, decisoes \|\| null\)/);
  const tc = readProjectFile('IndexTransporteCentralScripts.html');
  assert.match(tc, /function transpCentralCancelamentoPelaAgenda\(itens, aoDecidir\)/);
  assert.match(readProjectFile('IndexExtraModals.html'), /id="tcCancSemEmail" onclick="transpCentralCancelamentoSemEmail\(\)" hidden>Já avisei a courier/);
});
