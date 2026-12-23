/**
 * Preparo de um envio de Transporte para a tela passo a passo (perfis que editam).
 *
 * Fonte unica: o registro do envio em Transporte_Registros (TransporteRegistros.gs), montado a
 * partir da Agenda. Nenhuma funcao daqui abre a planilha de Transporte. As escritas na Agenda e
 * em planilhas auxiliares acontecem em locks curtos; PDF e rascunho ficam fora do lock, com
 * recuperacao por token (transporteGeneration*). Ver docs/TRANSPORTE_LOCK_POR_ENVIO.md.
 */

// Planilha de Transporte "vazia": quem pergunta por abas do modelo recebe null, nunca a real.
function transporteEnvioSsVazio_() {
  return transporteEmailPlanilhaMemoria_({});
}

/* ---------- Resposta da PINEX ---------- */

/**
 * Le a linha de confirmacao da PINEX, por exemplo:
 * "Confirmação de agendamento - Coleta: 78429 - Frete: 94624 - Protocolo: MB12C0224 - Data da coleta: 11/03/2026".
 * Coleta com 5 ou 6 digitos. Devolve { ok, coleta, frete, protocolo, dataColeta (yyyy-MM-dd), faltando[] }.
 */
function transportePinexParseResposta_(texto) {
  texto = String(texto === null || texto === undefined ? '' : texto);
  function pegar(re) { var m = re.exec(texto); return m ? String(m[1]).trim() : ''; }
  var coleta = pegar(/Coleta\s*:\s*(\d{5,6})(?!\d)/i);
  var frete = pegar(/Frete\s*:\s*(\d+)/i);
  var protocolo = pegar(/Protocolo\s*:\s*([A-Za-z0-9]+)/i);
  var data = /Data\s+da\s+coleta\s*:\s*(\d{2})\/(\d{2})\/(\d{4})/i.exec(texto);
  var faltando = [];
  if (!coleta) faltando.push('Coleta (5 ou 6 dígitos)');
  if (!frete) faltando.push('Frete');
  if (!protocolo) faltando.push('Protocolo');
  if (!data) faltando.push('Data da coleta');
  return {
    ok: !faltando.length, coleta: coleta, frete: frete, protocolo: protocolo,
    dataColeta: data ? data[3] + '-' + data[2] + '-' + data[1] : '', faltando: faltando
  };
}

/* ---------- Ultima AWB do estudo (passo AWB) ---------- */

/**
 * Ultima AWB usada no estudo com a courier (MARKEN e DHL Ambiente: pacote recebido no inicio do
 * estudo). Leitura sem lock de AWB_Utilizadas; nao altera a aba.
 */
function transporteAwbUltimaDoEstudo_(projeto, courier, temperatura) {
  // DHL: so o Ambiente usa AWB do pacote do estudo; a do congelado vem na resposta da courier e nao serve de dica.
  var soAmbiente = transporteIsDhl_(transporteNormalizeCourierFromCodex_(courier));
  if (soAmbiente && transporteNormalizeTemperaturaFromCodex_(temperatura) !== 'AMBIENTE') return null;
  var sh = getCodexSpreadsheet_().getSheetByName('AWB_Utilizadas');
  if (!sh || sh.getLastRow() < 2) return null;
  var valores = sh.getRange(2, 1, sh.getLastRow() - 1, 11).getValues();
  var chaveProjeto = transporteParticipantKey_(transporteProjetoDisplay_(projeto));
  var chaveCourier = transporteNorm_(transporteNormalizeCourierFromCodex_(courier));
  for (var i = valores.length - 1; i >= 0; i--) {
    var linha = valores[i];
    if (transporteNorm_(transporteNormalizeCourierFromCodex_(linha[4])) !== chaveCourier) continue;
    if (soAmbiente && transporteNormalizeTemperaturaFromCodex_(linha[5]) !== 'AMBIENTE') continue;
    if (transporteParticipantKey_(transporteProjetoDisplay_(linha[7])) !== chaveProjeto) continue;
    return { awb: String(linha[0] || ''), data: linha[8] instanceof Date ? linha[8].toISOString() : String(linha[8] || ''), temperatura: String(linha[5] || '') };
  }
  return null;
}

function getTransporteAwbUltima(projeto, courier, temperatura) {
  transporteAssertOperador_();
  return { ok: true, ultima: transporteAwbUltimaDoEstudo_(projeto, courier, temperatura) };
}

/* ---------- Passos ---------- */

/**
 * PINEX tem duas fases no mesmo transporte da Agenda: (1) 'agendamento' - enviar o Formulario (PINEX (Agendamento))
 * por e-mail; (2) 'resposta' - aguardar a PINEX, que responde o e-mail com os numeros no titulo; (3) 'documentos' -
 * numeros informados, gerar os documentos da PINEX. A fase fica no registro e define a courier usada nos documentos.
 */
function transporteEnvioFamiliaPinex_(courier) {
  return transporteNorm_(courier).indexOf('pinex') >= 0;
}

function transporteEnvioAplicarFasePinex_(registro, anterior) {
  if (!registro || !transporteEnvioFamiliaPinex_(registro.courier)) return registro;
  var fase = 'agendamento';
  if (String(registro.pinexColeta || '').trim()) fase = 'documentos';
  else if ((registro.fasePinex || (anterior && anterior.fasePinex)) === 'resposta') fase = 'resposta';
  registro.fasePinex = fase;
  registro.courier = fase === 'documentos' ? 'PINEX' : 'PINEX (Agendamento)';
  return registro;
}

// Numero (1-based) do passo entre os passos do envio; 0 se o passo nao faz parte deles (ex.: concluido).
function transporteEnvioNumeroPasso_(registro, passo) {
  var indice = transporteEnvioPassos_(registro).indexOf(String(passo || ''));
  return indice >= 0 ? indice + 1 : 0;
}

