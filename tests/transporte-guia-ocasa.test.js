'use strict';

// Guia da OCASA: leitura do PDF, conferência com o envio, busca no e-mail e gravação. Gmail e Drive simulados.
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { runFiles } = require('./helpers/load-app-script');
const { FakeSpreadsheet } = require('./helpers/fake-spreadsheet');
const { guiaPdf, PADRAO } = require('./helpers/guia-ocasa-pdf');

const plano = (v) => JSON.parse(JSON.stringify(v));
const ANA = 'ana@example.invalid';
const LAB = { nomeAbreviado: 'LABX (SPRINGFIELD)', nomeCompleto: 'LabX Laboratories LLC', cidade: 'Springfield, IL', cep: '00001', endereco: '100 Example Avenue', pais: 'USA' };

const blob = (bytes, tipo, nome) => ({
  getBytes: () => bytes, getDataAsString: () => Buffer.from(bytes).toString('latin1'), getName: () => nome, getSize: () => bytes.length, tipo, nome
});

function servidor() {
  const book = new FakeSpreadsheet({});
  const arquivos = [];
  const buscas = [];
  const s = runFiles(['AgendaServerRules.gs', 'CadastroRules.gs', 'WebApp.gs', 'TransporteCodexConfig.gs', 'TransporteRegistros.gs', 'TransporteTarefas.gs',
    'TransporteEmails.gs', 'TransporteEnvio.gs', 'TransporteEnvioGerar.gs', 'TransporteGuiaOcasa.gs', 'TransportePeticionamento.gs'], {
    Logger: { log() {} },
    Session: { getScriptTimeZone: () => 'America/Sao_Paulo' },
    LockService: { getDocumentLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: { base64Decode: (b) => Array.from(Buffer.from(b, 'base64')), newBlob: blob },
    GmailApp: {
      search: (q) => { buscas.push(q); const termo = /"([^"]+)"/.exec(q)[1]; return s.mensagens.filter((m) => m.getSubject().includes(termo)).map((m) => [m]); },
      getMessagesForThreads: (conversas) => conversas,
      getMessageById: (id) => s.mensagens.find((m) => m.getId() === id)
    }
  });
  s.mensagens = [];
  s.buscas = buscas;
  s.arquivos = arquivos;
  s.getCodexSpreadsheet_ = () => book;
  s.book = book;
  s.usuario = ANA;
  s.transporteAssertOperador_ = () => ({ ok: true, role: 'user', userEmail: s.usuario });
  s.codexGetAllowedUsers_ = () => ({});
  s.codexCourierRequiresAwb_ = () => true;
  s.transporteProjetoInfo_ = () => null;
  s.transporteLabCentralByDestino_ = (d) => (d === 'LABX (SPRINGFIELD)' ? LAB : null);
  s.transporteAwbAviso_ = () => null;
  s.awbAgenda = '';
  s.transporteGuiaAwbDaAgenda_ = () => s.awbAgenda;
  s.transportePdfDestinationFolder_ = () => ({ createFile: (b) => { arquivos.push(b); return { getId: () => 'g' + arquivos.length }; } });
  return s;
}

function mensagem(id, campos, extra) {
  const d = Object.assign({}, PADRAO, campos);
  const o = Object.assign({ de: 'OCASA Digital <OCASAdigital@ocasa.com>', pdf: guiaPdf(campos) }, extra);
  const data = d.data.split('/').reverse().join('/');
  return {
    getId: () => id, getFrom: () => o.de, getSubject: () => [data, 'CONTA LABORATORIES', d.protocolo, d.servico, d.awb].join(' - '),
    getAttachments: () => (o.pdf ? [blob(Array.from(Buffer.from(o.pdf, 'latin1')), 'application/octet-stream', d.awb + '.pdf')] : [])
  };
}

function registro(extra) {
  return Object.assign({ paciente: 'Pessoa Participante', protocolo: 'ESTUDO X (ABC-123)', temperatura: 'AMBIENTE', dataEnvio: '2026-12-09', dataColeta: '2026-12-09',
    courier: 'OCASA', destino: 'LABX (SPRINGFIELD)', awb: '', agendadoPor: 'Ana', horaEnvio: '13:00 - 15:00', idAgenda: 'ab12cd34', agendaSlot: '1', materiais: [] }, extra || {});
}

function preparar(s, extra) {
  s.transporteEnvioReivindicar_('ab12cd34', '1', ANA, { agora: new Date() });
  return s.transporteRegistroGravar_('ab12cd34', '1', registro(extra), { versaoEsperada: 0, usuario: ANA, passo: 'awb' }).versao;
}

