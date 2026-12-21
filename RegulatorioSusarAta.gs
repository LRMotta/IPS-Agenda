// Ata de reunião da equipe de pesquisa (IPS - FG 170) do ciclo de SUSAR (Regulatório, 16/12/2026).
// Texto e layout do formulário do setor, preenchidos com os dados do ciclo (SUSARs por mês ou relatórios do patrocinador, conforme
// o formato do projeto, 17/12/2026; último SUSAR, EAGs no centro,
// investigador e participantes), o canal dos SUSARs do cadastro e o último relatório enviado ao CEP até a data da ata.
// O PDF é refeito a cada geração a partir do que está gravado; nada é salvo no Drive. O assinado segue na Rede UCS.

var REG_SUSAR_ATA_MAX_MESES_ = 12;
var REG_SUSAR_ATA_MAX_PARTICIPANTES_ = 12;
var REG_SUSAR_ATA_MAX_RELATORIOS_ = 12;
var REG_SUSAR_ATA_MESES_ = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
var REG_SUSAR_ATA_MESES_ABREV_ = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
// Tópicos do formulário, em duas colunas, na ordem do modelo. A ata de SUSAR marca sempre o de eventos adversos.
var REG_SUSAR_ATA_TOPICOS_ = [
  ['TRIAGEM E RECRUTAMENTO DE PARTICIPANTES DE PESQUISA', 'ACOMPANHAMENTO DE RELATÓRIOS DE MONITORIA'],
  ['CONSENTIMENTO DE PARTICIPANTES DE PESQUISA', 'ASSUNTOS REGULATÓRIOS'],
  ['EVENTOS ADVERSOS (EAs) E EVENTOS ADVERSOS GRAVES (EAGs)', 'DOCUMENTOS-FONTE'],
  ['DESVIOS E VIOLAÇÕES DO PROTOCOLO', 'OCORRÊNCIA DE PROBLEMAS'],
  ['EMENDAS DO PROTOCOLO', 'OUTRO ASSUNTOS (DESCREVER):'],
  ['OBTENÇÃO DE DADOS PARA PREENCHIMENTO DE FORMULÁRIOS', '']
];
var REG_SUSAR_ATA_TOPICO_MARCADO_ = 'EVENTOS ADVERSOS (EAs) E EVENTOS ADVERSOS GRAVES (EAGs)';
// Faixas cinza (#bfbfbf do modelo) como GIF de 1 pixel esticado: o conversor do HtmlService não imprime background-color.
var REG_SUSAR_ATA_CINZA_ = 'data:image/gif;base64,R0lGODlhAQABAIAAAL+/vwAAACwAAAAAAQABAAACAkQBADs=';
// Logo da UCS do cabeçalho do FG 170, reduzido a 160 px de largura (o original do Word tem 100 KB), com o fundo transparente do original:
// fundo branco cobriria as bordas da caixa, porque a imagem ocupa a célula inteira, como no Word.
var REG_SUSAR_ATA_LOGO_ = 'data:image/png;base64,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';

// ── Dados do ciclo ───────────────────────────────────────────

function regSusarAtaMes_(competencia, deslocamento) {
  return regSomarMeses_(competencia + '-01', deslocamento).slice(0, 7);
}

// Período coberto pela ata (17/12/2026): De e Até (aaaa-mm), gravados no ciclo. O mês do ciclo é o da ata, como na planilha
// de controle do setor, e o intervalo entre atas varia (atraso, mudança de fase): o período não é deduzido do mês nem da periodicidade.
function regSusarAtaMesPeriodo_(valor, rotulo) {
  var texto = regTexto_(valor);
  if (texto && !/^\d{4}-(0[1-9]|1[0-2])$/.test(texto)) throw new Error('Informe o mês "' + rotulo + '" do período coberto (mês e ano).');
  return texto;
}

