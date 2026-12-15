'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readProjectFile, runFile } = require('./helpers/load-app-script');
const { FakeSheet, FakeSpreadsheet } = require('./helpers/fake-spreadsheet');

function norm(value) {
  return String(value || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function transportServer(extra = {}) {
  const book = extra.book || new FakeSpreadsheet({});
  return runFile('TransporteCodexConfig.gs', {
    getCodexSpreadsheet_: () => book,
    SpreadsheetApp: { getActiveSpreadsheet: () => book, flush() {} },
    codexGetAllowedUsers_: () => ({ 'operador@example.invalid': { active: true } }),
    normText_: norm,
    normalizarAwbCourier_: value => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, ''),
    codexCourierRequiresAwb_: courier => ['marken', 'ocasa', 'pinex'].includes(norm(courier)),
    ...extra,
    book
  });
}

test('referencia discreta identifica Agenda e slot e a pendencia nasce apos uma hora', () => {
  const book = new FakeSpreadsheet({});
  const server = transportServer({ book });
  const registro = server.transporteRegistrarDocumentacaoGerada_({
    agendaId: 'evt-123',
    slot: 'II',
    courier: 'DHL',
    geradoPor: 'usuario@example.invalid',
    pdfId: 'PDF-1',
    pdfNome: 'docs.pdf',
    rascunhoId: 'DRAFT-1',
    awbDocumento: '620X41337652', rascunhoOk: true
  });

  assert.equal(registro.referencia, 'IPS-TRP-EVT-123-T2');
  assert.match(server.transporteMonitorRefHtml_(registro.referencia), /font-size:9px/);
  assert.equal(server.transporteDocumentosSemEnvioPendencias_(new Date(Date.now() + 59 * 60 * 1000)).length, 0);
  const pendentes = server.transporteDocumentosSemEnvioPendencias_(new Date(Date.now() + 61 * 60 * 1000));
  assert.equal(pendentes.length, 1);
  assert.match(pendentes[0].motivo, /mais de 1 hora/);
});

test('regenerar documentos preserva a evidencia somente com o mesmo hash', () => {
  const book = new FakeSpreadsheet({});
  const server = transportServer({ book });
  const primeiro = server.transporteRegistrarDocumentacaoGerada_({
    agendaId: 'EVT-REGERAR', slot: '3', courier: 'MARKEN',
    pdfId: 'PDF-ANTIGO', pdfNome: 'antigo.pdf', awbDocumento: '620X41337652', rascunhoOk: true, pdfHash: 'HASH-IGUAL'
  });
  const identificadoEm = new Date('2026-09-11T16:48:00-03:00');
  const enviadoEm = new Date('2026-09-11T16:49:00-03:00');
  const verificadoEm = new Date('2026-09-11T16:50:00-03:00');
  book.getSheetByName('Transporte_Operacoes').getRange(primeiro.row, 12, 1, 5).setValues([[
    identificadoEm, enviadoEm, 'MSG-COM-ANEXOS', 2, verificadoEm
  ]]);

  server.transporteRegistrarDocumentacaoGerada_({
    agendaId: 'EVT-REGERAR', slot: 'III', courier: 'MARKEN',
    pdfId: 'PDF-NOVO', pdfNome: 'novo.pdf', awbDocumento: '620X41337652', rascunhoOk: true, pdfHash: 'HASH-IGUAL'
  });

  const operacao = server.transporteOperacoesRows_()[0];
  assert.equal(operacao.pdfId, 'PDF-NOVO');
  assert.equal(operacao.pdfNome, 'novo.pdf');
  assert.equal(operacao.gmailMessageId, 'MSG-COM-ANEXOS');
  assert.equal(operacao.anexos, 2);
  assert.equal(operacao.emailIdentificadoEm.getTime(), identificadoEm.getTime());
  assert.equal(operacao.emailEnviadoEm.getTime(), enviadoEm.getTime());
  assert.equal(operacao.ultimaVerificacao.getTime(), verificadoEm.getTime());
  assert.equal(server.transporteDocumentosSemEnvioPendencias_(new Date('2026-09-14T12:00:00-03:00')).length, 0);
});

test('monitor da copia com anexo promove Pendente e Docs gerados para Agendado', () => {
  for (const status of ['Pendente', 'Docs gerados']) {
  const rules = runFile('AgendaServerRules.gs').AgendaServerRules_;
  const book = new FakeSpreadsheet({});
  const agenda = new FakeSheet('Agenda', [
    ['Status evento', 'Courier', 'Status courier', 'ID', 'AWB'],
    ['Agendado', 'DHL', status, 'EVT-1', '620X41337652']
  ]);
  const audits = [];
  const messageDate = new Date(Date.now() + 2 * 60 * 1000);
  const server = transportServer({
    book,
    AgendaServerRules_: rules,
    AGENDA_CFG: {
      col: { status: 1, id: 4 },
      idx: {
        c1: { nome: 1, status: 2, awb: 4 },
        c2: { nome: 3, status: 4 },
        c3: { nome: 5, status: 6 }
      }
    },
    getAgendaSheet_: () => agenda,
    encontrarLinhaPorId: () => 2,
    codexWithDocumentLock_: (_label, fn) => fn(),
    codexWriteAuditChanges_: (...args) => audits.push(args),
    GmailApp: {
      search: () => [{
        getMessages: () => [{
          getFrom: () => 'operador@example.invalid', getSubject: () => 'Agendamento de coleta',
          getPlainBody: () => 'Documentos anexos. Ref. IPS: IPS-TRP-EVT-1-T1',
          getDate: () => messageDate,
          getId: () => 'MSG-1',
          getAttachments: () => [{ getName: () => 'CE.pdf' }, { getName: () => 'assinado.pdf' }]
        }]
      }]
    }
  });
  server.transporteRegistrarDocumentacaoGerada_({
    agendaId: 'EVT-1', slot: '1', courier: 'DHL', awbDocumento: '620X41337652', rascunhoOk: true
  });

  const result = server.transporteMonitorarEnviosPorEmail_();

  assert.equal(result.enviados, 1);
  assert.equal(result.semAnexo, 0);
  assert.equal(agenda.rows[1][2], 'Agendado');
  assert.equal(audits.length, 1);
  assert.ok(server.transporteOperacoesRows_()[0].emailEnviadoEm instanceof Date);
  }
});

test('email identificado sem anexo continua pendente e nao muda o status', () => {
  const rules = runFile('AgendaServerRules.gs').AgendaServerRules_;
  const book = new FakeSpreadsheet({});
  const agenda = new FakeSheet('Agenda', [
    ['Status evento', 'Courier', 'Status courier', 'ID', 'AWB'],
    ['Agendado', 'OCASA', 'Não Agendado', 'EVT-2', '620X41337652']
  ]);
  const server = transportServer({
    book,
    AgendaServerRules_: rules,
    AGENDA_CFG: {
      col: { status: 1, id: 4 },
      idx: {
        c1: { nome: 1, status: 2, awb: 4 },
        c2: { nome: 3, status: 4 },
        c3: { nome: 5, status: 6 }
      }
    },
    getAgendaSheet_: () => agenda,
    encontrarLinhaPorId: () => 2,
    codexWithDocumentLock_: (_label, fn) => fn(),
    GmailApp: {
      search: () => [{
        getMessages: () => [{
          getFrom: () => 'operador@example.invalid', getSubject: () => 'Agendamento',
          getPlainBody: () => 'Ref. IPS: IPS-TRP-EVT-2-T1',
          getDate: () => new Date(Date.now() + 60 * 1000),
          getId: () => 'MSG-2',
          getAttachments: () => []
        }]
      }]
    }
  });
  server.transporteRegistrarDocumentacaoGerada_({
    agendaId: 'EVT-2', slot: '1', courier: 'OCASA', awbDocumento: '620X41337652', rascunhoOk: true
  });

  const result = server.transporteMonitorarEnviosPorEmail_();

  assert.equal(result.enviados, 0);
  assert.equal(result.semAnexo, 1);
  assert.equal(agenda.rows[1][2], 'Não Agendado');
  const pendentes = server.transporteDocumentosSemEnvioPendencias_(new Date(Date.now() + 61 * 60 * 1000));
  assert.equal(pendentes.length, 1);
  assert.match(pendentes[0].motivo, /sem documentação anexada/);
});

// 04/12: o envio sem anexo entrava no lock a cada ciclo (~7 s em produção) só para regravar a mesma evidência.
test('email sem anexo ja registrado nao entra no lock de novo; mensagem ou anexos novos voltam a gravar', () => {
  const rules = runFile('AgendaServerRules.gs').AgendaServerRules_;
  const book = new FakeSpreadsheet({});
  const agenda = new FakeSheet('Agenda', [
    ['Status evento', 'Courier', 'Status courier', 'ID', 'AWB'],
    ['Agendado', 'OCASA', 'Não Agendado', 'EVT-2', '620X41337652']
  ]);
  const enviadoEm = new Date(Date.now() + 60 * 1000);
  const mensagem = {
    getFrom: () => 'operador@example.invalid', getSubject: () => 'Agendamento',
    getPlainBody: () => 'Ref. IPS: IPS-TRP-EVT-2-T1', getDate: () => enviadoEm,
    getId: () => 'MSG-2', getAttachments: () => []
  };
  let locks = 0;
  const server = transportServer({
    book,
    AgendaServerRules_: rules,
    AGENDA_CFG: { col: { status: 1, id: 4 }, idx: { c1: { nome: 1, status: 2, awb: 4 }, c2: { nome: 3, status: 4 }, c3: { nome: 5, status: 6 } } },
    getAgendaSheet_: () => agenda,
    encontrarLinhaPorId: () => 2,
    codexWithDocumentLock_: (_label, fn) => { locks++; return fn(); },
    GmailApp: { search: () => [{ getMessages: () => [mensagem] }] }
  });
  server.transporteRegistrarDocumentacaoGerada_({ agendaId: 'EVT-2', slot: '1', courier: 'OCASA', awbDocumento: '620X41337652', rascunhoOk: true });
  locks = 0;

  const primeiro = server.transporteMonitorarEnviosPorEmail_();
  assert.equal(primeiro.semAnexo, 1);
  const locksPrimeiro = locks;
  assert.ok(locksPrimeiro >= 1);
  const gravado = server.transporteOperacoesRows_()[0];
  assert.deepEqual([gravado.gmailMessageId, Number(gravado.anexos)], ['MSG-2', 0]);

  const repetido = server.transporteMonitorarEnviosPorEmail_();
  assert.deepEqual([repetido.semAnexo, repetido.enviados, locks], [1, 0, locksPrimeiro], 'sem lock quando nada muda');
  assert.match(repetido.diagnostico.recusas.map((r) => r.motivo).join(' | '), /Anexos ausentes ou insuficientes/);
  assert.equal(agenda.rows[1][2], 'Não Agendado');

  // Mesma mensagem agora com 1 anexo (ainda abaixo do mínimo da OCASA): a evidência muda e é gravada sob lock.
  mensagem.getAttachments = () => [{ getName: () => 'CE.pdf', getSize: () => 10, getContentType: () => 'application/pdf' }];
  server.transporteMensagemAnexos_ = (m) => m.getAttachments();
  const comAnexo = server.transporteMonitorarEnviosPorEmail_();
  assert.ok(locks > locksPrimeiro, 'anexos novos entram no lock');
  assert.equal(comAnexo.semAnexo, 1);
  assert.equal(Number(server.transporteOperacoesRows_()[0].anexos), 1);
});

test('DHL sem anexo confirma o envio, promove para Agendado e sai das pendencias', () => {
  const rules = runFile('AgendaServerRules.gs').AgendaServerRules_;
  const book = new FakeSpreadsheet({});
  const agenda = new FakeSheet('Agenda', [
    ['Status evento', 'Courier', 'Status courier', 'ID', 'AWB'],
    ['Agendado', 'DHL', 'Pendente', 'EVT-DHL', '620X41337652']
  ]);
  const server = transportServer({
    book,
    AgendaServerRules_: rules,
    AGENDA_CFG: {
      col: { status: 1, id: 4 },
      idx: {
        c1: { nome: 1, status: 2, awb: 4 },
        c2: { nome: 3, status: 4 },
        c3: { nome: 5, status: 6 }
      }
    },
    getAgendaSheet_: () => agenda,
    encontrarLinhaPorId: () => 2,
    codexWithDocumentLock_: (_label, fn) => fn(),
    GmailApp: {
      search: () => [{
        getMessages: () => [{
          getFrom: () => 'operador@example.invalid', getSubject: () => 'Agendamento DHL',
          getPlainBody: () => 'Ref. IPS: IPS-TRP-EVT-DHL-T1',
          getDate: () => new Date(Date.now() + 60 * 1000),
          getId: () => 'MSG-DHL',
          getAttachments: () => []
        }]
      }]
    }
  });
  server.transporteRegistrarDocumentacaoGerada_({
    agendaId: 'EVT-DHL', slot: '1', courier: 'DHL', awbDocumento: '620X41337652', rascunhoOk: true
  });

  const result = server.transporteMonitorarEnviosPorEmail_();

  assert.equal(result.enviados, 1);
  assert.equal(result.semAnexo, 0);
  assert.equal(agenda.rows[1][2], 'Agendado');
  assert.ok(server.transporteOperacoesRows_()[0].emailEnviadoEm instanceof Date);
  assert.equal(server.transporteDocumentosSemEnvioPendencias_(new Date(Date.now() + 61 * 60 * 1000)).length, 0);
});

test('email com anexo continua elegivel para nova tentativa se a Agenda divergir', () => {
  const rules = runFile('AgendaServerRules.gs').AgendaServerRules_;
  const book = new FakeSpreadsheet({});
  const agenda = new FakeSheet('Agenda', [
    ['Status evento', 'Courier', 'Status courier', 'ID', 'AWB'],
    ['Agendado', 'MARKEN divergente', 'Pendente', 'EVT-3', '620X41337652']
  ]);
  const messageDate = new Date(Date.now() + 2 * 60 * 1000);
  const server = transportServer({
    book,
    AgendaServerRules_: rules,
    AGENDA_CFG: {
      col: { status: 1, id: 4 },
      idx: {
        c1: { nome: 1, status: 2, awb: 4 },
        c2: { nome: 3, status: 4 },
        c3: { nome: 5, status: 6 }
      }
    },
    getAgendaSheet_: () => agenda,
    encontrarLinhaPorId: () => 2,
    codexWithDocumentLock_: (_label, fn) => fn(),
    GmailApp: {
      search: () => [{
        getMessages: () => [{
          getFrom: () => 'operador@example.invalid', getSubject: () => 'Agendamento de coleta',
          getPlainBody: () => 'Ref. IPS: IPS-TRP-EVT-3-T1',
          getDate: () => messageDate,
          getId: () => 'MSG-3',
          getAttachments: () => [{ getName: () => 'CE.pdf' }, { getName: () => 'assinado.pdf' }]
        }]
      }]
    }
  });
  server.transporteRegistrarDocumentacaoGerada_({
    agendaId: 'EVT-3', slot: '1', courier: 'MARKEN', awbDocumento: '620X41337652', rascunhoOk: true
  });

  const primeira = server.transporteMonitorarEnviosPorEmail_();
  assert.equal(primeira.enviados, 0);
  assert.equal(primeira.naoPromovidos, 1);
  assert.equal(server.transporteOperacoesRows_()[0].emailEnviadoEm, '');

  agenda.rows[1][1] = 'MARKEN';
  const segunda = server.transporteMonitorarEnviosPorEmail_();
  assert.equal(segunda.enviados, 1);
  assert.equal(agenda.rows[1][2], 'Agendado');
  assert.ok(server.transporteOperacoesRows_()[0].emailEnviadoEm instanceof Date);
});

test('status Agendado informado manualmente encerra pendencia mesmo com courier divergente', () => {
  const rules = runFile('AgendaServerRules.gs').AgendaServerRules_;
  const book = new FakeSpreadsheet({});
  const agenda = new FakeSheet('Agenda', [
    ['Status evento', 'Courier', 'Status courier', 'ID', 'AWB'],
    ['Agendado', 'PINEX divergente', 'Pendente', 'EVT-MANUAL', '620X41337652']
  ]);
  const audits = [];
  const messageDate = new Date(Date.now() + 2 * 60 * 1000);
  let gmailSearches = 0;
  const server = transportServer({
    book,
    AgendaServerRules_: rules,
    AGENDA_CFG: {
      col: { status: 1, id: 4 },
      idx: {
        c1: { nome: 1, status: 2, awb: 4 },
        c2: { nome: 3, status: 4 },
        c3: { nome: 5, status: 6 }
      }
    },
    getAgendaSheet_: () => agenda,
    encontrarLinhaPorId: () => 2,
    codexWithDocumentLock_: (_label, fn) => fn(),
    codexWriteAuditChanges_: (...args) => audits.push(args),
    GmailApp: {
      search: () => {
        gmailSearches += 1;
        return gmailSearches === 1 ? [{
          getMessages: () => [{
            getFrom: () => 'operador@example.invalid', getSubject: () => 'Agendamento de coleta',
            getPlainBody: () => 'Ref. IPS: IPS-TRP-EVT-MANUAL-T1',
            getDate: () => messageDate,
            getId: () => 'MSG-MANUAL',
            getAttachments: () => [{ getName: () => 'CE.pdf' }, { getName: () => 'assinado.pdf' }]
          }]
        }] : [];
      }
    }
  });
  server.transporteRegistrarDocumentacaoGerada_({
    agendaId: 'EVT-MANUAL', slot: '1', courier: 'PINEX', awbDocumento: '620X41337652', rascunhoOk: true
  });

  const primeira = server.transporteMonitorarEnviosPorEmail_();
  assert.equal(primeira.enviados, 0);
  assert.equal(primeira.naoPromovidos, 1);

  agenda.rows[1][2] = 'Agendado';
  const segunda = server.transporteMonitorarEnviosPorEmail_();

  assert.equal(segunda.enviados, 1);
  assert.equal(segunda.naoPromovidos, 0);
  assert.equal(agenda.rows[1][2], 'Agendado');
  assert.equal(audits.length, 0);
  assert.equal(gmailSearches, 1, 'a segunda tentativa deve usar o e-mail ja identificado');
  assert.equal(
    new Date(server.transporteOperacoesRows_()[0].emailEnviadoEm).getTime(),
    messageDate.getTime()
  );
  assert.equal(server.transporteDocumentosSemEnvioPendencias_(new Date(Date.now() + 61 * 60 * 1000)).length, 0);
});

test('monitor recupera operacao antiga concluida antes de promover a Agenda', () => {
  const rules = runFile('AgendaServerRules.gs').AgendaServerRules_;
  const book = new FakeSpreadsheet({});
  const agenda = new FakeSheet('Agenda', [
    ['Status evento', 'Courier', 'Status courier', 'ID', 'AWB'],
    ['Agendado', 'MARKEN', 'Pendente', 'EVT-4', '620X41337652']
  ]);
  const messageDate = new Date(Date.now() + 2 * 60 * 1000);
  const server = transportServer({
    book,
    AgendaServerRules_: rules,
    AGENDA_CFG: {
      col: { status: 1, id: 4 },
      idx: {
        c1: { nome: 1, status: 2, awb: 4 },
        c2: { nome: 3, status: 4 },
        c3: { nome: 5, status: 6 }
      }
    },
    getAgendaSheet_: () => agenda,
    encontrarLinhaPorId: () => 2,
    codexWithDocumentLock_: (_label, fn) => fn(),
    GmailApp: {
      search: () => [{
        getMessages: () => [{
          getFrom: () => 'operador@example.invalid', getSubject: () => 'Agendamento de coleta',
          getPlainBody: () => 'Ref. IPS: IPS-TRP-EVT-4-T1',
          getDate: () => messageDate,
          getId: () => 'MSG-4',
          getAttachments: () => [{ getName: () => 'assinado.pdf' }] // envio aceito antes do mínimo de 2 anexos
        }]
      }]
    }
  });
  const registro = server.transporteRegistrarDocumentacaoGerada_({
    agendaId: 'EVT-4', slot: '1', courier: 'MARKEN', awbDocumento: '620X41337652', rascunhoOk: true
  });
  const operacoes = book.getSheetByName('Transporte_Operacoes');
  operacoes.getRange(registro.row, 12, 1, 5).setValues([[
    messageDate, messageDate, 'MSG-4', 1, messageDate
  ]]);

  const result = server.transporteMonitorarEnviosPorEmail_();

  assert.equal(result.enviados, 1);
  assert.equal(agenda.rows[1][2], 'Agendado');
});

test('geracao de PDF reaplica o payload no mesmo lock antes de exportar', () => {
  const source = readProjectFile('TransporteCodexConfig.gs');
  const generate = source.slice(
    source.indexOf('function gerarPdfTransporte(options)'),
    source.indexOf('function transporteDriveAccessWarning_(')
  );
  assert.match(generate, /codexWithDocumentLock_\('gerarPdfTransporte'/);
  assert.match(generate, /if \(options\.payload\)[\s\S]*salvarTransporteInterno_\(options\.payload/);
  assert.match(generate, /transporteValidarManifestoPdf_\(options, /);
  assert.ok(
    generate.indexOf('salvarTransporteInterno_(options.payload') < generate.indexOf("'copy_export_drive'"),
    'o payload deve ser reaplicado antes da exportacao'
  );
  assert.ok(
    generate.indexOf('transporteValidarManifestoPdf_(options, ') < generate.indexOf("'copy_export_drive'"),
    'o manifesto deve ser validado antes de criar a copia do PDF'
  );
});

test('salvar Transporte nao presume envio e o rascunho inclui referencia depois da assinatura', () => {
  const source = readProjectFile('TransporteCodexConfig.gs');
  assert.match(source, /var statusNovo = String\(payload\.statusCourier \|\| payload\.status \|\| ''\)/);
  assert.doesNotMatch(source, /payload\.statusCourier \|\| payload\.status \|\| 'Agendado'/);
  assert.match(source, /getGmailSignature\(\) \+ transporteMonitorRefHtml_\(refInterna, options\.pdfHash, options\.generationRequestId\)/);
  assert.match(source, /var TRANSPORTE_MONITOR_BUSCA_DIAS_ = 10;/);
  assert.match(source, /in:anywhere -in:drafts newer_than:' \+ TRANSPORTE_MONITOR_BUSCA_DIAS_ \+ 'd/);
});

function monitorFixture({ body = 'ips - trp - EVT-TEST - t1', courier = 'DHL', draft = false, attachments = [], status = 'Não Agendado' } = {}) {
  const agenda = new FakeSheet('Agenda', [['Evento', 'Courier', 'Status', 'ID', 'AWB'], ['Agendado', courier, status, 'EVT-TEST', '620X41337652']]);
  const logs = [];
  const message = {
    getFrom: () => 'operador@example.invalid', getSubject: () => body, getPlainBody: () => '', isDraft: () => draft,
    getDate: () => new Date(Date.now() + 60000), getId: () => 'MSG-TEST', getAttachments: () => attachments
  };
  const server = transportServer({
    AgendaServerRules_: runFile('AgendaServerRules.gs').AgendaServerRules_,
    AGENDA_CFG: { col: { status: 1, id: 4 }, idx: { c1: { nome: 1, status: 2, awb: 4 }, c2: { nome: 3, status: 4 }, c3: { nome: 5, status: 6 } } },
    getAgendaSheet_: () => agenda, encontrarLinhaPorId: () => 2,
    codexWithDocumentLock_: (_label, fn) => fn(),
    Logger: { log: text => logs.push(text) },
    GmailApp: { search: () => [{ getMessages: () => [message] }] }
  });
  server.transporteRegistrarDocumentacaoGerada_({ agendaId: 'EVT-TEST', slot: '1', courier, awbDocumento: '620X41337652', rascunhoOk: true });
  return { server, agenda, message, logs };
}

test('slot removido e recusado antes do Gmail e revalidado sob lock', () => {
  for (const duringSearch of [false, true]) {
    const { server, agenda } = monitorFixture();
    const operations = server.book.getSheetByName('Transporte_Operacoes');
    const before = JSON.stringify(operations.rows);
    const remove = () => { agenda.rows[1][1] = ''; agenda.rows[1][2] = ''; agenda.rows[1][4] = ''; };
    if (duringSearch) server.codexWithDocumentLock_ = (_name, fn) => { remove(); return fn(); };
    else {
      remove();
      server.GmailApp.search = () => assert.fail('Slot inexistente nao deve consultar Gmail');
    }
    assert.equal(server.transporteMonitorarEnviosPorEmail_().enviados, 0);
    assert.equal(agenda.rows[1][2], '');
    assert.equal(JSON.stringify(operations.rows), before);
  }
});

test('inativacao durante a busca impede envio mesmo se o slot foi recriado', () => {
  const { server } = monitorFixture();
  server.codexWithDocumentLock_ = (_name, fn) => {
    server.book.getSheetByName('Transporte_Operacoes').getRange(2, 22).setValue('INATIVA');
    return fn();
  };
  assert.equal(server.transporteMonitorarEnviosPorEmail_().enviados, 0);
  assert.equal(server.transporteOperacoesRows_()[0].emailIdentificadoEm, '');
  assert.equal(server.transporteDocumentosSemEnvioPendencias_(new Date(Date.now() + 7200000)).length, 0);
});

test('reuso do slot preserva historico e exige geracao nova mesmo com hash identico', () => {
  const { server, agenda, message } = monitorFixture();
  const operations = server.book.getSheetByName('Transporte_Operacoes');
  operations.getRange(2, 7).setValue('PDF-HISTORICO');
  operations.getRange(2, 22, 1, 3).setValues([['INATIVA', 'Transporte removido da Agenda', new Date()]]);
  const old = JSON.stringify(operations.rows[1]);
  const result = server.transporteRegistrarDocumentacaoGerada_({ agendaId: 'EVT-TEST', slot: '1', courier: 'DHL',
    awbDocumento: '620X41337652', rascunhoOk: true, pdfHash: 'MESMO-HASH', generationRequestId: 'GERACAO-NOVA', pdfId: 'PDF-NOVO' });
  assert.equal(result.row, 3);
  assert.equal(JSON.stringify(operations.rows[1]), old);
  message.getPlainBody = () => 'Doc. IPS: MESMO-HASH\nGer. IPS: GERACAO-ANTIGA';
  assert.equal(server.transporteMonitorarEnviosPorEmail_().enviados, 0);
  message.getPlainBody = () => 'Doc. IPS: MESMO-HASH\nGer. IPS: GERACAO-NOVA';
  assert.equal(server.transporteMonitorarEnviosPorEmail_().enviados, 1);
  assert.equal(agenda.rows[1][2], 'Agendado');
  assert.equal(JSON.stringify(operations.rows[1]), old);
  assert.match(server.transporteMonitorRefHtml_(result.referencia, 'MESMO-HASH', 'GERACAO-NOVA'), /Ger\. IPS: GERACAO-NOVA/);
});

test('AWB divergente preserva email identificado, impede conclusao e gera pendencia imediata', () => {
  for (const status of ['Docs gerados', 'Agendado']) {
    const { server, agenda } = monitorFixture({ status });
    agenda.rows[1][4] = '620X41337653';
    const result = server.transporteMonitorarEnviosPorEmail_();
    assert.equal(result.enviados, 0);
    assert.equal(result.naoPromovidos, 1);
    assert.equal(agenda.rows[1][2], status);
    const operation = server.transporteOperacoesRows_()[0];
    assert.equal(operation.gmailMessageId, 'MSG-TEST');
    assert.equal(operation.emailEnviadoEm, '');
    assert.match(operation.pendenciaEnvio, /620X41337653.*620X41337652/);
    assert.match(server.transporteDocumentosSemEnvioPendencias_(new Date())[0].motivo, /diverge/);
    agenda.rows[1][4] = '620X41337652';
    assert.equal(server.transporteMonitorarEnviosPorEmail_().enviados, 1);
    assert.equal(server.transporteOperacoesRows_()[0].pendenciaEnvio, '');
    assert.equal(server.transporteDocumentosSemEnvioPendencias_(new Date()).length, 0);
  }
});

test('AWB e revalidada sob lock depois da busca Gmail', () => {
  const { server, agenda } = monitorFixture({ status: 'Docs gerados' });
  server.codexWithDocumentLock_ = (_name, fn) => {
    agenda.rows[1][4] = '620X41337653';
    return fn();
  };
  assert.equal(server.transporteMonitorarEnviosPorEmail_().enviados, 0);
  assert.equal(agenda.rows[1][2], 'Docs gerados');
});

test('documentacao legada usa somente nome reconhecido e leitura nao migra colunas', () => {
  for (const [name, expected] of [['620X41337652_20OUT2026_AMBIENTE.pdf', 1], ['620X41337652_20OUT2026_AMBIENTE_CONGELADO.pdf', 1], ['620X41337652_20OUT2026_AMBIENTE_REFRIGERADO.pdf', 1], ['docs.pdf', 0]]) {
    const { server, agenda } = monitorFixture({ courier: 'MARKEN', attachments: [{}, {}] });
    const sheet = server.book.getSheetByName('Transporte_Operacoes');
    sheet.rows = sheet.rows.map(row => row.slice(0, 19));
    sheet.rows[1][7] = name;
    const writes = sheet.writes;
    assert.equal(server.transporteOperacoesRows_()[0].awbDocumento, '');
    assert.equal(sheet.writes, writes);
    assert.equal(server.transporteMonitorarEnviosPorEmail_().enviados, expected);
    assert.equal(agenda.rows[1][2], expected ? 'Agendado' : 'Não Agendado');
  }
});

test('AWB ausente bloqueia courier obrigatorio e preserva DHL sem AWB nos dois lados', () => {
  for (const courier of ['MARKEN', 'DHL']) {
    const { server, agenda } = monitorFixture({ courier, attachments: [{}, {}] });
    agenda.rows[1][4] = '';
    const sheet = server.book.getSheetByName('Transporte_Operacoes');
    sheet.getRange(2, 20).setValue('');
    assert.equal(server.transporteMonitorarEnviosPorEmail_().enviados, courier === 'DHL' ? 1 : 0);
  }
});

test('migracao nao sobrescreve coluna reservada a AWB ocupada', () => {
  const { server } = monitorFixture();
  const sheet = server.book.getSheetByName('Transporte_Operacoes');
  sheet.rows[0] = sheet.rows[0].slice(0, 19);
  sheet.rows[1][19] = 'DADO LEGADO';
  const writes = sheet.writes;
  assert.throws(() => server.transporteRegistrarDocumentacaoGerada_({ agendaId: 'EVT-TEST', slot: '1' }), /dados sem cabeçalho/);
  assert.equal(sheet.writes, writes);
  assert.equal(sheet.rows[1][19], 'DADO LEGADO');
});

test('ID convertido em numero e recuperado pela referencia sem escrita durante leitura', () => {
  const server = transportServer();
  const registro = server.transporteRegistrarDocumentacaoGerada_({ agendaId: '1417e053', slot: '1', courier: 'OCASA', awbDocumento: '620X41337652', rascunhoOk: true });
  const sheet = server.book.getSheetByName('Transporte_Operacoes');
  assert.ok(sheet.numberFormats.some(format => format.row === registro.row && format.column === 1 && format.format === '@'));
  sheet.getRange(registro.row, 1).setValue(1.417e56);
  sheet.getRange(registro.row, 5).setValue(new Date(Date.now() - 2 * 3600000));
  const writes = sheet.writes;
  assert.equal(server.transporteOperacoesRows_()[0].agendaId, '1417e053');
  assert.equal(server.transporteDocumentosSemEnvioPendencias_(new Date())[0].agendaId, '1417e053');
  assert.equal(sheet.writes, writes);
  assert.equal(sheet.rows[registro.row - 1][0], 1.417e56);
  server.transporteRegistrarDocumentacaoGerada_({ agendaId: '1417e053', slot: '1', courier: 'OCASA', awbDocumento: '620X41337652', rascunhoOk: true });
  assert.equal(sheet.getLastRow(), 2, 'regenerar reutiliza o registro legado');
  assert.equal(sheet.rows[registro.row - 1][0], '1417e053');
});

test('recuperacao numerica exige referencia valida, mesmo slot e valor equivalente; IDs textuais permanecem exatos', () => {
  const server = transportServer();
  for (const [value, ref, slot, expected] of [
    [1.417e56, 'IPS-TRP-1417E053-T1', '1', '1417e053'],
    [12345, 'IPS-TRP-00012345-T2', '2', '00012345'],
    [1.417e56, 'IPS-TRP-1417E053-T2', '1', String(1.417e56)],
    [1.417e56, 'IPS-TRP-1418E053-T1', '1', String(1.417e56)],
    [1.417e56, '', '1', String(1.417e56)],
    ['1417E053', 'IPS-TRP-1417E053-T1', '1', '1417E053'],
    ['evt-123', 'IPS-TRP-EVT-123-T1', '1', 'evt-123']
  ]) {
    assert.equal(server.transporteOperacaoAgendaId_(value, ref, slot), expected);
  }
});

test('monitor encontra a Agenda com ID numerico legado e conclui o envio com anexos', () => {
  const { server, agenda, message } = monitorFixture({ courier: 'OCASA', status: 'Docs gerados', attachments: [{ getName: () => 'CE.pdf' }, { getName: () => 'assinado.pdf' }] });
  agenda.rows[1][3] = '1417e053';
  const sheet = server.book.getSheetByName('Transporte_Operacoes');
  sheet.getRange(2, 1, 1, 3).setValues([[1.417e56, '1', 'IPS-TRP-1417E053-T1']]);
  message.getSubject = () => 'Ref. IPS: IPS-TRP-1417E053-T1';
  const result = server.transporteMonitorarEnviosPorEmail_();
  assert.equal(result.enviados, 1);
  assert.equal(agenda.rows[1][2], 'Agendado');
  const operacao = server.transporteOperacoesRows_()[0];
  assert.equal(operacao.agendaId, '1417e053');
  assert.equal(operacao.gmailMessageId, 'MSG-TEST');
  assert.equal(operacao.anexos, 2);
  assert.ok(operacao.emailEnviadoEm instanceof Date);
});

test('monitor compartilha IDs por fase e refaz o indice sob lock apos mover linhas', () => {
  const { server, agenda, message } = monitorFixture();
  agenda.rows.push(['Agendado', 'DHL', 'Pendente', 'EVT-B', '620X41337652']);
  server.transporteRegistrarDocumentacaoGerada_({ agendaId: 'EVT-B', slot: '1', courier: 'DHL', awbDocumento: '620X41337652', rascunhoOk: true });
  const old = new Date(Date.now() - 60000);
  // Duas operações já identificadas passam pela pré-checagem de recuperação.
  for (const row of [2, 3]) {
    server.book.getSheetByName('Transporte_Operacoes').getRange(row, 12, 1, 5).setValues([[old, old, 'ANTIGA', 0, old]]);
  }
  message.getSubject = () => 'IPS-TRP-EVT-TEST-T1 IPS-TRP-EVT-B-T1';
  const reads = { before: 0, locked: 0 };
  let locked = false;
  const getRange = agenda.getRange.bind(agenda);
  agenda.getRange = (...args) => {
    const range = getRange(...args);
    if (args[0] === 2 && args[1] === 1 && args[3] === agenda.getLastColumn()) {
      const getValues = range.getValues.bind(range);
      range.getValues = () => { reads[locked ? 'locked' : 'before']++; return getValues(); };
    }
    return range;
  };
  server.encontrarLinhaPorId = () => { throw new Error('Busca individual de IDs proibida no monitor'); };
  server.codexWithDocumentLock_ = (_label, fn) => {
    // Simula alteração durante a busca Gmail: muda a linha e cancela o outro evento.
    agenda.rows.splice(1, 0, ['Agendado', 'DHL', 'Pendente', 'OUTRO', '620X41337652']);
    agenda.rows[3][0] = 'Cancelado';
    locked = true;
    try { return fn(); } finally { locked = false; }
  };
  const result = server.transporteMonitorarEnviosPorEmail_();
  assert.equal(result.enviados, 1);
  assert.equal(result.naoPromovidos, 1);
  assert.deepEqual(reads, { before: 1, locked: 1 });
  assert.equal(agenda.rows[1][2], 'Pendente');
  assert.equal(agenda.rows[2][2], 'Agendado');
  assert.equal(agenda.rows[3][2], 'Pendente');
});

test('indice da Agenda preserva comparacao exata, primeira ocorrencia e IDs especiais', () => {
  const server = transportServer({ AGENDA_CFG: { col: { id: 1 } } });
  const agenda = new FakeSheet('Agenda', [['ID'], [123], ['123'], ['00123'], ['__proto__'], ['constructor'], [' EVT ']]);
  const ids = server.transporteAgendaLinhasPorId_(agenda);
  assert.equal(ids['123'], 2);
  assert.equal(ids['00123'], 4);
  assert.equal(ids.__proto__, 5);
  assert.equal(ids.constructor, 6);
  assert.equal(ids[' EVT '], 7);
  assert.equal(ids.EVT, undefined);
  assert.equal(ids.AUSENTE, undefined);
  assert.equal(Object.keys(server.transporteAgendaLinhasPorId_(new FakeSheet('Agenda', [['ID']]))).length, 0);
});

test('monitor reconhece caixa e espacos, filtra AgendaId e registra contagens', () => {
  const { server, agenda, logs } = monitorFixture();
  assert.equal(server.transporteMonitorarEnviosPorEmail_('OUTRO').verificados, 0);
  assert.equal(agenda.rows[1][2], 'Não Agendado');
  const result = server.transporteMonitorarEnviosPorEmail_('EVT-TEST');
  assert.equal(result.enviados, 1);
  assert.equal(result.diagnostico.mensagensComReferencia, 1);
  assert.equal(result.diagnostico.threads, 1);
  assert.equal(agenda.rows[1][2], 'Agendado');
  assert.ok(logs.some(text => text.includes('mensagensComReferencia')));
});

test('referencia exige identidade inteira e slot exato', () => {
  const { server } = monitorFixture();
  for (const text of ['IPS-TRP-EVT-TEST-T10', 'IPS-TRP-EVT-TEST-T2', 'XIPS-TRP-EVT-TEST-T1', 'IPS-TRP-EVT-TEST-T1-extra']) {
    assert.equal(server.transporteMonitorContemReferencia_(text, 'IPS-TRP-EVT-TEST-T1'), false, text);
  }
  assert.equal(server.transporteMonitorContemReferencia_('[ips - trp - evt-test - t1]', 'IPS-TRP-EVT-TEST-T1'), true);
});

test('rascunho em conversa retornada pelo Gmail nao comprova envio', () => {
  const { server, agenda } = monitorFixture({ draft: true });
  const result = server.transporteMonitorarEnviosPorEmail_();
  assert.equal(result.enviados, 0);
  assert.equal(result.diagnostico.mensagensComReferencia, 0);
  assert.match(result.diagnostico.recusas[0].motivo, /não encontrada/);
  assert.equal(agenda.rows[1][2], 'Não Agendado');
});

test('monitor pagina Gmail e encontra referencia alem dos primeiros 100 resultados', () => {
  const { server, message } = monitorFixture();
  const offsets = [];
  server.GmailApp.search = (query, offset, limit) => {
    offsets.push(offset); assert.equal(limit, 100);
    assert.match(query, /^in:anywhere -in:drafts newer_than:10d \{"IPS-TRP-EVT-TEST-T1"\}$/);
    return offset === 0 ? Array.from({ length: 100 }, () => ({ getMessages: () => [] })) : [{ getMessages: () => [message] }];
  };
  const result = server.transporteMonitorarEnviosPorEmail_();
  assert.equal(result.enviados, 1);
  assert.deepEqual(offsets, [0, 100]);
});

test('operacao sem e-mail gerada fora da janela de busca nao consulta o Gmail', () => {
  const { server } = monitorFixture();
  const geradoEm = server.book.getSheetByName('Transporte_Operacoes').getRange(2, 5);
  geradoEm.setValue(new Date(Date.now() - 11 * 86400000));
  server.GmailApp.search = () => assert.fail('Operacao fora da janela nao deve consultar Gmail');
  const result = server.transporteMonitorarEnviosPorEmail_();
  assert.equal(result.verificados, 0);
  assert.equal(result.diagnostico.foraDaJanela, 1);

  // Dentro da janela, ou com novo vínculo recente, continua sendo procurada.
  const queries = [];
  server.GmailApp.search = query => { queries.push(query); return []; };
  geradoEm.setValue(new Date(Date.now() - 9 * 86400000));
  assert.equal(server.transporteMonitorarEnviosPorEmail_().verificados, 1);
  const antiga = { geradoEm: new Date(Date.now() - 20 * 86400000), vinculoIniciadoEm: new Date(Date.now() - 86400000) };
  assert.equal(server.transporteMonitorForaDaJanela_(antiga, new Date()), false);
  assert.equal(server.transporteMonitorForaDaJanela_({ geradoEm: antiga.geradoEm }, new Date()), true);
  assert.equal(server.transporteMonitorForaDaJanela_({ geradoEm: '' }, new Date()), false);
  assert.equal(queries.length, 1);
});

test('busca no Gmail cita so as referencias pendentes, em lotes de 20', () => {
  const server = transportServer();
  const refs = Array.from({ length: 25 }, (_, i) => 'IPS-TRP-EVT' + i + '-T1');
  const consultas = server.transporteMonitorConsultasGmail_(refs);
  assert.equal(consultas.length, 2);
  assert.equal(consultas[0], 'in:anywhere -in:drafts newer_than:10d {' + refs.slice(0, 20).map(r => '"' + r + '"').join(' ') + '}');
  assert.equal(consultas[1], 'in:anywhere -in:drafts newer_than:10d {' + refs.slice(20).map(r => '"' + r + '"').join(' ') + '}');
  assert.doesNotMatch(consultas.join(' '), /Ref\. IPS:/);
});

test('conversa repetida entre lotes de busca e lida uma vez', () => {
  const { server, message } = monitorFixture();
  let leituras = 0;
  const thread = { getId: () => 'THREAD-1', getMessages: () => { leituras++; return [message]; } };
  server.transporteMonitorConsultasGmail_ = () => ['Q1', 'Q2'];
  server.GmailApp.search = () => [thread];
  const result = server.transporteMonitorarEnviosPorEmail_();
  assert.equal(result.enviados, 1);
  assert.equal(result.diagnostico.threads, 1);
  assert.equal(leituras, 1);
});

test('leitura da Agenda passa ao monitor de confirmacoes so quando a Agenda nao foi gravada', () => {
  // Nada promovido: a leitura da preparação (valores e exibição) segue adiante.
  const semEnvio = monitorFixture({ body: 'sem referencia' });
  semEnvio.server.AGENDA_CFG.lastCol = 6;
  const saida = {};
  assert.equal(semEnvio.server.transporteMonitorarEnviosPorEmail_(undefined, saida).enviados, 0);
  assert.equal(saida.agenda.values.length, 1);
  assert.equal(saida.agenda.values[0].length, 6);
  assert.equal(saida.agenda.values[0][3], 'EVT-TEST');
  assert.equal(saida.agenda.values[0][5], '');
  assert.equal(saida.agenda.display[0][4], '620X41337652');

  // Status promovido sob lock: a Agenda mudou e o monitor de confirmações relê a aba.
  const comEnvio = monitorFixture();
  const saidaEnvio = {};
  assert.equal(comEnvio.server.transporteMonitorarEnviosPorEmail_(undefined, saidaEnvio).enviados, 1);
  assert.equal(saidaEnvio.agenda, null);

  // Sem saída (chamada manual), a exibição não é lida.
  const manual = monitorFixture({ body: 'sem referencia' });
  let exibicoes = 0;
  const original = manual.agenda.getRange.bind(manual.agenda);
  manual.agenda.getRange = (...args) => { const range = original(...args); const display = range.getDisplayValues.bind(range); range.getDisplayValues = () => { exibicoes++; return display(); }; return range; };
  manual.server.transporteMonitorarEnviosPorEmail_();
  assert.equal(exibicoes, 0);
});

test('preparacao mede a leitura de operacoes e da Agenda em etapas proprias', () => {
  const { server, logs } = monitorFixture({ body: 'sem referencia' });
  server.transporteMonitorarEnviosPorEmail_();
  const etapas = logs.filter(text => String(text).startsWith('[CODEX_PERF]')).map(text => JSON.parse(String(text).slice(13)).stage);
  for (const etapa of ['operacoes_leitura', 'agenda_snapshot', 'courier_config', 'preparacao']) assert.ok(etapas.includes(etapa), etapa);
});

test('recupera operacao DHL concluida anteriormente sem anexo e status ainda pendente', () => {
  const { server, agenda } = monitorFixture();
  const old = new Date(Date.now() - 60000);
  server.book.getSheetByName('Transporte_Operacoes').getRange(2, 12, 1, 5).setValues([[old, old, 'ANTIGA', 0, old]]);
  assert.equal(server.transporteMonitorarEnviosPorEmail_().enviados, 1);
  assert.equal(agenda.rows[1][2], 'Agendado');
});

test('diagnostico explica anexos ausentes, divergencia e status incompatível', () => {
  for (const scenario of [
    { courier: 'OCASA', motivo: /Anexos ausentes/ },
    { status: 'Confirmado', motivo: /Status atual/ },
    { diverge: true, motivo: /Courier da Agenda diverge/ }
  ]) {
    const { server, agenda } = monitorFixture(scenario);
    if (scenario.diverge) agenda.rows[1][1] = 'MARKEN';
    const result = server.transporteMonitorarEnviosPorEmail_();
    assert.equal(result.enviados, 0);
    assert.ok(result.diagnostico.recusas.some(item => scenario.motivo.test(item.motivo)));
  }
});

test('MARKEN e OCASA com so a CE anexada nao concluem o envio; demais couriers seguem com 1 anexo', () => {
  for (const courier of ['MARKEN', 'OCASA']) {
    const { server, agenda } = monitorFixture({ courier, status: 'Docs gerados', attachments: [{ getName: () => 'MB11_CE.pdf' }] });
    const result = server.transporteMonitorarEnviosPorEmail_();
    assert.equal(result.enviados, 0);
    assert.equal(result.semAnexo, 1);
    assert.ok(result.diagnostico.recusas.some(item => /Anexos ausentes ou insuficientes/.test(item.motivo)));
    assert.equal(agenda.rows[1][2], 'Docs gerados');
    assert.equal(server.transporteOperacoesRows_()[0].anexos, 1);
    assert.match(server.transporteDocumentosSemEnvioPendencias_(new Date(Date.now() + 7200000))[0].motivo, /só com 1 anexo; faltam os documentos assinados além da CE/);
    // Nova execução não promove pelo número de anexos já gravado.
    assert.equal(server.transporteMonitorarEnviosPorEmail_().enviados, 0);
  }
  // Guia da OCASA e petição de fiscalização vão no rascunho pelo app e não contam: CE + guia + petição sem os documentos
  // assinados ficam com 1 anexo; com os documentos, 2.
  const doApp = [{ getName: () => 'MB11_CE.pdf' }, { getName: () => 'Guia_OCASA_PK2AAA000001.pdf' }, { getName: () => 'Peticao_Fiscalizacao_PK2AAA000001.pdf' }];
  const semDocs = monitorFixture({ courier: 'OCASA', status: 'Docs gerados', attachments: doApp });
  assert.deepEqual([semDocs.server.transporteMonitorarEnviosPorEmail_().enviados, semDocs.server.transporteOperacoesRows_()[0].anexos], [0, 1]);
  const comDocs = monitorFixture({ courier: 'OCASA', status: 'Docs gerados', attachments: doApp.concat([{ getName: () => 'Documentos assinados.pdf' }]) });
  assert.equal(comDocs.server.transporteMonitorarEnviosPorEmail_().enviados, 1);
  assert.equal(comDocs.server.transporteOperacoesRows_()[0].anexos, 2);
  for (const [courier, esperado] of [['MARKEN', 2], ['OCASA', 2], ['PINEX (Agendamento)', 1], ['DHL', 0], ['DHL Ambiente', 0]]) {
    assert.equal(monitorFixture({ courier }).server.transporteAnexosMinimosEnvio_(courier), esperado, courier);
  }
});

test('mensagem posterior sem anexo nao oculta envio anterior com documentos', () => {
  const { server, message } = monitorFixture({ courier: 'OCASA', attachments: [{}, {}] });
  const reply = { ...message, getDate: () => new Date(Date.now() + 120000), getAttachments: () => [], getId: () => 'RESPOSTA' };
  server.GmailApp.search = () => [{ getMessages: () => [message, reply] }];
  const result = server.transporteMonitorarEnviosPorEmail_();
  assert.equal(result.enviados, 1);
  assert.equal(result.itens[0].messageId, 'MSG-TEST');
});

test('diagnostico manual exige administrador e restringe a execucao ao AgendaId', () => {
  const server = runFile('WebApp.gs');
  let reads = 0;
  server.codexAssertAdmin_ = () => { throw new Error('NEGADO'); };
  server.getAgendaSheetForRead_ = () => { reads++; return {}; };
  assert.throws(() => server.testarMonitorConfirmacaoManual('EVT-TEST'), /NEGADO/);
  assert.equal(reads, 0);
  server.codexAssertAdmin_ = () => {};
  assert.throws(() => server.testarMonitorConfirmacaoManual(''), /Informe o AgendaId/);
  server.encontrarLinhaPorId = () => 2;
  const row = [];
  row[server.AGENDA_CFG.idx.cb.nome] = 'MARKEN';
  server.getAgendaSheetForRead_ = () => ({ getRange: () => ({ getValues: () => [row] }) });
  server.transporteMonitorarEnviosPorEmail_ = id => { assert.equal(id, 'EVT-TEST'); return { verificados: 1 }; };
  server.Logger = { log() {} };
  const result = server.testarMonitorConfirmacaoManual('EVT-TEST');
  assert.match(result.avisos[0].motivo, /Backup/);
});

test('monitor recusa respostas de courier, usuarios inativos e remetentes ambiguos', () => {
  for (const from of ['courier@example.invalid', 'inativo@example.invalid', 'Nome sem endereço', 'operador@example.invalid, courier@example.invalid']) {
    const { server, agenda, message } = monitorFixture();
    server.codexGetAllowedUsers_ = () => ({ 'operador@example.invalid': { active: true }, 'inativo@example.invalid': { active: false } });
    message.getFrom = () => from;
    const result = server.transporteMonitorarEnviosPorEmail_();
    assert.equal(result.enviados, 0, from);
    assert.equal(result.diagnostico.remetentesRecusados, 1);
    assert.equal(agenda.rows[1][2], 'Não Agendado');
    assert.equal(server.transporteOperacoesRows_()[0].gmailMessageId, '');
  }
});

test('monitor aceita usuario ativo de outra conta e a conta executora, preservando a revalidacao de ACL', () => {
  for (const executor of [false, true]) {
    const { server, message } = monitorFixture();
    server.Session = { getEffectiveUser: () => ({ getEmail: () => 'executor@example.invalid' }) };
    message.getFrom = () => executor ? 'Executor <executor@example.invalid>' : 'Operador <operador@example.invalid>';
    assert.equal(server.transporteMonitorarEnviosPorEmail_().enviados, 1);
  }
  const { server, message, agenda } = monitorFixture();
  let active = true;
  server.codexGetAllowedUsers_ = () => ({ 'operador@example.invalid': { active } });
  server.codexWithDocumentLock_ = (_label, fn) => { active = false; return fn(); };
  message.getFrom = () => 'operador@example.invalid';
  const result = server.transporteMonitorarEnviosPorEmail_();
  assert.equal(result.enviados, 0);
  assert.match(result.diagnostico.recusas[0].motivo, /deixou de ser elegível/);
  assert.equal(agenda.rows[1][2], 'Não Agendado');
});

test('monitor revalida exigencia de anexo dentro do lock e confirma flush/cache/auditoria em lote', () => {
  const first = monitorFixture();
  let requires = false;
  first.server.transporteCourierExigeAnexoEnvio_ = () => requires;
  first.server.codexWithDocumentLock_ = (_label, fn) => { requires = true; return fn(); };
  assert.equal(first.server.transporteMonitorarEnviosPorEmail_().semAnexo, 1);
  assert.equal(first.agenda.rows[1][2], 'Não Agendado');

  const { server, agenda } = monitorFixture();
  let locked = false;
  const events = [];
  server.codexWithDocumentLock_ = (_label, fn) => { locked = true; try { return fn(); } finally { locked = false; } };
  server.agendaInvalidateWindowCache_ = () => { assert.equal(locked, true); events.push('invalidate'); };
  server.codexWriteAuditChangesBatch_ = entries => { assert.equal(locked, true); assert.equal(entries.length, 1); events.push('audit'); };
  server.codexWriteAuditChanges_ = () => { throw new Error('auditoria individual proibida quando existe lote'); };
  server.SpreadsheetApp.flush = () => { assert.equal(locked, true); assert.equal(agenda.rows[1][2], 'Agendado'); assert.ok(server.transporteOperacoesRows_()[0].emailEnviadoEm); events.push('flush'); };
  assert.equal(server.transporteMonitorarEnviosPorEmail_().enviados, 1);
  assert.deepEqual(events, ['invalidate', 'audit', 'flush']);
});

test('regeneracao com hash alterado ou legado sem hash invalida toda evidencia de envio', () => {
  for (const oldHash of ['ANTIGO', '']) {
    const server = transportServer();
    server.transporteRegistrarDocumentacaoGerada_({ agendaId: 'A', slot: '1', courier: 'DHL', pdfId: 'P1', pdfHash: oldHash, awbDocumento: '620X41337652', rascunhoOk: true });
    const log = server.book.getSheetByName('Transporte_Operacoes');
    const date = new Date();
    log.getRange(2, 12, 1, 5).setValues([[date, date, 'MSG-ANTIGA', 2, date]]);
    server.transporteRegistrarDocumentacaoGerada_({ agendaId: 'A', slot: '1', courier: 'DHL', pdfId: 'P2', pdfHash: 'NOVO', awbDocumento: '620X41337652', rascunhoOk: true });
    const operation = server.transporteOperacoesRows_()[0];
    assert.equal(operation.pdfHash, 'NOVO');
    assert.equal(operation.emailEnviadoEm, '');
    assert.equal(operation.emailIdentificadoEm, '');
    assert.equal(operation.gmailMessageId, '');
    assert.equal(operation.anexos, '');
  }
});

test('hash novo impede mensagem da revisao anterior dentro da antiga tolerancia de cinco minutos', () => {
  const { server, message, agenda } = monitorFixture();
  server.book.getSheetByName('Transporte_Operacoes').getRange(2, 17).setValue('HASH-NOVO');
  message.getDate = () => new Date(Date.now() - 120000);
  const result = server.transporteMonitorarEnviosPorEmail_();
  assert.equal(result.enviados, 0);
  assert.ok(result.diagnostico.recusas.some(item => /anterior/.test(item.motivo)));
  assert.equal(agenda.rows[1][2], 'Não Agendado');
});

test('rascunho antigo enviado depois da regeneracao nao comprova o documento atual', () => {
  for (const marker of ['', 'HASH-ANTIGO', 'HASH-NOVO-extra', 'HASH-NOVO']) {
    const { server, message, agenda } = monitorFixture();
    server.book.getSheetByName('Transporte_Operacoes').getRange(2, 17).setValue('HASH-NOVO');
    message.getDate = () => new Date(Date.now() + 60000);
    message.getPlainBody = () => 'Ref. IPS: IPS-TRP-EVT-TEST-T1\nDoc. IPS: ' + marker;
    const result = server.transporteMonitorarEnviosPorEmail_();
    assert.equal(result.enviados, marker === 'HASH-NOVO' ? 1 : 0, marker);
    assert.equal(agenda.rows[1][2], marker === 'HASH-NOVO' ? 'Agendado' : 'Não Agendado');
    if (marker !== 'HASH-NOVO') assert.ok(result.diagnostico.recusas.some(item => /Marcador do documento/.test(item.motivo)));
  }
  const { server } = monitorFixture();
  assert.match(server.transporteMonitorRefHtml_('IPS-TRP-EVT-TEST-T1', 'HASH-NOVO'), /Doc\. IPS: HASH-NOVO/);
  assert.doesNotMatch(server.transporteMonitorRefHtml_('IPS-TRP-EVT-TEST-T1'), /Doc\. IPS/);
});

test('schema legado e lido sem migrar e escrita so anexa hash a coluna desocupada', () => {
  const initial = transportServer();
  const legacyHeaders = Array.from(initial.TRANSPORTE_OPERACOES_HEADERS_).slice(0, 16);
  const row = ['A', '1', 'IPS-TRP-A-T1', 'DHL', new Date(), '', 'PDF'];
  const sheet = new FakeSheet('Transporte_Operacoes', [legacyHeaders, row]);
  const book = new FakeSpreadsheet({ Transporte_Operacoes: sheet });
  const server = transportServer({ book });
  assert.equal(server.transporteOperacoesRows_()[0].pdfHash, '');
  assert.equal(sheet.writes, 0);
  server.transporteRegistrarDocumentacaoGerada_({ agendaId: 'A', slot: '1', pdfHash: 'HASH', awbDocumento: '620X41337652', rascunhoOk: true });
  assert.deepEqual(sheet.rows[0].slice(0, 16), legacyHeaders);
  assert.equal(sheet.rows[0][16], 'PDF_Hash');

  const occupied = new FakeSheet('Transporte_Operacoes', [legacyHeaders, row.concat(Array(9).fill(''), ['DADO LEGADO'])]);
  occupied.rows[1][16] = 'DADO LEGADO';
  const rejected = transportServer({ book: new FakeSpreadsheet({ Transporte_Operacoes: occupied }) });
  assert.throws(() => rejected.transporteRegistrarDocumentacaoGerada_({ agendaId: 'A', slot: '1', pdfHash: 'HASH' }), /contém dados sem cabeçalho/);
  assert.equal(occupied.writes, 0);
  assert.equal(occupied.rows[1][16], 'DADO LEGADO');
});

test('pendencia antiga informa limite da busca sem aumentar as consultas Gmail', () => {
  const server = transportServer();
  server.transporteRegistrarDocumentacaoGerada_({ agendaId: 'A', slot: '1', awbDocumento: '620X41337652', rascunhoOk: true });
  const geradoEm = server.book.getSheetByName('Transporte_Operacoes').getRange(2, 5);
  geradoEm.setValue(new Date(Date.now() - 9 * 86400000));
  assert.doesNotMatch(server.transporteDocumentosSemEnvioPendencias_(new Date())[0].motivo, /fora da janela/);
  geradoEm.setValue(new Date(Date.now() - 11 * 86400000));
  assert.match(server.transporteDocumentosSemEnvioPendencias_(new Date())[0].motivo, /gerada há mais de 10 dias; mensagens antigas ficam fora da janela de busca automática/);
});
