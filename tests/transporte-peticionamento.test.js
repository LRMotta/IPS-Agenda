'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runFiles } = require('./helpers/load-app-script');
const { FakeSpreadsheet } = require('./helpers/fake-spreadsheet');

const plano = (v) => JSON.parse(JSON.stringify(v));
const ADMIN = 'admin@example.invalid';
const ALINE = 'aline@example.invalid';
const LUIZ = 'luiz@example.invalid';

function servidor(opcoes) {
  opcoes = opcoes || {};
  const book = new FakeSpreadsheet({});
  const celulas = {};
  const enviados = [];
  const auditoria = [];
  const arquivosDrive = {};
  let ativo = false;
  const s = runFiles(['AgendaServerRules.gs', 'CadastroRules.gs', 'WebApp.gs', 'TransporteCodexConfig.gs', 'TransporteRegistros.gs', 'TransporteTarefas.gs',
    'TransporteEmails.gs', 'TransporteEnvio.gs', 'TransporteEnvioGerar.gs', 'TransportePeticaoHtml.gs', 'TransporteGuiaOcasa.gs', 'TransportePeticionamento.gs'], {
    Logger: { log() {} },
    Session: { getScriptTimeZone: () => 'America/Sao_Paulo' },
    LockService: { getDocumentLock: () => ({ tryLock: () => { ativo = true; return true; }, releaseLock() { ativo = false; } }) },
    MimeType: { PDF: 'application/pdf' },
    Utilities: { formatDate: (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'),
      base64Decode: (b) => Array.from(Buffer.from(b, 'base64')), newBlob: (bytes, tipo, nome) => ({ bytes, tipo, nome }) },
    // Drive simulado: a pasta guarda os arquivos criados; getFileById devolve o blob com o nome.
    DriveApp: { getFileById: (id) => { const f = arquivosDrive[id]; if (!f) throw new Error('arquivo inexistente'); return { getBlob: () => ({ setName: (nome) => ({ nome, tipo: f.tipo, bytes: f.bytes }) }) }; } },
    HtmlService: { createHtmlOutput: (html) => ({ getBlob: () => ({ getAs: () => ({ setName: (nome) => ({ nome, html }) }) }) }) },
    CodexExternalEffects_: { sendEmail: (mensagem) => { if (opcoes.falhaEmail) throw new Error('Cota de e-mail excedida'); enviados.push(mensagem); } }
  });
  s.getCodexSpreadsheet_ = () => book;
  s.getTransporteSpreadsheetCodex_ = () => { throw new Error('planilha de Transporte aberta'); };
  s.usuario = ADMIN;
  // As acoes exigem perfil que edita (admin ou user); a lista de peticionamento restringe ainda mais.
  s.papel = 'admin';
  s.transporteAssertOperador_ = () => { if (s.papel !== 'admin' && s.papel !== 'user') throw new Error('Seu perfil é somente leitura. Esta ação do Transporte não está autorizada.'); return { ok: true, role: s.papel, userEmail: s.usuario }; };
  s.getConfigAppValuesByKeys_ = () => (s.autorizados || [ALINE, LUIZ]);
  const idx = s.AGENDA_CFG.idx;
  s.getAgendaSheet_ = () => ({ getRange: (linha, coluna, n, w) => (n ? { getValues: () => [Array.from({ length: w }, (_v, c) => celulas[linha + ':' + (coluna + c)] || '')] }
    : { getValue: () => celulas[linha + ':' + coluna] || '', setValue: (v) => { if (!ativo) throw new Error('escrita na Agenda fora do lock'); celulas[linha + ':' + coluna] = v; } }) });
  s.encontrarLinhaPorId = (_a, id) => (id === 'ab12cd34' ? 7 : 0);
  s.codexWriteAuditChanges_ = (...args) => { auditoria.push(args); };
  s.agendaInvalidateWindowCache_ = () => {};
  s.agendaInvalidateDateIndexCache_ = () => {};
  s.transporteLabCentralByDestino_ = () => ({ nomeCompleto: 'Lab Exemplo', endereco: '1 Example Drive', cidade: 'Cidade, ST', cep: '12345', telefone: '+1 555 0100', pais: 'USA' });
  s.transporteCourierConfig_ = () => ({ empresa1: 'Courier Exemplo Ltda.', cnpj1: '00.000.000/0001-00' });
  s.transporteReadProjetosDireto_ = () => [{ nomeAbreviado: 'Estudo X', numeroCE: '10/2025' }];
  s.transporteProjetoDisplay_ = (p) => String(p || '').trim();
  s.transporteOcasaNeedsProforma_ = () => true;
  s.ipsEmailLogoUrl_ = () => 'https://logo.example.invalid/x.png';
  s.escHtmlServer_ = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  s.gerarRodapeEmailAgenda_ = (label, u) => '<hr><p>' + label + ': ' + u.getEmail() + '</p>';
  s.transportePdfDestinationFolder_ = () => ({ createFile: (blob) => { const id = 'f' + (Object.keys(arquivosDrive).length + 1); arquivosDrive[id] = blob; return { getId: () => id }; } });
  s.arquivosDrive = arquivosDrive;
  s.lockAtivo = () => ativo;
  s.celulas = celulas; s.enviados = enviados; s.auditoria = auditoria; s.book = book;
  s.statusCelula = () => celulas['7:' + (idx.c1.status + 1)];
  s.definirStatus = (v) => { celulas['7:' + (idx.c1.status + 1)] = v; };
  s.definirStatus('Docs gerados');
  return s;
}

function registro(extra) {
  return Object.assign({
    paciente: 'Maria da Silva', identificacaoParticipante: 'ID-001', protocolo: 'Estudo X', temperatura: 'CONGELADO', dataEnvio: '2026-11-16', dataColeta: '2026-11-16',
    courier: 'OCASA', destino: 'LAB X', awb: 'PK2AAA000001', idAgenda: 'ab12cd34', agendaSlot: '1',
    materiais: [{ ativo: true, material: 'Soro', total: 2, unit: 'mL' }]
  }, extra || {});
}

// Envio já com a Proforma assinada anexada no passo ANVISA (arquivo f-inv no Drive simulado).
function comInvoice(s, extra) {
  s.arquivosDrive['f-inv'] = { tipo: 'application/pdf', bytes: [37, 80, 68, 70] };
  return Object.assign({ invoiceAssinadaId: 'f-inv', invoiceAssinadaNome: 'Proforma_Invoice_assinada_PK2AAA000001.pdf' }, extra || {});
}

function preparar(s, extra) {
  s.transporteEnvioReivindicar_('ab12cd34', '1', ADMIN, { agora: new Date() });
  return s.transporteRegistroGravar_('ab12cd34', '1', registro(comInvoice(s, extra)), { versaoEsperada: 0, usuario: ADMIN, passo: 'anvisa' }).versao;
}

test('lista de autorizados: uma linha por pessoa, e-mail normalizado, sem repetição nem lixo', () => {
  const s = servidor();
  s.autorizados = ['lrmotta@ucs.br\nagregor1@ucs.br', 'LRMOTTA@ucs.br ', 'sem-arroba', '  ', 'outra@ucs.br; terceira@ucs.br'];
  assert.deepEqual(plano(s.transportePeticionamentoAutorizados_()), ['lrmotta@ucs.br', 'agregor1@ucs.br', 'outra@ucs.br', 'terceira@ucs.br']);
});

test('assunto e corpo do e-mail: data e dia da semana do transporte, iniciais, logística e "Solicitado por"', () => {
  const s = servidor();
  assert.equal(s.transportePeticionamentoAssunto_(registro()), '[PETICIONAMENTO] Estudo X - AWB PK2AAA000001 - Envio 16NOV2026');
  const linha = Array(s.AGENDA_CFG.lastCol).fill('');
  const idx = s.AGENDA_CFG.idx;
  linha[idx.visita] = 'V3';
  // Dois transportes no agendamento: só o peticionado (slot 1) aparece no e-mail.
  linha[idx.c1.nome] = 'OCASA'; linha[idx.c1.awb] = 'PK2AAA000001'; linha[idx.c1.material] = 'Soro: 2 tubo(s)';
  linha[idx.c2.nome] = 'OCASA'; linha[idx.c2.awb] = 'PK2BBB999999'; linha[idx.c2.material] = 'Urina: 1 tubo(s)'; linha[idx.c2.temp] = 'AMBIENTE';
  s.gerarHtmlCouriers_ = () => '<div>LOGISTICA</div>';
  const html = s.transportePeticionamentoHtml_(registro(), linha, { sexo: 'Feminino', link: 'https://app.example.invalid/x?a=1&b=2', solicitante: ADMIN });
  assert.match(html, /Peticionamento - Envio de Amostras/);
  assert.match(html, /Data do transporte<\/b><\/td><td[^>]*>16\/nov\.\/2026</, 'mês por extenso: o tradutor do navegador invertia dia e mês');
  assert.match(html, /Dia da Semana<\/b><\/td><td[^>]*>Segunda-feira/, '16/11/2026 é segunda-feira');
  assert.match(html, /Maria da Silva \(M\.S\.\)/);
  assert.match(html, /Sexo<\/b><\/td><td[^>]*>Feminino/);
  assert.match(html, /Número de Identificação<\/b><\/td><td[^>]*>ID-001/);
  assert.match(html, /Visita<\/b><\/td><td[^>]*>V3/);
  assert.match(html, /Transporte<\/b><\/td><td[^>]*>Transporte I</);
  assert.match(html, /Courier<\/b><\/td><td[^>]*>OCASA/);
  assert.match(html, /Destino<\/b><\/td><td[^>]*>LAB X/);
  assert.match(html, /Temperatura<\/b><\/td><td[^>]*>CONGELADO/);
  assert.match(html, /AWB<\/b><\/td><td[^>]*>PK2AAA000001/);
  assert.match(html, /Material<\/b><\/td><td[^>]*>[^<]*Soro/);
  assert.doesNotMatch(html, /LOGISTICA|PK2BBB999999|Urina|AMBIENTE/, 'outros transportes do agendamento não entram');
  assert.match(html, /href="https:\/\/app\.example\.invalid\/x\?a=1&amp;b=2"/);
  assert.match(html, /Solicitado por: admin@example\.invalid/);
  assert.doesNotMatch(html, /Tipo de Evento|Braço/);
});

test('concluir o ANVISA: e-mail aos autorizados com o formulário, depois o status; repetir não reenvia', () => {
  const s = servidor();
  const v = preparar(s);
  const r = plano(s.concluirAnvisaTransporteEnvio('ab12cd34', '1', v));
  assert.equal(r.ok, true);
  assert.deepEqual(r.destinatarios, [ALINE, LUIZ]);
  assert.equal(s.enviados.length, 1);
  const mensagem = s.enviados[0];
  assert.equal(mensagem.to, ALINE + ',' + LUIZ);
  assert.equal(mensagem.subject, '[PETICIONAMENTO] Estudo X - AWB PK2AAA000001 - Envio 16NOV2026');
  assert.equal(mensagem.attachments.length, 2);
  assert.deepEqual([mensagem.attachments[1].nome, mensagem.attachments[1].tipo], ['Proforma_Invoice_assinada_PK2AAA000001.pdf', 'application/pdf']);
  assert.match(mensagem.htmlBody, /formulário da ANVISA e a Proforma Invoice assinada/);
  assert.match(mensagem.attachments[0].nome, /^Peticao_Fiscalizacao_PK2AAA000001\.pdf$/);
  assert.match(mensagem.attachments[0].html, /PETIÇÃO DE FISCALIZAÇÃO E LIBERAÇÃO SANITÁRIA - EXPORTAÇÃO/);
  assert.equal(s.statusCelula(), 'Aguardando peticionamento');
  assert.equal(s.auditoria.length, 1);
  assert.deepEqual(plano(s.auditoria[0][3]), [{ field: 'Transporte 1 - Status', oldValue: 'Docs gerados', newValue: 'Aguardando peticionamento' }]);
  const lido = s.transporteRegistroLer_('ab12cd34', '1');
  assert.deepEqual([lido.registro.gruPronta, lido.passo, !!lido.registro.peticionamentoEnviadoEm, lido.emPreparoPor], [false, 'peticionando', true, '']);
  // Repetição (nova abertura do passo): não reenvia.
  s.transporteEnvioReivindicar_('ab12cd34', '1', ADMIN, { agora: new Date() });
  const repetido = plano(s.concluirAnvisaTransporteEnvio('ab12cd34', '1', lido.versao));
  assert.equal(repetido.ok, true);
  assert.equal(s.enviados.length, 1);
  assert.equal(s.statusCelula(), 'Aguardando peticionamento');
});

test('falha no e-mail: nada muda (status, sem reserva presa), a tela recebe a versão e tentar de novo envia uma vez', () => {
  const s = servidor({ falhaEmail: true });
  const v = preparar(s);
  const falhou = plano(s.concluirAnvisaTransporteEnvio('ab12cd34', '1', v));
  assert.equal(falhou.ok, false);
  assert.match(falhou.erro, /Cota de e-mail excedida/);
  assert.equal(s.statusCelula(), 'Docs gerados');
  assert.deepEqual(s.auditoria, []);
  const lido = s.transporteRegistroLer_('ab12cd34', '1');
  assert.deepEqual([!!lido.registro.peticionamentoEnviadoEm, lido.registro.peticionamentoEnvioIniciadoEm, lido.versao], [false, undefined, falhou.versao]);
  s.CodexExternalEffects_.sendEmail = (m) => s.enviados.push(m);
  assert.equal(plano(s.concluirAnvisaTransporteEnvio('ab12cd34', '1', falhou.versao)).ok, true);
  assert.equal(s.enviados.length, 1);
  assert.equal(s.statusCelula(), 'Aguardando peticionamento');
});

test('duas chamadas simultâneas enviam um só e-mail: a intenção é reservada sob lock e o envio roda fora dele', () => {
  const s = servidor();
  const v = preparar(s);
  let tentativaSimultanea = null;
  let lockNoEnvio = null;
  s.CodexExternalEffects_.sendEmail = (m) => {
    lockNoEnvio = s.lockAtivo();
    s.enviados.push(m);
    // Outra chamada chega enquanto o e-mail está saindo, já com a versão atual do registro.
    const atual = s.transporteRegistroLer_('ab12cd34', '1');
    try { s.concluirAnvisaTransporteEnvio('ab12cd34', '1', atual.versao); } catch (erro) { tentativaSimultanea = erro; }
  };
  assert.equal(plano(s.concluirAnvisaTransporteEnvio('ab12cd34', '1', v)).ok, true);
  assert.equal(lockNoEnvio, false, 'o envio acontece fora do lock');
  assert.equal(tentativaSimultanea && tentativaSimultanea.code, 'PETICIONAMENTO_ENVIO_EM_ANDAMENTO');
  assert.equal(s.enviados.length, 1);
  const lido = s.transporteRegistroLer_('ab12cd34', '1');
  assert.deepEqual([!!lido.registro.peticionamentoEnviadoEm, lido.registro.peticionamentoEnvioIniciadoEm], [true, undefined]);
  // Uma chamada com versão antiga (aba velha) também é recusada e não envia.
  assert.throws(() => s.concluirAnvisaTransporteEnvio('ab12cd34', '1', v), (erro) => erro.code === 'TRANSPORTE_REGISTRO_VERSAO');
  assert.equal(s.enviados.length, 1);
});

test('reserva de envio abandonada (processo interrompido) expira em 5 minutos; antes disso recusa', () => {
  const s = servidor();
  s.transporteEnvioReivindicar_('ab12cd34', '1', ADMIN, { agora: new Date() });
  const recente = new Date().toISOString();
  const velha = new Date(Date.now() - 6 * 60 * 1000).toISOString();
  let v = s.transporteRegistroGravar_('ab12cd34', '1', registro(comInvoice(s, { peticionamentoEnvioIniciadoEm: recente })), { versaoEsperada: 0, usuario: ADMIN }).versao;
  assert.throws(() => s.concluirAnvisaTransporteEnvio('ab12cd34', '1', v), (erro) => erro.code === 'PETICIONAMENTO_ENVIO_EM_ANDAMENTO');
  assert.equal(s.enviados.length, 0);
  v = s.transporteRegistroGravar_('ab12cd34', '1', registro(comInvoice(s, { peticionamentoEnvioIniciadoEm: velha })), { versaoEsperada: v, usuario: ADMIN }).versao;
  assert.equal(plano(s.concluirAnvisaTransporteEnvio('ab12cd34', '1', v)).ok, true);
  assert.equal(s.enviados.length, 1);
});

test('sem a invoice assinada nada sai; anexar no passo ANVISA guarda no Drive e libera o e-mail com ela', () => {
  const s = servidor();
  s.transporteEnvioReivindicar_('ab12cd34', '1', ADMIN, { agora: new Date() });
  let v = s.transporteRegistroGravar_('ab12cd34', '1', registro(), { versaoEsperada: 0, usuario: ADMIN, passo: 'anvisa' }).versao;
  assert.throws(() => s.concluirAnvisaTransporteEnvio('ab12cd34', '1', v), /Anexe a Proforma Invoice assinada e digitalizada antes de concluir/);
  assert.equal(s.enviados.length, 0);
  assert.equal(s.statusCelula(), 'Docs gerados');
  // Recusas do arquivo: tipo, vazio, tamanho e versão antiga. Nada é criado no Drive.
  const pdf = Buffer.from('%PDF-1.4 assinada').toString('base64');
  assert.throws(() => s.anexarInvoiceAssinadaTransporteEnvio('ab12cd34', '1', v, { nome: 'x.docx', tipo: 'application/msword', base64: pdf }), /PDF, JPG ou PNG/);
  assert.throws(() => s.anexarInvoiceAssinadaTransporteEnvio('ab12cd34', '1', v, { nome: 'x.pdf', tipo: 'application/pdf', base64: '' }), /vazio/);
  const grande = Buffer.alloc(10 * 1024 * 1024 + 1).toString('base64');
  assert.throws(() => s.anexarInvoiceAssinadaTransporteEnvio('ab12cd34', '1', v, { nome: 'x.pdf', tipo: 'application/pdf', base64: grande }), /passa de 10 MB/);
  assert.throws(() => s.anexarInvoiceAssinadaTransporteEnvio('ab12cd34', '1', v - 1, { nome: 'x.pdf', tipo: 'application/pdf', base64: pdf }), (e) => e.code === 'TRANSPORTE_REGISTRO_VERSAO');
  s.papel = 'readonly';
  assert.throws(() => s.anexarInvoiceAssinadaTransporteEnvio('ab12cd34', '1', v, { nome: 'x.pdf', tipo: 'application/pdf', base64: pdf }), /somente leitura/);
  s.papel = 'admin';
  assert.deepEqual(Object.keys(s.arquivosDrive), []);
  // Anexa: o arquivo vai à pasta do estudo com nome pela AWB e o registro guarda o vínculo.
  const r = plano(s.anexarInvoiceAssinadaTransporteEnvio('ab12cd34', '1', v, { nome: 'scan.pdf', tipo: 'application/pdf', base64: pdf }));
  assert.deepEqual([r.ok, r.versao, r.arquivo], [true, v + 1, { id: 'f1', nome: 'Proforma_Invoice_assinada_PK2AAA000001.pdf' }]);
  assert.equal(Buffer.from(s.arquivosDrive.f1.bytes).toString(), '%PDF-1.4 assinada');
  const lido = s.transporteRegistroLer_('ab12cd34', '1');
  assert.deepEqual([lido.registro.invoiceAssinadaId, lido.passo], ['f1', 'anvisa']);
  assert.equal(plano(s.concluirAnvisaTransporteEnvio('ab12cd34', '1', r.versao)).ok, true);
  assert.deepEqual(plano(s.enviados[0].attachments.map((a) => a.nome)), ['Peticao_Fiscalizacao_PK2AAA000001.pdf', 'Proforma_Invoice_assinada_PK2AAA000001.pdf']);
  // Depois do e-mail a invoice não é mais trocada pelo app.
  const depois = s.transporteRegistroLer_('ab12cd34', '1');
  assert.throws(() => s.anexarInvoiceAssinadaTransporteEnvio('ab12cd34', '1', depois.versao, { nome: 'x.pdf', tipo: 'application/pdf', base64: pdf }), /já foi enviado/);
});

test('invoice assinada: Commercial Invoice na PINEX, imagem aceita; arquivo sumido do Drive bloqueia o e-mail; envio nacional recusa', () => {
  const s = servidor();
  assert.equal(s.transporteInvoiceNome_({ courier: 'PINEX' }), 'Commercial Invoice');
  assert.equal(s.transporteInvoiceNome_({ courier: 'OCASA' }), 'Proforma Invoice');
  s.transporteEnvioReivindicar_('ab12cd34', '1', ADMIN, { agora: new Date() });
  const v = s.transporteRegistroGravar_('ab12cd34', '1', registro({ invoiceAssinadaId: 'apagado' }), { versaoEsperada: 0, usuario: ADMIN, passo: 'anvisa' }).versao;
  assert.throws(() => s.concluirAnvisaTransporteEnvio('ab12cd34', '1', v), /não foi encontrada no Drive/);
  assert.equal(s.enviados.length, 0);
  const jpg = Buffer.from('jpeg').toString('base64');
  assert.equal(plano(s.anexarInvoiceAssinadaTransporteEnvio('ab12cd34', '1', v, { nome: 'foto.jpg', tipo: 'image/jpeg', base64: jpg })).arquivo.nome, 'Proforma_Invoice_assinada_PK2AAA000001.jpg');
  const s2 = servidor();
  s2.transporteOcasaNeedsProforma_ = () => false;
  s2.transporteEnvioReivindicar_('ab12cd34', '1', ADMIN, { agora: new Date() });
  const v2 = s2.transporteRegistroGravar_('ab12cd34', '1', registro(), { versaoEsperada: 0, usuario: ADMIN }).versao;
  assert.throws(() => s2.anexarInvoiceAssinadaTransporteEnvio('ab12cd34', '1', v2, { nome: 'x.pdf', tipo: 'application/pdf', base64: jpg }), /não é internacional/);
});

test('o e-mail leva o sexo do cadastro do participante e o link do envio no app; sem cadastro, "Não informado"', () => {
  const s = servidor();
  s.ScriptApp = { getService: () => ({ getUrl: () => 'https://app.example.invalid/exec' }) };
  s.agendaParticipantePorReferencia_ = (ref) => (ref.nome === 'Maria da Silva' ? { row: ['a', 'b', 'c', 'Feminino'] } : null);
  s.participanteColumnMap_ = () => ({ sexoNascimento: 3 });
  const v = preparar(s);
  s.concluirAnvisaTransporteEnvio('ab12cd34', '1', v);
  const html = s.enviados[0].htmlBody;
  assert.match(html, /Sexo<\/b><\/td><td[^>]*>Feminino/);
  assert.match(html, /href="https:\/\/app\.example\.invalid\/exec\?pagina=transporte-central&amp;aba=acompanhar"/);
  assert.match(html, />Abrir o Transporte no app \(aba Acompanhar\)<\/a>/);
  // Participante não encontrado ou coluna ausente: nunca inferido.
  assert.equal(s.transportePeticionamentoSexo_(registro({ paciente: 'Outra Pessoa' })), '');
  s.participanteColumnMap_ = () => ({});
  assert.equal(s.transportePeticionamentoSexo_(registro()), '');
  s.agendaParticipantePorReferencia_ = () => { throw new Error('cadastro indisponível'); };
  assert.equal(s.transportePeticionamentoSexo_(registro()), '');
});

test('recusas do ANVISA: bloqueios do formulário, status inadequado, envio nacional e sem autorizados; nada sai', () => {
  const s = servidor();
  const v = preparar(s, { awb: '' });
  assert.throws(() => s.concluirAnvisaTransporteEnvio('ab12cd34', '1', v), /Informe a AWB/);
  const s2 = servidor();
  const v2 = preparar(s2);
  s2.definirStatus('Enviado');
  assert.throws(() => s2.concluirAnvisaTransporteEnvio('ab12cd34', '1', v2), /não permite esta ação/);
  assert.equal(s2.enviados.length, 0, 'o status é conferido antes do e-mail');
  const s3 = servidor();
  s3.autorizados = [];
  const v3 = preparar(s3);
  assert.throws(() => s3.concluirAnvisaTransporteEnvio('ab12cd34', '1', v3), /Cadastre os autorizados/);
  const s4 = servidor();
  s4.transporteOcasaNeedsProforma_ = () => false;
  const v4 = preparar(s4);
  assert.throws(() => s4.concluirAnvisaTransporteEnvio('ab12cd34', '1', v4), /não é internacional/);
  assert.equal(s4.enviados.length + s3.enviados.length + s2.enviados.length, 0);
});

test('"GRU e extrato prontos": só autorizado pela lista; devolve o status e marca a tarefa de anexar e enviar', () => {
  const s = servidor();
  const v = preparar(s);
  s.concluirAnvisaTransporteEnvio('ab12cd34', '1', v);
  // Admin que não está na lista não usa a ação; usuário comum fora da lista também não.
  s.usuario = ADMIN;
  assert.throws(() => s.marcarGruExtratoProntosTransporte('ab12cd34', '1'), /não está autorizado a peticionar/);
  s.usuario = 'estranho@example.invalid';
  assert.throws(() => s.marcarGruExtratoProntosTransporte('ab12cd34', '1'), /não está autorizado a peticionar/);
  assert.equal(s.statusCelula(), 'Aguardando peticionamento');
  // Somente leitura não usa a ação, mesmo estando na lista.
  s.papel = 'readonly';
  s.usuario = ALINE;
  assert.throws(() => s.marcarGruExtratoProntosTransporte('ab12cd34', '1'), /somente leitura/);
  s.papel = 'user';
  // Quem está na lista usa (admin ou user); o e-mail é comparado normalizado.
  s.usuario = 'ALINE@Example.Invalid';
  const r = plano(s.marcarGruExtratoProntosTransporte('ab12cd34', '1'));
  assert.equal(r.ok, true);
  assert.equal(s.statusCelula(), 'Docs gerados');
  const lido = s.transporteRegistroLer_('ab12cd34', '1');
  assert.deepEqual([lido.registro.gruPronta, lido.registro.gruProntaPor, lido.passo], [true, ALINE, 'enviar']);
  assert.equal(s.auditoria.length, 2);
  assert.match(s.auditoria[1][4], /GRU e extrato prontos, marcado por aline@example\.invalid/);
  // Quem preparou (quem enviou o formulário ANVISA) recebe o aviso para anexar e enviar, sem anexos.
  assert.equal(r.avisado, ADMIN);
  assert.equal(s.enviados.length, 2);
  const aviso = s.enviados[1];
  assert.equal(aviso.to, ADMIN);
  assert.equal(aviso.subject, '[GRU PRONTA] Estudo X - AWB PK2AAA000001 - Envio 16NOV2026');
  assert.match(aviso.htmlBody, /Data do transporte<\/b><\/td><td[^>]*>16\/nov\.\/2026</);
  assert.equal(aviso.attachments, undefined);
  assert.match(aviso.htmlBody, /Transp\. Amostras[\s\S]*Para fazer[\s\S]*Continuar/);
  assert.match(aviso.htmlBody, /M\.S\./);
  assert.doesNotMatch(aviso.htmlBody, /Maria da Silva/, 'o aviso leva só as iniciais');
  assert.match(aviso.htmlBody, /Marcado por: aline@example\.invalid/);
  // Repetir não vale: o envio já não aguarda peticionamento.
  assert.throws(() => s.marcarGruExtratoProntosTransporte('ab12cd34', '1'), /não permite esta ação/);
  // Reabrir o envio mostra só o que falta: anexar e enviar.
  s.usuario = ADMIN;
  assert.deepEqual(plano(s.transporteEnvioPassos_(lido.registro)), ['enviar']);
});

test('"GRU e extrato prontos": falha ao gravar o registro ou ao trocar o status não deixa Agenda e registro divergentes', () => {
  const s = servidor();
  const v = preparar(s);
  s.concluirAnvisaTransporteEnvio('ab12cd34', '1', v);
  const antes = s.transporteRegistroLer_('ab12cd34', '1');
  // (a) Outra pessoa com o preparo ativo: o registro recusa e a Agenda nem é tocada.
  s.transporteEnvioReivindicar_('ab12cd34', '1', 'outra@example.invalid', { agora: new Date() });
  s.usuario = ALINE;
  assert.throws(() => s.marcarGruExtratoProntosTransporte('ab12cd34', '1'), (erro) => erro.code === 'TRANSPORTE_REGISTRO_EM_PREPARO');
  assert.equal(s.statusCelula(), 'Aguardando peticionamento');
  assert.equal(s.transporteRegistroLer_('ab12cd34', '1').registro.gruPronta, false);
  s.transporteEnvioLiberar_('ab12cd34', '1', 'outra@example.invalid');
  // (b) A troca de status falha depois de gravar o registro: o registro volta ao que era.
  const original = s.transportePeticionamentoDefinirStatusAgenda_;
  s.transportePeticionamentoDefinirStatusAgenda_ = () => { throw new Error('Agenda indisponível'); };
  assert.throws(() => s.marcarGruExtratoProntosTransporte('ab12cd34', '1'), /Agenda indisponível/);
  const depois = s.transporteRegistroLer_('ab12cd34', '1');
  assert.deepEqual([s.statusCelula(), depois.registro.gruPronta, depois.registro.gruProntaPor, depois.passo], ['Aguardando peticionamento', false, undefined, antes.passo]);
  // O botão funciona de novo e tudo fica coerente.
  s.transportePeticionamentoDefinirStatusAgenda_ = original;
  assert.equal(plano(s.marcarGruExtratoProntosTransporte('ab12cd34', '1')).ok, true);
  const fim = s.transporteRegistroLer_('ab12cd34', '1');
  assert.deepEqual([s.statusCelula(), fim.registro.gruPronta], ['Docs gerados', true]);
});

test('"GRU e extrato prontos": falha no aviso não desfaz a marcação; quem preparou e marcou não recebe aviso', () => {
  const s = servidor();
  const v = preparar(s);
  s.concluirAnvisaTransporteEnvio('ab12cd34', '1', v);
  s.usuario = ALINE;
  s.CodexExternalEffects_.sendEmail = () => { throw new Error('Cota de e-mail excedida'); };
  const r = plano(s.marcarGruExtratoProntosTransporte('ab12cd34', '1'));
  assert.equal(r.ok, true);
  assert.equal(r.avisado, '');
  assert.match(r.aviso, /e-mail de aviso a admin@example\.invalid não saiu/);
  assert.deepEqual([s.statusCelula(), s.transporteRegistroLer_('ab12cd34', '1').registro.gruPronta], ['Docs gerados', true]);

  // Quem enviou o formulário é a mesma pessoa que marca: nada a avisar.
  const s2 = servidor();
  s2.usuario = ALINE;
  s2.transporteEnvioReivindicar_('ab12cd34', '1', ALINE, { agora: new Date() });
  const v2 = s2.transporteRegistroGravar_('ab12cd34', '1', registro(comInvoice(s2)), { versaoEsperada: 0, usuario: ALINE, passo: 'anvisa' }).versao;
  s2.concluirAnvisaTransporteEnvio('ab12cd34', '1', v2);
  const r2 = plano(s2.marcarGruExtratoProntosTransporte('ab12cd34', '1'));
  assert.deepEqual([r2.ok, r2.avisado, r2.aviso, s2.enviados.length], [true, '', '', 1]);
});

// 02/12: o aviso de GRU pronta passa a sair no espaço do Google Chat (webhook); o e-mail [GRU PRONTA] fica de reserva.
test('"GRU e extrato prontos": com webhook, avisa no Chat e não manda e-mail; Chat com falha cai no e-mail', () => {
  const WEBHOOK = 'https://chat.googleapis.com/v1/spaces/ESPACO/messages?key=k&token=t';
  const chat = (s, falha) => {
    const postados = [];
    s.transportePeticionamentoChatWebhook_ = () => WEBHOOK;
    s.CodexExternalEffects_.postChat = (url, mensagem) => { if (falha) throw new Error('Google Chat respondeu HTTP 403.'); postados.push({ url, mensagem }); };
    return postados;
  };
  // (a) Chat funcionando: uma mensagem no espaço, nenhum e-mail além do de peticionamento.
  const s = servidor();
  const v = preparar(s);
  s.concluirAnvisaTransporteEnvio('ab12cd34', '1', v);
  const postados = chat(s);
  s.usuario = ALINE;
  const r = plano(s.marcarGruExtratoProntosTransporte('ab12cd34', '1'));
  assert.deepEqual([r.ok, r.chat, r.avisado, r.aviso, s.enviados.length, postados.length], [true, true, '', '', 1, 1]);
  assert.equal(postados[0].url, WEBHOOK);
  const texto = postados[0].mensagem.text;
  assert.match(texto, /GRU e extrato prontos/);
  assert.match(texto, /\*Envio:\* 16NOV2026 · \*Protocolo:\* Estudo X · \*Participante:\* M\.S\./);
  assert.match(texto, /\*AWB:\* PK2AAA000001/);
  assert.match(texto, /Marcado por aline@example\.invalid · preparado por admin@example\.invalid/);
  assert.match(texto, /Transp\. Amostras → Para fazer[\s\S]*Continuar/);
  assert.doesNotMatch(texto, /Maria da Silva/, 'o aviso leva só as iniciais');
  assert.doesNotMatch(texto, /<users\//, 'sem menção');

  // (b) Chat com falha: o e-mail a quem preparou sai como reserva.
  const s2 = servidor();
  s2.concluirAnvisaTransporteEnvio('ab12cd34', '1', preparar(s2));
  chat(s2, true);
  s2.usuario = ALINE;
  const r2 = plano(s2.marcarGruExtratoProntosTransporte('ab12cd34', '1'));
  assert.deepEqual([r2.ok, r2.chat, r2.avisado, r2.aviso], [true, false, ADMIN, '']);
  assert.match(s2.enviados[1].subject, /^\[GRU PRONTA\]/);

  // (c) Quem preparou é quem marca: o Chat recebe mesmo assim (registro do espaço).
  const s3 = servidor();
  s3.usuario = ALINE;
  s3.transporteEnvioReivindicar_('ab12cd34', '1', ALINE, { agora: new Date() });
  const v3 = s3.transporteRegistroGravar_('ab12cd34', '1', registro(comInvoice(s3)), { versaoEsperada: 0, usuario: ALINE, passo: 'anvisa' }).versao;
  s3.concluirAnvisaTransporteEnvio('ab12cd34', '1', v3);
  const postados3 = chat(s3);
  assert.equal(plano(s3.marcarGruExtratoProntosTransporte('ab12cd34', '1')).chat, true);
  assert.equal(postados3.length, 1);

  // (d) Mesma pessoa e Chat com falha: sem e-mail possível, a tela recebe o aviso.
  const s4 = servidor();
  s4.usuario = ALINE;
  s4.transporteEnvioReivindicar_('ab12cd34', '1', ALINE, { agora: new Date() });
  const v4 = s4.transporteRegistroGravar_('ab12cd34', '1', registro(comInvoice(s4)), { versaoEsperada: 0, usuario: ALINE, passo: 'anvisa' }).versao;
  s4.concluirAnvisaTransporteEnvio('ab12cd34', '1', v4);
  chat(s4, true);
  const r4 = plano(s4.marcarGruExtratoProntosTransporte('ab12cd34', '1'));
  assert.deepEqual([r4.ok, r4.chat, r4.avisado], [true, false, '']);
  assert.match(r4.aviso, /aviso no Chat não saiu/);
  assert.equal(s4.statusCelula(), 'Docs gerados');
});

test('webhook do Chat: só URL do Google Chat na propriedade do script; valores sem sinais de link ou menção', () => {
  const s = servidor();
  const prop = (valor) => { s.PropertiesService = { getScriptProperties: () => ({ getProperty: (k) => (k === 'TRANSPORTE_GRU_CHAT_WEBHOOK_URL' ? valor : null) }) }; return s.transportePeticionamentoChatWebhook_(); };
  assert.equal(prop(' https://chat.googleapis.com/v1/spaces/AAA/messages?key=k&token=t '), 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=k&token=t');
  assert.equal(prop('https://exemplo.invalid/webhook'), '');
  assert.equal(prop(''), '');
  assert.equal(prop(null), '');
  assert.equal(s.transportePeticionamentoChatValor_('<users/all> A|B *x*'), 'users/all A B x');
  assert.equal(s.transportePeticionamentoChatValor_(''), '-');
});

test('"GRU e extrato prontos" exige que o peticionamento tenha sido disparado e revalida a lista no lock', () => {
  const s = servidor();
  preparar(s);
  s.usuario = ALINE;
  assert.throws(() => s.marcarGruExtratoProntosTransporte('ab12cd34', '1'), /não está aguardando peticionamento/);
  assert.throws(() => s.marcarGruExtratoProntosTransporte('zzzz9999', '1'), /não está aguardando peticionamento/);
});

test('lista dos autorizados: só quem está na lista, só o necessário e participante por iniciais', () => {
  const s = servidor();
  const i = s.AGENDA_CFG.idx;
  const linha = Array(s.AGENDA_CFG.lastCol).fill('');
  linha[i.id] = 'ab12cd34'; linha[i.data] = '16/11/2026'; linha[i.projeto] = 'Estudo X'; linha[i.participante] = 'Maria da Silva'; linha[i.status] = 'Agendado';
  linha[i.c1.nome] = 'OCASA'; linha[i.c1.status] = 'Aguardando peticionamento'; linha[i.c1.awb] = 'PK2AAA000001'; linha[i.c1.destino] = 'LAB X';
  const outra = linha.slice(); outra[i.id] = 'zz'; outra[i.c1.status] = 'Docs gerados';
  s.getDashboardAgendaSheetForRead_ = () => ({});
  s.getDashboardAgendaDisplayRows_ = () => [linha, outra];
  s.usuario = ADMIN;
  assert.throws(() => s.getTransportePeticionamentos(), /não está autorizado a peticionar/);
  s.usuario = ALINE;
  const r = plano(s.getTransportePeticionamentos());
  assert.deepEqual(r.itens.map((x) => [x.agendaId, x.slotRotulo, x.participante, x.awb, x.projeto]), [['ab12cd34', 'Transporte I', 'M.S.', 'PK2AAA000001', 'Estudo X']]);
});

test('Transporte (piloto): com a GRU pronta a tarefa pede anexar e enviar; sem ela, o envio nacional segue como antes', () => {
  const s = servidor();
  const i = s.AGENDA_CFG.idx;
  const linha = Array(s.AGENDA_CFG.lastCol).fill('');
  class Hoje extends Date { constructor(...a) { super(...(a.length ? a : [2026, 10, 9, 12])); } }
  linha[i.id] = 'ab12cd34'; linha[i.data] = '12/11/2026'; linha[i.hora] = '09:00'; linha[i.status] = 'Agendado'; linha[i.participante] = 'Pessoa'; linha[i.projeto] = 'Estudo X'; linha[i.visita] = 'V1';
  linha[i.c1.nome] = 'OCASA'; linha[i.c1.status] = 'Docs gerados'; linha[i.c1.awb] = 'PK2AAA000001'; linha[i.c1.temp] = 'CONGELADO'; linha[i.c1.destino] = 'LAB X';
  const hoje = new Date(2026, 10, 9, 12);
  const construir = (preparos) => plano(s.transporteTarefasConstruir_({ hoje, agora: hoje, feriados: {}, linhas: [linha], operacoes: [], preparos, nomes: {} }));
  assert.deepEqual(construir({}).tarefas.map((t) => t.titulo), ['Enviar o pedido de coleta à courier']);
  assert.deepEqual(construir({ 'ab12cd34|1': { passo: 'enviar', versao: 5, emPreparoPor: '', emPreparoDesde: '', fasePinex: '', gruPronta: true } }).tarefas.map((t) => t.titulo),
    ['Anexar a GRU e o extrato e enviar à courier']);
  void Hoje;
});

test('status da Agenda falha depois do e-mail: a tela recebe a versão, repetir acerta o status sem reenviar', () => {
  const s = servidor();
  const v = preparar(s);
  const original = s.transportePeticionamentoDefinirStatusAgenda_;
  s.transportePeticionamentoDefinirStatusAgenda_ = () => { throw new Error('Outra operação está gravando no sistema.'); };
  const falhou = plano(s.concluirAnvisaTransporteEnvio('ab12cd34', '1', v));
  assert.equal(falhou.ok, false);
  assert.match(falhou.erro, /e-mail de peticionamento foi enviado[\s\S]*não será reenviado/);
  assert.equal(s.enviados.length, 1);
  assert.equal(s.statusCelula(), 'Docs gerados');
  const lido = s.transporteRegistroLer_('ab12cd34', '1');
  assert.deepEqual([lido.passo, lido.versao, lido.emPreparoPor], ['peticionando', falhou.versao, ADMIN], 'o preparo continua com quem está na tela');
  // Antes da GRU não há passo de envio: reabrir cai no ANVISA, e "Pronto, enviei" é recusado no servidor.
  assert.deepEqual(plano(s.transporteEnvioPassos_(lido.registro)), ['anvisa']);
  assert.throws(() => s.concluirEnvioTransporte('ab12cd34', '1', lido.versao), /ainda não está no passo de envio/);
  s.transportePeticionamentoDefinirStatusAgenda_ = original;
  const repetido = plano(s.concluirAnvisaTransporteEnvio('ab12cd34', '1', falhou.versao));
  assert.equal(repetido.ok, true);
  assert.equal(s.enviados.length, 1);
  assert.equal(s.statusCelula(), 'Aguardando peticionamento');
  s.usuario = ALINE;
  assert.equal(plano(s.marcarGruExtratoProntosTransporte('ab12cd34', '1')).ok, true);
});

// 03/12: a marcação levou 8,8 s e 13,5 s em produção. Ela lê só a linha do envio (a aba guarda o JSON de todos),
// só a célula do status na Agenda e registra as etapas no log.
test('"GRU e extrato prontos": lê só a linha do envio e a célula do status, e mede as etapas', () => {
  const s = servidor();
  s.concluirAnvisaTransporteEnvio('ab12cd34', '1', preparar(s));
  // Outros envios na aba: a leitura pontual não pode trazê-los.
  const aba = s.book.getSheetByName('Transporte_Registros');
  for (let n = 0; n < 5; n++) aba.rows.push(['outro' + n + '|1', 'outro' + n, '1', '{"x":1}', 'enviar', 1, '', '', '', '']);
  const leiturasAba = [];
  const getRangeAba = aba.getRange.bind(aba);
  aba.getRange = (linha, coluna, n, w) => { leiturasAba.push([linha, coluna, n || 1, w || 1]); return getRangeAba(linha, coluna, n, w); };
  const larguraAgenda = [];
  const agendaOriginal = s.getAgendaSheet_;
  s.getAgendaSheet_ = () => { const sh = agendaOriginal(); const gr = sh.getRange; return { getRange: (l, c, n, w) => { larguraAgenda.push(w || 1); return gr(l, c, n, w); } }; };
  const etapas = [];
  s.codexLogPerformance_ = (operacao, etapa) => { if (operacao === 'marcarGruExtratoProntosTransporte') etapas.push(etapa); };
  s.usuario = ALINE;
  assert.equal(plano(s.marcarGruExtratoProntosTransporte('ab12cd34', '1')).ok, true);
  const leiturasMarcacao = leiturasAba.slice();
  assert.deepEqual([s.statusCelula(), s.transporteRegistroLer_('ab12cd34', '1').registro.gruPronta], ['Docs gerados', true]);
  assert.ok(leiturasMarcacao.length > 0);
  assert.ok(leiturasMarcacao.every(([, coluna, n, w]) => n === 1 || (coluna === 1 && w === 1)), 'nenhuma leitura de várias linhas além da coluna das chaves: ' + JSON.stringify(leiturasMarcacao));
  assert.ok(larguraAgenda.every((w) => w === 1), 'só células da Agenda, nunca a linha inteira');
  assert.deepEqual(etapas, ['acesso', 'document_lock', 'registro_leitura', 'status_conferido', 'registro_gravado', 'status_agenda_auditoria', 'aviso_email']);
});

// 04/12: o dono do preparo é conferido na linha já lida (sem reler a aba); outra pessoa com preparo ativo continua recusada.
test('ANVISA e invoice: preparo de outra pessoa recusa sem nada sair; o dono não relê a aba para conferir', () => {
  const s = servidor();
  const v = preparar(s);
  s.transporteEnvioLiberar_('ab12cd34', '1', ADMIN);
  assert.equal(s.transporteEnvioReivindicar_('ab12cd34', '1', LUIZ).ok, true);
  assert.throws(() => s.concluirAnvisaTransporteEnvio('ab12cd34', '1', v), (erro) => erro.code === 'TRANSPORTE_REGISTRO_EM_PREPARO');
  assert.throws(() => s.anexarInvoiceAssinadaTransporteEnvio('ab12cd34', '1', v, { tipo: 'application/pdf', base64: 'JVBERg==' }),
    (erro) => erro.code === 'TRANSPORTE_REGISTRO_EM_PREPARO');
  assert.equal(s.enviados.length, 0);
  // Dono ativo: a conferência não faz leituras próprias da aba (só a leitura do registro e as da gravação).
  const s2 = servidor();
  const v2 = preparar(s2);
  const aba = s2.book.getSheetByName('Transporte_Registros');
  const getRangeAba = aba.getRange.bind(aba);
  const etapa = { atual: '', leituras: {} };
  s2.codexLogPerformance_ = (operacao, nome) => { if (operacao === 'concluirAnvisaTransporteEnvio') etapa.atual = nome; };
  aba.getRange = (...args) => { etapa.leituras[etapa.atual] = (etapa.leituras[etapa.atual] || 0) + 1; return getRangeAba(...args); };
  assert.equal(plano(s2.concluirAnvisaTransporteEnvio('ab12cd34', '1', v2)).ok, true);
  assert.equal(etapa.leituras.registro_leitura || 0, 0, 'entre a leitura do registro e a conferência do dono: ' + JSON.stringify(etapa.leituras));
});

// 04/12: sem a memória da execução, o LabCentral do formulário vinha de getLabCentral(), que refaz a autorização e relê Users.
test('ANVISA e prévia do formulário leem os cadastros com a memória da execução, descartada ao sair', () => {
  const s = servidor();
  const v = preparar(s);
  const labOriginal = s.transporteLabCentralByDestino_;
  const comMemo = [];
  s.transporteLabCentralByDestino_ = (destino) => { comMemo.push(s.TRANSPORTE_ABERTURA_MEMO_ !== null); return labOriginal(destino); };
  assert.equal(plano(s.getTransporteFormularioAnvisa('ab12cd34', '1')).ok, true);
  assert.equal(s.TRANSPORTE_ABERTURA_MEMO_, null);
  assert.equal(plano(s.concluirAnvisaTransporteEnvio('ab12cd34', '1', v)).ok, true);
  assert.equal(s.TRANSPORTE_ABERTURA_MEMO_, null);
  // Falha no meio também descarta a memória.
  s.transporteLabCentralByDestino_ = () => { throw new Error('cadastro indisponível'); };
  assert.throws(() => s.getTransporteFormularioAnvisa('ab12cd34', '1'), /cadastro indisponível/);
  assert.equal(s.TRANSPORTE_ABERTURA_MEMO_, null);
  assert.ok(comMemo.length >= 2 && comMemo.every(Boolean), JSON.stringify(comMemo));
});

// 04/12: troca de status não muda a coluna Data. Invalidar o índice de datas lia todas as ScriptProperties sob lock.
test('troca de status do transporte invalida só a janela da Agenda, não o índice de datas', () => {
  const s = servidor();
  const v = preparar(s);
  const chamadas = { datas: 0, janela: 0 };
  s.agendaInvalidateDateIndexCache_ = () => { chamadas.datas++; };
  s.agendaInvalidateWindowCache_ = () => { chamadas.janela++; };
  assert.equal(plano(s.concluirAnvisaTransporteEnvio('ab12cd34', '1', v)).ok, true);
  assert.equal(s.statusCelula(), 'Aguardando peticionamento');
  assert.deepEqual(chamadas, { datas: 0, janela: 1 });
  const fonte = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'TransporteCodexConfig.gs'), 'utf8');
  for (const nome of ['transporteMarcarDocsGeradosAgenda_', 'transporteMarcarDocsGeradosBackup2_']) {
    const inicio = fonte.indexOf('function ' + nome + '(');
    const corpo = fonte.slice(inicio, fonte.indexOf('\nfunction ', inicio + 10));
    assert.ok(inicio >= 0 && /agendaInvalidateWindowCache_\(\)/.test(corpo) && !/agendaInvalidateDateIndexCache_/.test(corpo), nome);
  }
});

// 03/12: concluir o ANVISA levou 29,3 s em produção, sem telemetria. As etapas vão ao log para achar o gargalo.
test('OCASA: a guia guardada segue no e-mail; sem ela, ou de outra AWB, o e-mail sai e avisa', () => {
  const casos = [
    [{ guiaArquivoId: 'f-guia', guiaArquivoNome: 'Guia_OCASA_PK2AAA000001.pdf' }, true],
    [{ guiaArquivoId: 'f-guia', guiaArquivoNome: 'Guia_OCASA_PK2BBB000002.pdf' }, false],
    [{ guiaArquivoId: 'apagado', guiaArquivoNome: 'Guia_OCASA_PK2AAA000001.pdf' }, false],
    [{}, false]
  ];
  casos.forEach(([extra, vai]) => {
    const s = servidor();
    s.arquivosDrive['f-guia'] = { tipo: 'application/pdf', bytes: [37, 80, 68, 70] };
    assert.equal(plano(s.concluirAnvisaTransporteEnvio('ab12cd34', '1', preparar(s, extra))).ok, true);
    const { attachments, htmlBody } = s.enviados[0];
    assert.deepEqual(plano(attachments.map((a) => a.nome)).slice(2), vai ? ['Guia_OCASA_PK2AAA000001.pdf'] : []);
    if (vai) assert.match(htmlBody, /formulário da ANVISA, a Proforma Invoice assinada e a guia \(AWB\) da OCASA\./);
    assert.equal(/não está anexada/.test(htmlBody), !vai);
  });
});

test('concluir o ANVISA registra as etapas no log, na ordem', () => {
  const s = servidor();
  const v = preparar(s);
  const etapas = [];
  s.codexLogPerformance_ = (operacao, etapa) => { if (operacao === 'concluirAnvisaTransporteEnvio') etapas.push(etapa); };
  s.transportePeticionamentoSexo_ = () => 'Feminino';
  s.transportePeticionamentoLink_ = () => 'https://app.example.invalid/';
  assert.equal(plano(s.concluirAnvisaTransporteEnvio('ab12cd34', '1', v)).ok, true);
  assert.deepEqual(etapas, ['acesso', 'registro_leitura', 'dono_conferido', 'formulario', 'autorizados', 'status_conferido', 'invoice_drive',
    'linha_agenda', 'pdf', 'guia_drive', 'sexo_participante', 'email_html', 'reserva_lock', 'email_envio', 'registro_gravado', 'status_agenda_auditoria', 'preparo_liberado']);
});
