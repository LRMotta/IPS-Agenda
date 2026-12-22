/**
 * Peticionamento (GRU e extrato) dos envios internacionais: OCASA com laboratorio fora do Brasil e PINEX.
 *
 * Fluxo: quem prepara gera os documentos, imprime e assina, anexa a invoice assinada e digitalizada, confere o formulario
 * ANVISA e conclui -> o status da Agenda passa a "Aguardando peticionamento" e sai e-mail automatico (formulario e invoice
 * anexos) para os autorizados -> um autorizado
 * salva GRU e extrato na pasta do envio, no servidor, e marca "GRU e extrato prontos" no app (o app nao acessa o
 * servidor) -> a tarefa volta para "Anexar a GRU e o extrato e enviar a courier" e quem preparou recebe o aviso por e-mail.
 *
 * Autorizados: Configuracoes, grupo Transporte, chave "Autorizado a peticionar", uma linha por pessoa.
 * A autorizacao e sempre conferida no servidor, pela lista (e-mail normalizado), nunca pela interface.
 */
var TRANSPORTE_PETICIONAMENTO_CHAVE_ = 'Autorizado a peticionar';
var TRANSPORTE_PETICIONAMENTO_STATUS_ = 'Aguardando peticionamento';
var TRANSPORTE_PETICIONAMENTO_STATUS_VOLTA_ = 'Docs gerados';

function transportePeticionamentoEmailNorm_(valor) {
  return String(valor === null || valor === undefined ? '' : valor).trim().toLowerCase();
}

// Lista de autorizados (e-mails normalizados, sem repeticao), uma linha ou valor por pessoa.
function transportePeticionamentoAutorizados_() {
  var valores = typeof getConfigAppValuesByKeys_ === 'function'
    ? (getConfigAppValuesByKeys_(['Transporte'], [TRANSPORTE_PETICIONAMENTO_CHAVE_], []) || []) : [];
  var vistos = {};
  var lista = [];
  valores.forEach(function(valor) {
    String(valor || '').split(/[;,\n\r]+/).forEach(function(parte) {
      var email = transportePeticionamentoEmailNorm_(parte);
      if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !vistos[email]) { vistos[email] = true; lista.push(email); }
    });
  });
  return lista;
}

// Perfil que edita E presente na lista de autorizados a peticionar; devolve { email }.
function transportePeticionamentoAssertAutorizado_() {
  var acesso = transporteAssertOperador_();
  var email = transportePeticionamentoEmailNorm_(acesso && (acesso.userEmail || acesso.email));
  if (!email || transportePeticionamentoAutorizados_().indexOf(email) < 0) {
    throw new Error('Você não está autorizado a peticionar. Peça a inclusão em Configurações (Transporte: Autorizado a peticionar).');
  }
  return { email: email, acesso: acesso };
}

function transportePeticionamentoDataBr_(valor) {
  var texto = String(valor || '').trim();
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto);
  return m ? m[3] + '/' + m[2] + '/' + m[1] : texto;
}

// Sexo vem do cadastro do participante (campo explicito); sem cadastro ou sem o campo, fica vazio (nunca inferido).
function transportePeticionamentoSexo_(registro) {
  try {
    var participante = agendaParticipantePorReferencia_({
      idCadastro: registro.participanteCadastroId || '', nome: registro.paciente, idParticipante: registro.identificacaoParticipante, projeto: registro.protocolo
    });
    if (!participante) return '';
    var colunas = participanteColumnMap_(getCodexSpreadsheet_().getSheetByName('Participantes'), false);
    return colunas.sexoNascimento === undefined ? '' : String(participante.row[colunas.sexoNascimento] || '').trim();
  } catch (erro) {
    Logger.log('Sexo do participante nao obtido para o peticionamento.');
    return '';
  }
}

// Link do app para quem peticiona: Transporte, aba Acompanhar, onde fica o botao "GRU e extrato prontos"
// (antes abria o evento na Agenda, que nao tem esse botao).
function transportePeticionamentoLink_() {
  try {
    return ScriptApp.getService().getUrl() + '?pagina=transporte-central&aba=acompanhar';
  } catch (erro) {
    return '';
  }
}

var TRANSPORTE_PETICIONAMENTO_RESERVA_MS_ = 5 * 60 * 1000;

function transportePeticionamentoAssunto_(registro) {
  return '[PETICIONAMENTO] ' + String(registro.protocolo || '').trim() + ' - AWB ' + String(registro.awb || '').trim() +
    ' - Envio ' + transporteCodexFormatDateTitle_(transporteEmailData_(registro.dataEnvio));
}

/**
 * Corpo do e-mail de peticionamento. Data e dia da semana sao os do TRANSPORTE (nao os da visita).
 * linhaAgenda: linha da Agenda (para a logistica); opcoes: { sexo, link, solicitante, guia (a guia da OCASA vai anexa),
 * guiaAviso (a guia achada no e-mail nao confere com o envio) }.
 */