// Grava o numero do passo e o total de passos do envio naquele momento ("Parou no passo Conferir · 1 de 4").
// Os dois saem da mesma lista: o total muda com o courier e com o que falta (AWB, PINEX, ANVISA).
function transporteEnvioMarcarPasso_(registro, passo) {
  var passos = transporteEnvioPassos_(registro);
  var indice = passos.indexOf(String(passo || ''));
  registro.passoNumero = indice >= 0 ? indice + 1 : 0;
  registro.passoTotal = indice >= 0 ? passos.length : 0;
  return registro;
}

function transporteEnvioInternacional_(registro) {
  var courier = transporteNormalizeCourierFromCodex_(registro.courier);
  if (courier === 'PINEX') return true;
  if (courier === 'OCASA') return transporteOcasaNeedsProforma_(registro.destino);
  return false;
}

/* ---------- Guia da OCASA (leitura e conferencia em TransporteGuiaOcasa.gs) ---------- */

var TRANSPORTE_GUIA_AWB_RE_ = /^PK2[A-Z0-9]{9}$/;

// guiaChave: os dados com que a guia foi conferida; guiaConferida: sim (PDF lido), parcial (so o assunto do e-mail) ou nao.
var TRANSPORTE_ENVIO_CAMPOS_GUIA_ = ['guiaChave', 'guiaConferida', 'guiaArquivoId', 'guiaArquivoNome'];

// A conferencia vale para estes dados: se a Agenda muda um deles, a guia e conferida de novo.
function transporteGuiaChave_(registro) {
  return [codexCourierNormalizeAwb_(registro.awb, 'OCASA'), transporteNorm_(registro.protocolo), transporteNormalizeTemperaturaFromCodex_(registro.temperatura),
    transporteNorm_(registro.destino), String(registro.dataEnvio || '').slice(0, 10)].join('|');
}

// OCASA antes dos documentos, com AWB digital ainda nao conferida com a guia (ou sem AWB). AWB antiga (T1234567) nao tem guia digital.
function transporteGuiaPendente_(registro) {
  if (!registro || transporteNormalizeCourierFromCodex_(registro.courier) !== 'OCASA' || registro.pdfArquivoId) return false;
  var awb = codexCourierNormalizeAwb_(registro.awb, 'OCASA');
  if (!awb) return true;
  return TRANSPORTE_GUIA_AWB_RE_.test(awb) && registro.guiaChave !== transporteGuiaChave_(registro);
}

// Recarregar a pagina, e nao so reabrir o envio: numa pagina aberta antes desta conferencia, o passo AWB ainda e o campo
// antigo, que grava a AWB sem a guia e voltaria ao mesmo erro.
function transporteGuiaExigirConferida_(registro) {
  if (transporteGuiaPendente_(registro)) throw new Error('Falta conferir a guia da OCASA. Atualize a página (F5) e abra este transporte de novo: ele volta no passo AWB, que confere a guia.');
}

// Trocar a AWB aqui ou na Agenda nao avisa a OCASA sobre a guia ja gerada no site dela: guarda a anterior em guiasTrocadas
// ate a pessoa dizer que resolveu.
function transporteGuiaMarcarTroca_(novo, anterior) {
  if (!novo || !anterior) return novo;
  var ocasa = transporteNormalizeCourierFromCodex_(novo.courier) === 'OCASA';
  var atual = ocasa ? codexCourierNormalizeAwb_(novo.awb, 'OCASA') : '';
  var lista = String(novo.guiasTrocadas || '').split(',').filter(Boolean);
  if (transporteNormalizeCourierFromCodex_(anterior.courier) === 'OCASA') lista.push(codexCourierNormalizeAwb_(anterior.awb, 'OCASA'));
  lista = lista.filter(function(awb, i) { return TRANSPORTE_GUIA_AWB_RE_.test(awb) && awb !== atual && lista.indexOf(awb) === i; });
  if (lista.length) novo.guiasTrocadas = lista.join(',');
  else delete novo.guiasTrocadas;
  return novo;
}

/**
 * Passos na ordem: Conferir -> [AWB ou Numeros PINEX, se faltar] -> Gerar -> Enviar.
 * (O passo ANVISA dos envios internacionais entra com o formulario, na Etapa 8.)
 */
function transporteEnvioPassos_(registro) {
  var courier = transporteNormalizeCourierFromCodex_(registro.courier);
  var passos = ['conferir'];
  // Aguardando a resposta da PINEX: o primeiro passo é colar os números.
  if (registro.fasePinex === 'resposta') return ['pinex_numeros', 'conferir', 'gerar', 'enviar'];
  var precisaAwb = courier !== 'PINEX (Agendamento)' && codexCourierRequiresAwb_(registro.courier, registro.temperatura) && !String(registro.awb || '').trim();
  // OCASA: o passo AWB tambem confere a guia de uma AWB que veio da Agenda.
  if (transporteGuiaPendente_(registro)) precisaAwb = true;
  if (courier === 'PINEX' && (precisaAwb || !String(registro.pinexColeta || '').trim())) passos.push('pinex_numeros');
  else if (precisaAwb) passos.push('awb');
  passos.push('gerar');
  // Envio internacional: depois de gerar, confere o formulario ANVISA e conclui; o envio a courier so vem depois
  // da GRU e do extrato (Aguardando peticionamento). Com a GRU pronta, so falta anexar e enviar.
  if (transporteEnvioInternacional_(registro) && !registro.peticionamentoEnviadoEm) return passos.concat(['anvisa']);
  if (registro.gruPronta) return ['enviar'];
  // Formulario ja enviado a quem peticiona e GRU ainda nao pronta: nao ha envio a courier. O unico passo e o ANVISA,
  // cuja conclusao e idempotente (nao reenvia o e-mail) e acerta o status da Agenda se ele nao chegou a mudar.
  if (registro.peticionamentoEnviadoEm) return ['anvisa'];
  return passos.concat(['enviar']);
}

