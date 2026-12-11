// Regulatório (ético): cadastro do estudo, prazos dos relatórios, cartas numeradas e emendas.
// Dados em abas próprias, criadas somente na primeira gravação. Todos os usuários ativos consultam;
// só quem tem "Acesso ao Regulatório" em Users altera. Não envia nada à Plataforma Brasil nem ao CEP.
// Regras e decisões: docs/REGULATORIO.md.

var REG_MODULO_ = 'Regulatório';
var REG_FUSO_ = 'America/Sao_Paulo';
var REG_PAPEIS_ = ['participante', 'coordenador'];
var REG_BASES_ = ['aprovacao', 'submissao'];
var REG_AVISO_RELATORIO_DIAS_ = 45;
// Relatório parcial: sempre 6 meses da base; sem atualização no semestre, o ciclo pode ser prorrogado uma vez, até 12 meses da mesma base (Regulatório, 09/12/2026).
var REG_RELATORIO_MESES_ = 6;
var REG_RELATORIO_MESES_MAX_ = 12;
// Período dos eventos adversos graves no relatório: sempre 6 meses, mesmo quando o relatório é anual (Regulatório, 08/12/2026).
var REG_EAG_MESES_ = '6';
// Lei 14.874/2024, art. 14, em dias úteis: aceite documental (até 10) e parecer (até 30 do aceite), somados porque o app não registra o aceite; resposta a pendência.
var REG_DIAS_UTEIS_PARECER_ = 10 + 30;
var REG_DIAS_UTEIS_PENDENCIA_ = 10;

var REG_RASTRO_ = [['versao', 'Versao'], ['criadoEm', 'Criado_Em'], ['criadoPor', 'Criado_Por'], ['atualizadoEm', 'Atualizado_Em'], ['atualizadoPor', 'Atualizado_Por']];
var REG_TABELAS_ = {
  // Um cadastro por projeto: o ID é o ID do Cadastro de Projetos. Subestudo (CAAE e prazos próprios): ID próprio e principalId = projeto.
  // acrescentadas: colunas finais criadas depois da 1ª publicação; a aba antiga é lida sem elas e completada na próxima gravação.
  // Periodicidade_Meses é legado: o prazo é sempre de 6 meses, e a coluna fica só para não mudar a aba publicada.
  estudos: { aba: 'Regulatorio_Estudos', acrescentadas: 12, campos: [
    ['id', 'Projeto_ID'], ['caae', 'CAAE'], ['papel', 'Papel_IPS'], ['cepResponsavel', 'CEP_Responsavel'],
    ['dataAprovacao', 'Data_Aprovacao'], ['dataAnuencia', 'Data_Anuencia'], ['dataSubmissao', 'Data_Submissao_CEP_UCS'],
    ['basePrimeiroRelatorio', 'Base_Primeiro_Relatorio'], ['periodicidade', 'Periodicidade_Meses'],
    ['apelidos', 'Apelidos_JSON'], ['acompanhar', 'Acompanhar'], ['observacoes', 'Observacoes']
  ].concat(REG_RASTRO_, [['finalDesde', 'Aguarda_Final_Desde'], ['finalMotivo', 'Aguarda_Final_Motivo'],
    ['principalId', 'Projeto_Principal_ID'], ['subestudo', 'Subestudo'], ['titulo', 'Titulo_Subestudo'],
    // Treinamento da equipe na submissão inicial, informado à mão. Em branco, vale a 1ª SIV concluída na Agenda (lida no navegador).
    ['dataTreinamento', 'Data_Treinamento'],
    // Pendência do CEP na submissão inicial, opcional: só marca o ranking de tempos; não muda prazo nem etapa.
    ['pendenciaInicialEm', 'Pendencia_Inicial_Em'],
    // Base do ciclo prorrogado para 12 meses. Vale só enquanto for a base do prazo: o próximo envio muda a base e o ciclo volta a 6 meses.
    ['prorrogadoBase', 'Prorrogado_Base'],
    // Ciência de SUSARs: regime, periodicidade da ata, canal de recebimento e regras fixas do estudo (docs/REGULATORIO.md).
    ['susarRegime', 'SUSAR_Regime'], ['susarPeriodicidade', 'SUSAR_Periodicidade_Meses'], ['susarCanal', 'SUSAR_Canal'], ['susarObservacoes', 'SUSAR_Observacoes']]) },
  // Ciclos periódicos da ata de ciência de SUSARs, um por projeto (ou subestudo) e mês de referência. Excluído fica na aba, fora da grade.
  susars: { aba: 'Regulatorio_Susars', acrescentadas: 0, campos: [
    ['id', 'Susar_ID'], ['projetoId', 'Projeto_ID'], ['competencia', 'Competencia'], ['situacao', 'Situacao'], ['concluidoEm', 'Concluido_Em'], ['observacoes', 'Observacoes']
  ].concat(REG_RASTRO_) },
  cartas: { aba: 'Regulatorio_Cartas', acrescentadas: 1, campos: [
    ['id', 'Carta_ID'], ['numero', 'Numero'], ['ano', 'Ano'], ['data', 'Data'], ['de', 'De'], ['para', 'Para'],
    ['projetoId', 'Projeto_ID'], ['estudoTexto', 'Estudo_Texto'], ['assunto', 'Assunto'], ['enviadaEm', 'Enviada_Em'],
    ['comprovante', 'Comprovante'], ['observacoes', 'Observacoes'], ['situacao', 'Situacao'], ['motivoCancelamento', 'Motivo_Cancelamento'], ['origem', 'Origem']
  ].concat(REG_RASTRO_, [['modelo', 'Modelo']]) },
  relatorios: { aba: 'Regulatorio_Relatorios', acrescentadas: 2, campos: [
    ['id', 'Relatorio_ID'], ['projetoId', 'Projeto_ID'], ['tipo', 'Tipo'], ['situacao', 'Situacao'], ['cartaId', 'Carta_ID'],
    ['enviadoEm', 'Enviado_Em'], ['periodicidade', 'Periodicidade_Meses'], ['totais', 'Totais_JSON'], ['eagOpcao', 'EAG_Anexos'],
    ['situacaoEstudo', 'Situacao_Estudo'], ['investigador', 'Investigador'], ['referencia', 'Referencia'],
    ['origem', 'Origem'], ['erratas', 'Erratas_JSON']
  ].concat(REG_RASTRO_, [['consolidado', 'Consolidado_JSON'], ['termos', 'Termos']]) },
  emendas: { aba: 'Regulatorio_Emendas', acrescentadas: 3, campos: [
    ['id', 'Emenda_ID'], ['projetoId', 'Projeto_ID'], ['titulo', 'Titulo'], ['papel', 'Papel_IPS'], ['recebidaEm', 'Recebida_Em'],
    ['treinamentoEm', 'Treinamento_Em'], ['submetidaEm', 'Submetida_Em'], ['cartaId', 'Carta_ID'],
    ['manifestacaoEm', 'Manifestacao_Em'], ['manifestacaoTipo', 'Manifestacao_Tipo'], ['respostaEm', 'Resposta_Pendencia_Em'],
    ['tcleVersao', 'TCLE_Versao'], ['observacoes', 'Observacoes'], ['situacao', 'Situacao'], ['origem', 'Origem']
  ].concat(REG_RASTRO_, [['aprovadaCepEm', 'Aprovada_CEP_Responsavel_Em'], ['segurancaEm', 'Implementada_Seguranca_Em'], ['anvisa', 'Aprovada_ANVISA']]) }
};

var REG_ANVISA_OPCOES_ = ['', 'sim', 'nao', 'pendente'];

// Atas de ciência de SUSARs. Regime vazio = não configurado. Periodicidade em meses: trimestral é o padrão do centro.
var REG_SUSAR_REGIMES_ = ['', 'ata', 'aguardando', 'dispensado', 'encerrado'];
var REG_SUSAR_PERIODICIDADES_ = ['3', '6', '2'];
var REG_SUSAR_SITUACOES_ = ['previsto', 'fazer', 'assinatura', 'zero', 'conferir', 'concluido'];
var REG_SUSAR_PADRAO_MESES_ = '3';

// Termos da Lei 14.874/2024 (art. 2º): participante, evento adverso grave, pesquisador. O relatório enviado sem esta marca mantém os termos que foram ao CEP.
var REG_TERMOS_ = 'Lei 14.874/2024';

// Totais do modelo do relatório, parcial ou final, na ordem do documento. "manual" nunca é sugerido a partir do relatório anterior.
var REG_TOTAIS_ = [
  { campo: 'emTriagem', rotulo: 'Total de participantes em triagem', opcional: true },
  { campo: 'selecionados', rotulo: 'Total de participantes selecionados', acumulado: true },
  { campo: 'randomizados', rotulo: 'Total de participantes randomizados', acumulado: true },
  { campo: 'excluidosSelecao', rotulo: 'Total de participantes excluídos na seleção', acumulado: true },
  { campo: 'randomizadosExcluidos', rotulo: 'Total de participantes randomizados excluídos', acumulado: true },
  { campo: 'ativos', rotulo: 'Total de participantes ativos' },
  { campo: 'concluiram', rotulo: 'Total de participantes que concluíram o estudo', acumulado: true },
  { campo: 'retirados', rotulo: 'Total de participantes retirados prematuramente', acumulado: true },
  { campo: 'obitos', rotulo: 'Total de óbitos', acumulado: true, manual: true },
  { campo: 'eagTotal', rotulo: 'Total de eventos adversos graves ocorridos desde o início do estudo', acumulado: true, manual: true },
  { campo: 'eagPeriodo', rotulo: 'Total de eventos adversos graves ocorridos no período', manual: true }
];

// Relatório consolidado de EAG (planilha do Regulatório, Ago22): critérios de gravidade com os nomes do art. 2º, XXIII, da Lei 14.874/2024, em [relacionados, não relacionados].
// Todos os eventos do centro desde o início do estudo, como no relatório aceito pelo CEP (carta 311/2026); os percentuais são sobre os randomizados (Regulatório, 08/12/2026).
var REG_EAG_TIPOS_ = [
  { campo: 'morte', rotulo: 'Óbito' },
  { campo: 'risco', rotulo: 'Risco de morte' },
  { campo: 'hospitalizacao', rotulo: 'Hospitalização ou prolongamento da hospitalização' },
  { campo: 'incapacidade', rotulo: 'Incapacidade significativa' },
  { campo: 'anomalia', rotulo: 'Anomalia congênita' },
  { campo: 'outros', rotulo: 'Evento clinicamente significativo (outros)' }
];

// Cartas com modelo do Regulatório: o app numera e monta o Word; o conteúdo é completado fora dele.
var REG_MODELOS_CARTA_ = [
  { id: 'eag', nome: 'Evento adverso grave (EAG)', assunto: 'Notificação de evento adverso grave', arquivo: 'Rel_EAG' },
  { id: 'desvio', nome: 'Desvio de protocolo', assunto: 'Notificação de desvio de protocolo', arquivo: 'Rel_Desvio' },
  { id: 'violacao', nome: 'Violação do protocolo', assunto: 'Notificação de violação do protocolo de pesquisa', arquivo: 'Rel_Violacao' },
  { id: 'submissao', nome: 'Carta de submissão', assunto: 'Submissão do estudo', arquivo: 'Carta_Submissao' }
];

// ── Utilitários ──────────────────────────────────────────────

function regTexto_(valor, max, rotulo) {
  var texto = String(valor == null ? '' : valor).trim();
  if (max && texto.length > max) throw new Error((rotulo || 'O texto') + ' deve ter no máximo ' + max + ' caracteres.');
  return texto;
}

// Comparação de nomes de estudo: sem acento, caixa, espaço ou pontuação.
function regNorm_(valor) {
  return regTexto_(valor).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function regIsoValida_(iso) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m || Number(m[1]) < 1990 || Number(m[1]) > 2100) return false;
  var d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

function regData_(valor, rotulo, hoje) {
  var iso = regTexto_(valor);
  if (!iso) return '';
  if (!regIsoValida_(iso)) throw new Error(rotulo + ': informe uma data válida.');
  if (hoje && iso > hoje) throw new Error(rotulo + ': a data não pode ser futura.');
  return iso;
}

function regDataBr_(iso) {
  return regIsoValida_(iso) ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '';
}

function regDataExtenso_(iso) {
  var meses = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  var dia = Number(iso.slice(8, 10));
  return (dia === 1 ? '1º' : String(dia)) + ' de ' + meses[Number(iso.slice(5, 7)) - 1] + ' de ' + iso.slice(0, 4);
}

// 31/08 + 6 meses = 28 ou 29/02: nunca transborda para o mês seguinte.
function regSomarMeses_(iso, meses) {
  var indice = Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1 + meses;
  var ano = Math.floor(indice / 12), mes = indice % 12;
  var dia = Math.min(Number(iso.slice(8, 10)), new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate());
  return new Date(Date.UTC(ano, mes, dia)).toISOString().slice(0, 10);
}

function regFimDoMes_(iso) {
  return new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), 0)).toISOString().slice(0, 10);
}

function regDiasEntre_(deIso, ateIso) {
  return Math.round((Date.parse(ateIso + 'T00:00:00Z') - Date.parse(deIso + 'T00:00:00Z')) / 86400000);
}

// Feriados no formato de getAgendaFeriadosPendenciasMap_ ('yyyy-mm-dd' ou '--mm-dd' para os anuais).
function regSomarDiasUteis_(iso, dias, feriados) {
  var ms = Date.parse(iso + 'T00:00:00Z');
  while (dias > 0) {
    ms += 86400000;
    var d = new Date(ms), chave = d.toISOString().slice(0, 10), semana = d.getUTCDay();
    if (semana !== 0 && semana !== 6 && !feriados[chave] && !feriados['--' + chave.slice(5)]) dias--;
  }
  return new Date(ms).toISOString().slice(0, 10);
}

// Dias úteis depois de "de", até "ate" inclusive.
function regDiasUteisEntre_(de, ate, feriados) {
  var dias = 0;
  for (var dia = regSomarDiasUteis_(de, 1, feriados); dia <= ate; dia = regSomarDiasUteis_(dia, 1, feriados)) dias++;
  return dias;
}

function regHoje_() {
  return Utilities.formatDate(new Date(), REG_FUSO_, 'yyyy-MM-dd');
}

function regAgora_() {
  return Utilities.formatDate(new Date(), REG_FUSO_, 'yyyy-MM-dd HH:mm');
}

function regJson_(valor, padrao) {
  try {
    var lido = JSON.parse(valor);
    return lido && Array.isArray(lido) === Array.isArray(padrao) && typeof lido === 'object' ? lido : padrao;
  } catch (e) { return padrao; }
}

function regOpcao_(valor, opcoes, mensagem) {
  valor = regTexto_(valor);
  if (opcoes.indexOf(valor) === -1) throw new Error(mensagem);
  return valor;
}

function regTem_(payload, campo) {
  return Object.prototype.hasOwnProperty.call(payload, campo);
}

// ── Acesso ───────────────────────────────────────────────────

// O valor vem da mesma leitura de Users que autorizou a chamada; o cabeçalho da coluna é conferido só aqui.
function regAcesso_() {
  var leitura = {};
  var access = codexAssertCanRead_(leitura);
  var usuario = (leitura.users || {})[access.userEmail] || {};
  access.regulatorioEdita = (access.role === 'admin' || access.role === 'user') &&
    codexReadRegulatorioEdita_(usuario.regulatorioValor) &&
    codexUsersHasRegulatorioColumn_(getCodexSpreadsheet_().getSheetByName(CODEX_ACL_SHEET_NAME_));
  return access;
}

function regAcessoEdicao_() {
  var access = regAcesso_();
  if (!access.regulatorioEdita) throw new Error('Seu usuário não tem permissão para alterar o Regulatório.');
  return access;
}

// Autoriza antes de esperar o lock e de novo dentro dele: a permissão pode ter sido retirada durante a espera.
function regEscrever_(acao, fn) {
  regAcessoEdicao_();
  return codexWithDocumentLock_(acao, function() {
    var access = regAcessoEdicao_();
    return fn({ ss: getCodexSpreadsheet_(), usuario: access.userEmail, hoje: regHoje_(), acao: acao });
  });
}

// ── Planilha ─────────────────────────────────────────────────

function regCabecalhos_(tabela) {
  return REG_TABELAS_[tabela].campos.map(function(campo) { return campo[1]; });
}

// Devolve true quando faltam só as colunas acrescentadas.
function regConferirCabecalhos_(tabela, linha) {
  var esperado = regCabecalhos_(tabela);
  var publicadas = esperado.length - (REG_TABELAS_[tabela].acrescentadas || 0);
  var faltam = false;
  var igual = esperado.every(function(nome, i) {
    var atual = regTexto_(linha[i]);
    if (!atual && i >= publicadas) { faltam = true; return true; }
    return atual === nome;
  });
  if (!igual) throw new Error('A aba ' + REG_TABELAS_[tabela].aba + ' está com colunas diferentes das esperadas. Revise os cabeçalhos antes de usar o Regulatório.');
  return faltam;
}

