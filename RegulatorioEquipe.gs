// Regulatório: currículos assinados (CV) e treinamento GCP E6(R3) da equipe fixa do IPS e dos médicos investigadores.
// Aba Regulatorio_Equipe (REG_TABELAS_.equipe em Regulatorio.gs), criada só na 1ª gravação. Mesmo acesso do módulo:
// todo usuário ativo consulta; só quem tem "Acesso ao Regulatório" altera. Regras e decisões: docs/REGULATORIO.md.
// As mesmas regras estão em regGcpDoc/regGcpNumeros (IndexRegulatorioScripts.html); tests/regulatorio.test.js confere os dois lados.

// CV assinado e GCP E6(R3) valem 12 meses da data, no mesmo dia (sem esticar até o fim do mês, como no relatório ao CEP).
var REG_GCP_MESES_ = 12;
// equipe: equipe fixa (vínculo opcional com Users); medico: "🩺 Médicos"; outros: só aqui, sem cadastro em outra seção.
var REG_GCP_CATEGORIAS_ = ['equipe', 'medico', 'outros'];
var REG_GCP_CATEGORIA_ERRO_ = 'Selecione a categoria: Equipe IPS, Médico / Investigador ou Outros profissionais.';
// CV: data (vale pela data), assinatura (atualizado, aguardando assinatura e digitalização), pendente (ainda sem o 1º CV assinado).
var REG_CV_SITUACOES_ = ['data', 'assinatura', 'pendente'];
// GCP: data (vale pela data), pendente (aguardando o certificado), nao_aplicavel (função dispensada de GCP).
var REG_GCP_SITUACOES_ = ['data', 'pendente', 'nao_aplicavel'];
var REG_MEDICOS_ABA_ = '🩺 Médicos';
// Gênero e titulação (CODEX_GENEROS_ e CODEX_TITULACOES_, WebApp.gs): equipe com login usa os de Usuários; sem login
// e outros profissionais guardam os seus aqui, obrigatórios ao salvar; médico usa o gênero de "🩺 Médicos".
// Estados que pedem ação de um profissional ativo.
var REG_GCP_ABERTOS_ = ['vencido', 'proximo', 'assinatura', 'pendente'];

// ── Regras ───────────────────────────────────────────────────

// Estado de um documento hoje. Em assinatura, a última data conhecida fica só como apoio: não conta prazo.
function regGcpDoc_(situacao, data, hoje) {
  if (situacao === 'nao_aplicavel' || situacao === 'pendente') return { estado: situacao, data: '' };
  if (situacao === 'assinatura') return { estado: 'assinatura', data: regIsoValida_(data) ? data : '' };
  if (!regIsoValida_(data)) return { estado: 'pendente', data: '' };
  var vencimento = regSomarMeses_(data, REG_GCP_MESES_), dias = regDiasEntre_(hoje, vencimento);
  return { estado: dias < 0 ? 'vencido' : (dias <= REG_AVISO_RELATORIO_DIAS_ ? 'proximo' : 'em_dia'), data: data, vencimento: vencimento, dias: dias };
}

// Equipe vinculada a um usuário desativado em Users (Ativo = Não): sai do monitoramento enquanto a conta estiver desativada.
// Usuário apagado de Users não conta: o vínculo antigo fica como histórico.
function regDesativadoNoApp_(r, usuarios) {
  if (r.categoria !== 'equipe' || !r.userEmail || !usuarios) return false;
  var u = usuarios[codexNormalizeEmail_(r.userEmail)];
  return !!u && u.active === false;
}

// Inativo (Acompanhar = Nao, ou equipe desativada em Users) guarda o histórico, mas não conta nos indicadores nem gera tarefa.
function regProfissionalEstado_(r, hoje, usuarios) {
  var cv = regGcpDoc_(r.cvSituacao, r.cvData, hoje), gcp = regGcpDoc_(r.gcpSituacao, r.gcpData, hoje);
  var desativadoNoApp = regDesativadoNoApp_(r, usuarios);
  var ativo = r.acompanhar !== 'Nao' && !desativadoNoApp;
  var prazos = [cv, gcp].filter(function(doc) { return doc.estado === 'vencido' || doc.estado === 'proximo'; }).map(function(doc) { return doc.dias; });
  return { cv: cv, gcp: gcp, ativo: ativo, desativadoNoApp: desativadoNoApp, pendencia: ativo && [cv, gcp].some(function(doc) { return REG_GCP_ABERTOS_.indexOf(doc.estado) >= 0; }),
    dias: prazos.length ? Math.min.apply(null, prazos) : null };
}