function transportePeticionamentoHtml_(registro, linhaAgenda, opcoes) {
  opcoes = opcoes || {};
  var i = AGENDA_CFG.idx;
  var dataTransporte = transporteEmailData_(registro.dataEnvio);
  var diaSemana = dataTransporte instanceof Date ? agendaDiaSemanaEmail_(dataTransporte) : 'Não informado';
  // So o transporte peticionado: o bloco de logistica da Agenda listava todos os transportes do agendamento, e
  // outro transporte do mesmo dia (mesma courier e destino, outra AWB) podia ser confundido com este.
  var slot = String(registro.agendaSlot || '').trim();
  var cfg = { '1': i.c1, '2': i.c2, '3': i.c3, '4': i.c4 }[slot];
  var rotulos = { '1': 'Transporte I', '2': 'Transporte II', '3': 'Transporte III', '4': 'Transporte IV' };
  var material = linhaAgenda && cfg ? agendaMaterialSummaryFromJson_(linhaAgenda[cfg.matBio], linhaAgenda[cfg.material]) : '';
  var linhas = [
    // Mes por extenso: com 07/01/2027 o tradutor automatico do navegador invertia dia e mes.
    ['Data do transporte', formatarDataMesCurtoPt_(transportePeticionamentoDataBr_(registro.dataEnvio))],
    ['Dia da Semana', diaSemana],
    ['Protocolo', registro.protocolo || ''],
    ['Participante', (registro.paciente || '') + ' (' + extrairIniciais_(registro.paciente) + ')'],
    ['Sexo', opcoes.sexo || 'Não informado'],
    ['Número de Identificação', registro.identificacaoParticipante || ''],
    ['Visita', linhaAgenda ? (linhaAgenda[i.visita] || '') : ''],
    ['Transporte', rotulos[slot] || ''],
    ['Courier', registro.courier || (linhaAgenda && cfg ? linhaAgenda[cfg.nome] : '') || ''],
    ['Destino', registro.destino || (linhaAgenda && cfg ? linhaAgenda[cfg.destino] : '') || ''],
    ['Temperatura', registro.temperatura || (linhaAgenda && cfg ? linhaAgenda[cfg.temp] : '') || ''],
    ['AWB', registro.awb || ''],
    ['Material', material || 'Não informado']
  ];
  var tabela = '<table style="border-collapse:collapse;margin:10px 0;font-size:13px">' + linhas.map(function(l) {
    return '<tr><td style="padding:4px 8px;border:1px solid #ddd"><b>' + escHtmlServer_(l[0]) + '</b></td><td style="padding:4px 8px;border:1px solid #ddd">' + escHtmlServer_(l[1]) + '</td></tr>';
  }).join('') + '</table>';
  var corpo = gerarHtmlCabecalhoEmail_('Peticionamento - Envio de Amostras', '#2c3e50') +
    '<p>Há um envio internacional aguardando o peticionamento (GRU e extrato). Seguem em anexo o formulário da ANVISA' +
    (opcoes.guia ? ', a ' : ' e a ') + escHtmlServer_(transporteInvoiceNome_(registro)) + ' assinada' + (opcoes.guia ? ' e a guia (AWB) da OCASA' : '') + '.</p>' +
    (!opcoes.guia && transporteNormalizeCourierFromCodex_(registro.courier) === 'OCASA'
      ? '<p><b>A guia (AWB) da OCASA não está anexada.</b> ' + (opcoes.guiaAviso ? escHtmlServer_(opcoes.guiaAviso) + ' ' : '') + 'Confira o número da AWB antes de peticionar.</p>' : '') + tabela +
    (opcoes.link ? '<p><a href="' + escHtmlServer_(opcoes.link) + '">Abrir o Transporte no app (aba Acompanhar)</a></p>' : '') +
    '<p>Depois de salvar a GRU e o extrato na pasta do envio, marque <b>GRU e extrato prontos</b> no app.</p>';
  return corpo + gerarRodapeEmailAgenda_('Solicitado por', { getEmail: function() { return opcoes.solicitante || ''; } }) + '</div>';
}

