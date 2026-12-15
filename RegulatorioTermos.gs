// Termos de Confidencialidade e Sigilo (Regulatório, 15/12/2026).
// Um PDF por pessoa e projeto, gerado aqui (texto e layout no código), guardado na pasta central do Drive e enviado
// num e-mail individual, direto, pela conta de quem clica (o app roda como USER_ACCESSING). O assinado volta por
// "Buscar respostas" (só a caixa de quem clica) ou por "Enviar assinado"; aceita Gov.br ou certificado digital.
// Sem monitor, sem reenvio automático: a tela mostra "pendente há X dias". Regras: docs/REGULATORIO.md.

var REG_TERMOS_PASTA_PROP_ = 'REGULATORIO_TERMOS_PASTA_ID';
// Versão do texto: muda quando o modelo mudar, e cada termo guarda a versão com que foi gerado.
var REG_TERMOS_MODELO_ = '2026-12';
var REG_TERMOS_PAPEIS_ = ['equipe', 'responsavel'];
var REG_TERMOS_MAX_ENVIO_ = 25;
var REG_TERMOS_MAX_BUSCA_ = 40;
var REG_TERMOS_ASSINADO_MAX_BYTES_ = 10 * 1024 * 1024;
var REG_TERMOS_ASSUNTO_ = 'Termo de Confidencialidade e Sigilo';

// ── Pessoa no termo ──────────────────────────────────────────

// Título digitado junto do nome no cadastro ("Dra. Ana") sai do nome: o termo põe o seu, pelo gênero.
function regTermoNomeLimpo_(nome) {
  return regTexto_(nome).replace(/^(?:(?:dr|dra|dr\(a\)|prof|profa|msc|me|ma)\.?\s+)+/i, '').replace(/\s+/g, ' ').trim();
}

// Médico: sempre Dr./Dra. Equipe e outros: Doutorado → Dr./Dra.; Mestrado → MSc.; demais sem prefixo. "Não informado" → Dr(a).
function regTermoTratamento_(pessoa) {
  var dr = pessoa.genero === 'Feminino' ? 'Dra.' : (pessoa.genero === 'Masculino' ? 'Dr.' : 'Dr(a).');
  if (pessoa.categoria === 'medico' || pessoa.titulacao === 'Doutorado') return dr;
  return pessoa.titulacao === 'Mestrado' ? 'MSc.' : '';
}

function regTermoFuncao_(genero, papel) {
  var base = genero === 'Feminino' ? 'Pesquisadora' : (genero === 'Masculino' ? 'Pesquisador' : 'Pesquisador(a)');
  return papel === 'responsavel' ? base + ' Responsável' : base;
}

// O que falta no cadastro para gerar o termo; vazio quando está completo.
function regTermoFalta_(prof) {
  var falta = [];
  if (!prof.email) falta.push('e-mail');
  if (CODEX_GENEROS_.indexOf(prof.genero) < 0) falta.push('gênero');
  if (prof.categoria !== 'medico' && CODEX_TITULACOES_.indexOf(prof.titulacao) < 0) falta.push('titulação');
  return falta;
}

// prof: linha de regEquipeCalculada_ (gênero e titulação já resolvidos de Usuários, de "🩺 Médicos" ou do registro).
function regTermoPessoa_(prof, papel) {
  var falta = regTermoFalta_(prof);
  if (falta.length) throw new Error(prof.nome + ': complete ' + falta.join(', ') + ' no cadastro antes de gerar o termo.');
  var nome = regTermoNomeLimpo_(prof.nome);
  var tratamento = regTermoTratamento_(prof);
  return { nome: nome, email: prof.email, assinatura: (tratamento ? tratamento + ' ' : '') + nome, funcao: regTermoFuncao_(prof.genero, papel) };
}

// Código no assunto do e-mail: [TS-<projeto>-<4 do ID>]. A busca das respostas usa só ele.
function regTermoCodigo_(projeto, id) {
  var base = String(projeto.codigo || projeto.nome || 'PROJ').normalize('NFD').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 16) || 'PROJ';
  return 'TS-' + base + '-' + String(id).replace(/[^A-Za-z0-9]/g, '').slice(-4).toUpperCase();
}

function regTermoTitulo_(projeto) {
  return String(projeto.titulo || projeto.nome || '').replace(/\s*[\r\n]+\s*/g, ' – ').trim();
}

