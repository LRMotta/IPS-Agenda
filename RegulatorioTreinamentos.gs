// Regulatório: treinamentos da equipe por documento do estudo (21/12/2026). Um registro por treinamento e uma linha por
// pessoa × treinamento, com o ID estável de Regulatorio_Equipe, para servir depois à matriz de treinamento.
// O FG 181 em PDF fica em RegulatorioTreinamentoFg181.gs. Todo usuário ativo consulta; só quem edita o Regulatório altera.
// Treinamento registrado nunca é apagado: cancela-se, com motivo. Regras: docs/REGULATORIO.md.

// Versão do formulário com que o registro foi criado; não muda quando o modelo mudar.
var REG_TREINO_MODELO_ = 'FG181-r00-2024-12';
var REG_TREINO_MAX_PARTICIPANTES_ = 100;

// Listas fechadas, enviadas à tela por getRegulatorioPainel (fonte única).
// complemento: rótulo do campo, quando há; exige: complemento obrigatório; datado: versão e data obrigatórias ao registrar.
var REG_TREINO_DOCUMENTOS_ = [
  { id: 'protocolo', rotulo: 'Protocolo de Pesquisa Clínica', arquivo: 'Protocolo', datado: true },
  { id: 'emenda', rotulo: 'Emenda ao Protocolo', arquivo: 'Emenda', complemento: 'Identificação da emenda', exemplo: 'Emenda 02', datado: true },
  { id: 'ib', rotulo: 'Brochura do Investigador (IB)', arquivo: 'IB', datado: true },
  { id: 'tcle', rotulo: 'Termo de Consentimento Livre e Esclarecido (TCLE)', arquivo: 'TCLE', datado: true },
  { id: 'manual_lab', rotulo: 'Manual do Laboratório', arquivo: 'Manual_Laboratorio' },
  { id: 'manual_farmacia', rotulo: 'Manual de Farmácia / Produto Investigacional', arquivo: 'Manual_Farmacia' },
  { id: 'manual_estudo', rotulo: 'Manual de Procedimentos / Guia do Estudo', arquivo: 'Manual_Estudo' },
  { id: 'manual_sistema', rotulo: 'Manual de Sistema (EDC / IWRS / eCRF / Portal)', arquivo: 'Manual_Sistema' },
  { id: 'pop', rotulo: 'Procedimento Operacional Padrão (POP)', arquivo: 'POP', complemento: 'Código e título do POP', exemplo: 'POP 012 - Coleta de amostras' },
  { id: 'outro', rotulo: 'Outro', arquivo: 'Outro', complemento: 'Nome do documento ou treinamento', exige: true }
];
var REG_TREINO_METODOS_ = [
  { id: 'presencial', rotulo: 'Reunião presencial' },
  { id: 'online', rotulo: 'Reunião online / videoconferência' },
  { id: 'siv', rotulo: 'Visita de Iniciação do Estudo (SIV)' },
  { id: 'autoestudo', rotulo: 'Leitura e compreensão (autoestudo)' },
  { id: 'lms', rotulo: 'Treinamento em plataforma do patrocinador (LMS)' },
  { id: 'outro', rotulo: 'Outro' }
];
// "Outro" especificado é gravado como "Outro: <função>".
var REG_TREINO_FUNCAO_OUTRO_ = 'Outro';
var REG_TREINO_FUNCOES_ = ['Investigador Principal (PI)', 'Subinvestigador(a)', 'Coordenador(a) de Estudo', 'Coordenador(a) de Regulatórios', 'Farmacêutico(a)',
  'Enfermeiro(a)', 'Biomédico(a) / Laboratório', 'Técnico(a) de Enfermagem / Coleta', 'Entrada de Dados / Monitoria Interna', 'Apoio Administrativo', REG_TREINO_FUNCAO_OUTRO_];
