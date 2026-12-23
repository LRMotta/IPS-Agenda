/**
 * Tarefas de Transporte para a tela nova (todos os perfis leem; agir exige perfil que edita).
 *
 * Unidade da tarefa: a visita (agendaId). Uma visita com varios transportes e uma tarefa, com a
 * lista de transportes. Um transporte entra na lista "Para fazer" ate 7 dias uteis antes da data (TRANSPORTE_TAREFAS_JANELA_DIAS_UTEIS_)
 * (depois fica em "Mais adiante"); com caixa especial que tem prazo, a janela conta ate o "pedir ate" da caixa.
 * Documentos ja gerados e ainda nao enviados aparecem sempre, e tambem o transporte ja iniciado no passo a passo
 * (ex.: preparado antes das ferias), para a equipe ver em que passo esta e com quem.
 * Backup nao gera tarefa. Somente leitura: nao cria aba, nao adquire lock e nao escreve.
 */
var TRANSPORTE_TAREFAS_JANELA_DIAS_UTEIS_ = 7;
// "Cobrar agora" aparece um dia util antes da cobranca automatica (D-1 util, CourierLembretes.gs).
var TRANSPORTE_COBRAR_DIAS_UTEIS_ = 2;
// Status da Agenda em que um envio PINEX ainda pode aguardar os numeros (depois de Confirmado, o registro e antigo).
var TRANSPORTE_TAREFAS_STATUS_PINEX_RESPOSTA_ = ['naoagendado', 'pendente', 'docsgerados', 'agendado'];
// Envios com a data ja passada e sem desfecho: aparecem no Para fazer por estes dias corridos (como o alerta do
// Dashboard); o historico mais antigo nao volta para a lista.
var TRANSPORTE_VENCIDOS_JANELA_DIAS_ = 30;
var TRANSPORTE_TAREFAS_SLOTS_ = [['1', 'Transporte I', 'c1'], ['2', 'Transporte II', 'c2'], ['3', 'Transporte III', 'c3'], ['4', 'Transporte IV', 'c4']];

/**
 * Resumo do preparo de cada envio, em 1 leitura da aba (o JSON e lido por expressao regular, sem parse, e nao e devolvido).
 * Devolve { chave: { passo, versao, emPreparoPor, emPreparoDesde, fasePinex, gruPronta, passoNumero, passoTotal, peticionadoEm } }. Sem aba: {}. Nao altera schema.
 */
