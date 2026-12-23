// Cobranças automáticas: vínculo explícito, uma tentativa durável e resposta na conversa original.
var COURIER_LEMBRETES_SHEET_ = 'Courier_Lembretes';
var COURIER_LEMBRETES_HEADERS_ = ['Chave', 'Agenda_ID', 'Slot', 'Gerado_Em', 'Base', 'Estado', 'Atualizado_Em', 'Thread_ID', 'Mensagem_ID', 'Detalhe'];

function configurarMonitorLembretesCourier(ativo) {
  codexAssertAdmin_();
  if (typeof ativo !== 'boolean') throw new Error('Informe ativação ou pausa.');
  var props = PropertiesService.getScriptProperties();
  props.setProperty('COURIER_LEMBRETES_ATIVO', 'false');
  if (!ativo) return { mensagem: 'Todas as cobranças pausadas.' };
  var email = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  if (!email) throw new Error('Não foi possível identificar a conta monitorada.');
  GmailApp.getAliases(); // Exige autorização antes de instalar/ativar.
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === 'monitorarLembretesCourier') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('monitorarLembretesCourier').timeBased().everyMinutes(15).create();
  props.setProperty('COURIER_LEMBRETES_CONTA', email);
  props.setProperty('COURIER_LEMBRETES_ATIVO', 'true');
  return { mensagem: 'Monitor ativo em ' + email + '. Respeita o modo e o prazo salvos em cada courier.' };
}

// lidas: a aba inteira vinda da leitura em lote do Para fazer (transporteTarefasLerAbas_); sem ela, le a aba.
function courierLembreteRows_(lidas) {
  var valores;
  if (lidas) {
    valores = lidas.slice(1);
  } else {
    var sh = getCodexSpreadsheet_().getSheetByName(COURIER_LEMBRETES_SHEET_);
    if (!sh) return [];
    var lastRow = sh.getLastRow();
    if (lastRow < 2) return [];
    valores = sh.getRange(2, 1, lastRow - 1, 10).getValues();
  }
  return valores.map(function(r, n) {
    return { row: n + 2, key: String(r[0]), agendaId: String(r[1]), slot: String(r[2]), gerado: r[3], base: String(r[4]), estado: String(r[5]), atualizado: r[6], thread: String(r[7]), message: String(r[8]), detalhe: String(r[9]) };
  });
}

function courierLembreteSalvar_(item, estado, detalhe, thread, message) {
  var ss = getCodexSpreadsheet_();
  var sh = ss.getSheetByName(COURIER_LEMBRETES_SHEET_);
  if (!sh) {
    sh = ss.insertSheet(COURIER_LEMBRETES_SHEET_);
    sh.getRange(1, 1, 1, 10).setValues([COURIER_LEMBRETES_HEADERS_]);
    sh.hideSheet();
  }
  item.row = item.row || sh.getLastRow() + 1;
  item.estado = estado;
  item.atualizado = new Date();
  item.thread = thread || item.thread || '';
  item.message = message || item.message || '';
  item.detalhe = detalhe || '';
  sh.getRange(item.row, 1, 1, 10).setValues([[item.key, item.agendaId, item.slot, item.gerado, item.base, estado, item.atualizado, item.thread, item.message, item.detalhe]]);
  // A reserva deve estar persistida antes do envio Gmail, que pode falhar após o aceite.
  if (estado === 'TENTATIVA') SpreadsheetApp.flush();
}

function courierLembreteIndexar_(rows, key) {
  var out = Object.create(null);
  rows.forEach(function(row) {
    var k = key(row);
    if (!out[k]) out[k] = [];
    out[k].push(row);
  });
  return out;
}

function courierLembreteAgendaSnapshot_(somenteIndice, semFeriados) {
  var sh = getAgendaSheetForRead_();
  var idx = AGENDA_CFG.idx;
  var lastRow = sh.getLastRow();
  // Na releitura basta a coluna ID para manter unicidade. Feriados vem do
  // modulo central; os demais dados vem da linha selecionada, sem cache.
  var primeiraCol = somenteIndice ? idx.id : 0;
  var ultimaCol = somenteIndice ? idx.id : AGENDA_CFG.lastCol - 1;
  var rows = lastRow < 2 ? [] : sh.getRange(2, primeiraCol + 1, lastRow - 1, ultimaCol - primeiraCol + 1).getDisplayValues().map(function(r) {
    return primeiraCol ? new Array(primeiraCol).concat(r) : r;
  });
  var entries = rows.map(function(row, n) { return { row: n + 2, values: row }; });
  return {
    sheet: sh,
    somenteIndice: !!somenteIndice,
    porId: courierLembreteIndexar_(entries, function(e) { return String(e.values[idx.id]).trim(); }),
    feriados: semFeriados ? null : getAgendaFeriadosPendenciasMap_()
  };
}

// Indice de um unico ID, pela busca na coluna de IDs: a base de cobranca so precisa saber se o ID e unico e em
// que linha esta, sem ler a coluna inteira (~1 s). Sem a busca (ou com falha), o indice completo de sempre.
function courierLembreteAgendaSnapshotDoId_(id) {
  var sh = getAgendaSheetForRead_();
  var lastRow = sh.getLastRow();
  var coluna = lastRow < 2 ? null : sh.getRange(2, AGENDA_CFG.idx.id + 1, lastRow - 1, 1);
  if (!coluna || typeof coluna.createTextFinder !== 'function' || !String(id || '').trim()) return courierLembreteAgendaSnapshot_(true, true);
  try {
    // Como o indice completo: ID igual depois de tirar espacos das pontas, diferenciando maiusculas.
    var padrao = '^\\s*' + String(id).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$';
    var linhas = coluna.createTextFinder(padrao).useRegularExpression(true).matchCase(true).findAll().map(function(celula) { return { row: celula.getRow() }; });
    var porId = Object.create(null);
    if (linhas.length) porId[String(id).trim()] = linhas;
    return { sheet: sh, somenteIndice: true, porId: porId, feriados: null };
  } catch (buscaError) {
    return courierLembreteAgendaSnapshot_(true, true);
  }
}