// Registros com o estado de hoje e, no médico, os dados vivos de "🩺 Médicos" (medicos = null: só o estado, como no Dashboard).
// usuarios: o mapa de Users da mesma leitura que autorizou (equipe desativada no app fica inativa).
function regEquipeCalculada_(equipe, medicos, hoje, usuarios) {
  return (equipe || []).map(function(r) {
    var out = regSemLinha_(r), estado = regProfissionalEstado_(r, hoje, usuarios);
    Object.keys(estado).forEach(function(chave) { out[chave] = estado[chave]; });
    out.especialidade = '';
    out.cremers = '';
    // Equipe com login: gênero e titulação vivos de Usuários.
    var usuario = r.categoria === 'equipe' && r.userEmail && usuarios ? usuarios[codexNormalizeEmail_(r.userEmail)] : null;
    if (usuario) {
      out.genero = usuario.genero || '';
      out.titulacao = usuario.titulacao || '';
    }
    if (r.categoria === 'medico' && medicos) {
      var medico = regAchar_(medicos, r.medicoId);
      out.medicoAusente = !medico;
      if (medico) {
        out.nome = medico.nome || r.nome;
        out.email = medico.email || r.email;
        out.especialidade = medico.especialidade;
        out.cremers = medico.cremers;
        out.genero = medico.genero;
      }
    }
    return out;
  });
}

// Uma tarefa por profissional ativo com pendência. Prazo: o vencimento mais urgente; só em assinatura ou pendente, sem prazo.
var REG_GCP_ACOES_ = { cv: { renovar: 'Renovar CV assinado', assinatura: 'Colher assinatura do CV', coletar: 'Coletar o 1º CV assinado' },
  gcp: { renovar: 'Renovar GCP E6(R3)', coletar: 'Coletar certificado GCP E6(R3)' } };
var REG_GCP_ACAO_ESTADO_ = { vencido: 'renovar', proximo: 'renovar', assinatura: 'assinatura', pendente: 'coletar' };

function regGcpTitulo_(cv, gcp) {
  var a = REG_GCP_ACAO_ESTADO_[cv.estado] || '', b = REG_GCP_ACAO_ESTADO_[gcp.estado] || '';
  if (a && a === b) return a === 'renovar' ? 'Renovar CV e GCP E6(R3)' : 'Coletar CV e GCP E6(R3) iniciais';
  if (a && b) return REG_GCP_ACOES_.cv[a] + ' e ' + REG_GCP_ACOES_.gcp[b].charAt(0).toLowerCase() + REG_GCP_ACOES_.gcp[b].slice(1);
  return a ? REG_GCP_ACOES_.cv[a] : REG_GCP_ACOES_.gcp[b];
}

function regGcpDocTexto_(rotulo, doc) {
  if (doc.estado === 'vencido') return rotulo + ' venceu em ' + regDataBr_(doc.vencimento);
  if (doc.estado === 'proximo') return rotulo + ' vence em ' + regDataBr_(doc.vencimento);
  if (doc.estado === 'assinatura') return rotulo + ' em assinatura';
  return doc.estado === 'pendente' ? rotulo + ' pendente' : '';
}

function regTarefasGcp_(equipe) {
  return equipe.filter(function(r) { return r.pendencia; }).map(function(r) {
    var prazo = [r.cv, r.gcp].filter(function(doc) { return doc.dias === r.dias && r.dias !== null; })[0];
    return { tipo: 'gcp', id: r.id, projetoId: '', titulo: regGcpTitulo_(r.cv, r.gcp),
      detalhe: [regGcpDocTexto_('CV', r.cv), regGcpDocTexto_('GCP E6(R3)', r.gcp), r.observacoes].filter(Boolean).join(' · '),
      prazo: prazo ? prazo.vencimento : '', dias: prazo ? r.dias : null, desde: '' };
  });
}