// Altera o status do transporte na Agenda (slots I a IV) sob lock, com auditoria. esperados: status atuais aceitos.
function transportePeticionamentoDefinirStatusAgenda_(agendaId, slot, novoStatus, esperados, motivo) {
  slot = normalizarSlotTransporteCodex_(slot, true);
  var idx = { '1': AGENDA_CFG.idx.c1, '2': AGENDA_CFG.idx.c2, '3': AGENDA_CFG.idx.c3, '4': AGENDA_CFG.idx.c4 }[slot];
  if (!idx) throw new Error('O peticionamento vale só para os Transportes I a IV.');
  var agenda = getAgendaSheet_();
  var linha = encontrarLinhaPorId(agenda, agendaId);
  if (!linha) throw new Error('Agendamento não encontrado.');
  var celula = agenda.getRange(linha, idx.status + 1);
  var anterior = String(celula.getValue() || '').trim();
  var chave = AgendaServerRules_.courierStatusKey(anterior);
  if (esperados.indexOf(chave) < 0) {
    throw new Error('O status atual do transporte na Agenda (' + (anterior || 'vazio') + ') não permite esta ação. Atualize a tela.');
  }
  if (anterior === novoStatus) return { alterado: false, anterior: anterior };
  celula.setValue(novoStatus);
  // So status: o indice de datas (coluna Data) nao muda; basta a janela da Agenda.
  if (typeof agendaInvalidateWindowCache_ === 'function') agendaInvalidateWindowCache_();
  codexWriteAuditChanges_('Agenda', 'peticionamentoTransporte', agendaId, [{ field: 'Transporte ' + slot + ' - Status', oldValue: anterior, newValue: novoStatus }], motivo);
  return { alterado: true, anterior: anterior };
}

// Le o status atual do transporte (sem escrever) e recusa se nao estiver entre os aceitos.
// So a celula do status: a linha inteira da Agenda tem mais de cem colunas e nada mais dela e usado aqui.
function transportePeticionamentoStatusPermitido_(agendaId, slot, esperados) {
  var idx = { '1': AGENDA_CFG.idx.c1, '2': AGENDA_CFG.idx.c2, '3': AGENDA_CFG.idx.c3, '4': AGENDA_CFG.idx.c4 }[normalizarSlotTransporteCodex_(slot, true)];
  if (!idx) throw new Error('O peticionamento vale só para os Transportes I a IV.');
  var agenda = getAgendaSheet_();
  var linha = encontrarLinhaPorId(agenda, agendaId);
  if (!linha) throw new Error('Agendamento não encontrado.');
  var atual = String(agenda.getRange(linha, idx.status + 1).getValue() || '').trim();
  if (esperados.indexOf(AgendaServerRules_.courierStatusKey(atual)) < 0) {
    throw new Error('O status atual do transporte na Agenda (' + (atual || 'vazio') + ') não permite esta ação. Atualize a tela.');
  }
}

/*
 * Invoice assinada: a plataforma da ANVISA pede a Proforma Invoice (OCASA) ou a Commercial Invoice (PINEX), que sai
 * no PDF do passo Gerar e precisa ser assinada a mao e digitalizada. Quem prepara anexa a digitalizacao no passo
 * ANVISA; ela fica no Drive, junto do PDF, e segue anexada ao e-mail de peticionamento.
 */
var TRANSPORTE_INVOICE_ASSINADA_MAX_BYTES_ = 10 * 1024 * 1024;
var TRANSPORTE_INVOICE_ASSINADA_TIPOS_ = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };

function transporteInvoiceNome_(registro) {
  return transporteNormalizeCourierFromCodex_(registro && registro.courier) === 'PINEX' ? 'Commercial Invoice' : 'Proforma Invoice';
}

/** RPC do passo ANVISA (perfis que editam): guarda a invoice assinada e digitalizada. arquivo: { nome, tipo, base64 }. */
function anexarInvoiceAssinadaTransporteEnvio(agendaId, slot, versao, arquivo) {
  var access = transporteAssertOperador_();
  var usuario = transporteEnvioUsuario_(access);
  var agora = new Date();
  var lido = transporteRegistroLer_(agendaId, slot);
  if (!lido.registro) throw new Error('Abra o envio antes de anexar a invoice.');
  if (lido.versao !== Number(versao)) throw transporteRegistroErro_('TRANSPORTE_REGISTRO_VERSAO', 'Este transporte foi alterado por outra pessoa. Recarregue antes de continuar.');
  transporteEnvioConferirDonoLido_(lido, usuario, agora);
  var registro = JSON.parse(JSON.stringify(lido.registro));
  if (!transporteEnvioInternacional_(registro)) throw new Error('Este envio não é internacional: não há peticionamento.');
  if (registro.peticionamentoEnviadoEm) throw new Error('O e-mail de peticionamento já foi enviado com a invoice. Ela não pode mais ser trocada aqui.');
  var documento = transporteInvoiceNome_(registro);
  arquivo = arquivo || {};
  var extensao = TRANSPORTE_INVOICE_ASSINADA_TIPOS_[String(arquivo.tipo || '').trim().toLowerCase()];
  if (!extensao) throw new Error('Envie a ' + documento + ' digitalizada em PDF, JPG ou PNG.');
  var bytes;
  try {
    bytes = Utilities.base64Decode(String(arquivo.base64 || ''));
  } catch (erroLeitura) {
    throw new Error('Não foi possível ler o arquivo. Escolha-o de novo.', { cause: erroLeitura });
  }
  if (!bytes || !bytes.length) throw new Error('O arquivo está vazio. Escolha-o de novo.');
  if (bytes.length > TRANSPORTE_INVOICE_ASSINADA_MAX_BYTES_) throw new Error('O arquivo passa de 10 MB. Digitalize em PDF ou com resolução menor.');
  var nome = documento.replace(/\s+/g, '_') + '_assinada_' + (String(registro.awb || '').replace(/[^A-Za-z0-9_-]/g, '') || 'sem_AWB') + '.' + extensao;
  // O arquivo e criado antes de gravar o registro; se a gravacao for recusada (versao), ele fica orfao na pasta e a
  // proxima tentativa cria outro. Nao ha exclusao automatica de arquivos do Drive.
  var criado = transportePdfDestinationFolder_(registro.protocolo).createFile(Utilities.newBlob(bytes, String(arquivo.tipo).toLowerCase(), nome));
  registro.invoiceAssinadaId = String(criado.getId());
  registro.invoiceAssinadaNome = nome;
  var gravado = transporteRegistroGravar_(agendaId, slot, registro, { versaoEsperada: lido.versao, usuario: usuario, agora: agora });
  return { ok: true, versao: gravado.versao, arquivo: { id: registro.invoiceAssinadaId, nome: nome } };
}