function courierLembreteAgenda_(id, slot, snapshot) {
  snapshot = snapshot || courierLembreteAgendaSnapshot_(true);
  var idx = AGENDA_CFG.idx;
  var matches = snapshot.porId[id] || [];
  var cfg = { '1': idx.c1, '2': idx.c2, '3': idx.c3, '4': idx.c4 }[slot];
  // Sem as colunas do Transporte IV o slot nao existe e nao tem base de cobranca.
  if (matches.length !== 1 || !cfg || cfg.nome < 0) return null;
  var row = snapshot.somenteIndice
    ? snapshot.sheet.getRange(matches[0].row, 1, 1, AGENDA_CFG.lastCol).getDisplayValues()[0]
    : matches[0].values;
  if (String(row[idx.id]).trim() !== id) return null;
  var keys = ['id', 'data', 'hora', 'tipo', 'participante', 'projeto', 'visita'];
  var base = keys.map(function(k) { return row[idx[k]] || ''; });
  Object.keys(cfg).sort().forEach(function(k) { if (k !== 'status') base.push(k, row[cfg[k]] || ''); });
  return { base: JSON.stringify(base), status: row[idx.status], courierStatus: row[cfg.status], courier: row[cfg.nome], awb: row[cfg.awb], data: row[idx.data], feriados: snapshot.feriados };
}

function courierLembreteOperacaoBase_(op) {
  return JSON.stringify([op.agendaId, op.slot, op.referencia, op.courier, +new Date(op.geradoEm), op.geradoPor, op.gmailMessageId, +new Date(op.emailEnviadoEm)]);
}

// PINEX: o Formulario (courier "PINEX (Agendamento)") e o pedido de coleta; a PINEX responde com Coleta e Frete.
function courierLembretePinexFormulario_(op) {
  var courier = normText_(op && op.courier || '');
  return courier.indexOf('pinex') >= 0 && courier.indexOf('agendamento') >= 0;
}

// A Agenda guarda "Pinex" e a reconciliacao inativa o Formulario na edicao seguinte da linha por
// "Courier alterado na Agenda". Esse vinculo continua valido para cobrar a resposta; outros dados
// alterados no transporte aparecem na comparacao da base.
function courierLembreteOperacaoVigente_(op) {
  if (op.estado !== 'INATIVA') return true;
  return courierLembretePinexFormulario_(op) && op.inativacaoMotivo === 'Courier alterado na Agenda';
}

// Demais couriers: status Agendado aguardando confirmacao. PINEX: o monitor nao promove o Formulario a
// Agendado (courier diverge da Agenda); vale o pedido enviado ainda sem AWB (Frete) na Agenda.
function courierLembreteAguardando_(atual, op) {
  if (!courierLembretePinexFormulario_(op)) return AgendaServerRules_.courierIsAwaitingConfirmation(atual.courierStatus);
  if (String(atual.awb || '').trim()) return false;
  return ['naoagendado', 'pendente', 'docsgerados', 'agendado'].indexOf(AgendaServerRules_.courierStatusKey(atual.courierStatus)) >= 0;
}

// Os numeros colados na tela do Transporte ficam no registro do envio antes de chegar a Agenda.
function courierLembretePinexNumerosRecebidos_(item, op) {
  if (!courierLembretePinexFormulario_(op) || typeof transporteRegistroLer_ !== 'function') return false;
  var registro = transporteRegistroLer_(item.agendaId, item.slot).registro || {};
  return !!(String(registro.pinexColeta || '').trim() || String(registro.awb || '').trim());
}

function courierLembreteOperacaoAtual_(item, op) {
  var matches = transporteOperacoesRows_().filter(function(o) { return courierLembreteOperacaoVigente_(o) && o.agendaId === item.agendaId && o.slot === item.slot; });
  return matches.length === 1 && courierLembreteOperacaoBase_(matches[0]) === courierLembreteOperacaoBase_(op);
}

// lap (opcional): subetapas no log, na geracao do envio.
function courierLembreteRegistrarBase_(agendaId, slot, gerado, vinculoIniciadoEm, lap) {
  lap = lap || function() {};
  // Chamado somente durante geração nova. Nunca preenche vínculos do histórico.
  // Registrar a base so usa a linha; a verificacao de horarios le os feriados depois.
  var snapshot = courierLembreteAgendaSnapshotDoId_(agendaId);
  lap('mo_base_ids_agenda');
  var atual = courierLembreteAgenda_(agendaId, slot, snapshot);
  lap('mo_base_linha');
  if (!atual) return;
  // Novo vinculo possui base propria; cobrancas antigas, inclusive incertas, permanecem intactas.
  var key = agendaId + ':' + slot + (vinculoIniciadoEm ? ':V' + new Date(vinculoIniciadoEm).getTime() : '');
  var item = courierLembreteRows_().filter(function(r) { return r.key === key; })[0];
  lap('mo_base_lembretes');
  if (item && ['TENTATIVA', 'ENVIADO', 'INCERTO'].indexOf(item.estado) >= 0) return;
  item = item || { key: key, agendaId: agendaId, slot: slot };
  item.gerado = gerado;
  item.base = atual.base;
  item.thread = '';
  item.message = '';
  courierLembreteSalvar_(item, 'BASE', 'Aguardando envio da solicitação');
  lap('mo_base_gravar');
}

