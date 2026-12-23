'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { runFiles } = require('./helpers/load-app-script');
const { FakeSpreadsheet } = require('./helpers/fake-spreadsheet');

const plano = (v) => JSON.parse(JSON.stringify(v));
const A = 'ana@example.invalid';
const B = 'bia@example.invalid';
const TOKEN = 'a'.repeat(32);

function servidor(opcoes) {
  opcoes = opcoes || {};
  const book = new FakeSpreadsheet({});
  const eventos = [];
  const propriedades = {};
  let ativo = false;
  const s = runFiles(['AgendaServerRules.gs', 'CadastroRules.gs', 'WebApp.gs', 'TransporteCodexConfig.gs', 'TransporteRegistros.gs',
    'TransporteTarefas.gs', 'TransporteEmails.gs', 'TransporteEnvio.gs', 'TransporteEnvioGerar.gs', 'TransporteGuiaOcasa.gs',
    'TransporteDocumentosHtml.gs', 'TransporteDocumentosGrade.gs', 'TransporteFolhaAgendamentoHtml.gs', 'TransporteLayoutsModelo.gs'], {
    Logger: { log() {} },
    Session: { getScriptTimeZone: () => 'America/Sao_Paulo' },
    LockService: { getDocumentLock: () => ({ tryLock: () => { ativo = true; return true; }, releaseLock() { ativo = false; } }) },
    PropertiesService: {
      getUserProperties: () => ({
        getProperty: (k) => (k in propriedades ? propriedades[k] : null), setProperty: (k, v) => { propriedades[k] = v; },
        getProperties: () => Object.assign({}, propriedades), deleteProperty: (k) => { delete propriedades[k]; }
      }),
      getScriptProperties: () => ({ getProperty: () => '', setProperty() {} }), getDocumentProperties: () => ({ getProperty: () => '' })
    },
    Utilities: {
      newBlob: (t) => ({ getBytes: () => Buffer.from(String(t)) }),
      computeDigest: (_alg, texto) => Array.from(crypto.createHash('sha256').update(String(texto)).digest()),
      base64EncodeWebSafe: (bytes) => Buffer.from(bytes).toString('base64url'), DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 },
      formatDate: (d) => d.toISOString().slice(0, 10), getUuid: () => '00000000-0000-4000-8000-000000000000'
    },
    GmailApp: {
      createDraft: (para, assunto, _corpo, o) => {
        eventos.push(['rascunho', ativo, para, assunto, o.cc || '']);
        if (opcoes.falhaRascunho) throw new Error('Gmail indisponível');
        return { getId: () => 'DRAFT-1' };
      }
    },
    DriveApp: {}
  });
  s.eventos = eventos;
  s.lockAtivo = () => ativo;
  s.getCodexSpreadsheet_ = () => book;
  s.getTransporteSpreadsheetCodex_ = () => { throw new Error('planilha de Transporte aberta'); };
  s.transporteAssertOperador_ = () => ({ ok: true, role: 'admin', userEmail: s.usuarioAtual || A });
  s.codexGetAllowedUsers_ = () => ({ [A]: { firstName: 'Ana' }, [B]: { firstName: 'Bia' } });
  s.codexCourierRequiresAwb_ = () => true;
  // Validações de cadastro e serviços externos: simulados na fronteira.
  s.transporteValidarObrigatoriosWebApp_ = () => {};
  s.transporteValidarDataEnvioMinima_ = () => {};
  s.codexMatBioValidateTransportPayload_ = () => {};
  s.transporteProjetoDisplay_ = (p) => String(p || '').trim();
  s.transporteDocsDados_ = (registro) => { eventos.push(['docs', ativo, registro.courier]); return { ss: {}, abas: () => ({}) }; };
  s.transportePdfSpec_ = () => ({ ordem: ['Folha'], copias: { Folha: 1 } });
  s.transporteDocsGradeGerarPdfHtml_ = () => ({ blob: { getName: () => 'x.pdf' }, conteudo: [['conteudo do PDF']] });
  s.transportePdfDestinationFolder_ = () => ({
    getUrl: () => 'https://drive.example.invalid/pasta', getName: () => 'Estudo X',
    createFile: () => { eventos.push(['pdf', ativo]); return { getId: () => 'PDF-1', getUrl: () => 'https://drive.example.invalid/pdf' }; }
  });
  s.transporteShareGeneratedPdfWithActiveUser_ = () => ({ fileShared: true });
  s.transporteComunicadoEspecialDaExecucao_ = () => ({ getName: () => 'Estudo X_CE.pdf', getUrl: () => 'https://drive.example.invalid/ce', getId: () => 'CE-1' });
  s.transporteCodexEmailAttachments_ = () => [];
  s.transporteAssertGmailDraftAllowed_ = () => ({ ok: true, userEmail: A, activeUserEmail: A, requestedByEmail: A });
  s.transporteActiveUserEmail_ = () => A;
  s.transporteDraftCcRecipients_ = () => ['equipe@example.invalid'];
  s.getGmailSignature = () => '';
  s.transporteReadAgendaCourierConfigs_ = () => ({ marken: { emailCongelado: 'marken@example.invalid' }, ocasa: { email: 'ocasa@example.invalid' } });
  s.transporteSincronizarAgenda_ = (r) => { eventos.push(['agenda', ativo, r.awb]); return { atualizado: true }; };
  s.transporteMarcarDocsGeradosAgenda_ = () => { eventos.push(['status', ativo]); return { atualizado: true }; };
  s.getAgendaSheetForRead_ = () => ({});
  s.getAgendaSheet_ = () => ({});
  s.agendaAwbContextoFocado_ = () => ({ entries: [] });
  s.transporteAwbRegistro_ = (r) => ({ owner: r.idAgenda, awb: r.awb });
  s.agendaAwbReservar_ = (_c, entradas) => { eventos.push(['awb', ativo, entradas[0].awb]); };
  s.book = book;
  return s;
}

function registro(extra) {
  return Object.assign({
    paciente: 'Pessoa Participante', protocolo: 'Estudo X', investigador: 'Pessoa Investigadora', temperatura: 'CONGELADO',
    dataColeta: '2026-11-16', dataEnvio: '2026-11-16', horaEnvio: '13:00 - 15:00', courier: 'MARKEN', destino: 'LAB X',
    awb: '111122223333', agendadoPor: 'Equipe', idAgenda: 'ab12cd34', agendaSlot: '1', materiais: []
  }, extra || {});
}

function abrir(s, extra) {
  s.transporteEnvioMontarRegistro_ = () => registro(extra);
  return s.getTransporteEnvio('ab12cd34', '1');
}

const dentro = (s) => s.eventos.map((e) => e[0]);

test('gerar: AWB e Agenda sob lock curto; documentos, PDF e rascunho fora do lock; passo enviar', () => {
  const s = servidor();
  const aberto = abrir(s);
  const bruta = s.gerarDocumentosTransporteEnvio('ab12cd34', '1', aberto.versao, TOKEN);
  const r = plano(bruta);
  assert.equal(r.ok, true);
  // Resposta sem Date: o google.script.run entrega null para objetos com Date e a tela voltava ao "Gerar".
  const comDate = [];
  (function varrer(v, caminho) {
    if (Object.prototype.toString.call(v) === '[object Date]') comDate.push(caminho);
    else if (v && typeof v === 'object') Object.keys(v).forEach((k) => varrer(v[k], caminho + '.' + k));
  })(bruta, 'resposta');
  assert.deepEqual(comDate, []);
  assert.equal(r.monitorRegistro.registrado, true);
  assert.equal('baseCobranca' in r.monitorRegistro, false);
  assert.deepEqual(dentro(s), ['awb', 'agenda', 'docs', 'pdf', 'rascunho', 'status']);
  const emLock = Object.fromEntries(s.eventos.map((e) => [e[0], e[1]]));
  assert.deepEqual(emLock, { awb: true, agenda: true, docs: false, pdf: false, rascunho: false, status: true });
  assert.deepEqual([r.fileId, r.draftOk, r.draftId, r.passo], ['PDF-1', true, 'DRAFT-1', 'enviar']);
  assert.equal(r.ce.found, true);
  assert.equal(r.monitorRef, 'IPS-TRP-AB12CD34-T1');
  const rascunho = s.eventos.find((e) => e[0] === 'rascunho');
  assert.deepEqual(rascunho.slice(2), ['marken@example.invalid', 'Estudo X - 111122223333 - 16NOV2026 - LAB X - AGENDAMENTO DE COLETA', 'equipe@example.invalid']);
  const lido = s.transporteRegistroLer_('ab12cd34', '1');
  assert.deepEqual([lido.passo, lido.versao, lido.registro.caixaTransporte], ['enviar', r.versao, undefined]);
  // A CE fica no registro: o passo Enviar tem o botão para imprimi-la mesmo ao reabrir o envio.
  assert.deepEqual([r.ce.id, lido.registro.ceArquivoId, lido.registro.ceArquivoNome], ['CE-1', 'CE-1', 'Estudo X_CE.pdf']);
  assert.equal(s.book.sheets.Transporte_Operacoes.rows.length, 2);
  assert.equal(s.lockAtivo(), false);
});