const estados = (itens) => Object.fromEntries(itens.map((i) => [i.campo, i.estado]));
const base64 = (pdf) => Buffer.from(pdf, 'latin1').toString('base64');

test('leitura do PDF: campos pela posição, em qualquer bloco do zlib; fora do modelo devolve null', () => {
  const s = servidor();
  const esperado = { data: '2026-12-09', awb: 'PK2AAA000001', empresa: 'LABX (A\\B) São', endereco: PADRAO.endereco, cidade: PADRAO.cidade, cep: '00001',
    protocolo: 'ABC-123', servico: PADRAO.servico, instrucoes: PADRAO.instrucoes };
  for (const opcoes of [{}, { nivel: 0 }, { estrategia: zlib.constants.Z_FIXED }]) {
    assert.deepEqual(plano(s.transporteGuiaLerPdf_(guiaPdf({ empresa: 'LABX (A\\B) São' }, opcoes))), esperado);
  }
  // Textos longos e variados: árvores dinâmicas e repetições.
  const longo = Array.from({ length: 900 }, (_v, i) => 'item ' + (i * 7919 % 997).toString(36)).join(' ');
  assert.equal(s.transporteGuiaLerPdf_(guiaPdf({ instrucoes: longo })).instrucoes, longo);
  const inteiro = guiaPdf();
  for (const ruim of ['', 'texto', '%PDF-1.4\n%%EOF', inteiro.slice(0, 260), guiaPdf({ awb: 'OUTRO' }), guiaPdf({ cidade: '' }), guiaPdf({ protocolo: '' }), guiaPdf({ servico: '' })]) {
    assert.equal(s.transporteGuiaLerPdf_(ruim), null);
  }
});

test('conferência: estudo, destino e temperatura bloqueiam; data, caixa e CEP só avisam', () => {
  const s = servidor();
  const conferir = (guia, envio) => { const c = plano(s.transporteGuiaConferir_(s.transporteGuiaLerPdf_(guiaPdf(guia)), registro(envio))); return [c.bloqueia, estados(c.itens)]; };
  assert.deepEqual(conferir(), [false, { estudo: 'ok', destino: 'ok', temperatura: 'ok', data: 'ok' }]);
  assert.deepEqual(conferir({ protocolo: 'ABC-124' })[0], true);
  assert.deepEqual(conferir({ servico: 'Frozen Sample Weekday' }), [true, { estudo: 'ok', destino: 'ok', temperatura: 'erro', data: 'ok' }]);
  // Mesma empresa em outra cidade é outro laboratório.
  assert.equal(conferir({ cidade: 'Shelbyville', cep: '00002' })[1].destino, 'erro');
  assert.equal(conferir({ empresa: 'OUTRA EMPRESA', cep: '00002' })[1].destino, 'erro');
  // Empresa e cidade iguais, CEP diferente do cadastro: avisa sem bloquear.
  assert.deepEqual(conferir({ cep: '00009' }), [false, { estudo: 'ok', destino: 'ok', cep: 'aviso', temperatura: 'ok', data: 'ok' }]);
  assert.deepEqual(conferir({ data: '10/12/2026' }), [false, { estudo: 'ok', destino: 'ok', temperatura: 'ok', data: 'aviso' }]);
  assert.equal(conferir({ instrucoes: 'CAIXA SEPIO' })[1].caixa, 'aviso');
  assert.equal(conferir({ instrucoes: 'CAIXA SEPIO' }, { caixaTransporte: { tipoCaixa: 'SEPIO' } })[1].caixa, 'ok');
  assert.equal(conferir({}, { destino: 'SEM CADASTRO' })[1].destino, 'aviso');
});

test('conferência no reagendamento: a guia da mesma AWB com a data antiga é esperada', () => {
  const s = servidor();
  const data = (envio) => plano(s.transporteGuiaConferir_(s.transporteGuiaLerPdf_(guiaPdf()), registro(Object.assign({ awb: 'PK2AAA000001', dataEnvio: '2026-12-16', reagendaDe: '2026-12-09', reagendaAwb: 'PK2AAA000001' }, envio)))).itens.find((i) => i.campo === 'data');
  assert.equal(data().estado, 'aviso');
  assert.match(data().texto, /esperado no reagendamento/);
  assert.match(data({ reagendaDe: '2026-12-02' }).texto, /outra data/);
  assert.match(data({ awb: 'PK2BBB000002' }).texto, /outra data/, 'AWB trocada');
  assert.match(data({ awb: 'PK2BBB000002', reagendaAwb: 'PK2BBB000002' }).texto, /outra data/, 'guia de outra AWB');
});

