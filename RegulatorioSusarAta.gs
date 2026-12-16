// Ata de reunião da equipe de pesquisa (IPS - FG 170) do ciclo de SUSAR (Regulatório, 16/12/2026).
// Texto e layout do formulário do setor, preenchidos com os dados do ciclo (SUSARs por mês, último SUSAR, EAGs no centro,
// investigador e participantes), o canal dos SUSARs do cadastro e o último relatório enviado ao CEP até a data da ata.
// O PDF é refeito a cada geração a partir do que está gravado; nada é salvo no Drive. O assinado segue na Rede UCS.

var REG_SUSAR_ATA_MAX_MESES_ = 12;
var REG_SUSAR_ATA_MAX_PARTICIPANTES_ = 12;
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
// Logo da UCS do cabeçalho do FG 170, reduzido a 160 px de largura (o original do Word tem 100 KB).
var REG_SUSAR_ATA_LOGO_ = 'data:image/png;base64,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';

// ── Dados do ciclo ───────────────────────────────────────────

function regSusarAtaMes_(competencia, deslocamento) {
  return regSomarMeses_(competencia + '-01', deslocamento).slice(0, 7);
}

// SUSARs recebidos por mês: meses seguidos que terminam no mês de referência, até 12, cada um com um número inteiro.
// Devolve o JSON gravado; vazio quando nada foi informado.
function regSusarAtaContagens_(valor, competencia) {
  var bruto = typeof valor === 'string' ? (regTexto_(valor) ? regJson_(valor, null) : null) : valor;
  if (bruto == null) return '';
  if (typeof bruto !== 'object' || Array.isArray(bruto)) throw new Error('Informe os SUSARs recebidos em cada mês.');
  var meses = Object.keys(bruto).sort();
  if (!meses.length) return '';
  if (meses.length > REG_SUSAR_ATA_MAX_MESES_) throw new Error('A ata cobre no máximo ' + REG_SUSAR_ATA_MAX_MESES_ + ' meses.');
  var contagens = {};
  meses.forEach(function(mes, i) {
    if (mes !== regSusarAtaMes_(competencia, i - meses.length + 1)) throw new Error('Os meses da contagem devem ser seguidos e terminar no mês de referência (' + regMesAbrev_(competencia) + ').');
    var n = regTexto_(bruto[mes]);
    if (!/^\d{1,4}$/.test(n)) throw new Error('Informe quantos SUSARs chegaram em ' + regMesAbrev_(mes) + ' (número inteiro).');
    contagens[mes] = Number(n);
  });
  return JSON.stringify(contagens);
}