/* ---------- Registro a partir da Agenda ---------- */

// Campos que a pessoa preenche no passo a passo e que a reconstrucao pela Agenda nao pode apagar.
var TRANSPORTE_ENVIO_CAMPOS_LOCAIS_ = ['agendadoPor', 'pinexAgendadoPor', 'responsavelEntrega', 'horaEnvio', 'solicitarCaixa',
  'pinexColeta', 'pinexProtocolo', 'observacoes', 'fasePinex', 'passoNumero', 'passoTotal', 'peticionamentoEnviadoEm', 'peticionamentoEnviadoPor', 'gruPronta', 'gruProntaEm', 'gruProntaPor',
  'geracaoToken', 'rascunhoAssunto', 'rascunhoDestinatarios', 'rascunhoCe', 'rascunhoPeticao', 'rascunhoGuia', 'pdfArquivoId', 'pdfArquivoNome', 'ceArquivoId', 'ceArquivoNome', 'peticaoArquivoId', 'peticaoArquivoNome',
  'invoiceAssinadaId', 'invoiceAssinadaNome', 'envioDesatualizadoEm', 'envioDesatualizadoPasso', 'guiasTrocadas',
  'reagendaDe', 'reagendaAwb', 'reagendaPara', 'dataAvisada', 'reagendaAvisadoEm'].concat(TRANSPORTE_ENVIO_CAMPOS_GUIA_);

// A Agenda mudou depois do passo Enviar: o e-mail que talvez ja tenha ido a courier traz os documentos anteriores.
// Fica no registro ate "Pronto, enviei" e nao entra no token da geracao (nao e dado do documento).
var TRANSPORTE_ENVIO_CAMPOS_DESATUALIZADO_ = ['envioDesatualizadoEm', 'envioDesatualizadoPasso'];

// Reagendamento em curso: data e AWB que a courier ainda tem e a data nova. Entram no e-mail; saem no "Pronto, enviei".
var TRANSPORTE_ENVIO_CAMPOS_REAGENDA_ = ['reagendaDe', 'reagendaAwb', 'reagendaPara'];
// Ultimo reagendamento avisado: a data que a courier passou a ter e desde quando uma confirmacao vale para ela
// (courierConfirmacaoAposReagendamento_). Nao sao dados do documento.
var TRANSPORTE_ENVIO_CAMPOS_AVISADO_ = ['dataAvisada', 'reagendaAvisadoEm'];

/**
 * Marca no registro que a courier tem outra data (ou desfaz a marca, se a data voltou a que ela ja tem).
 * anterior: registro como estava gravado; dataAgenda: a data atual na Agenda. Devolve true se ha o que reagendar.
 */
function transporteReagendaMarcar_(registro, anterior, passo, statusTexto, dataAgenda) {
  var para = String(dataAgenda || '').slice(0, 10);
  var de = anterior && para ? transporteReagendaDe_({ passo: passo, dataEnvio: anterior.dataEnvio, dataAvisada: anterior.dataAvisada, reagendaDe: anterior.reagendaDe }, statusTexto, para) : '';
  if (!de) {
    TRANSPORTE_ENVIO_CAMPOS_REAGENDA_.forEach(function(campo) { delete registro[campo]; });
    return false;
  }
  var awb = String((anterior.reagendaDe ? anterior.reagendaAwb : anterior.awb) || '').trim();
  registro.reagendaDe = de;
  registro.reagendaPara = para;
  if (awb) registro.reagendaAwb = awb;
  else delete registro.reagendaAwb;
  return true;
}

function transporteReagendaAwbMudou_(registro) {
  var antiga = normalizarAwbCourier_(registro.reagendaAwb);
  return !!antiga && antiga !== normalizarAwbCourier_(registro.awb);
}

function transporteReagendaAviso_(registro) {
  var texto = 'Reagendamento: a courier ainda tem a coleta em ' + transporteReagendaBr_(registro.reagendaDe) + ', e a Agenda está em ' + transporteReagendaBr_(registro.reagendaPara) + '. ';
  var courier = transporteNormalizeCourierFromCodex_(registro.courier);
  // Depois do peticionamento os documentos nao sao refeitos pelo app: a pessoa resolve com a courier e quem peticiona.
  if (registro.peticionamentoEnviadoEm) {
    return texto + 'Os documentos deste envio não são refeitos pelo app, porque o formulário ANVISA já foi enviado. Combine com quem peticiona, avise a courier da nova data e só então clique em "Pronto, enviei".';
  }
  if (courier === 'PINEX') return texto + 'A PINEX não tem rascunho: na conversa do agendamento, diga que é um reagendamento e envie os documentos novos.';
  if (transporteReagendaAwbMudou_(registro)) {
    return texto + 'Como a AWB mudou, o rascunho pede o cancelamento da coleta antiga (AWB ' + registro.reagendaAwb + ') e a nova coleta.';
  }
  return texto + 'O rascunho sai como reagendamento' + (String(registro.awb || '').trim() ? ', com a AWB ' + registro.awb + ' mantida. Se a courier não aceitar reagendar esta AWB, troque-a na Agenda antes de gerar os documentos.' : '.') +
    (courier === 'OCASA' ? ' A própria OCASA ajusta a data no site dela a partir desse e-mail; não é preciso mudar nada lá.' : '');
}