test('busca no e-mail: só do remetente da OCASA, sem guias de outro envio; as que não servem viram informação', () => {
  const s = servidor();
  preparar(s);
  s.mensagens = [
    mensagem('m1', { awb: 'PK2AAA000001' }),
    mensagem('m2', { awb: 'PK2AAA000002', servico: 'Frozen Sample Weekday' }),
    mensagem('m3', { awb: 'PK2AAA000003', cidade: 'Shelbyville', cep: '00002' }),
    mensagem('m4', { awb: 'PK2AAA000004', data: '30/12/2026' }),
    mensagem('m5', { awb: 'PK2AAA000005' }),
    mensagem('m6', { awb: 'PK2AAA000006' }, { de: 'OCASAdigital@ocasa.com <golpe@example.invalid>' })
  ];
  s.transporteRegistroGravar_('zz99yy88', '1', registro({ idAgenda: 'zz99yy88', awb: 'PK2AAA000005' }), { versaoEsperada: 0, usuario: ANA, passo: 'gerar' });
  const r = plano(s.buscarGuiaOcasaTransporteEnvio('ab12cd34', '1'));
  assert.deepEqual(r.guias.map((g) => [g.messageId, g.awb, g.lida, g.bloqueia]), [['m1', 'PK2AAA000001', true, false]]);
  assert.deepEqual(r.outras.map((o) => o.awb), ['PK2AAA000002', 'PK2AAA000003']);
  assert.match(r.outras[0].motivo, /CONGELADO/);
  assert.match(r.outras[1].motivo, /destino .*Shelbyville/);
  assert.match(s.buscas[0], /^from:ocasadigital@ocasa\.com newer_than:30d "ABC-123"$/);
  assert.equal(s.arquivos.length, 0, 'a busca não grava nada');
});

test('busca com AWB já informada: mostra a guia dela, mesmo com diferença; PDF ilegível fica como não lida', () => {
  const s = servidor();
  preparar(s, { awb: 'PK2AAA000002' });
  s.mensagens = [mensagem('m1', { awb: 'PK2AAA000001' }, { pdf: '%PDF-1.4 imagem' }), mensagem('m2', { awb: 'PK2AAA000002', servico: 'Frozen Sample Weekday' })];
  const r = plano(s.buscarGuiaOcasaTransporteEnvio('ab12cd34', '1'));
  assert.equal(r.awbAtual, 'PK2AAA000002');
  assert.deepEqual(r.guias.map((g) => [g.awb, g.lida, g.bloqueia]), [['PK2AAA000002', true, true], ['PK2AAA000001', false, false]]);
  assert.equal(estados(r.guias[1].itens).destino, 'aviso');
});

test('usar a guia do e-mail: grava a AWB dela, guarda o PDF e libera o Gerar; mudança na Agenda pede nova conferência', () => {
  const s = servidor();
  const v = preparar(s);
  assert.deepEqual(plano(s.transporteEnvioPassos_(registro())).slice(0, 3), ['conferir', 'awb', 'gerar']);
  s.mensagens = [mensagem('m1')];
  const r = plano(s.usarGuiaOcasaTransporteEnvio('ab12cd34', '1', v, { messageId: 'm1' }));
  assert.deepEqual([r.ok, r.passo, r.registro.awb, r.aviso], [true, 'gerar', 'PK2AAA000001', '']);
  assert.ok(!r.passos.includes('awb'));
  assert.deepEqual(s.arquivos.map((a) => [a.nome, a.tipo]), [['Guia_OCASA_PK2AAA000001.pdf', 'application/pdf']]);
  const salvo = plano(s.transporteRegistroLer_('ab12cd34', '1'));
  assert.deepEqual([salvo.passo, salvo.registro.guiaConferida, salvo.registro.guiaArquivoId], ['gerar', 'sim', 'g1']);
  assert.equal(s.transporteGuiaPendente_(salvo.registro), false);
  for (const mudou of [{ destino: 'OUTRO' }, { temperatura: 'CONGELADO' }, { dataEnvio: '2026-12-10' }, { awb: 'PK2AAA000002' }]) {
    assert.equal(s.transporteGuiaPendente_(Object.assign({}, salvo.registro, mudou)), true, JSON.stringify(mudou));
  }
  // Versão antiga da tela: recusa sem gravar.
  assert.throws(() => s.usarGuiaOcasaTransporteEnvio('ab12cd34', '1', v, { messageId: 'm1' }), /alterado por outra pessoa/);
});