function courierLembreteHoraLocal_(date) {
  return new Date(Utilities.formatDate(date, 'America/Sao_Paulo', "yyyy-MM-dd'T'HH:mm:ss") + 'Z');
}

function courierLembreteDiaUtil_(date, feriados) {
  var key = date.toISOString().slice(0, 10);
  return date.getUTCDay() !== 0 && date.getUTCDay() !== 6 && !feriados[key] && !feriados['--' + key.slice(5)];
}

function courierLembreteHorarioD1_(coletaIso, limiteTexto, feriados) {
  if (!/^(0[8-9]|1[0-7]):[0-5]\d$/.test(limiteTexto || '')) return null;
  var limite = new Date(coletaIso + 'T00:00:00Z');
  do { limite.setUTCDate(limite.getUTCDate() - 1); } while (!courierLembreteDiaUtil_(limite, feriados));
  var h = limiteTexto.split(':');
  limite.setUTCHours(Number(h[0]), Number(h[1]), 0, 0);
  return limite;
}

function courierLembreteVencido_(inicio, agora, coletaIso, config, feriados) {
  if (!courierLembreteDiaUtil_(agora, feriados) || agora.getUTCHours() < 8 || agora.getUTCHours() >= 18) return false;
  if (coletaIso <= agora.toISOString().slice(0, 10)) return false;
  var limite = courierLembreteHorarioD1_(coletaIso, config.lembreteLimite, feriados);
  return !!limite && agora >= limite;
}