// Meses de De a Até, inclusive.
function regSusarAtaMesesPeriodo_(de, ate) {
  var meses = [];
  for (var mes = de; mes <= ate && meses.length <= REG_SUSAR_ATA_MAX_MESES_; mes = regSusarAtaMes_(mes, 1)) meses.push(mes);
  return meses;
}

function regSusarAtaConferirPeriodo_(ciclo) {
  var de = ciclo.periodoDe, ate = ciclo.periodoAte;
  if (!de && !ate) return;
  if (!de || !ate) throw new Error('Informe o período coberto pela ata: De e Até.');
  if (de > ate) throw new Error('O período coberto começa depois de terminar (' + regMesAbrev_(de) + ' a ' + regMesAbrev_(ate) + ').');
  if (regSusarAtaMesesPeriodo_(de, ate).length > REG_SUSAR_ATA_MAX_MESES_) throw new Error('A ata cobre no máximo ' + REG_SUSAR_ATA_MAX_MESES_ + ' meses.');
  if (ate > ciclo.competencia) throw new Error('O período coberto termina depois do mês do ciclo (' + regMesAbrev_(ciclo.competencia) + ').');
}

// Objeto aaaa-mm → quantidade, do payload ou do JSON gravado; null quando nada foi informado.
function regSusarAtaContagensBrutas_(valor) {
  var bruto = typeof valor === 'string' ? (regTexto_(valor) ? regJson_(valor, null) : null) : valor;
  if (bruto == null) return null;
  if (typeof bruto !== 'object' || Array.isArray(bruto)) throw new Error('Informe os SUSARs recebidos em cada mês.');
  return Object.keys(bruto).length ? bruto : null;
}

// SUSARs recebidos por mês: exatamente os meses do período coberto, cada um com um número inteiro.
// Devolve o JSON gravado; vazio quando nada foi informado.
function regSusarAtaContagens_(bruto, de, ate) {
  if (!bruto) return '';
  var meses = Object.keys(bruto).sort();
  if (meses.length > REG_SUSAR_ATA_MAX_MESES_) throw new Error('A ata cobre no máximo ' + REG_SUSAR_ATA_MAX_MESES_ + ' meses.');
  if (meses.join() !== regSusarAtaMesesPeriodo_(de, ate).join()) {
    throw new Error('Os meses da contagem devem ser os do período coberto (' + regMesAbrev_(de) + ' a ' + regMesAbrev_(ate) + ').');
  }
  var contagens = {};
  meses.forEach(function(mes) {
    var n = regTexto_(bruto[mes]);
    if (!/^\d{1,4}$/.test(n)) throw new Error('Informe quantos SUSARs chegaram em ' + regMesAbrev_(mes) + ' (número inteiro).');
    contagens[mes] = Number(n);
  });
  return JSON.stringify(contagens);
}