// ── Documento ────────────────────────────────────────────────

var REG_TERMOS_ITENS_ = [
  'Que o acesso aos dados registrados em prontuário de pacientes ou em bases de dados para fins da pesquisa científica será feito somente após aprovação do projeto de pesquisa pelo Comitê de Ética;',
  'Que o acesso aos dados será supervisionado por pessoas que estejam plenamente informadas sobre as exigências de confiabilidade;',
  'Meu compromisso com a privacidade e a confidencialidade dos dados utilizados preservando integralmente o anonimato e a imagem do participante;',
  'Não utilizar as informações em prejuízo das pessoas e/ou das comunidades, inclusive em termos de autoestima, de prestígio e/ou econômico-financeiro;',
  'Que o pesquisador responsável estabeleceu salvaguardar e assegurar as confidencialidades dos dados de pesquisa;',
  'Que os dados obtidos na pesquisa serão usados exclusivamente para finalidade prevista no protocolo;',
  'Meu compromisso em agir em conformidade com a Lei nº 14.874/2024, o Decreto nº 12.651/2025 e demais normativas que regulamentam as pesquisas com seres humanos no Brasil, bem como com a Lei nº 13.709/2018 (Lei Geral de Proteção de Dados Pessoais – LGPD);'
];

// termo: { nome, assinatura, funcao, papel }; data: ISO da geração.
function regTermoHtml_(termo, projeto, data, logoSrc) {
  var e = codexEscapeHtml_;
  var vinculo = termo.papel === 'responsavel' ? 'responsável pelo projeto de pesquisa intitulado' : 'farei parte da equipe do projeto de pesquisa intitulado';
  var itens = REG_TERMOS_ITENS_.map(function(texto, i) {
    return '<tr><td class="l">' + 'abcdefg'.charAt(i) + ')</td><td class="j">' + e(texto) + '</td></tr>';
  }).join('');
  return '<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4;margin:12mm 22mm 10mm}' +
    'body{font-family:Arial,sans-serif;font-size:10.5pt;line-height:1.4;color:#000;margin:0;padding:0 0 22mm}p{margin:0 0 11pt;text-align:justify}' +
    '.logo{text-align:center;margin-bottom:34pt}.logo img{height:56pt}h1{font-size:11pt;text-align:center;margin:0 0 26pt}' +
    'table{width:100%;border-collapse:collapse}td{vertical-align:top;padding:0 0 11pt}.l{width:30pt}.j{text-align:justify}' +
    '.ass{margin-top:56pt;line-height:1.3;page-break-inside:avoid}' +
    '.rodape{position:fixed;left:0;right:0;bottom:0;text-align:center;font-size:6.5pt;line-height:1.25;color:#333}.rodape b{font-size:7pt}</style></head><body>' +
    (logoSrc ? '<div class="logo"><img src="' + e(logoSrc) + '"></div>' : '') +
    '<h1>TERMO DE CONFIDENCIALIDADE E SIGILO</h1>' +
    '<p>Eu, <b>' + e(termo.nome.toLocaleUpperCase('pt-BR')) + '</b>, ' + vinculo + ' <b>“' + e(regTermoTitulo_(projeto)) + '”</b>, na Fundação Universidade de Caxias do Sul, declaro cumprir com todas as implicações abaixo:</p>' +
    '<p>Declaro:</p><table>' + itens + '</table>' +
    '<p>Caxias do Sul, ' + e(regDataExtenso_(data)) + '.</p>' +
    '<div class="ass"><b>' + e(termo.assinatura) + '</b><br>' + e(termo.funcao) + '<br>Instituto de Pesquisas em Saúde - IPS<br>Fundação Universidade de Caxias do Sul - FUCS</div>' +
    '<div class="rodape"><b>CAMPUS SEDE</b><br>' + REG_RODAPE_.map(e).join('<br>') + '</div></body></html>';
}