// lidas: a aba inteira vinda da leitura em lote do Para fazer (transporteTarefasLerAbas_); sem ela, le a aba.
function transporteRegistrosResumo_(lidas) {
  var valores;
  if (lidas) {
    if (lidas.length < 2) return {};
    valores = lidas;
  } else {
    var sh = transporteRegistrosSheetLeitura_();
    if (!sh) return {};
    var lastRow = sh.getLastRow();
    if (lastRow < 2) return {};
    // Uma leitura so (cabecalho + linhas): cada chamada ao Sheets tem custo fixo maior que o das celulas a mais.
    valores = sh.getRange(1, 1, lastRow, TRANSPORTE_REGISTROS_HEADERS_.length).getValues();
  }
  transporteRegistrosCabecalhosDe_(valores[0]);
  var out = {};
  for (var n = 1; n < valores.length; n++) {
    var linha = valores[n];
    var chave = String(linha[0] || '');
    if (!chave) continue;
    // Fase da PINEX, GRU e numero do passo vem do texto do JSON por expressao regular: sem parse e sem guardar o JSON.
    var dados = String(linha[3] || '');
    out[chave] = {
      passo: String(linha[4] || ''),
      versao: Number(linha[5]) || 0,
      // Quando e por quem o passo foi gravado: no "concluido", e o "Pronto, enviei" do passo a passo.
      atualizadoEm: linha[6] instanceof Date ? linha[6].toISOString() : String(linha[6] || ''),
      atualizadoPor: String(linha[7] || '').trim().toLowerCase(),
      emPreparoPor: String(linha[8] || '').trim().toLowerCase(),
      emPreparoDesde: linha[9] instanceof Date ? linha[9].toISOString() : String(linha[9] || ''),
      fasePinex: (/"fasePinex":"(\w+)"/.exec(dados) || [])[1] || '',
      gruPronta: /"gruPronta":true/.test(dados),
      passoNumero: Number((/"passoNumero":(\d+)/.exec(dados) || [])[1]) || 0,
      passoTotal: Number((/"passoTotal":(\d+)/.exec(dados) || [])[1]) || 0,
      // Data dos documentos e data ja avisada a courier: comparadas com a da Agenda (transporteReagendaDe_).
      dataEnvio: (/"dataEnvio":"(\d{4}-\d{2}-\d{2})/.exec(dados) || [])[1] || '',
      dataAvisada: (/"dataAvisada":"(\d{4}-\d{2}-\d{2})/.exec(dados) || [])[1] || '',
      reagendaDe: (/"reagendaDe":"(\d{4}-\d{2}-\d{2})/.exec(dados) || [])[1] || '',
      // Quando o formulario ANVISA foi enviado a quem peticiona: ha quantos dias espera a GRU e o extrato.
      peticionadoEm: (/"peticionamentoEnviadoEm":"([^"]+)"/.exec(dados) || [])[1] || ''
    };
  }
  return out;
}

/* ---------- Reagendamento: a data mudou na Agenda depois do pedido a courier ---------- */

/**
 * O pedido de coleta ja saiu? Pela Agenda (Agendado ou Confirmado, sem contar "Coletado") ou pelo "Pronto, enviei" que
 * o monitor ainda nao promoveu (Docs gerados). Sem o status (leitura indisponivel), vale o "Pronto, enviei".
 */
function transporteReagendaPedidoFeito_(statusTexto, passo) {
  if (!String(statusTexto || '').trim()) return passo === 'concluido';
  var status = AgendaServerRules_.courierStatusKey(statusTexto);
  if (status === 'confirmado') return normText_(statusTexto).indexOf('colet') < 0;
  return status === 'agendado' || (status === 'docsgerados' && passo === 'concluido');
}

/**
 * Data (yyyy-MM-dd) que a courier ainda tem, se for diferente da data da Agenda; '' se nao ha o que reagendar.
 * preparo: { passo, dataEnvio, dataAvisada, reagendaDe }, do resumo dos registros ou do proprio registro. A data dos
 * documentos so vale depois de gerados: antes disso ela e apenas a da ultima abertura do envio.
 */
function transporteReagendaDe_(preparo, statusTexto, dataAgendaIso) {
  if (!preparo || !dataAgendaIso) return '';
  var pendente = String(preparo.reagendaDe || '').slice(0, 10);
  // Reagendamento ja comecado (documentos refeitos, "Pronto, enviei" por fazer): o passo pode ser qualquer um.
  var feito = transporteReagendaPedidoFeito_(statusTexto, preparo.passo) ||
    (!!pendente && (!String(statusTexto || '').trim() || AgendaServerRules_.courierStatusKey(statusTexto) === 'docsgerados'));
  if (!feito) return '';
  var informada = pendente || (['enviar', 'concluido'].indexOf(preparo.passo) >= 0
    ? String(preparo.dataAvisada || preparo.dataEnvio || '').slice(0, 10) : '');
  return /^\d{4}-\d{2}-\d{2}$/.test(informada) && informada !== dataAgendaIso ? informada : '';
}

function transporteReagendaIso_(d) {
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
}

// yyyy-MM-dd -> dd/MM/yyyy (ou dd/MM), sem passar por Date nem fuso.
function transporteReagendaBr_(iso, curta) {
  var p = String(iso || '').slice(0, 10).split('-');
  return p.length === 3 ? p[2] + '/' + p[1] + (curta ? '' : '/' + p[0]) : '';
}

// A mesma regra para uma linha da Agenda. PINEX aguardando os numeros fica fora: o pedido dela segue outro fluxo.
function transporteReagendaDaLinha_(preparo, statusTexto, data, hoje, fasePinex) {
  if (!preparo || !data || data.getTime() < hoje.getTime() || fasePinex === 'resposta') return '';
  return transporteReagendaDe_(preparo, statusTexto, transporteReagendaIso_(data));
}

// Dias corridos entre o dia do instante ISO e hoje (meia-noite local); null sem data valida ou com data futura.
function transporteDiasDesde_(iso, hoje) {
  var d = iso ? new Date(iso) : null;
  if (!d || isNaN(d.getTime())) return null;
  d.setHours(0, 0, 0, 0);
  var dias = Math.round((hoje.getTime() - d.getTime()) / 86400000);
  return dias >= 0 ? dias : null;
}

// Vale mostrar "Cobrar agora"? Perto da coleta, ou antes disso quando a cobranca automatica nao vai resolver sozinha:
// envio sem vinculo ou cobranca com resultado a revisar. So a tela usa isto; a RPC aceita qualquer dia ate a coleta.
function transporteCobrarVisivel_(hoje, data, feriados, semVinculo, cobranca) {
  if (!data) return false;
  if (semVinculo || (cobranca && ['TENTATIVA', 'INCERTO', 'REVISAO'].indexOf(cobranca.estado) >= 0)) return true;
  return diasUteisAtePendencia_(hoje, data, feriados, TRANSPORTE_COBRAR_DIAS_UTEIS_) <= TRANSPORTE_COBRAR_DIAS_UTEIS_;
}

// Operacao ativa com PDF gerado e sem e-mail identificado/enviado.
function transporteTarefaDocsPendentes_(operacoes) {
  var porChave = {};
  (operacoes || []).forEach(function(op) {
    if (op.estado === 'INATIVA' || !op.pdfId || op.emailEnviadoEm || op.emailIdentificadoEm) return;
    porChave[op.agendaId + '|' + op.slot] = op;
  });
  return porChave;
}

/**
 * Envios com o e-mail de pedido de coleta vinculado (Gmail_Message_ID na operacao ativa). Sem vinculo, a cobranca
 * automatica e o cancelamento pela conversa nao acham o e-mail: em 30/11 os documentos foram gerados de novo 2 min
 * depois do envio, o monitor recusou o e-mail com o PDF anterior e a Marken nao foi cobrada, sem aviso na tela.
 */
function transporteTarefaEnviosVinculados_(operacoes) {
  var porChave = {};
  (operacoes || []).forEach(function(op) {
    if (op.estado !== 'INATIVA' && op.gmailMessageId) porChave[op.agendaId + '|' + op.slot] = true;
  });
  return porChave;
}

/**
 * PINEX: o pedido de coleta (Formulario, courier "PINEX (Agendamento)") ja saiu quando uma operacao dele teve o
 * e-mail identificado ou enviado. Vale mesmo inativada: a Agenda guarda "Pinex" e a reconciliacao da Agenda inativa
 * a operacao do Formulario na edicao seguinte da linha (por exemplo, ao lancar a AWB recebida da PINEX).
 */
function transporteTarefaPinexPedidos_(operacoes) {
  var porChave = {};
  (operacoes || []).forEach(function(op) {
    if (!transporteEnvioFamiliaPinex_(op.courier) || normText_(op.courier).indexOf('agendamento') < 0) return;
    if (op.emailEnviadoEm || op.emailIdentificadoEm) porChave[op.agendaId + '|' + op.slot] = true;
  });
  return porChave;
}

// Fase PINEX do registro; sem registro (ou parado no Formulario) e com o pedido ja enviado, a AWB da Agenda separa
// "aguardando os numeros" de "numeros recebidos, gerar os documentos".
function transporteTarefaFasePinex_(preparo, pedidoEnviado, awb) {
  var fase = (preparo && preparo.fasePinex) || '';
  if (pedidoEnviado && (!fase || fase === 'agendamento')) return String(awb || '').trim() ? 'documentos' : 'resposta';
  return fase;
}

function transporteTarefaTitulo_(situacoes, gruPronta) {
  if (situacoes.indexOf('reagendar') >= 0) return 'Reagendar com a courier';
  if (gruPronta && situacoes.indexOf('enviar_doc') >= 0 && situacoes.indexOf('preparar') < 0) return 'Anexar a GRU e o extrato e enviar à courier';
  var preparar = situacoes.filter(function(s) { return s === 'preparar'; }).length;
  if (preparar === 1) return 'Preparar o transporte';
  if (preparar > 1) return 'Preparar ' + preparar + ' transportes';
  if (situacoes.indexOf('pinex_pedir') >= 0) return 'Pedir a coleta à PINEX';
  if (situacoes.indexOf('pinex_numeros') >= 0) return 'Informar os números da PINEX';
  return 'Enviar o pedido de coleta à courier';
}

function transporteTarefaPrazoLabel_(horas) {
  if (horas === null || horas === undefined || !isFinite(Number(horas)) || Number(horas) > 24) return '';
  var h = Number(horas);
  if (h < 0) return 'Atrasada';
  if (h < 1) return 'Agora';
  if (h < 2) return 'Em 1h';
  return 'Em ' + Math.round(h) + 'h';
}

function transporteTarefaFmtData_(d) {
  return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear();
}

// Dia em que o transporte vira tarefa: o (janela + 1)o dia operacional mais recente ate a data.
function transporteTarefaDataVira_(data, feriados) {
  var cursor = new Date(data.getFullYear(), data.getMonth(), data.getDate());
  var achados = 0;
  for (var voltas = 0; voltas < 400; voltas++) {
    if (isDiaOperacionalPendencia_(cursor, feriados || {})) {
      achados++;
      if (achados === TRANSPORTE_TAREFAS_JANELA_DIAS_UTEIS_ + 1) return cursor;
    }
    cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - 1);
  }
  return cursor;
}

function transporteTarefaSemana_(data) {
  var segunda = new Date(data.getFullYear(), data.getMonth(), data.getDate() - ((data.getDay() + 6) % 7));
  var domingo = new Date(segunda.getFullYear(), segunda.getMonth(), segunda.getDate() + 6);
  return { chave: transporteTarefaFmtData_(segunda), rotulo: 'Semana de ' + transporteTarefaFmtData_(segunda).slice(0, 5) + ' a ' + transporteTarefaFmtData_(domingo).slice(0, 5), ordem: segunda.getTime() };
}

/**
 * Sem desfecho: coleta por agendar, com documentos gerados ou pedida sem confirmacao. Depois da data, esses status
 * saiam de todas as listas (Transporte e Pendencias) sem ninguem dizer o que aconteceu com as amostras.
 */
function transporteVencidoStatus_(statusTexto, awb) {
  return ['agendado', 'docsgerados'].indexOf(AgendaServerRules_.courierStatusKey(statusTexto)) >= 0 ||
    AgendaServerRules_.courierNeedsSchedule(statusTexto, awb);
}

/**
 * Acompanhamento de uma linha da Agenda (mesmas regras das Pendencias, sem nova leitura):
 * Backups nao agendados (qualquer data), transportes enviados e nao entregues (qualquer data) e
 * transportes agendados aguardando confirmacao (so de hoje em diante) e confirmados (qualquer data).
 */
function transporteAcompanharLinha_(r, ctx, saida, hoje, pinexPedidos, enviosVinculados) {
  var i = AGENDA_CFG.idx;
  var data = parseAgendaDateAny_(r[i.data]);
  if (data) data.setHours(0, 0, 0, 0);
  var passada = !!data && data.getTime() < hoje.getTime();
  var prazoHoras;
  var calculado = false;
  function base() {
    if (!calculado) { prazoHoras = prazoHorasPendenciaAgenda_(r[i.data], r[i.hora], ctx.feriados); calculado = true; }
    return {
      agendaId: String(r[i.id] || '').trim(), data: String(r[i.data] || ''), hora: String(r[i.hora] || ''),
      // Data numerica (meia-noite local) para a tela destacar dia, mes e dia da semana; null sem data valida.
      dataOrdem: data ? data.getTime() : null,
      hoje: !!data && data.getTime() === hoje.getTime(),
      prazoHoras: prazoHoras, prazoLabel: transporteTarefaPrazoLabel_(prazoHoras),
      participante: String(r[i.participante] || ''), projeto: String(r[i.projeto] || ''), visita: String(r[i.visita] || '')
    };
  }
  var backupNome = String(r[i.cb.nome] || '').trim();
  if (isCourierNomeValidoAgenda_(backupNome) && AgendaServerRules_.courierStatusKey(String(r[i.cb.status] || '')) === 'naoagendado') {
    saida.backups.push(Object.assign(base(), { slotRotulo: 'Backup', courier: backupNome, temperatura: String(r[i.cb.temp] || '').trim(),
      destino: String(r[i.cb.destino] || '').trim(), statusCourier: String(r[i.cb.status] || '').trim() }));
  }
  var backup2 = agendaBackup2FromRow_(r);
  if (isCourierNomeValidoAgenda_(backup2.nome) && AgendaServerRules_.courierStatusKey(backup2.status) === 'naoagendado') {
    saida.backups.push(Object.assign(base(), { slotRotulo: 'Backup II', courier: backup2.nome, temperatura: backup2.temperatura,
      destino: backup2.destino, statusCourier: backup2.status }));
  }
  TRANSPORTE_TAREFAS_SLOTS_.forEach(function(slot) {
    var cfg = i[slot[2]];
    var nome = String(r[cfg.nome] || '').trim();
    if (!isCourierNomeValidoAgenda_(nome)) return;
    var statusTexto = String(r[cfg.status] || '');
    var status = AgendaServerRules_.courierStatusKey(statusTexto);
    if (status === 'naoaplicavel') return;
    var awb = String(r[cfg.awb] || '').trim();
    if (passada && transporteVencidoStatus_(statusTexto, awb)) {
      var limite = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - TRANSPORTE_VENCIDOS_JANELA_DIAS_);
      if (data.getTime() < limite.getTime() || AgendaServerRules_.isRescheduled(r[i.status])) return;
      saida.vencidos.push(Object.assign(base(), { slot: slot[0], slotRotulo: slot[1], courier: nome, temperatura: String(r[cfg.temp] || '').trim(),
        destino: String(r[cfg.destino] || '').trim(), awb: awb, statusCourier: statusTexto.trim(), pedido: status === 'agendado', prazoHoras: null, prazoLabel: '' }));
      return;
    }
    var familiaPinex = transporteEnvioFamiliaPinex_(nome);
    var chavePinex = String(r[i.id] || '').trim() + '|' + slot[0];
    var fase = familiaPinex ? transporteTarefaFasePinex_((ctx.preparos || {})[chavePinex], !!(pinexPedidos || {})[chavePinex], awb) : '';
    // A courier tem outra data: nem "aguardando" nem "confirmada" valem. O envio volta ao Para fazer (Reagendar).
    if (transporteReagendaDaLinha_((ctx.preparos || {})[chavePinex], statusTexto, data, hoje, fase)) return;
    if (status === 'peticionamento') {
      // GRU e extrato pendentes: acompanhamento (a acao "GRU e extrato prontos" e dos autorizados a peticionar).
      saida.peticionamento.push(Object.assign(base(), { slot: slot[0], slotRotulo: slot[1], courier: nome, temperatura: String(r[cfg.temp] || '').trim(),
        destino: String(r[cfg.destino] || '').trim(), awb: awb, statusCourier: statusTexto,
        diasAguardando: transporteDiasDesde_(((ctx.preparos || {})[chavePinex] || {}).peticionadoEm, hoje) }));
    } else if (status === 'enviado') {
      // Dias corridos desde a data do envio na Agenda (null sem data valida ou com data futura).
      var diasDesdeEnvio = data && data.getTime() <= hoje.getTime() ? Math.round((hoje.getTime() - data.getTime()) / 86400000) : null;
      saida.transito.push(Object.assign(base(), { slot: slot[0], slotRotulo: slot[1], courier: nome, temperatura: String(r[cfg.temp] || '').trim(),
        destino: String(r[cfg.destino] || '').trim(), awb: awb, trackingUrl: agendaTrackingUrl_(awb, nome), statusCourier: statusTexto,
        diasDesdeEnvio: diasDesdeEnvio,
        // A data e a do envio, ja feito: nao ha prazo a cumprir. Como no cartao "AWB enviada nao entregue" das
        // Pendencias (sem prioridade), o item em transito nunca fica vermelho nem "Atrasada".
        prazoHoras: null, prazoLabel: '' }));
    } else if (familiaPinex && fase === 'resposta' && !passada && TRANSPORTE_TAREFAS_STATUS_PINEX_RESPOSTA_.indexOf(status) >= 0) {
      // Como na tarefa: um registro parado em "resposta" nao esconde o transporte ja Confirmado (vai para Confirmadas).
      saida.pinex.push(Object.assign(base(), { podeCobrar: !awb && transporteCobrarVisivel_(hoje, data, ctx.feriados, false, (ctx.cobrancas || {})[chavePinex]), cobranca: (ctx.cobrancas || {})[chavePinex] || null, slot: slot[0], slotRotulo: slot[1], courier: nome, temperatura: String(r[cfg.temp] || '').trim(),
        destino: String(r[cfg.destino] || '').trim(), awb: awb, statusCourier: statusTexto, podeCancelar: !!data }));
    } else if (status === 'agendado' && !passada) {
      var aguardando = Object.assign(base(), { slot: slot[0], slotRotulo: slot[1], courier: nome, temperatura: String(r[cfg.temp] || '').trim(),
        destino: String(r[cfg.destino] || '').trim(), awb: awb, statusCourier: statusTexto, podeCancelar: !!data });
      // PINEX fica fora: o pedido dela e o Formulario, cobrado pelo proprio vinculo enquanto aguarda os numeros.
      aguardando.cobranca = (ctx.cobrancas || {})[chavePinex] || null;
      if (!familiaPinex && enviosVinculados && !enviosVinculados[chavePinex]) aguardando.envioSemVinculo = true;
      aguardando.podeCobrar = !(familiaPinex && awb) && transporteCobrarVisivel_(hoje, data, ctx.feriados, aguardando.envioSemVinculo, aguardando.cobranca);
      saida.confirmacao.push(aguardando);
    } else if (status === 'confirmado' && normText_(statusTexto).indexOf('colet') < 0) {
      // Retirada confirmada pela courier e ainda nao feita (qualquer data): aba "Confirmadas". "Coletado" fica fora.
      // Marcar como enviada so a partir da data da visita; cancelar so de hoje em diante.
      // Sem prazo nem vermelho: a coleta esta combinada, nao ha nada atrasado a fazer.
      saida.confirmadas.push(Object.assign(base(), { slot: slot[0], slotRotulo: slot[1], courier: nome, temperatura: String(r[cfg.temp] || '').trim(),
        destino: String(r[cfg.destino] || '').trim(), awb: awb, trackingUrl: agendaTrackingUrl_(awb, nome), statusCourier: statusTexto,
        podeEnviar: !!data && data.getTime() <= hoje.getTime(), podeCancelar: !!data && !passada, prazoHoras: null, prazoLabel: '' }));
    }
  });
}