// Dados da geracao em curso (token de recuperacao, rascunho e PDF criados). Valem para um conjunto de dados: quando a
// Agenda muda e o preparo recomeca, sao descartados e a geracao seguinte nasce do zero.
var TRANSPORTE_ENVIO_CAMPOS_GERACAO_ = ['geracaoToken', 'rascunhoAssunto', 'rascunhoDestinatarios', 'rascunhoCe', 'rascunhoPeticao', 'rascunhoGuia', 'pdfArquivoId', 'pdfArquivoNome',
  'ceArquivoId', 'ceArquivoNome', 'peticaoArquivoId', 'peticaoArquivoNome', 'invoiceAssinadaId', 'invoiceAssinadaNome'];

// Campos que o navegador pode gravar por salvarTransporteEnvio. Os de controle (fase da PINEX, numero do passo,
// peticionamento, GRU) so mudam pelas rotas do servidor que os decidem.
var TRANSPORTE_ENVIO_CAMPOS_TELA_ = ['agendadoPor', 'pinexAgendadoPor', 'responsavelEntrega', 'horaEnvio', 'solicitarCaixa',
  'pinexColeta', 'pinexProtocolo', 'observacoes', 'awb'];

// Dados que vem da Agenda e entram nos documentos e no e-mail. Se mudam, o que ja foi conferido ou gerado nao vale mais.
var TRANSPORTE_ENVIO_CAMPOS_DOCUMENTO_ = ['dataEnvio', 'dataColeta', 'courier', 'temperatura', 'destino', 'awb', 'protocolo', 'paciente'];

function transporteEnvioDadosDocumentoMudaram_(antigo, novo) {
  if (!antigo || !novo) return false;
  function texto(valor) { return String(valor === null || valor === undefined ? '' : valor).trim(); }
  function materiais(registro) {
    return JSON.stringify(transporteGenerationCanonical_((registro.materiais || []).filter(function(m) { return m && m.ativo && m.material; })));
  }
  return TRANSPORTE_ENVIO_CAMPOS_DOCUMENTO_.some(function(campo) { return texto(antigo[campo]) !== texto(novo[campo]); }) ||
    materiais(antigo) !== materiais(novo);
}

function transporteEnvioMesclarLocais_(novo, antigo) {
  if (!antigo) return novo;
  TRANSPORTE_ENVIO_CAMPOS_LOCAIS_.forEach(function(campo) {
    if (String(antigo[campo] || '').trim()) novo[campo] = antigo[campo];
  });
  // A AWB da Agenda prevalece; a digitada no passo AWB so vale enquanto a Agenda nao tem uma.
  if (!String(novo.awb || '').trim() && String(antigo.awb || '').trim()) {
    novo.awb = antigo.awb;
    novo.pinexAwb = antigo.pinexAwb || antigo.awb;
  }
  return novo;
}

/**
 * Registro do envio montado so com a Agenda e os cadastros (mesmos passos do pre-preenchimento
 * pela Agenda, sem gravar na planilha de Transporte).
 */
// Transportes da visita que ainda faltam (preparar ou enviar), da mesma linha lida da Agenda. So para a tela do passo a
// passo saber a visita e o proximo transporte quando o envio nao vem do Para fazer (Agenda, Acompanhar). Nao e gravado.
function transporteEnvioTransportesVisita_(row) {
  try {
    var i = AGENDA_CFG.idx;
    return TRANSPORTE_TAREFAS_SLOTS_.filter(function(slot) {
      var cfg = i[slot[2]];
      if (!cfg || !isCourierNomeValidoAgenda_(String(row[cfg.nome] || '').trim())) return false;
      return ['', 'naoagendado', 'pendente', 'docsgerados'].indexOf(AgendaServerRules_.courierStatusKey(String(row[cfg.status] || ''))) >= 0;
    }).map(function(slot) { return { slot: slot[0], slotRotulo: slot[1] }; });
  } catch (erro) {
    // Auxiliar da tela: a abertura do envio nao depende dele.
    Logger.log('Transportes da visita nao calculados.');
    return [];
  }
}

function transporteEnvioMontarRegistro_(agendaId, slot) {
  // Subetapas de montar_agenda no log ([CODEX_PERF] getTransporteEnvio).
  var lap = transporteLapStart_('getTransporteEnvio');
  var contexto = montarContextoTransporteParaTransp_(agendaId, slot);
  // Visita e transportes dela para a tela (fora do registro gravado), so na abertura do envio.
  if (TRANSPORTE_ABERTURA_MEMO_ && contexto.evento) {
    var cfgSlot = { '1': 'courier1', '2': 'courier2', '3': 'courier3', '4': 'courier4' }[String(slot)];
    TRANSPORTE_ABERTURA_MEMO_.statusCourier = String(((cfgSlot && contexto.evento[cfgSlot]) || {}).status || '');
    TRANSPORTE_ABERTURA_MEMO_.visitaEnvio = { visita: String(contexto.evento.visita || '').trim(), transportes: contexto.evento.transportesVisita || [] };
  }
  lap('m_contexto');
  var payload = montarPayloadTransporteCodex(contexto.payload);
  lap('m_payload');
  var opcoes = { obrigatorio: false, participantes: [], adiarProjetoDisplay: true };
  try {
    opcoes.participantes = transporteReadParticipantesDireto_(contexto.leituraParticipantes);
  } catch (erro) {
    Logger.log('Cadastro de participantes indisponivel ao abrir o envio.');
  }
  lap('m_participantes');
  payload = transporteAtualizarRegistroPorAgenda_(payload, contexto.evento, opcoes);
  lap('m_atualizar');
  payload = transporteDerivarDadosParticipante_(payload, opcoes);
  lap('m_derivar');
  payload.protocolo = transporteProjetoDisplay_(payload.protocolo || '');
  lap('m_projeto');
  // Mesma aba e linha da leitura acima: a celula do transporte so e lida (nota da caixa).
  payload.caixaTransporte = transporteCaixaResolver_(transporteEnvioSsVazio_(), payload, false, contexto.agendaLeitura);
  lap('m_caixa');
  var caixaDef = transporteCaixaDef_(payload);
  // Nome e prazo da caixa para o aviso do Conferir (fora do snapshot gravado).
  payload.caixaInfo = caixaDef ? { nome: caixaDef.nome, prazoDiasUteis: caixaDef.prazoDiasUteis } : null;
  if (transporteNormalizeCourierFromCodex_(payload.courier) === 'MARKEN') {
    payload.solicitarCaixa = transporteSolicitarCaixaMarken_(payload, payload.solicitarCaixa);
    lap('m_caixa_marken');
  }
  var preparado = transporteRegistroPreparado_(payload);
  lap('m_preparado');
  return preparado;
}