function regLer_(ss, tabela) {
  var cfg = REG_TABELAS_[tabela];
  var sh = ss.getSheetByName(cfg.aba);
  if (!sh || sh.getLastRow() < 1) return [];
  var valores = sh.getRange(1, 1, sh.getLastRow(), cfg.campos.length).getValues();
  regConferirCabecalhos_(tabela, valores[0]);
  var registros = [];
  for (var i = 1; i < valores.length; i++) {
    if (!regTexto_(valores[i][0])) continue;
    var registro = { _linha: i + 1 };
    cfg.campos.forEach(function(campo, col) {
      var valor = valores[i][col];
      registro[campo[0]] = Object.prototype.toString.call(valor) === '[object Date]'
        ? Utilities.formatDate(valor, REG_FUSO_, 'yyyy-MM-dd') : regTexto_(valor);
    });
    registros.push(registro);
  }
  return registros;
}

function regLinha_(tabela, registro) {
  return REG_TABELAS_[tabela].campos.map(function(campo) { return String(registro[campo[0]] == null ? '' : registro[campo[0]]); });
}

// Formato texto antes do valor: datas, números de carta e textos iniciados por "=" ficam como foram informados.
function regEscreverLinhas_(sh, linha, valores) {
  if (linha + valores.length - 1 > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), linha + valores.length - 1 - sh.getMaxRows());
  var faixa = sh.getRange(linha, 1, valores.length, valores[0].length);
  faixa.setNumberFormat('@');
  faixa.setValues(valores);
}

function regAbaEscrita_(ss, tabela) {
  var cfg = REG_TABELAS_[tabela];
  var sh = ss.getSheetByName(cfg.aba) || ss.insertSheet(cfg.aba);
  if (sh.getLastRow() < 1) {
    sh.getRange(1, 1, 1, cfg.campos.length).setValues([regCabecalhos_(tabela)]);
    sh.setFrozenRows(1);
  } else if (regConferirCabecalhos_(tabela, sh.getRange(1, 1, 1, cfg.campos.length).getValues()[0])) {
    sh.getRange(1, 1, 1, cfg.campos.length).setValues([regCabecalhos_(tabela)]);
  }
  return sh;
}

function regCarimbar_(ctx, registro, anterior) {
  var agora = regAgora_();
  registro.versao = String(Number(anterior && anterior.versao || 0) + 1);
  registro.criadoEm = anterior ? anterior.criadoEm : agora;
  registro.criadoPor = anterior ? anterior.criadoPor : ctx.usuario;
  registro.atualizadoEm = agora;
  registro.atualizadoPor = ctx.usuario;
  return registro;
}

function regMudancas_(tabela, anterior, registro) {
  var rastro = REG_RASTRO_.map(function(campo) { return campo[0]; });
  return REG_TABELAS_[tabela].campos.filter(function(campo) { return rastro.indexOf(campo[0]) === -1; }).map(function(campo) {
    return { field: REG_TABELAS_[tabela].aba + ' - ' + campo[1], oldValue: anterior ? anterior[campo[0]] : '', newValue: registro[campo[0]] };
  });
}

function regSalvar_(ctx, tabela, registro, anterior) {
  var sh = regAbaEscrita_(ctx.ss, tabela);
  regCarimbar_(ctx, registro, anterior);
  regEscreverLinhas_(sh, anterior ? anterior._linha : sh.getLastRow() + 1, [regLinha_(tabela, registro)]);
  codexWriteAuditLog_(ctx.acao, REG_MODULO_, registro.id);
  codexWriteAuditChanges_(REG_MODULO_, ctx.acao, registro.id, regMudancas_(tabela, anterior, registro), '');
  return registro;
}

function regId_(valor) {
  var id = regTexto_(valor);
  // Criado pelo navegador: repetir a chamada depois de uma resposta perdida não duplica o registro.
  if (!/^[A-Za-z0-9-]{16,64}$/.test(id)) throw new Error('Identificação do registro inválida. Reabra o formulário.');
  return id;
}

function regAchar_(registros, id) {
  return registros.filter(function(item) { return item.id === id; })[0] || null;
}

// versao vazia = criação. Mesmo ID com versão 1 já gravada = repetição da mesma criação.
function regConferirVersao_(anterior, versao) {
  versao = regTexto_(versao);
  if (!anterior && versao) throw new Error('Este registro não existe mais. Atualize a lista.');
  if (anterior && versao !== anterior.versao) {
    throw new Error('Este registro foi alterado por outro usuário. Atualize a lista antes de salvar.');
  }
}

function regMesclar_(anterior, padrao) {
  var registro = {};
  Object.keys(anterior || padrao).forEach(function(chave) { if (chave !== '_linha') registro[chave] = (anterior || padrao)[chave]; });
  return registro;
}

// ── Projetos ─────────────────────────────────────────────────

function regProjetos_() {
  var contagem = Object.create(null);
  return getCodexSheetDataByName_('Projetos').slice(1).map(function(r) {
    var id = regTexto_(r[0]);
    contagem[id] = (contagem[id] || 0) + 1;
    var classificacao = classificarProjetoStatus_(r[13]);
    // status: texto do Cadastro de Projetos, exibido e filtrado na aba Projetos; ativo e selecionado seguem a classificação.
    return { id: id, nome: regTexto_(r[1]) || regTexto_(r[2]), codigo: regTexto_(r[2]), investigador: regTexto_(r[5]),
      titulo: regTexto_(r[16]), status: regTexto_(r[13]), classificacaoStatus: classificacao,
      ativo: classificacao === 'ativo', selecionado: classificacao !== 'nao_selecionado' };
  }).filter(function(p) { return p.id && contagem[p.id] === 1; });
}

// Projetos e, logo após, os subestudos: cartas, emendas e relatórios tratam os dois do mesmo jeito.
function regComSubestudos_(projetos, fichas) {
  return projetos.concat(fichas.filter(function(f) { return f.principalId; }).map(function(f) {
    var principal = regAchar_(projetos, f.principalId);
    return principal && { id: f.id, principalId: principal.id, nome: principal.nome + ' · ' + f.subestudo, codigo: f.subestudo, investigador: principal.investigador,
      titulo: f.titulo || (principal.titulo || principal.nome) + '\nSubestudo: ' + f.subestudo, status: principal.status, classificacaoStatus: principal.classificacaoStatus,
      ativo: principal.ativo, selecionado: principal.selecionado };
  }).filter(Boolean));
}

function regProjeto_(id) {
  var projetos = regProjetos_();
  id = regTexto_(id);
  var projeto = regAchar_(projetos, id) || regAchar_(regComSubestudos_(projetos, regLer_(getCodexSpreadsheet_(), 'estudos')), id);
  if (!projeto) throw new Error('Selecione um projeto do Cadastro de Projetos.');
  return projeto;
}

// ── Regras: prazos, emendas e tarefas ────────────────────────

function regUltimoRelatorio_(relatorios, projetoId) {
  return relatorios.filter(function(r) { return r.projetoId === projetoId && r.situacao === 'enviado'; }).sort(function(a, b) {
    return a.enviadoEm === b.enviadoEm ? (a.criadoEm < b.criadoEm ? 1 : -1) : (a.enviadoEm < b.enviadoEm ? 1 : -1);
  })[0] || null;
}

// 1º relatório: data-base do cadastro (aprovação ou submissão, escolhida por estudo) + 6 meses.
// Do 2º em diante: último envio + 6 meses. Ciclo prorrogado (prorrogadoBase igual à base): 12 meses. Relatório final enviado encerra a cobrança.
// O prazo vai até o fim do mês da data calculada (Regulatório, 08/12/2026); o aviso continua contando da data calculada.
function regPrazoRelatorio_(ficha, relatorios, hoje) {
  if (!ficha || (ficha.acompanhar !== 'Sim' && ficha.acompanhar !== 'Final')) return { situacao: 'nao_acompanha' };
  var ultimo = regUltimoRelatorio_(relatorios, ficha.id);
  if (relatorios.some(function(r) { return r.projetoId === ficha.id && r.situacao === 'enviado' && r.tipo === 'final'; })) return { situacao: 'encerrado', ultimo: ultimo.enviadoEm };
  // Estudo finalizado à espera do relatório final: sem prazo de parcial e sem atraso.
  if (ficha.acompanhar === 'Final') return { situacao: 'aguarda_final', desde: ficha.finalDesde, motivo: ficha.finalMotivo };
  var base = ultimo ? ultimo.enviadoEm : (ficha.basePrimeiroRelatorio === 'aprovacao' ? ficha.dataAprovacao
    : ficha.basePrimeiroRelatorio === 'submissao' ? ficha.dataSubmissao : '');
  if (!base) return { situacao: 'incompleta', falta: 'data-base do 1º relatório' };
  var prorrogado = ficha.prorrogadoBase === base;
  var meses = prorrogado ? REG_RELATORIO_MESES_MAX_ : REG_RELATORIO_MESES_;
  var calculada = regSomarMeses_(base, meses), prazo = regFimDoMes_(calculada);
  var dias = regDiasEntre_(hoje, prazo);
  return { situacao: dias < 0 ? 'vencido' : (regDiasEntre_(hoje, calculada) <= REG_AVISO_RELATORIO_DIAS_ ? 'proximo' : 'em_dia'), prazo: prazo, dias: dias, calculada: calculada,
    origem: ultimo ? 'ultimo_envio' : ficha.basePrimeiroRelatorio, base: base, ultimo: ultimo ? ultimo.enviadoEm : '', meses: meses, prorrogado: prorrogado };
}

// Centro participante: aprovada pelo CEP responsável, a emenda vale desde a submissão ao CEP-UCS. Coordenador/unicêntrico: só com a aprovação.
// Exceção do art. 16, § 1º, da Lei 14.874/2024: por segurança do participante, vale desde a implementação, e os passos seguintes continuam pendentes.
// Importada sem treinamento: a planilha não diz desde quando a emenda vale no centro, e o app não presume.
// ANVISA pendente ou que não aprovou: a emenda não vale ainda (só a implementação por segurança, com a ANVISA pendente).
function regEmendaEtapa_(emenda, feriados) {
  var coordenador = emenda.papel === 'coordenador';
  var soPlanilha = emenda.origem === 'importada' && !!emenda.submetidaEm && !emenda.treinamentoEm;
  var semAnvisa = emenda.anvisa === 'pendente' || emenda.anvisa === 'nao';
  var out = { vigenteDesde: '', prazo: '' };
  if (soPlanilha || semAnvisa) out.vigenteDesde = '';
  else if (!coordenador) out.vigenteDesde = emenda.submetidaEm;
  else if (emenda.manifestacaoTipo === 'aprovada') out.vigenteDesde = emenda.manifestacaoEm;
  if (emenda.segurancaEm && emenda.manifestacaoTipo !== 'nao_aprovada' && emenda.anvisa !== 'nao') out.vigenteDesde = emenda.segurancaEm;
  if (emenda.situacao === 'cancelada') return { etapa: 'cancelada', rotulo: 'Cancelada', proximo: '', vigenteDesde: '', prazo: '' };
  if (!emenda.treinamentoEm && !soPlanilha) { out.etapa = 'recebida'; out.rotulo = 'Recebida'; out.proximo = 'Registrar o treinamento da equipe'; return out; }
  if (!emenda.submetidaEm) { out.etapa = 'treinada'; out.rotulo = 'Equipe treinada'; out.proximo = coordenador || emenda.aprovadaCepEm ? 'Submeter ao CEP-UCS' : 'Registrar a aprovação do CEP responsável'; return out; }
  if (emenda.manifestacaoEm && emenda.manifestacaoTipo !== 'pendencia') {
    out.etapa = 'concluida';
    out.rotulo = emenda.manifestacaoTipo === 'nao_aprovada' ? 'Não aprovada' : (coordenador ? 'Aprovada' : 'Manifestação arquivada');
    out.proximo = '';
    return out;
  }
  if (emenda.manifestacaoTipo === 'pendencia' && !emenda.respostaEm) {
    out.etapa = 'pendencia'; out.rotulo = 'Com pendência do CEP'; out.proximo = 'Responder a pendência';
    out.prazo = regSomarDiasUteis_(emenda.manifestacaoEm, REG_DIAS_UTEIS_PENDENCIA_, feriados || {});
    return out;
  }
  out.etapa = 'submetida';
  out.rotulo = coordenador ? 'Submetida, aguarda parecer' : (out.vigenteDesde ? 'Submetida e vigente' : 'Submetida');
  out.proximo = coordenador ? 'Arquivar o parecer do CEP' : 'Arquivar a manifestação do CEP-UCS';
  if (coordenador) {
    out.prazo = regSomarDiasUteis_(emenda.submetidaEm, REG_DIAS_UTEIS_PARECER_, feriados || {});
    // A pendência suspende o prazo do CEP; com a resposta, volta a correr o que restava (Despacho Inaep 2/2026, XI, XIII e XXII).
    if (emenda.respostaEm) out.prazo = regSomarDiasUteis_(emenda.respostaEm, regDiasUteisEntre_(emenda.manifestacaoEm, out.prazo, feriados || {}), feriados || {});
  }
  return out;
}

// Submissão inicial do IPS coordenador ou unicêntrico, em análise: o mesmo prazo do CEP da emenda (art. 14 da Lei 14.874/2024).
// No participante, o projeto chega aprovado pelo CEP do coordenador e não há prazo. Aprovação igual à submissão marca análise em curso.
// Histórico (projeto fora do cadastro ativo, encerrado ou com relatório enviado) não vira cobrança: mesma regra de regIniciais no cliente.
function regPrazoInicial_(ficha, projetos, relatorios, feriados) {
  if (ficha.papel !== 'coordenador' || !ficha.dataSubmissao || (ficha.dataAprovacao && ficha.dataAprovacao !== ficha.dataSubmissao)) return '';
  var projeto = regAchar_(projetos, ficha.id);
  var historico = !projeto || !projeto.ativo || ['encerrado', 'nao_acompanha', 'aguarda_final'].indexOf(ficha.prazoRelatorio.situacao) >= 0 ||
    relatorios.some(function(r) { return r.projetoId === ficha.id && r.situacao === 'enviado'; });
  return historico ? '' : regSomarDiasUteis_(ficha.dataSubmissao, REG_DIAS_UTEIS_PARECER_, feriados || {});
}

// ── SUSARs: ciclos da ata de ciência ─────────────────────────
// As mesmas regras estão em regSusarAberto/regSusarConta (IndexRegulatorioScripts.html); tests/regulatorio.test.js confere os dois lados.

// Em aberto hoje: a fazer, em assinatura, a conferir ou previsto cujo mês de referência já chegou. Previsto futuro não cobra nada.
function regSusarAberto_(ciclo, hoje) {
  return ['fazer', 'assinatura', 'conferir'].indexOf(ciclo.situacao) >= 0 || (ciclo.situacao === 'previsto' && ciclo.competencia <= hoje.slice(0, 7));
}

function regSusarConcluido_(ciclo) { return ciclo.situacao === 'concluido' || ciclo.situacao === 'zero'; }

// Dispensado (Note to File) ou encerrado: os ciclos antigos ficam na grade, mas não cobram.
function regSusarConta_(ficha) { return !ficha || ['dispensado', 'encerrado'].indexOf(ficha.susarRegime) < 0; }

function regSusarMeses_(ficha) { return Number(ficha && ficha.susarPeriodicidade || REG_SUSAR_PADRAO_MESES_); }

// Ata periódica com relatório parcial vencido ou a até 45 dias: falta ata de SUSAR para o relatório quando há ciclo aberto até o mês
// do prazo ou, passado um período completo desde a base do relatório, nenhum ciclo concluído (ou sem novos SUSARs) desde ela.
// As datas do relatório vêm só de prazoRelatorio (regPrazoRelatorio_).
function regSusarPendenteCep_(ficha, susars, hoje) {
  var p = ficha.prazoRelatorio || {};
  if (ficha.susarRegime !== 'ata' || (p.situacao !== 'vencido' && p.situacao !== 'proximo')) return false;
  var limite = p.prazo.slice(0, 7), desde = p.base.slice(0, 7);
  var ciclos = susars.filter(function(c) { return c.projetoId === ficha.id; });
  if (ciclos.some(function(c) { return c.competencia <= limite && regSusarAberto_(c, hoje); })) return true;
  return !ciclos.some(function(c) { return regSusarConcluido_(c) && c.competencia >= desde; }) && regSomarMeses_(p.base, regSusarMeses_(ficha)) <= hoje;
}

var REG_SUSAR_TAREFAS_ = { previsto: 'Preparar a ata de SUSAR', fazer: 'Preparar a ata de SUSAR', assinatura: 'Concluir a ata de SUSAR em assinatura', conferir: 'Conferir a ata de SUSAR' };