/**
 * Nucleo puro (testavel): linhas da Agenda + operacoes + resumo dos preparos -> tarefas.
 * ctx: { hoje: Date, feriados: map, linhas: [], operacoes: [], preparos: {}, agora: Date, nomes: { email: nome },
 *        cobrancas: { 'agendaId|slot': { estado, texto } } opcional (courierLembreteResumo_),
 *        caixasRegras: [] opcional (transporteCaixasRegras_; caixa com prazo antecipa a entrada no Para fazer) }.
 */
function transporteTarefasConstruir_(ctx) {
  var i = AGENDA_CFG.idx;
  var hoje = new Date(ctx.hoje.getFullYear(), ctx.hoje.getMonth(), ctx.hoje.getDate());
  var docs = transporteTarefaDocsPendentes_(ctx.operacoes);
  var pinexPedidos = transporteTarefaPinexPedidos_(ctx.operacoes);
  var enviosVinculados = transporteTarefaEnviosVinculados_(ctx.operacoes);
  var tarefas = [];
  var adiante = { transportes: 0, visitas: 0, primeiraData: '' };
  var primeiraAdiante = null;
  var adianteItens = [];
  var acompanhar = { peticionamento: [], confirmacao: [], pinex: [], transito: [], confirmadas: [], vencidos: [], backups: [] };
  (ctx.linhas || []).forEach(function(r) {
    var agendaId = String(r[i.id] || '').trim();
    if (!agendaId) return;
    if (AgendaServerRules_.isCancelled(normText_(r[i.status]))) return;
    transporteAcompanharLinha_(r, ctx, acompanhar, hoje, pinexPedidos, enviosVinculados);
    var data = parseAgendaDateAny_(r[i.data]);
    if (!data) return;
    data.setHours(0, 0, 0, 0);
    if (data.getTime() < hoje.getTime()) return;
    var dentro = diasUteisAtePendencia_(hoje, data, ctx.feriados, TRANSPORTE_TAREFAS_JANELA_DIAS_UTEIS_) <= TRANSPORTE_TAREFAS_JANELA_DIAS_UTEIS_;
    var transportes = [];
    var transportesAdiante = 0;
    TRANSPORTE_TAREFAS_SLOTS_.forEach(function(slot) {
      var cfg = i[slot[2]];
      var nome = String(r[cfg.nome] || '').trim();
      if (!isCourierNomeValidoAgenda_(nome)) return;
      var statusTexto = String(r[cfg.status] || '');
      var status = AgendaServerRules_.courierStatusKey(statusTexto);
      if (status === 'naoaplicavel') return;
      var awb = String(r[cfg.awb] || '').trim();
      var chaveEnvio = agendaId + '|' + slot[0];
      var situacao = '';
      var pedidoPinex = transporteEnvioFamiliaPinex_(nome) && !!pinexPedidos[chaveEnvio];
      var fasePinex = transporteEnvioFamiliaPinex_(nome) ? transporteTarefaFasePinex_(ctx.preparos[chaveEnvio], pedidoPinex, awb) : '';
      // Aguardando a resposta da PINEX: tarefa "Informar os números da PINEX" (o item tambem fica em Acompanhar).
      var pinexResposta = fasePinex === 'resposta' && TRANSPORTE_TAREFAS_STATUS_PINEX_RESPOSTA_.indexOf(status) >= 0;
      var preparoEnvio = ctx.preparos[chaveEnvio] || null;
      var reagendaDe = transporteReagendaDaLinha_(preparoEnvio, statusTexto, data, hoje, fasePinex);
      if (reagendaDe) situacao = 'reagendar';
      else if (pinexResposta) situacao = 'pinex_numeros';
      // Envio internacional parado no formulario ANVISA (por concluir, ou ja enviado sem o status da Agenda ter
      // mudado, por falha na troca): falta concluir o passo ANVISA, nao enviar a courier.
      else if (preparoEnvio && ['anvisa', 'peticionando'].indexOf(preparoEnvio.passo) >= 0 && status === 'docsgerados') situacao = 'preparar';
      // Status Agendado: o pedido de coleta ja saiu (o monitor so promove a Agendado ao achar o e-mail enviado). Um PDF
      // gerado depois disso, como o da DHL congelado com a WB recebida na resposta da courier, e para imprimir: sem tarefa.
      else if (docs[chaveEnvio] && ['naoagendado', 'pendente', 'docsgerados'].indexOf(status) >= 0) situacao = 'enviar_doc';
      // PINEX com o pedido de coleta ja enviado e a AWB recebida, sem documento pendente: "Docs gerados" e do
      // Formulario ja usado. Falta gerar os documentos da PINEX.
      // A PINEX nao registra operacao no monitor: com os documentos dela ja gerados no passo a passo (GRU pronta, ou
      // passo de envio), o que falta e enviar, nao preparar.
      else if (pedidoPinex && fasePinex === 'documentos' && ['naoagendado', 'pendente', 'docsgerados'].indexOf(status) >= 0) {
        situacao = preparoEnvio && (preparoEnvio.gruPronta || ['enviar', 'concluido'].indexOf(preparoEnvio.passo) >= 0) ? 'enviar_doc' : 'preparar';
      }
      else if (status === 'docsgerados') situacao = 'enviar_doc';
      else if (AgendaServerRules_.courierNeedsSchedule(statusTexto, awb)) {
        situacao = transporteEnvioFamiliaPinex_(nome) && fasePinex !== 'documentos' ? 'pinex_pedir' : 'preparar';
      }
      if (!situacao) return;
      // Caixa especial com prazo: a janela conta ate o "pedir ate", nao ate o envio (a caixa vai no pedido de coleta,
      // que precisa sair ate esse dia). O transporte entra antes no Para fazer, com a mesma folga de um envio comum.
      var pedirCaixaAte = dentro ? null : transporteTarefaCaixaPedirAte_(ctx.caixasRegras, {
        projeto: String(r[i.projeto] || ''), courier: nome, temperatura: String(r[cfg.temp] || '').trim(), destino: String(r[cfg.destino] || '').trim()
      }, data, ctx.feriados);
      var dentroSlot = dentro || (!!pedirCaixaAte &&
        diasUteisAtePendencia_(hoje, pedirCaixaAte, ctx.feriados, TRANSPORTE_TAREFAS_JANELA_DIAS_UTEIS_) <= TRANSPORTE_TAREFAS_JANELA_DIAS_UTEIS_);
      if (!dentroSlot && !transporteTarefaIniciada_(preparoEnvio, situacao, status, ctx.agora)) {
        transportesAdiante++;
        adianteItens.push({ agendaId: agendaId, data: String(r[i.data] || ''), hora: String(r[i.hora] || ''), dataOrdem: data.getTime(),
          participante: String(r[i.participante] || ''), projeto: String(r[i.projeto] || ''), visita: String(r[i.visita] || ''),
          slot: slot[0], slotRotulo: slot[1], courier: nome, temperatura: String(r[cfg.temp] || '').trim(), destino: String(r[cfg.destino] || '').trim(),
          situacao: situacao, viraTarefaEm: transporteTarefaFmtData_(transporteTarefaDataVira_(pedirCaixaAte || data, ctx.feriados)) });
        return;
      }
      var preparo = ctx.preparos[chaveEnvio] || null;
      var dono = preparo ? transporteRegistroDonoAtivo_({ emPreparoPor: preparo.emPreparoPor, emPreparoDesde: preparo.emPreparoDesde }, ctx.agora) : null;
      // "Pronto, enviei" no passo a passo, mas o monitor ainda nao achou o e-mail enviado (a Agenda segue em "Docs gerados"):
      // a tarefa nao e "enviar" do zero; e conferir se o e-mail saiu. Quem marcou e quando vem do registro.
      var marcado = situacao === 'enviar_doc' && preparo && preparo.passo === 'concluido';
      var marcadoPor = marcado ? String(preparo.atualizadoPor || '') : '';
      // Reagendamento por comecar: o passo gravado e o do pedido anterior, nao um ponto de parada.
      var semPasso = !preparo || (situacao === 'reagendar' && !preparo.reagendaDe);
      transportes.push({
        slot: slot[0], slotRotulo: slot[1], courier: nome, temperatura: String(r[cfg.temp] || '').trim(),
        destino: String(r[cfg.destino] || '').trim(), awb: awb, situacao: situacao,
        passo: semPasso ? '' : preparo.passo, passoNumero: semPasso ? 0 : preparo.passoNumero, passoTotal: semPasso ? 0 : (preparo.passoTotal || 0), gruPronta: !!(preparo && preparo.gruPronta),
        reagendaDe: reagendaDe,
        comPessoa: dono ? ((ctx.nomes && ctx.nomes[dono.por]) || dono.por) : '',
        comEmail: dono ? dono.por : '',
        marcadoEnviadoEm: marcado ? String(preparo.atualizadoEm || '') : '',
        marcadoEnviadoPor: marcadoPor ? ((ctx.nomes && ctx.nomes[marcadoPor]) || marcadoPor) : ''
      });
    });
    if (transportesAdiante) {
      adiante.transportes += transportesAdiante;
      adiante.visitas++;
      if (!primeiraAdiante || data.getTime() < primeiraAdiante.getTime()) primeiraAdiante = data;
    }
    if (!transportes.length) return;
    var prazoHoras = prazoHorasPendenciaAgenda_(r[i.data], r[i.hora], ctx.feriados);
    var situacoes = transportes.map(function(t) { return t.situacao; });
    var comPessoa = transportes.filter(function(t) { return t.comPessoa; })[0];
    var parou = transportes.filter(function(t) { return t.passoNumero > 0; })[0];
    var marcadoEnviado = transportes.filter(function(t) { return t.marcadoEnviadoEm || t.marcadoEnviadoPor; })[0];
    // Todos os transportes da tarefa ja foram dados como enviados no app: o que falta e conferir o envio.
    var todosMarcados = transportes.every(function(t) { return t.situacao === 'enviar_doc' && (t.marcadoEnviadoEm || t.marcadoEnviadoPor); });
    // Datas que as couriers ainda tem, da mais proxima para a mais distante.
    var datasAntigas = transportes.map(function(t) { return t.reagendaDe; }).filter(Boolean).sort();
    tarefas.push({
      agendaId: agendaId, data: String(r[i.data] || ''), hora: String(r[i.hora] || ''),
      reagendaDe: datasAntigas.length ? transporteReagendaBr_(datasAntigas[0], true) : '',
      // Ordem na fila: no reagendamento vale a data que vier primeiro (a courier precisa saber antes da antiga).
      ordem: datasAntigas.length ? Math.min(data.getTime(), transporteEmailData_(datasAntigas[0]).getTime()) : data.getTime(),
      dataOrdem: data.getTime(), prazoHoras: prazoHoras, prazoLabel: transporteTarefaPrazoLabel_(prazoHoras),
      participante: String(r[i.participante] || ''), projeto: String(r[i.projeto] || ''), visita: String(r[i.visita] || ''),
      titulo: datasAntigas.length ? 'Reagendar: era ' + transporteReagendaBr_(datasAntigas[0], true) + ', agora ' + transporteReagendaBr_(transporteReagendaIso_(data), true)
        : todosMarcados ? 'Conferir o envio do pedido de coleta' : transporteTarefaTitulo_(situacoes, transportes.some(function(t) { return t.gruPronta; })), transportes: transportes,
      // "Marcado como enviado em … por …; e-mail não identificado": a etiqueta mostra que o envio está em andamento.
      marcadoEnviadoEm: marcadoEnviado ? marcadoEnviado.marcadoEnviadoEm : '',
      marcadoEnviadoPor: marcadoEnviado ? marcadoEnviado.marcadoEnviadoPor : '',
      // So falta o monitor achar o e-mail: nao ha o que fazer agora, a tarefa vai para depois das pendentes.
      aguardandoEnvio: todosMarcados,
      comPessoa: comPessoa ? comPessoa.comPessoa : '', comEmail: comPessoa ? comPessoa.comEmail : '',
      parouNoPasso: parou ? parou.passoNumero : 0,
      // Nome do passo (conferir, gerar, enviar...): a etiqueta diz onde parou, nao so o numero.
      parouNoPassoNome: parou ? String(parou.passo || '') : '',
      // Total de passos daquele envio quando parou: "1 de 4". 0 se o registro nao tem (gravado antes) ou nao fecha.
      parouNoPassoTotal: parou && parou.passoTotal >= parou.passoNumero ? parou.passoTotal : 0
    });
  });
  tarefas.sort(function(a, b) {
    // Reagendamentos no topo: a courier pode aparecer (ou deixar de aparecer) no dia errado.
    if (!a.reagendaDe !== !b.reagendaDe) return a.reagendaDe ? -1 : 1;
    if (a.aguardandoEnvio !== b.aguardandoEnvio) return a.aguardandoEnvio ? 1 : -1;
    if (a.ordem !== b.ordem) return a.ordem - b.ordem;
    return String(a.hora).localeCompare(String(b.hora));
  });
  if (primeiraAdiante) adiante.primeiraData = transporteTarefaFmtData_(primeiraAdiante);
  // Mais adiante: semanas em ordem, itens por data e hora.
  var porSemana = {};
  adianteItens.forEach(function(item) {
    var semana = transporteTarefaSemana_(new Date(item.dataOrdem));
    if (!porSemana[semana.chave]) porSemana[semana.chave] = { chave: semana.chave, rotulo: semana.rotulo, ordem: semana.ordem, itens: [] };
    porSemana[semana.chave].itens.push(item);
  });
  adiante.semanas = Object.keys(porSemana).map(function(k) { return porSemana[k]; }).sort(function(a, b) { return a.ordem - b.ordem; });
  adiante.semanas.forEach(function(s) {
    s.itens.sort(function(a, b) { return a.dataOrdem - b.dataOrdem || String(a.hora).localeCompare(String(b.hora)); });
  });
  ['peticionamento', 'confirmacao', 'pinex', 'transito', 'confirmadas', 'vencidos', 'backups'].forEach(function(chave) { ordenarPendenciasAgendaPorUrgencia_(acompanhar[chave]); });
  return { tarefas: tarefas, maisAdiante: adiante, acompanhar: { peticionamento: acompanhar.peticionamento, confirmacao: acompanhar.confirmacao, pinex: acompanhar.pinex, transito: acompanhar.transito, confirmadas: acompanhar.confirmadas, vencidos: acompanhar.vencidos }, backups: acompanhar.backups };
}