// Anexo do e-mail de peticionamento. Sem a invoice assinada nada sai: a plataforma da ANVISA nao aceita o pedido sem ela.
function transportePeticionamentoInvoiceBlob_(registro) {
  var documento = transporteInvoiceNome_(registro);
  var id = String(registro.invoiceAssinadaId || '').trim();
  if (!id) throw new Error('Anexe a ' + documento + ' assinada e digitalizada antes de concluir.');
  try {
    return DriveApp.getFileById(id).getBlob().setName(String(registro.invoiceAssinadaNome || '') || documento + '.pdf');
  } catch (erro) {
    throw new Error('A ' + documento + ' assinada não foi encontrada no Drive. Anexe-a de novo.', { cause: erro });
  }
}

/** PDF da peticao (o mesmo no e-mail a quem peticiona e no rascunho da courier). form: resultado ok de transportePeticaoGerar_. */
function transportePeticaoPdfBlob_(registro, form) {
  return HtmlService.createHtmlOutput(form.html).getBlob().getAs(MimeType.PDF)
    .setName('Peticao_Fiscalizacao_' + String(registro.awb || '').replace(/[^A-Za-z0-9_-]/g, '') + '.pdf');
}

/**
 * Conclui o passo ANVISA: gera o PDF do formulario, envia o e-mail aos autorizados (uma vez) e so entao muda o status
 * para "Aguardando peticionamento". Falha no e-mail mantem a tarefa com "Tentar de novo" e NAO muda o status.
 * Idempotente: a data do envio fica no registro e uma repeticao nao reenvia.
 */
