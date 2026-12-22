// IPS - FG 181, Treinamento Específico de Protocolo de Pesquisa Clínica (revisão 00, Dezembro/2024), em PDF para imprimir,
// assinar e datar à mão. Refeito a cada geração a partir do que está gravado (RegulatorioTreinamentos.gs); nada é salvo no Drive.
// Cabeçalho, logo e faixa cinza são os do FG 170 (RegulatorioSusarAta.gs). O modelo em Word tem 10 linhas por página; aqui são
// no máximo 12, mais baixas, e a lista maior continua em outra página com o cabeçalho e os detalhes repetidos.
// Só saem as linhas de quem está na lista: linha vazia em lista assinada permitiria incluir alguém depois (22/12/2026).
// A data do participante nunca sai impressa, mesmo gravada: cada um escreve a sua ao assinar (22/12/2026).

var REG_FG181_LINHAS_ = 12;

// Divide em páginas de até 12, sem completar a última com linhas vazias.
function regFg181Paginas_(participantes) {
  var paginas = [];
  for (var i = 0; i < participantes.length; i += REG_FG181_LINHAS_) paginas.push(participantes.slice(i, i + REG_FG181_LINHAS_));
  return paginas;
}

// Caixa em CSS, com X de texto, como no FG 170: o glifo ☒ depende de fonte que o conversor pode não ter.
function regFg181Caixa_(marcada) {
  return '<span class="cx">' + (marcada ? 'X' : '&nbsp;') + '</span> ';
}

// Texto comprido (complemento longo) sai menor, para a seção 1 não empurrar a página.
function regFg181Valor_(texto, limite) {
  texto = String(texto || '');
  return '<td class="val' + (texto.length > limite ? ' longo' : '') + '">' + codexEscapeHtml_(texto) + '</td>';
}

// t: treinamento; participantes: só os obrigatórios. logoSrc vazio: sem a imagem (testes).
function regFg181Html_(t, participantes, logoSrc) {
  var e = codexEscapeHtml_, semInstrutor = t.instrutorNa === 'Sim';
  var paginas = regFg181Paginas_(participantes);
  var logo = logoSrc ? '<img src="' + e(logoSrc) + '" alt="UCS">' : '';
  var detalhes = '<table class="sec det"><colgroup><col style="width:25%"><col style="width:32.5%"><col style="width:17.5%"><col style="width:25%"></colgroup>' + regFg181Faixa_('1. DETALHES DO TREINAMENTO', 4) +
    '<tr><td class="rot">NOME DO TREINAMENTO / DETALHES DO DOCUMENTO<br>(Incluir número da versão e data)</td>' + regFg181Valor_(regTreinoTexto_(t), 110) +
    '<td class="rot">IDENTIFICAÇÃO DO PROTOCOLO DE PESQUISA CLÍNICA:</td>' + regFg181Valor_(t.protocoloTexto, 80) + '</tr>' +
    '<tr><td class="rot lin">MÉTODO DE TREINAMENTO:</td>' + regFg181Valor_(regTreinoMetodo_(t), 110).replace('class="', 'class="lin ') +
    '<td class="rot lin">NÚMERO DO CENTRO NO PROTOCOLO DE PESQUISA CLÍNICA:</td>' + regFg181Valor_(t.centroNumero, 80).replace('class="', 'class="lin ') + '</tr></table>';
  var instrutor = '<table class="sec ins"><colgroup><col style="width:75%"><col style="width:25%"></colgroup>' + regFg181Faixa_('3. INSTRUTOR', 2) +
    '<tr><td>' + regFg181Caixa_(!semInstrutor) + 'NOME: ' + (semInstrutor ? '' : '<span class="nomeins">' + e(t.instrutorNome) + '</span>') + '</td><td>DATA: ' + (semInstrutor ? '' : e(regDataBr_(t.instrutorData))) + '</td></tr>' +
    '<tr><td class="lin" colspan="2">' + regFg181Caixa_(semInstrutor) + 'NÃO APLICÁVEL</td></tr></table>';
  var corpo = paginas.map(function(linhas, i) {
    return '<div class="pagina' + (i ? ' outra' : '') + '">' +
      regFormularioCabecalho_(logo, { codigo: 'IPS - FG 181', data: 'Dezembro/2024', titulo: ['TREINAMENTO ESPECÍFICO DE PROTOCOLO', 'DE PESQUISA CLÍNICA'], pagina: (i + 1) + ' de ' + paginas.length }) +
      detalhes +
      '<table class="sec part"><colgroup><col style="width:32%"><col style="width:25%"><col style="width:18%"><col style="width:25%"></colgroup>' + regFg181Faixa_('2. LISTA DE PARTICIPANTES', 4) +
      '<tr class="cabec"><td>NOME</td><td>FUNÇÃO NO ESTUDO</td><td>DATA DO TREINAMENTO</td><td>ASSINATURA</td></tr>' +
      linhas.map(function(p) {
        return '<tr class="pessoa"><td>' + e(p.nome) + '</td><td>' + e(regTreinoFuncaoTexto_(p.funcao)) + '</td><td></td><td></td></tr>';
      }).join('') + '</table>' + instrutor + '<div class="rodape">SISTEMA DE GESTÃO DOS LABORATÓRIOS</div></div>';
  }).join('');
  return '<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4;margin:10mm 14mm 10mm 20mm}' +
    'body{font-family:Arial,sans-serif;font-size:8pt;color:#000;margin:0}table{width:100%;border-collapse:collapse}td{padding:0;vertical-align:middle}' +
    '.outra{page-break-before:always}' + REG_FORMULARIO_TOPO_CSS_ +
    '.sec{table-layout:fixed;border:1px solid #000;margin-top:8pt}.sec td{padding:2pt 4pt;overflow-wrap:break-word;word-wrap:break-word}.sec .lin{border-top:1px solid #000}' +
    '.sec td.faixa{padding:0;height:12pt;border-bottom:1px solid #000;font-weight:bold;font-size:8pt;text-align:left}' +
    '.fundo{position:relative;height:0}.fundo img{position:absolute;left:0;top:0;width:100%;height:12pt}.sobre{position:relative;padding:0 4pt;line-height:12pt}' +
    '.det tr+tr td{height:36pt}.det .rot{font-size:7.5pt}.det .val{font-size:8.5pt}.det .longo{font-size:6.5pt}' +
    '.part td{text-align:center;border-top:1px solid #000;border-left:1px solid #000}.part .cabec td{height:12pt;font-weight:bold;font-size:7pt;padding:0 2pt;white-space:nowrap}.part .pessoa td{height:31pt}' +
    '.ins tr+tr td{height:15pt}.cx{display:inline-block;width:7pt;height:7pt;border:0.75pt solid #000;text-align:center;font-size:6.5pt;line-height:7pt;vertical-align:middle}.nomeins{font-size:8.5pt}' +
    '.rodape{border-top:1px solid #000;margin-top:14pt;padding-top:3pt;font-size:11pt}</style></head><body>' + corpo + '</body></html>';
}