/**
 * Envio ja iniciado: parado num passo, aberto por alguem agora ou com documentos gerados. Aguardar os numeros da PINEX
 * nao conta: o pedido ja saiu, nao ha o que fazer ate a resposta, e o envio ja aparece em Acompanhar.
 */
function transporteTarefaIniciada_(preparo, situacao, status, agora) {
  if (situacao === 'pinex_numeros') return false;
  if (situacao === 'reagendar' || situacao === 'enviar_doc' || status === 'docsgerados') return true;
  return !!preparo && (preparo.passoNumero > 0 || !!transporteRegistroDonoAtivo_(preparo, agora));
}

// Prazo para pedir a caixa especial do transporte (Date) pela regra do projeto; null sem regras, sem caixa ou sem prazo.
function transporteTarefaCaixaPedirAte_(regras, item, coleta, feriados) {
  regras = (regras || []).filter(function(regra) { return regra && !regra.erro; });
  if (!regras.length || typeof transporteCaixaRegraPara_ !== 'function') return null;
  var regra = transporteCaixaRegraPara_(regras, item);
  var dias = regra && regra.nome ? Number(regra.prazoDiasUteis) || 0 : 0;
  return dias > 0 ? transporteCaixaPedirAte_(coleta, dias, feriados) : null;
}