// Fotografia de hoje dos profissionais ativos, para o cartão do módulo e o Dashboard: só números.
// Um profissional conta em cada situação que tiver (CV vencido e GCP próximo contam nos dois); emDia + comPendencia = ativos.
function regGcpResumo_(equipe) {
  var ativos = equipe.filter(function(r) { return r.ativo; });
  function com(estado) { return ativos.filter(function(r) { return r.cv.estado === estado || r.gcp.estado === estado; }).length; }
  var comPendencia = ativos.filter(function(r) { return r.pendencia; }).length;
  return { ativos: ativos.length, equipe: ativos.filter(function(r) { return r.categoria === 'equipe'; }).length,
    medicos: ativos.filter(function(r) { return r.categoria === 'medico'; }).length, outros: ativos.filter(function(r) { return r.categoria === 'outros'; }).length, emDia: ativos.length - comPendencia, comPendencia: comPendencia,
    vencidos: com('vencido'), proximos: com('proximo'), assinatura: com('assinatura'), pendentes: com('pendente') };
}

// ── Leituras ─────────────────────────────────────────────────

// "🩺 Médicos": A=id | B=nome | C=especialidade | D=CPF | E=CREMERS | F=telefone | G=email | H=gênero. Só o que o Regulatório usa.
function regLerMedicos_(ss) {
  var sh = ss.getSheetByName(REG_MEDICOS_ABA_);
  if (!sh || sh.getLastRow() < 2) return [];
  var largura = Math.min(Math.max(sh.getLastColumn(), 7), CODEX_MEDICO_GENERO_COL_);
  return sh.getRange(2, 1, sh.getLastRow() - 1, largura).getValues().filter(function(r) { return regTexto_(r[0]) && regTexto_(r[1]); }).map(function(r) {
    return { id: regTexto_(r[0]), nome: regTexto_(r[1]), especialidade: regTexto_(r[2]), cremers: regTexto_(r[4]), email: regTexto_(r[6]), genero: regTexto_(r[7]) };
  });
}

// Usuários para o vínculo da equipe, da mesma leitura que autorizou: nome, e-mail e se está ativo.
function regUsuariosEquipe_(usuarios) {
  return Object.keys(usuarios || {}).map(function(email) {
    var u = usuarios[email];
    return { email: email, nome: u.name || email, ativo: u.active !== false, genero: u.genero || '', titulacao: u.titulacao || '' };
  }).sort(function(a, b) { return a.nome.localeCompare(b.nome, 'pt-BR'); });
}

// Resumo leve por médico (MED-...) para Cadastro | Médicos: só o estado do CV e do GCP. Fora do cache da Agenda (getMedicosDados_).
function regResumoMedicos_() {
  var hoje = regHoje_(), mapa = {};
  regEquipeCalculada_(regLer_(getCodexSpreadsheet_(), 'equipe'), null, hoje).forEach(function(r) {
    if (r.categoria !== 'medico' || !r.medicoId) return;
    function doc(d) { return { estado: d.estado, vencimento: d.vencimento || '', dias: d.dias === undefined ? null : d.dias }; }
    mapa[r.medicoId] = { id: r.id, ativo: r.ativo, pendencia: r.pendencia, cv: doc(r.cv), gcp: doc(r.gcp) };
  });
  return mapa;
}

// Bootstrap de Cadastro | Médicos: o resumo e se o usuário pode abrir o controle para editar (mesma regra de regAcesso_).
// Falha aqui não derruba a tela de Médicos: a coluna Regulatório mostra que o resumo não carregou.
function regMedicosBootstrap_(out, access, usuarios) {
  try {
    var usuario = (usuarios || {})[access.userEmail] || {};
    out.regulatorioEdita = (access.role === 'admin' || access.role === 'user') && codexReadRegulatorioEdita_(usuario.regulatorioValor) &&
      codexUsersHasRegulatorioColumn_(getCodexSpreadsheet_().getSheetByName(CODEX_ACL_SHEET_NAME_));
    out.regulatorioPorMedicoId = regResumoMedicos_();
  } catch (erro) {
    out.regulatorioEdita = false;
    out.regulatorioPorMedicoId = null;
    console.warn('Resumo do Regulatório em Cadastro | Médicos: ' + (erro && erro.message || erro));
  }
  return out;
}