// Nome de arquivo para anexar na Plataforma Brasil: só letras sem acento, números e underline; espaço, hífen, ponto e
// outros símbolos viram um único "_". O ponto fica só na extensão.
function regTermoArquivoBase_(texto) {
  return String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

// Ex.: ALF_001_IPS_TERMO_CONFIDENCIALIDADE_SIGILO_Carla_Teste_assinado.pdf
function regTermoArquivoNome_(projeto, termo, assinado) {
  return regTermoArquivoBase_([projeto.codigo || projeto.nome, 'IPS_TERMO_CONFIDENCIALIDADE_SIGILO', termo.nome, assinado ? 'assinado' : ''].join('_')) + '.pdf';
}

// ── E-mail ───────────────────────────────────────────────────

function regTermoAssunto_(projeto, codigo) {
  return REG_TERMOS_ASSUNTO_ + ' – ' + projeto.nome + ' [' + codigo + ']';
}

// Parágrafos do e-mail, sem saudação final: o texto simples fecha com o nome; o HTML, com a assinatura do Gmail.
function regTermoEmailParagrafos_(termo, projeto) {
  return [
    'Olá, ' + termo.nome.split(' ')[0] + '.',
    'Segue em anexo o seu Termo de Confidencialidade e Sigilo do projeto ' + projeto.nome + ' (' + regTermoTitulo_(projeto) + ').',
    'Para assinar pelo Gov.br:\n1. Acesse https://assinador.iti.br e entre com a sua conta Gov.br (nível prata ou ouro).\n' +
      '2. Envie o PDF anexo, posicione a assinatura e assine.\n3. Baixe o PDF assinado e responda a este e-mail com o arquivo anexado, sem mudar o assunto.',
    'Quem tem certificado digital ICP-Brasil pode assinar com ele.'
  ];
}

function regTermoEmailFecho_(remetente) {
  return ['Atenciosamente,'].concat(remetente ? [remetente] : [], ['Regulatório – Instituto de Pesquisas em Saúde (IPS/UCS)']);
}

function regTermoEmailTexto_(termo, projeto, remetente) {
  return regTermoEmailParagrafos_(termo, projeto).join('\n\n') + '\n\n' + regTermoEmailFecho_(remetente).join('\n');
}

// Corpo em HTML com a assinatura padrão do Gmail de quem envia, como nos e-mails de transporte e da requisição de exames.
// Sem assinatura configurada no Gmail, fecha com o nome de quem envia e o setor, como o texto simples.
function regTermoEmailHtml_(termo, projeto, remetente, assinaturaGmail) {
  var e = codexEscapeHtml_, p = '<p style="margin:0 0 14px 0;">';
  var corpo = regTermoEmailParagrafos_(termo, projeto).map(function(bloco) {
    return p + e(bloco).replace(/\n/g, '<br>').replace('https://assinador.iti.br', '<a href="https://assinador.iti.br">https://assinador.iti.br</a>') + '</p>';
  }).join('');
  var fecho = assinaturaGmail ? p + 'Atenciosamente,</p>' + assinaturaGmail : p + regTermoEmailFecho_(remetente).map(e).join('<br>') + '</p>';
  return '<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#222;">' + corpo + fecho + '</div>';
}

// ── Drive ────────────────────────────────────────────────────

function regTermosPastaId_() {
  var valor;
  try { valor = String(PropertiesService.getScriptProperties().getProperty(REG_TERMOS_PASTA_PROP_) || '').trim(); } catch (erro) { valor = ''; }
  var url = valor.match(/\/folders\/([A-Za-z0-9_-]{10,})/);
  if (url) return url[1];
  return /^[A-Za-z0-9_-]{10,}$/.test(valor) ? valor : '';
}

// Sem a pasta central, para antes de enviar: nenhum termo fica no Meu Drive de quem clicou.
function regTermosPastaRaiz_() {
  var id = regTermosPastaId_();
  if (!id) throw new Error('A pasta dos termos de sigilo não está configurada (propriedade ' + REG_TERMOS_PASTA_PROP_ + '). Fale com quem administra o app.');
  try {
    var pasta = DriveApp.getFolderById(id);
    pasta.getName();
    return pasta;
  } catch (erro) {
    // eslint-disable-next-line preserve-caught-error -- O erro do Drive não diz o que fazer; a mensagem diz.
    throw new Error('Sem acesso à pasta "Termos de sigilo" no Drive. Peça acesso de edição a quem administra a pasta.');
  }
}

function regTermosSubpasta_(pai, nome) {
  var existentes = pai.getFoldersByName(nome);
  return existentes.hasNext() ? existentes.next() : pai.createFolder(nome);
}

// Termos de sigilo / <código do projeto> / Não assinados | Assinados.
function regTermosPasta_(projeto, assinados) {
  var nomeProjeto = String(projeto.codigo || projeto.nome).replace(/[\\/]+/g, '-').trim() || 'Projeto';
  return regTermosSubpasta_(regTermosSubpasta_(regTermosPastaRaiz_(), nomeProjeto), assinados ? 'Assinados' : 'Não assinados');
}

// ── PDF assinado ─────────────────────────────────────────────

// Qualquer assinatura digital em PDF (Gov.br, ICP-Brasil) grava um dicionário /Sig com /ByteRange. Não valida o certificado:
// a validade se confere em validar.iti.gov.br.
function regTermoPdfAssinado_(bytes) {
  var texto = Utilities.newBlob(bytes).getDataAsString('ISO-8859-1');
  if (texto.slice(0, 5) !== '%PDF-') return 'O arquivo não é um PDF.';
  if (texto.indexOf('/ByteRange') < 0 || !/\/Type\s*\/Sig\b|\/Sig\b/.test(texto)) return 'O PDF não tem assinatura digital (Gov.br ou certificado). Confira se é o arquivo assinado.';
  return '';
}

function regTermoSha256_(bytes) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes).map(function(b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

// Guarda o assinado; o anterior, quando há, é renomeado com _substituido_<data>, nunca apagado.
function regTermoGuardarAssinado_(termo, projeto, bytes, hoje) {
  var pasta = regTermosPasta_(projeto, true);
  if (termo.assinadoArquivoId) {
    try {
      var antigo = DriveApp.getFileById(termo.assinadoArquivoId);
      antigo.setName(regTermoArquivoBase_(antigo.getName().replace(/\.pdf$/i, '') + '_substituido_' + hoje.replace(/-/g, '')) + '.pdf');
    } catch (erro) { /* arquivo anterior fora do alcance: o novo é guardado mesmo assim */ }
  }
  var arquivo = pasta.createFile(Utilities.newBlob(bytes, 'application/pdf', regTermoArquivoNome_(projeto, termo, true)));
  return { arquivoId: arquivo.getId(), hash: regTermoSha256_(bytes) };
}

// ── Painel ───────────────────────────────────────────────────

function regTermosPainel_(termos, hoje) {
  return termos.map(function(t) {
    var out = regSemLinha_(t);
    out.diasPendente = t.situacao === 'enviado' && t.enviadoEm ? regDiasEntre_(t.enviadoEm.slice(0, 10), hoje) : null;
    return out;
  });
}

function regTermoAtivo_(t) { return t.situacao === 'enviado' || t.situacao === 'assinado'; }

// ── RPCs ─────────────────────────────────────────────────────

// payload: { projetoId, pessoas: [{ id, profissionalId, papel }] }. O ID vem do navegador: repetir depois de resposta perdida não reenvia.
// Confere tudo antes do primeiro envio; Drive e Gmail ficam fora do lock, e o que saiu é gravado mesmo se um envio falhar no meio.
function enviarRegulatorioTermos(payload) {
  var access = regAcessoEdicao_();
  payload = payload || {};
  var ss = getCodexSpreadsheet_(), hoje = regHoje_();
  var projeto = regProjeto_(payload.projetoId);
  var pessoas = Array.isArray(payload.pessoas) ? payload.pessoas : [];
  if (!pessoas.length) throw new Error('Marque ao menos uma pessoa.');
  if (pessoas.length > REG_TERMOS_MAX_ENVIO_) throw new Error('Envie no máximo ' + REG_TERMOS_MAX_ENVIO_ + ' termos por vez.');
  var equipe = regEquipeCalculada_(regLer_(ss, 'equipe'), regLerMedicos_(ss), hoje, access.usuarios);
  var termos = regLer_(ss, 'termos');
  var vistos = {};
  var itens = pessoas.map(function(p) {
    var id = regId_(p && p.id);
    if (regAchar_(termos, id)) return null;
    var prof = regAchar_(equipe, regTexto_(p.profissionalId));
    if (!prof || !prof.ativo) throw new Error('Profissional fora da lista de ativos de Currículos e GCP. Atualize a tela.');
    if (vistos[prof.id]) throw new Error(prof.nome + ' está marcado duas vezes.');
    vistos[prof.id] = true;
    if (termos.some(function(t) { return t.projetoId === projeto.id && t.profissionalId === prof.id && regTermoAtivo_(t); })) {
      throw new Error(prof.nome + ' já tem termo enviado ou assinado neste projeto. Cancele o anterior para enviar outro.');
    }
    var papel = regOpcao_(p.papel, REG_TERMOS_PAPEIS_, 'Escolha se ' + prof.nome + ' assina como equipe ou como responsável.');
    var termo = regTermoPessoa_(prof, papel);
    return { id: id, codigo: regTermoCodigo_(projeto, id), projetoId: projeto.id, profissionalId: prof.id, papel: papel, nome: termo.nome, email: termo.email,
      assinatura: termo.assinatura, funcao: termo.funcao, situacao: 'enviado', modelo: REG_TERMOS_MODELO_ };
  }).filter(Boolean);
  if (!itens.length) return { ok: true, enviados: 0, message: 'Esses termos já tinham sido enviados.' };
  var pasta = regTermosPasta_(projeto, false);
  var logo = reqExamesLogoSrc_();
  var remetente = ((access.usuarios || {})[access.userEmail] || {}).name || '';
  // Uma leitura da assinatura por lote; falha do Gmail devolve vazio e o e-mail fecha com o nome.
  var assinaturaGmail = getGmailSignatureDados_();
  var enviados = [], falha = null;
  itens.forEach(function(item) {
    if (falha) return;
    try {
      var nomeArquivo = regTermoArquivoNome_(projeto, item, false);
      var pdf = HtmlService.createHtmlOutput(regTermoHtml_(item, projeto, hoje, logo)).getBlob().getAs(MimeType.PDF).setName(nomeArquivo);
      item.arquivoId = pasta.createFile(pdf).getId();
      var rascunho = GmailApp.createDraft(item.email, regTermoAssunto_(projeto, item.codigo), regTermoEmailTexto_(item, projeto, remetente),
        { htmlBody: regTermoEmailHtml_(item, projeto, remetente, assinaturaGmail), attachments: [pdf] });
      item.threadId = rascunho.send().getThread().getId();
      item.enviadoEm = regAgora_();
      enviados.push(item);
    } catch (erro) {
      falha = new Error('Falhou o envio para ' + item.nome + ': ' + (erro && erro.message || erro) + (enviados.length ? ' Os ' + enviados.length + ' anteriores saíram e foram registrados.' : ''));
    }
  });
  if (enviados.length) {
    regEscrever_('enviarRegulatorioTermos', function(ctx) {
      enviados.forEach(function(item) { regSalvar_(ctx, 'termos', item, null); });
    });
  }
  if (enviados.length) regTermosMonitorLigar_();
  if (falha) throw falha;
  return { ok: true, enviados: enviados.length, message: regTermosQtd_(enviados.length, 'termo enviado', 'termos enviados') + '.' };
}

// Mensagem de resposta com PDF assinado: não é a enviada (de quem clicou) e tem PDF com assinatura.
function regTermoRespostaAssinada_(mensagens, eu) {
  for (var i = 0; i < mensagens.length; i++) {
    var m = mensagens[i];
    if (String(m.getFrom() || '').toLowerCase().indexOf(eu) >= 0) continue;
    var anexos = m.getAttachments({ includeInlineImages: false }) || [];
    for (var j = 0; j < anexos.length; j++) {
      var anexo = anexos[j];
      if (!/\.pdf$/i.test(anexo.getName() || '') && anexo.getContentType() !== 'application/pdf') continue;
      var bytes = anexo.getBytes();
      if (bytes.length <= REG_TERMOS_ASSINADO_MAX_BYTES_ && !regTermoPdfAssinado_(bytes)) return { bytes: bytes, data: m.getDate() };
    }
  }
  return null;
}

// Procura, na caixa de quem clica, as respostas dos termos pendentes (do projeto, quando informado): pela conversa
// do envio e, se ela não está nesta caixa, pelo código no assunto.
function buscarRegulatorioTermosRespostas(payload) {
  var access = regAcessoEdicao_();
  payload = payload || {};
  var projetoId = regTexto_(payload.projetoId);
  var res = regTermosProcurarRespostas_(String(access.userEmail || '').toLowerCase(), function(t) { return !projetoId || t.projetoId === projetoId; });
  if (!res.pendentes) return { ok: true, assinados: 0, message: 'Nenhum termo pendente.' };
  // Quem busca à mão e ainda tem termos seus pendentes passa a ter o monitor de hora em hora.
  if (res.meusRestantes) regTermosMonitorLigar_();
  var faltam = res.pendentes - res.assinados;
  return { ok: true, assinados: res.assinados, message: (res.assinados ? regTermosQtd_(res.assinados, 'termo assinado recebido', 'termos assinados recebidos') : 'Nenhuma resposta assinada encontrada') +
    (faltam ? '; ' + regTermosQtd_(faltam, 'segue pendente', 'seguem pendentes') + '. Respostas na caixa de outra pessoa: use "Enviar assinado".' : '.') };
}

// filtro escolhe os pendentes procurados; meusRestantes conta os enviados por eu que seguem sem assinatura.
function regTermosProcurarRespostas_(eu, filtro) {
  var ss = getCodexSpreadsheet_(), hoje = regHoje_();
  var enviados = regLer_(ss, 'termos').filter(function(t) { return t.situacao === 'enviado'; });
  var pendentes = enviados.filter(filtro).slice(0, REG_TERMOS_MAX_BUSCA_);
  var meus = enviados.filter(function(t) { return String(t.criadoPor || '').toLowerCase() === eu; }).length;
  if (!pendentes.length) return { pendentes: 0, assinados: 0, meusRestantes: meus };
  var projetos = regComSubestudos_(regProjetos_(), regLer_(ss, 'estudos'));
  var achados = [];
  pendentes.forEach(function(t) {
    var mensagens = [];
    try { var conversa = t.threadId ? GmailApp.getThreadById(t.threadId) : null; if (conversa) mensagens = conversa.getMessages(); } catch (erro) { mensagens = []; }
    var resposta = regTermoRespostaAssinada_(mensagens, eu);
    if (!resposta) {
      GmailApp.search('subject:"' + t.codigo + '" has:attachment', 0, 5).forEach(function(c) { if (!resposta) resposta = regTermoRespostaAssinada_(c.getMessages(), eu); });
    }
    if (!resposta) return;
    var projeto = regAchar_(projetos, t.projetoId) || { nome: t.projetoId, codigo: t.projetoId };
    var guardado = regTermoGuardarAssinado_(t, projeto, resposta.bytes, hoje);
    achados.push({ termo: t, guardado: guardado, data: Utilities.formatDate(resposta.data, REG_FUSO_, 'yyyy-MM-dd') });
  });
  if (achados.length) {
    regEscrever_('buscarRegulatorioTermosRespostas', function(ctx) {
      var atuais = regLer_(ctx.ss, 'termos');
      achados.forEach(function(a) {
        var anterior = regAchar_(atuais, a.termo.id);
        if (!anterior || anterior.situacao !== 'enviado') return;
        var registro = regMesclar_(anterior);
        Object.assign(registro, { situacao: 'assinado', assinadoEm: a.data, assinadoArquivoId: a.guardado.arquivoId, assinadoOrigem: 'email', assinadoHash: a.guardado.hash });
        regSalvar_(ctx, 'termos', registro, anterior);
      });
    });
  }
  achados.forEach(function(a) { if (String(a.termo.criadoPor || '').toLowerCase() === eu) meus--; });
  return { pendentes: pendentes.length, assinados: achados.length, meusRestantes: Math.max(0, meus) };
}

// ── Monitor de respostas ─────────────────────────────────────
// O gatilho roda como quem o criou e só lê a caixa dessa pessoa; por isso cada remetente tem o seu, criado no envio.
// De hora em hora procura os termos que essa pessoa enviou; sem nenhum pendente, apaga o próprio gatilho (custo zero).
var REG_TERMOS_MONITOR_ = 'monitorarRegulatorioTermos_';

function regTermosMonitorGatilhos_() {
  return ScriptApp.getProjectTriggers().filter(function(g) { return g.getHandlerFunction && g.getHandlerFunction() === REG_TERMOS_MONITOR_; });
}

// Nunca derruba o envio: sem o monitor, o botão "Buscar respostas" continua valendo.
function regTermosMonitorLigar_() {
  try {
    if (regTermosMonitorGatilhos_().length) return false;
    ScriptApp.newTrigger(REG_TERMOS_MONITOR_).timeBased().everyHours(1).create();
    return true;
  } catch (erro) {
    Logger.log('Monitor de termos não ligado: ' + (erro && erro.message || erro));
    return false;
  }
}

function regTermosMonitorDesligar_() {
  var gatilhos = regTermosMonitorGatilhos_();
  gatilhos.forEach(function(g) { ScriptApp.deleteTrigger(g); });
  return gatilhos.length;
}

function monitorarRegulatorioTermos_() {
  var eu = '';
  try { eu = String(Session.getEffectiveUser().getEmail() || '').toLowerCase(); } catch (erro) { eu = ''; }
  if (!eu) return { ok: false, erro: 'Usuário do gatilho não identificado.' };
  var res;
  try {
    res = regTermosProcurarRespostas_(eu, function(t) { return String(t.criadoPor || '').toLowerCase() === eu; });
  } catch (erro) {
    // Sem permissão no Regulatório (ou aba alterada): para de rodar em vez de falhar toda hora.
    if (/permissão|colunas diferentes/i.test(String(erro && erro.message || erro))) regTermosMonitorDesligar_();
    throw erro;
  }
  if (!res.meusRestantes) regTermosMonitorDesligar_();
  Logger.log('Monitor de termos: ' + JSON.stringify(res));
  return { ok: true, assinados: res.assinados, pendentes: res.meusRestantes };
}

// payload: { id, versao, nome, base64 }. Para o PDF que chega por outro caminho; também substitui um assinado.
function anexarRegulatorioTermoAssinado(payload) {
  regAcessoEdicao_();
  payload = payload || {};
  var ss = getCodexSpreadsheet_(), hoje = regHoje_();
  var anterior = regAchar_(regLer_(ss, 'termos'), regTexto_(payload.id));
  if (!anterior || !regTermoAtivo_(anterior)) throw new Error('Este termo não está pendente nem assinado. Atualize a lista.');
  regConferirVersao_(anterior, payload.versao);
  var base64 = String(payload.base64 || '');
  if (!base64) throw new Error('Escolha o PDF assinado.');
  if (base64.length > Math.ceil(REG_TERMOS_ASSINADO_MAX_BYTES_ / 3) * 4) throw new Error('O PDF deve ter no máximo 10 MB.');
  var bytes = Utilities.base64Decode(base64);
  var problema = regTermoPdfAssinado_(bytes);
  if (problema) throw new Error(problema);
  var projeto = regAchar_(regComSubestudos_(regProjetos_(), regLer_(ss, 'estudos')), anterior.projetoId) || { nome: anterior.projetoId, codigo: anterior.projetoId };
  var guardado = regTermoGuardarAssinado_(anterior, projeto, bytes, hoje);
  return regEscrever_('anexarRegulatorioTermoAssinado', function(ctx) {
    var atual = regAchar_(regLer_(ctx.ss, 'termos'), anterior.id);
    regConferirVersao_(atual, payload.versao);
    var registro = regMesclar_(atual);
    Object.assign(registro, { situacao: 'assinado', assinadoEm: hoje, assinadoArquivoId: guardado.arquivoId, assinadoOrigem: 'upload', assinadoHash: guardado.hash });
    regSalvar_(ctx, 'termos', registro, atual);
    return { ok: true, message: 'Termo assinado de ' + atual.nome + ' guardado.' };
  });
}

// Só o enviado ainda sem assinatura: libera um novo envio para a mesma pessoa (dado errado, troca de papel). O arquivo fica no Drive.
function cancelarRegulatorioTermo(payload) {
  return regEscrever_('cancelarRegulatorioTermo', function(ctx) {
    payload = payload || {};
    var anterior = regAchar_(regLer_(ctx.ss, 'termos'), regTexto_(payload.id));
    if (!anterior) throw new Error('Este registro não existe mais. Atualize a lista.');
    regConferirVersao_(anterior, payload.versao);
    if (anterior.situacao !== 'enviado') throw new Error('Só o termo enviado e ainda não assinado pode ser cancelado.');
    var motivo = regTexto_(payload.motivo, 200, 'O motivo');
    if (!motivo) throw new Error('Informe o motivo do cancelamento.');
    var registro = regMesclar_(anterior);
    Object.assign(registro, { situacao: 'cancelado', canceladoMotivo: motivo });
    regSalvar_(ctx, 'termos', registro, anterior);
    return { ok: true, message: 'Termo de ' + anterior.nome + ' cancelado.' };
  });
}

function regTermosQtd_(n, um, varios) { return n + ' ' + (n === 1 ? um : varios); }