test('repetir o mesmo token devolve o resultado sem novo PDF, rascunho ou reserva', () => {
  const s = servidor();
  const v = abrir(s).versao;
  const primeiro = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', v, TOKEN));
  const antes = s.eventos.length;
  const segundo = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', primeiro.versao, TOKEN));
  assert.equal(segundo.ok, true);
  assert.equal(segundo.recovered, true);
  assert.equal(segundo.fileId, 'PDF-1');
  assert.equal(s.eventos.length, antes);
});

test('falha do Gmail mantém o PDF; tentar de novo com o mesmo token cria só o rascunho', () => {
  const s = servidor({ falhaRascunho: true });
  const v = abrir(s).versao;
  const r = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', v, TOKEN));
  assert.deepEqual([r.ok, r.draftOk, r.fileId], [true, false, 'PDF-1']);
  assert.match(r.draftError, /Gmail indisponível/);
  // A falha de rascunho sai do estado DRAFT_INTENT incerto: a tela mostra "Tentar de novo".
  const sTentar = servidor();
  const v2 = abrir(sTentar).versao;
  sTentar.transporteEnvioCriarRascunho_ = () => ({ ok: false, message: 'falhou' });
  const falho = plano(sTentar.gerarDocumentosTransporteEnvio('ab12cd34', '1', v2, 'b'.repeat(32)));
  assert.equal(falho.draftOk, false);
  assert.equal(dentro(sTentar).filter((e) => e === 'pdf').length, 1);
  sTentar.transporteEnvioCriarRascunho_ = () => ({ ok: true, draftId: 'DRAFT-2', message: 'ok' });
  const retomado = plano(sTentar.gerarDocumentosTransporteEnvio('ab12cd34', '1', falho.versao, 'b'.repeat(32)));
  assert.equal(retomado.draftOk, true);
  assert.equal(retomado.draftId, 'DRAFT-2');
  assert.equal(dentro(sTentar).filter((e) => e === 'pdf').length, 1, 'o PDF não é criado de novo');
});

test('recusa: preparo de outra pessoa, versão antiga e envio não aberto; nada é criado', () => {
  const s = servidor();
  const v = abrir(s).versao;
  s.usuarioAtual = B;
  assert.throws(() => s.gerarDocumentosTransporteEnvio('ab12cd34', '1', v, TOKEN), (erro) => erro.code === 'TRANSPORTE_REGISTRO_EM_PREPARO');
  s.usuarioAtual = A;
  assert.throws(() => s.gerarDocumentosTransporteEnvio('ab12cd34', '1', v + 5, TOKEN), (erro) => erro.code === 'TRANSPORTE_REGISTRO_VERSAO');
  assert.throws(() => s.gerarDocumentosTransporteEnvio('zzzz9999', '1', 0, TOKEN), /Abra o envio/);
  assert.throws(() => s.gerarDocumentosTransporteEnvio('ab12cd34', '1', v, 'token-ruim'), /Identificador de geração inválido/);
  assert.deepEqual(s.eventos, []);
});

test('validação falha antes de AWB, arquivo ou rascunho', () => {
  const s = servidor();
  const v = abrir(s).versao;
  s.transporteValidarObrigatoriosWebApp_ = () => { throw new Error('Preencha os campos obrigatorios: Agendado por.'); };
  assert.throws(() => s.gerarDocumentosTransporteEnvio('ab12cd34', '1', v, TOKEN), /campos obrigatorios/);
  assert.deepEqual(s.eventos, []);
});

test('duplicidade de AWB bloqueia antes de qualquer arquivo e o lock é liberado', () => {
  const s = servidor();
  const v = abrir(s).versao;
  s.agendaAwbReservar_ = () => { throw new Error('AWB já usada em outro envio'); };
  assert.throws(() => s.gerarDocumentosTransporteEnvio('ab12cd34', '1', v, TOKEN), /AWB já usada/);
  assert.deepEqual(dentro(s), []);
  assert.equal(s.lockAtivo(), false);
});

test('PINEX não registra operação nem promove status; PINEX (Agendamento) anexa o PDF e não usa AWB', () => {
  const s = servidor();
  const v = pinexPronto(s);
  s.transporteEnvioCriarRascunho_ = () => ({ ok: true, skipped: true, message: 'Rascunho nao criado para PINEX' });
  const r = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', v, TOKEN));
  assert.equal(r.draftSkipped, true);
  assert.equal(s.book.sheets.Transporte_Operacoes, undefined);
  const s2 = servidor();
  s2.transporteEmailDoRegistro_ = (reg) => ({ courier: reg.courier, assunto: 'Assunto', destinatarios: ['pinex@example.invalid'], html: '<p>x</p>', caixaPayload: null });
  const anexados = [];
  s2.DriveApp.getFileById = (id) => ({ getBlob: () => { anexados.push(id); return {}; } });
  const v2 = abrir(s2, { courier: 'PINEX (Agendamento)', awb: '' }).versao;
  s2.gerarDocumentosTransporteEnvio('ab12cd34', '1', v2, TOKEN);
  assert.deepEqual(anexados, ['PDF-1']);
});

function servidorInternacional(opcoes) {
  opcoes = opcoes || {};
  const s = servidor();
  const criados = [];
  const anexos = [];
  s.transporteEnvioInternacional_ = () => true;
  s.transporteCodexEmailAttachments_ = () => [{ getName: () => 'Estudo X_CE.pdf' }];
  s.transportePeticaoGerar_ = () => (opcoes.erroPeticao ? { ok: false, erros: ['O estudo não tem N° do CE no cadastro.'] } : { ok: true, html: '<p>peticao</p>' });
  s.transportePeticaoPdfBlob_ = () => ({ getName: () => 'Peticao_Fiscalizacao_111122223333.pdf' });
  s.transportePdfDestinationFolder_ = () => ({
    getUrl: () => 'https://drive.example.invalid/pasta', getName: () => 'Estudo X',
    createFile: (blob) => {
      const id = criados.length ? 'PET-' + criados.length : 'PDF-1';
      criados.push(id);
      return { getId: () => id, getName: () => blob.getName(), getUrl: () => 'https://drive.example.invalid/' + id };
    }
  });
  s.DriveApp.getFileById = (id) => ({ getBlob: () => ({ getName: () => id }) });
  s.GmailApp.createDraft = (_para, _assunto, _corpo, o) => { anexos.push(o.attachments.map((b) => b.getName())); return { getId: () => 'DRAFT-1' }; };
  return { s, criados, anexos };
}