function transportePeticionamentoConcluir_(agendaId, slot, versao, usuario, opcoes) {
  opcoes = opcoes || {};
  // opcoes.lap: telemetria por etapa da RPC (sem ela, nada e registrado).
  var lap = opcoes.lap || function() {};
  var agora = opcoes.agora || new Date();
  var lido = transporteRegistroLer_(agendaId, slot);
  lap('registro_leitura');
  if (!lido.registro) throw new Error('Abra o envio antes de concluir o formulário ANVISA.');
  if (lido.versao !== Number(versao)) throw transporteRegistroErro_('TRANSPORTE_REGISTRO_VERSAO', 'Este transporte foi alterado por outra pessoa. Recarregue antes de continuar.');
  transporteEnvioConferirDonoLido_(lido, usuario, agora);
  lap('dono_conferido');
  var registro = JSON.parse(JSON.stringify(lido.registro));
  if (!transporteEnvioInternacional_(registro)) throw new Error('Este envio não é internacional: não há formulário ANVISA.');
  var form = transportePeticaoGerar_(registro);
  lap('formulario');
  if (!form.ok) throw new Error(form.erros.join(' '));
  var destinatarios = transportePeticionamentoAutorizados_();
  if (!destinatarios.length) throw new Error('Cadastre os autorizados a peticionar em Configurações (Transporte: Autorizado a peticionar).');
  lap('autorizados');
  // Confere o status ANTES de qualquer efeito externo (revalidado de novo dentro do lock, depois do e-mail).
  transportePeticionamentoStatusPermitido_(agendaId, slot, ['docsgerados', 'peticionamento']);
  lap('status_conferido');
  if (!registro.peticionamentoEnviadoEm) {
    var invoice = transportePeticionamentoInvoiceBlob_(registro);
    lap('invoice_drive');
    var linhaAgenda = opcoes.linhaAgenda !== undefined ? opcoes.linhaAgenda : transportePeticionamentoLinhaAgenda_(agendaId);
    lap('linha_agenda');
    var pdf = transportePeticaoPdfBlob_(registro, form);
    lap('pdf');
    // OCASA: a guia original segue junto, para quem peticiona comparar com o formulario.
    // Sem a guia guardada (seguiu sem conferir no passo AWB), procura de novo no e-mail de quem conclui.
    var guiaBusca = transporteGuiaRecuperar_(registro) || {};
    var guia = guiaBusca.blob || null;
    lap('guia_drive');
    var sexo = opcoes.sexo !== undefined ? opcoes.sexo : transportePeticionamentoSexo_(registro);
    lap('sexo_participante');
    var mensagem = {
      to: destinatarios.join(','), subject: transportePeticionamentoAssunto_(registro),
      htmlBody: transportePeticionamentoHtml_(registro, linhaAgenda, {
        sexo: sexo, guia: !!guia, guiaAviso: guiaBusca.mensagem || '',
        link: opcoes.link !== undefined ? opcoes.link : transportePeticionamentoLink_(agendaId), solicitante: usuario
      }),
      attachments: guia ? [pdf, invoice, guia] : [pdf, invoice], name: 'IPS | UCS'
    };
    lap('email_html');
    // Reserva a intencao de envio no registro, sob lock curto: duas chamadas simultaneas nao enviam dois e-mails.
    // O envio em si roda fora do lock. Se o processo morrer entre enviar e gravar, a reserva expira em 5 min.
    var reserva = codexWithDocumentLock_('transportePeticionamentoReserva', function() {
      var atual = transporteRegistroLer_(agendaId, slot);
      if (atual.versao !== lido.versao) throw transporteRegistroErro_('TRANSPORTE_REGISTRO_VERSAO', 'Este transporte foi alterado por outra pessoa. Recarregue antes de continuar.');
      var corrente = atual.registro;
      var iniciado = Date.parse(corrente.peticionamentoEnvioIniciadoEm || '') || 0;
      if (iniciado && agora.getTime() - iniciado < TRANSPORTE_PETICIONAMENTO_RESERVA_MS_) {
        throw transporteRegistroErro_('PETICIONAMENTO_ENVIO_EM_ANDAMENTO', 'O e-mail de peticionamento já está sendo enviado. Aguarde alguns segundos e atualize a tela.');
      }
      var reservado = Object.assign({}, corrente, { peticionamentoEnvioIniciadoEm: agora.toISOString() });
      // Guia achada agora: fica no registro, para o passo Enviar e para nao ser procurada de novo.
      if (guiaBusca.recuperada) transporteGuiaCopiarCampos_(reservado, registro);
      return { versao: transporteRegistroGravar_(agendaId, slot, reservado, { versaoEsperada: atual.versao, usuario: usuario, agora: agora }).versao, registro: reservado };
    });
    lap('reserva_lock');
    try {
      CodexExternalEffects_.sendEmail(mensagem);
      lap('email_envio');
    } catch (erroEnvio) {
      // Falha: libera a reserva para "Tentar de novo"; o status e o resto do registro nao mudam.
      var versaoAtual = reserva.versao;
      try {
        var semReserva = Object.assign({}, reserva.registro);
        delete semReserva.peticionamentoEnvioIniciadoEm;
        versaoAtual = transporteRegistroGravar_(agendaId, slot, semReserva, { versaoEsperada: reserva.versao, usuario: usuario, agora: agora }).versao;
      } catch (erroLiberar) {
        Logger.log('Reserva do e-mail de peticionamento nao liberada; expira sozinha.');
      }
      // A tela precisa da versao nova para "Tentar de novo" (a reserva e a liberacao mudam a versao).
      erroEnvio.falhaEmail = true;
      erroEnvio.versaoAtual = versaoAtual;
      throw erroEnvio;
    }
    var enviado = Object.assign({}, reserva.registro, { peticionamentoEnviadoEm: agora.toISOString(), peticionamentoEnviadoPor: usuario, gruPronta: false });
    delete enviado.peticionamentoEnvioIniciadoEm;
    // Guarda o envio antes do status: uma falha seguinte nao reenvia o e-mail na repeticao.
    lido.versao = transporteRegistroGravar_(agendaId, slot, enviado, { versaoEsperada: reserva.versao, usuario: usuario, agora: agora, passo: 'peticionando' }).versao;
    lap('registro_gravado');
  }
  try {
    codexWithDocumentLock_('transportePeticionamentoStatus', function() {
      transportePeticionamentoDefinirStatusAgenda_(agendaId, slot, TRANSPORTE_PETICIONAMENTO_STATUS_, ['docsgerados', 'peticionamento'], 'Formulário ANVISA conferido; aguardando GRU e extrato');
    });
    lap('status_agenda_auditoria');
  } catch (erroStatus) {
    // O e-mail ja saiu e esta guardado no registro: a tela recebe a versao atual e repete so a troca do status.
    erroStatus.statusPendente = true;
    erroStatus.versaoAtual = lido.versao;
    throw erroStatus;
  }
  return { ok: true, versao: lido.versao, destinatarios: destinatarios, avisos: form.avisos };
}

function transportePeticionamentoLinhaAgenda_(agendaId) {
  var agenda = getAgendaSheet_();
  var linha = encontrarLinhaPorId(agenda, agendaId);
  return linha ? agenda.getRange(linha, 1, 1, AGENDA_CFG.lastCol).getValues()[0] : null;
}

