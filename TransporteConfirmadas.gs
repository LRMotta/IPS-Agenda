/**
 * Acoes da aba "Confirmadas" da tela nova de Transporte (a courier confirmou a retirada, que ainda nao foi feita) e
 * cancelamento tambem na aba "Acompanhar" (coleta pedida, sem a resposta da courier ou da PINEX).
 *
 * Marcar como enviada: status "Enviado", so a partir da data da visita (mesma regra da edicao da Agenda).
 * Data passada sem desfecho (secao do Para fazer): marcar como enviada, com a AWB, ou encerrar como nao enviada.
 *
 * Cancelamento: a tela pede a previa (conversa, destinatarios e texto sugerido); a pessoa confirma na caixa; o servidor
 * responde a todos na ultima mensagem da conversa sobre o transporte e grava "Cancelado" no status do transporte.
 * Status Confirmado ou Agendado (na PINEX, tambem os anteriores: o Formulario enviado nao muda o status), de hoje em
 * diante; "Coletado" fica fora (a amostra ja saiu). A conversa com a courier no Gmail comprova que o pedido saiu.
 * O e-mail sai da caixa do Gmail de quem confirma: a conversa precisa estar nela.
 */
var TRANSPORTE_CANCELAMENTO_BUSCA_DIAS_ = 120;

function transporteCancelamentoSlot_(slot) {
  slot = String(slot || '').trim();
  var achado = TRANSPORTE_TAREFAS_SLOTS_.filter(function(s) { return s[0] === slot; })[0];
  return achado ? { slot: achado[0], rotulo: achado[1], cfg: AGENDA_CFG.idx[achado[2]] } : null;
}

// Retirada confirmada e ainda nao feita (nao "Coletado", que tambem e chave 'confirmado').
function transporteConfirmadoStatus_(statusTexto) {
  return AgendaServerRules_.courierStatusKey(statusTexto) === 'confirmado' && normText_(statusTexto).indexOf('colet') < 0;
}

// Status que pode ser cancelado: Confirmado, Agendado e, na PINEX, os de quem aguarda os numeros do Formulario.
function transporteCancelamentoStatusPermitido_(statusTexto, courier) {
  if (transporteConfirmadoStatus_(statusTexto) || AgendaServerRules_.courierIsAwaitingConfirmation(statusTexto)) return true;
  return transporteEnvioFamiliaPinex_(courier) &&
    TRANSPORTE_TAREFAS_STATUS_PINEX_RESPOSTA_.indexOf(AgendaServerRules_.courierStatusKey(statusTexto)) >= 0;
}

/**
 * Dados do transporte na linha da Agenda (valores exibidos). Devolve { erro } quando nao pode ser cancelado.
 * hoje: Date (meia-noite local) para comparar a data do envio.
 */
function transporteCancelamentoDadosLinha_(row, slotInfo, hoje) {
  var i = AGENDA_CFG.idx;
  var c = slotInfo.cfg;
  var dados = {
    agendaId: String(row[i.id] || '').trim(), slot: slotInfo.slot, slotRotulo: slotInfo.rotulo,
    courier: String(row[c.nome] || '').trim(), status: String(row[c.status] || '').trim(),
    awb: String(row[c.awb] || '').trim(), temperatura: String(row[c.temp] || '').trim(), destino: String(row[c.destino] || '').trim(),
    data: String(row[i.data] || '').trim(), hora: String(row[i.hora] || '').trim(),
    participante: String(row[i.participante] || '').trim(), projeto: String(row[i.projeto] || '').trim(), visita: String(row[i.visita] || '').trim()
  };
  if (AgendaServerRules_.isCancelled(normText_(row[i.status]))) return { erro: 'O agendamento foi cancelado. Atualize a lista.' };
  if (!isCourierNomeValidoAgenda_(dados.courier)) return { erro: 'Este transporte não tem courier.' };
  if (!transporteCancelamentoStatusPermitido_(dados.status, dados.courier)) {
    return { conflito: true, erro: 'Com o status atual (' + (dados.status || 'vazio') + '), este transporte não pode ser cancelado por aqui. Atualize a lista.' };
  }
  var data = parseAgendaDateAny_(row[i.data]);
  if (!data) return { erro: 'A data deste envio não é válida na Agenda.' };
  data.setHours(0, 0, 0, 0);
  if (data.getTime() < hoje.getTime()) return { erro: 'A data deste envio já passou: não há coleta a cancelar.' };
  return dados;
}