// Exclusão em Cadastro | Médicos: médico com controle no Regulatório não pode sumir do cadastro.
function regMedicoNoRegulatorio_(medicoId) {
  return regLer_(getCodexSpreadsheet_(), 'equipe').some(function(r) { return r.categoria === 'medico' && r.medicoId === String(medicoId); });
}

// ── Validação ────────────────────────────────────────────────

function regEmail_(valor, rotulo) {
  var texto = regTexto_(valor, 120, rotulo);
  if (texto && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(texto)) throw new Error(rotulo + ': informe um e-mail válido.');
  return texto;
}

function regProfissionalNovo_(id) {
  return { id: id, categoria: '', medicoId: '', userEmail: '', nome: '', email: '', emailGcp: '', acompanhar: 'Sim', cvSituacao: 'pendente', cvData: '',
    gcpSituacao: 'pendente', gcpData: '', observacoes: '', origem: 'app', genero: '', titulacao: '' };
}

// ref: { medicos, usuarios }. Campo omitido não apaga. Médico: nome e e-mail sempre do cadastro vivo.
function regAplicarProfissional_(r, payload, hoje, ref, anterior) {
  if (regTem_(payload, 'categoria')) r.categoria = regOpcao_(payload.categoria, REG_GCP_CATEGORIAS_, REG_GCP_CATEGORIA_ERRO_);
  if (REG_GCP_CATEGORIAS_.indexOf(r.categoria) < 0) throw new Error(REG_GCP_CATEGORIA_ERRO_);
  if (r.categoria === 'medico') {
    if (regTem_(payload, 'medicoId')) r.medicoId = regTexto_(payload.medicoId);
    var medico = regAchar_(ref.medicos, r.medicoId);
    if (!medico) throw new Error('Selecione um médico de Cadastro | Médicos (ou cadastre-o junto).');
    r.nome = medico.nome;
    r.email = medico.email;
    r.userEmail = '';
    // Gênero do médico vive em "🩺 Médicos"; médico sai sempre Dr./Dra., sem titulação.
    r.genero = '';
    r.titulacao = '';
  } else {
    r.medicoId = '';
    if (regTem_(payload, 'userEmail')) r.userEmail = codexNormalizeEmail_(payload.userEmail);
    // Outros profissionais não têm cadastro em outra seção do app: nem login.
    if (r.categoria === 'outros') r.userEmail = '';
    // Vínculo novo exige usuário em Users; o antigo continua válido mesmo que a conta saia de lá (histórico).
    if (r.userEmail && r.userEmail !== (anterior && anterior.userEmail) && !(ref.usuarios || {})[r.userEmail]) throw new Error('Selecione um usuário de Users ou deixe sem login no app.');
    if (regTem_(payload, 'nome')) r.nome = regTexto_(payload.nome, 120, 'O nome');
    if (regTem_(payload, 'email')) r.email = regEmail_(payload.email, 'O e-mail');
    var usuario = r.userEmail ? (ref.usuarios || {})[r.userEmail] : null;
    if (!r.nome && usuario) r.nome = usuario.name || '';
    if (!r.email && r.userEmail) r.email = r.userEmail;
    if (!r.nome) throw new Error('Informe o nome do profissional.');
    if (regTem_(payload, 'genero')) r.genero = regTexto_(payload.genero);
    if (regTem_(payload, 'titulacao')) r.titulacao = regTexto_(payload.titulacao);
    if (r.userEmail) {
      // Com login no app, gênero e titulação vêm de Usuários (edição rápida e múltipla): nada fica duplicado aqui.
      r.genero = '';
      r.titulacao = '';
    } else {
      // Obrigatórios também na edição: o registro antigo completa os dois ao ser salvo.
      r.genero = codexGeneroValido_(r.genero, ' do profissional');
      if (CODEX_TITULACOES_.indexOf(r.titulacao) < 0) throw new Error('Selecione a titulação: ' + CODEX_TITULACOES_.join(', ') + '.');
    }
  }
  if (regTem_(payload, 'emailGcp')) r.emailGcp = regEmail_(payload.emailGcp, 'O e-mail da conta GCP');
  if (regTem_(payload, 'acompanhar')) r.acompanhar = regOpcao_(payload.acompanhar, ['Sim', 'Nao'], 'Informe se o profissional está ativo.');
  if (regTem_(payload, 'cvSituacao')) r.cvSituacao = regOpcao_(payload.cvSituacao, REG_CV_SITUACOES_, 'Selecione a situação do CV assinado.');
  if (regTem_(payload, 'cvData')) r.cvData = regData_(payload.cvData, 'CV assinado em', hoje);
  if (regTem_(payload, 'gcpSituacao')) r.gcpSituacao = regOpcao_(payload.gcpSituacao, REG_GCP_SITUACOES_, 'Selecione a situação do GCP E6(R3).');
  if (regTem_(payload, 'gcpData')) r.gcpData = regData_(payload.gcpData, 'GCP E6(R3) emitido em', hoje);
  if (regTem_(payload, 'observacoes')) r.observacoes = regTexto_(payload.observacoes, 300, 'As observações');
  // Em assinatura, a última data assinada fica (é o apoio da tela); pendente não tem data.
  if (r.cvSituacao === 'pendente') r.cvData = '';
  if (r.cvSituacao === 'data' && !r.cvData) throw new Error('Informe quando o CV foi assinado.');
  if (r.gcpSituacao !== 'data') r.gcpData = '';
  if (r.gcpSituacao === 'data' && !r.gcpData) throw new Error('Informe a data de emissão do certificado GCP E6(R3).');
  return r;
}