function regMesAbrev_(competencia) {
  return ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][Number(competencia.slice(5, 7)) - 1] + '/' + competencia.slice(0, 4);
}

// Ciclo aberto vira tarefa; com o relatório CEP vencido ou próximo, herda o prazo dele. Pendência sem ciclo aberto pede o registro da ata.
function regTarefasSusar_(dados, hoje) {
  var tarefas = [];
  var susars = dados.susars || [];
  susars.forEach(function(c) {
    var ficha = regAchar_(dados.estudos, c.projetoId);
    if (!regSusarAberto_(c, hoje) || !regSusarConta_(ficha) || !regAchar_(dados.projetos, c.projetoId)) return;
    var p = ficha ? ficha.prazoRelatorio : {};
    var urgente = !!ficha && ficha.susarRegime === 'ata' && (p.situacao === 'vencido' || p.situacao === 'proximo') && c.competencia <= p.prazo.slice(0, 7);
    tarefas.push({ tipo: 'susar', id: c.id, projetoId: c.projetoId, titulo: REG_SUSAR_TAREFAS_[c.situacao], detalhe: 'Referência ' + regMesAbrev_(c.competencia) + (c.observacoes ? ' · ' + c.observacoes : ''),
      prazo: urgente ? p.prazo : '', dias: urgente ? p.dias : null, desde: c.competencia + '-01' });
  });
  dados.estudos.forEach(function(ficha) {
    if (!ficha.susarPendenteCep || !regAchar_(dados.projetos, ficha.id) || susars.some(function(c) { return c.projetoId === ficha.id && regSusarAberto_(c, hoje); })) return;
    var p = ficha.prazoRelatorio;
    tarefas.push({ tipo: 'susar', id: '', projetoId: ficha.id, titulo: 'Registrar a ata de SUSAR do período', detalhe: 'Para o relatório parcial ao CEP', prazo: p.prazo, dias: p.dias, desde: p.base });
  });
  return tarefas;
}

function regTarefas_(dados, hoje) {
  var tarefas = regTarefasSusar_(dados, hoje);
  dados.estudos.forEach(function(ficha) {
    var aberto = dados.relatorios.filter(function(r) { return r.projetoId === ficha.id && r.situacao !== 'enviado'; })[0];
    var prazo = ficha.prazoRelatorio;
    if (prazo.situacao === 'aguarda_final' && !(aberto && aberto.tipo === 'final')) tarefas.push({ tipo: 'final', id: '', projetoId: ficha.id, titulo: 'Enviar o relatório final', detalhe: prazo.motivo, prazo: '', dias: null, desde: prazo.desde });
    if (!aberto && prazo.situacao !== 'vencido' && prazo.situacao !== 'proximo') return;
    tarefas.push({ tipo: 'relatorio', id: aberto ? aberto.id : '', projetoId: ficha.id, prazo: prazo.prazo || '', dias: prazo.prazo ? prazo.dias : null, desde: prazo.calculada || prazo.desde || '',
      titulo: !aberto ? 'Preparar o relatório parcial' : (aberto.situacao === 'numerado' ? 'Registrar o envio do relatório ' : 'Concluir o relatório ') + aberto.tipo });
  });
  // Toda submissão inicial em andamento vira tarefa, como na aba Submissões. Só a do coordenador em análise tem prazo.
  regIniciais_(dados).forEach(function(inicial) {
    if (!inicial.etapa.proximo) return;
    var prazo = inicial.etapa.prazo, ficha = regAchar_(dados.estudos, inicial.projetoId);
    tarefas.push({ tipo: 'inicial', id: inicial.projetoId, projetoId: inicial.projetoId, titulo: inicial.etapa.proximo, detalhe: 'Submissão inicial',
      prazo: prazo, dias: prazo ? regDiasEntre_(hoje, prazo) : null, desde: ficha.dataSubmissao || ficha.dataAnuencia || ficha.dataAprovacao });
  });
  dados.emendas.forEach(function(emenda) {
    if (!emenda.etapa.proximo) return;
    tarefas.push({ tipo: 'emenda', id: emenda.id, projetoId: emenda.projetoId, titulo: emenda.etapa.proximo, detalhe: emenda.titulo,
      prazo: emenda.etapa.prazo, dias: emenda.etapa.prazo ? regDiasEntre_(hoje, emenda.etapa.prazo) : null,
      desde: emenda.submetidaEm || emenda.treinamentoEm || emenda.recebidaEm });
  });
  var doRelatorio = {};
  dados.relatorios.forEach(function(r) { if (r.cartaId) doRelatorio[r.cartaId] = true; });
  dados.cartas.forEach(function(carta) {
    // A planilha de correspondência não registra o envio: carta importada não vira cobrança.
    if (carta.situacao === 'cancelada' || carta.enviadaEm || carta.origem === 'importada' || doRelatorio[carta.id]) return;
    tarefas.push({ tipo: 'carta', id: carta.id, projetoId: carta.projetoId, titulo: 'Registrar o envio da carta ' + regRotuloCarta_(carta),
      detalhe: carta.assunto, prazo: '', dias: null, desde: carta.data });
  });
  // Com prazo primeiro, do mais atrasado ao mais distante; depois, o que espera há mais tempo.
  return tarefas.sort(function(a, b) {
    if ((a.dias === null) !== (b.dias === null)) return a.dias === null ? 1 : -1;
    if (a.dias !== null && a.dias !== b.dias) return a.dias - b.dias;
    return String(a.desde || '') < String(b.desde || '') ? -1 : 1;
  });
}

// ── Consulta ─────────────────────────────────────────────────

function regLerTudo_(ss) {
  // Ciclo de SUSAR excluído fica só na aba (rastro), fora das telas e das contas.
  return { estudos: regLer_(ss, 'estudos'), cartas: regLer_(ss, 'cartas'), relatorios: regLer_(ss, 'relatorios'), emendas: regLer_(ss, 'emendas'),
    susars: regLer_(ss, 'susars').filter(function(c) { return c.situacao !== 'excluido'; }) };
}

// Totais com as erratas aplicadas: é o número que vale para o próximo relatório.
function regTotaisVigentes_(relatorio) {
  var totais = regJson_(relatorio.totais, {});
  regJson_(relatorio.erratas, []).forEach(function(errata) { totais[errata.campo] = errata.para; });
  return totais;
}

function regSemLinha_(registro) {
  return regMesclar_(registro);
}

// Cadastros com os prazos e emendas com a etapa: a mesma regra serve ao painel do módulo e ao resumo do Dashboard.
// Os feriados só são lidos quando algum prazo em dias úteis precisa deles.
function regCalcular_(dados, hoje) {
  var precisaFeriados = dados.emendas.some(function(e) { return e.situacao !== 'cancelada' && e.submetidaEm && (e.papel === 'coordenador' || e.manifestacaoTipo === 'pendencia'); }) ||
    dados.estudos.some(function(f) { return f.papel === 'coordenador' && f.dataSubmissao && (!f.dataAprovacao || f.dataAprovacao === f.dataSubmissao); });
  var feriados = precisaFeriados ? getAgendaFeriadosPendenciasMap_() : {};
  var projetos = regComSubestudos_(regProjetos_(), dados.estudos);
  return {
    projetos: projetos,
    estudos: dados.estudos.map(function(e) {
      var out = regSemLinha_(e);
      out.apelidos = regJson_(e.apelidos, []);
      out.prazoRelatorio = regPrazoRelatorio_(e, dados.relatorios, hoje);
      out.prazoInicial = regPrazoInicial_(out, projetos, dados.relatorios, feriados);
      out.susarPendenteCep = regSusarPendenteCep_(out, dados.susars || [], hoje);
      return out;
    }),
    emendas: dados.emendas.map(function(e) {
      var out = regSemLinha_(e);
      out.etapa = regEmendaEtapa_(e, feriados);
      return out;
    })
  };
}

function getRegulatorioPainel() {
  var access = regAcesso_();
  var hoje = regHoje_();
  var dados = codexMeasurePerformance_('getRegulatorioPainel', 'abas', {}, function() { return regLerTudo_(getCodexSpreadsheet_()); });
  var calculo = regCalcular_(dados, hoje);
  var painel = {
    ok: true, podeEditar: access.regulatorioEdita, hoje: hoje, projetos: calculo.projetos, camposTotais: REG_TOTAIS_, tiposEag: REG_EAG_TIPOS_, modelosCarta: REG_MODELOS_CARTA_,
    estudos: calculo.estudos,
    cartas: dados.cartas.map(regSemLinha_),
    relatorios: dados.relatorios.map(function(r) {
      var out = regSemLinha_(r);
      out.totais = regJson_(r.totais, {});
      out.totaisVigentes = regTotaisVigentes_(r);
      out.erratas = regJson_(r.erratas, []);
      out.consolidado = regJson_(r.consolidado, {});
      return out;
    }),
    emendas: calculo.emendas,
    susars: dados.susars.map(regSemLinha_)
  };
  painel.tarefas = regTarefas_(painel, hoje);
  return painel;
}

// ── Resumo para o Dashboard ──────────────────────────────────
// Só os números já agregados: a lista completa continua exclusiva de getRegulatorioPainel.
// As regras repetem as dos indicadores do módulo (regIndicadoresHtml, regItens, regContar, regPassaFiltro,
// regIniciais e regTodosTempos em IndexRegulatorioScripts.html); tests/regulatorio.test.js confere os dois lados.
// A autorização é de quem chama (getDashboardRegulatorioData). Lê as abas sem criá-las.

function getRegulatorioDashboardResumo_() {
  var hoje = regHoje_();
  var dados = regLerTudo_(getCodexSpreadsheet_());
  var calculo = regCalcular_(dados, hoje);
  return regResumoDashboard_({ hoje: hoje, projetos: calculo.projetos, estudos: calculo.estudos, emendas: calculo.emendas,
    cartas: dados.cartas, relatorios: dados.relatorios, susars: dados.susars });
}

function regSubestudosDe_(projetos, id) {
  return projetos.filter(function(p) { return p.principalId === id; });
}

// Mesmo conjunto da aba Projetos sem busca: projetos com cadastro ou ativos.
function regItensProjetos_(d) {
  return d.projetos.map(function(p) { return { p: p, f: regAchar_(d.estudos, p.id) }; }).filter(function(item) { return item.f || item.p.ativo; });
}

function regFiltroProjeto_(d, filtro, item) {
  if (!filtro) return true;
  var situacao = item.f ? item.f.prazoRelatorio.situacao : '';
  if (filtro === 'prazo') return situacao === 'vencido' || situacao === 'proximo';
  if (filtro === 'final') return situacao === 'aguarda_final';
  // Cadastro incompleto de estudo não ativo é histórico.
  var encerrado = situacao === 'encerrado' || situacao === 'nao_acompanha' || (situacao === 'incompleta' && !item.p.ativo);
  if (filtro === 'encerrado') return encerrado;
  if (filtro === 'andamento') return !encerrado;
  return (!item.f || (situacao === 'incompleta' && item.p.ativo)) && !regSubestudosDe_(d.projetos, item.p.id).length;
}

// O projeto dividido em subestudos é só o título do grupo: quem conta são os subestudos.
function regContaProjeto_(d, filtro, item) {
  var grupo = (!item.f || item.f.prazoRelatorio.situacao === 'incompleta') && regSubestudosDe_(d.projetos, item.p.id).length;
  return !grupo && regFiltroProjeto_(d, filtro, item);
}

// Submissão inicial no formato da emenda, com as datas do cadastro (regIniciais no navegador).
function regIniciais_(d) {
  return d.estudos.filter(function(f) { return f.dataAnuencia || f.dataSubmissao || f.dataAprovacao; }).map(function(f) {
    var p = regAchar_(d.projetos, f.id), coordenador = f.papel === 'coordenador', aprovada = f.dataAprovacao !== f.dataSubmissao ? f.dataAprovacao : '', etapa;
    var historico = !p || !p.ativo || ['encerrado', 'nao_acompanha', 'aguarda_final'].indexOf(f.prazoRelatorio.situacao) >= 0 ||
      d.relatorios.some(function(r) { return r.projetoId === f.id && r.situacao === 'enviado'; });
    if (coordenador ? aprovada : f.dataSubmissao && (f.dataAprovacao || historico)) etapa = ['concluida', ''];
    else if (historico) etapa = ['sem_data', ''];
    // No participante, o CEP-UCS não reanalisa (análise única): falta só arquivar o parecer administrativo.
    else if (f.dataSubmissao) etapa = ['submetida', coordenador ? 'Registrar a aprovação do CEP' : 'Arquivar o parecer do CEP-UCS'];
    else etapa = ['recebida', 'Submeter ao CEP-UCS'];
    return { inicial: true, projetoId: f.id, etapa: { etapa: etapa[0], proximo: etapa[1], prazo: etapa[0] === 'submetida' ? f.prazoInicial || '' : '' } };
  });
}

function regMediana_(dias) {
  var d = dias.slice().sort(function(a, b) { return a - b; });
  return d.length ? (d[(d.length - 1) >> 1] + d[d.length >> 1]) / 2 : null;
}

// pares: [início, fim]. Sem uma das datas, com o fim antes do início ou no mesmo dia, o registro não entra.
function regTempos_(pares, hoje) {
  var corte = (Number(hoje.slice(0, 4)) - 1) + hoje.slice(4);
  var validos = pares.filter(function(p) { return p[0] && p[1] && p[1] > p[0]; });
  function resumo(lista) {
    var dias = lista.map(function(p) { return regDiasEntre_(p[0], p[1]); });
    return { n: dias.length, mediana: regMediana_(dias) };
  }
  return { geral: resumo(validos), recente: resumo(validos.filter(function(p) { return p[1] > corte; })) };
}

function regCepUcs_(cep) { return /^cep[\s\/-]*ucs$/i.test(regTexto_(cep)); }

function regResumoDashboard_(d) {
  var itens = regItensProjetos_(d);
  var contados = itens.filter(function(item) { return regContaProjeto_(d, 'andamento', item); });
  function situacao(nome) { return d.estudos.filter(function(f) { return f.prazoRelatorio.situacao === nome; }).length; }
  var vencidos = situacao('vencido'), proximos = situacao('proximo'), emDia = situacao('em_dia'), comPrazo = vencidos + proximos + emDia;
  var fichaPendente = itens.filter(function(item) { return regContaProjeto_(d, 'incompleta', item); }).length;

  var submissoes = regIniciais_(d).concat(d.emendas).filter(function(e) { return !!e.etapa.proximo; });
  function naEtapa(nomes) { return submissoes.filter(function(e) { return nomes.indexOf(e.etapa.etapa) >= 0; }).length; }

  var emendas = d.emendas.filter(function(e) { return e.situacao !== 'cancelada'; });
  var inicial = regTempos_(d.estudos.map(function(f) { return [f.dataSubmissao, f.dataAprovacao]; }), d.hoje);
  var equipe = regTempos_(emendas.map(function(e) { return [e.recebidaEm, e.submetidaEm]; }), d.hoje);
  var cep = regTempos_(emendas.filter(function(e) { return e.manifestacaoTipo !== 'pendencia'; }).map(function(e) { return [e.submetidaEm, e.manifestacaoEm]; }), d.hoje);
  // Com poucas emendas recebidas pelo app, a mediana da equipe ainda não diz nada: até lá, vale o tempo do CEP.
  var daEquipe = equipe.geral.n >= 5, tempoEmenda = daEquipe ? equipe : cep;

  var ano = d.hoje.slice(0, 4);
  var doAno = d.cartas.filter(function(c) { return String(c.ano) === ano; });
  var ultima = doAno.slice().sort(function(a, b) { return Number(b.numero) - Number(a.numero); })[0];

  var comFicha = contados.filter(function(item) { return item.f; });
  function papel(nome) { return comFicha.filter(function(item) { return item.f.papel === nome; }).length; }
  var cepUcs = comFicha.filter(function(item) { return regCepUcs_(item.f.cepResponsavel); }).length;
  var cepOutro = comFicha.filter(function(item) { return regTexto_(item.f.cepResponsavel) && !regCepUcs_(item.f.cepResponsavel); }).length;

  return {
    ok: true, hoje: d.hoje,
    projetos: { andamento: contados.length, coordenador: contados.filter(function(item) { return item.f && item.f.papel === 'coordenador'; }).length, fichaPendente: fichaPendente },
    relatorios: { comPrazo: comPrazo, emDia: emDia, proximos: proximos, vencidos: vencidos, aguardaFinal: situacao('aguarda_final'), fichaPendente: fichaPendente,
      noPrazoPct: comPrazo ? Math.floor((comPrazo - vencidos) * 100 / comPrazo) : null },
    submissoes: { andamento: submissoes.length, aSubmeter: naEtapa(['recebida', 'treinada']), emAnalise: naEtapa(['submetida']), pendencia: naEtapa(['pendencia']),
      atrasadas: submissoes.filter(function(e) { return e.etapa.prazo && regDiasEntre_(d.hoje, e.etapa.prazo) < 0; }).length },
    tempos: { inicial: { n: inicial.geral.n, mediana: inicial.geral.mediana, recenteN: inicial.recente.n, recenteMediana: inicial.recente.mediana },
      emendas: { n: tempoEmenda.geral.n, mediana: tempoEmenda.geral.mediana, origem: daEquipe ? 'equipe' : 'cep' } },
    cartas: { ano: ano, emitidas: doAno.filter(function(c) { return c.situacao !== 'cancelada'; }).length, ultima: ultima ? regRotuloCarta_(ultima) : '',
      semEnvio: d.cartas.filter(function(c) { return c.situacao !== 'cancelada' && !c.enviadaEm && c.origem !== 'importada'; }).length },
    perfil: { total: comFicha.length, participante: papel('participante'), coordenador: papel('coordenador'), papelNaoInformado: comFicha.length - papel('participante') - papel('coordenador'),
      cepUcs: cepUcs, cepOutro: cepOutro, cepNaoInformado: comFicha.length - cepUcs - cepOutro },
    calendario: regCalendarioRelatorios_(d.estudos, d.hoje),
    susars: regSusarResumo_(d),
    periodos: regPeriodosDashboard_(d, daEquipe)
  };
}