function transporteEnvioAvisos_(registro) {
  var avisos = [];
  var courier = transporteNormalizeCourierFromCodex_(registro.courier);
  if (registro.reagendaDe) {
    avisos.push(transporteReagendaAviso_(registro));
  } else if (registro.envioDesatualizadoPasso === 'concluido') {
    avisos.push('Os dados mudaram na Agenda depois do e-mail à courier: ela recebeu os documentos anteriores. Gere os documentos de novo, envie o novo e-mail à courier avisando da correção e clique em "Pronto, enviei".');
  } else if (registro.envioDesatualizadoPasso) {
    avisos.push('Os dados mudaram na Agenda depois de gerar os documentos. Se o e-mail à courier já foi enviado, ela recebeu a versão anterior: gere de novo, envie o novo e-mail avisando da correção e clique em "Pronto, enviei".');
  }
  if (!String(registro.destino || '').trim()) avisos.push('Destino não definido na Agenda.');
  if (courier === 'PINEX' && String(registro.pinexColeta || '').trim() && !/^\d{5,6}$/.test(String(registro.pinexColeta))) {
    avisos.push('PINEX COL. N° deve conter 5 ou 6 dígitos.');
  }
  return avisos;
}

// Last call da OCASA para Caxias do Sul (CXJ), ambiente controlado 15-25 C: pedido de coleta ate 12h
// de dois dias uteis antes. Fonte: tabela de Last Calling Times do Welcome Pack da OCASA (17/11/2026).
var TRANSPORTE_OCASA_LAST_CALL_ = { diasUteis: 2, hora: 12 };

// Limite do pedido de coleta OCASA Ambiente, ou null. Dias uteis sem fim de semana nem feriados operacionais.
function transporteOcasaLastCall_(registro, feriados) {
  if (transporteNormalizeCourierFromCodex_(registro.courier) !== 'OCASA') return null;
  if (transporteNormalizeTemperaturaFromCodex_(registro.temperatura) !== 'AMBIENTE') return null;
  var data = transporteEmailData_(registro.dataEnvio);
  if (!(data instanceof Date) || isNaN(data.getTime())) return null;
  var limite = new Date(data.getFullYear(), data.getMonth(), data.getDate());
  var contados = 0;
  while (contados < TRANSPORTE_OCASA_LAST_CALL_.diasUteis) {
    limite.setDate(limite.getDate() - 1);
    if (isDiaOperacionalPendencia_(limite, feriados || {})) contados++;
  }
  limite.setHours(TRANSPORTE_OCASA_LAST_CALL_.hora, 0, 0, 0);
  return limite;
}

function transporteOcasaLastCallAviso_(registro, feriados, agora) {
  var limite = transporteOcasaLastCall_(registro, feriados);
  if (!limite) return '';
  var dias = ['dom.', 'seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.'];
  var texto = dias[limite.getDay()] + ', ' + ('0' + limite.getDate()).slice(-2) + '/' + ('0' + (limite.getMonth() + 1)).slice(-2);
  if ((agora || new Date()).getTime() > limite.getTime()) {
    return 'Passou o last call da OCASA (12h de ' + texto + ', 2 dias úteis antes da coleta). Peça a coleta e confirme com a OCASA se ela atende.';
  }
  return 'Last call da OCASA: peça a coleta até 12h de ' + texto + ' (2 dias úteis antes da coleta).';
}

// So OCASA Ambiente le os feriados; os demais envios abrem sem essa leitura.
// Documentos e rascunho gerados antes de a AWB ser exigida (DHL Ambiente): o e-mail iria com "AWB / Codigo: -".
// Com a AWB na Agenda, a reabertura volta ao Conferir e refaz os documentos.
function transporteEnvioAvisoSemAwb_(registro, passo) {
  if (passo !== 'enviar' || String(registro.awb || '').trim() || !codexCourierRequiresAwb_(registro.courier, registro.temperatura)) return [];
  return ['Os documentos e o rascunho estão sem o número da AWB, que a courier exige neste envio. Informe a AWB na Agenda e abra este transporte de novo para refazê-los antes de enviar.'];
}

function transporteEnvioAvisoLastCall_(registro, passo) {
  if (passo === 'concluido' || !transporteOcasaLastCall_(registro, {})) return [];
  var aviso = transporteOcasaLastCallAviso_(registro, getAgendaFeriadosPendenciasMap_());
  return aviso ? [aviso] : [];
}

// Acoes do Transporte: qualquer perfil que edita (admin ou user); somente leitura nao age.
// Sem auditoria por chamada, como no piloto: o registro do envio ja guarda quem fez cada passo.
// leitura (opcional): recebe em .users a aba Users lida nesta autorizacao, para reuso na mesma execucao.
function transporteAssertOperador_(leitura) {
  var access = codexAuthorizeWebAppRequest_(undefined, leitura);
  if (!access || !access.ok) throw new Error((access && access.message) || 'Acesso negado.');
  if (access.role !== 'admin' && access.role !== 'user') {
    throw new Error('Seu perfil é somente leitura. Esta ação do Transporte não está autorizada.');
  }
  return access;
}

