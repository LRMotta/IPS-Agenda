// Regulatório (ético): ficha do estudo, prazos dos relatórios, cartas numeradas e emendas.
// Dados em abas próprias, criadas somente na primeira gravação. Todos os usuários ativos consultam;
// só quem tem "Acesso ao Regulatório" em Users altera. Não envia nada à Plataforma Brasil nem ao CEP.
// Regras e decisões: docs/REGULATORIO.md.

var REG_MODULO_ = 'Regulatório';
var REG_FUSO_ = 'America/Sao_Paulo';
var REG_PAPEIS_ = ['participante', 'coordenador'];
var REG_BASES_ = ['aprovacao', 'submissao'];
var REG_AVISO_RELATORIO_DIAS_ = 45;
// Período dos eventos adversos graves no relatório: sempre 6 meses, mesmo quando o relatório é anual (Regulatório, 08/12/2026).
var REG_EAG_MESES_ = '6';
// Lei 14.874/2024, art. 14, em dias úteis: aceite documental (até 10) e parecer (até 30 do aceite), somados porque o app não registra o aceite; resposta a pendência.
var REG_DIAS_UTEIS_PARECER_ = 10 + 30;
var REG_DIAS_UTEIS_PENDENCIA_ = 10;
var REG_IMPORTACAO_MAX_CARACTERES_ = 600000;
var REG_IMPORTACAO_MAX_LINHAS_ = 3000;
// Diferença aceita entre o próximo relatório da planilha e o prazo calculado no app; fora dela, a linha não entra.
var REG_IMPORTACAO_TOLERANCIA_DIAS_ = 10;

var REG_RASTRO_ = [['versao', 'Versao'], ['criadoEm', 'Criado_Em'], ['criadoPor', 'Criado_Por'], ['atualizadoEm', 'Atualizado_Em'], ['atualizadoPor', 'Atualizado_Por']];
var REG_TABELAS_ = {
  // Uma ficha por projeto: o ID é o ID do Cadastro de Projetos. Subestudo (CAAE e prazos próprios): ID próprio e principalId = projeto.
  // acrescentadas: colunas finais criadas depois da 1ª publicação; a aba antiga é lida sem elas e completada na próxima gravação.
  estudos: { aba: 'Regulatorio_Estudos', acrescentadas: 5, campos: [
    ['id', 'Projeto_ID'], ['caae', 'CAAE'], ['papel', 'Papel_IPS'], ['cepResponsavel', 'CEP_Responsavel'],
    ['dataAprovacao', 'Data_Aprovacao'], ['dataAnuencia', 'Data_Anuencia'], ['dataSubmissao', 'Data_Submissao_CEP_UCS'],
    ['basePrimeiroRelatorio', 'Base_Primeiro_Relatorio'], ['periodicidade', 'Periodicidade_Meses'],
    ['apelidos', 'Apelidos_JSON'], ['acompanhar', 'Acompanhar'], ['observacoes', 'Observacoes']
  ].concat(REG_RASTRO_, [['finalDesde', 'Aguarda_Final_Desde'], ['finalMotivo', 'Aguarda_Final_Motivo'],
    ['principalId', 'Projeto_Principal_ID'], ['subestudo', 'Subestudo'], ['titulo', 'Titulo_Subestudo']]) },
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
  emendas: { aba: 'Regulatorio_Emendas', acrescentadas: 2, campos: [
    ['id', 'Emenda_ID'], ['projetoId', 'Projeto_ID'], ['titulo', 'Titulo'], ['papel', 'Papel_IPS'], ['recebidaEm', 'Recebida_Em'],
    ['treinamentoEm', 'Treinamento_Em'], ['submetidaEm', 'Submetida_Em'], ['cartaId', 'Carta_ID'],
    ['manifestacaoEm', 'Manifestacao_Em'], ['manifestacaoTipo', 'Manifestacao_Tipo'], ['respostaEm', 'Resposta_Pendencia_Em'],
    ['tcleVersao', 'TCLE_Versao'], ['observacoes', 'Observacoes'], ['situacao', 'Situacao'], ['origem', 'Origem']
  ].concat(REG_RASTRO_, [['aprovadaCepEm', 'Aprovada_CEP_Responsavel_Em'], ['segurancaEm', 'Implementada_Seguranca_Em']]) }
};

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
    return { id: id, nome: regTexto_(r[1]) || regTexto_(r[2]), codigo: regTexto_(r[2]), investigador: regTexto_(r[5]),
      titulo: regTexto_(r[16]), ativo: classificarProjetoStatus_(r[13]) === 'ativo', selecionado: classificarProjetoStatus_(r[13]) !== 'nao_selecionado' };
  }).filter(function(p) { return p.id && contagem[p.id] === 1; });
}