// Ultimo dia util em que ainda ha `dias` dias uteis depois dele ate a coleta (mesma conta de diasUteisAtePendencia_).
function transporteCaixaPedirAte_(coleta, dias, feriados) {
  function anterior(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1); }
  // Conta para tras a partir da coleta (inclusive) ate o dia util de numero `dias`; o prazo e o dia util antes dele.
  var cursor = new Date(coleta.getFullYear(), coleta.getMonth(), coleta.getDate());
  var contados = isDiaOperacionalPendencia_(cursor, feriados || {}) ? 1 : 0;
  for (var voltas = 0; voltas < 400 && contados < dias; voltas++) {
    cursor = anterior(cursor);
    if (isDiaOperacionalPendencia_(cursor, feriados || {})) contados++;
  }
  cursor = anterior(cursor);
  for (var extra = 0; extra < 400 && !isDiaOperacionalPendencia_(cursor, feriados || {}); extra++) cursor = anterior(cursor);
  return cursor;
}

/**
 * Caixa especial de cada transporte do Para fazer e do Mais adiante, pela regra do projeto (como nas Pendencias):
 * { tipo, rotulo, pedirAte, atrasado }. Serve para conferir a disponibilidade antes do envio; nao le a nota da Agenda.
 * Reordena o Para fazer: a tarefa cujo prazo da caixa vence antes de outros envios sobe na fila.
 */