// codexAuthorizeWebAppRequest_ entrega o e-mail em userEmail; email fica como fallback legado.
function transporteEnvioUsuario_(access) {
  var email = String(access && (access.userEmail || access.email) || '').trim().toLowerCase();
  if (!email) throw new Error('Usuário não identificado.');
  return email;
}

function transporteEnvioRespostaOcupado_(preparo, nomes) {
  var nome = (nomes && nomes[preparo.emPreparoPor]) || preparo.emPreparoPor;
  return { ok: false, motivo: 'EM_PREPARO', comPessoa: nome, comEmail: preparo.emPreparoPor,
    mensagem: 'Com ' + nome + ' agora. Este transporte está sendo preparado por outra pessoa.' };
}

/**
 * Abre (ou retoma) o envio: assume o preparo, le o registro e, enquanto os documentos ainda nao
 * foram gerados, reconstroi os dados da Agenda preservando o que a pessoa ja preencheu.
 */
function getTransporteEnvio(agendaId, slot) {
  // Etapas no log ([CODEX_PERF] getTransporteEnvio) para medir a abertura em producao.
  var lap = transporteLapStart_('getTransporteEnvio');
  var access = transporteAssertOperador_();
  lap('acesso');
  var usuario = transporteEnvioUsuario_(access);
  // Leituras repetidas desta abertura (Projetos, agendador) uma vez so; descartadas ao sair.
  TRANSPORTE_ABERTURA_MEMO_ = { usuario: { email: usuario, name: access.name || '', firstName: access.firstName || '' } };
  try {
    return transporteEnvioAbrir_(agendaId, slot, usuario, lap);
  } finally {
    TRANSPORTE_ABERTURA_MEMO_ = null;
  }
}

function transporteEnvioAbrir_(agendaId, slot, usuario, lap) {
  var claim = transporteEnvioReivindicar_(agendaId, slot, usuario);
  lap('reivindicar');
  if (!claim.ok) return transporteEnvioRespostaOcupado_({ emPreparoPor: claim.emPreparoPor }, transporteTarefasNomes_());
  // A linha ja foi lida dentro do lock da reivindicacao: sem segunda leitura da aba.
  var lido = { registro: claim.registro || null, passo: claim.passo || '', versao: claim.versao };
  // Com os documentos gerados, o registro e o que foi impresso: so volta a seguir a Agenda se ela mudou.
  var comDocumentos = !!lido.registro && ['anvisa', 'enviar', 'concluido', 'peticionando'].indexOf(lido.passo) >= 0;
  var registro = lido.registro;
  var versao = lido.versao;
  var passoInicial = lido.passo || 'conferir';
  var dadosAtualizados = false;
  var avisosAgenda = [];
  var montado = null;
  function statusCourier() { return String((TRANSPORTE_ABERTURA_MEMO_ && TRANSPORTE_ABERTURA_MEMO_.statusCourier) || ''); }
  if (comDocumentos) {
    try {
      montado = transporteEnvioAplicarFasePinex_(transporteEnvioMesclarLocais_(transporteEnvioMontarRegistro_(agendaId, slot), lido.registro), lido.registro);
      lap('montar_agenda');
    } catch (erroMontar) {
      // Sem a Agenda (linha removida, cadastro indisponivel), o envio abre como estava.
      Logger.log('Envio com documentos aberto sem comparar com a Agenda.');
      montado = null;
    }
    if (montado && transporteEnvioDadosDocumentoMudaram_(lido.registro, montado)) {
      if (lido.registro.peticionamentoEnviadoEm) {
        // O formulario ANVISA ja seguiu para quem peticiona: refazer e decisao de pessoas, nao do sistema.
        // Reagendamento: a marca fica no registro para o "Pronto, enviei" registrar que a courier foi avisada.
        var comMarca = Object.assign({}, lido.registro);
        if (transporteReagendaMarcar_(comMarca, lido.registro, lido.passo, statusCourier(), montado.dataEnvio) || lido.registro.reagendaDe) {
          registro = comMarca;
          if (JSON.stringify(comMarca) !== JSON.stringify(lido.registro)) {
            versao = transporteRegistroGravar_(agendaId, slot, comMarca, { versaoEsperada: lido.versao, usuario: usuario, passo: lido.passo }).versao;
          }
        }
        if (!registro.reagendaDe) avisosAgenda.push('Os dados deste transporte mudaram na Agenda depois do formulário ANVISA. Confira com quem peticiona antes de enviar à courier.');
      } else {
        comDocumentos = false;
      }
    }
  }
  if (!comDocumentos) {
    if (!montado) {
      montado = transporteEnvioMesclarLocais_(transporteEnvioMontarRegistro_(agendaId, slot), lido.registro);
      lap('montar_agenda');
      // Pedido de coleta a PINEX ja enviado fora do passo a passo (Transporte_Operacoes): comeca pelos numeros.
      if (transporteEnvioFamiliaPinex_(montado.courier) && (!montado.fasePinex || montado.fasePinex === 'agendamento') &&
          transporteTarefaPinexPedidos_(transporteOperacoesRows_())[agendaId + '|' + slot]) montado.fasePinex = 'resposta';
      montado = transporteEnvioAplicarFasePinex_(montado, lido.registro);
      lap('fase_pinex');
    }
    registro = transporteGuiaMarcarTroca_(montado, lido.registro);
    if (lido.registro && registro.fasePinex !== 'resposta') transporteReagendaMarcar_(registro, lido.registro, lido.passo, statusCourier(), registro.dataEnvio);
    if (!lido.passo && registro.fasePinex === 'resposta') passoInicial = 'pinex_numeros';
    // Ja conferido (ou com documentos) e a Agenda mudou: a pessoa confere de novo e os documentos sao refeitos.
    if (lido.registro && ['gerar', 'anvisa', 'enviar', 'concluido'].indexOf(lido.passo) >= 0 &&
        transporteEnvioDadosDocumentoMudaram_(lido.registro, registro)) {
      passoInicial = 'conferir';
      dadosAtualizados = true;
      TRANSPORTE_ENVIO_CAMPOS_GERACAO_.forEach(function(campo) { delete registro[campo]; });
      // Do passo Enviar em diante o e-mail pode ter ido a courier com os documentos antigos. A primeira marca vale.
      if (['enviar', 'concluido'].indexOf(lido.passo) >= 0 && !registro.envioDesatualizadoPasso) {
        registro.envioDesatualizadoEm = new Date().toISOString();
        registro.envioDesatualizadoPasso = lido.passo;
      }
    }
    // Parado no Gerar com o passo AWB por fazer: falta a AWB, ou a guia da OCASA nao foi conferida (a AWB mudou, ou o
    // preparo e anterior a estas exigencias).
    if (passoInicial === 'gerar' && transporteEnvioPassos_(registro).indexOf('awb') >= 0) passoInicial = 'awb';
    if (!lido.registro || dadosAtualizados || JSON.stringify(lido.registro) !== JSON.stringify(registro)) {
      transporteEnvioMarcarPasso_(registro, passoInicial);
      var gravado = transporteRegistroGravar_(agendaId, slot, registro, { versaoEsperada: lido.versao, usuario: usuario, passo: passoInicial });
      versao = gravado.versao;
      lap('gravar');
    }
  }
  return {
    ok: true, registro: registro, versao: versao, passo: passoInicial, passos: transporteEnvioPassos_(registro),
    internacional: transporteEnvioInternacional_(registro), avisos: transporteEnvioAvisos_(registro).concat(transporteEnvioAvisoLastCall_(registro, passoInicial), transporteEnvioAvisoSemAwb_(registro, passoInicial), avisosAgenda),
    // Os documentos anteriores, se existem, foram feitos com outros dados: o token de geracao foi descartado acima.
    dadosAtualizados: dadosAtualizados,
    // Visita e transportes que faltam nela, para a tela quando o envio nao vem do Para fazer (null sem leitura da Agenda).
    visitaEnvio: (TRANSPORTE_ABERTURA_MEMO_ && TRANSPORTE_ABERTURA_MEMO_.visitaEnvio) || null
  };
}