/** RPC do passo ANVISA (perfis que editam): formulario conferido, e-mail enviado e status em "Aguardando peticionamento". */
function concluirAnvisaTransporteEnvio(agendaId, slot, versao) {
  // Etapas no log ([CODEX_PERF] concluirAnvisaTransporteEnvio): em 03/12 a conclusao levou 29,3 s.
  var lap = transporteLapStart_('concluirAnvisaTransporteEnvio');
  var access = transporteAssertOperador_();
  var usuario = transporteEnvioUsuario_(access);
  lap('acesso');
  var resultado;
  // Execucao autorizada acima: cadastros (LabCentral, Projetos) lidos uma vez, sem refazer a autorizacao (getLabCentral
  // relia a aba Users). Memoria descartada ao sair, como em gerarDocumentosTransporteEnvio.
  var memoAnterior = TRANSPORTE_ABERTURA_MEMO_;
  TRANSPORTE_ABERTURA_MEMO_ = {};
  try {
    resultado = transportePeticionamentoConcluir_(agendaId, slot, versao, usuario, { lap: lap });
  } catch (erro) {
    // Falha de e-mail nao e excecao para a tela: ela mostra o erro, mantem o passo e tenta de novo com a versao atual.
    if (erro && erro.falhaEmail) return { ok: false, erro: 'Não foi possível enviar o e-mail de peticionamento: ' + String(erro.message || erro), versao: erro.versaoAtual };
    if (erro && erro.statusPendente) {
      return { ok: false, versao: erro.versaoAtual, erro: 'O e-mail de peticionamento foi enviado, mas o status na Agenda não mudou: ' +
        String(erro.message || erro) + ' Clique de novo em concluir; o e-mail não será reenviado.' };
    }
    throw erro;
  } finally {
    TRANSPORTE_ABERTURA_MEMO_ = memoAnterior;
  }
  transporteEnvioLiberar_(agendaId, slot, usuario);
  lap('preparo_liberado');
  return resultado;
}

/** Pré-visualização do formulario para conferir e imprimir (HTML), sem efeito externo. */
function getTransporteFormularioAnvisa(agendaId, slot) {
  transporteAssertOperador_();
  var lido = transporteRegistroLer_(agendaId, slot);
  if (!lido.registro) throw new Error('Abra o envio antes de ver o formulário ANVISA.');
  // Autorizada acima: LabCentral lido direto, sem a releitura de Users de getLabCentral (ver concluirAnvisaTransporteEnvio).
  var memoAnterior = TRANSPORTE_ABERTURA_MEMO_;
  TRANSPORTE_ABERTURA_MEMO_ = {};
  var form;
  try {
    form = transportePeticaoGerar_(lido.registro);
  } finally {
    TRANSPORTE_ABERTURA_MEMO_ = memoAnterior;
  }
  return Object.assign({ ok: form.ok, versao: lido.versao }, form);
}

/**
 * "GRU e extrato prontos": so autorizados (lista). Revalida, sob lock, que o envio esta aguardando o peticionamento,
 * devolve o status a "Docs gerados" (o monitor de e-mails promove depois do envio), marca a tarefa de anexar e enviar
 * e avisa por e-mail quem preparou o envio.
 */