test('envio internacional: petição salva no Drive junto do PDF e anexada ao rascunho com a CE', () => {
  const { s, criados, anexos } = servidorInternacional();
  const r = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', abrir(s, { courier: 'OCASA' }).versao, TOKEN));
  assert.deepEqual(criados, ['PDF-1', 'PET-1']);
  assert.deepEqual(anexos, [['Estudo X_CE.pdf', 'PET-1']]);
  assert.deepEqual([r.draftCe, r.draftPeticao, r.peticaoFileId, r.peticaoFileName, r.peticaoWarning], ['sim', 'sim', 'PET-1', 'Peticao_Fiscalizacao_111122223333.pdf', '']);
  const gravado = plano(s.transporteRegistroLer_('ab12cd34', '1')).registro;
  assert.deepEqual([gravado.rascunhoPeticao, gravado.peticaoArquivoId, gravado.peticaoArquivoNome], ['sim', 'PET-1', 'Peticao_Fiscalizacao_111122223333.pdf']);
  // O formulário do passo ANVISA vem pronto na resposta (o mesmo da petição), com a versão gravada; não vai ao checkpoint.
  assert.deepEqual(r.anvisa, { ok: true, versao: r.versao, html: '<p>peticao</p>' });
  assert.equal(r.passo, 'anvisa');
  // Retomada da mesma geração (token guardado com a petição) reaproveita o arquivo, sem criar outro.
  assert.deepEqual(plano(s.transporteEnvioGerarPeticao_(registro({ courier: 'OCASA' }), { record: { peticao: { fileId: 'PET-1', fileName: 'x.pdf' } } })), { fileId: 'PET-1', fileName: 'x.pdf' });
  assert.deepEqual(criados, ['PDF-1', 'PET-1']);
  // PINEX (Agendamento) só gera o Formulário.
  assert.equal(s.transporteEnvioGerarPeticao_(registro({ courier: 'PINEX (Agendamento)' }), { record: {} }), null);
});

test('envio internacional com dado faltando para a petição: gera o resto, avisa e o rascunho sai só com a CE', () => {
  const { s, criados, anexos } = servidorInternacional({ erroPeticao: true });
  const r = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', abrir(s, { courier: 'OCASA' }).versao, TOKEN));
  assert.equal(r.ok, true);
  assert.deepEqual(criados, ['PDF-1']);
  assert.deepEqual(anexos, [['Estudo X_CE.pdf']]);
  assert.equal(r.draftPeticao, 'nao');
  assert.match(r.peticaoWarning, /Petição de fiscalização não gerada: O estudo não tem N° do CE/);
  assert.equal(plano(s.transporteRegistroLer_('ab12cd34', '1')).registro.rascunhoPeticao, 'nao');
  // O passo ANVISA mostra os bloqueios sem pedir o formulário de novo.
  assert.deepEqual([r.anvisa.ok, r.anvisa.erros], [false, ['O estudo não tem N° do CE no cadastro.']]);
});

test('OCASA: a guia guardada no passo AWB vai no rascunho; sem ela, o registro diz "nao"', () => {
  const { s, anexos } = servidorInternacional();
  s.transporteEnvioInternacional_ = () => false;
  s.DriveApp.getFileById = (id) => { let nome = id; const blob = { getName: () => nome, setName: (n) => { nome = n; return blob; } }; return { getBlob: () => blob }; };
  const base = { courier: 'OCASA', awb: 'PK2AAA000001' };
  const guia = { guiaChave: s.transporteGuiaChave_(registro(base)), guiaConferida: 'sim', guiaArquivoId: 'GUIA-1', guiaArquivoNome: 'Guia_OCASA_PK2AAA000001.pdf' };
  const r = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', abrir(s, Object.assign({}, base, guia)).versao, TOKEN));
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(anexos, [['Estudo X_CE.pdf', 'Guia_OCASA_PK2AAA000001.pdf']]);
  assert.equal(r.draftGuia, 'sim');
  assert.equal(plano(s.transporteRegistroLer_('ab12cd34', '1')).registro.rascunhoGuia, 'sim');
  // Guia de outra AWB ou ausente: o rascunho sai sem ela e o passo Enviar pede para anexa-la.
  const reg = registro({ courier: 'OCASA', awb: 'PK2AAA000001' });
  assert.equal(s.transporteEnvioCriarRascunho_(Object.assign(reg, { guiaArquivoId: 'GUIA-1', guiaArquivoNome: 'Guia_OCASA_PK2BBB000002.pdf' }), {}).guiaAnexada, 'nao');
  // Outra courier não leva guia nem marca o campo.
  assert.equal(s.transporteEnvioCriarRascunho_(registro({ courier: 'MARKEN' }), {}).guiaAnexada, '');
});

test('OCASA sem a guia conferida: o Gerar a procura de novo no e-mail e a anexa ao rascunho', () => {
  const { s, anexos } = servidorInternacional();
  s.transporteEnvioInternacional_ = () => false;
  const base = { courier: 'OCASA', awb: 'PK2AAA000001' };
  const semGuia = { guiaChave: s.transporteGuiaChave_(registro(base)), guiaConferida: 'nao' };
  const buscas = [];
  s.transporteGuiaBuscarMensagens_ = (awb) => { buscas.push(awb); return [{ assunto: { awb: 'PK2AAA000001' } }]; };
  s.transporteGuiaAbrirMensagem_ = () => ({ guia: { awb: 'PK2AAA000001' }, lida: true, anexo: { getBytes: () => [1] } });
  s.transporteGuiaConferir_ = () => ({ itens: [], bloqueia: false });
  s.transporteGuiaGuardar_ = () => ({ id: 'GUIA-9', nome: 'Guia_OCASA_PK2AAA000001.pdf' });
  const newBlob = s.Utilities.newBlob;
  s.Utilities.newBlob = (b, t, nome) => Object.assign(newBlob(b, t, nome), { getName: () => nome });
  const r = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', abrir(s, Object.assign({}, base, semGuia)).versao, TOKEN));
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(buscas, ['PK2AAA000001']);
  assert.deepEqual(anexos, [['Estudo X_CE.pdf', 'Guia_OCASA_PK2AAA000001.pdf']]);
  assert.equal(r.draftGuia, 'sim');
  const gravado = plano(s.transporteRegistroLer_('ab12cd34', '1')).registro;
  assert.deepEqual([gravado.rascunhoGuia, gravado.guiaConferida, gravado.guiaArquivoId], ['sim', 'sim', 'GUIA-9']);
});

test('envio nacional não gera petição', () => {
  const { s, criados, anexos } = servidorInternacional();
  s.transporteEnvioInternacional_ = () => false;
  const r = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', abrir(s, { courier: 'OCASA' }).versao, TOKEN));
  assert.deepEqual(criados, ['PDF-1']);
  assert.deepEqual(anexos, [['Estudo X_CE.pdf']]);
  assert.deepEqual([r.draftPeticao, r.peticaoFileId], ['', '']);
  assert.equal(r.anvisa, undefined);
});

test('concluir e sair guardam o passo e liberam o preparo para outra pessoa', () => {
  const s = servidor();
  const v = abrir(s).versao;
  const saiu = plano(s.sairEnvioTransporte('ab12cd34', '1', v, 'conferir'));
  assert.equal(saiu.passo, 'conferir');
  assert.equal(s.transporteRegistroLer_('ab12cd34', '1').emPreparoPor, '');
  s.usuarioAtual = B;
  const aberto = s.getTransporteEnvio('ab12cd34', '1');
  assert.equal(aberto.ok, true);
  assert.equal(s.transporteRegistroLer_('ab12cd34', '1').emPreparoPor, B);
  const fim = plano(s.concluirEnvioTransporte('ab12cd34', '1', aberto.versao));
  assert.equal(fim.ok, true);
  const lido = s.transporteRegistroLer_('ab12cd34', '1');
  assert.deepEqual([lido.passo, lido.emPreparoPor], ['concluido', '']);
});