/**
 * Sinal de atividade da tela: renova o preparo de quem esta com o envio aberto (ou o retoma, se expirou e
 * ninguem assumiu). Outra pessoa com o preparo ativo: { ok: false, comPessoa }.
 */
function renovarPreparoTransporteEnvio(agendaId, slot) {
  var usuario = transporteEnvioUsuario_(transporteAssertOperador_());
  var posse = transporteEnvioReivindicar_(agendaId, slot, usuario);
  if (!posse.ok) return transporteEnvioRespostaOcupado_({ emPreparoPor: posse.emPreparoPor }, transporteTarefasNomes_());
  return { ok: true, versao: posse.versao };
}

var TRANSPORTE_ENVIO_PASSOS_VALIDOS_ = ['conferir', 'awb', 'pinex_numeros', 'gerar', 'anvisa', 'enviar', 'concluido'];

/**
 * Salva campos preenchidos pela pessoa e o passo atual. versao = a que a tela recebeu; conflito
 * recusa. campos: somente os de TRANSPORTE_ENVIO_CAMPOS_LOCAIS_ e a AWB (enquanto a Agenda nao tem).
 */
// opcoes.conferirAwb: passo AWB. Antes de gravar, confere se a AWB ja e de outro envio; se for, devolve o aviso
// (awbAviso) sem gravar, e a pessoa corrige ou confirma (nova chamada sem a conferencia). Uma chamada no caso comum,
// no lugar de getTransporteAwbAviso + salvar. A geracao continua recusando AWB duplicada.
function salvarTransporteEnvio(agendaId, slot, versao, campos, passo, opcoes) {
  var access = transporteAssertOperador_();
  var usuario = transporteEnvioUsuario_(access);
  var lido = null;
  if (opcoes && opcoes.conferirAwb && campos && String(campos.awb || '').trim()) {
    lido = transporteRegistroLer_(agendaId, slot);
    var aviso = null;
    try {
      if (lido.registro) aviso = transporteAwbAviso_(Object.assign({}, lido.registro, { awb: String(campos.awb).trim() }));
    } catch (erroAviso) {
      // O aviso e uma ajuda: sem ele, a AWB e gravada e a geracao faz a conferencia de sempre.
      Logger.log('Aviso de AWB nao conferido.');
    }
    if (aviso && aviso.text) return { ok: true, salvo: false, awbAviso: String(aviso.text), versao: lido.versao };
  }
  // Ir para o Gerar sem a guia so acontece numa pagina antiga: recusa aqui, antes de gravar, e nao so ao gerar.
  var salvo = transporteEnvioSalvar_(agendaId, slot, versao, campos, passo, usuario, passo === 'gerar' ? transporteGuiaExigirConferida_ : null, lido ? { lido: lido } : null);
  return { ok: true, versao: salvo.versao, passo: salvo.passo, passos: salvo.passos, perdeuPreparo: salvo.perdeuPreparo };
}