// Atas de SUSAR, fotografia de hoje: ciclos em aberto (os mesmos de Para fazer), projetos com pendência para o relatório CEP
// e a situação de cada projeto com regime configurado (encerrado fica de fora). Mesma conta de regIndicadoresHtml e regSusarSituacao no módulo.
function regSusarResumo_(d) {
  var susars = d.susars || [];
  function doCadastro(id) { return !!regAchar_(d.projetos, id); }
  var abertos = susars.filter(function(c) { return doCadastro(c.projetoId) && regSusarConta_(regAchar_(d.estudos, c.projetoId)) && regSusarAberto_(c, d.hoje); });
  var situacao = { emDia: 0, assinatura: 0, fazer: 0, aguardando: 0, dispensado: 0 };
  d.estudos.forEach(function(f) {
    if (!f.susarRegime || f.susarRegime === 'encerrado' || !doCadastro(f.id)) return;
    var meus = abertos.filter(function(c) { return c.projetoId === f.id; });
    situacao[f.susarRegime === 'dispensado' ? 'dispensado' : meus.some(function(c) { return c.situacao === 'assinatura'; }) ? 'assinatura'
      : meus.length ? 'fazer' : f.susarRegime === 'aguardando' ? 'aguardando' : 'emDia']++;
  });
  var pendentes = d.estudos.filter(function(f) { return f.susarPendenteCep && doCadastro(f.id); });
  return { abertos: abertos.length, assinatura: abertos.filter(function(c) { return c.situacao === 'assinatura'; }).length, pendentesCep: pendentes.length,
    pendentesVencidos: pendentes.filter(function(f) { return f.prazoRelatorio.situacao === 'vencido'; }).length,
    projetos: d.estudos.filter(function(f) { return (f.susarRegime === 'ata' || f.susarRegime === 'aguardando') && doCadastro(f.id); }).length, situacao: situacao };
}