test('guia que não é do envio, AWB de outro envio ou diferente da Agenda: recusa sem gravar nem guardar', () => {
  const s = servidor();
  const v = preparar(s);
  const usar = (origem) => plano(s.usarGuiaOcasaTransporteEnvio('ab12cd34', '1', v, origem));
  const errada = usar({ arquivo: { base64: base64(guiaPdf({ servico: 'Frozen Sample Weekday' })) } });
  assert.deepEqual([errada.ok, errada.guia.bloqueia], [false, true]);
  assert.match(errada.mensagem, /não é deste envio/);
  assert.match(usar({ arquivo: { base64: base64('%PDF-1.4 digitalizada') } }).mensagem, /não é o PDF original/);
  s.awbAgenda = 'PK2AAA000009';
  const agenda = usar({ arquivo: { base64: base64(guiaPdf()) } });
  assert.deepEqual([agenda.ok, agenda.corrigirAgenda], [false, true]);
  s.awbAgenda = '';
  s.transporteRegistroGravar_('zz99yy88', '1', registro({ idAgenda: 'zz99yy88', awb: 'PK2AAA000001' }), { versaoEsperada: 0, usuario: ANA, passo: 'gerar' });
  assert.match(usar({ arquivo: { base64: base64(guiaPdf()) } }).mensagem, /já é de outro envio/);
  s.mensagens = [mensagem('x1', {}, { de: 'golpe@example.invalid' })];
  assert.throws(() => usar({ messageId: 'x1' }), /não reconhecido/);
  assert.deepEqual([s.transporteRegistroLer_('ab12cd34', '1').versao, s.arquivos.length], [v, 0]);
});

test('número digitado: sem a guia no e-mail só segue com confirmação; com ela, confere igual', () => {
  const s = servidor();
  let v = preparar(s);
  const r = plano(s.usarGuiaOcasaTransporteEnvio('ab12cd34', '1', v, { awb: 'pk2aaa000001' }));
  assert.deepEqual([r.ok, r.semGuia, r.awb], [false, true, 'PK2AAA000001']);
  const semConferir = plano(s.usarGuiaOcasaTransporteEnvio('ab12cd34', '1', v, { awb: 'PK2AAA000001', semConferencia: true }));
  assert.deepEqual([semConferir.ok, semConferir.registro.guiaConferida, semConferir.registro.guiaArquivoId], [true, 'nao', undefined]);
  v = semConferir.versao;
  // A confirmação não pula a conferência quando a guia existe.
  s.mensagens = [mensagem('m2', { awb: 'PK2AAA000002', servico: 'Frozen Sample Weekday' })];
  assert.equal(plano(s.usarGuiaOcasaTransporteEnvio('ab12cd34', '1', v, { awb: 'PK2AAA000002', semConferencia: true })).guia.bloqueia, true);
});

test('guia que faltou no passo AWB: procurada de novo, guardada e marcada no registro; a que não confere não entra', () => {
  const s = servidor();
  const reg = registro({ awb: 'PK2AAA000001', guiaConferida: 'nao' });
  reg.guiaChave = s.transporteGuiaChave_(reg);
  // O e-mail da OCASA ainda não chegou: nada muda.
  assert.equal(s.transporteGuiaRecuperar_(reg), null);
  assert.equal(reg.guiaArquivoId, undefined);
  // Chegou depois: a guia é guardada e os campos dela vão para o registro.
  s.mensagens = [mensagem('m1', { awb: 'PK2AAA000001' })];
  const r = s.transporteGuiaRecuperar_(reg);
  assert.deepEqual([r.recuperada, r.blob.nome], [true, 'Guia_OCASA_PK2AAA000001.pdf']);
  assert.deepEqual([reg.guiaArquivoId, reg.guiaArquivoNome, reg.guiaConferida, reg.guiaChave], ['g1', 'Guia_OCASA_PK2AAA000001.pdf', 'sim', s.transporteGuiaChave_(reg)]);
  assert.equal(s.arquivos.length, 1);
  // Copiados para o registro relido no lock do peticionamento.
  assert.deepEqual(plano(s.transporteGuiaCopiarCampos_({ awb: 'PK2AAA000001', guiaConferida: 'nao' }, reg)),
    { awb: 'PK2AAA000001', guiaConferida: 'sim', guiaChave: reg.guiaChave, guiaArquivoId: 'g1', guiaArquivoNome: 'Guia_OCASA_PK2AAA000001.pdf' });
  // Guia de outra temperatura: não é guardada nem anexada; o motivo vai ao e-mail de peticionamento.
  const outro = registro({ awb: 'PK2AAA000002', guiaConferida: 'nao' });
  s.mensagens = [mensagem('m2', { awb: 'PK2AAA000002', servico: 'Frozen Sample Weekday' })];
  const recusa = s.transporteGuiaRecuperar_(outro);
  assert.equal(recusa.blob, undefined);
  assert.equal(recusa.mensagem, 'A guia PK2AAA000002 achada no e-mail não confere com este envio (temperatura) e não foi anexada.');
  assert.deepEqual([outro.guiaArquivoId, s.arquivos.length], [undefined, 1]);
  // Gmail indisponível não derruba quem chama; outra courier e AWB inválida nem procuram.
  s.transporteGuiaBuscarMensagens_ = () => { throw new Error('Gmail indisponível'); };
  assert.equal(s.transporteGuiaRecuperar_(registro({ awb: 'PK2AAA000003' })), null);
  s.transporteGuiaBuscarMensagens_ = () => { throw new Error('não deveria procurar'); };
  assert.equal(s.transporteGuiaRecuperar_(registro({ courier: 'MARKEN', awb: 'PK2AAA000001' })), null);
  assert.equal(s.transporteGuiaRecuperar_(registro({ awb: '' })), null);
});