// Nucleo de salvarTransporteEnvio, tambem usado pelas rotas do servidor (resposta da PINEX, sair, concluir).
// antesDeGravar(registro) (opcional): ultima conferencia do registro ja mesclado; lanca para nao gravar nada.
// extras (opcional): { lido: a linha que a rota acabou de ler, para nao reler a aba (a versao e conferida na gravacao);
// liberarPreparo: encerra o preparo na mesma escrita, sem o lock de transporteEnvioLiberar_ }.
function transporteEnvioSalvar_(agendaId, slot, versao, campos, passo, usuario, antesDeGravar, extras) {
  extras = extras || {};
  campos = campos && typeof campos === 'object' ? campos : {};
  if (passo === null) passo = undefined; // google.script.run entrega null no lugar de undefined
  if (passo !== undefined && passo !== null && TRANSPORTE_ENVIO_PASSOS_VALIDOS_.indexOf(String(passo)) < 0) throw new Error('Passo inválido.');
  var lido = extras.lido || transporteRegistroLer_(agendaId, slot);
  if (!lido.registro) throw new Error('Abra o envio antes de salvar.');
  var registro = Object.assign({}, lido.registro);
  TRANSPORTE_ENVIO_CAMPOS_TELA_.forEach(function(campo) {
    if (campos[campo] !== undefined) registro[campo] = String(campos[campo] === null ? '' : campos[campo]).trim();
  });
  if (campos.awb !== undefined) {
    registro.awb = codexCourierNormalizeAwb_(registro.awb, registro.courier) || registro.awb;
    registro.pinexAwb = registro.awb;
    if (registro.awb) codexCourierAssertDocumentAwb_(registro.awb, registro.courier, registro.temperatura);
    transporteGuiaMarcarTroca_(registro, lido.registro);
  }
  // "Já resolvi" no aviso da guia trocada: a tela so apaga a lista, nunca a escreve.
  if (campos.guiasTrocadas !== undefined) delete registro.guiasTrocadas;
  if (registro.pinexColeta && !/^\d{5,6}$/.test(registro.pinexColeta)) throw new Error('PINEX COL. N° deve conter 5 ou 6 dígitos.');
  transporteEnvioAplicarFasePinex_(registro, lido.registro);
  if (passo !== undefined) transporteEnvioMarcarPasso_(registro, passo);
  if (registro.solicitarCaixa) registro.solicitarCaixa = transporteNormalizeSimNao_(registro.solicitarCaixa, transporteDefaultSolicitarCaixa_(registro.courier));
  if (typeof antesDeGravar === 'function') antesDeGravar(registro);
  var gravado = transporteRegistroGravar_(agendaId, slot, registro, { versaoEsperada: versao, usuario: usuario, passo: passo === undefined ? undefined : String(passo),
    liberarPreparo: !!extras.liberarPreparo });
  // registro: so para as rotas do servidor, que assim nao releem a aba depois de gravar.
  return { ok: true, versao: gravado.versao, passo: gravado.passo, passos: transporteEnvioPassos_(registro), perdeuPreparo: gravado.perdeuPreparo, registro: registro };
}

/**
 * Numeros da PINEX: Coleta vai em PINEX COL. Nº e Frete na AWB (HAWB = Frete e suposicao a confirmar no
 * primeiro envio PINEX real). dados = { coleta, awb }: so o numero da coleta; a AWB so quando o envio ainda
 * nao tem (a da Agenda prevalece). Se a pessoa colar a linha inteira da PINEX ("Coleta: 78429 - Frete: ...")
 * no campo, ou mandar texto (chamada antiga), os numeros sao lidos dela, com o Protocolo, e a data da coleta
 * e conferida com a do envio.
 */
function registrarRespostaPinexEnvio(agendaId, slot, versao, dados) {
  var usuario = transporteEnvioUsuario_(transporteAssertOperador_());
  var objeto = !!dados && typeof dados === 'object';
  var coleta = String(objeto ? dados.coleta || '' : dados || '').trim();
  var awb = objeto ? String(dados.awb || '').trim() : '';
  var leitura = null;
  if (!objeto || /coleta\s*:/i.test(coleta)) {
    leitura = transportePinexParseResposta_(coleta);
    if (!objeto && !leitura.ok) return { ok: false, mensagem: 'Não encontrei: ' + leitura.faltando.join(', ') + '. Cole a linha completa da PINEX.' };
    coleta = leitura.coleta;
    if (!awb) awb = leitura.frete;
  }
  if (!/^\d{5,6}$/.test(coleta)) return { ok: false, mensagem: 'O número da coleta da PINEX tem 5 ou 6 dígitos.' };
  var campos = { pinexColeta: coleta };
  if (awb) campos.awb = awb;
  if (leitura && leitura.protocolo) campos.pinexProtocolo = leitura.protocolo;
  // Uma leitura da aba (a do salvar): o registro gravado volta na resposta, sem reler antes nem depois.
  var salvo;
  try {
    salvo = transporteEnvioSalvar_(agendaId, slot, versao, campos, 'conferir', usuario, function(registro) {
      if (!String(registro.awb || '').trim()) throw transporteRegistroErro_('TRANSPORTE_PINEX_SEM_AWB', 'Informe também o Frete (AWB) da PINEX.');
    });
  } catch (erro) {
    if (erro && erro.code === 'TRANSPORTE_PINEX_SEM_AWB') return { ok: false, mensagem: erro.message, pedirAwb: true };
    throw erro;
  }
  var avisos = [];
  var dataEnvio = salvo.registro.dataEnvio ? String(salvo.registro.dataEnvio).slice(0, 10) : '';
  if (leitura && leitura.dataColeta && /^\d{4}-\d{2}-\d{2}$/.test(dataEnvio) && dataEnvio !== leitura.dataColeta) {
    avisos.push('A PINEX marcou a coleta para ' + leitura.dataColeta.split('-').reverse().join('/') + ', diferente da data do envio (' + dataEnvio.split('-').reverse().join('/') + ').');
  }
  return Object.assign({}, salvo, { leitura: leitura || { coleta: coleta, frete: salvo.registro.awb || '', protocolo: '' }, avisos: avisos });
}