var REG_TREINO_FORMATOS_ = [
  { id: 'fg181', rotulo: 'IPS - FG 181 (Imprimir para assinatura manuscrita)', curto: 'FG 181' },
  { id: 'patrocinador', rotulo: 'Formulário próprio do patrocinador', curto: 'Patrocinador' },
  { id: 'plataforma_externa', rotulo: 'Plataforma externa (LMS)', curto: 'LMS' }
];

// ── Regras ───────────────────────────────────────────────────

function regTreinoItem_(lista, id, mensagem) {
  var item = regAchar_(lista, regTexto_(id));
  if (!item && mensagem) throw new Error(mensagem);
  return item;
}

// Texto livre de uma linha: quebras e espaços repetidos viram um espaço.
function regTreinoLinha_(valor, max, rotulo) {
  return regTexto_(String(valor == null ? '' : valor).replace(/\s+/g, ' '), max, rotulo);
}

// "Emenda ao Protocolo (Emenda 02) – Versão 2.1 – Data: 03/11/2026". Mesma regra de regTreinoTexto no navegador.
function regTreinoTexto_(t) {
  var nome = t.tipoDocumento === 'outro' ? t.documentoComplemento || t.documentoPadrao
    : t.documentoPadrao + (t.documentoComplemento ? ' (' + t.documentoComplemento + ')' : '');
  return [nome, t.versaoDocumento ? 'Versão ' + t.versaoDocumento : '', t.dataDocumento ? 'Data: ' + regDataBr_(t.dataDocumento) : ''].filter(Boolean).join(' – ');
}

function regTreinoMetodo_(t) {
  if (t.metodo === 'outro') return t.metodoOutro;
  return (regTreinoItem_(REG_TREINO_METODOS_, t.metodo) || { rotulo: '' }).rotulo;
}

function regTreinoFuncaoTexto_(funcao) {
  return String(funcao || '').replace(/^Outro:\s*/, '');
}

function regTreinoFuncao_(valor, nome) {
  var texto = regTreinoLinha_(valor, 90, 'A função de ' + nome);
  if (!texto || REG_TREINO_FUNCOES_.indexOf(texto) >= 0) return texto;
  var outro = /^Outro:\s*(.+)$/.exec(texto);
  if (!outro) throw new Error('Selecione a função no estudo de ' + nome + '.');
  return REG_TREINO_FUNCAO_OUTRO_ + ': ' + outro[1];
}

// Situação pelos dados, nunca informada: data já ocorrida = realizado; com a evidência arquivada, concluído.
function regTreinoSituacao_(p, hoje) {
  if (p.aplicabilidade === 'dispensado') return 'dispensado';
  if (!p.data || p.data > hoje) return 'pendente';
  return p.evidenciaRef ? 'concluido' : 'realizado';
}

function regTreinoNovo_(id) {
  return { id: id, projetoId: '', tipoDocumento: '', documentoPadrao: '', documentoComplemento: '', versaoDocumento: '', dataDocumento: '', metodo: '', metodoOutro: '',
    formato: 'fg181', protocoloTexto: '', centroNumero: '', instrutorNa: 'Nao', instrutorId: '', instrutorNome: '', instrutorData: '', dataPadrao: '',
    modelo: REG_TREINO_MODELO_, situacao: 'rascunho', canceladoMotivo: '', observacoes: '' };
}