// 04/12: Transporte_Registros guarda o JSON de todos os envios. Gerar reaproveita a linha lida na reivindicação e
// "Pronto, enviei" passa adiante a linha já lida: nenhuma das duas relê a aba inteira à toa.
test('gerar não relê a aba de registros; "Pronto, enviei" a lê uma vez só', () => {
  const s = servidor();
  const v = abrir(s).versao;
  const aba = s.book.getSheetByName('Transporte_Registros');
  const getRangeAba = aba.getRange.bind(aba);
  let inteiras = 0;
  aba.getRange = (linha, coluna, n, w) => { if (linha === 1 && n > 1) inteiras++; return getRangeAba(linha, coluna, n, w); };
  const r = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', v, TOKEN));
  assert.equal(r.ok, true);
  assert.equal(inteiras, 0, 'gerar');
  inteiras = 0;
  const fim = plano(s.concluirEnvioTransporte('ab12cd34', '1', r.versao));
  assert.equal(fim.ok, true);
  assert.equal(inteiras, 1, 'concluir');
  aba.getRange = getRangeAba;
  const lido = s.transporteRegistroLer_('ab12cd34', '1');
  assert.deepEqual([lido.passo, lido.versao, lido.emPreparoPor], ['concluido', fim.versao, '']);
  // Versão antiga continua recusada com a linha reaproveitada.
  assert.throws(() => s.concluirEnvioTransporte('ab12cd34', '1', r.versao), (erro) => erro.code === 'TRANSPORTE_REGISTRO_VERSAO');
});

test('reabrir depois de conferir: a Agenda alterada volta ao Conferir com os dados novos; sem mudança, segue no Gerar', () => {
  const s = servidor();
  const aberto = abrir(s);
  const salvo = plano(s.salvarTransporteEnvio('ab12cd34', '1', aberto.versao, { agendadoPor: 'Equipe' }, 'gerar'));
  const igual = plano(abrir(s));
  assert.deepEqual([igual.passo, igual.dadosAtualizados, igual.versao], ['gerar', false, salvo.versao]);
  const mudou = plano(abrir(s, { dataEnvio: '2026-11-23', dataColeta: '2026-11-23', awb: '999988887777', destino: 'LAB Y' }));
  assert.deepEqual([mudou.passo, mudou.dadosAtualizados], ['conferir', true]);
  assert.deepEqual([mudou.registro.dataEnvio, mudou.registro.awb, mudou.registro.destino], ['2026-11-23', '999988887777', 'LAB Y']);
  assert.equal(mudou.registro.agendadoPor, 'Equipe', 'o que a pessoa preencheu continua');
  assert.equal(plano(s.transporteRegistroLer_('ab12cd34', '1')).passo, 'conferir');
});

test('reabrir com documentos gerados: só a Agenda alterada reinicia o preparo', () => {
  const s = servidor();
  const g = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', abrir(s).versao, TOKEN));
  const fim = plano(s.concluirEnvioTransporte('ab12cd34', '1', g.versao));
  const igual = plano(abrir(s));
  assert.deepEqual([igual.passo, igual.dadosAtualizados, igual.versao], ['concluido', false, fim.versao]);
  // Reagendamento: os documentos impressos trazem a data antiga.
  const mudou = plano(abrir(s, { dataEnvio: '2026-11-30', dataColeta: '2026-11-30' }));
  assert.deepEqual([mudou.passo, mudou.dadosAtualizados, mudou.registro.dataEnvio], ['conferir', true, '2026-11-30']);
  assert.deepEqual(mudou.passos, ['conferir', 'gerar', 'enviar']);
});

test('Agenda alterada depois de "Pronto, enviei": o aviso de e-mail desatualizado fica até enviar de novo', () => {
  const s = servidor();
  const g = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', abrir(s).versao, TOKEN));
  plano(s.concluirEnvioTransporte('ab12cd34', '1', g.versao));
  assert.equal(plano(abrir(s)).avisos.some((a) => /desatualiz|documentos anteriores/.test(a)), false, 'sem mudança, sem aviso');
  // Materiais alterados depois do e-mail (caso KANDELA: 1 tubo enviado, 2 tubos na Agenda).
  const mudou = plano(abrir(s, { materiais: [{ ativo: true, material: 'Sangue', quantidade: 2 }] }));
  assert.equal(mudou.passo, 'conferir');
  assert.equal(mudou.registro.envioDesatualizadoPasso, 'concluido');
  assert.match(mudou.avisos.join(' '), /ela recebeu os documentos anteriores/);
  // Gerar de novo mantém o aviso no passo Enviar; o token não depende da marca.
  const g2 = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', mudou.versao, TOKEN));
  assert.equal(g2.ok, true);
  const noEnviar = plano(abrir(s, { materiais: [{ ativo: true, material: 'Sangue', quantidade: 2 }] }));
  assert.deepEqual([noEnviar.passo, noEnviar.registro.envioDesatualizadoPasso], ['enviar', 'concluido']);
  assert.match(noEnviar.avisos.join(' '), /ela recebeu os documentos anteriores/);
  // "Pronto, enviei" encerra o aviso.
  plano(s.concluirEnvioTransporte('ab12cd34', '1', noEnviar.versao));
  const fim = plano(s.transporteRegistroLer_('ab12cd34', '1'));
  assert.deepEqual([fim.passo, fim.registro.envioDesatualizadoPasso, fim.registro.envioDesatualizadoEm], ['concluido', undefined, undefined]);
  assert.equal(plano(abrir(s, { materiais: [{ ativo: true, material: 'Sangue', quantidade: 2 }] })).avisos.some((a) => /documentos anteriores/.test(a)), false);
});

test('Agenda alterada no passo Enviar avisa que o e-mail pode ter saído; antes de gerar, não', () => {
  const s = servidor();
  const g = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', abrir(s).versao, TOKEN));
  assert.equal(g.passo, 'enviar');
  const mudou = plano(abrir(s, { dataEnvio: '2026-11-30', dataColeta: '2026-11-30' }));
  assert.equal(mudou.registro.envioDesatualizadoPasso, 'enviar');
  assert.match(mudou.avisos.join(' '), /Se o e-mail à courier já foi enviado/);

  const t = servidor();
  const aberto = abrir(t);
  plano(t.salvarTransporteEnvio('ab12cd34', '1', aberto.versao, {}, 'gerar'));
  const antes = plano(abrir(t, { dataEnvio: '2026-11-30', dataColeta: '2026-11-30' }));
  assert.deepEqual([antes.dadosAtualizados, antes.registro.envioDesatualizadoPasso], [true, undefined]);
});

test('reabrir com o formulário ANVISA já enviado: a Agenda alterada só avisa, sem refazer sozinho', () => {
  const s = servidor();
  const aberto = abrir(s);
  const comPeticao = Object.assign({}, plano(aberto.registro), { peticionamentoEnviadoEm: '2026-11-10T12:00:00.000Z' });
  s.transporteRegistroGravar_('ab12cd34', '1', comPeticao, { versaoEsperada: aberto.versao, usuario: A, passo: 'peticionando' });
  const mudou = plano(abrir(s, { dataEnvio: '2026-11-30' }));
  assert.deepEqual([mudou.passo, mudou.dadosAtualizados, mudou.registro.dataEnvio], ['peticionando', false, '2026-11-16']);
  assert.match(mudou.avisos.join(' '), /mudaram na Agenda depois do formulário ANVISA/);
});

test('"Sair e continuar depois" durante a geração não derruba a geração', () => {
  const s = servidor();
  const aberto = abrir(s);
  const original = s.transporteDocsGradeGerarPdfHtml_;
  s.transporteDocsGradeGerarPdfHtml_ = function() {
    s.sairEnvioTransporte('ab12cd34', '1', aberto.versao, 'gerar');
    return original.apply(this, arguments);
  };
  const r = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', aberto.versao, TOKEN));
  assert.deepEqual([r.ok, r.passo, r.draftOk], [true, 'enviar', true]);
  const lido = plano(s.transporteRegistroLer_('ab12cd34', '1'));
  assert.deepEqual([lido.passo, lido.versao], ['enviar', r.versao]);
});

test('geração: dados dos documentos alterados por outra gravação mantêm a recusa por versão', () => {
  const s = servidor();
  const aberto = abrir(s);
  const original = s.transporteDocsGradeGerarPdfHtml_;
  s.transporteDocsGradeGerarPdfHtml_ = function() {
    const outro = Object.assign({}, plano(aberto.registro), { destino: 'LAB Z' });
    s.transporteRegistroGravar_('ab12cd34', '1', outro, { versaoEsperada: aberto.versao, usuario: A });
    return original.apply(this, arguments);
  };
  assert.throws(() => s.gerarDocumentosTransporteEnvio('ab12cd34', '1', aberto.versao, TOKEN), (erro) => erro.code === 'TRANSPORTE_REGISTRO_VERSAO');
});