function marcarGruExtratoProntosTransporte(agendaId, slot) {
  // Etapas no log ([CODEX_PERF] marcarGruExtratoProntosTransporte): em 02/12 a marcacao levou 8,8 s e 13,5 s.
  var lap = transporteLapStart_('marcarGruExtratoProntosTransporte');
  var autorizado = transportePeticionamentoAssertAutorizado_();
  lap('acesso');
  var resultado = codexWithDocumentLock_('marcarGruExtratoProntosTransporte', function() {
    lap('document_lock');
    // Revalida a lista dentro do lock: a autorizacao pode ter mudado desde a leitura.
    if (transportePeticionamentoAutorizados_().indexOf(autorizado.email) < 0) throw new Error('Você não está autorizado a peticionar.');
    // So a linha deste envio: a aba guarda o JSON de todos os envios.
    var lido = transporteRegistroLerPontual_(agendaId, slot);
    lap('registro_leitura');
    if (!lido.registro || !lido.registro.peticionamentoEnviadoEm) throw new Error('Este envio não está aguardando peticionamento.');
    // Confere o status antes de gravar; depois grava o registro e so entao troca o status. Se a troca falhar,
    // o registro volta ao que era: Agenda e registro nunca ficam em estados diferentes.
    transportePeticionamentoStatusPermitido_(agendaId, slot, ['peticionamento']);
    lap('status_conferido');
    var registro = Object.assign({}, lido.registro, { gruPronta: true, gruProntaEm: new Date().toISOString(), gruProntaPor: autorizado.email });
    var gravado = transporteRegistroGravar_(agendaId, slot, registro, { versaoEsperada: lido.versao, usuario: autorizado.email, passo: 'enviar' });
    lap('registro_gravado');
    var troca;
    try {
      troca = transportePeticionamentoDefinirStatusAgenda_(agendaId, slot, TRANSPORTE_PETICIONAMENTO_STATUS_VOLTA_, ['peticionamento'], 'GRU e extrato prontos, marcado por ' + autorizado.email);
      lap('status_agenda_auditoria');
    } catch (erroStatus) {
      try {
        transporteRegistroGravar_(agendaId, slot, lido.registro, { versaoEsperada: gravado.versao, usuario: autorizado.email, passo: lido.passo });
      } catch (erroDesfazer) {
        Logger.log('Registro do peticionamento nao restaurado apos falha do status.');
      }
      throw erroStatus;
    }
    return { ok: true, versao: gravado.versao, statusAnterior: troca.anterior, registro: registro };
  });
  // Fora do lock, depois de gravar: avisa no espaco do Google Chat (e-mail a quem preparou como reserva) que pode
  // anexar e enviar. A marcacao so acontece uma vez (o status deixa de ser "Aguardando peticionamento"), entao o aviso
  // nao se repete. Falha no aviso nao desfaz a marcacao: a tela mostra o aviso e a tarefa segue no Para fazer.
  var aviso = transportePeticionamentoAvisarPreparo_(resultado.registro, autorizado.email);
  lap(aviso.chat ? 'aviso_chat' : 'aviso_email');
  return { ok: true, versao: resultado.versao, statusAnterior: resultado.statusAnterior, chat: !!aviso.chat, avisado: aviso.avisado, aviso: aviso.aviso || '' };
}

function transportePeticionamentoLinkTransporte_() {
  try {
    return ScriptApp.getService().getUrl() + '?pagina=transporte-central';
  } catch (erro) {
    return '';
  }
}

function transportePeticionamentoAvisoGruHtml_(registro, marcadoPor, link) {
  var linhas = [
    ['Data do transporte', formatarDataMesCurtoPt_(transportePeticionamentoDataBr_(registro.dataEnvio))],
    ['Protocolo', registro.protocolo || ''],
    ['Participante', extrairIniciais_(registro.paciente)],
    ['Courier', registro.courier || ''],
    ['AWB', registro.awb || '']
  ];
  var tabela = '<table style="border-collapse:collapse;margin:10px 0;font-size:13px">' + linhas.map(function(l) {
    return '<tr><td style="padding:4px 8px;border:1px solid #ddd"><b>' + escHtmlServer_(l[0]) + '</b></td><td style="padding:4px 8px;border:1px solid #ddd">' + escHtmlServer_(l[1]) + '</td></tr>';
  }).join('') + '</table>';
  return gerarHtmlCabecalhoEmail_('GRU e extrato prontos - Envio de Amostras', '#2c3e50') +
    '<p>A GRU e o extrato deste envio internacional estão prontos, na pasta do envio, no servidor.</p>' + tabela +
    '<p>Para concluir: no app, abra <b>Transp. Amostras</b>, aba <b>Para fazer</b>, e clique em <b>Continuar</b> na tarefa ' +
    '"Anexar a GRU e o extrato e enviar à courier". Anexe a GRU e o extrato ao rascunho do pedido de coleta e envie.</p>' +
    (link ? '<p><a href="' + escHtmlServer_(link) + '">Abrir o Transporte no app</a></p>' : '') +
    gerarRodapeEmailAgenda_('Marcado por', { getEmail: function() { return marcadoPor || ''; } }) + '</div>';
}

// URL do webhook do espaco do Google Chat (propriedade do script; e segredo, nao vai para a planilha nem ao cliente).
var TRANSPORTE_GRU_CHAT_WEBHOOK_PROP_ = 'TRANSPORTE_GRU_CHAT_WEBHOOK_URL';

function transportePeticionamentoChatWebhook_() {
  var url;
  try {
    url = String(PropertiesService.getScriptProperties().getProperty(TRANSPORTE_GRU_CHAT_WEBHOOK_PROP_) || '').trim();
  } catch (erro) {
    return '';
  }
  return /^https:\/\/chat\.googleapis\.com\/v1\/spaces\/[^\s]+$/.test(url) ? url : '';
}