// Um nome por linha, sem linhas vazias.
function regSusarAtaNomes_(valor) {
  var nomes = String(valor == null ? '' : valor).split(/\r\n?|\n/).map(function(nome) { return nome.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
  if (nomes.length > REG_SUSAR_ATA_MAX_PARTICIPANTES_) throw new Error('A ata aceita até ' + REG_SUSAR_ATA_MAX_PARTICIPANTES_ + ' participantes.');
  nomes.forEach(function(nome) { regTexto_(nome, 120, 'Cada participante'); });
  return nomes;
}

// Campos da ata no ciclo. Campo omitido fica como está; a contagem é conferida de novo quando o mês de referência muda.
function regAplicarSusarAta_(ciclo, payload, hoje) {
  if (regTem_(payload, 'ataEm')) ciclo.ataEm = regData_(payload.ataEm, 'Data da ata');
  if (regTem_(payload, 'ultimoSusarEm')) ciclo.ultimoSusarEm = regData_(payload.ultimoSusarEm, 'Último SUSAR recebido em', hoje);
  if (regTem_(payload, 'eagCentro')) {
    var eag = regTexto_(payload.eagCentro);
    if (eag && !/^\d{1,4}$/.test(eag)) throw new Error('Informe o total de EAGs no centro como número inteiro.');
    ciclo.eagCentro = eag ? String(Number(eag)) : '';
  }
  if (regTem_(payload, 'investigador')) ciclo.investigador = regTexto_(payload.investigador, 120, 'O investigador principal');
  if (regTem_(payload, 'participantes')) ciclo.participantes = regSusarAtaNomes_(payload.participantes).join('\n');
  if (regTem_(payload, 'complemento')) ciclo.complemento = regTexto_(payload.complemento, 600, 'O complemento da descrição');
  if (regTem_(payload, 'contagens') || regTem_(payload, 'competencia')) {
    ciclo.contagens = regSusarAtaContagens_(regTem_(payload, 'contagens') ? payload.contagens : ciclo.contagens, ciclo.competencia);
  }
}

function regSusarAtaTotal_(contagens) {
  return Object.keys(contagens).reduce(function(soma, mes) { return soma + Number(contagens[mes] || 0); }, 0);
}

// O que falta gravar para gerar a ata; vazio quando está completa. Mesma lista de regSusarAtaFalta no navegador.
function regSusarAtaFalta_(ciclo) {
  var contagens = regJson_(ciclo.contagens, {});
  var falta = [];
  if (!ciclo.ataEm) falta.push('data da ata');
  if (!Object.keys(contagens).length) falta.push('SUSARs por mês');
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

// Parágrafos da descrição (HTML já escapado), no texto padrão do setor.
function regSusarAtaDescricao_(d) {
  var e = codexEscapeHtml_;
  var ciclo = d.ciclo, contagens = regJson_(ciclo.contagens, {}), pi = regSusarAtaPi_(ciclo.investigador);
  var eag = Number(ciclo.eagCentro || 0), total = regSusarAtaTotal_(contagens);
  var paragrafos = [
    'Reunião sobre <b>Gerenciamento de Relatórios de Segurança (Eventos Adversos)</b>: ' + pi.artigo + ' realiza esta reunião com os sub-investigadores para ' +
      'discussão/revisão dos relatórios de segurança recebidos no período de ' + regSusarAtaPeriodo_(contagens) + '.',
    eag ? 'Houve a ocorrência de ' + e(regSusarAtaQtd_(eag, 'EAG')) + ' no centro até o momento.' : 'Não houve ocorrência de EAGs no centro até o momento.'
  ];
  paragrafos.push(total ? pi.artigo + ' comentou sobre os SUSARs ' + e(regSusarAtaCanal_(d.canal)) + ', até a data de ' + e(regDataExtenso_(ciclo.ultimoSusarEm)) +
    ', os quais estão todos salvos no servidor do IPS para acesso da equipe a qualquer momento, na pasta restrita ao estudo.' : 'Não foram recebidos novos SUSARs no período.');
  if (d.relatorio) {
    paragrafos.push('O relatório ' + e(d.relatorio.tipo) + ' foi gerado pela coordenadora de regulatórios, preenchido pela coordenadora de estudo, revisado e assinado ' +
      pi.por + ' e notificado ao CEP/UCS na data de ' + e(regDataExtenso_(d.relatorio.enviadoEm)) + '.');
  }
  if (ciclo.complemento) paragrafos.push(e(ciclo.complemento));
  return paragrafos;
}

// ── Documento ────────────────────────────────────────────────

// Largura útil da página em pt (A4 de 210 mm menos 20 mm à esquerda e 14 mm à direita, como no modelo).
var REG_SUSAR_ATA_LARGURA_ = 498;

function regSusarAtaFaixa_(titulo) {
  var largura = ((REG_SUSAR_ATA_LARGURA_ - 2) * 4 / 3).toFixed(1), altura = (13 * 4 / 3).toFixed(1);
  return '<tr><td class="faixa" colspan="2"><div class="fundo"><img src="' + REG_SUSAR_ATA_CINZA_ + '" alt="" style="width:' + largura + 'px;height:' + altura + 'px"></div>' +
    '<div class="sobre">' + titulo + '</div></td></tr>';
}

function regSusarAtaTopico_(texto) {
  if (!texto) return '<td></td>';
  return '<td style="width:50%"><table class="item"><tr><td class="cxc"><div class="cx">' + (texto === REG_SUSAR_ATA_TOPICO_MARCADO_ ? 'X' : '&nbsp;') + '</div></td><td class="tx">' + codexEscapeHtml_(texto) + '</td></tr></table></td>';
}

// d: { ciclo, protocolo, canal, relatorio }. logoSrc vazio: sem a imagem (testes).
function regSusarAtaHtml_(d, logoSrc) {
  var e = codexEscapeHtml_, ciclo = d.ciclo;
  var participantes = regSusarAtaNomes_(ciclo.participantes).map(function(nome) {
    return '<tr><td class="nome">' + e(nome) + '</td><td class="ass"></td></tr>';
  }).join('');
  return '<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4;margin:10mm 14mm 12mm 20mm}' +
    'body{font-family:Arial,sans-serif;font-size:8.5pt;color:#000;margin:0;padding:0 0 14mm}table{width:100%;border-collapse:collapse}td{padding:0;vertical-align:middle}' +
    '.topo td{text-align:center}.topo .logo{width:62pt;border:1px solid #000;padding:3pt}.topo .logo img{height:50pt}.topo .esp{width:12pt}' +
    '.caixa{border:1px solid #000;padding:4pt 2pt;font-size:11pt;line-height:1.2}.caixa + .caixa{margin-top:10pt}.topo .id{width:96pt}' +
    '.idt td{border:1px solid #000;font-size:10pt;line-height:1.15;padding:1pt}' +
    '.sec{border:1px solid #000;margin-top:9pt}.sec td{padding:4pt 5pt}.sec .lin{border-top:1px solid #000}' +
    '.faixa{padding:0 !important;font-weight:bold;font-size:8.5pt;text-align:left !important}.fundo{position:relative;height:0}.fundo img{position:absolute;left:0;top:0}.sobre{position:relative;padding:2pt 5pt;line-height:9pt}' +
    '.sem td{padding:0;vertical-align:top}.item td{padding:1.5pt 0;vertical-align:top}.item .cxc{width:9pt;padding-top:2pt}' +
    '.cx{width:7pt;height:7pt;border:1px solid #000;text-align:center;font-size:6.5pt;line-height:7pt;font-weight:bold}.item .tx{padding-left:5pt;font-size:8pt}' +
    '.desc p{margin:0 0 5pt;text-align:justify;line-height:1.55}.desc p:last-child{margin-bottom:0}' +
    '.part td{border-top:1px solid #000;text-align:center}.part .cabec td{font-weight:bold}.part .nome{width:50%;border-right:1px solid #000;font-weight:bold;height:19pt}' +
    '.obs{margin-top:8pt;font-size:8pt}.rodape{position:fixed;left:0;right:0;bottom:0;border-top:1px solid #000;padding-top:3pt;font-size:11pt}</style></head><body>' +
    '<table class="topo"><tr><td class="logo">' + (logoSrc ? '<img src="' + e(logoSrc) + '" alt="UCS">' : '') + '</td><td class="esp"></td>' +
    '<td><div class="caixa"><b>UNIVERSIDADE DE CAXIAS DO SUL</b><br>SISTEMA DE GESTÃO DOS LABORATÓRIOS</div>' +
    '<div class="caixa"><b>FORMULÁRIO GERAL</b><br>ATA DE REUNIÃO DA EQUIPE DE PESQUISA</div></td><td class="esp"></td>' +
    '<td class="id"><table class="idt"><tr><td>Identificação<br>IPS - FG 170</td></tr><tr><td>Revisão<br>00</td></tr><tr><td>Data<br>Maio/2021</td></tr><tr><td>Página<br>01 de 01</td></tr></table></td></tr></table>' +
    '<table class="sec">' + regSusarAtaFaixa_('1. IDENTIFICAÇÃO DO FORMULÁRIO') +
    '<tr><td colspan="2">PROTOCOLO (NOME REDUZIDO): <b>' + e(d.protocolo) + '</b></td></tr>' +
    '<tr><td class="lin">INVESTIGADOR PRINCIPAL: ' + e(ciclo.investigador) + '</td><td class="lin" style="width:30%">DATA: ' + e(regSusarAtaDataCurta_(ciclo.ataEm)) + '</td></tr></table>' +
    '<table class="sec">' + regSusarAtaFaixa_('2. TÓPICOS ABORDADOS') + '<tr><td colspan="2"><table class="sem">' +
    REG_SUSAR_ATA_TOPICOS_.map(function(linha) { return '<tr>' + regSusarAtaTopico_(linha[0]) + regSusarAtaTopico_(linha[1]) + '</tr>'; }).join('') + '</table></td></tr></table>' +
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
  var falta = regSusarAtaFalta_(ciclo);
  if (falta.length) throw new Error('Para gerar a ata, complete: ' + falta.join(', ') + '.');
  // Subestudo sem canal próprio: o do projeto principal.
  var ficha = regAchar_(fichas, ciclo.projetoId) || {}, principal = projeto.principalId ? regAchar_(fichas, projeto.principalId) || {} : {};
  var dados = { ciclo: ciclo, protocolo: regSusarAtaProtocolo_(projeto, projetos), canal: ficha.susarCanal || principal.susarCanal || '',
    relatorio: regSusarAtaRelatorio_(regLer_(ss, 'relatorios'), ciclo) };
  var blob = HtmlService.createHtmlOutput(regSusarAtaHtml_(dados, REG_SUSAR_ATA_LOGO_)).getBlob().getAs(MimeType.PDF);
  return { ok: true, fileName: regSusarAtaArquivo_(projeto, ciclo), mimeType: 'application/pdf', base64: Utilities.base64Encode(blob.getBytes()) };
}