test('salvar pela tela não altera campos de controle (GRU, peticionamento, fase da PINEX, número do passo)', () => {
  const s = servidor();
  s.transporteOcasaNeedsProforma_ = () => true;
  const aberto = abrir(s, { courier: 'OCASA' });
  assert.deepEqual(plano(aberto.passos), ['conferir', 'gerar', 'anvisa']);
  const salvo = plano(s.salvarTransporteEnvio('ab12cd34', '1', aberto.versao,
    { gruPronta: 'true', gruProntaPor: 'x', peticionamentoEnviadoEm: '2026-01-01', fasePinex: 'resposta', passoNumero: '9', horaEnvio: '14:00 - 16:00' }, undefined));
  assert.deepEqual(salvo.passos, ['conferir', 'gerar', 'anvisa']);
  const gravado = plano(s.transporteRegistroLer_('ab12cd34', '1')).registro;
  assert.deepEqual([gravado.gruPronta, gravado.gruProntaPor, gravado.peticionamentoEnviadoEm, gravado.fasePinex, gravado.horaEnvio],
    [undefined, undefined, undefined, undefined, '14:00 - 16:00']);
  assert.notEqual(String(gravado.passoNumero), '9');
});

test('renovar o preparo: mantém ou retoma o dono; com outra pessoa ativa, recusa', () => {
  const s = servidor();
  const aberto = abrir(s);
  const sh = s.book.getSheetByName('Transporte_Registros');
  // 16 minutos sem sinal: o preparo expirou e gravar não o retoma sozinho.
  sh.getRange(2, 10).setValue(new Date(Date.now() - 16 * 60 * 1000).toISOString());
  const salvo = plano(s.salvarTransporteEnvio('ab12cd34', '1', aberto.versao, { horaEnvio: '14:00 - 16:00' }, undefined));
  assert.equal(salvo.perdeuPreparo, true);
  assert.equal(plano(s.transporteRegistroLer_('ab12cd34', '1')).emPreparoPor, '');
  assert.deepEqual(plano(s.renovarPreparoTransporteEnvio('ab12cd34', '1')), { ok: true, versao: salvo.versao });
  assert.equal(plano(s.transporteRegistroLer_('ab12cd34', '1')).emPreparoPor, A);
  s.usuarioAtual = B;
  const ocupado = plano(s.getTransporteEnvio('ab12cd34', '1'));
  assert.deepEqual([ocupado.ok, ocupado.motivo, ocupado.comPessoa], [false, 'EM_PREPARO', 'Ana']);
  const recusa = plano(s.renovarPreparoTransporteEnvio('ab12cd34', '1'));
  assert.deepEqual([recusa.ok, recusa.comPessoa], [false, 'Ana']);
});

// 04/12: sair e "Pronto, enviei" gravavam e, logo depois, abriam outro lock só para liberar o preparo.
test('sair e concluir encerram o preparo na própria gravação, sem o lock de liberar; outra pessoa assume em seguida', () => {
  const s = servidor();
  const liberarOriginal = s.transporteEnvioLiberar_;
  let liberacoes = 0;
  s.transporteEnvioLiberar_ = (...args) => { liberacoes++; return liberarOriginal(...args); };
  let autorizacoes = 0;
  const assertOriginal = s.transporteAssertOperador_;
  s.transporteAssertOperador_ = (...args) => { autorizacoes++; return assertOriginal(...args); };
  const v = abrir(s).versao;
  autorizacoes = 0;
  const saiu = plano(s.sairEnvioTransporte('ab12cd34', '1', v, 'gerar'));
  assert.equal(autorizacoes, 1, 'sair autoriza uma vez');
  let lido = s.transporteRegistroLer_('ab12cd34', '1');
  assert.deepEqual([lido.passo, lido.versao, lido.emPreparoPor, lido.emPreparoDesde], ['gerar', saiu.versao, '', '']);
  s.usuarioAtual = B;
  const aberto = s.getTransporteEnvio('ab12cd34', '1');
  assert.equal(aberto.ok, true);
  const r = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', aberto.versao, TOKEN));
  const fim = plano(s.concluirEnvioTransporte('ab12cd34', '1', r.versao));
  lido = s.transporteRegistroLer_('ab12cd34', '1');
  assert.deepEqual([lido.passo, lido.versao, lido.emPreparoPor, lido.emPreparoDesde], ['concluido', fim.versao, '', '']);
  assert.equal(liberacoes, 0);
  // Preparo ativo de outra pessoa continua recusando a gravação que liberaria.
  s.usuarioAtual = A;
  s.transporteEnvioReivindicar_('ab12cd34', '1', B);
  assert.throws(() => s.sairEnvioTransporte('ab12cd34', '1', fim.versao, 'enviar'), (erro) => erro.code === 'TRANSPORTE_REGISTRO_EM_PREPARO');
  assert.equal(s.transporteRegistroLer_('ab12cd34', '1').emPreparoPor, B);
});

test('sair sem conseguir guardar o passo ainda libera o preparo', () => {
  const s = servidor();
  const aberto = abrir(s);
  assert.throws(() => s.sairEnvioTransporte('ab12cd34', '1', aberto.versao + 5, 'conferir'), (erro) => erro.code === 'TRANSPORTE_REGISTRO_VERSAO');
  assert.equal(plano(s.transporteRegistroLer_('ab12cd34', '1')).emPreparoPor, '');
});

test('token de geração no registro: outro navegador retoma a mesma geração, sem outro PDF nem outro rascunho', () => {
  const s = servidor();
  const aberto = abrir(s);
  // Recusa antes de pedir o rascunho ao Gmail (a exceção do próprio Gmail é estado incerto, que não repete).
  s.transporteEnvioCriarRascunho_ = () => ({ ok: false, message: 'falhou' });
  const r1 = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', aberto.versao, TOKEN));
  assert.deepEqual([r1.draftOk, r1.passo], [false, 'enviar']);
  assert.equal(plano(s.transporteRegistroLer_('ab12cd34', '1')).registro.geracaoToken, TOKEN);
  // Outro computador: a tela manda um token diferente; vale o do registro.
  s.transporteEnvioCriarRascunho_ = () => ({ ok: true, draftId: 'DRAFT-2', message: 'ok' });
  const reaberto = plano(abrir(s));
  assert.deepEqual([reaberto.passo, reaberto.dadosAtualizados], ['enviar', false]);
  const r2 = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', reaberto.versao, 'b'.repeat(32)));
  assert.deepEqual([r2.fileId, r2.draftOk, r2.draftId], ['PDF-1', true, 'DRAFT-2']);
  assert.equal(dentro(s).filter((e) => e === 'pdf').length, 1, 'um PDF só');
  assert.equal(plano(s.transporteRegistroLer_('ab12cd34', '1')).registro.geracaoToken, TOKEN);
});