// ref: { equipe, projetos }. Campo omitido não apaga.
function regAplicarTreino_(t, payload, ref, anterior) {
  if (regTem_(payload, 'situacao')) {
    var situacao = regOpcao_(payload.situacao, ['rascunho', 'ativo'], 'Situação do treinamento inválida.');
    if (anterior && anterior.situacao === 'ativo' && situacao === 'rascunho') throw new Error('Treinamento já registrado não volta a rascunho. Se foi engano, cancele com o motivo.');
    t.situacao = situacao;
  }
  if (regTem_(payload, 'projetoId')) {
    var projetoId = regTexto_(payload.projetoId);
    if (anterior && anterior.situacao === 'ativo' && projetoId !== anterior.projetoId) throw new Error('O projeto de um treinamento já registrado não muda. Cancele e registre outro.');
    if (projetoId && projetoId !== (anterior && anterior.projetoId) && !regAchar_(ref.projetos, projetoId)) throw new Error('Selecione um projeto do Cadastro de Projetos.');
    t.projetoId = projetoId;
  }
  var projeto = t.projetoId ? regAchar_(ref.projetos, t.projetoId) : null;
  if (regTem_(payload, 'protocoloTexto')) t.protocoloTexto = regTreinoLinha_(payload.protocoloTexto, 120, 'A identificação do protocolo');
  else if (!anterior && projeto) t.protocoloTexto = regSusarAtaProtocolo_(projeto, ref.projetos);
  if (regTem_(payload, 'centroNumero')) t.centroNumero = regTreinoLinha_(payload.centroNumero, 40, 'O número do centro');
  else if (!anterior && projeto) t.centroNumero = projeto.centro;

  if (regTem_(payload, 'tipoDocumento') || !anterior) {
    var tipo = regTreinoItem_(REG_TREINO_DOCUMENTOS_, payload.tipoDocumento, 'Selecione o documento do treinamento.');
    // O texto padronizado é o do dia do registro: só muda quando o documento escolhido muda.
    if (tipo.id !== t.tipoDocumento) { t.tipoDocumento = tipo.id; t.documentoPadrao = tipo.rotulo; }
  }
  var documento = regTreinoItem_(REG_TREINO_DOCUMENTOS_, t.tipoDocumento, 'Selecione o documento do treinamento.');
  if (regTem_(payload, 'documentoComplemento')) t.documentoComplemento = regTreinoLinha_(payload.documentoComplemento, 120, 'O complemento do documento');
  if (!documento.complemento) t.documentoComplemento = '';
  // "v3.0" e "Versão 3.0" viram "3.0": o documento já escreve "Versão".
  if (regTem_(payload, 'versaoDocumento')) t.versaoDocumento = regTreinoLinha_(payload.versaoDocumento, 30, 'A versão do documento').replace(/^v(?:ers[aã]o|\.)?\s*(?=\d)/i, '');
  if (regTem_(payload, 'dataDocumento')) t.dataDocumento = regData_(payload.dataDocumento, 'Data do documento');

  if (regTem_(payload, 'metodo') || !anterior) t.metodo = regTreinoItem_(REG_TREINO_METODOS_, payload.metodo, 'Selecione o método de treinamento.').id;
  if (regTem_(payload, 'metodoOutro')) t.metodoOutro = regTreinoLinha_(payload.metodoOutro, 80, 'O método de treinamento');
  if (t.metodo !== 'outro') t.metodoOutro = '';
  if (regTem_(payload, 'formato')) t.formato = regTreinoItem_(REG_TREINO_FORMATOS_, payload.formato, 'Selecione o formato da evidência.').id;

  if (regTem_(payload, 'instrutorNa')) t.instrutorNa = regOpcao_(payload.instrutorNa, ['Sim', 'Nao'], 'Informe se o instrutor se aplica.');
  if (regTem_(payload, 'instrutorId')) t.instrutorId = regTexto_(payload.instrutorId);
  if (regTem_(payload, 'instrutorNome')) t.instrutorNome = regTreinoLinha_(payload.instrutorNome, 120, 'O nome do instrutor');
  if (regTem_(payload, 'instrutorData')) t.instrutorData = regData_(payload.instrutorData, 'Data do instrutor');
  if (t.instrutorNa === 'Sim') t.instrutorId = t.instrutorNome = t.instrutorData = '';
  if (t.instrutorId) {
    // Instrutor da equipe: o nome é o do dia da escolha e não acompanha mudanças do cadastro.
    if (anterior && anterior.instrutorId === t.instrutorId) t.instrutorNome = anterior.instrutorNome;
    else {
      var instrutor = regAchar_(ref.equipe, t.instrutorId);
      if (!instrutor || !instrutor.ativo) throw new Error('Selecione o instrutor entre os profissionais ativos ou escreva o nome.');
      t.instrutorNome = instrutor.nome;
    }
  }
  if (regTem_(payload, 'dataPadrao')) t.dataPadrao = regData_(payload.dataPadrao, 'Data padrão');
  if (regTem_(payload, 'observacoes')) t.observacoes = regTexto_(payload.observacoes, 500, 'As observações');

  // "Outro" sem dizer qual não identifica nada, nem no rascunho.
  if (documento.exige && !t.documentoComplemento) throw new Error('Informe o ' + documento.complemento.toLowerCase() + '.');
  if (t.metodo === 'outro' && !t.metodoOutro) throw new Error('Especifique o método de treinamento.');
  if (t.situacao === 'ativo' && documento.datado) {
    if (!t.versaoDocumento) throw new Error('Informe a versão do documento.');
    if (!t.dataDocumento) throw new Error('Informe a data do documento.');
  }
  return t;
}