function transporteCancelamentoTextoPadrao_(dados) {
  var quando = dados.data + (dados.hora ? ', às ' + dados.hora : '');
  // Sem a confirmacao da courier, a coleta foi so pedida.
  var situacao = transporteConfirmadoStatus_(dados.status) ? 'agendada' : 'solicitada';
  return 'Prezados,\n\nSolicitamos o cancelamento da coleta ' + situacao + ' para ' + quando + (dados.awb ? ' (AWB ' + dados.awb + ')' : '') +
    '. Pedimos, por gentileza, que desconsiderem a solicitação anterior e confirmem o cancelamento em resposta a este e-mail.\n\nAtenciosamente,';
}

// Marcador no rodape: comprova o envio e evita repetir o e-mail ao tentar de novo.
function transporteCancelamentoMarcador_(agendaId, slot) {
  return 'Cancelamento IPS: ' + agendaId + ':' + slot;
}

// Destinatarios de "responder a todos": remetente, Para e Cc, sem a propria conta.
function transporteCancelamentoDestinatarios_(mensagem, own) {
  var de = courierLembreteEmails_(mensagem.getFrom());
  var para = courierLembreteEmails_(mensagem.getTo() + ',' + mensagem.getCc());
  var todos = (own.indexOf(de[0]) >= 0 ? [] : de).concat(para);
  return todos.filter(function(email, n) { return own.indexOf(email) < 0 && todos.indexOf(email) === n; });
}

/**
 * Ultima mensagem sobre o transporte na caixa de quem confirma: a conversa do pedido de coleta (Gmail_Message_ID
 * do monitor) e as conversas que citam a referencia IPS ou a AWB. Vale a mais recente cujo "responder a todos"
 * chega a um endereco da courier cadastrado. Sem nenhuma, devolve { erro }.
 */