// E-mails que identificam o profissional da equipe: o login em Users e o e-mail informado.
function regChavesEquipe_(r) {
  return [r.userEmail, r.email].map(codexNormalizeEmail_).filter(function(e, i, lista) { return e && lista.indexOf(e) === i; });
}

// Médico: um registro por MED-... (inativo inclusive: reativa-se o existente). Equipe e outros: o mesmo e-mail não identifica dois registros.
function regConferirProfissionalUnico_(registros, r) {
  registros.forEach(function(o) {
    if (o.id === r.id || o.categoria !== r.categoria) return;
    if (r.categoria === 'medico' && o.medicoId === r.medicoId) {
      throw new Error(r.nome + ' já tem controle de CV e GCP no Regulatório' + (o.acompanhar === 'Nao' ? ' (inativo): reative o registro existente.' : '.'));
    }
    if (r.categoria !== 'medico') {
      var chaves = regChavesEquipe_(o);
      if (regChavesEquipe_(r).some(function(c) { return chaves.indexOf(c) >= 0; })) throw new Error('O e-mail de ' + r.nome + ' já identifica ' + o.nome + ' em Currículos e GCP.');
    }
  });
}

// ── Médicos criados pelo Regulatório ─────────────────────────

function regEmailsTexto_(texto) {
  return (String(texto || '').match(/[^\s@,;:()<>"']+@[^\s@,;:()<>"']+\.[^\s@,;:()<>"']+/g) || []).map(codexNormalizeEmail_);
}

// Médico já cadastrado com o mesmo e-mail ou o mesmo nome: é ele (repetir a gravação não duplica).
function regMedicoExistente_(medicos, nome, emails) {
  var chave = regNorm_(nome);
  return medicos.filter(function(m) { return regEmailsTexto_(m.email).some(function(e) { return emails.indexOf(e) >= 0; }); })[0] ||
    medicos.filter(function(m) { return chave && regNorm_(m.nome) === chave; })[0] || null;
}

// Valida e prepara um médico novo, com ID MED- único; a gravação fica para regGravarMedicos_, depois de validado tudo.
function regMedicoNovo_(dados, medicos, especialidades, rotulo) {
  dados = dados || {};
  var nome = regTexto_(dados.nome, 120, 'O nome do médico');
  if (!nome) throw new Error('Informe o nome do médico.');
  var especialidade = regTexto_(dados.especialidade);
  if (!especialidade || especialidades.indexOf(especialidade) < 0) throw new Error((rotulo || '') + 'selecione uma especialidade ativa cadastrada no ConfigApp.');
  var ids = medicos.map(function(m) { return m.id; }), carimbo = Date.now();
  while (ids.indexOf('MED-' + carimbo) >= 0) carimbo++;
  // Gênero conferido em salvarRegulatorioProfissional, depois da busca do médico já cadastrado (o aviso de duplicidade vem antes).
  return { id: 'MED-' + carimbo, nome: nome, especialidade: especialidade, cremers: regTexto_(dados.cremers, 40, 'O CREMERS'), email: regEmail_(dados.email, 'O e-mail do médico'), genero: regTexto_(dados.genero), novo: true };
}