// Mesma normalização de norm() no navegador: sem acento e em minúsculas, com a pontuação preservada para os \b das regras.
function regNormTexto_(valor) {
  return regTexto_(valor).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

// Tipo da carta: a mesma regra de regTipoCarta (IndexRegulatorioScripts.html); tests/regulatorio.test.js compara os dois lados.
// Pelo modelo ou pelo relatório vinculado; nas demais, pelo assunto escrito, com as abreviações da planilha.
var REG_TIPOS_CARTA_ = ['relatorio', 'emenda', 'evento', 'submissao', 'notificacao', 'outro'];
function regTipoCarta_(carta, cartasDeRelatorio) {
  var texto = regNormTexto_(carta.assunto);
  if (cartasDeRelatorio[carta.id]) return 'relatorio';
  if (carta.modelo && carta.modelo !== 'submissao' || /desvio|violac|\beag\b|evento adverso/.test(texto)) return 'evento';
  if (/emenda/.test(texto)) return 'emenda';
  if (/\bnoti/.test(texto)) return 'notificacao';
  if (carta.modelo || /submiss|pacote inicial/.test(texto)) return 'submissao';
  return /^rel\b|relatorio/.test(texto) ? 'relatorio' : 'outro';
}

// Relatórios em aberto pelo mês do prazo: atrasados, os 6 meses a partir do mês de hoje e o que vence depois.
// Fotografia de hoje: o recorte de período do Dashboard não muda este gráfico.
function regCalendarioRelatorios_(estudos, hoje) {
  var meses = [], idx = {};
  for (var i = 0; i < 6; i++) {
    var chave = regSomarMeses_(hoje.slice(0, 7) + '-01', i).slice(0, 7);
    idx[chave] = i;
    meses.push({ mes: chave, n: 0 });
  }
  var out = { atrasados: 0, meses: meses, depois: 0, prorrogados: 0 };
  estudos.forEach(function(f) {
    var p = f.prazoRelatorio;
    if (['vencido', 'proximo', 'em_dia'].indexOf(p.situacao) < 0) return;
    if (p.prorrogado === true) out.prorrogados++;
    var chave = String(p.prazo || '').slice(0, 7);
    if (p.situacao === 'vencido') out.atrasados++;
    else if (Object.prototype.hasOwnProperty.call(idx, chave)) meses[idx[chave]].n++;
    else out.depois++;
  });
  return out;
}

// Recorte por período do Dashboard: tudo já agregado por mês ('aaaa-mm'), ano ('aaaa') e global, para o navegador trocar
// Global, Ano e Mês sem nova consulta. Só contagens, medianas e o rótulo da última carta: nenhuma lista de registros.
// Campos zerados ficam de fora para o cache de sessão continuar pequeno.
function regPeriodosDashboard_(d, daEquipe) {
  var meses = {}, anos = {}, global = {}, anosVistos = {};
  var temposDias = { meses: {}, anos: {}, global: { inicial: [], emendas: [] } };
  anosVistos[d.hoje.slice(0, 4)] = true;
  function mesDe(iso) { return regIsoValida_(iso) ? iso.slice(0, 7) : ''; }
  function alvos(ano, mes) {
    if (!ano) return [];
    anosVistos[ano] = true;
    var lista = [global, anos[ano] = anos[ano] || {}];
    if (mes) lista.push(meses[mes] = meses[mes] || {});
    return lista;
  }
  function somar(ano, mes, grupo, campo) {
    alvos(ano, mes).forEach(function(b) {
      b[grupo] = b[grupo] || {};
      b[grupo][campo] = (b[grupo][campo] || 0) + 1;
    });
  }
  function dias(fim, inicio, serie) {
    var mes = mesDe(fim);
    if (!mes || !regIsoValida_(inicio) || fim <= inicio) return;
    var n = regDiasEntre_(inicio, fim), ano = mes.slice(0, 4);
    anosVistos[ano] = true;
    [temposDias.global, temposDias.anos[ano] = temposDias.anos[ano] || { inicial: [], emendas: [] },
      temposDias.meses[mes] = temposDias.meses[mes] || { inicial: [], emendas: [] }].forEach(function(t) { t[serie].push(n); });
  }

  // Cartas: o ano da numeração; o mês, pela data da carta quando ela é do mesmo ano.
  var cartasDeRelatorio = {};
  d.relatorios.forEach(function(r) { if (r.cartaId) cartasDeRelatorio[r.cartaId] = true; });
  var ultimas = [];
  d.cartas.forEach(function(c) {
    var ano = /^\d{4}$/.test(String(c.ano)) ? String(c.ano) : (mesDe(c.data) ? c.data.slice(0, 4) : '');
    var mes = mesDe(c.data) && c.data.slice(0, 4) === ano ? c.data.slice(0, 7) : '';
    if (!ano) return;
    // A última carta segue a regra do cartão atual: a de maior número no recorte, mesmo cancelada.
    alvos(ano, mes).forEach(function(b) {
      var u = b.ultimaCarta;
      if (!u || Number(ano) > u[0] || (Number(ano) === u[0] && Number(c.numero) > u[1])) b.ultimaCarta = [Number(ano), Number(c.numero), c];
      if (ultimas.indexOf(b) < 0) ultimas.push(b);
    });
    if (c.situacao === 'cancelada') return;
    somar(ano, mes, 'cartas', 'emitidas');
    somar(ano, mes, 'cartasTipo', regTipoCarta_(c, cartasDeRelatorio));
    if (!c.enviadaEm && c.origem !== 'importada') somar(ano, mes, 'cartas', 'semEnvio');
  });
  ultimas.forEach(function(b) {
    b.cartas = b.cartas || {};
    b.cartas.ultima = regRotuloCarta_(b.ultimaCarta[2]);
    delete b.ultimaCarta;
  });

  // Entregas concluídas, pela data de conclusão.
  d.relatorios.forEach(function(r) {
    var mes = mesDe(r.enviadoEm);
    if (r.situacao !== 'enviado' || !mes) return;
    somar(mes.slice(0, 4), mes, 'entregas', r.tipo === 'final' ? 'final' : 'parcial');
  });
  d.estudos.forEach(function(f) {
    var mes = mesDe(f.dataAprovacao);
    // Aprovação igual à submissão marca análise em curso (regPrazoInicial_): não é entrega.
    if (mes && f.dataAprovacao !== f.dataSubmissao) somar(mes.slice(0, 4), mes, 'entregas', 'inicial');
    dias(f.dataAprovacao, f.dataSubmissao, 'inicial');
  });
  d.emendas.forEach(function(e) {
    if (e.situacao === 'cancelada') return;
    // Mesma série do cartão de tempo atual: a da equipe com 5 ou mais, senão a do CEP.
    if (daEquipe) dias(e.submetidaEm, e.recebidaEm, 'emendas');
    else if (e.manifestacaoTipo !== 'pendencia') dias(e.manifestacaoEm, e.submetidaEm, 'emendas');
    if (e.manifestacaoTipo === 'nao_aprovada') return;
    // Concluída: pela manifestação. Centro participante: vigente desde a submissão ao CEP-UCS.
    var fim = e.etapa.etapa === 'concluida' ? e.manifestacaoEm
      : (e.etapa.etapa === 'submetida' && e.papel !== 'coordenador' ? e.submetidaEm : '');
    var mes = mesDe(fim);
    if (mes) somar(mes.slice(0, 4), mes, 'entregas', 'emenda');
  });

  // Atas de SUSAR concluídas ou sem novos SUSARs: pela data de conclusão; sem ela, pelo mês de referência.
  (d.susars || []).forEach(function(c) {
    if (!regSusarConcluido_(c)) return;
    var mes = mesDe(c.concluidoEm) || (/^\d{4}-\d{2}$/.test(c.competencia) ? c.competencia : '');
    if (mes) somar(mes.slice(0, 4), mes, 'entregas', 'susar');
  });

  function tempos(b, t) {
    if (!t) return;
    ['inicial', 'emendas'].forEach(function(serie) {
      if (!t[serie].length) return;
      b.tempos = b.tempos || {};
      b.tempos[serie] = { n: t[serie].length, mediana: regMediana_(t[serie]) };
    });
  }
  tempos(global, temposDias.global);
  Object.keys(temposDias.anos).forEach(function(ano) { tempos(anos[ano] = anos[ano] || {}, temposDias.anos[ano]); });
  Object.keys(temposDias.meses).forEach(function(mes) { tempos(meses[mes] = meses[mes] || {}, temposDias.meses[mes]); });

  return { version: 1, hoje: d.hoje, origemEmendas: daEquipe ? 'equipe' : 'cep', anosDisponiveis: Object.keys(anosVistos).sort().reverse(),
    global: global, anos: anos, meses: meses };
}

// Contagem do cadastro só para conferência: o cadastro do app não cobre o histórico anterior a 2026.
function getRegulatorioContagem(projetoId) {
  regAcesso_();
  var projeto = regProjeto_(projetoId);
  // O cadastro de participantes não separa os subestudos: o total do projeto não serve de conferência.
  if (projeto.principalId) return { projetoId: projeto.id, contagem: {} };
  var stats = getParticipantesStatsPorProjeto_();
  var atual = stats[normText_(projeto.nome)] || stats[normText_(projeto.codigo)] || { total: 0, ativos: 0, falhasTriagem: 0 };
  return { projetoId: projeto.id, contagem: { selecionados: atual.total, ativos: atual.ativos, excluidosSelecao: atual.falhasTriagem } };
}

// ── Cadastro do estudo ──────────────────────────────────────────

function regCaae_(valor) {
  var texto = regTexto_(valor);
  if (!texto) return '';
  var digitos = texto.replace(/[.\s-]/g, '');
  if (!/^\d{17}$/.test(digitos)) throw new Error('CAAE inválido: são 17 dígitos, no formato 00000000.0.0000.0000.');
  return digitos.slice(0, 8) + '.' + digitos.slice(8, 9) + '.' + digitos.slice(9, 13) + '.' + digitos.slice(13);
}

// Índice nome/código/apelido → projeto. Grafia que serve a mais de um estudo não vincula nenhum.
function regIndiceEstudos_(projetos, fichas) {
  var indice = Object.create(null);
  function incluir(texto, id) {
    var chave = regNorm_(texto);
    if (!chave) return;
    if (indice[chave] === undefined) indice[chave] = id;
    else if (indice[chave] !== id) indice[chave] = null;
  }
  projetos.forEach(function(p) { incluir(p.nome, p.id); incluir(p.codigo, p.id); });
  fichas.forEach(function(f) { regJson_(f.apelidos, []).forEach(function(apelido) { incluir(apelido, f.id); }); });
  return indice;
}

function regApelidos_(valor, projetoId, projetos, fichas) {
  if (!Array.isArray(valor) || valor.length > 30) throw new Error('Informe até 30 apelidos.');
  var vistos = {};
  var outros = regIndiceEstudos_(projetos.filter(function(p) { return p.id !== projetoId; }), fichas.filter(function(f) { return f.id !== projetoId; }));
  return valor.map(function(item) { return regTexto_(item, 80, 'Cada apelido'); }).filter(function(item) {
    var chave = regNorm_(item);
    if (!chave || vistos[chave]) return false;
    vistos[chave] = true;
    if (outros[chave] !== undefined) throw new Error('O nome "' + item + '" já identifica outro projeto.');
    return true;
  });
}

function regFichaNova_(projetoId) {
  return { id: projetoId, caae: '', papel: 'participante', cepResponsavel: '', dataAprovacao: '', dataAnuencia: '', dataSubmissao: '',
    basePrimeiroRelatorio: '', periodicidade: '', apelidos: '[]', acompanhar: 'Sim', observacoes: '', finalDesde: '', finalMotivo: '',
    principalId: '', subestudo: '', titulo: '', dataTreinamento: '', pendenciaInicialEm: '', prorrogadoBase: '',
    susarRegime: '', susarPeriodicidade: '', susarCanal: '', susarObservacoes: '' };
}

// Ciência de SUSARs no cadastro. Ata periódica ou aguardando o 1º SUSAR sem periodicidade: vale a trimestral, padrão do centro.
function regAplicarSusarFicha_(ficha, payload) {
  if (regTem_(payload, 'susarRegime')) ficha.susarRegime = regOpcao_(payload.susarRegime, REG_SUSAR_REGIMES_, 'Selecione como o projeto registra a ciência de SUSARs.');
  if (regTem_(payload, 'susarPeriodicidade')) ficha.susarPeriodicidade = regOpcao_(payload.susarPeriodicidade, [''].concat(REG_SUSAR_PERIODICIDADES_), 'Selecione a periodicidade da ata de SUSAR.');
  if (regTem_(payload, 'susarCanal')) ficha.susarCanal = regTexto_(payload.susarCanal, 120, 'O canal dos SUSARs');
  if (regTem_(payload, 'susarObservacoes')) ficha.susarObservacoes = regTexto_(payload.susarObservacoes, 600, 'As regras dos SUSARs');
  if ((ficha.susarRegime === 'ata' || ficha.susarRegime === 'aguardando') && !ficha.susarPeriodicidade) ficha.susarPeriodicidade = REG_SUSAR_PADRAO_MESES_;
}

// Cartas importadas antes do subestudo ficaram só com o nome escrito: ao criá-lo, passam a ser dele.
function regVincularCartas_(ctx, ficha) {
  var cartas = regLer_(ctx.ss, 'cartas').filter(function(c) { return !c.projetoId && regNorm_(c.estudoTexto) === regNorm_(ficha.subestudo); });
  if (!cartas.length) return 0;
  var sh = regAbaEscrita_(ctx.ss, 'cartas');
  // Linha a linha: são poucas cartas, não vizinhas, e só na criação do subestudo.
  codexWriteAuditChangesBatch_(cartas.map(function(anterior) {
    var carta = regMesclar_(anterior);
    carta.projetoId = ficha.id;
    regCarimbar_(ctx, carta, anterior);
    regEscreverLinhas_(sh, anterior._linha, [regLinha_('cartas', carta)]);
    return { moduleName: REG_MODULO_, action: ctx.acao, recordId: carta.id, changes: regMudancas_('cartas', anterior, carta), note: 'Vínculo com o subestudo' };
  }));
  return cartas.length;
}

function salvarRegulatorioEstudo(payload) {
  payload = payload || {};
  return regEscrever_('salvarRegulatorioEstudo', function(ctx) {
    var cadastro = regProjetos_();
    var fichas = regLer_(ctx.ss, 'estudos');
    var projetos = regComSubestudos_(cadastro, fichas);
    var projeto = regAchar_(projetos, regTexto_(payload.id));
    var novoSub = regTexto_(payload.principalId) && (!projeto || !regTexto_(payload.versao));
    if (novoSub && projeto && projeto.principalId === payload.principalId) {
      // Repetição depois de uma resposta perdida: completa o vínculo das cartas, se faltou.
      regVincularCartas_(ctx, regAchar_(fichas, projeto.id));
      return { ok: true, id: projeto.id, message: 'Subestudo já registrado.' };
    }
    if (novoSub) {
      var principal = regAchar_(cadastro, regTexto_(payload.principalId));
      projeto = principal && !projeto ? { id: regId_(payload.id), nome: principal.nome + ' · ' + regTexto_(payload.subestudo) } : null;
    }
    if (!projeto) throw new Error('Selecione um projeto do Cadastro de Projetos.');
    var anterior = regAchar_(fichas, projeto.id);
    regConferirVersao_(anterior, payload.versao);
    var ficha = regMesclar_(anterior, regFichaNova_(projeto.id));
    if (novoSub) ficha.principalId = principal.id;
    if (ficha.principalId) {
      if (regTem_(payload, 'subestudo')) ficha.subestudo = regTexto_(payload.subestudo, 80, 'O nome do subestudo');
      if (regTem_(payload, 'titulo')) ficha.titulo = regTexto_(payload.titulo, 800, 'O título do subestudo');
      if (!regNorm_(ficha.subestudo)) throw new Error('Informe o nome do subestudo.');
      if (!anterior || ficha.subestudo !== anterior.subestudo) regApelidos_([ficha.subestudo], projeto.id, projetos, fichas);
    }
    if (regTem_(payload, 'caae')) ficha.caae = regCaae_(payload.caae);
    if (ficha.caae && fichas.some(function(f) { return f.id !== projeto.id && f.caae === ficha.caae; })) throw new Error('Este CAAE já está no cadastro de outro projeto.');
    if (regTem_(payload, 'papel')) ficha.papel = regOpcao_(payload.papel, REG_PAPEIS_, 'Informe o papel do IPS no projeto.');
    if (regTem_(payload, 'cepResponsavel')) ficha.cepResponsavel = regTexto_(payload.cepResponsavel, 160, 'O CEP responsável');
    if (regTem_(payload, 'dataAprovacao')) ficha.dataAprovacao = regData_(payload.dataAprovacao, 'Aprovação', ctx.hoje);
    if (regTem_(payload, 'dataAnuencia')) ficha.dataAnuencia = regData_(payload.dataAnuencia, 'Anuência institucional', ctx.hoje);
    if (regTem_(payload, 'dataSubmissao')) ficha.dataSubmissao = regData_(payload.dataSubmissao, 'Submissão ao CEP-UCS', ctx.hoje);
    if (regTem_(payload, 'dataTreinamento')) ficha.dataTreinamento = regData_(payload.dataTreinamento, 'Equipe treinada em', ctx.hoje);
    if (regTem_(payload, 'pendenciaInicialEm')) ficha.pendenciaInicialEm = regData_(payload.pendenciaInicialEm, 'Pendência do CEP em', ctx.hoje);
    if (ficha.pendenciaInicialEm && ficha.dataSubmissao && ficha.pendenciaInicialEm < ficha.dataSubmissao) throw new Error('A pendência do CEP não pode ser anterior à submissão.');
    if (ficha.pendenciaInicialEm && ficha.dataAprovacao && ficha.pendenciaInicialEm > ficha.dataAprovacao) throw new Error('A pendência do CEP não pode ser posterior à aprovação.');
    if (regTem_(payload, 'basePrimeiroRelatorio')) ficha.basePrimeiroRelatorio = regOpcao_(payload.basePrimeiroRelatorio, [''].concat(REG_BASES_), 'Escolha de qual data conta o 1º relatório.');
    // Periodicidade não é mais editada: o valor legado da aba fica como estava.
    if (regTem_(payload, 'acompanhar')) ficha.acompanhar = regOpcao_(payload.acompanhar, ['Sim', 'Final', 'Não'], 'Informe se o projeto deve ser acompanhado.');
    if (regTem_(payload, 'finalDesde')) ficha.finalDesde = regData_(payload.finalDesde, 'Aguarda desde', ctx.hoje);
    if (regTem_(payload, 'finalMotivo')) ficha.finalMotivo = regTexto_(payload.finalMotivo, 200, 'O motivo da espera');
    if (ficha.acompanhar !== 'Final') ficha.finalDesde = ficha.finalMotivo = '';
    else if (!ficha.finalDesde || !ficha.finalMotivo) throw new Error('Informe desde quando e por que o projeto aguarda o relatório final.');
    if (regTem_(payload, 'observacoes')) ficha.observacoes = regTexto_(payload.observacoes, 2000, 'As observações');
    if (regTem_(payload, 'apelidos')) ficha.apelidos = JSON.stringify(regApelidos_(payload.apelidos, projeto.id, projetos, fichas));
    regAplicarSusarFicha_(ficha, payload);
    if (ficha.basePrimeiroRelatorio === 'aprovacao' && !ficha.dataAprovacao) throw new Error('Informe a data da aprovação: o 1º relatório conta dela.');
    if (ficha.basePrimeiroRelatorio === 'submissao' && !ficha.dataSubmissao) throw new Error('Informe a data da submissão ao CEP-UCS: o 1º relatório conta dela.');
    regSalvar_(ctx, 'estudos', ficha, anterior);
    var vinculadas = novoSub ? regVincularCartas_(ctx, ficha) : 0;
    return { ok: true, id: ficha.id, message: 'Cadastro de ' + projeto.nome + ' salvo.' + (!vinculadas ? '' : vinculadas === 1 ? ' 1 carta vinculada.' : ' ' + vinculadas + ' cartas vinculadas.') };
  });
}

// ── Cartas ───────────────────────────────────────────────────

// Vazio = próximo do ano. Sem nenhuma carta no app, o número é obrigatório: a sequência continua a da planilha.
// Cartas canceladas mantêm o número ocupado.
function regNumeroCarta_(cartas, ano, informado) {
  informado = regTexto_(informado);
  var doAno = cartas.filter(function(c) { return c.ano === ano; }).map(function(c) { return Number(c.numero); });
  if (!informado) {
    if (!cartas.length) throw new Error('Informe o número da primeira carta: a sequência continua a da planilha de correspondência.');
    return String(Math.max.apply(null, [0].concat(doAno)) + 1);
  }
  if (!/^\d{1,5}$/.test(informado) || Number(informado) < 1) throw new Error('Número da carta inválido.');
  if (doAno.indexOf(Number(informado)) !== -1) throw new Error('Já existe a carta ' + Number(informado) + '/' + ano + '.');
  return String(Number(informado));
}

function regCartaNova_(id) {
  return { id: id, numero: '', ano: '', data: '', de: '', para: '', projetoId: '', estudoTexto: '', assunto: '', enviadaEm: '', comprovante: '',
    observacoes: '', situacao: 'ativa', motivoCancelamento: '', origem: 'app', modelo: '' };
}

function regAplicarCarta_(carta, payload, hoje) {
  if (regTem_(payload, 'de')) carta.de = regTexto_(payload.de, 160, 'O remetente');
  if (regTem_(payload, 'para')) carta.para = regTexto_(payload.para, 160, 'O destinatário');
  if (regTem_(payload, 'projetoId')) carta.projetoId = regTexto_(payload.projetoId) ? regProjeto_(payload.projetoId).id : '';
  if (regTem_(payload, 'estudoTexto')) carta.estudoTexto = regTexto_(payload.estudoTexto, 160, 'O projeto');
  if (regTem_(payload, 'assunto')) carta.assunto = regTexto_(payload.assunto, 300, 'O assunto');
  if (regTem_(payload, 'comprovante')) carta.comprovante = regTexto_(payload.comprovante, 160, 'O comprovante');
  if (regTem_(payload, 'observacoes')) carta.observacoes = regTexto_(payload.observacoes, 2000, 'As observações');
  if (regTem_(payload, 'enviadaEm')) carta.enviadaEm = regData_(payload.enviadaEm, 'Envio', hoje);
  if (regTem_(payload, 'modelo')) carta.modelo = regOpcao_(payload.modelo, [''].concat(REG_MODELOS_CARTA_.map(function(m) { return m.id; })), 'Selecione o modelo do documento.');
  if (!carta.para) throw new Error('Informe o destinatário da carta.');
  if (!carta.assunto) throw new Error('Informe o assunto da carta.');
  if (carta.enviadaEm && carta.enviadaEm < carta.data) throw new Error('O envio não pode ser anterior à data da carta.');
  if (carta.modelo && !carta.projetoId) throw new Error('Selecione o projeto: o documento traz o título e o CAAE dele.');
  if (carta.modelo && !carta.de) throw new Error('Informe em "De" o pesquisador responsável, que assina o documento.');
}

// Número e ano não mudam depois de criados: identificam o documento já emitido.
function salvarRegulatorioCarta(payload) {
  payload = payload || {};
  var id = regId_(payload.id);
  return regEscrever_('salvarRegulatorioCarta', function(ctx) {
    var cartas = regLer_(ctx.ss, 'cartas');
    var anterior = regAchar_(cartas, id);
    if (anterior && !regTexto_(payload.versao) && anterior.criadoPor === ctx.usuario) {
      return { ok: true, id: id, numero: anterior.numero, ano: anterior.ano, message: 'Carta ' + regRotuloCarta_(anterior) + ' já registrada.' };
    }
    regConferirVersao_(anterior, payload.versao);
    if (anterior && anterior.situacao === 'cancelada') throw new Error('Esta carta está cancelada.');
    var carta = regMesclar_(anterior, regCartaNova_(id));
    if (!anterior) {
      carta.data = regData_(payload.data, 'Data da carta', ctx.hoje);
      if (!carta.data) throw new Error('Informe a data da carta.');
      carta.ano = carta.data.slice(0, 4);
    } else if (regTem_(payload, 'data')) {
      carta.data = regData_(payload.data, 'Data da carta', ctx.hoje);
      if (carta.data.slice(0, 4) !== carta.ano && carta.data !== anterior.data) throw new Error('A data deve ser do ano da carta (' + carta.ano + ').');
    }
    regAplicarCarta_(carta, payload, ctx.hoje);
    if (anterior && regLer_(ctx.ss, 'relatorios').some(function(r) { return r.cartaId === id; }) &&
        (carta.enviadaEm !== anterior.enviadaEm || carta.projetoId !== anterior.projetoId || carta.data !== anterior.data || carta.modelo)) {
      throw new Error('Esta carta é de um relatório. Altere a data, o projeto, o envio e o documento pelo relatório.');
    }
    if (!anterior) carta.numero = regNumeroCarta_(cartas, carta.ano, payload.numero);
    regSalvar_(ctx, 'cartas', carta, anterior);
    return { ok: true, id: id, numero: carta.numero, ano: carta.ano, message: 'Carta ' + regRotuloCarta_(carta) + (anterior ? ' atualizada.' : ' registrada.') + (carta.modelo && !anterior ? ' Abra a carta para baixar o Word.' : '') };
  });
}

function cancelarRegulatorioCarta(payload) {
  payload = payload || {};
  return regEscrever_('cancelarRegulatorioCarta', function(ctx) {
    var anterior = regAchar_(regLer_(ctx.ss, 'cartas'), regTexto_(payload.id));
    if (!anterior) throw new Error('Esta carta não existe mais. Atualize a lista.');
    regConferirVersao_(anterior, payload.versao);
    if (anterior.situacao === 'cancelada') throw new Error('Esta carta já está cancelada.');
    if (anterior.enviadaEm) throw new Error('A carta já foi enviada e não pode ser cancelada.');
    var motivo = regTexto_(payload.motivo, 300, 'O motivo');
    if (!motivo) throw new Error('Informe o motivo do cancelamento.');
    if (regLer_(ctx.ss, 'emendas').some(function(e) { return e.cartaId === anterior.id && e.situacao !== 'cancelada'; })) throw new Error('Esta carta está vinculada a uma emenda. Retire o vínculo antes de cancelar.');
    // O relatório volta a rascunho antes: se a segunda gravação falhar, a carta continua ativa e visível em Para fazer.
    var relatorio = regLer_(ctx.ss, 'relatorios').filter(function(r) { return r.cartaId === anterior.id; })[0];
    if (relatorio) {
      var aberto = regMesclar_(relatorio);
      aberto.cartaId = '';
      aberto.situacao = 'rascunho';
      regSalvar_(ctx, 'relatorios', aberto, relatorio);
    }
    var carta = regMesclar_(anterior);
    carta.situacao = 'cancelada';
    carta.motivoCancelamento = motivo;
    regSalvar_(ctx, 'cartas', carta, anterior);
    return { ok: true, id: carta.id, message: 'Carta ' + regRotuloCarta_(carta) + ' cancelada. O número não será reutilizado.' };
  });
}

// ── Emendas ──────────────────────────────────────────────────

function regEmendaNova_(id) {
  return { id: id, projetoId: '', titulo: '', papel: '', recebidaEm: '', treinamentoEm: '', submetidaEm: '', cartaId: '', manifestacaoEm: '', manifestacaoTipo: '',
    respostaEm: '', tcleVersao: '', observacoes: '', situacao: 'ativa', origem: 'app', aprovadaCepEm: '', segurancaEm: '', anvisa: '' };
}

// Recebimento, treinamento e aprovação do CEP responsável não existem na planilha: só a emenda importada pode ficar sem eles.
// Submissão registrada antes de existir o campo da aprovação continua aceita sem ela.
function regValidarEmenda_(emenda, anterior) {
  var importada = emenda.origem === 'importada', coordenador = emenda.papel === 'coordenador';
  var semAprovacao = !!anterior && !!anterior.submetidaEm && !anterior.aprovadaCepEm;
  if (!emenda.titulo) throw new Error('Informe a emenda (ex.: Emenda 2, protocolo v3.0).');
  if (!emenda.recebidaEm && !importada) throw new Error('Informe quando a emenda foi recebida.');
  if (emenda.submetidaEm && !emenda.treinamentoEm && !importada) throw new Error('Registre o treinamento da equipe antes da submissão: a emenda passa a valer com ela.');
  if (emenda.submetidaEm && emenda.submetidaEm < emenda.treinamentoEm) throw new Error('A submissão não pode ser anterior ao treinamento da equipe.');
  if (coordenador && emenda.aprovadaCepEm) throw new Error('Com o IPS como coordenador ou unicêntrico, registre a aprovação no parecer do CEP.');
  if (emenda.submetidaEm && !coordenador && !emenda.aprovadaCepEm && !importada && !semAprovacao) throw new Error('Informe quando o CEP responsável aprovou a emenda: a submissão ao CEP-UCS vem depois.');
  if (emenda.submetidaEm && emenda.aprovadaCepEm > emenda.submetidaEm) throw new Error('A aprovação do CEP responsável não pode ser posterior à submissão ao CEP-UCS.');
  var vigencia = !coordenador ? emenda.submetidaEm : (emenda.manifestacaoTipo === 'aprovada' ? emenda.manifestacaoEm : '');
  if (emenda.segurancaEm && vigencia && emenda.segurancaEm >= vigencia) throw new Error('A implementação por segurança só se aplica antes ' + (coordenador ? 'da aprovação.' : 'da submissão ao CEP-UCS.'));
  if (emenda.manifestacaoEm && !emenda.submetidaEm) throw new Error('Informe a submissão antes da manifestação do CEP.');
  if (emenda.manifestacaoEm && emenda.manifestacaoEm < emenda.submetidaEm) throw new Error('A manifestação não pode ser anterior à submissão.');
  if (!!emenda.manifestacaoEm !== !!emenda.manifestacaoTipo) throw new Error('Informe a data e o tipo da manifestação do CEP.');
  if (emenda.respostaEm && (emenda.manifestacaoTipo !== 'pendencia' || emenda.respostaEm < emenda.manifestacaoEm)) throw new Error('A resposta só vale para uma pendência e não pode ser anterior a ela.');
}

function salvarRegulatorioEmenda(payload) {
  payload = payload || {};
  var id = regId_(payload.id);
  return regEscrever_('salvarRegulatorioEmenda', function(ctx) {
    // Cada aba lida uma vez nesta gravação.
    var lidas = {}, ler = function(tabela) { return lidas[tabela] || (lidas[tabela] = regLer_(ctx.ss, tabela)); };
    var anterior = regAchar_(ler('emendas'), id);
    if (anterior && !regTexto_(payload.versao) && anterior.criadoPor === ctx.usuario) return { ok: true, id: id, message: 'Emenda já registrada.' };
    regConferirVersao_(anterior, payload.versao);
    var emenda = regMesclar_(anterior, regEmendaNova_(id));
    if (!anterior) {
      emenda.projetoId = regProjeto_(payload.projetoId).id;
      // O papel fica na emenda: mudar o cadastro depois não altera a vigência das emendas já registradas.
      var ficha = regAchar_(ler('estudos'), emenda.projetoId);
      if (!ficha) throw new Error('Preencha o cadastro do projeto antes: a vigência da emenda depende do papel do IPS.');
      emenda.papel = ficha.papel;
    }
    if (regTem_(payload, 'titulo')) emenda.titulo = regTexto_(payload.titulo, 200, 'O nome da emenda');
    [['recebidaEm', 'Recebimento'], ['treinamentoEm', 'Treinamento'], ['submetidaEm', 'Submissão'], ['manifestacaoEm', 'Manifestação'], ['respostaEm', 'Resposta'],
      ['aprovadaCepEm', 'Aprovação do CEP responsável'], ['segurancaEm', 'Implementação por segurança']].forEach(function(campo) {
      if (regTem_(payload, campo[0])) emenda[campo[0]] = regData_(payload[campo[0]], campo[1], ctx.hoje);
    });
    if (regTem_(payload, 'manifestacaoTipo')) {
      emenda.manifestacaoTipo = regOpcao_(payload.manifestacaoTipo, [''].concat(emenda.papel === 'coordenador' ? ['aprovada', 'pendencia', 'nao_aprovada'] : ['ciencia', 'pendencia']), 'Selecione o tipo da manifestação do CEP.');
    }
    // Nova manifestação depois da resposta (parecer ou outra pendência): a resposta era da anterior e fica só no histórico.
    if (anterior && anterior.respostaEm && emenda.respostaEm === anterior.respostaEm && (emenda.manifestacaoTipo !== 'pendencia' || emenda.manifestacaoEm > emenda.respostaEm)) emenda.respostaEm = '';
    if (regTem_(payload, 'tcleVersao')) emenda.tcleVersao = regTexto_(payload.tcleVersao, 120, 'A versão do TCLE');
    if (regTem_(payload, 'observacoes')) emenda.observacoes = regTexto_(payload.observacoes, 2000, 'As observações');
    if (regTem_(payload, 'situacao')) emenda.situacao = regOpcao_(payload.situacao, ['ativa', 'cancelada'], 'Situação da emenda inválida.');
    // Aprovação da ANVISA sem data (o centro nem sempre a recebe); vazio = não informado. Pendente ou Não suspende a vigência.
    if (regTem_(payload, 'anvisa')) emenda.anvisa = regOpcao_(payload.anvisa, REG_ANVISA_OPCOES_, 'Selecione se a ANVISA aprovou a emenda.');
    if (regTem_(payload, 'cartaId')) {
      emenda.cartaId = regTexto_(payload.cartaId);
      var carta = emenda.cartaId ? regAchar_(ler('cartas'), emenda.cartaId) : null;
      if (emenda.cartaId && (!carta || carta.situacao === 'cancelada' || carta.projetoId !== emenda.projetoId)) throw new Error('Selecione uma carta ativa deste projeto.');
      // Vínculo novo: uma carta é de uma emenda só, e a de relatório segue pelo relatório. Vínculo antigo já assim continua editável.
      if (carta && (!anterior || anterior.cartaId !== emenda.cartaId)) {
        if (ler('relatorios').some(function(r) { return r.cartaId === carta.id; })) throw new Error('A carta ' + regRotuloCarta_(carta) + ' é de um relatório.');
        if (ler('emendas').some(function(e) { return e.id !== id && e.cartaId === carta.id && e.situacao !== 'cancelada'; })) throw new Error('A carta ' + regRotuloCarta_(carta) + ' já está vinculada a outra emenda.');
      }
    }
    regValidarEmenda_(emenda, anterior);
    // Submissão com carta vinculada: a carta foi enviada nesse dia. Só preenche envio em branco; carta de relatório segue pelo relatório.
    var cartaEnvio = null, aviso = '';
    if (emenda.situacao !== 'cancelada' && emenda.cartaId && emenda.submetidaEm) {
      cartaEnvio = regAchar_(ler('cartas'), emenda.cartaId);
      if (!cartaEnvio || cartaEnvio.situacao === 'cancelada' || cartaEnvio.enviadaEm || ler('relatorios').some(function(r) { return r.cartaId === cartaEnvio.id; })) {
        cartaEnvio = null;
      } else if (emenda.submetidaEm < cartaEnvio.data) {
        // Data ou vínculo novos bloqueiam; legado inconsistente não impede editar o resto, mas a carta não recebe data inválida.
        if (!anterior || anterior.submetidaEm !== emenda.submetidaEm || anterior.cartaId !== emenda.cartaId) {
          throw new Error('A submissão não pode ser anterior à data da carta ' + regRotuloCarta_(cartaEnvio) + ' (' + regDataBr_(cartaEnvio.data) + ').');
        }
        aviso = ' A carta ' + regRotuloCarta_(cartaEnvio) + ' segue sem envio: a submissão é anterior à data dela.';
        cartaEnvio = null;
      }
    }
    // A carta primeiro, como no envio do relatório: se a emenda falhar, a repetição encontra o envio já preenchido e segue.
    if (cartaEnvio) {
      var cartaEnviada = regMesclar_(cartaEnvio);
      cartaEnviada.enviadaEm = emenda.submetidaEm;
      regSalvar_(ctx, 'cartas', cartaEnviada, cartaEnvio);
      aviso = ' Carta ' + regRotuloCarta_(cartaEnviada) + ' marcada como enviada em ' + regDataBr_(cartaEnviada.enviadaEm) + '.';
    }
    regSalvar_(ctx, 'emendas', emenda, anterior);
    return { ok: true, id: id, message: 'Emenda salva.' + aviso };
  });
}

// ── SUSARs ───────────────────────────────────────────────────

function regCompetencia_(valor) {
  var texto = regTexto_(valor);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(texto) || Number(texto.slice(0, 4)) < 1990 || Number(texto.slice(0, 4)) > 2100) throw new Error('Informe o mês de referência do ciclo (mês e ano).');
  return texto;
}