// Uma linha por pessoa. Quem já estava é achado pelo Profissional_ID e mantém ID e nome gravados; pessoa nova precisa estar ativa.
// Devolve { itens: [{ registro, anterior }], removidos }. Lista omitida: ninguém muda.
function regTreinoParticipantes_(treino, payload, todos, equipe, hoje, anterior) {
  var antes = todos.filter(function(p) { return p.treinamentoId === treino.id; });
  if (!regTem_(payload, 'participantes')) return { itens: antes.map(function(p) { return { registro: regMesclar_(p), anterior: p, intacto: true }; }), removidos: [] };
  if (!Array.isArray(payload.participantes)) throw new Error('Lista de participantes inválida.');
  if (payload.participantes.length > REG_TREINO_MAX_PARTICIPANTES_) throw new Error('Cada treinamento aceita até ' + REG_TREINO_MAX_PARTICIPANTES_ + ' participantes.');
  var vistos = {};
  var itens = payload.participantes.map(function(dados) {
    dados = dados || {};
    var profissionalId = regTexto_(dados.profissionalId);
    var velho = antes.filter(function(p) { return p.profissionalId === profissionalId; })[0] || null;
    var prof = regAchar_(equipe, profissionalId);
    if (!velho && (!prof || !prof.ativo)) throw new Error('Participante fora da lista de ativos de Currículos e GCP. Atualize a tela.');
    var p = velho ? regMesclar_(velho) : { id: regId_(dados.id), treinamentoId: treino.id, profissionalId: profissionalId, nome: prof.nome, funcao: '', data: '',
      aplicabilidade: 'obrigatorio', motivoDispensa: '', situacao: 'pendente', evidenciaRef: '' };
    if (vistos[profissionalId]) throw new Error(p.nome + ' está na lista duas vezes.');
    vistos[profissionalId] = true;
    if (!velho && (vistos['id:' + p.id] || regAchar_(todos, p.id))) throw new Error('Identificação de participante repetida. Reabra o formulário.');
    vistos['id:' + p.id] = true;
    if (regTem_(dados, 'funcao')) p.funcao = regTreinoFuncao_(dados.funcao, p.nome);
    if (regTem_(dados, 'data')) p.data = regData_(dados.data, 'Data do treinamento de ' + p.nome);
    if (regTem_(dados, 'aplicabilidade')) p.aplicabilidade = regOpcao_(dados.aplicabilidade, ['obrigatorio', 'dispensado'], 'Informe se o treinamento é obrigatório para ' + p.nome + '.');
    if (regTem_(dados, 'motivoDispensa')) p.motivoDispensa = regTreinoLinha_(dados.motivoDispensa, 200, 'O motivo da dispensa de ' + p.nome);
    if (regTem_(dados, 'evidenciaRef')) p.evidenciaRef = regTreinoLinha_(dados.evidenciaRef, 200, 'A evidência de ' + p.nome);
    if (p.aplicabilidade === 'dispensado') {
      if (!p.motivoDispensa) throw new Error('Informe o motivo da dispensa de ' + p.nome + '.');
    } else {
      p.motivoDispensa = '';
      if (treino.situacao === 'ativo' && !p.funcao) throw new Error('Selecione a função no estudo de ' + p.nome + '.');
      if (p.evidenciaRef && !p.data) throw new Error('Informe a data do treinamento de ' + p.nome + ': a evidência já está arquivada.');
    }
    p.situacao = regTreinoSituacao_(p, hoje);
    return { registro: p, anterior: velho };
  });
  var removidos = antes.filter(function(p) { return !vistos[p.profissionalId]; });
  if (removidos.length && anterior && anterior.situacao !== 'rascunho') {
    throw new Error(removidos[0].nome + ' já faz parte do treinamento registrado: marque como dispensado, com o motivo, em vez de remover.');
  }
  return { itens: itens, removidos: removidos };
}