function courierLembreteEmails_(value) {
  return (String(value || '').toLowerCase().match(/[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || []).filter(function(v, i, arr) { return arr.indexOf(v) === i; }).sort();
}

// Crēdo Cube é solicitada fora do cadastro da Marken; as demais caixas seguem os e-mails cadastrados.
function courierLembreteEnderecosCourier_(config) {
  var enderecos = [config.email, config.emailAmbiente, config.emailCongelado];
  if (normText_(config.nome).indexOf('marken') >= 0) enderecos.push('protocolos.credo@marken.com');
  return courierLembreteEmails_(enderecos.join(','));
}

function courierLembreteValidarConversa_(original, op, config, own) {
  var ref = transporteMonitorReferencia_(op.agendaId, op.slot);
  var from = courierLembreteEmails_(original.getFrom());
  var to = courierLembreteEmails_(original.getTo() + ',' + original.getCc());
  var couriers = courierLembreteEnderecosCourier_(config);
  // A solicitação pode vir de outro integrante da equipe. Gerado_Por identifica
  // a geração dos documentos; a conta efetiva do monitor envia a cobrança.
  if (!ref || from.length !== 1) return 'Remetente original não validado';
  if (!couriers.some(function(email) { return to.indexOf(email) >= 0; })) return 'Destinatário da courier não validado';
  if (!to.concat(from).some(function(email) { return own.indexOf(email) >= 0; })) return 'Conversa fora da conta monitorada';
  if (courierLembreteEmails_(original.getBcc()).length) return 'Conversa com cópia oculta — revisar destinatários';
  var reply = courierLembreteEmails_(original.getReplyTo());
  if (reply.some(function(email) { return from.concat(to).indexOf(email) < 0; })) return 'Endereço de resposta divergente';
  var body = original.getPlainBody();
  if (body.indexOf(ref) < 0 || original.isDraft() || original.isInTrash()) return 'Solicitação original não validada';
  // Regenerar documentos preserva o vínculo de envio já identificado. Valide
  // a data dessa mensagem, sem compará-la com a geração mais recente do PDF.
  var enviadoEm = +new Date(op.emailEnviadoEm);
  var mensagemEm = +original.getDate();
  if (!isFinite(enviadoEm) || !isFinite(mensagemEm) || Math.abs(mensagemEm - enviadoEm) > 1000) return 'Data do envio não validada';
  var messages = original.getThread().getMessages();
  if (messages.some(function(m) { return m.getId() !== original.getId() && m.getDate() >= original.getDate(); })) return 'Resposta ou nova mensagem recebida — revisar';
  return '';
}

function courierLembreteHtmlToPlain_(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function courierLembreteAssinaturaHtml_() {
  if (typeof getGmailSignature !== 'function') return '';
  try { return String(getGmailSignature() || '').trim(); } catch (e) { return ''; }
}

// Texto da cobranca (o da courier ou o padrao), sem assinatura nem rodape. vars: data, transporte, referencia e awb.
function courierLembreteMensagem_(config, vars, pinex) {
  var textoCustomizado = String(config.lembreteTexto || '').trim();
  var templatePinex = 'Prezados,\n\nAté o momento, não recebemos a confirmação do agendamento da coleta prevista para {data}, com os números de Coleta, Frete e Protocolo. Poderiam, por gentileza, enviá-los?\n\nPara mantermos o histórico centralizado e evitarmos desencontro de informações, pedimos que a confirmação, alteração ou cancelamento seja informada como resposta a este mesmo e-mail.\n\nAtenciosamente,';
  var template = textoCustomizado || (pinex ? templatePinex : '') || 'Prezados,\n\nAté o momento, não identificamos a confirmação da coleta prevista para {data} (AWB: {awb}). Poderiam, por gentileza, confirmar o agendamento?\n\nPara mantermos o histórico centralizado e evitarmos desencontro de informações, pedimos que qualquer confirmação, alteração ou cancelamento seja informada como resposta a este mesmo e-mail.\n\nAtenciosamente,';
  return template.replace(/\{(data|transporte|referencia|awb)\}/g, function(_, k) { return vars[k]; });
}

function courierLembreteTexto_(config, atual, op, original) {
  var textoCustomizado = String(config.lembreteTexto || '').trim();
  var vars = { data: atual.data, transporte: 'Transporte ' + ({ '1': 'I', '2': 'II', '3': 'III', '4': 'IV' }[op.slot]), referencia: op.referencia, awb: atual.awb || 'não informada' };
  var texto = courierLembreteMensagem_(config, vars, courierLembretePinexFormulario_(op)) + '\n\nRef. IPS: ' + op.referencia + '\n' + courierLembreteMarcador_(op.agendaId, op.slot);
  var assinaturaHtml = courierLembreteAssinaturaHtml_();
  var assinatura = courierLembreteHtmlToPlain_(assinaturaHtml);
  if (assinatura) {
    var marcador = '\n\nRef. IPS: ' + op.referencia;
    texto = texto.replace(marcador, '\n' + assinatura + marcador);
  } else if (!textoCustomizado) {
    texto = texto.replace('\n\nRef. IPS: ' + op.referencia, '\nEquipe IPS\n\nRef. IPS: ' + op.referencia);
  }
  return texto + courierLembreteOriginalTexto_(original);
}

function courierLembreteOriginalTexto_(original) {
  if (!original || typeof original.getPlainBody !== 'function') return '';
  var body = String(original.getPlainBody() || '').trim();
  if (!body) return '';
  var originalHeader = ['--- E-mail original completo ---'];
  if (typeof original.getSubject === 'function') originalHeader.push('Assunto: ' + String(original.getSubject() || '').trim());
  if (typeof original.getFrom === 'function') originalHeader.push('De: ' + String(original.getFrom() || '').trim());
  if (typeof original.getTo === 'function') originalHeader.push('Para: ' + String(original.getTo() || '').trim());
  if (typeof original.getCc === 'function' && String(original.getCc() || '').trim()) originalHeader.push('Cc: ' + String(original.getCc() || '').trim());
  return '\n\n' + originalHeader.join('\n') + '\n\n' + body + '\n--- Fim do e-mail original ---';
}

function courierLembreteReplyOptions_(original, texto) {
  var options = {};
  if (original && typeof original.getAttachments === 'function') {
    var attachments = original.getAttachments({ includeInlineImages: false, includeAttachments: true }) || [];
    if (attachments.length) options.attachments = attachments;
  }
  // O texto simples continua disponível, mas não é fonte do histórico HTML.
  var originalTexto = courierLembreteOriginalTexto_(original);
  var inicioOriginal = originalTexto && texto.slice(-originalTexto.length) === originalTexto ? texto.length - originalTexto.length : -1;
  var htmlOriginal = original && typeof original.getBody === 'function' ? String(original.getBody() || '').trim() : '';
  var prefixo = inicioOriginal >= 0 ? texto.slice(0, inicioOriginal) : texto;
  var rodape = prefixo.match(/\n\n(Ref\. IPS: [^\n]*\nCobrança IPS: [^\n]*)$/);
  if (rodape) prefixo = prefixo.slice(0, rodape.index);
  var assinaturaHtml = courierLembreteAssinaturaHtml_();
  var assinatura = courierLembreteHtmlToPlain_(assinaturaHtml);
  options.htmlBody = courierLembreteEscapeHtml_(prefixo);
  if (assinatura && prefixo) {
    var pos = prefixo.indexOf(assinatura);
    if (pos >= 0) {
      var antes = prefixo.slice(0, pos);
      var depois = prefixo.slice(pos + assinatura.length);
      options.htmlBody = courierLembreteEscapeHtml_(antes) + assinaturaHtml + courierLembreteEscapeHtml_(depois);
    }
  }
  if (rodape) {
    // Mesmo estilo discreto de transporteMonitorRefHtml_ no e-mail de agendamento.
    options.htmlBody += '<div style="margin-top:14px;font-size:9px;line-height:1.2;color:#9aa0a6">' + courierLembreteEscapeHtml_(rodape[1]) + '</div>';
  }
  if (inicioOriginal >= 0 && htmlOriginal) {
    var fimHeader = texto.indexOf('\n\n', inicioOriginal + 2);
    var historico = courierLembreteHistoricoHtml_(original, htmlOriginal);
    options.htmlBody += courierLembreteEscapeHtml_(texto.slice(inicioOriginal, fimHeader + 2)) + '<blockquote class="gmail_quote" style="margin:0 0 0 0.8ex;border-left:1px solid #ccc;padding-left:1ex">' + historico.html + '</blockquote>';
    if (Object.keys(historico.inlineImages).length) options.inlineImages = historico.inlineImages;
  } else if (inicioOriginal >= 0) {
    options.htmlBody += courierLembreteEscapeHtml_(originalTexto);
  }
  return options;
}

function courierLembreteEscapeHtml_(texto) {
  return String(texto || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
}

function courierLembreteHistoricoHtml_(original, html) {
  var imagens = Object.create(null);
  var ids = [];
  html.replace(/\bcid:([^"'\s<>]+)/gi, function(_, id) { if (ids.indexOf(id) < 0) ids.push(id); return _; });
  if (!ids.length) return { html: html, inlineImages: imagens };
  // Content-ID é a identidade da imagem. Nomes/ordem de anexos não são únicos.
  // Leia o MIME somente quando houver CID; imagens de e-mail usam base64.
  if (typeof original.getRawContent !== 'function') throw new Error('Imagens do histórico indisponíveis — revisão necessária');
  var partes = String(original.getRawContent() || '').split(/(?:^|\r?\n)--[^\r\n]+(?:\r?\n|$)/);
  var porId = Object.create(null);
  partes.forEach(function(parte) {
    var separador = /\r?\n\r?\n/.exec(parte);
    if (!separador) return;
    var header = parte.slice(0, separador.index).replace(/\r?\n[ \t]+/g, ' ');
    var cid = /^Content-ID:\s*<([^>]+)>\s*$/im.exec(header);
    var tipo = /^Content-Type:\s*(image\/[a-z0-9.+-]+)/im.exec(header);
    if (!cid || !tipo || ids.indexOf(cid[1]) < 0) return;
    if (porId[cid[1]] || !/^Content-Transfer-Encoding:\s*base64\s*$/im.test(header)) throw new Error('Imagem do histórico ambígua ou não suportada — revisão necessária');
    var conteudo = parte.slice(separador.index + separador[0].length).replace(/\s/g, '');
    if (!conteudo || !/^[A-Za-z0-9+/]+={0,2}$/.test(conteudo)) throw new Error('Imagem do histórico inválida — revisão necessária');
    porId[cid[1]] = Utilities.newBlob(Utilities.base64Decode(conteudo), tipo[1], 'imagem-historico');
  });
  ids.forEach(function(id, n) {
    if (!porId[id]) throw new Error('Imagem do histórico não recuperada — revisão necessária');
    imagens['courierHistorico' + n] = porId[id];
  });
  return { html: html.replace(/\bcid:([^"'\s<>]+)/gi, function(_, id) { return 'cid:courierHistorico' + ids.indexOf(id); }), inlineImages: imagens };
}

function monitorarLembretesCourier(event) {
  codexAssertAdminOrInstalledTrigger_(event, 'monitorarLembretesCourier');
  return codexRunTrackedAutomation_('monitorarLembretesCourier', function() { return courierLembreteExecutar_(); });
}

function courierLembreteExecutar_() {
  var props = PropertiesService.getScriptProperties();
  var conta = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  if (props.getProperty('COURIER_LEMBRETES_ATIVO') !== 'true' || conta !== props.getProperty('COURIER_LEMBRETES_CONTA')) return { pausado: true };
  // Conta única autorizada: lock de usuário evita sobreposição sem bloquear a Agenda.
  var lock = LockService.getUserLock();
  if (!lock.tryLock(1000)) return { ocupado: true };
  try {
    var own = [conta].concat(GmailApp.getAliases().map(function(s) { return s.toLowerCase(); }));
    var configs = getAgendaCourierRows_();
    var ops = transporteOperacoesRows_().filter(courierLembreteOperacaoVigente_);
    var itens = courierLembreteRows_();
    var opsPorChave = courierLembreteIndexar_(ops, function(o) { return JSON.stringify([o.agendaId, o.slot]); });
    var configsPorNome = courierLembreteIndexar_(configs, function(c) { return normText_(c.nome); });
    var agenda = null;
    var enviados = 0;
    var tentativas = 0;
    var iniciou = Date.now();
    for (var n = 0; n < itens.length && tentativas < 5 && Date.now() - iniciou < 180000; n++) {
      var item = itens[n];
      if (['TENTATIVA', 'ENVIADO', 'INCERTO', 'REVISAO'].indexOf(item.estado) >= 0) continue;
      var matches = opsPorChave[JSON.stringify([item.agendaId, item.slot])] || [];
      var op = matches.length === 1 ? matches[0] : null;
      if (!op || !op.emailEnviadoEm || !op.gmailMessageId || +new Date(op.geradoEm) !== +new Date(item.gerado)) continue;
      if (!agenda) agenda = courierLembreteAgendaSnapshot_(false);
      var atual = courierLembreteAgenda_(item.agendaId, item.slot, agenda);
      if (!atual || !courierLembreteAguardando_(atual, op)) continue;
      if (AgendaServerRules_.isCancelled(atual.status) || AgendaServerRules_.isConcluded(atual.status) || AgendaServerRules_.isRescheduled(atual.status) || normText_(atual.status) !== 'agendado') continue;
      if (atual.base !== item.base) { courierLembreteSalvar_(item, 'REVISAO', 'Dados do transporte alterados — revisar'); continue; }
      var config = configsPorNome[normText_(atual.courier)] || [];
      if (config.length !== 1 || ['Simulação', 'Automático'].indexOf(config[0].lembreteModo) < 0) continue;
      config = config[0];
      if (item.estado === 'SIMULACAO' && config.lembreteModo === 'Simulação') continue;
      var coleta = parseAgendaDateAny_(atual.data);
      if (!coleta) continue;
      var coletaIso = Utilities.formatDate(coleta, 'America/Sao_Paulo', 'yyyy-MM-dd');
      if (!courierLembreteVencido_(courierLembreteHoraLocal_(new Date(op.emailEnviadoEm)), courierLembreteHoraLocal_(new Date()), coletaIso, config, atual.feriados)) continue;
      tentativas++;
      try {
        if (courierLembretePinexNumerosRecebidos_(item, op)) continue;
        var original = GmailApp.getMessageById(op.gmailMessageId);
        var motivo = courierLembreteValidarConversa_(original, op, config, own);
        var threadId = original.getThread().getId();
        if (itens.some(function(other) { return other.thread === threadId && ['TENTATIVA', 'ENVIADO', 'INCERTO'].indexOf(other.estado) >= 0; })) motivo = 'Já existe cobrança nesta conversa — revisar';
        if (motivo) { courierLembreteSalvar_(item, 'REVISAO', motivo, threadId); continue; }
        if (config.lembreteModo === 'Simulação') { courierLembreteSalvar_(item, 'SIMULACAO', 'Simulação: cobrança seria enviada', threadId); continue; }
        var reservado = codexWithDocumentLock_('courierLembreteReservar', function() {
          if (!courierLembreteOperacaoAtual_(item, op)) return false;
          var ledger = courierLembreteRows_().filter(function(r) { return r.key === item.key; });
          if (ledger.length !== 1 || ledger[0].base !== item.base || +new Date(ledger[0].gerado) !== +new Date(item.gerado) || ledger[0].estado !== item.estado) return false;
          item.row = ledger[0].row;
          var fresh = courierLembreteAgenda_(item.agendaId, item.slot);
          if (!fresh || fresh.base !== item.base || fresh.status !== atual.status || normText_(fresh.status) !== 'agendado' || !courierLembreteAguardando_(fresh, op)) return false;
          courierLembreteSalvar_(item, 'TENTATIVA', 'Envio em verificação; não repetir automaticamente', threadId);
          return true;
        });
        if (!reservado) continue;
        var texto = courierLembreteTexto_(config, atual, op, original);
        var replyOptions;
        try {
          replyOptions = courierLembreteReplyOptions_(original, texto);
        } catch (replyContentError) {
          courierLembreteSalvar_(item, 'REVISAO', 'Conteúdo ou anexos do e-mail original não puderam ser recuperados — revisar', threadId);
          Logger.log('Conteúdo original da cobrança ' + item.key + ': ' + String(replyContentError.message || replyContentError));
          continue;
        }
        // Preparar assinatura/anexos antes das últimas verificações diminui a janela de corrida.
        original = GmailApp.getMessageById(op.gmailMessageId);
        motivo = courierLembreteValidarConversa_(original, op, config, own);
        CODEX_AGENDA_COURIER_ROWS_CACHE_ = null;
        var configFinal = getAgendaCourierRows_().filter(function(c) { return normText_(c.nome) === normText_(atual.courier); });
        if (configFinal.length !== 1 || JSON.stringify(configFinal[0]) !== JSON.stringify(config)) motivo = 'Configuração da courier alterada — revisar';
        if (!motivo) {
          motivo = codexWithDocumentLock_('courierLembreteValidarEnvio', function() {
            if (props.getProperty('COURIER_LEMBRETES_ATIVO') !== 'true' || props.getProperty('COURIER_LEMBRETES_CONTA') !== conta) return 'Monitor pausado ou conta alterada antes do envio';
            if (!courierLembreteOperacaoAtual_(item, op)) return 'Operação do transporte alterada — revisar';
            var fresh = courierLembreteAgenda_(item.agendaId, item.slot);
            if (!fresh || fresh.base !== item.base || fresh.status !== atual.status || normText_(fresh.status) !== 'agendado' || !courierLembreteAguardando_(fresh, op)) return 'Dados ou status do transporte alterados — revisar';
            if (courierLembretePinexNumerosRecebidos_(item, op)) return 'Números da PINEX já informados';
            if (!courierLembreteVencido_(courierLembreteHoraLocal_(new Date(op.emailEnviadoEm)), courierLembreteHoraLocal_(new Date()), coletaIso, config, fresh.feriados)) return 'Horário de cobrança não permitido — revisar';
            return '';
          });
        }
        if (motivo) {
          courierLembreteSalvar_(item, 'REVISAO', motivo, threadId);
          continue;
        }
        CodexExternalEffects_.replyCourierReminder(original, texto, replyOptions);
        // replyAll retorna a mensagem original; só o e-mail enviado comprova o novo ID.
        var thread = GmailApp.getThreadById(threadId);
        thread.refresh();
        var sent = thread.getMessages().filter(function(m) {
          return m.getId() !== original.getId() && !m.isDraft() && m.getDate() >= original.getDate() && own.indexOf(courierLembreteEmails_(m.getFrom())[0]) >= 0 && m.getPlainBody().indexOf(courierLembreteMarcador_(item.agendaId, item.slot)) >= 0;
        });
        if (sent.length === 1) {
          courierLembreteSalvar_(item, 'ENVIADO', 'Cobrança enviada', threadId, sent[0].getId());
          enviados++;
        } else courierLembreteSalvar_(item, 'INCERTO', 'Envio a verificar — não repetir automaticamente', threadId);
      } catch (e) {
        // A disputa de lock antes da reserva é transitória: nenhum envio foi
        // iniciado, então deixe o item elegível para o próximo ciclo do gatilho.
        if (item.estado !== 'TENTATIVA' && typeof codexIsDocumentLockBusyError_ === 'function' && codexIsDocumentLockBusyError_(e)) {
          Logger.log('Cobrança courier ' + item.key + ': bloqueio temporário antes da reserva; será reavaliada no próximo ciclo.');
          continue;
        }
        // Timeout pode ocorrer após Gmail aceitar a mensagem. Nunca reenvia a tentativa.
        courierLembreteSalvar_(item, item.estado === 'TENTATIVA' ? 'INCERTO' : 'REVISAO', 'Falha na verificação ou envio — revisão necessária');
        Logger.log('Cobrança courier ' + item.key + ': ' + String(e.message || e));
      }
    }
    return { enviados: enviados, verificados: tentativas };
  } finally { lock.releaseLock(); }
}

// Rodape da cobranca. Usa agenda e slot, nunca a chave do registro: a do vinculo novo leva um sufixo que o e-mail nao tem.
function courierLembreteMarcador_(agendaId, slot) {
  return 'Cobrança IPS: ' + agendaId + ':' + slot;
}

// Registro que vale para o transporte: o do vinculo mais recente (documentos refeitos num vinculo novo criam outra linha).
function courierLembreteUltimo_(rows, agendaId, slot) {
  function gerado(r) { return +new Date(r.gerado) || 0; }
  return (rows || []).reduce(function(atual, r) {
    if (r.agendaId !== agendaId || r.slot !== slot) return atual;
    return !atual || gerado(r) > gerado(atual) ? r : atual;
  }, null);
}

function courierLembreteEstadoTexto_(item) {
  if (item.estado === 'ENVIADO') return 'Cobrança enviada em ' + Utilities.formatDate(new Date(item.atualizado), 'America/Sao_Paulo', 'dd/MM HH:mm');
  if (['TENTATIVA', 'INCERTO'].indexOf(item.estado) >= 0) return 'Envio a verificar — não repetir';
  if (item.estado === 'REVISAO' || item.estado === 'SIMULACAO') return item.detalhe;
  return 'Aguardando confirmação';
}

// Situacao da cobranca por transporte, para Acompanhar: { 'agendaId|slot': { estado, texto } }.
function courierLembreteResumo_(rows) {
  var out = {};
  (rows || []).forEach(function(r) {
    var chave = r.agendaId + '|' + r.slot;
    if (!r.agendaId || out[chave]) return;
    var item = courierLembreteUltimo_(rows, r.agendaId, r.slot);
    out[chave] = { estado: item.estado, texto: courierLembreteEstadoTexto_(item) };
  });
  return out;
}

/**
 * Cobranca manual ("Cobrar agora", em Acompanhar): responde a todos na ultima mensagem da conversa com a courier, pela
 * conta de quem clica, com o mesmo texto da cobranca automatica. Vale do pedido ate o dia da coleta, em qualquer horario.
 * O registro em Courier_Lembretes passa a ENVIADO: o monitor nao cobra de novo.
 */
var COURIER_COBRANCA_TENTATIVA_MIN_ = 10;

function courierCobrancaDados_(row, slotInfo) {
  var dados = transporteCancelamentoDadosLinha_(row, slotInfo, transporteCancelamentoHoje_());
  var pinex = !dados.erro && transporteEnvioFamiliaPinex_(dados.courier);
  if (dados.erro || transporteConfirmadoStatus_(dados.status) || (pinex && dados.awb)) {
    return { conflito: true, erro: 'Este transporte não aguarda mais a resposta da courier (status ou data mudou). Atualize a lista.' };
  }
  return dados;
}

// Identifica o registro visto na previa: se outra pessoa (ou o monitor) cobrar antes da confirmacao, a versao muda.
function courierCobrancaVersao_(item) {
  return item ? [item.key, item.estado, +new Date(item.atualizado) || 0].join('|') : '';
}

function courierCobrancaEmAndamento_(item) {
  return !!item && item.estado === 'TENTATIVA' && Date.now() - (+new Date(item.atualizado) || 0) < COURIER_COBRANCA_TENTATIVA_MIN_ * 60000;
}

function courierCobrancaPreparar_(agendaId, slotInfo) {
  var lido = transporteCancelamentoLerLinha_(agendaId, getAgendaSheetForRead_());
  if (!lido) return { erro: 'Agendamento não encontrado.' };
  var dados = courierCobrancaDados_(lido.row, slotInfo);
  if (dados.erro) return dados;
  var config = transporteCancelamentoConfig_(dados.courier);
  if (!config) return { erro: 'Courier ' + dados.courier + ' não encontrada no cadastro de couriers.' };
  var item = courierLembreteUltimo_(courierLembreteRows_(), agendaId, slotInfo.slot);
  if (courierCobrancaEmAndamento_(item)) return { erro: 'Uma cobrança deste transporte está sendo enviada agora. Aguarde alguns minutos e atualize a lista.' };
  var conversa = transporteCancelamentoConversa_(dados, transporteOperacoesRows_(), config);
  if (conversa.semConversa) {
    return { erro: 'Não encontrei, no seu Gmail, a conversa deste transporte com a ' + dados.courier + '. A cobrança precisa sair de quem participa dela.' };
  }
  if (conversa.erro) return { erro: 'A courier ' + dados.courier + ' não tem e-mail cadastrado.' };
  if (conversa.jaEnviado) return { erro: 'O cancelamento desta coleta já foi pedido na conversa com a courier: não há o que cobrar.' };
  var texto = courierLembreteMensagem_(config, {
    data: dados.data, transporte: dados.slotRotulo, referencia: transporteMonitorReferencia_(agendaId, slotInfo.slot), awb: dados.awb || 'não informada'
  }, transporteEnvioFamiliaPinex_(dados.courier));
  return { dados: dados, config: config, item: item, conversa: conversa, texto: texto };
}

/** Previa da caixa "Cobrar agora". Somente leitura (sem lock). */
function getTransporteCobranca(agendaId, slot) {
  transporteAssertOperador_();
  agendaId = String(agendaId || '').trim();
  var slotInfo = transporteCancelamentoSlot_(slot);
  if (!agendaId || !slotInfo) return { erro: 'Transporte não informado.' };
  var p = courierCobrancaPreparar_(agendaId, slotInfo);
  if (p.erro) return p;
  var m = p.conversa.mensagem;
  var daCourier = courierLembreteEnderecosCourier_(p.config).indexOf(courierLembreteEmails_(m.getFrom())[0]) >= 0;
  return {
    ok: true, dados: p.dados, mensagemId: m.getId(), versao: courierCobrancaVersao_(p.item), assunto: String(m.getSubject() || ''),
    de: String(m.getFrom() || ''), recebidaEm: m.getDate().toISOString(), destinatarios: p.conversa.destinatarios, texto: p.texto,
    // A courier ja respondeu: a mensagem pode ser a confirmacao que o monitor nao reconheceu.
    courierRespondeu: daCourier,
    cobradaEm: p.item && p.item.estado === 'ENVIADO' ? new Date(p.item.atualizado).toISOString() : '',
    cobrancaIncerta: !!p.item && ['TENTATIVA', 'INCERTO'].indexOf(p.item.estado) >= 0
  };
}

function cobrarCourierTransporte(agendaId, slot, mensagemId, versao) {
  var access = transporteAssertOperador_();
  codexAssertCanWrite_('cobrarCourierTransporte', 'Agenda', agendaId);
  agendaId = String(agendaId || '').trim();
  var slotInfo = transporteCancelamentoSlot_(slot);
  if (!agendaId || !slotInfo) return { erro: 'Transporte não informado.' };
  // Conversa e corpo fora do lock (Gmail); a Agenda e o registro da cobranca sao revalidados dentro dele.
  var p = courierCobrancaPreparar_(agendaId, slotInfo);
  if (p.erro) return p;
  var mensagem = p.conversa.mensagem;
  if (mensagem.getId() !== String(mensagemId || '').trim()) {
    return { conflito: true, erro: 'Chegou um e-mail novo nesta conversa. Abra a cobrança de novo e leia a mensagem mais recente.' };
  }
  var corpo = transporteCancelamentoCorpo_(p.texto, p.dados, mensagem, courierLembreteMarcador_(agendaId, slotInfo.slot));
  var threadId = mensagem.getThread().getId();
  var quem = transporteEnvioUsuario_(access);
  var reserva = codexWithDocumentLock_('cobrarCourierTransporte', function() {
    var atual = transporteCancelamentoLerLinha_(agendaId, getAgendaSheet_());
    if (!atual) return { erro: 'Agendamento não encontrado.' };
    var dados = courierCobrancaDados_(atual.row, slotInfo);
    if (dados.erro) return dados;
    if (dados.status !== p.dados.status || dados.data !== p.dados.data || normalizarAwbCourier_(dados.awb) !== normalizarAwbCourier_(p.dados.awb) ||
        normText_(dados.courier) !== normText_(p.dados.courier)) {
      return { conflito: true, erro: 'O transporte mudou enquanto a caixa estava aberta. Atualize a lista.' };
    }
    var item = courierLembreteUltimo_(courierLembreteRows_(), agendaId, slotInfo.slot);
    if (courierCobrancaVersao_(item) !== String(versao || '')) {
      return { conflito: true, erro: 'A situação da cobrança mudou enquanto a caixa estava aberta. Atualize a lista antes de cobrar de novo.' };
    }
    // Sem registro (envio nao vinculado): cria um proprio, para a tela mostrar a cobranca e outra pessoa nao repetir.
    item = item || { key: agendaId + ':' + slotInfo.slot + ':M' + Date.now(), agendaId: agendaId, slot: slotInfo.slot, gerado: new Date(), base: '' };
    courierLembreteSalvar_(item, 'TENTATIVA', 'Cobrança manual em envio por ' + quem, threadId);
    return { item: item };
  });
  if (reserva.erro) return reserva;
  try {
    CodexExternalEffects_.replyAll(mensagem, corpo.plano, corpo.options);
  } catch (erroEnvio) {
    // O Gmail pode ter aceitado a mensagem antes do erro: nao libera a cobranca automatica.
    courierLembreteSalvar_(reserva.item, 'INCERTO', 'Falha no envio da cobrança manual — revisão necessária', threadId);
    Logger.log('Cobrança manual ' + reserva.item.key + ': ' + String(erroEnvio.message || erroEnvio));
    return { conflito: true, erro: 'O Gmail não confirmou o envio. Confira a conversa antes de cobrar de novo.' };
  }
  courierLembreteSalvar_(reserva.item, 'ENVIADO', 'Cobrança manual enviada por ' + quem, threadId);
  codexWriteAuditChanges_('Agenda', 'cobrarCourierTransporte', agendaId, [{
    field: slotInfo.rotulo + ' - Cobrança', oldValue: '', newValue: 'Enviada'
  }], 'Cobrança manual à courier por e-mail (resposta à mensagem ' + mensagem.getId() + ')' + (p.dados.awb ? ' | AWB ' + p.dados.awb : ''));
  return { ok: true, agendaId: agendaId, slot: slotInfo.slot };
}

function courierLembreteAnotarPendencias_(pendencias) {
  if (!pendencias || !pendencias.length) return;
  var rows = courierLembreteRows_();
  (pendencias || []).forEach(function(p) {
    var slot = { 'Transporte I': '1', 'Transporte II': '2', 'Transporte III': '3', 'Transporte IV': '4' }[p.slot];
    var item = courierLembreteUltimo_(rows, p.agendaId, slot);
    p.lembreteStatus = item ? courierLembreteEstadoTexto_(item) : 'Cobrança manual — sem vínculo rastreável';
  });
}