function transporteCancelamentoConversa_(dados, operacoes, config) {
  var referencia = transporteMonitorReferencia_(dados.agendaId, dados.slot);
  var marcador = transporteCancelamentoMarcador_(dados.agendaId, dados.slot);
  var conta = String(Session.getActiveUser().getEmail() || '').toLowerCase();
  var own = [conta].concat(GmailApp.getAliases().map(function(s) { return String(s).toLowerCase(); }));
  var couriers = courierLembreteEnderecosCourier_(config);
  if (!couriers.length) return { erro: 'A courier ' + dados.courier + ' não tem e-mail cadastrado. Cancele pelo Gmail.' };
  var threads = {};
  (operacoes || []).forEach(function(op) {
    if (op.agendaId !== dados.agendaId || String(op.slot) !== dados.slot || !op.gmailMessageId) return;
    try {
      var t = GmailApp.getMessageById(op.gmailMessageId).getThread();
      threads[t.getId()] = t;
    } catch (e) {
      // Pedido enviado de outra caixa: segue pela busca.
    }
  });
  var termos = ['"' + referencia + '"'].concat(dados.awb ? ['"' + dados.awb.replace(/"/g, '') + '"'] : []);
  GmailApp.search('{' + termos.join(' ') + '} newer_than:' + TRANSPORTE_CANCELAMENTO_BUSCA_DIAS_ + 'd', 0, 10).forEach(function(t) { threads[t.getId()] = t; });
  var dominio = conta.split('@')[1] || '';
  var melhor = null;
  var jaEnviado = null;
  var ultimaDaEquipe = null;
  Object.keys(threads).forEach(function(id) {
    threads[id].getMessages().forEach(function(m) {
      if (m.isDraft() || m.isInTrash()) return;
      if (own.indexOf(courierLembreteEmails_(m.getFrom())[0]) >= 0 && String(m.getPlainBody() || '').indexOf(marcador) >= 0) {
        if (!jaEnviado || m.getDate() > jaEnviado.getDate()) jaEnviado = m;
        return;
      }
      var destinatarios = transporteCancelamentoDestinatarios_(m, own);
      if (!destinatarios.some(function(email) { return couriers.indexOf(email) >= 0; })) return;
      var de = courierLembreteEmails_(m.getFrom())[0] || '';
      var daEquipe = own.indexOf(de) >= 0 || (!!dominio && de.split('@')[1] === dominio);
      if (daEquipe && (!ultimaDaEquipe || m.getDate() > ultimaDaEquipe)) ultimaDaEquipe = m.getDate();
      if (!melhor || m.getDate() > melhor.mensagem.getDate()) melhor = { mensagem: m, destinatarios: destinatarios };
    });
  });
  // E-mail da equipe a courier depois do cancelamento: a coleta foi pedida de novo no mesmo transporte, e o
  // cancelamento antigo nao vale para o pedido novo.
  if (jaEnviado && !(ultimaDaEquipe && ultimaDaEquipe > jaEnviado.getDate())) return { jaEnviado: jaEnviado, own: own };
  if (!melhor) {
    return { semConversa: true, erro: 'Não encontrei, no seu Gmail, a conversa deste transporte com a ' + dados.courier + '. Cancele pelo Gmail e mude o status na Agenda.' };
  }
  return { mensagem: melhor.mensagem, destinatarios: melhor.destinatarios, own: own };
}

function transporteCancelamentoConfig_(courier) {
  var lista = getAgendaCourierRows_().filter(function(c) { return normText_(c.nome) === normText_(courier); });
  return lista.length === 1 ? lista[0] : null;
}

function transporteCancelamentoLerLinha_(agendaId, sheet) {
  var linha = encontrarLinhaPorId(sheet, agendaId);
  if (!linha) return null;
  return { linha: linha, row: sheet.getRange(linha, 1, 1, AGENDA_CFG.lastCol).getDisplayValues()[0] };
}

function transporteCancelamentoHoje_() {
  var hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  return hoje;
}

/** Previa da caixa de confirmacao. Somente leitura (sem lock). */
function getTransporteCancelamento(agendaId, slot) {
  transporteAssertOperador_();
  agendaId = String(agendaId || '').trim();
  var slotInfo = transporteCancelamentoSlot_(slot);
  if (!agendaId || !slotInfo) return { erro: 'Transporte não informado.' };
  var lido = transporteCancelamentoLerLinha_(agendaId, getAgendaSheetForRead_());
  if (!lido) return { erro: 'Agendamento não encontrado.' };
  var dados = transporteCancelamentoDadosLinha_(lido.row, slotInfo, transporteCancelamentoHoje_());
  if (dados.erro) return dados;
  var config = transporteCancelamentoConfig_(dados.courier);
  if (!config) return { erro: 'Courier ' + dados.courier + ' não encontrada no cadastro de couriers.' };
  var conversa = transporteCancelamentoConversa_(dados, transporteOperacoesRows_(), config);
  if (conversa.erro) return { erro: conversa.erro, dados: dados };
  if (conversa.jaEnviado) {
    return { ok: true, jaEnviado: true, dados: dados, enviadoEm: conversa.jaEnviado.getDate().toISOString(), assunto: String(conversa.jaEnviado.getSubject() || '') };
  }
  var m = conversa.mensagem;
  return {
    ok: true, dados: dados, mensagemId: m.getId(), assunto: String(m.getSubject() || ''), de: String(m.getFrom() || ''),
    recebidaEm: m.getDate().toISOString(), destinatarios: conversa.destinatarios, texto: transporteCancelamentoTextoPadrao_(dados)
  };
}

// Corpo da resposta: texto da pessoa, assinatura do Gmail, rodape discreto e historico citado.
// marcador: linha do rodape que identifica o e-mail (padrao: cancelamento; a cobranca usa a dela).
function transporteCancelamentoCorpo_(texto, dados, original, marcador) {
  var referencia = transporteMonitorReferencia_(dados.agendaId, dados.slot);
  var rodape = 'Ref. IPS: ' + referencia + '\n' + (marcador || transporteCancelamentoMarcador_(dados.agendaId, dados.slot));
  var assinaturaHtml = courierLembreteAssinaturaHtml_();
  var assinatura = courierLembreteHtmlToPlain_(assinaturaHtml);
  var plano = texto + (assinatura ? '\n' + assinatura : '') + '\n\n' + rodape + courierLembreteOriginalTexto_(original);
  var html = courierLembreteEscapeHtml_(texto) + (assinaturaHtml ? '<br>' + assinaturaHtml : '') +
    '<div style="margin-top:14px;font-size:9px;line-height:1.2;color:#9aa0a6">' + courierLembreteEscapeHtml_(rodape) + '</div>';
  var options = { htmlBody: html };
  var htmlOriginal = String(original.getBody() || '').trim();
  var historico = null;
  try {
    historico = htmlOriginal ? courierLembreteHistoricoHtml_(original, htmlOriginal) : null;
  } catch (e) {
    // Imagem do historico nao recuperavel: cita o texto simples, sem bloquear o cancelamento.
    historico = null;
  }
  if (historico) {
    var cabecalho = courierLembreteOriginalTexto_(original).split('\n\n').slice(0, 2).join('\n\n');
    options.htmlBody += courierLembreteEscapeHtml_(cabecalho + '\n\n') +
      '<blockquote class="gmail_quote" style="margin:0 0 0 0.8ex;border-left:1px solid #ccc;padding-left:1ex">' + historico.html + '</blockquote>';
    if (Object.keys(historico.inlineImages).length) options.inlineImages = historico.inlineImages;
  } else {
    options.htmlBody += courierLembreteEscapeHtml_(courierLembreteOriginalTexto_(original));
  }
  return { plano: plano, options: options };
}

/**
 * Envia o pedido de cancelamento (responder a todos na mensagem da previa) e grava "Cancelado" no transporte.
 * mensagemId: a mensagem mostrada na caixa; se chegou outra depois, pede para reabrir. O texto e sempre o padrao
 * (transporteCancelamentoTextoPadrao_), montado aqui: nada do texto vem do navegador.
 */
function cancelarTransporteConfirmado(agendaId, slot, mensagemId) {
  transporteAssertOperador_();
  codexAssertCanWrite_('cancelarTransporteConfirmado', 'Agenda', agendaId);
  agendaId = String(agendaId || '').trim();
  mensagemId = String(mensagemId || '').trim();
  var slotInfo = transporteCancelamentoSlot_(slot);
  if (!agendaId || !slotInfo) return { erro: 'Transporte não informado.' };
  // Conversa e destinatarios fora do lock (Gmail); a Agenda e revalidada dentro dele.
  var previa = transporteCancelamentoLerLinha_(agendaId, getAgendaSheetForRead_());
  if (!previa) return { erro: 'Agendamento não encontrado.' };
  var dadosPrevia = transporteCancelamentoDadosLinha_(previa.row, slotInfo, transporteCancelamentoHoje_());
  if (dadosPrevia.erro) return dadosPrevia;
  var config = transporteCancelamentoConfig_(dadosPrevia.courier);
  if (!config) return { erro: 'Courier ' + dadosPrevia.courier + ' não encontrada no cadastro de couriers.' };
  var conversa = transporteCancelamentoConversa_(dadosPrevia, transporteOperacoesRows_(), config);
  if (conversa.erro) return { erro: conversa.erro };
  if (!conversa.jaEnviado && conversa.mensagem.getId() !== mensagemId) {
    return { conflito: true, erro: 'Chegou um e-mail novo nesta conversa. Abra o cancelamento de novo para responder à mensagem mais recente.' };
  }
  var corpo = conversa.jaEnviado ? null : transporteCancelamentoCorpo_(transporteCancelamentoTextoPadrao_(dadosPrevia), dadosPrevia, conversa.mensagem);
  return codexWithDocumentLock_('cancelarTransporteConfirmado', function() {
    var agenda = getAgendaSheet_();
    var atual = transporteCancelamentoLerLinha_(agendaId, agenda);
    if (!atual) return { erro: 'Agendamento não encontrado.' };
    var dados = transporteCancelamentoDadosLinha_(atual.row, slotInfo, transporteCancelamentoHoje_());
    if (dados.erro) return dados;
    if (dados.status !== dadosPrevia.status || normalizarAwbCourier_(dados.awb) !== normalizarAwbCourier_(dadosPrevia.awb) || normText_(dados.courier) !== normText_(dadosPrevia.courier)) {
      return { conflito: true, erro: 'O transporte mudou enquanto a caixa estava aberta. Atualize a lista.' };
    }
    var enviadoId = '';
    if (corpo) {
      // Falha no envio: nada foi gravado na Agenda.
      CodexExternalEffects_.replyAll(conversa.mensagem, corpo.plano, corpo.options);
      enviadoId = conversa.mensagem.getId();
    }
    agenda.getRange(atual.linha, slotInfo.cfg.status + 1).setValue('Cancelado');
    codexWriteAuditChanges_('Agenda', 'cancelarTransporteConfirmado', agendaId, [{
      field: slotInfo.rotulo + ' - Status', oldValue: dados.status, newValue: 'Cancelado'
    }], (corpo ? 'Cancelamento pedido à courier por e-mail (resposta à mensagem ' + enviadoId + ')' : 'Cancelamento já enviado à courier nesta conversa') +
      (dados.awb ? ' | AWB ' + dados.awb : ''));
    // Persistir sob lock antes de invalidar o cache da janela da Agenda (mesmo padrao de confirmarEntregaTransportePendencia).
    SpreadsheetApp.flush();
    agendaInvalidateWindowCache_();
    return { ok: true, agendaId: agendaId, slot: slotInfo.slot, status: 'Cancelado', emailEnviado: !!corpo, jaEnviado: !corpo };
  });
}

/**
 * Marca como "Enviado" um transporte confirmado, depois da coleta. Somente da data da visita em diante.
 * Com a data ja passada, vale tambem para o envio sem desfecho (transporteVencidoStatus_), desde que tenha AWB:
 * em transito, o transporte e acompanhado por ela.
 * awb: a AWB mostrada na caixa de confirmacao; se mudou desde a leitura da lista, pede para atualizar.
 */
function marcarTransporteConfirmadoEnviado(agendaId, slot, awb) {
  transporteAssertOperador_();
  codexAssertCanWrite_('marcarTransporteConfirmadoEnviado', 'Agenda', agendaId);
  agendaId = String(agendaId || '').trim();
  awb = String(awb || '').trim();
  var slotInfo = transporteCancelamentoSlot_(slot);
  if (!agendaId || !slotInfo) return { erro: 'Transporte não informado.' };
  return codexWithDocumentLock_('marcarTransporteConfirmadoEnviado', function() {
    var agenda = getAgendaSheet_();
    var atual = transporteCancelamentoLerLinha_(agendaId, agenda);
    if (!atual) return { erro: 'Agendamento não encontrado.' };
    var i = AGENDA_CFG.idx;
    var c = slotInfo.cfg;
    var status = String(atual.row[c.status] || '').trim();
    var awbAtual = String(atual.row[c.awb] || '').trim();
    if (AgendaServerRules_.isCancelled(normText_(atual.row[i.status]))) return { erro: 'O agendamento foi cancelado. Atualize a lista.' };
    var vencido = !transporteConfirmadoStatus_(status) && agendaDateIsBeforeToday_(atual.row[i.data]) && transporteVencidoStatus_(status, awbAtual);
    if (!transporteConfirmadoStatus_(status) && !vencido) {
      return { conflito: true, erro: 'O status deste transporte mudou (agora: ' + (status || 'vazio') + '). Atualize a lista.' };
    }
    if (vencido && !awbAtual) return { erro: 'Informe a AWB deste transporte na Agenda antes de marcar como enviado.' };
    if (normalizarAwbCourier_(awbAtual) !== normalizarAwbCourier_(awb)) {
      return { conflito: true, erro: 'A AWB deste transporte mudou desde o carregamento da lista. Atualize a lista.' };
    }
    var data = parseAgendaDateAny_(atual.row[i.data]);
    if (!data) return { erro: 'A data deste envio não é válida na Agenda.' };
    if (agendaDateIsAfterToday_(data)) return { erro: 'O transporte só pode ser marcado como enviado a partir da data da visita.' };
    agenda.getRange(atual.linha, c.status + 1).setValue('Enviado');
    codexWriteAuditChanges_('Agenda', 'marcarTransporteConfirmadoEnviado', agendaId, [{
      field: slotInfo.rotulo + ' - Status', oldValue: status, newValue: 'Enviado'
    }], 'Envio marcado manualmente no Transporte' + (awbAtual ? ' | AWB ' + awbAtual : ''));
    // Persistir sob lock antes de invalidar o cache da janela da Agenda (mesmo padrao de confirmarEntregaTransportePendencia).
    SpreadsheetApp.flush();
    agendaInvalidateWindowCache_();
    return { ok: true, agendaId: agendaId, slot: slotInfo.slot, status: 'Enviado' };
  });
}

var TRANSPORTE_ENTREGAS_LOTE_MAX_ = 30;

/**
 * Varias entregas confirmadas de uma vez (Em transito). Cada item passa pela mesma RPC da confirmacao individual, com
 * lock, conferencia de status e AWB e auditoria proprios: um conflito nao impede os outros e o lock nao fica preso
 * durante o lote. Erro inesperado (lock, planilha) encerra o lote; os restantes voltam como nao tentados.
 * itens: [{ agendaId, slot, awb }]. Devolve { ok, resultados: [{ agendaId, slot, ok, erro? }] } na mesma ordem.
 */
function confirmarEntregasTransporte(itens) {
  transporteAssertOperador_();
  codexAssertCanWrite_('confirmarEntregasTransporte', 'Agenda', '');
  if (!Array.isArray(itens) || !itens.length) return { erro: 'Nenhum transporte selecionado.' };
  if (itens.length > TRANSPORTE_ENTREGAS_LOTE_MAX_) return { erro: 'Confirme no máximo ' + TRANSPORTE_ENTREGAS_LOTE_MAX_ + ' entregas por vez.' };
  var parou = false;
  var resultados = itens.map(function(item) {
    item = item || {};
    var saida = { agendaId: String(item.agendaId || '').trim(), slot: String(item.slot || '').trim(), ok: false };
    if (parou) {
      saida.erro = 'Não foi tentado por causa do erro anterior.';
      return saida;
    }
    var slotInfo = transporteCancelamentoSlot_(saida.slot);
    if (!saida.agendaId || !slotInfo) {
      saida.erro = 'Transporte não informado.';
      return saida;
    }
    try {
      var r = confirmarEntregaTransportePendencia(saida.agendaId, slotInfo.rotulo, item.awb) || {};
      saida.ok = !!r.ok;
      if (!r.ok) {
        saida.erro = !r.conflito ? (r.erro || 'Não foi possível confirmar a entrega.')
          : r.status !== undefined ? 'O status deste transporte mudou (agora: ' + (r.status || 'vazio') + ').'
            : 'A AWB deste transporte mudou na Agenda.';
      }
    } catch (e) {
      parou = true;
      Logger.log('Confirmacao de entregas em lote interrompida.');
      saida.erro = 'Não foi possível concluir. Atualize a lista e confira antes de tentar de novo.';
    }
    return saida;
  });
  return { ok: true, resultados: resultados };
}

/**
 * Data passada e as amostras nao sairam: grava "Cancelado" no transporte, sem e-mail (a data da coleta ja passou).
 * awb: a mostrada na caixa de confirmacao; se mudou, pede para atualizar.
 */
function encerrarTransporteNaoEnviado(agendaId, slot, awb) {
  transporteAssertOperador_();
  codexAssertCanWrite_('encerrarTransporteNaoEnviado', 'Agenda', agendaId);
  agendaId = String(agendaId || '').trim();
  var slotInfo = transporteCancelamentoSlot_(slot);
  if (!agendaId || !slotInfo) return { erro: 'Transporte não informado.' };
  return codexWithDocumentLock_('encerrarTransporteNaoEnviado', function() {
    var agenda = getAgendaSheet_();
    var atual = transporteCancelamentoLerLinha_(agendaId, agenda);
    if (!atual) return { erro: 'Agendamento não encontrado.' };
    var i = AGENDA_CFG.idx;
    var c = slotInfo.cfg;
    var status = String(atual.row[c.status] || '').trim();
    var awbAtual = String(atual.row[c.awb] || '').trim();
    if (AgendaServerRules_.isCancelled(normText_(atual.row[i.status]))) return { erro: 'O agendamento foi cancelado. Atualize a lista.' };
    if (!isCourierNomeValidoAgenda_(String(atual.row[c.nome] || '').trim()) || !transporteVencidoStatus_(status, awbAtual)) {
      return { conflito: true, erro: 'O status deste transporte mudou (agora: ' + (status || 'vazio') + '). Atualize a lista.' };
    }
    if (!agendaDateIsBeforeToday_(atual.row[i.data])) return { conflito: true, erro: 'A data deste envio mudou e ainda não passou. Atualize a lista.' };
    if (normalizarAwbCourier_(awbAtual) !== normalizarAwbCourier_(awb)) {
      return { conflito: true, erro: 'A AWB deste transporte mudou desde o carregamento da lista. Atualize a lista.' };
    }
    agenda.getRange(atual.linha, c.status + 1).setValue('Cancelado');
    codexWriteAuditChanges_('Agenda', 'encerrarTransporteNaoEnviado', agendaId, [{
      field: slotInfo.rotulo + ' - Status', oldValue: status, newValue: 'Cancelado'
    }], 'Data passada: informado no Transporte que não foi enviado (sem e-mail à courier)' + (awbAtual ? ' | AWB ' + awbAtual : ''));
    // Persistir sob lock antes de invalidar o cache da janela da Agenda (mesmo padrao de confirmarEntregaTransportePendencia).
    SpreadsheetApp.flush();
    agendaInvalidateWindowCache_();
    return { ok: true, agendaId: agendaId, slot: slotInfo.slot, status: 'Cancelado' };
  });
}

/**
 * Cancelamento do transporte pela Agenda (edicao do agendamento ou cancelamento da visita). Um transporte com a coleta
 * pedida a courier (mesma regra do botao Cancelar do Transporte: status, courier e data de hoje em diante) que passa a
 * "Cancelado", ou cujo agendamento e cancelado, exige uma decisao de quem salva: enviar o pedido de cancelamento a courier
 * (responder a todos na conversa, como no Transporte) ou informar que a courier ja foi avisada. Sem decisao, o salvamento
 * devolve { erro, transporteCancelamentoPendente } antes de gravar.
 * Decisoes vindas da tela: [{ slot, enviar: true, mensagemId } | { slot, semEmail: true }]. O texto e sempre o padrao.
 */
function agendaTransporteCancelamentoDecisoes_(lista) {
  var porSlot = {};
  (Array.isArray(lista) ? lista : []).forEach(function(d) {
    var info = transporteCancelamentoSlot_(d && d.slot);
    if (!info) return;
    if (d.enviar === true) porSlot[info.slot] = { enviar: true, mensagemId: String(d.mensagemId || '').trim() };
    else if (d.semEmail === true) porSlot[info.slot] = { semEmail: true };
  });
  return porSlot;
}

// Antes do lock (Gmail): conversa e corpo de cada transporte com envio confirmado. Sem decisoes, nao le nada.
function agendaTransporteCancelamentoPreparar_(agendaId, lista) {
  var porSlot = agendaTransporteCancelamentoDecisoes_(lista);
  var enviar = Object.keys(porSlot).filter(function(slot) { return porSlot[slot].enviar; });
  if (!enviar.length) return { porSlot: porSlot };
  var lido = transporteCancelamentoLerLinha_(String(agendaId || '').trim(), getAgendaSheetForRead_());
  if (!lido) return { erro: 'Agendamento não encontrado.' };
  var hoje = transporteCancelamentoHoje_();
  var operacoes = transporteOperacoesRows_();
  for (var n = 0; n < enviar.length; n++) {
    var slotInfo = transporteCancelamentoSlot_(enviar[n]);
    var decisao = porSlot[slotInfo.slot];
    var dados = transporteCancelamentoDadosLinha_(lido.row, slotInfo, hoje);
    if (dados.erro) return { erro: slotInfo.rotulo + ': ' + dados.erro };
    var config = transporteCancelamentoConfig_(dados.courier);
    if (!config) return { erro: slotInfo.rotulo + ': courier ' + dados.courier + ' não encontrada no cadastro de couriers.' };
    var conversa = transporteCancelamentoConversa_(dados, operacoes, config);
    if (conversa.erro) return { erro: slotInfo.rotulo + ': ' + conversa.erro };
    if (!conversa.jaEnviado && conversa.mensagem.getId() !== decisao.mensagemId) {
      return { erro: slotInfo.rotulo + ': chegou um e-mail novo na conversa com a courier. Salve de novo para rever o cancelamento.' };
    }
    decisao.dadosPrevia = dados;
    decisao.conversa = conversa;
    decisao.corpo = conversa.jaEnviado ? null : transporteCancelamentoCorpo_(transporteCancelamentoTextoPadrao_(dados), dados, conversa.mensagem);
  }
  return { porSlot: porSlot };
}

/**
 * Sob o lock, antes da primeira escrita. row: linha atual (getValues); statusNovo(slot): status que sera gravado;
 * agendamentoCancelando: a visita passa a Cancelado agora. Sem decisao para algum transporte, devolve
 * { erro, transporteCancelamentoPendente } sem enviar nada. Senao, envia os e-mails confirmados e devolve
 * { cancelar: [slots que passam a Cancelado], nota }. Sem transporte afetado, nao le a planilha.
 */
function agendaTransporteCancelamentoAplicar_(agenda, linha, row, statusNovo, agendamentoCancelando, preparo) {
  var i = AGENDA_CFG.idx;
  if (AgendaServerRules_.isCancelled(normText_(row[i.status]))) return { cancelar: [], nota: '' };
  var afetados = TRANSPORTE_TAREFAS_SLOTS_.map(function(s) { return transporteCancelamentoSlot_(s[0]); }).filter(function(info) {
    if (!info.cfg || info.cfg.nome < 0) return false;
    var cancelando = agendamentoCancelando || AgendaServerRules_.courierStatusKey(statusNovo(info.slot)) === 'cancelado';
    var courier = String(row[info.cfg.nome] || '').trim();
    return cancelando && isCourierNomeValidoAgenda_(courier) && transporteCancelamentoStatusPermitido_(String(row[info.cfg.status] || '').trim(), courier);
  });
  if (!afetados.length) return { cancelar: [], nota: '' };
  var exibida = agenda.getRange(linha, 1, 1, AGENDA_CFG.lastCol).getDisplayValues()[0];
  var hoje = transporteCancelamentoHoje_();
  var porSlot = (preparo && preparo.porSlot) || {};
  var pendentes = [];
  var cancelar = [];
  var envios = [];
  var notas = [];
  for (var n = 0; n < afetados.length; n++) {
    var info = afetados[n];
    var dados = transporteCancelamentoDadosLinha_(exibida, info, hoje);
    // Data passada ou status fora da regra: nao ha coleta a cancelar.
    if (dados.erro) continue;
    var decisao = porSlot[info.slot];
    if (!decisao) {
      pendentes.push({
        agendaId: dados.agendaId, slot: dados.slot, slotRotulo: dados.slotRotulo, courier: dados.courier, temperatura: dados.temperatura,
        awb: dados.awb, data: dados.data, hora: dados.hora, participante: dados.participante, projeto: dados.projeto, visita: dados.visita
      });
      continue;
    }
    cancelar.push(info.slot);
    if (decisao.semEmail) {
      notas.push(info.rotulo + ': sem e-mail pelo app; quem salvou informou que a courier já foi avisada');
      continue;
    }
    var previa = decisao.dadosPrevia;
    if (!previa || dados.status !== previa.status || normalizarAwbCourier_(dados.awb) !== normalizarAwbCourier_(previa.awb) ||
        normText_(dados.courier) !== normText_(previa.courier)) {
      return { erro: info.rotulo + ': o transporte mudou enquanto a caixa estava aberta. Salve de novo para rever o cancelamento.' };
    }
    envios.push({ info: info, decisao: decisao });
  }
  if (pendentes.length) {
    return {
      erro: 'Há coleta pedida à courier neste agendamento. Confirme como avisar a courier do cancelamento antes de salvar.',
      transporteCancelamentoPendente: pendentes
    };
  }
  envios.forEach(function(envio) {
    var decisao = envio.decisao;
    if (decisao.corpo) {
      CodexExternalEffects_.replyAll(decisao.conversa.mensagem, decisao.corpo.plano, decisao.corpo.options);
      notas.push(envio.info.rotulo + ': cancelamento pedido à courier por e-mail (resposta à mensagem ' + decisao.conversa.mensagem.getId() + ')');
    } else {
      notas.push(envio.info.rotulo + ': cancelamento já enviado à courier nesta conversa');
    }
  });
  return { cancelar: cancelar, nota: notas.join(' | ') };
}