test('guardar o token não muda a versão: falha adiante permite tentar de novo com a versão da tela', () => {
  const s = servidor();
  const aberto = abrir(s);
  s.agendaAwbReservar_ = () => { throw new Error('A AWB já foi utilizada em outro envio.'); };
  assert.throws(() => s.gerarDocumentosTransporteEnvio('ab12cd34', '1', aberto.versao, TOKEN), /já foi utilizada/);
  const lido = plano(s.transporteRegistroLer_('ab12cd34', '1'));
  assert.deepEqual([lido.versao, lido.registro.geracaoToken], [aberto.versao, TOKEN]);
  s.agendaAwbReservar_ = () => {};
  assert.equal(plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', aberto.versao, TOKEN)).ok, true);
});

test('assunto e destinatários do rascunho ficam no registro; Agenda alterada descarta token e rascunho', () => {
  const s = servidor();
  const r = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', abrir(s).versao, TOKEN));
  assert.match(r.draftSubject, /Estudo X - 111122223333 - .* - LAB X - AGENDAMENTO DE COLETA/);
  assert.equal(r.draftRecipients, 'marken@example.invalid');
  const gravado = plano(s.transporteRegistroLer_('ab12cd34', '1')).registro;
  assert.deepEqual([gravado.rascunhoAssunto, gravado.rascunhoDestinatarios], [r.draftSubject, r.draftRecipients]);
  // CE não localizada (o simulador não anexa nada): o registro guarda 'nao' para o passo Enviar avisar.
  assert.deepEqual([r.draftCe, gravado.rascunhoCe], ['nao', 'nao']);
  // O PDF também fica no registro: o passo Enviar mostra o link para imprimir depois de reabrir.
  assert.deepEqual([gravado.pdfArquivoId, gravado.pdfArquivoNome], ['PDF-1', r.fileName]);
  // Sem mudança na Agenda, reabrir preserva; com mudança, a geração seguinte nasce do zero.
  const reaberto = plano(abrir(s)).registro;
  assert.deepEqual([reaberto.rascunhoAssunto, reaberto.pdfArquivoId, reaberto.rascunhoCe], [r.draftSubject, 'PDF-1', 'nao']);
  const mudou = plano(abrir(s, { dataEnvio: '2026-11-30', dataColeta: '2026-11-30' })).registro;
  assert.deepEqual([mudou.geracaoToken, mudou.rascunhoAssunto, mudou.rascunhoDestinatarios, mudou.rascunhoCe, mudou.pdfArquivoId, mudou.pdfArquivoNome],
    [undefined, undefined, undefined, undefined, undefined, undefined]);
});

test('CE anexada pelo sistema fica registrada como sim', () => {
  const s = servidor();
  s.transporteCodexEmailAttachments_ = () => [{ getName: () => 'Estudo X_CE.pdf' }];
  const r = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', abrir(s).versao, TOKEN));
  assert.equal(r.draftCe, 'sim');
  assert.equal(plano(s.transporteRegistroLer_('ab12cd34', '1')).registro.rascunhoCe, 'sim');
});

test('token do registro com outros dados (mudança que não reinicia o preparo): começa outra geração, sem prender o envio', () => {
  const s = servidor({ falhaRascunho: true });
  const aberto = abrir(s);
  const r1 = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', aberto.versao, TOKEN));
  // Investigador não está entre os dados que reiniciam o preparo, mas entra nos documentos.
  const lido = plano(s.transporteRegistroLer_('ab12cd34', '1'));
  const v = s.transporteRegistroGravar_('ab12cd34', '1', Object.assign({}, lido.registro, { investigador: 'Outra Pessoa' }), { versaoEsperada: r1.versao, usuario: A }).versao;
  const r2 = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', v, TOKEN));
  assert.equal(r2.ok, true);
  const token = plano(s.transporteRegistroLer_('ab12cd34', '1')).registro.geracaoToken;
  assert.match(token, /^[a-f0-9]{32}$/);
  assert.notEqual(token, TOKEN);
  assert.equal(dentro(s).filter((e) => e === 'pdf').length, 2, 'dados novos, PDF novo');
});

test('resultado repetido devolve a versão atual do registro, não a da época', () => {
  const s = servidor();
  const r1 = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', abrir(s).versao, TOKEN));
  const saiu = plano(s.sairEnvioTransporte('ab12cd34', '1', r1.versao, 'enviar'));
  assert.ok(saiu.versao > r1.versao);
  const reaberto = plano(abrir(s));
  const r2 = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', reaberto.versao, TOKEN));
  assert.deepEqual([r2.recovered, r2.versao], [true, reaberto.versao]);
});

test('geração não refaz a autorização a cada consulta: médicos, LabCentral e assinatura lidos uma vez, memória descartada ao sair', () => {
  const s = servidor();
  const v = abrir(s).versao;
  const leituras = { medicos: 0, lab: 0, assinatura: 0 };
  // A entrada da RPC já autorizou (transporteAssertOperador_); as leituras públicas não podem ser usadas no meio.
  s.codexAssertCanRead_ = () => { throw new Error('autorização refeita no meio da geração'); };
  s.getMedicosDados_ = () => { leituras.medicos++; return [{ nome: 'Pessoa Investigadora', cremers: '123', cpf: '000' }]; };
  s.transporteReadLabCentralDireto_ = () => { leituras.lab++; return [{ nomeAbreviado: 'LAB X', nomeCompleto: 'Laboratorio Exemplo' }]; };
  s.getGmailSignatureDados_ = () => { leituras.assinatura++; return '<p>Assinatura da pessoa</p>'; };
  let corpo = '';
  const criar = s.GmailApp.createDraft;
  s.GmailApp.createDraft = (para, assunto, texto, o) => { corpo = o.htmlBody; return criar(para, assunto, texto, o); };
  s.transporteDocsDados_ = (registro) => {
    // As mesmas consultas do preenchimento real: médico na Petição e na Declaração, laboratório nas duas.
    s.transporteMedicoByNome_(registro.investigador);
    s.transporteMedicoByNome_(registro.investigador);
    s.transporteLabCentralByDestino_(registro.destino);
    s.transporteLabCentralByDestino_(registro.destino);
    return { ss: {}, abas: () => ({}) };
  };
  const r = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', v, TOKEN));
  assert.equal(r.ok, true);
  assert.equal(r.draftOk, true);
  assert.match(corpo, /Assinatura da pessoa/);
  assert.deepEqual(leituras, { medicos: 1, lab: 1, assinatura: 1 });
  assert.equal(s.TRANSPORTE_ABERTURA_MEMO_, null);
  // Fora da geração (sem execução autorizada em memória), a consulta continua passando pela RPC autorizada.
  s.getMedicos = () => { throw new Error('getMedicos autorizado'); };
  s.transporteReadMedicosDireto_ = () => [];
  assert.equal(s.transporteMedicoByNome_('Pessoa Investigadora'), null);
  assert.equal(leituras.medicos, 1);
});

test('geração com erro também descarta a memória da execução', () => {
  const s = servidor();
  const v = abrir(s).versao;
  s.transporteValidarObrigatoriosWebApp_ = () => { throw new Error('campo obrigatório'); };
  assert.throws(() => s.gerarDocumentosTransporteEnvio('ab12cd34', '1', v, TOKEN), /campo obrigatório/);
  assert.equal(s.TRANSPORTE_ABERTURA_MEMO_, null);
});

test('geração: "Agendado por" resolvido com a aba Users lida na autorização, sem reler; subetapas de AWB, monitor e status no log', () => {
  const s = servidor();
  const v = abrir(s).versao;
  s.transporteAssertOperador_ = (leitura) => {
    if (leitura) leitura.users = { [A]: { name: 'Ana Exemplo', firstName: 'Ana' } };
    return { ok: true, role: 'admin', userEmail: A };
  };
  s.codexGetAllowedUsers_ = () => { throw new Error('Users relida no meio da geração'); };
  const etapas = [];
  s.codexLogPerformance_ = (operacao, etapa) => etapas.push(operacao + ':' + etapa);
  let resolvido = '';
  s.transporteDocsDados_ = () => { resolvido = s.transporteResolveUserEmail_('Ana'); return { ss: {}, abas: () => ({}) }; };
  const r = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', v, TOKEN));
  assert.equal(r.ok, true);
  assert.equal(resolvido, A);
  for (const etapa of ['transporteAwbReservarEnvio:aw_lock', 'transporteAwbReservarEnvio:aw_dono', 'transporteAwbReservarEnvio:aw_contexto',
    'transporteAwbReservarEnvio:aw_reservar', 'transporteOperacaoRegistrarEnvio:mo_lock', 'transporteOperacaoRegistrarEnvio:mo_dono',
    'transporteOperacaoRegistrarEnvio:mo_operacao', 'transporteEnvioDocsGerados:st_lock']) {
    assert.ok(etapas.includes(etapa), etapa);
  }
  // Fora da geração, a resolução volta a ler a aba Users.
  assert.equal(s.TRANSPORTE_ABERTURA_MEMO_, null);
  assert.equal(s.transporteResolveUserEmail_('Ana'), '');
});

test('transporteAssertOperador_ entrega a leitura de Users da própria autorização', () => {
  const s = runFiles(['TransporteEnvio.gs'], {});
  const users = { [A]: { name: 'Ana' } };
  s.codexAuthorizeWebAppRequest_ = (_e, leitura) => { if (leitura) leitura.users = users; return { ok: true, role: 'user', userEmail: A }; };
  const leitura = {};
  assert.equal(s.transporteAssertOperador_(leitura).userEmail, A);
  assert.equal(leitura.users, users);
  assert.equal(s.transporteAssertOperador_().role, 'user');
  s.codexAuthorizeWebAppRequest_ = () => ({ ok: true, role: 'readonly', userEmail: A });
  assert.throws(() => s.transporteAssertOperador_({}), /somente leitura/);
});

test('geração: reserva da AWB e sincronização da Agenda no mesmo lock, antes de qualquer arquivo', () => {
  const s = servidor();
  const v = abrir(s).versao;
  let aquisicoes = 0;
  const original = s.LockService.getDocumentLock;
  s.LockService.getDocumentLock = () => { const lock = original(); const tentar = lock.tryLock; lock.tryLock = (ms) => { aquisicoes++; return tentar(ms); }; return lock; };
  const emQual = {};
  const reservar = s.agendaAwbReservar_;
  s.agendaAwbReservar_ = (c, e, strict) => { emQual.awb = aquisicoes; return reservar(c, e, strict); };
  const sincronizar = s.transporteSincronizarAgenda_;
  s.transporteSincronizarAgenda_ = (r) => { emQual.agenda = aquisicoes; return sincronizar(r); };
  const r = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', v, TOKEN));
  assert.equal(r.ok, true);
  assert.ok(emQual.awb > 0);
  assert.equal(emQual.agenda, emQual.awb, 'Agenda sincronizada no mesmo lock da reserva');
  assert.deepEqual(dentro(s).slice(0, 3), ['awb', 'agenda', 'docs']);
  assert.equal(s.lockAtivo(), false);
});

test('abertura do envio traz a visita e os transportes dela que faltam (para a tela aberta pela Agenda ou pelo Acompanhar)', () => {
  const s = servidor();
  const i = s.AGENDA_CFG.idx;
  const row = [];
  row[i.c1.nome] = 'MARKEN'; row[i.c1.status] = 'Agendado';
  row[i.c2.nome] = 'OCASA'; row[i.c2.status] = '';
  row[i.c3.nome] = ''; row[i.c3.status] = '';
  row[i.c4.nome] = 'MARKEN'; row[i.c4.status] = 'Docs gerados';
  assert.deepEqual(plano(s.transporteEnvioTransportesVisita_(row)), [{ slot: '2', slotRotulo: 'Transporte II' }, { slot: '4', slotRotulo: 'Transporte IV' }]);
  // Linha inesperada não derruba a abertura.
  assert.deepEqual(plano(s.transporteEnvioTransportesVisita_(null)), []);
  s.transporteEnvioMontarRegistro_ = () => {
    s.TRANSPORTE_ABERTURA_MEMO_.visitaEnvio = { visita: 'V7', transportes: [{ slot: '2', slotRotulo: 'Transporte II' }] };
    return registro();
  };
  const aberto = plano(s.getTransporteEnvio('ab12cd34', '1'));
  assert.deepEqual(aberto.visitaEnvio, { visita: 'V7', transportes: [{ slot: '2', slotRotulo: 'Transporte II' }] });
  assert.equal(aberto.registro.visitaEnvio, undefined, 'não vai para o registro gravado');
});

// 04/12: a PINEX com os números não tem operação no monitor de e-mails; sem promover a Agenda no "Pronto, enviei",
// a tarefa ficava presa em "Conferir o envio · e-mail não identificado".
function agendaFalsa(s, linha) {
  const gravados = [];
  const auditoria = [];
  s.AGENDA_CFG.idx.c1.status = 1; s.AGENDA_CFG.idx.c1.nome = 2;
  s.getAgendaSheet_ = () => ({
    getLastColumn: () => linha.length,
    getRange: (r, c, nr) => (nr ? { getDisplayValues: () => [linha.slice()] } : { setValue: (v) => { gravados.push([r, c, v]); linha[c - 1] = v; } })
  });
  s.encontrarLinhaPorId = (_aba, id) => (id === 'ab12cd34' ? 7 : 0);
  s.codexWriteAuditChanges_ = (...args) => auditoria.push(args);
  return { gravados, auditoria };
}

// PINEX com os números e a GRU pronta: o único passo é enviar.
function pinexPronto(s) {
  abrir(s, { courier: 'PINEX', pinexColeta: '78429' });
  const lido = s.transporteRegistroLer_('ab12cd34', '1');
  return s.transporteRegistroGravar_('ab12cd34', '1', Object.assign({}, lido.registro, { peticionamentoEnviadoEm: '2026-12-03T12:00:00.000Z', gruPronta: true }), { versaoEsperada: lido.versao, usuario: A, passo: 'enviar' }).versao;
}

test('PINEX com os números: "Pronto, enviei" grava Agendado na Agenda e audita; outras couriers esperam o monitor', () => {
  const s = servidor();
  const statusCol = s.AGENDA_CFG.col.status - 1;
  const linha = new Array(Math.max(statusCol + 1, 3)).fill('');
  linha[1] = 'Docs gerados'; linha[2] = 'Pinex';
  const { gravados, auditoria } = agendaFalsa(s, linha);
  const v = pinexPronto(s);
  const fim = plano(s.concluirEnvioTransporte('ab12cd34', '1', v));
  assert.equal(fim.ok, true);
  assert.equal(fim.aviso, undefined);
  assert.equal(fim.agendaAtualizada, true, 'a tela limpa a memória de eventos da Agenda');
  assert.deepEqual(gravados, [[7, 2, 'Agendado']]);
  assert.equal(auditoria.length, 1);
  assert.deepEqual(plano(auditoria[0][3]), [{ field: 'Transporte 1 - Status', oldValue: 'Docs gerados', newValue: 'Agendado' }]);
  assert.equal(s.lockAtivo(), false);

  // MARKEN: o monitor do Gmail promove ao achar o e-mail; o "Pronto, enviei" não mexe na Agenda.
  const m = servidor();
  const linhaM = linha.slice(); linhaM[1] = 'Docs gerados'; linhaM[2] = 'MARKEN';
  const marken = agendaFalsa(m, linhaM);
  assert.equal(plano(m.concluirEnvioTransporte('ab12cd34', '1', abrir(m).versao)).agendaAtualizada, undefined);
  assert.deepEqual(marken.gravados, []);
});

test('PINEX: Agenda já Agendado ou courier trocada não é regravada; falha na Agenda vira aviso sem desfazer o envio', () => {
  const s = servidor();
  const linha = new Array(Math.max(s.AGENDA_CFG.col.status, 3)).fill('');
  linha[1] = 'Agendado'; linha[2] = 'Pinex';
  const { gravados } = agendaFalsa(s, linha);
  s.concluirEnvioTransporte('ab12cd34', '1', pinexPronto(s));
  assert.deepEqual(gravados, []);

  const t = servidor();
  const linhaT = linha.slice(); linhaT[1] = 'Docs gerados'; linhaT[2] = 'MARKEN';
  const trocada = agendaFalsa(t, linhaT);
  t.concluirEnvioTransporte('ab12cd34', '1', pinexPronto(t));
  assert.deepEqual(trocada.gravados, []);

  const f = servidor();
  f.getAgendaSheet_ = () => { throw new Error('Agenda indisponível'); };
  const fim = plano(f.concluirEnvioTransporte('ab12cd34', '1', pinexPronto(f)));
  assert.equal(fim.ok, true);
  assert.match(fim.aviso, /status da Agenda não mudou/);
  assert.equal(f.transporteRegistroLer_('ab12cd34', '1').passo, 'concluido');
});

// 04/12: passo AWB numa chamada só. O salvamento confere a duplicidade e devolve o aviso sem gravar.
test('salvar AWB com conferência: duplicada volta o aviso sem gravar; livre grava; confirmada grava sem conferir', () => {
  const s = servidor();
  const v = abrir(s, { awb: '' }).versao;
  const consultas = [];
  s.transporteAwbAviso_ = (r) => { consultas.push([r.awb, r.idAgenda]); return r.awb === '111111111111' ? { awb: r.awb, text: 'A AWB já foi utilizada em outro envio.' } : null; };
  const duplicada = plano(s.salvarTransporteEnvio('ab12cd34', '1', v, { awb: '111111111111' }, 'gerar', { conferirAwb: true }));
  assert.deepEqual(duplicada, { ok: true, salvo: false, awbAviso: 'A AWB já foi utilizada em outro envio.', versao: v });
  assert.equal(s.transporteRegistroLer_('ab12cd34', '1').versao, v, 'nada gravado');
  const livre = plano(s.salvarTransporteEnvio('ab12cd34', '1', v, { awb: '123456789012' }, 'gerar', { conferirAwb: true }));
  assert.equal(livre.versao, v + 1);
  assert.equal(s.transporteRegistroLer_('ab12cd34', '1').registro.awb, '123456789012');
  const confirmada = plano(s.salvarTransporteEnvio('ab12cd34', '1', livre.versao, { awb: '111111111111' }, 'gerar'));
  assert.equal(confirmada.versao, v + 2);
  assert.deepEqual(consultas, [['111111111111', 'ab12cd34'], ['123456789012', 'ab12cd34']]);
  // Falha na consulta não impede gravar: a geração confere de qualquer forma.
  s.transporteAwbAviso_ = () => { throw new Error('Agenda indisponível'); };
  const semAviso = plano(s.salvarTransporteEnvio('ab12cd34', '1', confirmada.versao, { awb: '222222222222' }, 'gerar', { conferirAwb: true }));
  assert.equal(semAviso.versao, v + 3);
});

function agendaReagenda(s, status) {
  const linha = Array(s.AGENDA_CFG.lastCol).fill('');
  linha[s.AGENDA_CFG.idx.id] = 'ab12cd34';
  linha[s.AGENDA_CFG.idx.status] = 'Agendado';
  linha[s.AGENDA_CFG.idx.c1.nome] = 'MARKEN';
  linha[s.AGENDA_CFG.idx.c1.status] = status;
  s.getAgendaSheet_ = () => ({ getRange: (_l, col) => ({ getDisplayValues: () => [linha.slice()], setValue: (v) => { assert.equal(s.lockAtivo(), true); linha[col - 1] = v; } }) });
  s.encontrarLinhaPorId = () => 2;
  s.auditoria = [];
  s.codexWriteAuditChanges_ = (...a) => s.auditoria.push(plano(a));
  return () => linha[s.AGENDA_CFG.idx.c1.status];
}

test('reagendamento: refaz os documentos, rascunho próprio e volta a Agendado no "Pronto, enviei"', () => {
  const s = servidor();
  const status = agendaReagenda(s, 'Confirmado');
  const g = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', abrir(s).versao, TOKEN));
  plano(s.concluirEnvioTransporte('ab12cd34', '1', g.versao));
  assert.equal(status(), 'Confirmado', 'envio comum não mexe no status');
  const nova = { dataEnvio: '2026-11-30', dataColeta: '2026-11-30' };
  const mudou = plano(abrir(s, nova));
  assert.deepEqual([mudou.passo, mudou.registro.reagendaDe, mudou.registro.reagendaPara, mudou.registro.reagendaAwb], ['conferir', '2026-11-16', '2026-11-30', '111122223333']);
  assert.match(mudou.avisos[0], /^Reagendamento: a courier ainda tem a coleta em 16\/11\/2026, e a Agenda está em 30\/11\/2026/);
  assert.equal(mudou.avisos.some((a) => /documentos anteriores/.test(a)), false, 'um aviso só');
  // Reabrir no meio mantém a marca.
  const de = plano(abrir(s, nova));
  assert.equal(de.registro.reagendaDe, '2026-11-16');
  const g2 = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', de.versao, 'b'.repeat(32)));
  assert.match(s.eventos.filter((e) => e[0] === 'rascunho').pop()[3], /^REAGENDAMENTO - de 16\/11\/2026 para 30\/11\/2026 - /);
  const antes = Date.now();
  const fim = plano(s.concluirEnvioTransporte('ab12cd34', '1', g2.versao));
  assert.deepEqual([fim.reagendado, fim.agendaAtualizada, status()], [true, true, 'Agendado']);
  assert.match(s.auditoria[0][4], /16\/11\/2026 para 30\/11\/2026/);
  const lido = plano(s.transporteRegistroLer_('ab12cd34', '1')).registro;
  assert.deepEqual([lido.reagendaDe, lido.reagendaPara, lido.reagendaAwb, lido.dataAvisada], [undefined, undefined, undefined, '2026-11-30']);
  assert.ok(Date.parse(lido.reagendaAvisadoEm) >= antes);
  assert.equal(plano(abrir(s, nova)).registro.reagendaDe, undefined, 'avisada: nada a reagendar');
  // Segunda mudança: parte da data já avisada.
  assert.equal(plano(abrir(s, { dataEnvio: '2026-12-07', dataColeta: '2026-12-07' })).registro.reagendaDe, '2026-11-30');
  // Voltou à data que a courier já tem.
  assert.equal(plano(abrir(s, nova)).registro.reagendaDe, undefined);
});

test('reagendamento na OCASA com a AWB mantida: ela ajusta o site pelo e-mail; ninguém muda a data lá', () => {
  const s = servidor();
  const aviso = s.transporteReagendaAviso_({ courier: 'OCASA', awb: 'PK2AAA000001', reagendaAwb: 'PK2AAA000001', reagendaDe: '2026-11-16', reagendaPara: '2026-11-30' });
  assert.match(aviso, /A própria OCASA ajusta a data no site dela/);
  assert.doesNotMatch(aviso, /mude também a data/);
});

test('reagendamento com AWB trocada guarda a antiga e avisa do cancelamento; materiais alterados não são reagendamento', () => {
  const s = servidor();
  agendaReagenda(s, 'Agendado');
  const g = plano(s.gerarDocumentosTransporteEnvio('ab12cd34', '1', abrir(s).versao, TOKEN));
  plano(s.concluirEnvioTransporte('ab12cd34', '1', g.versao));
  assert.equal(plano(abrir(s, { materiais: [{ ativo: true, material: 'Sangue', quantidade: 2 }] })).registro.reagendaDe, undefined);
  const t = servidor();
  agendaReagenda(t, 'Agendado');
  const h = plano(t.gerarDocumentosTransporteEnvio('ab12cd34', '1', abrir(t).versao, TOKEN));
  plano(t.concluirEnvioTransporte('ab12cd34', '1', h.versao));
  const mudou = plano(abrir(t, { dataEnvio: '2026-11-30', dataColeta: '2026-11-30', awb: '444455556666' }));
  assert.equal(mudou.registro.reagendaAwb, '111122223333');
  assert.match(mudou.avisos[0], /cancelamento da coleta antiga \(AWB 111122223333\)/);
});

test('reagendamento depois do formulário ANVISA: só avisa, e "Pronto, enviei" registra a nova data', () => {
  const s = servidor();
  agendaReagenda(s, 'Confirmado');
  const aberto = abrir(s);
  const pronto = Object.assign({}, plano(aberto.registro), { peticionamentoEnviadoEm: '2026-11-10T12:00:00.000Z', gruPronta: true });
  s.transporteRegistroGravar_('ab12cd34', '1', pronto, { versaoEsperada: aberto.versao, usuario: A, passo: 'concluido' });
  const nova = { dataEnvio: '2026-11-30', dataColeta: '2026-11-30' };
  const mudou = plano(abrir(s, nova));
  assert.deepEqual([mudou.passo, mudou.dadosAtualizados, mudou.registro.dataEnvio, mudou.registro.reagendaDe], ['concluido', false, '2026-11-16', '2026-11-16']);
  assert.match(mudou.avisos.join(' '), /não são refeitos pelo app/);
  plano(s.concluirEnvioTransporte('ab12cd34', '1', mudou.versao));
  const depois = plano(abrir(s, nova));
  assert.deepEqual([depois.registro.reagendaDe, depois.registro.dataAvisada], [undefined, '2026-11-30']);
});