// Projetos e, logo após, os subestudos: cartas, emendas, relatórios e importações tratam os dois do mesmo jeito.
function regComSubestudos_(projetos, fichas) {
  return projetos.concat(fichas.filter(function(f) { return f.principalId; }).map(function(f) {
    var principal = regAchar_(projetos, f.principalId);
    return principal && { id: f.id, principalId: principal.id, nome: principal.nome + ' · ' + f.subestudo, codigo: f.subestudo, investigador: principal.investigador,
      titulo: f.titulo || (principal.titulo || principal.nome) + '\nSubestudo: ' + f.subestudo, ativo: principal.ativo, selecionado: principal.selecionado };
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

// 1º relatório: data-base da ficha (aprovação ou submissão, escolhida por estudo) + periodicidade.
// Do 2º em diante: último envio + periodicidade. Relatório final enviado encerra a cobrança.
// O prazo vai até o fim do mês da data calculada (Regulatório, 08/12/2026); o aviso continua contando da data calculada.
function regPrazoRelatorio_(ficha, relatorios, hoje) {
  if (!ficha || (ficha.acompanhar !== 'Sim' && ficha.acompanhar !== 'Final')) return { situacao: 'nao_acompanha' };
  var ultimo = regUltimoRelatorio_(relatorios, ficha.id);
  if (relatorios.some(function(r) { return r.projetoId === ficha.id && r.situacao === 'enviado' && r.tipo === 'final'; })) return { situacao: 'encerrado', ultimo: ultimo.enviadoEm };
  // Estudo finalizado à espera do relatório final: sem prazo de parcial e sem atraso.
  if (ficha.acompanhar === 'Final') return { situacao: 'aguarda_final', desde: ficha.finalDesde, motivo: ficha.finalMotivo };
  var meses = Number(ficha.periodicidade);
  if (meses !== 6 && meses !== 12) return { situacao: 'incompleta', falta: 'periodicidade' };
  var base = ultimo ? ultimo.enviadoEm : (ficha.basePrimeiroRelatorio === 'aprovacao' ? ficha.dataAprovacao
    : ficha.basePrimeiroRelatorio === 'submissao' ? ficha.dataSubmissao : '');
  if (!base) return { situacao: 'incompleta', falta: 'data-base do 1º relatório' };
  var calculada = regSomarMeses_(base, meses), prazo = regFimDoMes_(calculada);
  var dias = regDiasEntre_(hoje, prazo);
  return { situacao: dias < 0 ? 'vencido' : (regDiasEntre_(hoje, calculada) <= REG_AVISO_RELATORIO_DIAS_ ? 'proximo' : 'em_dia'), prazo: prazo, dias: dias, calculada: calculada,
    origem: ultimo ? 'ultimo_envio' : ficha.basePrimeiroRelatorio, base: base, ultimo: ultimo ? ultimo.enviadoEm : '' };
}

// Centro participante: aprovada pelo CEP responsável, a emenda vale desde a submissão ao CEP-UCS. Coordenador/unicêntrico: só com a aprovação.
// Exceção do art. 16, § 1º, da Lei 14.874/2024: por segurança do participante, vale desde a implementação, e os passos seguintes continuam pendentes.
// Importada sem treinamento: a planilha não diz desde quando a emenda vale no centro, e o app não presume.
function regEmendaEtapa_(emenda, feriados) {
  var coordenador = emenda.papel === 'coordenador';
  var soPlanilha = emenda.origem === 'importada' && !!emenda.submetidaEm && !emenda.treinamentoEm;
  var out = { vigenteDesde: '', prazo: '' };
  if (soPlanilha) out.vigenteDesde = '';
  else if (!coordenador) out.vigenteDesde = emenda.submetidaEm;
  else if (emenda.manifestacaoTipo === 'aprovada') out.vigenteDesde = emenda.manifestacaoEm;
  if (emenda.segurancaEm && emenda.manifestacaoTipo !== 'nao_aprovada') out.vigenteDesde = emenda.segurancaEm;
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
  out.rotulo = coordenador ? 'Submetida, aguarda parecer' : (soPlanilha ? 'Submetida' : 'Submetida e vigente');
  out.proximo = coordenador ? 'Arquivar o parecer do CEP' : 'Arquivar a manifestação do CEP-UCS';
  if (coordenador) {
    out.prazo = regSomarDiasUteis_(emenda.submetidaEm, REG_DIAS_UTEIS_PARECER_, feriados || {});
    // A pendência suspende o prazo do CEP; com a resposta, volta a correr o que restava (Despacho Inaep 2/2026, XI, XIII e XXII).
    if (emenda.respostaEm) out.prazo = regSomarDiasUteis_(emenda.respostaEm, regDiasUteisEntre_(emenda.manifestacaoEm, out.prazo, feriados || {}), feriados || {});
  }
  return out;
}

function regTarefas_(dados, hoje) {
  var tarefas = [];
  dados.estudos.forEach(function(ficha) {
    var aberto = dados.relatorios.filter(function(r) { return r.projetoId === ficha.id && r.situacao !== 'enviado'; })[0];
    var prazo = ficha.prazoRelatorio;
    if (prazo.situacao === 'aguarda_final' && !(aberto && aberto.tipo === 'final')) tarefas.push({ tipo: 'final', id: '', projetoId: ficha.id, titulo: 'Enviar o relatório final', detalhe: prazo.motivo, prazo: '', dias: null, desde: prazo.desde });
    if (!aberto && prazo.situacao !== 'vencido' && prazo.situacao !== 'proximo') return;
    tarefas.push({ tipo: 'relatorio', id: aberto ? aberto.id : '', projetoId: ficha.id, prazo: prazo.prazo || '', dias: prazo.prazo ? prazo.dias : null, desde: prazo.calculada || prazo.desde || '',
      titulo: !aberto ? 'Preparar o relatório parcial' : (aberto.situacao === 'numerado' ? 'Registrar o envio do relatório ' : 'Concluir o relatório ') + aberto.tipo });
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
  return { estudos: regLer_(ss, 'estudos'), cartas: regLer_(ss, 'cartas'), relatorios: regLer_(ss, 'relatorios'), emendas: regLer_(ss, 'emendas') };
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

function getRegulatorioPainel() {
  var access = regAcesso_();
  var hoje = regHoje_();
  var dados = codexMeasurePerformance_('getRegulatorioPainel', 'abas', {}, function() { return regLerTudo_(getCodexSpreadsheet_()); });
  var precisaFeriados = dados.emendas.some(function(e) { return e.situacao !== 'cancelada' && e.submetidaEm && (e.papel === 'coordenador' || e.manifestacaoTipo === 'pendencia'); });
  var feriados = precisaFeriados ? getAgendaFeriadosPendenciasMap_() : {};
  var painel = {
    ok: true, podeEditar: access.regulatorioEdita, hoje: hoje, projetos: regComSubestudos_(regProjetos_(), dados.estudos), camposTotais: REG_TOTAIS_, tiposEag: REG_EAG_TIPOS_, modelosCarta: REG_MODELOS_CARTA_,
    estudos: dados.estudos.map(function(e) {
      var out = regSemLinha_(e);
      out.apelidos = regJson_(e.apelidos, []);
      out.prazoRelatorio = regPrazoRelatorio_(e, dados.relatorios, hoje);
      return out;
    }),
    cartas: dados.cartas.map(regSemLinha_),
    relatorios: dados.relatorios.map(function(r) {
      var out = regSemLinha_(r);
      out.totais = regJson_(r.totais, {});
      out.totaisVigentes = regTotaisVigentes_(r);
      out.erratas = regJson_(r.erratas, []);
      out.consolidado = regJson_(r.consolidado, {});
      return out;
    }),
    emendas: dados.emendas.map(function(e) {
      var out = regSemLinha_(e);
      out.etapa = regEmendaEtapa_(e, feriados);
      return out;
    })
  };
  painel.tarefas = regTarefas_(painel, hoje);
  return painel;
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

// ── Ficha do estudo ──────────────────────────────────────────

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
    principalId: '', subestudo: '', titulo: '' };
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
    if (ficha.caae && fichas.some(function(f) { return f.id !== projeto.id && f.caae === ficha.caae; })) throw new Error('Este CAAE já está na ficha de outro projeto.');
    if (regTem_(payload, 'papel')) ficha.papel = regOpcao_(payload.papel, REG_PAPEIS_, 'Informe o papel do IPS no projeto.');
    if (regTem_(payload, 'cepResponsavel')) ficha.cepResponsavel = regTexto_(payload.cepResponsavel, 160, 'O CEP responsável');
    if (regTem_(payload, 'dataAprovacao')) ficha.dataAprovacao = regData_(payload.dataAprovacao, 'Aprovação', ctx.hoje);
    if (regTem_(payload, 'dataAnuencia')) ficha.dataAnuencia = regData_(payload.dataAnuencia, 'Anuência', ctx.hoje);
    if (regTem_(payload, 'dataSubmissao')) ficha.dataSubmissao = regData_(payload.dataSubmissao, 'Submissão ao CEP-UCS', ctx.hoje);
    if (regTem_(payload, 'basePrimeiroRelatorio')) ficha.basePrimeiroRelatorio = regOpcao_(payload.basePrimeiroRelatorio, [''].concat(REG_BASES_), 'Escolha de qual data conta o 1º relatório.');
    if (regTem_(payload, 'periodicidade')) ficha.periodicidade = regOpcao_(payload.periodicidade, ['', '6', '12'], 'A periodicidade do relatório é de 6 ou 12 meses.');
    if (regTem_(payload, 'acompanhar')) ficha.acompanhar = regOpcao_(payload.acompanhar, ['Sim', 'Final', 'Não'], 'Informe se o projeto deve ser acompanhado.');
    if (regTem_(payload, 'finalDesde')) ficha.finalDesde = regData_(payload.finalDesde, 'Aguarda desde', ctx.hoje);
    if (regTem_(payload, 'finalMotivo')) ficha.finalMotivo = regTexto_(payload.finalMotivo, 200, 'O motivo da espera');
    if (ficha.acompanhar !== 'Final') ficha.finalDesde = ficha.finalMotivo = '';
    else if (!ficha.finalDesde || !ficha.finalMotivo) throw new Error('Informe desde quando e por que o projeto aguarda o relatório final.');
    if (regTem_(payload, 'observacoes')) ficha.observacoes = regTexto_(payload.observacoes, 2000, 'As observações');
    if (regTem_(payload, 'apelidos')) ficha.apelidos = JSON.stringify(regApelidos_(payload.apelidos, projeto.id, projetos, fichas));
    if (ficha.basePrimeiroRelatorio === 'aprovacao' && !ficha.dataAprovacao) throw new Error('Informe a data da aprovação: o 1º relatório conta dela.');
    if (ficha.basePrimeiroRelatorio === 'submissao' && !ficha.dataSubmissao) throw new Error('Informe a data da submissão ao CEP-UCS: o 1º relatório conta dela.');
    regSalvar_(ctx, 'estudos', ficha, anterior);
    var vinculadas = novoSub ? regVincularCartas_(ctx, ficha) : 0;
    return { ok: true, id: ficha.id, message: 'Ficha de ' + projeto.nome + ' salva.' + (!vinculadas ? '' : vinculadas === 1 ? ' 1 carta vinculada.' : ' ' + vinculadas + ' cartas vinculadas.') };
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
    respostaEm: '', tcleVersao: '', observacoes: '', situacao: 'ativa', origem: 'app', aprovadaCepEm: '', segurancaEm: '' };
}

// Recebimento, treinamento e aprovação do CEP responsável não existem na planilha: só a emenda importada pode ficar sem eles.
// Submissão registrada antes de existir o campo da aprovação continua aceita sem ela.
function regValidarEmenda_(emenda, anterior) {
  var importada = emenda.origem === 'importada', coordenador = emenda.papel === 'coordenador';
  var semAprovacao = !!anterior && !!anterior.submetidaEm && !anterior.aprovadaCepEm;
  if (!emenda.titulo) throw new Error('Informe a emenda (ex.: Emenda 2, protocolo v3.0).');
  if (!emenda.recebidaEm && !importada) throw new Error('Informe quando a emenda foi recebida.');
  if (emenda.treinamentoEm && emenda.treinamentoEm < emenda.recebidaEm) throw new Error('O treinamento não pode ser anterior ao recebimento.');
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
    var anterior = regAchar_(regLer_(ctx.ss, 'emendas'), id);
    if (anterior && !regTexto_(payload.versao) && anterior.criadoPor === ctx.usuario) return { ok: true, id: id, message: 'Emenda já registrada.' };
    regConferirVersao_(anterior, payload.versao);
    var emenda = regMesclar_(anterior, regEmendaNova_(id));
    if (!anterior) {
      emenda.projetoId = regProjeto_(payload.projetoId).id;
      // O papel fica na emenda: mudar a ficha depois não altera a vigência das emendas já registradas.
      var ficha = regAchar_(regLer_(ctx.ss, 'estudos'), emenda.projetoId);
      if (!ficha) throw new Error('Preencha a ficha do projeto antes: a vigência da emenda depende do papel do IPS.');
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
    if (regTem_(payload, 'cartaId')) {
      emenda.cartaId = regTexto_(payload.cartaId);
      var carta = emenda.cartaId ? regAchar_(regLer_(ctx.ss, 'cartas'), emenda.cartaId) : null;
      if (emenda.cartaId && (!carta || carta.situacao === 'cancelada' || carta.projetoId !== emenda.projetoId)) throw new Error('Selecione uma carta ativa deste projeto.');
    }
    regValidarEmenda_(emenda, anterior);
    regSalvar_(ctx, 'emendas', emenda, anterior);
    return { ok: true, id: id, message: 'Emenda salva.' };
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
      if (!ficha || (!ficha.periodicidade && relatorio.tipo !== 'final')) throw new Error('Preencha a ficha do projeto, com a periodicidade, antes do relatório.');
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
    if (!regAchar_(regLer_(ctx.ss, 'estudos'), relatorio.projetoId)) throw new Error('Preencha a ficha do projeto antes do relatório.');
    relatorio.tipo = regOpcao_(payload.tipo, ['parcial', 'final'], 'Informe se o relatório é parcial ou final.');
    relatorio.enviadoEm = regData_(payload.enviadoEm, 'Envio', ctx.hoje);
    if (!relatorio.enviadoEm) throw new Error('Informe quando o relatório foi enviado.');
    if (relatorios.some(function(r) { return r.projetoId === relatorio.projetoId && r.enviadoEm === relatorio.enviadoEm; })) throw new Error('Já existe um relatório deste projeto enviado nessa data.');
    relatorio.situacao = 'enviado';
    relatorio.origem = 'historico';
    relatorio.totais = JSON.stringify(regTotais_(payload.totais));
    regSalvar_(ctx, 'relatorios', relatorio, null);
    return { ok: true, id: id, message: 'Relatório de ' + regDataBr_(relatorio.enviadoEm) + ' registrado.' };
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
    // Com eventos adversos graves, o próximo relatório é em 6 meses; sem eles, em 12. A tela sugere e o Regulatório confirma.
    // Depois do relatório final não há próximo.
    var final = anterior.tipo === 'final';
    var proximoEm = !final && regTem_(payload, 'proximoEm') ? regOpcao_(payload.proximoEm, ['6', '12'], 'Informe se o próximo relatório é em 6 ou 12 meses.') : '';
    var fichaAnterior = proximoEm ? regAchar_(regLer_(ctx.ss, 'estudos'), anterior.projetoId) : null;
    var carta = regMesclar_(cartaAnterior);
    carta.enviadaEm = enviadoEm;
    carta.comprovante = regTexto_(payload.comprovante, 160, 'O comprovante');
    var relatorio = regMesclar_(anterior);
    relatorio.situacao = 'enviado';
    relatorio.enviadoEm = enviadoEm;
    relatorio.periodicidade = REG_EAG_MESES_;
    relatorio.termos = REG_TERMOS_;
    // A carta e a ficha primeiro: se o relatório falhar, ele segue em Para fazer e o registro pode ser repetido.
    regSalvar_(ctx, 'cartas', carta, cartaAnterior);
    if (fichaAnterior && fichaAnterior.periodicidade !== proximoEm) {
      var ficha = regMesclar_(fichaAnterior);
      ficha.periodicidade = proximoEm;
      regSalvar_(ctx, 'estudos', ficha, fichaAnterior);
    }
    regSalvar_(ctx, 'relatorios', relatorio, anterior);
    return { ok: true, id: relatorio.id, message: final ? 'Envio do relatório final registrado. O projeto não tem mais prazo de relatório.' : 'Envio registrado. Os números deste relatório são a base do próximo.' };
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

// [texto, negrito] de cada linha. Sem relatório, é carta. O enviado com os termos antigos mantém o endereçamento que foi ao CEP.
function regDestinatario_(relatorio) {
  return relatorio && regTermosAntigos_(relatorio) ? [[REG_COMITE_ANTIGO_, true], ['CEP/UCS', false]] : [['Ao', false], [REG_COMITE_, true], ['CEP/UCS', false]];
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
    'body{font-family:Arial,sans-serif;font-size:11pt;line-height:1.35;color:#000;margin:0;padding:0 0 20mm}p{margin:0 0 10pt;text-align:justify}.logo{text-align:center;margin-bottom:14pt}.logo img{height:56pt}' +
    'table{width:100%;border-collapse:collapse}td{padding:0;vertical-align:top}.abre{margin-bottom:16pt}.prot{text-align:right;font-size:8.5pt;color:#595959;vertical-align:bottom}' +
    '.dest{text-align:left;line-height:1.25;margin-bottom:14pt}.ref{font-size:10.5pt;line-height:1.25;margin-bottom:12pt}.ref td{padding-bottom:3pt}.r{width:45pt;font-weight:bold}.j{text-align:justify}' +
    '.tot{font-size:10pt;line-height:1.2;table-layout:fixed;margin:0 0 12pt;border-top:1px solid #bfbfbf}.tot td{border-bottom:1px solid #bfbfbf;padding:2.5pt 4pt}.tot .n{text-align:right;font-weight:bold}' +
    '.ass{margin-top:42pt;text-align:center;page-break-inside:avoid}.ass div{border-top:1px solid #7f7f7f;width:230pt;margin:0 auto;padding-top:4pt}.papel{font-size:10pt}' +
    '.rodape{position:fixed;left:0;right:0;bottom:0;border-top:1px solid #bfbfbf;padding-top:5pt;text-align:center;font-size:7pt;line-height:1.25;color:#595959}</style></head><body>' +
    (logoSrc ? '<div class="logo"><img src="' + e(logoSrc) + '"></div>' : '') +
    '<table class="abre"><tr><td>Caxias do Sul, ' + e(regDataExtenso_(carta.data)) + '.</td><td class="prot">Protocolo IPS/Reg. nº ' + e(regNumeroDocumento_(carta)) + '</td></tr></table>' +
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

// ── Importação com simulação ─────────────────────────────────

// Texto copiado do Excel: colunas por tabulação; células com quebra de linha vêm entre aspas.
function regLerColado_(texto) {
  texto = String(texto == null ? '' : texto).replace(/\r\n?/g, '\n');
  if (!texto.trim()) throw new Error('Cole as linhas copiadas da planilha.');
  if (texto.length > REG_IMPORTACAO_MAX_CARACTERES_) throw new Error('São linhas demais de uma vez. Cole a planilha em partes.');
  var linhas = [], linha = [], celula = '', aspas = false;
  for (var i = 0; i < texto.length; i++) {
    var c = texto.charAt(i);
    if (aspas) {
      if (c === '"' && texto.charAt(i + 1) === '"') { celula += '"'; i++; }
      else if (c === '"') aspas = false;
      else celula += c;
    } else if (c === '"' && celula === '') aspas = true;
    else if (c === '\t') { linha.push(celula); celula = ''; }
    else if (c === '\n') { linha.push(celula); linhas.push(linha); linha = []; celula = ''; }
    else celula += c;
  }
  linha.push(celula);
  linhas.push(linha);
  linhas = linhas.map(function(colunas, indice) {
    return { linha: indice + 1, colunas: colunas.map(function(valor) { return valor.replace(/\s+/g, ' ').trim(); }) };
  }).filter(function(item) { return item.colunas.some(Boolean); });
  if (linhas.length > REG_IMPORTACAO_MAX_LINHAS_) throw new Error('São linhas demais de uma vez. Cole a planilha em partes.');
  return linhas;
}

function regDataColada_(texto) {
  var m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(texto);
  var iso = m ? (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : texto;
  return regIsoValida_(iso) ? iso : '';
}

function regSimularCartas_(linhas, base, hoje) {
  var existentes = Object.create(null), vistas = Object.create(null);
  base.cartas.forEach(function(c) { existentes[c.ano + '/' + Number(c.numero)] = c; });
  // Cabeçalho e título da planilha: linhas antes da primeira com número.
  var inicio = linhas.findIndex(function(item) { return /^\d{1,5}$/.test(item.colunas[0]); });
  if (inicio < 0) throw new Error('Nenhuma carta reconhecida. Copie as colunas No., Ano, Data, De, Para, Projeto, Assunto, ProDoc e OBS.');
  var itens = linhas.slice(inicio).map(function(item) {
    var c = item.colunas;
    var out = { linha: item.linha, numero: c[0] || '', ano: c[1] || '', data: regDataColada_(c[2] || ''), de: c[3] || '', para: c[4] || '', estudoTexto: c[5] || '',
      assunto: c[6] || '', comprovante: c[7] || '', observacoes: c[8] || '', avisos: [] };
    out.projetoId = base.indice[regNorm_(out.estudoTexto)] || '';
    if (!/^\d{1,5}$/.test(out.numero) || Number(out.numero) < 1 || !/^20\d{2}$/.test(out.ano)) { out.situacao = 'invalida'; out.motivo = 'Número ou ano ausente'; return out; }
    out.numero = String(Number(out.numero));
    out.chave = out.ano + '/' + out.numero;
    vistas[out.chave] = (vistas[out.chave] || 0) + 1;
    if (!out.data || out.data > hoje) { out.situacao = 'invalida'; out.motivo = out.data ? 'Data futura: ' + regDataBr_(out.data) : 'Data ausente ou não reconhecida'; return out; }
    if (!out.para || !out.assunto) { out.situacao = 'invalida'; out.motivo = 'Destinatário ou assunto ausente'; return out; }
    if ([out.de, out.para, out.estudoTexto, out.comprovante].some(function(t) { return t.length > 160; }) || out.assunto.length > 300 || out.observacoes.length > 2000) { out.situacao = 'invalida'; out.motivo = 'Texto longo demais'; return out; }
    if (out.data.slice(0, 4) !== out.ano) out.avisos.push('A data é de outro ano');
    var atual = existentes[out.chave];
    if (atual) {
      var difere = [['data', 'data'], ['para', 'destinatário'], ['assunto', 'assunto'], ['estudoTexto', 'projeto']].filter(function(campo) {
        // Carta criada no app não guarda a grafia da planilha: compara o estudo pelo vínculo.
        if (campo[0] === 'estudoTexto' && atual.projetoId) return atual.projetoId !== out.projetoId;
        return regNorm_(atual[campo[0]]) !== regNorm_(out[campo[0]]);
      });
      out.situacao = difere.length ? 'diverge' : 'existe';
      out.motivo = difere.length ? 'Diferente no app: ' + difere.map(function(campo) { return campo[1]; }).join(', ') : 'Já está no app';
      return out;
    }
    out.situacao = 'nova';
    return out;
  });
  itens.forEach(function(item) {
    if (item.chave && vistas[item.chave] > 1) { item.situacao = 'repetida'; item.motivo = 'Número repetido na planilha'; }
  });
  return itens;
}

function regSimularEstudos_(linhas, base) {
  var porId = Object.create(null), porCaae = Object.create(null), contagem = Object.create(null);
  base.fichas.forEach(function(f) { porId[f.id] = f; if (f.caae) porCaae[f.caae] = f.id; });
  var itens = linhas.filter(function(item) { return regNorm_(item.colunas[0]) !== 'apelido' && regNorm_(item.colunas[1]) !== 'caae'; }).map(function(item) {
    var out = { linha: item.linha, estudoTexto: item.colunas[0] || '', caae: item.colunas[1] || '', titulo: item.colunas[2] || '', projetoId: '', avisos: [] };
    if (!out.estudoTexto || out.estudoTexto.length > 80) { out.situacao = 'invalida'; out.motivo = 'Apelido ausente ou longo demais'; return out; }
    try { out.caae = regCaae_(out.caae); } catch (erro) { out.situacao = 'invalida'; out.motivo = erro.message; return out; }
    if (!out.caae) { out.situacao = 'invalida'; out.motivo = 'Sem CAAE'; return out; }
    out.projetoId = base.indice[regNorm_(out.estudoTexto)] || porCaae[out.caae] || '';
    if (!out.projetoId) { out.situacao = 'sem_vinculo'; out.motivo = 'Projeto não reconhecido no Cadastro de Projetos'; return out; }
    var ficha = porId[out.projetoId];
    if ((ficha && ficha.caae && ficha.caae !== out.caae) || (porCaae[out.caae] && porCaae[out.caae] !== out.projetoId)) { out.situacao = 'diverge'; out.motivo = 'O app tem outro CAAE para este projeto, ou este CAAE em outro projeto'; return out; }
    contagem['p' + out.projetoId] = (contagem['p' + out.projetoId] || 0) + 1;
    contagem['c' + out.caae] = (contagem['c' + out.caae] || 0) + 1;
    out.situacao = ficha && ficha.caae && base.indice[regNorm_(out.estudoTexto)] === out.projetoId ? 'existe' : 'nova';
    if (out.situacao === 'existe') out.motivo = 'Já está no app';
    return out;
  });
  itens.forEach(function(item) {
    if (item.projetoId && item.situacao !== 'diverge' && (contagem['p' + item.projetoId] > 1 || contagem['c' + item.caae] > 1)) { item.situacao = 'repetida'; item.motivo = 'Mais de uma linha para o mesmo projeto ou CAAE'; }
  });
  return itens;
}

function regMesmoTexto_(a, b) {
  return regNorm_(a) === regNorm_(b);
}

// Pacote inicial preenche as datas da ficha; as demais linhas viram emendas. Data de aprovação só vale com situação aprovada.
function regSimularEmendas_(linhas, base, hoje) {
  var porId = Object.create(null), porCaae = Object.create(null), vistas = Object.create(null), inicial = Object.create(null);
  base.fichas.forEach(function(f) { porId[f.id] = f; if (f.caae) porCaae[f.caae] = f.id; });
  var itens = linhas.filter(function(item) { return item.colunas[2] && regNorm_(item.colunas[2]) !== 'apelido'; }).map(function(item) {
    var c = item.colunas, caae;
    try { caae = regCaae_(c[0]); } catch (erro) { caae = ''; }
    var out = { linha: item.linha, estudoTexto: c[2], assunto: c[3] || '', submetidaEm: regDataColada_(c[4] || ''), aprovadaEm: '', avisos: [] };
    out.projetoId = base.indice[regNorm_(out.estudoTexto)] || porCaae[caae] || '';
    out.inicial = regNorm_(out.assunto) === regNorm_('Pacote inicial');
    function invalida(motivo) { out.situacao = 'invalida'; out.motivo = motivo; return out; }
    if (out.estudoTexto.length > 80 || !out.assunto || out.assunto.length > 200) return invalida('Apelido ou tipo ausente ou longo demais');
    if (!out.submetidaEm || out.submetidaEm > hoje) return invalida(out.submetidaEm ? 'Submissão futura: ' + regDataBr_(out.submetidaEm) : 'Data de submissão ausente ou não reconhecida');
    var aprovacao = regDataColada_(c[6] || '');
    if (/^aprovad[oa]$/i.test(c[5] || '')) {
      if (!aprovacao) return invalida('Aprovada sem data de aprovação reconhecida');
      if (aprovacao > hoje || aprovacao < out.submetidaEm) return invalida('Aprovação em ' + regDataBr_(aprovacao) + (aprovacao > hoje ? ', data futura' : ', anterior à submissão'));
      out.aprovadaEm = aprovacao;
    } else if (!c[5]) return invalida('Situação ausente');
    else if (c[6]) out.avisos.push('Data de aprovação ignorada: a situação é "' + c[5].slice(0, 60) + '"');
    if (!out.projetoId) { out.situacao = 'sem_vinculo'; out.motivo = 'Projeto não reconhecido no Cadastro de Projetos'; return out; }
    out.chave = out.projetoId + '|' + regNorm_(out.assunto) + '|' + (out.inicial ? '' : out.submetidaEm);
    vistas[out.chave] = (vistas[out.chave] || 0) + 1;
    if (out.inicial) inicial[out.projetoId] = out.submetidaEm;
    return out;
  });
  itens.forEach(function(item) {
    if (item.situacao) return;
    var ficha = porId[item.projetoId] || {};
    if (vistas[item.chave] > 1) { item.situacao = 'repetida'; item.motivo = 'Mais de uma linha igual para o mesmo projeto'; return; }
    if (item.inicial) {
      var difere = (ficha.dataSubmissao && ficha.dataSubmissao !== item.submetidaEm) || (ficha.dataAprovacao && item.aprovadaEm && ficha.dataAprovacao !== item.aprovadaEm);
      item.situacao = difere ? 'diverge' : (ficha.dataSubmissao && (ficha.dataAprovacao || !item.aprovadaEm) ? 'existe' : 'nova');
      if (item.situacao !== 'nova') item.motivo = difere ? 'A ficha tem outra data de submissão ou aprovação' : 'Já está no app';
      return;
    }
    var primeira = inicial[item.projetoId] || ficha.dataSubmissao;
    if (primeira && item.submetidaEm < primeira) { item.situacao = 'invalida'; item.motivo = 'Submissão em ' + regDataBr_(item.submetidaEm) + ', anterior à do pacote inicial (' + regDataBr_(primeira) + ')'; return; }
    var iguais = base.emendas.filter(function(e) { return e.projetoId === item.projetoId && regMesmoTexto_(e.titulo, item.assunto); });
    var mesma = iguais.filter(function(e) { return e.submetidaEm === item.submetidaEm; })[0];
    if (mesma) {
      var mudou = item.aprovadaEm && mesma.manifestacaoEm !== item.aprovadaEm;
      item.situacao = mudou ? 'diverge' : 'existe';
      item.motivo = mudou ? 'No app, a emenda está sem essa manifestação ou com outra data' : 'Já está no app';
    } else if (iguais.length && /\d/.test(item.assunto)) { item.situacao = 'diverge'; item.motivo = 'O app tem esta emenda com outra data de submissão'; }
    else item.situacao = 'nova';
  });
  return itens;
}

// Base e periodicidade que reproduzem o próximo relatório da planilha. Empate: aprovação, a regra dos estudos com histórico.
function regDeduzirPrazo_(bases, proximo) {
  var melhor = null;
  bases.forEach(function(base) {
    if (base.data) [6, 12].forEach(function(meses) {
      var prazo = regSomarMeses_(base.data, meses), dias = Math.abs(regDiasEntre_(proximo, prazo));
      if (dias <= REG_IMPORTACAO_TOLERANCIA_DIAS_ && (!melhor || dias < melhor.dias)) melhor = { base: base.nome, meses: String(meses), prazo: prazo, dias: dias };
    });
  });
  return melhor;
}

// Controle de relatórios: nome e datas em ordem. A última data é o próximo relatório; as anteriores são envios.
// A cor da planilha não vem na colagem, por isso a lista de encerrados (última data = envio final) nunca é lida.
function regSimularPrazos_(linhas, base, hoje) {
  var fim = linhas.findIndex(function(item) { return /^(vermelho|azul)\s*=|^encerrados$/i.test(item.colunas[0]); });
  if (fim >= 0) linhas = linhas.slice(0, fim);
  var contagem = Object.create(null);
  var itens = linhas.filter(function(item) { return item.colunas[0] && regNorm_(item.colunas[0]) !== 'estudo' && item.colunas.slice(1).some(Boolean); }).map(function(item) {
    var valores = item.colunas.slice(1).filter(Boolean), datas = valores.map(regDataColada_);
    var out = { linha: item.linha, estudoTexto: item.colunas[0], assunto: '', envios: datas.slice(0, -1), proximo: datas[datas.length - 1], avisos: [] };
    out.projetoId = base.indice[regNorm_(out.estudoTexto)] || '';
    function parar(situacao, motivo) { out.situacao = situacao; out.motivo = motivo; return out; }
    if (out.estudoTexto.length > 80) return parar('invalida', 'Nome do projeto longo demais');
    if (datas.some(function(d) { return !d; })) return parar('invalida', 'Data não reconhecida: ' + valores[datas.indexOf('')].slice(0, 60));
    out.assunto = 'próximo em ' + regDataBr_(out.proximo);
    var ultimo = out.envios[out.envios.length - 1] || '';
    if (ultimo > hoje) return parar('invalida', 'Envio em data futura: ' + regDataBr_(ultimo));
    for (var i = 1; i < datas.length; i++) {
      if (datas[i] <= datas[i - 1]) return parar('invalida', (i === datas.length - 1 ? 'Próximo relatório' : 'Relatório') + ' em ' + regDataBr_(datas[i]) + ', que não é posterior ao anterior (' + regDataBr_(datas[i - 1]) + ')');
    }
    if (!out.projetoId) return parar('sem_vinculo', 'Projeto não reconhecido no Cadastro de Projetos');
    contagem[out.projetoId] = (contagem[out.projetoId] || 0) + 1;
    if (!regAchar_(base.projetos, out.projetoId).ativo) return parar('invalida', 'O projeto não está ativo no Cadastro de Projetos');
    var ficha = regAchar_(base.fichas, out.projetoId) || {};
    if (!ultimo && !ficha.dataAprovacao && !ficha.dataSubmissao) return parar('invalida', 'Importe antes o pacote inicial: o 1º relatório conta da aprovação ou da submissão');
    var regra = regDeduzirPrazo_(ultimo ? [{ nome: '', data: ultimo }] : [{ nome: 'aprovacao', data: ficha.dataAprovacao }, { nome: 'submissao', data: ficha.dataSubmissao }], out.proximo);
    if (!regra) return parar('invalida', 'O próximo relatório não fica a 6 nem a 12 meses ' + (ultimo ? 'do último envio (' + regDataBr_(ultimo) + ')' : 'da aprovação ou da submissão'));
    out.base = regra.base;
    out.periodicidade = regra.meses;
    out.avisos.push(regra.meses + ' meses ' + (ultimo ? 'do último envio, ' + regDataBr_(ultimo) : (regra.base === 'aprovacao' ? 'da aprovação, ' + regDataBr_(ficha.dataAprovacao) : 'da submissão, ' + regDataBr_(ficha.dataSubmissao))));
    if (regra.dias) out.avisos.push('No app, a data calculada será ' + regDataBr_(regra.prazo));
    var enviados = base.relatorios.filter(function(r) { return r.projetoId === out.projetoId && r.situacao === 'enviado'; });
    if (enviados.some(function(r) { return r.enviadoEm > ultimo; })) return parar('diverge', 'O app tem um relatório enviado depois do último da planilha');
    if ((ficha.periodicidade && ficha.periodicidade !== out.periodicidade) || (out.base && ficha.basePrimeiroRelatorio && ficha.basePrimeiroRelatorio !== out.base)) return parar('diverge', 'A ficha tem outra periodicidade ou data-base');
    out.envios = out.envios.filter(function(data) { return !enviados.some(function(r) { return r.enviadoEm === data; }); });
    var completa = ficha.periodicidade && (!out.base || ficha.basePrimeiroRelatorio) && !out.envios.length;
    return completa ? parar('existe', 'Já está no app') : parar('nova', '');
  });
  itens.forEach(function(item) {
    if (contagem[item.projetoId] > 1) { item.situacao = 'repetida'; item.motivo = 'Mais de uma linha para o mesmo projeto'; }
  });
  return itens;
}

// Vínculos escolhidos na tela (grafia → projeto). Grafia já reconhecida não pode ser desviada para outro estudo.
function regVinculos_(valor, projetos, indice) {
  valor = Array.isArray(valor) ? valor : [];
  if (valor.length > 300) throw new Error('São vínculos demais de uma vez.');
  return valor.map(function(item) {
    var texto = regTexto_(item && item.texto, 80, 'Cada apelido'), chave = regNorm_(texto);
    var projeto = regAchar_(projetos, regTexto_(item && item.projetoId));
    if (!chave || !projeto) throw new Error('Selecione o projeto de cada vínculo.');
    if (indice[chave] !== undefined && indice[chave] !== projeto.id) throw new Error('"' + texto + '" já identifica outro projeto.');
    indice[chave] = projeto.id;
    return { texto: texto, projetoId: projeto.id };
  });
}

function regSimular_(ss, payload, hoje) {
  var tipo = regOpcao_(payload.tipo, ['cartas', 'estudos', 'emendas', 'prazos'], 'Escolha o que importar.');
  var linhas = regLerColado_(payload.texto);
  var fichas = regLer_(ss, 'estudos');
  var projetos = regComSubestudos_(regProjetos_(), fichas);
  var indice = regIndiceEstudos_(projetos, fichas);
  var vinculos = regVinculos_(payload.vinculos, projetos, indice);
  var itens;
  if (tipo === 'cartas') itens = regSimularCartas_(linhas, { cartas: regLer_(ss, 'cartas'), indice: indice }, hoje);
  else if (tipo === 'estudos') itens = regSimularEstudos_(linhas, { fichas: fichas, indice: indice });
  else if (tipo === 'emendas') itens = regSimularEmendas_(linhas, { fichas: fichas, emendas: regLer_(ss, 'emendas'), indice: indice }, hoje);
  else itens = regSimularPrazos_(linhas, { fichas: fichas, relatorios: regLer_(ss, 'relatorios'), projetos: projetos, indice: indice }, hoje);
  if (!itens.length) throw new Error('Nenhuma linha reconhecida. Confira as colunas copiadas.');
  var resumo = { nova: 0, existe: 0, diverge: 0, repetida: 0, invalida: 0, sem_vinculo: 0 };
  var semVinculo = Object.create(null);
  itens.forEach(function(item) {
    resumo[item.situacao]++;
    var chave = regNorm_(item.estudoTexto);
    if (!item.projetoId && chave && item.situacao !== 'invalida') {
      if (!semVinculo[chave]) semVinculo[chave] = { texto: item.estudoTexto, linhas: 0 };
      semVinculo[chave].linhas++;
    }
  });
  return { tipo: tipo, itens: itens, resumo: resumo, vinculos: vinculos, projetos: projetos, fichas: fichas,
    semVinculo: Object.keys(semVinculo).map(function(chave) { return semVinculo[chave]; }) };
}

// Só leitura: mostra o que entraria e o que diverge.
function simularRegulatorioImportacao(payload) {
  regAcessoEdicao_();
  var simulacao = regSimular_(getCodexSpreadsheet_(), payload || {}, regHoje_());
  return { ok: true, tipo: simulacao.tipo, itens: simulacao.itens, resumo: simulacao.resumo, semVinculo: simulacao.semVinculo };
}

// Refaz a simulação dentro do lock e grava somente as linhas novas. Nunca altera o que já está no app.
function confirmarRegulatorioImportacao(payload) {
  payload = payload || {};
  return regEscrever_('confirmarRegulatorioImportacao', function(ctx) {
    var simulacao = regSimular_(ctx.ss, payload, ctx.hoje);
    var novas = simulacao.itens.filter(function(item) { return item.situacao === 'nova'; });
    if (!novas.length) throw new Error('Não há linhas novas para importar.');
    if (Number(payload.novasEsperadas) !== novas.length) throw new Error('Os dados mudaram desde a simulação. Simule de novo antes de importar.');
    regImportarFichas_(ctx, simulacao, novas);
    var registros = [];
    if (simulacao.tipo === 'cartas') {
      registros = novas.map(function(item) {
        var carta = regCartaNova_('IMP-CARTA-' + item.ano + '-' + ('0000' + item.numero).slice(-5));
        ['numero', 'ano', 'data', 'de', 'para', 'projetoId', 'estudoTexto', 'assunto', 'comprovante', 'observacoes'].forEach(function(campo) { carta[campo] = item[campo]; });
        // Número reservado não comprova envio: "Enviada em" fica em branco até alguém registrar.
        carta.origem = 'importada';
        return regCarimbar_(ctx, carta, null);
      });
    } else if (simulacao.tipo === 'emendas') {
      registros = novas.filter(function(item) { return !item.inicial; }).map(function(item) {
        var emenda = regEmendaNova_('IMP-EMENDA-' + Utilities.getUuid());
        var ficha = regAchar_(simulacao.fichas, item.projetoId);
        emenda.projetoId = item.projetoId;
        emenda.papel = ficha ? ficha.papel : 'participante';
        emenda.titulo = item.assunto;
        emenda.submetidaEm = item.submetidaEm;
        emenda.manifestacaoEm = item.aprovadaEm;
        emenda.manifestacaoTipo = !item.aprovadaEm ? '' : (emenda.papel === 'coordenador' ? 'aprovada' : 'ciencia');
        emenda.origem = 'importada';
        return regCarimbar_(ctx, emenda, null);
      });
    } else if (simulacao.tipo === 'prazos') {
      novas.forEach(function(item) {
        item.envios.forEach(function(data) {
          var relatorio = regRelatorioNovo_('IMP-RELATORIO-' + Utilities.getUuid(), item.projetoId);
          relatorio.enviadoEm = data;
          relatorio.situacao = 'enviado';
          relatorio.origem = 'historico';
          registros.push(regCarimbar_(ctx, relatorio, null));
        });
      });
    }
    if (registros.length) {
      var tabela = simulacao.tipo === 'prazos' ? 'relatorios' : simulacao.tipo;
      var sh = regAbaEscrita_(ctx.ss, tabela);
      regEscreverLinhas_(sh, sh.getLastRow() + 1, registros.map(function(registro) { return regLinha_(tabela, registro); }));
    }
    codexWriteAuditLog_(ctx.acao, REG_MODULO_, simulacao.tipo + ': ' + novas.length);
    return { ok: true, importadas: novas.length, message: novas.length + (novas.length === 1 ? ' linha importada.' : ' linhas importadas.') };
  });
}

// Preenche somente o que falta na ficha, com os apelidos confirmados na tela. O prazo só entra pela importação do controle de relatórios.
function regImportarFichas_(ctx, simulacao, novas) {
  var alteradas = Object.create(null);
  function ficha(projetoId) {
    if (!alteradas[projetoId]) {
      var anterior = regAchar_(simulacao.fichas, projetoId);
      alteradas[projetoId] = { anterior: anterior, nova: regMesclar_(anterior, regFichaNova_(projetoId)) };
    }
    return alteradas[projetoId].nova;
  }
  var projetoPorId = Object.create(null);
  simulacao.projetos.forEach(function(p) { projetoPorId[p.id] = p; });
  function apelidar(projetoId, texto) {
    var alvo = ficha(projetoId), lista = regJson_(alvo.apelidos, []), chave = regNorm_(texto), projeto = projetoPorId[projetoId];
    if (chave === regNorm_(projeto.nome) || chave === regNorm_(projeto.codigo) || lista.some(function(item) { return regNorm_(item) === chave; })) return;
    if (lista.length >= 30) throw new Error('O projeto ' + projeto.nome + ' já tem 30 apelidos.');
    alvo.apelidos = JSON.stringify(lista.concat([texto]));
  }
  simulacao.vinculos.forEach(function(vinculo) {
    if (novas.some(function(item) { return regNorm_(item.estudoTexto) === regNorm_(vinculo.texto); })) apelidar(vinculo.projetoId, vinculo.texto);
  });
  if (simulacao.tipo === 'estudos') novas.forEach(function(item) {
    var alvo = ficha(item.projetoId);
    if (!alvo.caae) alvo.caae = item.caae;
    apelidar(item.projetoId, item.estudoTexto);
  });
  if (simulacao.tipo === 'emendas') novas.forEach(function(item) {
    var alvo = ficha(item.projetoId);
    if (!item.inicial) return;
    if (!alvo.dataSubmissao) alvo.dataSubmissao = item.submetidaEm;
    if (!alvo.dataAprovacao) alvo.dataAprovacao = item.aprovadaEm;
  });
  if (simulacao.tipo === 'prazos') novas.forEach(function(item) {
    var alvo = ficha(item.projetoId);
    if (!alvo.periodicidade) alvo.periodicidade = item.periodicidade;
    if (item.base && !alvo.basePrimeiroRelatorio) alvo.basePrimeiroRelatorio = item.base;
  });
  var ids = Object.keys(alteradas).filter(function(id) {
    var item = alteradas[id];
    return !item.anterior || regMudancas_('estudos', item.anterior, item.nova).some(function(m) { return String(m.oldValue) !== String(m.newValue); });
  });
  if (!ids.length) return;
  var sh = regAbaEscrita_(ctx.ss, 'estudos');
  var inclusoes = [], auditoria = [];
  ids.forEach(function(id) {
    var item = alteradas[id];
    regCarimbar_(ctx, item.nova, item.anterior);
    auditoria.push({ moduleName: REG_MODULO_, action: ctx.acao, recordId: id, changes: regMudancas_('estudos', item.anterior, item.nova), note: 'Importação' });
    if (item.anterior) regEscreverLinhas_(sh, item.anterior._linha, [regLinha_('estudos', item.nova)]);
    else inclusoes.push(regLinha_('estudos', item.nova));
  });
  if (inclusoes.length) regEscreverLinhas_(sh, sh.getLastRow() + 1, inclusoes);
  codexWriteAuditChangesBatch_(auditoria);
}