function transporteTarefasAnotarCaixas_(resultado, regras, feriados, hoje) {
  regras = (regras || []).filter(function(regra) { return !regra.erro; });
  if (!regras.length) return;
  var inicio = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  // Devolve o prazo para pedir a caixa (Date) quando a regra tem prazo; null sem caixa ou sem prazo.
  function anotar(t, projeto, dataOrdem) {
    var regra = transporteCaixaRegraPara_(regras, { projeto: projeto, courier: t.courier, temperatura: t.temperatura, destino: t.destino });
    if (!regra || !regra.nome) return null;
    var caixa = { tipo: regra.tipoCaixa, rotulo: regra.nome, pedirAte: '', atrasado: false };
    // Antecedencia cadastrada na caixa da courier, em dias uteis ate a coleta (a coleta conta); 0 = sem prazo.
    var dias = regra.prazoDiasUteis;
    var prazo = null;
    if (dias && typeof dataOrdem === 'number' && isFinite(dataOrdem)) {
      var coleta = new Date(dataOrdem);
      prazo = transporteCaixaPedirAte_(coleta, dias, feriados);
      caixa.pedirAte = transporteTarefaFmtData_(prazo);
      caixa.atrasado = diasUteisAtePendencia_(inicio, coleta, feriados, dias) < dias;
    }
    t.caixa = caixa;
    return prazo;
  }
  var tarefas = resultado.tarefas || [];
  var algumPrazo = false;
  tarefas.forEach(function(tarefa, posicao) {
    // Ordem do Para fazer: a data que vence primeiro entre o envio e o prazo para pedir a caixa especial (a caixa vai
    // no pedido de coleta, entao o pedido precisa sair ate esse prazo). Sem caixa com prazo, vale a data do envio.
    var ordem = typeof tarefa.dataOrdem === 'number' && isFinite(tarefa.dataOrdem) ? tarefa.dataOrdem : Infinity;
    if (tarefa.reagendaDe && isFinite(tarefa.ordem)) ordem = Math.min(ordem, tarefa.ordem);
    (tarefa.transportes || []).forEach(function(t) {
      var prazo = anotar(t, tarefa.projeto, tarefa.dataOrdem);
      if (prazo && prazo.getTime() < ordem) { ordem = prazo.getTime(); algumPrazo = true; }
    });
    tarefa._ordemCaixa = ordem;
    tarefa._posicao = posicao;
  });
  // Empate (mesmo dia): mantem a ordem anterior, por data e hora do envio.
  // Ja marcadas como enviadas seguem depois das pendentes, como na ordem anterior.
  if (algumPrazo) tarefas.sort(function(a, b) {
    if (!a.reagendaDe !== !b.reagendaDe) return a.reagendaDe ? -1 : 1;
    if (!!a.aguardandoEnvio !== !!b.aguardandoEnvio) return a.aguardandoEnvio ? 1 : -1;
    return a._ordemCaixa !== b._ordemCaixa ? a._ordemCaixa - b._ordemCaixa : a._posicao - b._posicao;
  });
  tarefas.forEach(function(tarefa) { delete tarefa._ordemCaixa; delete tarefa._posicao; });
  ((resultado.maisAdiante && resultado.maisAdiante.semanas) || []).forEach(function(semana) {
    (semana.itens || []).forEach(function(item) { anotar(item, item.projeto, item.dataOrdem); });
  });
}