// Relatórios de segurança enviados pelo patrocinador, como o nome do arquivo, um por linha, na ordem da ata.
function regSusarAtaRelatorios_(valor) {
  var nomes = String(valor == null ? '' : valor).split(/\r\n?|\n/).map(function(nome) { return nome.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
  if (nomes.length > REG_SUSAR_ATA_MAX_RELATORIOS_) throw new Error('A ata aceita até ' + REG_SUSAR_ATA_MAX_RELATORIOS_ + ' relatórios do patrocinador.');
  nomes.forEach(function(nome) { regTexto_(nome, 200, 'Cada relatório do patrocinador'); });
  return nomes;
}

// Formato da ata do projeto; subestudo sem formato próprio segue o principal. '' = SUSARs por mês.
function regSusarAtaFormato_(ficha, principal) {
  return (ficha && ficha.susarFormato) || (principal && principal.susarFormato) || '';
}

// Um nome por linha, sem linhas vazias.
function regSusarAtaNomes_(valor) {
  var nomes = String(valor == null ? '' : valor).split(/\r\n?|\n/).map(function(nome) { return nome.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
  if (nomes.length > REG_SUSAR_ATA_MAX_PARTICIPANTES_) throw new Error('A ata aceita até ' + REG_SUSAR_ATA_MAX_PARTICIPANTES_ + ' participantes.');
  nomes.forEach(function(nome) { regTexto_(nome, 120, 'Cada participante'); });
  return nomes;
}

// Tratamento pelo gênero de "🩺 Médicos", como no termo de sigilo.
function regSusarAtaTitulo_(genero) { return genero === 'Feminino' ? 'Dra.' : (genero === 'Masculino' ? 'Dr.' : 'Dr(a).'); }

function regSusarAtaSemTitulo_(nome) { return String(nome || '').replace(/^(?:(?:dr|dra|dr\(a\)|prof|profa)\.?\s+)+/i, '').trim(); }

// Quem assina vem de Cadastros | Médicos (16/12/2026): nome novo precisa existir lá e é gravado com a grafia do cadastro.
// Comparação e gravação sem o tratamento que o cadastro tenha no nome ("Dra. Ana" vira "Ana" na lista; a ata põe "Dra." pelo gênero).
// Nome que já estava gravado no ciclo passa como está (médico renomeado ou excluído depois não trava a edição).
// medicos: função que lê "🩺 Médicos" só quando há nome novo.
function regSusarAtaMedico_(nome, medicos, rotulo) {
  var chave = regNorm_(regSusarAtaSemTitulo_(nome));
  var medico = chave ? medicos().filter(function(m) { return regNorm_(regSusarAtaSemTitulo_(m.nome)) === chave; })[0] : null;
  if (!medico) throw new Error(rotulo + ' "' + nome + '" não está em Cadastros | Médicos. Escolha da lista.');
  return medico;
}

function regAplicarSusarPessoas_(ciclo, payload, anterior, medicos) {
  if (regTem_(payload, 'investigador')) {
    var investigador = regTexto_(payload.investigador, 120, 'O investigador principal');
    if (investigador && investigador !== (anterior ? anterior.investigador : '')) {
      var m = regSusarAtaMedico_(investigador, medicos, 'O investigador principal');
      investigador = regSusarAtaTitulo_(m.genero) + ' ' + regSusarAtaSemTitulo_(m.nome);
    }
    ciclo.investigador = investigador;
  }
  if (regTem_(payload, 'participantes')) {
    var antes = regSusarAtaNomes_(anterior ? anterior.participantes : ''), vistos = {};
    ciclo.participantes = regSusarAtaNomes_(payload.participantes).map(function(nome) {
      return antes.indexOf(nome) >= 0 ? nome : regSusarAtaSemTitulo_(regSusarAtaMedico_(nome, medicos, 'O participante').nome);
    }).filter(function(nome) {
      var chave = regNorm_(nome);
      if (vistos[chave]) return false;
      vistos[chave] = true;
      return true;
    }).join('\n');
  }
}

// Campos da ata no ciclo. Campo omitido fica como está; período e contagem são conferidos de novo quando um deles ou o mês muda.
// Contagem gravada antes do período (16/12) define o período pelos próprios meses.
function regAplicarSusarAta_(ciclo, payload, hoje) {
  if (regTem_(payload, 'periodoDe')) ciclo.periodoDe = regSusarAtaMesPeriodo_(payload.periodoDe, 'De');
  if (regTem_(payload, 'periodoAte')) ciclo.periodoAte = regSusarAtaMesPeriodo_(payload.periodoAte, 'Até');
  if (['periodoDe', 'periodoAte', 'contagens', 'competencia'].some(function(campo) { return regTem_(payload, campo); })) {
    var bruto = regSusarAtaContagensBrutas_(regTem_(payload, 'contagens') ? payload.contagens : ciclo.contagens);
    if (bruto && !ciclo.periodoDe && !ciclo.periodoAte) {
      var meses = Object.keys(bruto).sort();
      ciclo.periodoDe = meses[0];
      ciclo.periodoAte = meses[meses.length - 1];
    }
    regSusarAtaConferirPeriodo_(ciclo);
    ciclo.contagens = regSusarAtaContagens_(bruto, ciclo.periodoDe, ciclo.periodoAte);
  }
  if (regTem_(payload, 'relatoriosPatrocinador')) ciclo.relatoriosPatrocinador = regSusarAtaRelatorios_(payload.relatoriosPatrocinador).join('\n');
  if (regTem_(payload, 'ataEm')) ciclo.ataEm = regData_(payload.ataEm, 'Data da ata');
  if (regTem_(payload, 'ultimoSusarEm')) ciclo.ultimoSusarEm = regData_(payload.ultimoSusarEm, 'Último SUSAR recebido em', hoje);
  if (regTem_(payload, 'eagCentro')) {
    var eag = regTexto_(payload.eagCentro);
    if (eag && !/^\d{1,4}$/.test(eag)) throw new Error('Informe o total de EAGs no centro como número inteiro.');
    ciclo.eagCentro = eag ? String(Number(eag)) : '';
  }
  if (regTem_(payload, 'complemento')) ciclo.complemento = regTexto_(payload.complemento, 600, 'O complemento da descrição');
}

function regSusarAtaTotal_(contagens) {
  return Object.keys(contagens).reduce(function(soma, mes) { return soma + Number(contagens[mes] || 0); }, 0);
}

// O que falta gravar para gerar a ata; vazio quando está completa. Mesma lista de regSusarAtaFalta no navegador.
// formato 'relatorios': lista de relatórios no lugar da contagem; a data do último SUSAR é opcional (sem ela, a frase sai).
function regSusarAtaFalta_(ciclo, formato) {
  var contagens = regJson_(ciclo.contagens, {});
  var falta = [];
  if (!ciclo.ataEm) falta.push('data da ata');
  if (formato === 'relatorios') {
    if (!regSusarAtaRelatorios_(ciclo.relatoriosPatrocinador).length) falta.push('relatórios do patrocinador');
  } else if (!Object.keys(contagens).length) falta.push('SUSARs por mês');
  else if (regSusarAtaTotal_(contagens) > 0 && !ciclo.ultimoSusarEm) falta.push('data do último SUSAR');
  if (ciclo.eagCentro === '') falta.push('EAGs no centro');
  if (!ciclo.investigador) falta.push('investigador principal');
  if (!regSusarAtaNomes_(ciclo.participantes).length) falta.push('participantes');
  return falta;
}

// Último relatório enviado ao CEP até a data da ata: a ata não cita envio posterior a ela.
function regSusarAtaRelatorio_(relatorios, ciclo) {
  return relatorios.filter(function(r) { return r.projetoId === ciclo.projetoId && r.situacao === 'enviado' && r.enviadoEm && r.enviadoEm <= ciclo.ataEm; })
    .sort(function(a, b) { return a.enviadoEm === b.enviadoEm ? (a.criadoEm < b.criadoEm ? 1 : -1) : (a.enviadoEm < b.enviadoEm ? 1 : -1); })[0] || null;
}

// "AG348-C-017 (ENERGIZE)". Subestudo: o do principal, seguido do subestudo.
function regSusarAtaProtocolo_(projeto, projetos) {
  function rotulo(p) { return p.codigo && p.nome && regNorm_(p.codigo) !== regNorm_(p.nome) ? p.codigo + ' (' + p.nome + ')' : (p.nome || p.codigo); }
  var principal = projeto.principalId ? regAchar_(projetos, projeto.principalId) : null;
  return principal ? rotulo(principal) + ' – ' + projeto.codigo : rotulo(projeto);
}

// ── Texto ────────────────────────────────────────────────────

function regSusarAtaDataCurta_(iso) {
  return iso.slice(8, 10) + '/' + REG_SUSAR_ATA_MESES_ABREV_[Number(iso.slice(5, 7)) - 1] + '/' + iso.slice(0, 4);
}

function regSusarAtaLista_(itens) {
  return itens.length > 1 ? itens.slice(0, -1).join(', ') + ' e ' + itens[itens.length - 1] : itens.join('');
}

function regSusarAtaQtd_(n, singular) { return n + ' ' + singular + (n === 1 ? '' : 's'); }

// "Julho (4 SUSARs), Agosto (2 SUSARs) e Setembro (8 SUSARs) do ano de 2026". Período que atravessa o ano: o ano em cada mês.
function regSusarAtaPeriodo_(contagens) {
  var e = codexEscapeHtml_;
  var meses = Object.keys(contagens).sort();
  var anos = meses.map(function(m) { return m.slice(0, 4); }).filter(function(a, i, todos) { return todos.indexOf(a) === i; });
  var itens = meses.map(function(m) {
    return REG_SUSAR_ATA_MESES_[Number(m.slice(5, 7)) - 1] + (anos.length > 1 ? ' de ' + m.slice(0, 4) : '') + ' (<b>' + e(regSusarAtaQtd_(Number(contagens[m]), 'SUSAR')) + '</b>)';
  });
  return regSusarAtaLista_(itens) + (anos.length === 1 ? ' do ano de ' + anos[0] : '');
}

// O PI ou a PI: pelo tratamento escrito no nome ("Dra." é feminino).
function regSusarAtaPi_(investigador) {
  var feminino = /^dra\b/i.test(regTexto_(investigador));
  return { artigo: feminino ? 'A PI' : 'O PI', por: feminino ? 'pela PI' : 'pelo PI' };
}

function regSusarAtaCanal_(canal) {
  canal = regTexto_(canal);
  if (!canal) return 'recebidos';
  return /e-?mail/i.test(canal) ? 'encaminhados por e-mail' : 'disponíveis na plataforma ' + canal;
}

// Parágrafos da descrição (HTML já escapado), no texto padrão do setor. Por relatórios do patrocinador (ata do CROSSING):
// os nomes dos arquivos entre parênteses no lugar do período, e a frase do último SUSAR só quando a data foi informada.
function regSusarAtaDescricao_(d) {
  var e = codexEscapeHtml_;
  var ciclo = d.ciclo, contagens = regJson_(ciclo.contagens, {}), pi = regSusarAtaPi_(ciclo.investigador);
  var eag = Number(ciclo.eagCentro || 0), total = regSusarAtaTotal_(contagens), porRelatorio = d.formato === 'relatorios';
  var recebidos = porRelatorio ? '(' + e(regSusarAtaRelatorios_(ciclo.relatoriosPatrocinador).join('; ')) + ')' : 'no período de ' + regSusarAtaPeriodo_(contagens);
  var paragrafos = [
    'Reunião sobre <b>Gerenciamento de Relatórios de Segurança (Eventos Adversos)</b>: ' + pi.artigo + ' realiza esta reunião com os sub-investigadores para ' +
      'discussão/revisão dos relatórios de segurança recebidos ' + recebidos + '.',
    eag ? 'Houve a ocorrência de ' + e(regSusarAtaQtd_(eag, 'EAG')) + ' no centro até o momento.' : 'Não houve ocorrência de EAGs no centro até o momento.'
  ];
  var comentou = pi.artigo + ' comentou sobre os SUSARs ' + e(regSusarAtaCanal_(d.canal)) + ', até a data de ' + e(regDataExtenso_(ciclo.ultimoSusarEm)) +
    ', os quais estão todos salvos no servidor do IPS para acesso da equipe a qualquer momento, na pasta restrita ao estudo.';
  if (porRelatorio) { if (ciclo.ultimoSusarEm) paragrafos.push(comentou); } else paragrafos.push(total ? comentou : 'Não foram recebidos novos SUSARs no período.');
  if (d.relatorio) {
    paragrafos.push('O relatório ' + e(d.relatorio.tipo) + ' foi gerado pela coordenadora de regulatórios, preenchido pela coordenadora de estudo, revisado e assinado ' +
      pi.por + ' e notificado ao CEP/UCS na data de ' + e(regDataExtenso_(d.relatorio.enviadoEm)) + '.');
  }
  if (ciclo.complemento) paragrafos.push(e(ciclo.complemento));
  return paragrafos;
}

// ── Documento ────────────────────────────────────────────────

// Faixa cinza do título da seção, fechada por uma linha embaixo como no modelo. O GIF ocupa 100% da célula (não uma largura
// fixa em px): com largura fixa, o cinza parava antes da borda direita quando a escala do conversor mudava.
function regSusarAtaFaixa_(titulo) {
  return '<tr><td class="faixa" colspan="2"><div class="fundo"><img src="' + REG_SUSAR_ATA_CINZA_ + '" alt=""></div><div class="sobre">' + titulo + '</div></td></tr>';
}

// Caixa de seleção pequena e fina, na linha do texto, como o ☐/☒ do modelo (o glifo depende de fonte que o conversor pode não ter).
// Coluna da esquerda mais larga: os tópicos dela são os longos, e o Arial é mais largo que o Calibri do Word.
function regSusarAtaTopico_(texto, esquerda) {
  if (!texto) return '<td></td>';
  return '<td style="width:' + (esquerda ? '56%' : '44%') + '"><table class="item"><tr><td class="cxc"><div class="cx">' + (texto === REG_SUSAR_ATA_TOPICO_MARCADO_ ? 'X' : '&nbsp;') + '</div></td><td class="tx">' + codexEscapeHtml_(texto) + '</td></tr></table></td>';
}

// Cabeçalho do Word do FG 170 (header1.xml), reproduzido célula a célula: tabela de 5 colunas (logo, espaço, título, espaço,
// identificação) e 8 linhas de Arial 11. O logo ocupa as 4 primeiras; a caixa "FORMULÁRIO GERAL" começa na margem, embaixo dele;
// a coluna da direita tem 4 pares rótulo/valor colados. Larguras em % das do Word (763, 241, 6308, 276, 2505 twips).
// O FG 181 (RegulatorioTreinamentoFg181.gs) usa o mesmo cabeçalho. form: { codigo, data, titulo: [linha 1, linha 2], pagina }.
var REG_FORMULARIO_TOPO_CSS_ =
    '.topo{table-layout:fixed;margin-bottom:12.65pt}.topo td{height:12.65pt;line-height:12.65pt;font-size:11pt;text-align:center;white-space:nowrap}' +
    '.topo tr:first-child td{height:13.15pt}.topo .logo{vertical-align:top;line-height:normal;padding-top:9pt}.topo .logo img{width:38pt;height:36pt}' +
    '.topo .t{border-top:1px solid #000}.topo .l{border-left:1px solid #000}.topo .r{border-right:1px solid #000}.topo .b{border-bottom:1px solid #000}';

function regFormularioCabecalho_(logoHtml, form) {
  var c = function(classes, html, extra) { return '<td' + (classes ? ' class="' + classes + '"' : '') + (extra || '') + '>' + (html || '&nbsp;') + '</td>'; };
  var linhas = [
    c('logo t l r b', logoHtml, ' rowspan="4"') + c('l') + c('t l') + c('l') + c('t l r', 'Identificação'),
    c('l') + c('l', '<b>UNIVERSIDADE DE CAXIAS DO SUL</b>') + c('l') + c('l r', form.codigo),
    c('l') + c('l', 'SISTEMA DE GESTÃO DOS LABORATÓRIOS') + c('l') + c('t l r', 'Revisão'),
    c('l') + c('l b') + c('l') + c('l r b', '00'),
    c('', '', ' colspan="3"') + c('') + c('l r', 'Data'),
    c('t l', '<b>FORMULÁRIO GERAL</b>', ' colspan="3"') + c('l') + c('l r b', form.data),
    c('l', form.titulo[0], ' colspan="3"') + c('l') + c('l r', 'Página'),
    c('l b', form.titulo[1], ' colspan="3"') + c('l') + c('l r b', form.pagina)
  ];
  return '<table class="topo"><colgroup><col style="width:7.56%"><col style="width:2.39%"><col style="width:62.5%"><col style="width:2.73%"><col style="width:24.82%"></colgroup>' +
    linhas.map(function(l) { return '<tr>' + l + '</tr>'; }).join('') + '</table>';
}

// d: { ciclo, formato, protocolo, canal, relatorio }. logoSrc vazio: sem a imagem (testes).
function regSusarAtaHtml_(d, logoSrc) {
  var e = codexEscapeHtml_, ciclo = d.ciclo;
  var participantes = regSusarAtaNomes_(ciclo.participantes).map(function(nome) {
    return '<tr><td class="nome">' + e(nome) + '</td><td class="ass"></td></tr>';
  }).join('');
  return '<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4;margin:10mm 14mm 12mm 20mm}' +
    'body{font-family:Arial,sans-serif;font-size:8.5pt;color:#000;margin:0;padding:0 0 14mm}table{width:100%;border-collapse:collapse}td{padding:0;vertical-align:middle}' +
    REG_FORMULARIO_TOPO_CSS_ +
    '.sec{border:1px solid #000;margin-top:9pt}.sec td{padding:5pt 4pt}.sec .lin{border-top:1px solid #000}.rot{font-size:7pt}.val{font-size:9pt}' +
    '.sec td.faixa{padding:0;height:12pt;border-bottom:1px solid #000;font-weight:bold;font-size:8pt;text-align:left}' +
    '.fundo{position:relative;height:0}.fundo img{position:absolute;left:0;top:0;width:100%;height:12pt}.sobre{position:relative;padding:0 4pt;line-height:12pt}' +
    '.sem td{padding:0;vertical-align:top}.sec .item td{padding:2.5pt 0;vertical-align:top}.sec .item td.cxc{width:10pt;padding-top:3.6pt}' +
    '.cx{width:5.5pt;height:5.5pt;border:0.75pt solid #000;text-align:center;font-size:5pt;line-height:5.5pt}.sec .item td.tx{padding-left:3pt;font-size:7pt}' +
    '.desc{font-size:8pt}.desc p{margin:0 0 5pt;text-align:justify;line-height:1.55}.desc p:last-child{margin-bottom:0}' +
    '.part td{border-top:1px solid #000;text-align:center;font-size:7.5pt}.part .cabec td{font-weight:bold;padding:3pt 4pt}.part .nome{width:60%;border-right:1px solid #000;font-weight:bold;height:18pt}' +
    '.obs{margin-top:8pt;font-size:8pt}.rodape{position:fixed;left:0;right:0;bottom:0;border-top:1px solid #000;padding-top:3pt;font-size:11pt}</style></head><body>' +
    regFormularioCabecalho_(logoSrc ? '<img src="' + e(logoSrc) + '" alt="UCS">' : '',
      { codigo: 'IPS - FG 170', data: 'Maio/2021', titulo: ['ATA DE REUNIÃO DA EQUIPE DE PESQUISA', ''], pagina: '01 de 01' }) +
    '<table class="sec">' + regSusarAtaFaixa_('1. IDENTIFICAÇÃO DO FORMULÁRIO') +
    '<tr><td colspan="2"><span class="rot">PROTOCOLO (NOME REDUZIDO):</span> <b class="val">' + e(d.protocolo) + '</b></td></tr>' +
    '<tr><td class="lin"><span class="rot">INVESTIGADOR PRINCIPAL:</span> <span class="val">' + e(ciclo.investigador) + '</span></td>' +
    '<td class="lin rot" style="width:35%">DATA: ' + e(regSusarAtaDataCurta_(ciclo.ataEm)) + '</td></tr></table>' +
    '<table class="sec">' + regSusarAtaFaixa_('2. TÓPICOS ABORDADOS') + '<tr><td colspan="2"><table class="sem">' +
    REG_SUSAR_ATA_TOPICOS_.map(function(linha) { return '<tr>' + regSusarAtaTopico_(linha[0], true) + regSusarAtaTopico_(linha[1], false) + '</tr>'; }).join('') + '</table></td></tr></table>' +
    '<table class="sec">' + regSusarAtaFaixa_('3. DESCRIÇÃO') + '<tr><td colspan="2" class="desc">' +
    regSusarAtaDescricao_(d).map(function(p) { return '<p>' + p + '</p>'; }).join('') + '</td></tr></table>' +
    '<table class="sec part">' + regSusarAtaFaixa_('4. RELAÇÃO DE PARTICIPANTES') + '<tr class="cabec"><td class="nome" style="height:auto">NOME</td><td>ASSINATURA</td></tr>' + participantes + '</table>' +
    '<p class="obs"><b>OBSERVAÇÃO:</b> EM CASO DE NECESSIDADE, UTILIZAR CÓPIAS ADICIONAIS DESTE FORMULÁRIO.</p>' +
    '<div class="rodape">SISTEMA DE GESTÃO DOS LABORATÓRIOS</div></body></html>';
}

// "IPS - FG 170 - TALISMAN_Dez26.pdf", como os arquivos do setor: mês e ano da ata.
function regSusarAtaArquivo_(projeto, ciclo) {
  var nome = String(projeto.nome || projeto.codigo || 'estudo').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w ().-]+/g, '_').trim();
  return 'IPS - FG 170 - ' + nome + '_' + REG_SUSAR_ATA_MESES_ABREV_[Number(ciclo.ataEm.slice(5, 7)) - 1] + ciclo.ataEm.slice(2, 4) + '.pdf';
}

// O documento sai do que está gravado: o navegador salva antes de pedir.
function gerarRegulatorioSusarAta(id) {
  regAcesso_();
  var ss = getCodexSpreadsheet_();
  var ciclo = regAchar_(regLer_(ss, 'susars'), regTexto_(id));
  if (!ciclo || ciclo.situacao === 'excluido') throw new Error('Este ciclo de SUSAR não existe mais. Atualize a lista.');
  var fichas = regLer_(ss, 'estudos');
  var projetos = regComSubestudos_(regProjetos_(), fichas);
  var projeto = regAchar_(projetos, ciclo.projetoId);
  if (!projeto) throw new Error('O projeto deste ciclo não está mais no Cadastro de Projetos.');
  // Subestudo sem canal ou formato próprio: os do projeto principal.
  var ficha = regAchar_(fichas, ciclo.projetoId) || {}, principal = projeto.principalId ? regAchar_(fichas, projeto.principalId) || {} : {};
  var formato = regSusarAtaFormato_(ficha, principal);
  var falta = regSusarAtaFalta_(ciclo, formato);
  if (falta.length) throw new Error('Para gerar a ata, complete: ' + falta.join(', ') + '.');
  var dados = { ciclo: ciclo, formato: formato, protocolo: regSusarAtaProtocolo_(projeto, projetos), canal: ficha.susarCanal || principal.susarCanal || '',
    relatorio: regSusarAtaRelatorio_(regLer_(ss, 'relatorios'), ciclo) };
  var blob = HtmlService.createHtmlOutput(regSusarAtaHtml_(dados, REG_SUSAR_ATA_LOGO_)).getBlob().getAs(MimeType.PDF);
  return { ok: true, fileName: regSusarAtaArquivo_(projeto, ciclo), mimeType: 'application/pdf', base64: Utilities.base64Encode(blob.getBytes()) };
}