function regSusarNovo_(id) {
  return { id: id, projetoId: '', competencia: '', situacao: 'fazer', concluidoEm: '', observacoes: '' };
}

// Um ciclo ativo por projeto (ou subestudo) e mês de referência.
function regConferirCompetenciaLivre_(susars, ciclo) {
  if (susars.some(function(c) { return c.id !== ciclo.id && c.situacao !== 'excluido' && c.projetoId === ciclo.projetoId && c.competencia === ciclo.competencia; })) {
    throw new Error('Este projeto já tem o ciclo de SUSAR de ' + regMesAbrev_(ciclo.competencia) + '.');
  }
}

// Cria ou atualiza o ciclo. A data de conclusão só vale para concluído ou sem novos SUSARs.
// proximoId: ao concluir o ciclo de um projeto com ata periódica, cria o seguinte como previsto (ID do navegador), se ainda não existir.
function salvarRegulatorioSusar(payload) {
  payload = payload || {};
  var id = regId_(payload.id);
  var proximoId = regTexto_(payload.proximoId) ? regId_(payload.proximoId) : '';
  return regEscrever_('salvarRegulatorioSusar', function(ctx) {
    var susars = regLer_(ctx.ss, 'susars');
    var anterior = regAchar_(susars, id);
    if (anterior && !regTexto_(payload.versao) && anterior.criadoPor === ctx.usuario) return { ok: true, id: id, versao: anterior.versao, message: 'Ciclo de SUSAR já registrado.' };
    regConferirVersao_(anterior, payload.versao);
    if (anterior && anterior.situacao === 'excluido') throw new Error('Este ciclo foi excluído. Atualize a lista.');
    var ciclo = regMesclar_(anterior, regSusarNovo_(id));
    if (!anterior) ciclo.projetoId = regProjeto_(payload.projetoId).id;
    if (regTem_(payload, 'competencia') || !anterior) ciclo.competencia = regCompetencia_(payload.competencia);
    if (regTem_(payload, 'situacao')) ciclo.situacao = regOpcao_(payload.situacao, REG_SUSAR_SITUACOES_, 'Selecione a situação do ciclo.');
    if (regTem_(payload, 'concluidoEm')) ciclo.concluidoEm = regData_(payload.concluidoEm, 'Concluído em', ctx.hoje);
    if (regTem_(payload, 'observacoes')) ciclo.observacoes = regTexto_(payload.observacoes, 300, 'A observação');
    if (!regSusarConcluido_(ciclo)) ciclo.concluidoEm = '';
    regConferirCompetenciaLivre_(susars, ciclo);
    regSalvar_(ctx, 'susars', ciclo, anterior);
    var mensagem = 'Ciclo de ' + regMesAbrev_(ciclo.competencia) + (anterior ? ' atualizado.' : ' registrado.');
    var ficha = proximoId && regSusarConcluido_(ciclo) ? regAchar_(regLer_(ctx.ss, 'estudos'), ciclo.projetoId) : null;
    if (ficha && ficha.susarRegime === 'ata') {
      var proximo = regSusarNovo_(proximoId);
      proximo.projetoId = ciclo.projetoId;
      proximo.competencia = regSomarMeses_(ciclo.competencia + '-01', regSusarMeses_(ficha)).slice(0, 7);
      proximo.situacao = 'previsto';
      // Já existe (outra tela, ou repetição depois de resposta perdida): nada a criar.
      if (!regAchar_(susars, proximoId) && !susars.some(function(c) { return c.situacao !== 'excluido' && c.projetoId === proximo.projetoId && c.competencia === proximo.competencia; })) {
        regSalvar_(ctx, 'susars', proximo, null);
        mensagem += ' Próximo ciclo previsto em ' + regMesAbrev_(proximo.competencia) + '.';
      }
    }
    return { ok: true, id: id, versao: ciclo.versao, message: mensagem };
  });
}

// Ciclo lançado no mês ou no projeto errado: sai da grade e das contas, e a linha fica na aba com o rastro do Audit_Log.
function excluirRegulatorioSusar(payload) {
  payload = payload || {};
  return regEscrever_('excluirRegulatorioSusar', function(ctx) {
    var anterior = regAchar_(regLer_(ctx.ss, 'susars'), regTexto_(payload.id));
    if (!anterior) throw new Error('Este ciclo não existe mais. Atualize a lista.');
    if (anterior.situacao === 'excluido') return { ok: true, id: anterior.id, message: 'Ciclo já excluído.' };
    regConferirVersao_(anterior, payload.versao);
    var ciclo = regMesclar_(anterior);
    ciclo.situacao = 'excluido';
    regSalvar_(ctx, 'susars', ciclo, anterior);
    return { ok: true, id: ciclo.id, message: 'Ciclo de ' + regMesAbrev_(ciclo.competencia) + ' excluído.' };
  });
}

// ── Carga inicial das atas de SUSAR ──────────────────────────
// Uso único (planilha do setor, 12/2026), como a importação da v435: pode sair depois da carga em produção.
// itens: [{ nome, projetoId, susarRegime, susarPeriodicidade, susarCanal, susarObservacoes, ciclos: [{ id, competencia, situacao, observacoes }] }].
// Tudo é validado antes da primeira escrita. Regras já configuradas ficam como estão (salvo sobrescreverRegras);
// ciclo com o mesmo ID, ou com projeto e mês já ativos, é ignorado: repetir a carga não duplica nem desfaz edições.
var REG_SUSAR_CARGA_MAX_ = 200;

function importarCargaInicialRegulatorioSusars(payload) {
  payload = payload || {};
  var itens = Array.isArray(payload.itens) ? payload.itens : [];
  var sobrescrever = payload.sobrescreverRegras === true;
  return regEscrever_('importarCargaInicialRegulatorioSusars', function(ctx) {
    if (!itens.length) throw new Error('Nenhum estudo vinculado para carregar.');
    if (itens.length > REG_SUSAR_CARGA_MAX_) throw new Error('A carga aceita até ' + REG_SUSAR_CARGA_MAX_ + ' estudos.');
    var fichas = regLer_(ctx.ss, 'estudos');
    var cadastro = regProjetos_();
    var projetos = regComSubestudos_(cadastro, fichas);
    var susars = regLer_(ctx.ss, 'susars');
    var plano = regPlanoCargaSusars_(itens, projetos);
    // Linhas que a leitura pula (sem ID) são regravadas como estão, no bloco único das fichas.
    var abaEstudos = ctx.ss.getSheetByName(REG_TABELAS_.estudos.aba);
    var largura = REG_TABELAS_.estudos.campos.length, ultima = abaEstudos ? abaEstudos.getLastRow() : 0;
    var brutas = ultima > 1 ? abaEstudos.getRange(2, 1, ultima - 1, largura).getValues() : [];

    // Fichas: só os campos de SUSAR (e o nome da planilha como apelido, se não identificar outro projeto).
    var indice = regIndiceEstudos_(projetos, fichas);
    var alteradas = [], criadas = [];
    plano.forEach(function(item) {
      var anterior = regAchar_(fichas, item.projetoId);
      var ficha = regMesclar_(anterior, regFichaNova_(item.projetoId));
      if (sobrescrever || !ficha.susarRegime) {
        ['susarRegime', 'susarPeriodicidade', 'susarCanal', 'susarObservacoes'].forEach(function(campo) {
          if (sobrescrever || !ficha[campo]) ficha[campo] = item.regras[campo];
        });
        regAplicarSusarFicha_(ficha, {});
      }
      var apelidos = regJson_(ficha.apelidos, []), chave = regNorm_(item.nome);
      if (chave && indice[chave] === undefined && apelidos.length < 30 && item.nome.length <= 80) {
        ficha.apelidos = JSON.stringify(apelidos.concat(item.nome));
        indice[chave] = item.projetoId;
      }
      var mudou = !anterior || regMudancas_('estudos', anterior, ficha).some(function(m) { return m.oldValue !== m.newValue; });
      if (!mudou) return;
      regCarimbar_(ctx, ficha, anterior);
      (anterior ? alteradas : criadas).push({ ficha: ficha, anterior: anterior });
    });

    // Ciclos novos: mesmo ID já gravado (mesmo excluído) ou projeto e mês ativos ficam de fora.
    var ids = Object.create(null), ativos = Object.create(null);
    susars.forEach(function(c) {
      ids[c.id] = true;
      if (c.situacao !== 'excluido') ativos[c.projetoId + '|' + c.competencia] = true;
    });
    var novos = [], ignorados = 0;
    plano.forEach(function(item) {
      item.ciclos.forEach(function(c) {
        var chave = item.projetoId + '|' + c.competencia;
        if (ids[c.id] || ativos[chave]) { ignorados++; return; }
        ids[c.id] = ativos[chave] = true;
        var ciclo = regSusarNovo_(c.id);
        ciclo.projetoId = item.projetoId;
        ciclo.competencia = c.competencia;
        ciclo.situacao = c.situacao;
        ciclo.observacoes = c.observacoes;
        novos.push(regCarimbar_(ctx, ciclo, null));
      });
    });

    // Escritas depois de todas as leituras: um bloco para as fichas (alteradas e novas) e um para os ciclos.
    if (alteradas.length || criadas.length) {
      var shEstudos = regAbaEscrita_(ctx.ss, 'estudos');
      var porLinha = Object.create(null);
      fichas.forEach(function(f) { porLinha[f._linha] = f; });
      alteradas.forEach(function(a) { porLinha[a.anterior._linha] = a.ficha; });
      var inicio = alteradas.length ? Math.min.apply(null, alteradas.map(function(a) { return a.anterior._linha; })) : ultima + 1;
      var matriz = [];
      // Do primeiro trecho alterado em diante: registros relidos agora, sob o mesmo lock; as demais linhas, como estavam.
      for (var linha = inicio; linha <= ultima; linha++) {
        matriz.push(porLinha[linha] ? regLinha_('estudos', porLinha[linha]) : brutas[linha - 2].map(function(v) {
          return Object.prototype.toString.call(v) === '[object Date]' ? Utilities.formatDate(v, REG_FUSO_, 'yyyy-MM-dd') : String(v == null ? '' : v);
        }));
      }
      criadas.forEach(function(c) { matriz.push(regLinha_('estudos', c.ficha)); });
      regEscreverLinhas_(shEstudos, inicio, matriz);
    }
    if (novos.length) {
      var shSusars = regAbaEscrita_(ctx.ss, 'susars');
      regEscreverLinhas_(shSusars, shSusars.getLastRow() + 1, novos.map(function(c) { return regLinha_('susars', c); }));
    }

    codexWriteAuditLog_(ctx.acao, REG_MODULO_, 'carga-susars');
    var trilha = alteradas.concat(criadas).map(function(a) {
      return { moduleName: REG_MODULO_, action: ctx.acao, recordId: a.ficha.id, changes: regMudancas_('estudos', a.anterior, a.ficha).filter(function(m) { return m.oldValue !== m.newValue; }),
        note: 'Carga inicial das atas de SUSAR' };
    }).concat(novos.map(function(c) {
      return { moduleName: REG_MODULO_, action: ctx.acao, recordId: c.id, changes: regMudancas_('susars', null, c), note: 'Carga inicial das atas de SUSAR' };
    }));
    if (trilha.length) codexWriteAuditChangesBatch_(trilha);

    var partes = [regQtdTexto_(alteradas.length, 'cadastro atualizado', 'cadastros atualizados'), regQtdTexto_(criadas.length, 'cadastro criado', 'cadastros criados'),
      regQtdTexto_(novos.length, 'ciclo registrado', 'ciclos registrados')];
    return { ok: true, fichasAtualizadas: alteradas.length, fichasCriadas: criadas.length, ciclosCriados: novos.length, ciclosIgnorados: ignorados,
      message: 'Carga inicial concluída: ' + partes.join(', ') + (ignorados ? '; ' + regQtdTexto_(ignorados, 'ciclo já existente ignorado', 'ciclos já existentes ignorados') : '') + '.' };
  });
}