// usuarios: a leitura de Users ja feita na autorizacao desta execucao (evita reler a aba); sem ela, le.
function transporteTarefasNomes_(usuarios) {
  var nomes = {};
  try {
    var acl = usuarios || (typeof codexGetAllowedUsers_ === 'function' ? (codexGetAllowedUsers_() || {}) : {});
    Object.keys(acl).forEach(function(email) {
      var item = acl[email] || {};
      nomes[String(email).trim().toLowerCase()] = String(item.firstName || item.name || '').trim();
    });
  } catch (e) {
    Logger.log('Nomes do preparo de Transporte nao carregados.');
  }
  return nomes;
}

/**
 * Abas pequenas do Para fazer numa unica chamada (API Sheets, batchGet): Transporte_Operacoes, Transporte_Registros,
 * Projetos, Courier, LabCentral e Courier_Lembretes. Aba a aba, cada uma custava ~0,5 a 1,6 s so de abrir e medir (versao 427: 3,3 s
 * nas tres etapas). Devolve null sem o servico avancado (testes) ou em qualquer falha, inclusive aba ausente:
 * quem chama le aba a aba, como antes. Somente leitura.
 */
var TRANSPORTE_TAREFAS_ABAS_LOTE_ = [
  // chave, aba, colunas com data (indice 0) que getValues() devolveria como Date
  ['operacoes', 'Transporte_Operacoes', [4, 11, 12, 15, 23, 24]],
  ['registros', 'Transporte_Registros', [6, 9]],
  ['projetos', 'Projetos', []],
  ['courier', 'Courier', []],
  ['labs', 'LabCentral', []],
  ['lembretes', 'Courier_Lembretes', [3, 6]]
];

function transporteTarefasLerAbas_() {
  if (typeof Sheets === 'undefined' || !Sheets || !Sheets.Spreadsheets || !Sheets.Spreadsheets.Values) return null;
  try {
    var ss = getCodexSpreadsheet_();
    var resposta = Sheets.Spreadsheets.Values.batchGet(ss.getId(), {
      ranges: TRANSPORTE_TAREFAS_ABAS_LOTE_.map(function(aba) { return "'" + aba[1] + "'"; }),
      // Como getValues(): numeros e booleanos brutos; datas chegam como numero de serie e sao convertidas abaixo.
      valueRenderOption: 'UNFORMATTED_VALUE',
      dateTimeRenderOption: 'SERIAL_NUMBER'
    }) || {};
    var faixas = resposta.valueRanges || [];
    if (faixas.length !== TRANSPORTE_TAREFAS_ABAS_LOTE_.length) return null;
    var fuso = null;
    function fusoPlanilha() { return fuso || (fuso = ss.getSpreadsheetTimeZone()); }
    var out = {};
    TRANSPORTE_TAREFAS_ABAS_LOTE_.forEach(function(aba, n) {
      out[aba[0]] = transporteTarefasMatrizLote_(faixas[n].values || [], aba[2], fusoPlanilha);
    });
    return {
      operacoes: out.operacoes,
      registros: out.registros,
      lembretes: out.lembretes,
      caixas: { projetos: out.projetos, couriers: transporteTarefasCouriersLote_(out.courier), labs: projetoCaixasLaboratoriosDeValores_(out.labs) }
    };
  } catch (erro) {
    Logger.log('Leitura em lote do Transporte indisponivel; lendo aba a aba: ' + (erro && erro.message));
    return null;
  }
}