test('AWB trocada: guarda a guia anterior até "Já resolvi"; falha no Drive não impede o preparo', () => {
  const s = servidor();
  const v = preparar(s, { awb: 'PK2AAA000007' });
  s.transportePdfDestinationFolder_ = () => { throw new Error('sem acesso'); };
  const r = plano(s.usarGuiaOcasaTransporteEnvio('ab12cd34', '1', v, { arquivo: { base64: base64(guiaPdf()) } }));
  assert.equal(r.ok, true);
  assert.match(r.aviso, /não pôde ser guardado/);
  assert.equal(r.registro.guiasTrocadas, 'PK2AAA000007');
  // A tela só limpa a lista; nunca a escreve.
  const limpo = plano(s.salvarTransporteEnvio('ab12cd34', '1', r.versao, { guiasTrocadas: 'PK2ZZZ999999' }));
  assert.equal(limpo.ok, true);
  assert.equal(s.transporteRegistroLer_('ab12cd34', '1').registro.guiasTrocadas, undefined);
  // Voltar à guia anterior tira-a da lista.
  assert.equal(s.transporteGuiaMarcarTroca_({ courier: 'OCASA', awb: 'PK2AAA000007', guiasTrocadas: 'PK2AAA000007' }, { courier: 'OCASA', awb: 'PK2AAA000001' }).guiasTrocadas, 'PK2AAA000001');
});

test('página antiga: ir ao Gerar sem a guia é recusado sem gravar e pede para atualizar a página', () => {
  const s = servidor();
  const versao = preparar(s);
  for (const opcoes of [undefined, { conferirAwb: true }]) {
    assert.throws(() => s.salvarTransporteEnvio('ab12cd34', '1', versao, { awb: 'PK2AAA000001' }, 'gerar', opcoes), /guia da OCASA\. Atualize a página \(F5\)/);
  }
  const lido = s.transporteRegistroLer_('ab12cd34', '1');
  assert.deepEqual([lido.versao, lido.passo, lido.registro.awb], [versao, 'awb', '']);
  // Campos e os outros passos continuam gravando; AWB antiga (T1234567) não tem guia digital.
  const campos = s.salvarTransporteEnvio('ab12cd34', '1', versao, { horaEnvio: '08:00 - 10:00' }, 'awb');
  assert.equal(s.salvarTransporteEnvio('ab12cd34', '1', campos.versao, { awb: 'T1234567' }, 'gerar').passo, 'gerar');
});

test('preparo de outra pessoa, outra courier e documentos gerados: recusa; AWB antiga e outras couriers não pedem guia', () => {
  const s = servidor();
  const v = preparar(s);
  s.usuario = 'bia@example.invalid';
  assert.throws(() => s.usarGuiaOcasaTransporteEnvio('ab12cd34', '1', v, { arquivo: { base64: base64(guiaPdf()) } }));
  assert.equal(s.arquivos.length, 0);
  assert.throws(() => s.transporteGuiaAssertOcasa_(registro({ courier: 'MARKEN' })), /só para a OCASA/);
  assert.equal(s.transporteGuiaPendente_(registro()), true);
  assert.equal(s.transporteGuiaPendente_(registro({ awb: 'T1234567' })), false);
  assert.equal(s.transporteGuiaPendente_(registro({ courier: 'MARKEN' })), false);
  assert.equal(s.transporteGuiaPendente_(registro({ awb: 'PK2AAA000001', pdfArquivoId: 'doc' })), false);
});