function regTreinoObrigatorios_(participantes) {
  return participantes.filter(function(p) { return p.aplicabilidade === 'obrigatorio'; });
}

// ── Consulta ─────────────────────────────────────────────────

// Treinamentos com as pessoas na ordem em que foram gravadas. A situação é refeita com a data de hoje: a data futura gravada já pode ter passado.
function regTreinosPainel_(treinos, participantes, hoje) {
  var porTreino = {};
  participantes.forEach(function(p) {
    var out = regSemLinha_(p);
    out.situacao = regTreinoSituacao_(p, hoje);
    (porTreino[p.treinamentoId] = porTreino[p.treinamentoId] || []).push(out);
  });
  return treinos.map(function(t) {
    var out = regSemLinha_(t);
    out.participantes = porTreino[t.id] || [];
    return out;
  });
}

function regTreinoListas_() {
  return { documentos: REG_TREINO_DOCUMENTOS_, metodos: REG_TREINO_METODOS_, funcoes: REG_TREINO_FUNCOES_, formatos: REG_TREINO_FORMATOS_ };
}

// ── Gravação ─────────────────────────────────────────────────

// Grava várias linhas da mesma aba em blocos contíguos e a auditoria de uma vez.
function regTreinoSalvarParticipantes_(ctx, itens) {
  if (!itens.length) return;
  var sh = regAbaEscrita_(ctx.ss, 'treinoParticipantes'), proxima = sh.getLastRow() + 1;
  var linhas = itens.map(function(item) {
    regCarimbar_(ctx, item.registro, item.anterior);
    return { linha: item.anterior ? item.anterior._linha : proxima++, valores: regLinha_('treinoParticipantes', item.registro) };
  }).sort(function(a, b) { return a.linha - b.linha; });
  for (var i = 0; i < linhas.length;) {
    var fim = i + 1;
    while (fim < linhas.length && linhas[fim].linha === linhas[fim - 1].linha + 1) fim++;
    regEscreverLinhas_(sh, linhas[i].linha, linhas.slice(i, fim).map(function(l) { return l.valores; }));
    i = fim;
  }
  codexWriteAuditChangesBatch_(itens.map(function(item) {
    return { moduleName: REG_MODULO_, action: ctx.acao, recordId: item.registro.id, note: 'Treinamento ' + item.registro.treinamentoId, changes: regMudancas_('treinoParticipantes', item.anterior, item.registro) };
  }));
}

// Só rascunho: quem saiu da lista antes do registro. De baixo para cima, para as linhas acima não mudarem de lugar.
function regTreinoRemoverParticipantes_(ctx, removidos) {
  if (!removidos.length) return;
  var sh = ctx.ss.getSheetByName(REG_TABELAS_.treinoParticipantes.aba);
  removidos.slice().sort(function(a, b) { return b._linha - a._linha; }).forEach(function(p) { sh.deleteRow(p._linha); });
  codexWriteAuditChangesBatch_(removidos.map(function(p) {
    return { moduleName: REG_MODULO_, action: ctx.acao, recordId: p.id, note: 'Participante retirado do rascunho ' + p.treinamentoId, changes: regMudancas_('treinoParticipantes', p, {}) };
  }));
}