function regQtdTexto_(n, um, varios) { return n + ' ' + (n === 1 ? um : varios); }

// Valida o lote inteiro e devolve os itens normalizados. O erro cita o nome do estudo na planilha.
function regPlanoCargaSusars_(itens, projetos) {
  var vinculados = Object.create(null), idsLote = Object.create(null);
  return itens.map(function(bruto, i) {
    bruto = bruto || {};
    var nome = regTexto_(bruto.nome).slice(0, 120) || 'Item ' + (i + 1);
    try {
      var projeto = regAchar_(projetos, regTexto_(bruto.projetoId));
      if (!projeto) throw new Error('selecione um projeto do Cadastro de Projetos.');
      if (vinculados[projeto.id]) throw new Error('o projeto também está vinculado a "' + vinculados[projeto.id] + '".');
      vinculados[projeto.id] = nome;
      var regras = { susarRegime: '', susarPeriodicidade: '', susarCanal: '', susarObservacoes: '' };
      regAplicarSusarFicha_(regras, { susarRegime: bruto.susarRegime, susarPeriodicidade: regTexto_(bruto.susarPeriodicidade),
        susarCanal: bruto.susarCanal, susarObservacoes: bruto.susarObservacoes });
      var ciclosBrutos = Array.isArray(bruto.ciclos) ? bruto.ciclos : [];
      if (ciclosBrutos.length > 60) throw new Error('no máximo 60 ciclos por estudo.');
      var meses = Object.create(null);
      var ciclos = ciclosBrutos.map(function(c) {
        c = c || {};
        var ciclo = { id: regId_(c.id), competencia: regCompetencia_(c.competencia),
          situacao: regOpcao_(c.situacao, REG_SUSAR_SITUACOES_, 'situação do ciclo inválida.'), observacoes: regTexto_(c.observacoes, 300, 'A observação do ciclo') };
        if (meses[ciclo.competencia]) throw new Error('o ciclo de ' + regMesAbrev_(ciclo.competencia) + ' aparece duas vezes.');
        if (idsLote[ciclo.id]) throw new Error('identificação de ciclo repetida no lote.');
        meses[ciclo.competencia] = idsLote[ciclo.id] = true;
        return ciclo;
      });
      return { nome: regTexto_(bruto.nome), projetoId: projeto.id, regras: regras, ciclos: ciclos };
    } catch (erro) {
      throw new Error(nome + ': ' + String(erro && erro.message || erro).replace(/^Error: /, ''), { cause: erro });
    }
  });
}

// ── Relatórios ───────────────────────────────────────────────

function regTotal_(valor, rotulo) {
  var texto = regTexto_(valor);
  if (!texto) return '';
  if (!/^\d{1,6}$/.test(texto)) throw new Error(rotulo + ': informe um número inteiro.');
  return Number(texto);
}

function regTotais_(valor) {
  valor = valor || {};
  var totais = {};
  REG_TOTAIS_.forEach(function(item) {
    var numero = regTotal_(valor[item.campo], item.rotulo);
    if (numero !== '') totais[item.campo] = numero;
  });
  return totais;
}

// Em branco vale zero: todos os tipos ficam gravados.
function regConsolidado_(valor) {
  valor = valor || {};
  var out = {};
  REG_EAG_TIPOS_.forEach(function(tipo) {
    var par = Array.isArray(valor[tipo.campo]) ? valor[tipo.campo] : [];
    out[tipo.campo] = [regTotal_(par[0], tipo.rotulo) || 0, regTotal_(par[1], tipo.rotulo) || 0];
  });
  return out;
}

// Todo EAG tem ao menos um critério de gravidade e pode ter mais de um: a soma pode passar do total, cada tipo não.
function regConferirConsolidado_(consolidado, eagTotal) {
  var soma = 0;
  REG_EAG_TIPOS_.forEach(function(tipo) {
    var total = consolidado[tipo.campo][0] + consolidado[tipo.campo][1];
    if (total > eagTotal) throw new Error('Relatório consolidado, ' + tipo.rotulo + ': ' + total + ' é mais do que os eventos adversos graves desde o início do estudo (' + eagTotal + ').');
    soma += total;
  });
  if (soma < eagTotal) throw new Error('Relatório consolidado: classifique todos os eventos adversos graves desde o início do estudo. São ' + eagTotal + ', e a tabela tem ' + soma + '.');
}

function regConferirCompleto_(relatorio) {
  var totais = regJson_(relatorio.totais, {});
  var faltam = REG_TOTAIS_.filter(function(item) { return !item.opcional && totais[item.campo] === undefined; });
  if (faltam.length) throw new Error('Preencha todos os números do relatório. Falta: ' + faltam.map(function(item) { return item.rotulo; }).join('; ') + '.');
  if (!relatorio.eagOpcao) throw new Error('Informe se houve eventos adversos graves no centro.');
  if (relatorio.eagOpcao === 'nao_houve' && (totais.eagTotal > 0 || totais.eagPeriodo > 0)) throw new Error('O relatório informa eventos adversos graves, mas o texto diz que não houve.');
  if (relatorio.eagOpcao === 'anexos') regConferirConsolidado_(regConsolidado_(regJson_(relatorio.consolidado, {})), totais.eagTotal);
  if (!relatorio.situacaoEstudo) throw new Error('Informe a situação atual do estudo.');
  if (!relatorio.investigador) throw new Error('Informe o pesquisador responsável, que assina.');
  if (!relatorio.referencia) throw new Error('Informe a referência do projeto.');
}

function regRelatorioNovo_(id, projetoId) {
  return { id: id, projetoId: projetoId, tipo: 'parcial', situacao: 'rascunho', cartaId: '', enviadoEm: '', periodicidade: '', totais: '{}', eagOpcao: '',
    situacaoEstudo: '', investigador: '', referencia: '', origem: 'app', erratas: '[]', consolidado: '', termos: '' };
}

function salvarRegulatorioRelatorio(payload) {
  payload = payload || {};
  var id = regId_(payload.id);
  return regEscrever_('salvarRegulatorioRelatorio', function(ctx) {
    var relatorios = regLer_(ctx.ss, 'relatorios');
    var anterior = regAchar_(relatorios, id);
    if (anterior && !regTexto_(payload.versao) && anterior.criadoPor === ctx.usuario) return { ok: true, id: id, versao: anterior.versao, message: 'Relatório já salvo.' };
    regConferirVersao_(anterior, payload.versao);
    if (anterior && anterior.situacao === 'enviado') throw new Error('O relatório já foi enviado. Registre uma errata para corrigir um número.');
    var relatorio = anterior ? regMesclar_(anterior) : regRelatorioNovo_(id, regProjeto_(payload.projetoId).id);
    if (regTem_(payload, 'tipo')) relatorio.tipo = regOpcao_(payload.tipo, ['parcial', 'final'], 'Informe se o relatório é parcial ou final.');
    if (anterior && anterior.situacao === 'numerado' && relatorio.tipo !== anterior.tipo) throw new Error('O relatório já tem número. Para trocar o tipo, cancele a carta.');
    if (!anterior) {
      var ficha = regAchar_(regLer_(ctx.ss, 'estudos'), relatorio.projetoId);
      if (!ficha) throw new Error('Preencha o cadastro do projeto antes do relatório.');
      if (relatorios.some(function(r) { return r.projetoId === relatorio.projetoId && r.situacao === 'enviado' && r.tipo === 'final'; })) throw new Error('O relatório final deste projeto já foi enviado.');
      if (relatorios.some(function(r) { return r.projetoId === relatorio.projetoId && r.situacao !== 'enviado'; })) throw new Error('Este projeto já tem um relatório em preparo. Continue por ele.');
    }
    relatorio.periodicidade = REG_EAG_MESES_;
    if (regTem_(payload, 'totais')) relatorio.totais = JSON.stringify(regTotais_(payload.totais));
    if (regTem_(payload, 'eagOpcao')) relatorio.eagOpcao = regOpcao_(payload.eagOpcao, ['', 'anexos', 'nao_houve'], 'Informe se houve eventos adversos graves no centro.');
    relatorio.consolidado = relatorio.eagOpcao !== 'anexos' ? ''
      : JSON.stringify(regConsolidado_(regTem_(payload, 'consolidado') ? payload.consolidado : regJson_(relatorio.consolidado, {})));
    if (regTem_(payload, 'situacaoEstudo')) relatorio.situacaoEstudo = regTexto_(payload.situacaoEstudo, 300, 'A situação do estudo');
    if (regTem_(payload, 'investigador')) relatorio.investigador = regTexto_(payload.investigador, 120, 'O pesquisador responsável');
    if (regTem_(payload, 'referencia')) relatorio.referencia = regTexto_(payload.referencia, 1000, 'A referência');
    if (relatorio.situacao === 'numerado') regConferirCompleto_(relatorio);
    regSalvar_(ctx, 'relatorios', relatorio, anterior);
    return { ok: true, id: id, versao: relatorio.versao, message: 'Relatório salvo.' };
  });
}

// Relatório enviado antes do app (ou por fora dele): só a data e, se houver, os números que servem de base ao próximo.
function registrarRegulatorioRelatorioAnterior(payload) {
  payload = payload || {};
  var id = regId_(payload.id);
  return regEscrever_('registrarRegulatorioRelatorioAnterior', function(ctx) {
    var relatorios = regLer_(ctx.ss, 'relatorios');
    if (regAchar_(relatorios, id)) return { ok: true, id: id, message: 'Relatório já registrado.' };
    var relatorio = regRelatorioNovo_(id, regProjeto_(payload.projetoId).id);
    if (!regAchar_(regLer_(ctx.ss, 'estudos'), relatorio.projetoId)) throw new Error('Preencha o cadastro do projeto antes do relatório.');
    relatorio.tipo = regOpcao_(payload.tipo, ['parcial', 'final'], 'Informe se o relatório é parcial ou final.');
    relatorio.enviadoEm = regData_(payload.enviadoEm, 'Envio', ctx.hoje);
    if (!relatorio.enviadoEm) throw new Error('Informe quando o relatório foi enviado.');
    if (relatorios.some(function(r) { return r.projetoId === relatorio.projetoId && r.enviadoEm === relatorio.enviadoEm; })) throw new Error('Já existe um relatório deste projeto enviado nessa data.');
    relatorio.situacao = 'enviado';
    relatorio.origem = 'historico';
    relatorio.totais = JSON.stringify(regTotais_(payload.totais));
    // Carta já registrada (importada ou avulsa): o vínculo evita duas linhas do mesmo envio e tira a carta de "Sem envio".
    var cartaAnterior = null, carta = null;
    if (regTexto_(payload.cartaId)) {
      cartaAnterior = regAchar_(regLer_(ctx.ss, 'cartas'), regTexto_(payload.cartaId));
      if (!cartaAnterior || cartaAnterior.situacao === 'cancelada' || cartaAnterior.projetoId !== relatorio.projetoId) throw new Error('Selecione uma carta ativa deste projeto.');
      if (relatorios.some(function(r) { return r.cartaId === cartaAnterior.id; })) throw new Error('A carta ' + regRotuloCarta_(cartaAnterior) + ' já é de outro relatório.');
      if (regLer_(ctx.ss, 'emendas').some(function(e) { return e.cartaId === cartaAnterior.id && e.situacao !== 'cancelada'; })) throw new Error('A carta ' + regRotuloCarta_(cartaAnterior) + ' está vinculada a uma emenda.');
      if (cartaAnterior.enviadaEm && cartaAnterior.enviadaEm !== relatorio.enviadoEm) throw new Error('A carta ' + regRotuloCarta_(cartaAnterior) + ' foi enviada em ' + regDataBr_(cartaAnterior.enviadaEm) + ': use a mesma data.');
      if (relatorio.enviadoEm < cartaAnterior.data) throw new Error('O envio não pode ser anterior à data da carta.');
      relatorio.cartaId = cartaAnterior.id;
      if (!cartaAnterior.enviadaEm) {
        carta = regMesclar_(cartaAnterior);
        carta.enviadaEm = relatorio.enviadoEm;
      }
    }
    // A carta primeiro: se o relatório falhar, a repetição encontra a carta com a mesma data e segue.
    if (carta) regSalvar_(ctx, 'cartas', carta, cartaAnterior);
    regSalvar_(ctx, 'relatorios', relatorio, null);
    return { ok: true, id: id, message: 'Relatório de ' + regDataBr_(relatorio.enviadoEm) + ' registrado' + (cartaAnterior ? ' com a carta ' + regRotuloCarta_(cartaAnterior) : '') + '.' };
  });
}

function numerarRegulatorioRelatorio(payload) {
  payload = payload || {};
  var cartaId = regId_(payload.cartaId);
  return regEscrever_('numerarRegulatorioRelatorio', function(ctx) {
    var anterior = regAchar_(regLer_(ctx.ss, 'relatorios'), regTexto_(payload.id));
    if (!anterior) throw new Error('Este relatório não existe mais. Atualize a lista.');
    var cartas = regLer_(ctx.ss, 'cartas');
    var carta = regAchar_(cartas, cartaId);
    if (anterior.situacao === 'numerado' && anterior.cartaId === cartaId && carta) {
      return { ok: true, id: anterior.id, numero: carta.numero, ano: carta.ano, message: 'Relatório já numerado: ' + regRotuloCarta_(carta) + '.' };
    }
    regConferirVersao_(anterior, payload.versao);
    if (anterior.situacao !== 'rascunho') throw new Error('Este relatório já tem número.');
    regConferirCompleto_(anterior);
    // Carta já criada por uma tentativa interrompida antes de gravar o relatório: aproveita o mesmo número.
    if (!carta) {
      carta = regCartaNova_(cartaId);
      carta.data = regData_(payload.data, 'Data da carta', ctx.hoje);
      if (!carta.data) throw new Error('Informe a data da carta.');
      carta.ano = carta.data.slice(0, 4);
      carta.de = anterior.investigador;
      carta.para = 'CEP-UCS';
      carta.projetoId = anterior.projetoId;
      carta.assunto = 'Relatório ' + anterior.tipo;
      carta.numero = regNumeroCarta_(cartas, carta.ano, payload.numero);
      regSalvar_(ctx, 'cartas', carta, null);
    } else if (carta.projetoId !== anterior.projetoId || carta.situacao === 'cancelada' || carta.enviadaEm) {
      throw new Error('A carta informada não pode ser usada neste relatório.');
    }
    var relatorio = regMesclar_(anterior);
    relatorio.cartaId = carta.id;
    relatorio.situacao = 'numerado';
    regSalvar_(ctx, 'relatorios', relatorio, anterior);
    return { ok: true, id: relatorio.id, numero: carta.numero, ano: carta.ano, message: 'Relatório numerado: ' + regRotuloCarta_(carta) + '.' };
  });
}