// Faixa cinza do FG 170 com o número de colunas da tabela.
function regFg181Faixa_(titulo, colunas) {
  return regSusarAtaFaixa_(titulo).replace('colspan="2"', 'colspan="' + colunas + '"');
}

function regFg181Limpo_(texto) {
  return String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w ().-]+/g, '_').replace(/_{2,}/g, '_').replace(/^[_ .]+|[_ .]+$/g, '');
}

// "IPS - FG 181 - ALFA_Emenda 02_v2.1.pdf".
function regFg181Arquivo_(t, projeto) {
  var documento = regTreinoItem_(REG_TREINO_DOCUMENTOS_, t.tipoDocumento) || { arquivo: 'Treinamento' };
  var partes = [projeto ? projeto.nome || projeto.codigo : 'IPS', regFg181Limpo_(t.documentoComplemento).slice(0, 60) || documento.arquivo, t.versaoDocumento ? 'v' + t.versaoDocumento : ''];
  return 'IPS - FG 181 - ' + partes.map(regFg181Limpo_).filter(Boolean).join('_') + '.pdf';
}

// Consulta: qualquer usuário ativo baixa. Sai do que está gravado; o navegador salva antes de pedir.
function gerarRegulatorioTreinamentoFg181(id) {
  regAcesso_();
  var ss = getCodexSpreadsheet_();
  var treino = regAchar_(regLer_(ss, 'treinamentos'), regTexto_(id));
  if (!treino) throw new Error('Este treinamento não existe mais. Atualize a lista.');
  if (treino.situacao === 'cancelado') throw new Error('Este treinamento foi cancelado: o FG 181 não é mais gerado.');
  if (treino.formato !== 'fg181') {
    throw new Error('Este treinamento é registrado em ' + (treino.formato === 'patrocinador' ? 'formulário próprio do patrocinador' : 'plataforma externa (LMS)') + ': o FG 181 não se aplica.');
  }
  // O papel assinado precisa de um registro que não possa mudar de lista sem rastro.
  if (treino.situacao !== 'ativo') throw new Error('Este treinamento ainda é rascunho. Registre-o antes de gerar o FG 181.');
  var pessoas = regTreinoObrigatorios_(regLer_(ss, 'treinoParticipantes').filter(function(p) { return p.treinamentoId === treino.id; }));
  if (!pessoas.length) throw new Error('Nenhum participante obrigatório neste treinamento: não há quem assine o FG 181.');
  var projeto = treino.projetoId ? regAchar_(regComSubestudos_(regProjetos_(), regLer_(ss, 'estudos')), treino.projetoId) : null;
  var blob = HtmlService.createHtmlOutput(regFg181Html_(treino, pessoas, REG_SUSAR_ATA_LOGO_)).getBlob().getAs(MimeType.PDF);
  return { ok: true, fileName: regFg181Arquivo_(treino, projeto), mimeType: 'application/pdf', base64: Utilities.base64Encode(blob.getBytes()) };
}