// Bloco único em "🩺 Médicos", antes de Regulatorio_Equipe: se a gravação seguinte falhar, a repetição acha o médico e não duplica.
function regGravarMedicos_(ctx, novos) {
  if (!novos.length) return;
  var sh = ctx.ss.getSheetByName(REG_MEDICOS_ABA_);
  if (!sh) throw new Error("Aba '" + REG_MEDICOS_ABA_ + "' não encontrada.");
  var linha = Math.max(2, sh.getLastRow() + 1);
  if (linha + novos.length - 1 > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), linha + novos.length - 1 - sh.getMaxRows());
  // CPF e telefone ficam como texto, igual a salvarDadosMedico.
  sh.getRange(linha, 4, novos.length, 1).setNumberFormat('@');
  sh.getRange(linha, 6, novos.length, 1).setNumberFormat('@');
  codexMedicosGarantirGenero_(sh);
  sh.getRange(linha, 1, novos.length, 8).setValues(novos.map(function(m) { return [m.id, m.nome, m.especialidade, '', m.cremers, '', m.email, m.genero]; }));
  clearCodexRuntimeCaches_(['medicos'], 'references');
  codexWriteAuditChangesBatch_(novos.map(function(m) {
    return { moduleName: REG_MODULO_, action: ctx.acao, recordId: m.id, note: 'Médico criado pelo Regulatório (Currículos e GCP)',
      changes: [['Nome', m.nome], ['Especialidade', m.especialidade], ['CREMERS', m.cremers], ['Email', m.email], ['Gênero', m.genero]].map(function(c) {
        return { field: REG_MEDICOS_ABA_ + ' - ' + c[0], oldValue: '', newValue: c[1] };
      }) };
  }));
}

// ── Gravação ─────────────────────────────────────────────────

// payload.novoMedico: cadastra o médico em "🩺 Médicos" e vincula no mesmo lock (nunca há médico fora do cadastro).
function salvarRegulatorioProfissional(payload) {
  payload = payload || {};
  var id = regId_(payload.id);
  return regEscrever_('salvarRegulatorioProfissional', function(ctx) {
    var equipe = regLer_(ctx.ss, 'equipe');
    var anterior = regAchar_(equipe, id);
    if (anterior && !regTexto_(payload.versao) && anterior.criadoPor === ctx.usuario) return { ok: true, id: id, versao: anterior.versao, message: 'Profissional já registrado.' };
    regConferirVersao_(anterior, payload.versao);
    var medicos = regLerMedicos_(ctx.ss), novo = null;
    var dados = Object.assign({}, payload);
    if (payload.novoMedico && regTexto_(payload.categoria || (anterior && anterior.categoria)) === 'medico') {
      novo = regMedicoNovo_(payload.novoMedico, medicos, getConfigValues_('Médicos', 'Especialidade', []), '');
      var existente = regMedicoExistente_(medicos, novo.nome, regEmailsTexto_(novo.email));
      if (existente) throw new Error(existente.nome + ' já está em Cadastro | Médicos: selecione-o na lista.');
      novo.genero = codexGeneroValido_(novo.genero, ' do médico');
      dados.medicoId = novo.id;
      medicos = medicos.concat(novo);
    }
    var registro = regAplicarProfissional_(regMesclar_(anterior, regProfissionalNovo_(id)), dados, ctx.hoje, { medicos: medicos, usuarios: ctx.usuarios }, anterior);
    regConferirProfissionalUnico_(equipe, registro);
    if (novo) regGravarMedicos_(ctx, [novo]);
    regSalvar_(ctx, 'equipe', registro, anterior);
    return { ok: true, id: id, versao: registro.versao, medicoCriado: !!novo,
      message: registro.nome + (anterior ? ' atualizado.' : ' registrado em Currículos e GCP.') + (novo ? ' Médico cadastrado em Cadastro | Médicos.' : '') };
  });
}