// Texto do Chat: os sinais < > | criam links e mencoes no Chat; nos valores viram espaco.
function transportePeticionamentoChatValor_(valor) {
  return String(valor === null || valor === undefined ? '' : valor).replace(/[<>|*_~`]/g, ' ').replace(/\s+/g, ' ').trim() || '-';
}

function transportePeticionamentoAvisoGruChatTexto_(registro, marcadoPor, link) {
  var v = transportePeticionamentoChatValor_;
  var preparadoPor = transportePeticionamentoEmailNorm_(registro && registro.peticionamentoEnviadoPor);
  var linhas = [
    '✅ *GRU e extrato prontos* · Envio de Amostras',
    '*Envio:* ' + v(transporteCodexFormatDateTitle_(transporteEmailData_(registro.dataEnvio))) + ' · *Protocolo:* ' + v(registro.protocolo) + ' · *Participante:* ' + v(extrairIniciais_(registro.paciente)),
    '*Courier:* ' + v(registro.courier) + ' · *AWB:* ' + v(registro.awb),
    'Marcado por ' + v(marcadoPor) + (preparadoPor ? ' · preparado por ' + v(preparadoPor) : ''),
    'Para concluir: em *Transp. Amostras → Para fazer*, clique em *Continuar* na tarefa "Anexar a GRU e o extrato e enviar à courier".'
  ];
  if (link) linhas.push('<' + link + '|Abrir o Transporte no app>');
  return linhas.join('\n');
}

/**
 * Aviso de GRU e extrato prontos. Com o webhook configurado, posta no espaco do Google Chat (sempre, mesmo quando
 * quem marcou foi quem preparou: o espaco e o registro de todos). Sem webhook ou com falha no Chat, manda o e-mail
 * [GRU PRONTA] a quem preparou, como reserva. O e-mail nao sai quando quem preparou e quem marcou sao a mesma pessoa.
 * Retorno: { chat, avisado (e-mail), aviso (texto para a tela quando nada saiu) }.
 */
function transportePeticionamentoAvisarPreparo_(registro, marcadoPor, opcoes) {
  opcoes = opcoes || {};
  var link = opcoes.link !== undefined ? opcoes.link : transportePeticionamentoLinkTransporte_();
  var webhook = transportePeticionamentoChatWebhook_();
  var chatFalhou = false;
  if (webhook) {
    try {
      CodexExternalEffects_.postChat(webhook, { text: transportePeticionamentoAvisoGruChatTexto_(registro || {}, marcadoPor, link) });
      return { chat: true, avisado: '' };
    } catch (erroChat) {
      chatFalhou = true;
      Logger.log('Aviso de GRU pronta nao saiu no Chat; tentando e-mail.');
    }
  }
  var email = transportePeticionamentoAvisarPreparoEmail_(registro, marcadoPor, link);
  if (chatFalhou && !email.avisado && !email.aviso) email.aviso = 'GRU e extrato marcados, mas o aviso no Chat não saiu. Avise quem vai anexar e enviar.';
  email.chat = false;
  return email;
}

// E-mail [GRU PRONTA] a quem preparou. Sem quem preparou registrado, ou quando foi a propria pessoa que marcou, nao envia.
function transportePeticionamentoAvisarPreparoEmail_(registro, marcadoPor, link) {
  var destino = transportePeticionamentoEmailNorm_(registro && registro.peticionamentoEnviadoPor);
  if (!destino || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destino) || destino === transportePeticionamentoEmailNorm_(marcadoPor)) return { avisado: '' };
  try {
    CodexExternalEffects_.sendEmail({
      to: destino,
      subject: '[GRU PRONTA] ' + String(registro.protocolo || '').trim() + ' - AWB ' + String(registro.awb || '').trim() +
        ' - Envio ' + transporteCodexFormatDateTitle_(transporteEmailData_(registro.dataEnvio)),
      htmlBody: transportePeticionamentoAvisoGruHtml_(registro, marcadoPor, link),
      name: 'IPS | UCS'
    });
    return { avisado: destino };
  } catch (erro) {
    Logger.log('Aviso de GRU pronta nao enviado.');
    return { avisado: '', aviso: 'GRU e extrato marcados, mas o e-mail de aviso a ' + destino + ' não saiu. Avise essa pessoa.' };
  }
}

/** Lista minima para os autorizados: so o necessario para peticionar (sem acesso ao restante do modulo). */
function getTransportePeticionamentos() {
  transportePeticionamentoAssertAutorizado_();
  var agenda = getDashboardAgendaSheetForRead_();
  var linhas = getDashboardAgendaDisplayRows_(agenda);
  var i = AGENDA_CFG.idx;
  var itens = [];
  linhas.forEach(function(r) {
    if (AgendaServerRules_.isCancelled(normText_(r[i.status]))) return;
    TRANSPORTE_TAREFAS_SLOTS_.forEach(function(slot) {
      var cfg = i[slot[2]];
      if (!isCourierNomeValidoAgenda_(String(r[cfg.nome] || '').trim())) return;
      if (AgendaServerRules_.courierStatusKey(String(r[cfg.status] || '')) !== 'peticionamento') return;
      itens.push({ agendaId: String(r[i.id] || '').trim(), slot: slot[0], slotRotulo: slot[1], data: String(r[i.data] || ''), projeto: String(r[i.projeto] || ''),
        participante: extrairIniciais_(r[i.participante]), courier: String(r[cfg.nome] || '').trim(), awb: String(r[cfg.awb] || '').trim(), destino: String(r[cfg.destino] || '').trim() });
    });
  });
  return { ok: true, itens: itens };
}