// A API omite celulas e linhas vazias no fim: completa com '' ate a largura da aba (como getValues). Datas viram Date.
function transporteTarefasMatrizLote_(linhas, colunasData, fuso) {
  var largura = linhas.reduce(function(max, linha) { return Math.max(max, (linha || []).length); }, 0);
  return linhas.map(function(linha, n) {
    var row = [];
    for (var c = 0; c < largura; c++) {
      var valor = linha && linha[c] !== undefined && linha[c] !== null ? linha[c] : '';
      row.push(n > 0 && colunasData.indexOf(c) >= 0 ? transporteTarefasDataSerial_(valor, fuso) : valor);
    }
    return row;
  });
}

// Numero de serie do Sheets (dias desde 30/12/1899, hora local da planilha) -> Date; outro valor passa igual.
function transporteTarefasDataSerial_(valor, fuso) {
  if (typeof valor !== 'number' || !isFinite(valor)) return valor;
  var local = Math.round((valor - 25569) * 86400000);
  function deslocamento(ms) {
    var z = Utilities.formatDate(new Date(ms), typeof fuso === 'function' ? fuso() : fuso, 'Z');
    var m = /^([+-])(\d{2})(\d{2})$/.exec(z);
    return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60000 : 0;
  }
  var primeiro = deslocamento(local);
  var instante = local - primeiro;
  var conferido = deslocamento(instante);
  return new Date(conferido === primeiro ? instante : local - conferido);
}

// So o que as regras de caixa usam da aba Courier: ID, nome e caixas especiais (mesmas regras de getAgendaCourierRows_).
function transporteTarefasCouriersLote_(values) {
  if (!values || values.length < 2) return [];
  var cabecalhos = values[0].map(function(h) { return normText_(h); });
  var coluna = cabecalhos.indexOf(normText_('Caixas especiais (JSON)'));
  return values.slice(1).filter(function(r) { return String(r[1] || '').trim(); }).map(function(r) {
    var nome = String(r[1] || '').trim();
    var json = coluna >= 0 ? String(r[coluna] || '').trim() : '';
    return { id: String(r[0] || '').trim(), nome: nome, courier: nome,
      caixasEspeciais: typeof transporteCaixasEfetivas_ === 'function' ? transporteCaixasEfetivas_(nome, json) : json };
  });
}

/**
 * RPC da tela nova. Qualquer perfil autorizado; sem lock; uma leitura da Agenda, uma de
 * Transporte_Operacoes e duas colunas de Transporte_Registros. Users e lida uma vez, na autorizacao.
 */
function getTransporteTarefas(request) {
  var inicioAcesso = Date.now(), leituraAcesso = {};
  var access = codexAssertCanRead_(leituraAcesso);
  var traceId = codexBootstrapTraceId_(request);
  // Etapa "acesso" (leitura de Users) no mesmo log das demais: antes ficava fora da conta.
  if (typeof codexLogPerformance_ === 'function') {
    codexLogPerformance_('getTransporteTarefas', 'acesso', Date.now() - inicioAcesso, { traceId: traceId, rowCount: 0 }, true);
  }
  function medir(etapa, linhas, fn) {
    return codexMeasureReadPerformance_('getTransporteTarefas', etapa, { traceId: traceId, rowCount: linhas }, fn);
  }
  return codexMeasureReadPerformance_('getTransporteTarefas', 'total', { traceId: traceId, rowCount: 0 }, function() {
    var agenda = medir('agenda_sheet', 0, function() { return getDashboardAgendaSheetForRead_(); });
    var linhas = medir('agenda_read', 0, function() { return getDashboardAgendaDisplayRows_(agenda); });
    var feriados = medir('holidays', 0, function() { return getAgendaFeriadosPendenciasMap_(); });
    // Operacoes, registros e as abas das regras de caixa numa chamada so; sem ela (null), cada etapa le a sua aba.
    var lote = medir('abas_lote', 0, function() { return transporteTarefasLerAbas_(); });
    var operacoes = medir('operacoes', 0, function() { return transporteOperacoesRows_(lote ? lote.operacoes : undefined); });
    var preparos = medir('registros', 0, function() { return transporteRegistrosResumo_(lote ? lote.registros : undefined); });
    var agora = new Date();
    // Regras de caixa (Projetos, couriers e laboratorios) so quando ha linhas na Agenda: antecipam a entrada no Para
    // fazer e anotam a caixa. Informacao auxiliar: falha na leitura nao derruba a lista.
    var caixasRegras = null;
    if (linhas.length) {
      caixasRegras = medir('caixas_regras', 0, function() {
        try {
          return transporteCaixasRegras_(undefined, lote ? lote.caixas : undefined);
        } catch (erroRegras) {
          Logger.log('Regras de caixas especiais nao lidas nas tarefas de Transporte: ' + erroRegras.message);
          return null;
        }
      });
    }
    // Situacao da cobranca de cada pedido e saude dos monitores: informacao auxiliar, falha nao derruba a lista.
    var cobrancas = medir('cobrancas', 0, function() {
      try {
        return courierLembreteResumo_(courierLembreteRows_(lote ? lote.lembretes : undefined));
      } catch (erroCobrancas) {
        Logger.log('Cobrancas de courier nao lidas nas tarefas de Transporte: ' + erroCobrancas.message);
        return {};
      }
    });
    var monitores = medir('monitores', 0, function() {
      try {
        return codexMonitoresParados_();
      } catch (erroMonitores) {
        Logger.log('Situacao dos monitores nao lida nas tarefas de Transporte: ' + erroMonitores.message);
        return [];
      }
    });
    var resultado = medir('classify', linhas.length, function() {
      return transporteTarefasConstruir_({ hoje: agora, agora: agora, feriados: feriados, linhas: linhas, operacoes: operacoes,
        preparos: preparos, nomes: transporteTarefasNomes_(leituraAcesso.users), caixasRegras: caixasRegras, cobrancas: cobrancas });
    });
    var comItens = resultado.tarefas.length || (resultado.maisAdiante.semanas || []).length;
    if (comItens && caixasRegras) {
      medir('caixas', 0, function() {
        try {
          transporteTarefasAnotarCaixas_(resultado, caixasRegras, feriados, agora);
        } catch (erroCaixas) {
          Logger.log('Caixas especiais nao anotadas nas tarefas de Transporte: ' + erroCaixas.message);
        }
      });
    }
    var usuario = String(access.userEmail || access.email || '').trim().toLowerCase();
    return {
      ok: true, usuario: usuario, geradoEm: agora.toISOString(),
      janelaDiasUteis: TRANSPORTE_TAREFAS_JANELA_DIAS_UTEIS_, tarefas: resultado.tarefas, maisAdiante: resultado.maisAdiante,
      acompanhar: resultado.acompanhar, backups: resultado.backups, monitoresParados: monitores,
      // So quem esta na lista de peticionamento ve e usa "GRU e extrato prontos" (a autorizacao real e do servidor, na acao).
      podePeticionar: transportePeticionamentoAutorizados_().indexOf(usuario) >= 0
    };
  });
}