function salvarRegulatorioTreinamento(payload) {
  payload = payload || {};
  var id = regId_(payload.id);
  return regEscrever_('salvarRegulatorioTreinamento', function(ctx) {
    var anterior = regAchar_(regLer_(ctx.ss, 'treinamentos'), id);
    if (anterior && !regTexto_(payload.versao) && anterior.criadoPor === ctx.usuario) return { ok: true, id: id, versao: anterior.versao, message: 'Treinamento já registrado.' };
    regConferirVersao_(anterior, payload.versao);
    if (anterior && anterior.situacao === 'cancelado') throw new Error('Este treinamento foi cancelado e não pode ser alterado.');
    var equipe = regEquipeCalculada_(regLer_(ctx.ss, 'equipe'), regLerMedicos_(ctx.ss), ctx.hoje, ctx.usuarios);
    var projetos = regComSubestudos_(regProjetos_(), regLer_(ctx.ss, 'estudos'));
    var treino = regAplicarTreino_(regMesclar_(anterior, regTreinoNovo_(id)), payload, { equipe: equipe, projetos: projetos }, anterior);
    var lista = regTreinoParticipantes_(treino, payload, regLer_(ctx.ss, 'treinoParticipantes'), equipe, ctx.hoje, anterior);
    var pessoas = lista.itens.map(function(item) { return item.registro; });
    if (treino.situacao === 'ativo') {
      if (!pessoas.length) throw new Error('Selecione ao menos um participante.');
      var semFuncao = regTreinoObrigatorios_(pessoas).filter(function(p) { return !p.funcao; })[0];
      if (semFuncao) throw new Error('Selecione a função no estudo de ' + semFuncao.nome + '.');
    }
    // As pessoas antes do treinamento: se algo falhar no meio, a versão não avançou e repetir completa sem duplicar.
    regTreinoSalvarParticipantes_(ctx, lista.itens.filter(function(item) {
      return !item.intacto && (!item.anterior || regLinha_('treinoParticipantes', item.registro).join('\u0001') !== regLinha_('treinoParticipantes', item.anterior).join('\u0001'));
    }));
    regTreinoRemoverParticipantes_(ctx, lista.removidos);
    regSalvar_(ctx, 'treinamentos', treino, anterior);
    return { ok: true, id: id, versao: treino.versao, message: treino.situacao === 'rascunho' ? 'Rascunho do treinamento salvo.' : (anterior && anterior.situacao === 'ativo' ? 'Treinamento atualizado.' : 'Treinamento registrado.') };
  });
}

// Não há exclusão: o cancelado fica na aba, com as pessoas e o motivo.
function cancelarRegulatorioTreinamento(payload) {
  payload = payload || {};
  return regEscrever_('cancelarRegulatorioTreinamento', function(ctx) {
    var anterior = regAchar_(regLer_(ctx.ss, 'treinamentos'), regTexto_(payload.id));
    if (!anterior) throw new Error('Este treinamento não existe mais. Atualize a lista.');
    if (anterior.situacao === 'cancelado') return { ok: true, id: anterior.id, versao: anterior.versao, message: 'Treinamento já cancelado.' };
    regConferirVersao_(anterior, payload.versao);
    var motivo = regTexto_(payload.motivo, 300, 'O motivo do cancelamento');
    if (!motivo) throw new Error('Informe o motivo do cancelamento.');
    var treino = regMesclar_(anterior);
    treino.situacao = 'cancelado';
    treino.canceladoMotivo = motivo;
    regSalvar_(ctx, 'treinamentos', treino, anterior);
    return { ok: true, id: treino.id, versao: treino.versao, message: 'Treinamento cancelado.' };
  });
}