function registrarRegulatorioEnvio(payload) {
  payload = payload || {};
  return regEscrever_('registrarRegulatorioEnvio', function(ctx) {
    var anterior = regAchar_(regLer_(ctx.ss, 'relatorios'), regTexto_(payload.id));
    if (!anterior) throw new Error('Este relatório não existe mais. Atualize a lista.');
    regConferirVersao_(anterior, payload.versao);
    if (anterior.situacao !== 'numerado') throw new Error(anterior.situacao === 'enviado' ? 'O envio deste relatório já foi registrado.' : 'Numere o relatório antes de registrar o envio.');
    var cartaAnterior = regAchar_(regLer_(ctx.ss, 'cartas'), anterior.cartaId);
    if (!cartaAnterior) throw new Error('A carta deste relatório não existe mais. Atualize a lista.');
    var enviadoEm = regData_(payload.enviadoEm, 'Envio', ctx.hoje);
    if (!enviadoEm) throw new Error('Informe a data do envio.');
    if (enviadoEm < cartaAnterior.data) throw new Error('O envio não pode ser anterior à data da carta.');
    regConferirCompleto_(anterior);
    // O próximo relatório é sempre em 6 meses do envio: o novo envio muda a base, e a prorrogação do ciclo anterior deixa de valer.
    // Depois do relatório final não há próximo. proximoEm de uma tela antiga é ignorado.
    var final = anterior.tipo === 'final';
    var carta = regMesclar_(cartaAnterior);
    carta.enviadaEm = enviadoEm;
    carta.comprovante = regTexto_(payload.comprovante, 160, 'O comprovante');
    var relatorio = regMesclar_(anterior);
    relatorio.situacao = 'enviado';
    relatorio.enviadoEm = enviadoEm;
    relatorio.periodicidade = REG_EAG_MESES_;
    relatorio.termos = REG_TERMOS_;
    // A carta primeiro: se o relatório falhar, ele segue em Para fazer e o registro pode ser repetido.
    regSalvar_(ctx, 'cartas', carta, cartaAnterior);
    regSalvar_(ctx, 'relatorios', relatorio, anterior);
    return { ok: true, id: relatorio.id, message: final ? 'Envio do relatório final registrado. O projeto não tem mais prazo de relatório.' : 'Envio registrado. O próximo relatório é em 6 meses, e os números deste relatório são a base dele.' };
  });
}

// Sem atualização nem EAG no semestre: o ciclo atual passa a 12 meses da mesma base, uma vez só. desfazer volta a 6 meses
// (entrou participante ou houve EAG depois da prorrogação). A tela avisa antes se há carta de EAG no período.
function prorrogarRegulatorioRelatorio(payload) {
  payload = payload || {};
  var desfazer = payload.desfazer === true;
  return regEscrever_('prorrogarRegulatorioRelatorio', function(ctx) {
    var anterior = regAchar_(regLer_(ctx.ss, 'estudos'), regTexto_(payload.id));
    if (!anterior) throw new Error('Preencha o cadastro do projeto antes.');
    var relatorios = regLer_(ctx.ss, 'relatorios');
    var prazo = regPrazoRelatorio_(anterior, relatorios, ctx.hoje);
    if (['vencido', 'proximo', 'em_dia'].indexOf(prazo.situacao) < 0) throw new Error('Este projeto não tem prazo de relatório parcial em aberto.');
    if (regTexto_(payload.base) !== prazo.base) throw new Error('O ciclo do relatório mudou. Atualize a lista.');
    // Repetição depois de uma resposta perdida: o desfazer já feito não muda nada.
    if (desfazer && !prazo.prorrogado) return { ok: true, id: anterior.id, message: 'O ciclo já está em 6 meses.' };
    if (!desfazer && prazo.prorrogado) throw new Error('O ciclo atual já foi prorrogado: o prazo máximo é de ' + REG_RELATORIO_MESES_MAX_ + ' meses.');
    if (!desfazer && relatorios.some(function(r) { return r.projetoId === anterior.id && r.situacao === 'numerado'; })) throw new Error('O relatório deste ciclo já tem número. Registre o envio dele.');
    regConferirVersao_(anterior, payload.versao);
    var ficha = regMesclar_(anterior);
    ficha.prorrogadoBase = desfazer ? '' : prazo.base;
    regSalvar_(ctx, 'estudos', ficha, anterior);
    var novo = regFimDoMes_(regSomarMeses_(prazo.base, desfazer ? REG_RELATORIO_MESES_ : REG_RELATORIO_MESES_MAX_));
    return { ok: true, id: ficha.id, message: (desfazer ? 'Prorrogação desfeita' : 'Ciclo prorrogado por mais 6 meses') + ': o relatório vence em ' + regDataBr_(novo) + '.' };
  });
}

// O número enviado permanece em Totais_JSON; a errata guarda de/para, motivo, autor e data.
function registrarRegulatorioErrata(payload) {
  payload = payload || {};
  return regEscrever_('registrarRegulatorioErrata', function(ctx) {
    var anterior = regAchar_(regLer_(ctx.ss, 'relatorios'), regTexto_(payload.id));
    if (!anterior || anterior.situacao !== 'enviado') throw new Error('A errata só vale para relatório já enviado.');
    regConferirVersao_(anterior, payload.versao);
    var item = REG_TOTAIS_.filter(function(total) { return total.campo === payload.campo; })[0];
    if (!item) throw new Error('Selecione o número a corrigir.');
    var para = regTotal_(payload.valor, item.rotulo);
    if (para === '') throw new Error('Informe o número correto.');
    var motivo = regTexto_(payload.motivo, 300, 'O motivo');
    if (!motivo) throw new Error('Informe o motivo da errata.');
    var de = regTotaisVigentes_(anterior)[item.campo];
    if (de === para) throw new Error('O número informado é igual ao atual.');
    var relatorio = regMesclar_(anterior);
    relatorio.erratas = JSON.stringify(regJson_(anterior.erratas, []).concat([{ campo: item.campo, de: de === undefined ? '' : de, para: para, motivo: motivo, em: regAgora_(), por: ctx.usuario }]));
    regSalvar_(ctx, 'relatorios', relatorio, anterior);
    return { ok: true, id: relatorio.id, message: 'Errata registrada.' };
  });
}

function regPercentual_(valor, total) {
  return (total > 0 ? valor / total * 100 : 0).toFixed(2).replace('.', ',') + '%';
}

function regTermosAntigos_(relatorio) { return relatorio.situacao === 'enviado' && !relatorio.termos; }

function regAssina_(relatorio) { return regTermosAntigos_(relatorio) ? 'Investigador Principal' : 'Pesquisador Responsável'; }

// Como o número aparece no app. Nos documentos, o modelo escreve "Protocolo IPS/Reg. nº".
function regRotuloCarta_(carta) { return 'IPS/Reg. ' + regNumeroDocumento_(carta); }

function regNumeroDocumento_(carta) {
  return ('00' + carta.numero).slice(-Math.max(3, carta.numero.length)) + '/' + carta.ano;
}

// Sempre os números enviados: erratas não mudam o documento emitido.
function regLinhasTotais_(relatorio) {
  var totais = regJson_(relatorio.totais, {});
  // No relatório, Periodicidade_Meses é só o período dos EAG no texto. O já enviado mantém o que foi ao CEP.
  var meses = relatorio.situacao === 'enviado' ? relatorio.periodicidade : REG_EAG_MESES_;
  return REG_TOTAIS_.filter(function(item) { return totais[item.campo] !== undefined; }).map(function(item) {
    return [item.campo === 'eagPeriodo' ? 'Total de eventos adversos graves ocorridos nos últimos ' + meses + ' meses'
      : regTermosAntigos_(relatorio) ? item.rotulo.replace('participantes', 'pacientes') : item.rotulo, String(totais[item.campo])];
  }).concat([['Situação atual do estudo', relatorio.situacaoEstudo]]);
}

function regTextoEag_(relatorio) {
  return relatorio.eagOpcao === 'anexos'
    ? 'Em conformidade com a Carta Circular 13/2020 da CONEP, anexamos a este relatório, nesta notificação, o relatório tabular e relatório consolidado de Eventos Adversos Graves (EAGs).'
    : 'Em conformidade com a Carta Circular 13/2020 da CONEP, informamos que, até o momento, não houve incidência de Eventos Adversos Graves (EAGs) no nosso centro' + (regTermosAntigos_(relatorio) ? '.' : ' de pesquisa.');
}

// Endereçamento e rodapé do papel timbrado, iguais no Word e no PDF. O nome do comitê sai em negrito.
var REG_COMITE_ = 'Comitê de Ética em Pesquisa da Universidade de Caxias do Sul';
var REG_COMITE_ANTIGO_ = 'Comitê de Ética da Universidade de Caxias do Sul';
var REG_RODAPE_ = [
  'Rua Francisco Getúlio Vargas, 1130 – Bairro Petrópolis – Bloco S – Sala 315 – CEP 95070-560 – Caxias do Sul – RS – Brasil',
  'Caixa Postal 1352 – CEP 95020-972 – Telefone (54) 3218.2737 – www.ucs.br/ips',
  'Entidade Mantenedora: Fundação Universidade de Caxias do Sul – CNPJ 88 648 761/0001-03 – CGCTE 029/0089530'
];

// [texto, negrito] de cada linha. Sem relatório, é carta. A sigla segue o nome na mesma linha (Regulatório, 09/12/2026). O enviado com os termos antigos mantém o endereçamento que foi ao CEP.
function regDestinatario_(relatorio) {
  return relatorio && regTermosAntigos_(relatorio) ? [[REG_COMITE_ANTIGO_, true], ['CEP/UCS', false]] : [['Ao', false], [REG_COMITE_ + ' – CEP-UCS', true]];
}

// [rótulo, texto] de cada linha da referência: título, CAAE e o que mais foi escrito.
function regLinhasReferencia_(referencia) {
  return String(referencia || '').split(/\r\n?|\n/).filter(function(linha) { return linha.trim(); }).map(function(linha, i) {
    var caae = /^\s*CAAE:\s*(.*)$/i.exec(linha);
    return caae ? ['CAAE:', caae[1]] : [i ? '' : 'Ref.:', linha.trim()];
  });
}

// Texto do modelo do Regulatório (TEMPLATE_Rel_Parcial). O relatório final usa o mesmo, com óbitos (Regulatório, 08/12/2026).
// Mesmo visual do Word (RegulatorioWord.gs).
function regRelatorioHtml_(relatorio, carta, logoSrc) {
  var e = codexEscapeHtml_;
  var linhas = regLinhasTotais_(relatorio).map(function(item) {
    var numero = /^[0-9]+$/.test(item[1]);
    return '<tr><td' + (numero ? ' colspan="2"' : '') + '>' + e(item[0]) + '</td><td class="n"' + (numero ? '' : ' colspan="2"') + '>' + e(item[1]) + '</td></tr>';
  }).join('');
  var referencia = regLinhasReferencia_(relatorio.referencia).map(function(item) { return '<tr><td class="r">' + item[0] + '</td><td class="j">' + e(item[1]) + '</td></tr>'; }).join('');
  return '<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4;margin:10mm 23mm 9mm}' +
    'body{font-family:Arial,sans-serif;font-size:11pt;line-height:1.35;color:#000;margin:0;padding:0 0 20mm}p{margin:0 0 10pt;text-align:justify}.logo{text-align:center;margin-bottom:30pt}.logo img{height:56pt}' +
    'table{width:100%;border-collapse:collapse}td{padding:0;vertical-align:top}p.prot{text-align:right;margin-bottom:8pt}p.data{text-align:left;margin-bottom:16pt}' +
    '.dest{text-align:left;line-height:1.25;margin-bottom:14pt}.ref{font-size:10.5pt;line-height:1.25;margin-bottom:30pt}.ref td{padding-bottom:3pt}.r{width:45pt;font-weight:bold}.j{text-align:justify}' +
    '.tot{font-size:10pt;line-height:1.2;table-layout:fixed;margin:0 0 12pt;border-top:1px solid #bfbfbf}.tot td{border-bottom:1px solid #bfbfbf;padding:2.5pt 4pt}.tot .n{text-align:right;font-weight:bold}' +
    '.ass{margin-top:42pt;text-align:center;page-break-inside:avoid}.ass div{border-top:1px solid #7f7f7f;width:230pt;margin:0 auto;padding-top:4pt}.papel{font-size:10pt}' +
    '.rodape{position:fixed;left:0;right:0;bottom:0;border-top:1px solid #bfbfbf;padding-top:5pt;text-align:center;font-size:6.5pt;line-height:1.25;color:#595959}</style></head><body>' +
    (logoSrc ? '<div class="logo"><img src="' + e(logoSrc) + '"></div>' : '') +
    '<p class="prot">Protocolo IPS/Reg. nº ' + e(regNumeroDocumento_(carta)) + '</p><p class="data">Caxias do Sul, ' + e(regDataExtenso_(carta.data)) + '.</p>' +
    '<p class="dest">' + regDestinatario_(relatorio).map(function(linha) { return linha[1] ? '<b>' + linha[0] + '</b>' : linha[0]; }).join('<br>') + '</p>' +
    '<table class="ref">' + referencia + '</table><p>Prezado Comitê,</p>' +
    '<p>Enviamos para notificação deste Comitê de Ética em Pesquisa, o <b>relatório ' + e(relatorio.tipo) + '</b>:</p><table class="tot"><colgroup><col style="width:30%"><col style="width:48%"><col style="width:22%"></colgroup>' + linhas + '</table>' +
    '<p>' + e(regTextoEag_(relatorio)) + '</p><p>Atenciosamente,</p><div class="ass"><div><b>' + e(relatorio.investigador) + '</b><br><span class="papel">' + regAssina_(relatorio) + '</span></div></div>' +
    '<div class="rodape">' + REG_RODAPE_.join('<br>') + '</div></body></html>';
}

// O documento é refeito a partir dos dados gravados; nada é salvo no Drive. O arquivo assinado segue na Rede UCS.
// Com eventos adversos graves, Word: o relatório tabular é completado fora do app. Sem eles, e nos enviados antes do consolidado, PDF.
function gerarRegulatorioRelatorio(id) {
  regAcesso_();
  var ss = getCodexSpreadsheet_();
  var relatorio = regAchar_(regLer_(ss, 'relatorios'), regTexto_(id));
  var carta = relatorio && relatorio.cartaId ? regAchar_(regLer_(ss, 'cartas'), relatorio.cartaId) : null;
  if (!carta) throw new Error('Numere o relatório antes de gerar o documento.');
  if (relatorio.situacao !== 'enviado') regConferirCompleto_(relatorio);
  var projeto = regAchar_(regComSubestudos_(regProjetos_(), regLer_(ss, 'estudos')), relatorio.projetoId);
  var word = relatorio.eagOpcao === 'anexos' && (relatorio.situacao !== 'enviado' || !!relatorio.consolidado);
  var nome = ((relatorio.tipo === 'final' ? 'Rel_Final_' : 'Rel_Parcial_') + (projeto ? projeto.nome : 'estudo') + (word ? '_EAG' : '') + '_' + carta.numero + '-' + carta.ano).replace(/[^\w.-]+/g, '_') + (word ? '.docx' : '.pdf');
  var blob = word ? regWordBlob_(regWordRelatorio_(relatorio, carta), reqExamesLogoSrc_(), nome)
    : HtmlService.createHtmlOutput(regRelatorioHtml_(relatorio, carta, reqExamesLogoSrc_())).getBlob().getAs(MimeType.PDF);
  return { ok: true, fileName: nome, mimeType: word ? REG_WORD_MIME_ : 'application/pdf', base64: Utilities.base64Encode(blob.getBytes()) };
}

// Word do modelo escolhido na carta, com título e CAAE do cadastro. O que falta completar sai realçado.
function gerarRegulatorioCarta(id) {
  regAcesso_();
  var ss = getCodexSpreadsheet_();
  var carta = regAchar_(regLer_(ss, 'cartas'), regTexto_(id));
  var modelo = carta && carta.situacao !== 'cancelada' ? regAchar_(REG_MODELOS_CARTA_, carta.modelo) : null;
  if (!modelo) throw new Error('Esta carta não tem modelo de documento.');
  var fichas = regLer_(ss, 'estudos'), ficha = regAchar_(fichas, carta.projetoId);
  var projeto = regAchar_(regComSubestudos_(regProjetos_(), fichas), carta.projetoId);
  if (!projeto) throw new Error('O projeto desta carta não está mais no Cadastro de Projetos.');
  var referencia = (projeto.titulo || projeto.nome) + (ficha && ficha.caae ? '\nCAAE: ' + ficha.caae : '');
  var nome = (modelo.arquivo + '_' + projeto.nome + '_' + carta.numero + '-' + carta.ano).replace(/[^\w.-]+/g, '_') + '.docx';
  var blob = regWordBlob_(regWordCarta_(carta, referencia), reqExamesLogoSrc_(), nome);
  return { ok: true, fileName: nome, mimeType: REG_WORD_MIME_, base64: Utilities.base64Encode(blob.getBytes()) };
}
