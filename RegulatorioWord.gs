// Documentos do Regulatório em Word.
// Relatório com eventos adversos graves, no formato aceito pelo CEP (carta 311/2026): carta, relatório tabular em branco
// (o conteúdo vem do patrocinador e não passa pelo app), consolidado e assinatura.
// Cartas de EAG, desvio, violação e submissão: texto dos modelos do Regulatório de 2026. A violação segue o do desvio.

var REG_WORD_MIME_ = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
var REG_WORD_NS_ = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
// Largura do texto: anexos em página deitada e carta em pé.
var REG_WORD_LARGURA_ = 15138;
var REG_WORD_TEXTO_ = 9299;
var REG_WORD_RETRATO_ = '<w:pgSz w:w="11907" w:h="16840"/><w:pgMar w:top="2778" w:right="1304" w:bottom="1588" w:left="1304" w:header="567" w:footer="397" w:gutter="0"/>';
var REG_WORD_PAISAGEM_ = '<w:pgSz w:w="16840" w:h="11907" w:orient="landscape"/><w:pgMar w:top="1871" w:right="851" w:bottom="1361" w:left="851" w:header="454" w:footer="340" w:gutter="0"/>';
// Título e largura da coluna; a discriminação ocupa o que sobra.
var REG_WORD_TABULAR_ = [
  ['Participante (ID)', 1000], ['Classificação', 1040], ['Discriminação da ocorrência', 0], ['Tipo (critério de gravidade)', 960],
  ['Causalidade com o produto sob investigação', 1140], ['Assistência prestada ao participante (Ação Tomada)', 1000],
  ['Situação do participante na data da última atualização (desfecho/ evolução)', 1000], ['Participante descontinuado?', 1270],
  ['Descrição da descontinuidade', 1270], ['Esperado/ Inesperado', 980], ['Status do evento', 760], ['Data da última atualização', 940],
  ['Data de abertura (Data de início)', 820], ['Data de término', 820]
];
var REG_WORD_TABULAR_MAX_LINHAS_ = 60;

// Texto colado do Word pode trazer caracteres de controle, que impedem a abertura do arquivo.
function regWordTexto_(texto) {
  return codexEscapeHtml_(String(texto == null ? '' : texto).replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\t\n]|[\uFFFE\uFFFF]/gu, ' '));
}

// tamanho em meios-pontos, como no formato do Word.
function regWordTrecho_(texto, opts) {
  opts = opts || {};
  return '<w:r><w:rPr>' + (opts.negrito ? '<w:b/>' : '') + (opts.cor ? '<w:color w:val="' + opts.cor + '"/>' : '') +
    (opts.tamanho ? '<w:sz w:val="' + opts.tamanho + '"/><w:szCs w:val="' + opts.tamanho + '"/>' : '') + (opts.realce ? '<w:highlight w:val="yellow"/>' : '') + '</w:rPr>' +
    regWordTexto_(texto).split('\n').map(function(linha) { return '<w:t xml:space="preserve">' + linha + '</w:t>'; }).join('<w:br/>') + '</w:r>';
}

function regWordParagrafo_(conteudo, opts) {
  opts = opts || {};
  return '<w:p><w:pPr>' + (opts.junto ? '<w:keepNext/>' : '') + (opts.novaPagina ? '<w:pageBreakBefore/>' : '') +
    (opts.linha ? '<w:pBdr><w:top w:val="single" w:sz="4" w:space="' + (opts.linhaEspaco || 4) + '" w:color="' + opts.linha + '"/></w:pBdr>' : '') +
    (opts.tab ? '<w:tabs><w:tab w:val="' + (opts.tabTipo || 'left') + '" w:pos="' + opts.tab + '"/></w:tabs>' : '') +
    '<w:spacing w:before="' + (opts.antes || 0) + '" w:after="' + (opts.depois || 0) + '"' + (opts.entrelinha ? ' w:line="' + opts.entrelinha + '" w:lineRule="auto"' : '') + '/>' +
    (opts.recuo ? '<w:ind w:left="' + opts.recuo[0] + '" w:right="' + opts.recuo[1] + '"' + (opts.recuo[2] ? ' w:hanging="' + opts.recuo[2] + '"' : '') + '/>' : '') +
    (opts.alinhar ? '<w:jc w:val="' + opts.alinhar + '"/>' : '') + (opts.secao || '') + '</w:pPr>' +
    (opts.trechos ? conteudo : regWordTrecho_(conteudo, opts)) + '</w:p>';
}

function regWordCelula_(texto, largura, opts) {
  opts = opts || {};
  return '<w:tc><w:tcPr><w:tcW w:w="' + largura + '" w:type="dxa"/>' + (opts.colunas ? '<w:gridSpan w:val="' + opts.colunas + '"/>' : '') +
    (opts.mesclar ? '<w:vMerge' + (opts.mesclar === 'inicio' ? ' w:val="restart"' : '') + '/>' : '') +
    (opts.fundo ? '<w:shd w:val="clear" w:color="auto" w:fill="' + opts.fundo + '"/>' : '') + '<w:vAlign w:val="center"/></w:tcPr>' +
    regWordParagrafo_(texto, { alinhar: opts.alinhar || 'center', negrito: opts.negrito, cor: opts.cor, tamanho: opts.tamanho || 16, junto: opts.junto }) + '</w:tc>';
}

function regWordTabela_(larguras, linhas, opts) {
  var leve = !!opts && opts.leve;
  var borda = (leve ? ['top', 'bottom', 'insideH'] : ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']).map(function(lado) { return '<w:' + lado + ' w:val="single" w:sz="4" w:space="0" w:color="' + (leve ? 'BFBFBF' : '7F7F7F') + '"/>'; }).join('');
  return '<w:tbl><w:tblPr><w:tblW w:w="' + larguras.reduce(function(a, b) { return a + b; }, 0) + '" w:type="dxa"/><w:tblBorders>' + borda + '</w:tblBorders><w:tblLayout w:type="fixed"/>' +
    '<w:tblCellMar><w:left w:w="50" w:type="dxa"/><w:right w:w="50" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>' +
    larguras.map(function(l) { return '<w:gridCol w:w="' + l + '"/>'; }).join('') + '</w:tblGrid>' + linhas.join('') + '</w:tbl>';
}

function regWordLinha_(celulas, opts) {
  opts = opts || {};
  return '<w:tr><w:trPr>' + (opts.inteira ? '<w:cantSplit/>' : '') + (opts.altura ? '<w:trHeight w:val="' + opts.altura + '"/>' : '') + (opts.cabecalho ? '<w:tblHeader/>' : '') + '</w:trPr>' + celulas.join('') + '</w:tr>';
}

// Uma linha em branco por evento informado no relatório.
function regWordTabular_(eagTotal) {
  var ocupada = REG_WORD_TABULAR_.reduce(function(soma, coluna) { return soma + coluna[1]; }, 0);
  var larguras = REG_WORD_TABULAR_.map(function(coluna) { return coluna[1] || REG_WORD_LARGURA_ - ocupada; });
  var linhas = [regWordLinha_(REG_WORD_TABULAR_.map(function(coluna, i) { return regWordCelula_(coluna[0], larguras[i], { negrito: true, tamanho: 14 }); }), { cabecalho: true, inteira: true })];
  var total = Math.min(Math.max(Number(eagTotal) || 0, 1), REG_WORD_TABULAR_MAX_LINHAS_);
  for (var n = 0; n < total; n++) linhas.push(regWordLinha_(larguras.map(function(l) { return regWordCelula_('', l); }), { altura: 480 }));
  return regWordTabela_(larguras, linhas) + (eagTotal > total ? regWordParagrafo_('[Acrescentar linhas: são ' + eagTotal + ' eventos, e a tabela tem ' + total + ']', { antes: 120, realce: true }) : '');
}

function regWordConsolidado_(consolidado, totais) {
  var larguras = [5400, 900, 1000, 900, 1000, 900, 1000], escuro = { fundo: '595959', cor: 'FFFFFF', negrito: true, junto: true };
  function celula(texto, i, opts) { return regWordCelula_(texto, larguras[i], Object.assign({ junto: true }, opts)); }
  function valores(par, negrito) {
    return [par[0], par[1], par[0] + par[1]].reduce(function(celulas, valor, i) {
      return celulas.concat(celula(String(valor), i * 2 + 1, { negrito: negrito }), celula(regPercentual_(valor, totais.randomizados), i * 2 + 2, { negrito: negrito, fundo: 'D9D9D9' }));
    }, []);
  }
  var soma = [0, 0];
  var linhas = [
    regWordLinha_([celula('Tipos de EAGs²', 0, { negrito: true, mesclar: 'inicio' })].concat(['Relacionado', 'Não relacionado', 'Total'].map(function(titulo) {
      return regWordCelula_(titulo, 1900, Object.assign({ colunas: 2 }, escuro));
    })), { inteira: true }),
    regWordLinha_([celula('', 0, { mesclar: 'continua' })].concat([1, 2, 3, 4, 5, 6].map(function(i) { return celula(i % 2 ? 'Valor absoluto' : 'Valor relativo', i, Object.assign({}, escuro, { tamanho: 14 })); })), { inteira: true })
  ].concat(REG_EAG_TIPOS_.map(function(tipo) {
    var par = consolidado[tipo.campo];
    soma = [soma[0] + par[0], soma[1] + par[1]];
    return regWordLinha_([celula(tipo.rotulo, 0, Object.assign({ alinhar: 'left' }, escuro))].concat(valores(par)), { inteira: true });
  }));
  linhas.push(regWordLinha_([celula('TOTAL³:', 0, { negrito: true, alinhar: 'right' })].concat(valores(soma, true)), { inteira: true }));
  var resumo = [['Distribuição absoluta de EAGs¹', totais.eagTotal], ['Quantidade de participantes na pesquisa', totais.randomizados]].map(function(item) {
    return regWordLinha_([celula(item[0], 0, Object.assign({ alinhar: 'left' }, escuro)), regWordCelula_(String(item[1]), 1900, { junto: true })], { inteira: true });
  });
  function nota(texto) { return regWordParagrafo_(texto, { tamanho: 14, antes: 40, junto: true, alinhar: 'both' }); }
  return regWordParagrafo_('RELATÓRIO CONSOLIDADO DE EVENTOS OCORRIDOS NO CENTRO DE PESQUISA', { negrito: true, depois: 80, junto: true }) + regWordTabela_([5400, 1900], resumo) +
    nota('¹ Distribuição absoluta de EAGs corresponde ao número total de eventos adversos graves ocorridos no centro de pesquisa desde o início do estudo. Este número pode não ser igual à quantidade de participantes que apresentaram eventos adversos graves, pois um participante pode ter apresentado mais de um evento.') +
    regWordParagrafo_('Distribuição relativa de EAGs', { negrito: true, antes: 120, depois: 80, junto: true }) + regWordTabela_(larguras, linhas) +
    nota('² Tipos de EAGs corresponde ao critério de gravidade de cada EAG, conforme descrito no item 3.4. da Carta Circular 13/2020.') +
    nota('³ Os valores da tabela podem apresentar diferenças entre a quantidade absoluta de EAG e o valor absoluto total, pois um mesmo participante pode ter apresentado um evento adverso grave que se enquadre em mais de um critério de gravidade, o que resultará em um valor absoluto total maior que o número total de EAG.');
}

// Protocolo à direita, no tamanho do texto, e a data abaixo (Regulatório, 09/12/2026). Cada linha da referência é um parágrafo: com quebra simples, o Word esticaria a linha justificada.
function regWordAbertura_(carta, referencia, relatorio) {
  return regWordParagrafo_('Protocolo IPS/Reg. nº ' + regNumeroDocumento_(carta), { tamanho: 22, alinhar: 'right', depois: 240 }) +
    regWordParagrafo_('Caxias do Sul, ' + regDataExtenso_(carta.data) + '.', { tamanho: 22, depois: 480 }) +
    regDestinatario_(relatorio).map(function(linha, i, todas) { return regWordParagrafo_(linha[0], { tamanho: 22, negrito: linha[1], depois: i === todas.length - 1 ? 400 : 20 }); }).join('') +
    regLinhasReferencia_(referencia).map(function(item, i, linhas) {
      return regWordParagrafo_(regWordTrecho_(item[0], { tamanho: 21, negrito: true }) + '<w:r><w:tab/></w:r>' + regWordTrecho_(item[1], { tamanho: 21 }),
        { trechos: true, tab: 900, recuo: [900, 0, 900], alinhar: 'both', entrelinha: 259, depois: i === linhas.length - 1 ? 720 : 80 });
    }).join('');
}

function regWordAssinatura_(nome, papel, largura) {
  var lado = Math.round((largura - 4600) / 2);
  return regWordParagrafo_('Atenciosamente,', { tamanho: 22, antes: 240, depois: largura > 10000 ? 620 : 1100, junto: true }) +
    regWordParagrafo_(nome, { tamanho: 22, negrito: true, alinhar: 'center', linha: '7F7F7F', recuo: [lado, lado], junto: true }) + regWordParagrafo_(papel, { tamanho: 20, alinhar: 'center' });
}

// A situação do estudo é texto: ocupa também a coluna do meio.
function regWordTotais_(relatorio) {
  var larguras = [2800, 4499, 2000];
  return regWordTabela_(larguras, regLinhasTotais_(relatorio).map(function(item) {
    var numero = /^\d+$/.test(item[1]);
    return regWordLinha_([regWordCelula_(item[0], numero ? larguras[0] + larguras[1] : larguras[0], { alinhar: 'left', tamanho: 20, colunas: numero ? 2 : 0 }), regWordCelula_(item[1], numero ? larguras[2] : larguras[1] + larguras[2], { alinhar: 'right', tamanho: 20, negrito: true, colunas: numero ? 0 : 2 })], { inteira: true, altura: 340 });
  }), { leve: true });
}

// Carta em pé e anexos deitados. A quebra de seção fica num parágrafo próprio, para não esticar a última linha justificada.
function regWordRelatorio_(relatorio, carta) {
  var totais = regJson_(relatorio.totais, {}), t = { tamanho: 22, alinhar: 'both', entrelinha: 276, depois: 200 };
  function titulo(texto, pagina) { return regWordParagrafo_(texto, { novaPagina: pagina, negrito: true, tamanho: 24, depois: 140, junto: true }); }
  var corpo = regWordAbertura_(carta, relatorio.referencia, relatorio) + regWordParagrafo_('Prezado Comitê,', t) +
    regWordParagrafo_(regWordTrecho_('Enviamos para notificação deste Comitê de Ética em Pesquisa, o ', t) + regWordTrecho_('relatório ' + relatorio.tipo, { negrito: true, tamanho: 22 }) + regWordTrecho_(':', t), Object.assign({}, t, { trechos: true })) +
    regWordTotais_(relatorio) +
    regWordParagrafo_(regTextoEag_(relatorio), Object.assign({}, t, { antes: 280 })) + regWordParagrafo_('', { tamanho: 2, secao: regWordSecao_(REG_WORD_RETRATO_) }) +
    titulo('Relatório Tabular') + regWordTabular_(totais.eagTotal) + titulo('Relatório Consolidado', true) +
    regWordConsolidado_(regConsolidado_(regJson_(relatorio.consolidado, {})), totais) +
    regWordAssinatura_(relatorio.investigador, regAssina_(relatorio), REG_WORD_LARGURA_);
  return regWordDocumento_(corpo, REG_WORD_PAISAGEM_);
}

// O que aconteceu, com os nomes do art. 2º da Lei 14.874/2024, e o que falta descrever no Word.
var REG_WORD_OCORRENCIAS_ = {
  eag: ['o seguinte Evento Adverso Grave (EAG) ocorrido', 'o evento'],
  desvio: ['o seguinte desvio de protocolo ocorrido', 'o desvio'],
  violacao: ['a seguinte violação do protocolo de pesquisa ocorrida', 'a violação']
};

function regWordCarta_(carta, referencia) {
  var t = { tamanho: 22, alinhar: 'both', entrelinha: 276, depois: 200 }, submissao = carta.modelo === 'submissao';
  function texto(conteudo) { return regWordParagrafo_(conteudo, t); }
  function completar(conteudo) { return regWordParagrafo_('[' + conteudo + ']', Object.assign({}, t, { realce: true })); }
  var corpo = regWordAbertura_(carta, referencia) + texto('Prezado Comitê,');
  if (submissao) {
    corpo += texto('Gostaríamos de solicitar o registro, ciência e acompanhamento local do estudo supracitado. Para tanto, encaminhamos os seguintes documentos incluídos na Plataforma Brasil pelo centro coordenador ou pelo nosso centro de pesquisa:') +
      completar('Listar os documentos') + completar('Inserir o cronograma') +
      texto('OBS: as datas inseridas no cronograma de execução são fornecidas pelo patrocinador e se baseiam nos períodos de recrutamento em múltiplos centros, por isso, podem anteceder as datas de aprovação nas instituições regulatórias locais (Ex. CEP).') +
      texto('Coloco-me à disposição para quaisquer eventuais dúvidas.');
  } else {
    var ocorrencia = REG_WORD_OCORRENCIAS_[carta.modelo];
    corpo += texto('Enviamos para notificação deste Comitê de Ética em Pesquisa, ' + ocorrencia[0] + ' no centro de pesquisa:') +
      completar('Descrever ' + ocorrencia[1] + ', sem identificar o participante');
  }
  return regWordDocumento_(corpo + regWordAssinatura_(carta.de, 'Pesquisador Responsável', REG_WORD_TEXTO_), REG_WORD_RETRATO_);
}

function regWordSecao_(pagina) {
  return '<w:sectPr><w:headerReference w:type="default" r:id="rId2"/><w:footerReference w:type="default" r:id="rId3"/>' + pagina + '</w:sectPr>';
}

function regWordDocumento_(corpo, pagina) {
  return '<w:document ' + REG_WORD_NS_ + '><w:body>' + corpo + regWordSecao_(pagina) + '</w:body></w:document>';
}

// Só imagem incorporada: sem ela (logo indisponível), o documento sai sem o cabeçalho.
function regWordLogo_(logoSrc) {
  var partes = /^data:image\/(png|jpeg|jpg);base64,(.+)$/i.exec(logoSrc || '');
  if (!partes) return null;
  var bytes = Utilities.base64Decode(partes[2]), png = partes[1].toLowerCase() === 'png';
  function inteiro(inicio) { return [0, 1, 2, 3].reduce(function(soma, i) { return soma * 256 + (bytes[inicio + i] & 255); }, 0); }
  var proporcao = png && bytes.length > 24 && inteiro(16) ? inteiro(20) / inteiro(16) : 0.2665;
  return { bytes: bytes, extensao: png ? 'png' : 'jpeg', largura: 2700000, altura: Math.round(2700000 * proporcao) };
}

function regWordCabecalho_(logo) {
  if (!logo) return '<w:hdr ' + REG_WORD_NS_ + '><w:p/></w:hdr>';
  var tamanho = 'cx="' + logo.largura + '" cy="' + logo.altura + '"';
  return '<w:hdr ' + REG_WORD_NS_ + ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<w:p><w:pPr><w:spacing w:after="160"/><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent ' + tamanho + '/><wp:docPr id="1" name="Logo" descr="UCS Instituto de Pesquisas em Saúde"/>' +
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="Logo"/><pic:cNvPicPr/></pic:nvPicPr>' +
    '<pic:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ' + tamanho + '/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p></w:hdr>';
}

function regWordBlob_(documento, logoSrc, nome) {
  var logo = regWordLogo_(logoSrc), xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  var pacote = 'http://schemas.openxmlformats.org/package/2006/', oficina = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  function relacoes(itens) {
    return xml + '<Relationships xmlns="' + pacote + 'relationships">' + itens.map(function(item, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="' + oficina + item[0] + '" Target="' + item[1] + '"/>'; }).join('') + '</Relationships>';
  }
  // 6,5 pt: as linhas ficam com a largura do rodapé do papel timbrado do setor (memorando, ~12 cm), 09/12/2026.
  var cinza = { tamanho: 13, cor: '595959' };
  // "Página X de Y" fora do bloco do endereço: à direita, acima da linha, em 8 pt e cinza mais escuro (09/12/2026).
  var pagina = { tamanho: 16, cor: '404040' };
  function campo(nomeCampo) {
    function parte(conteudo) { return '<w:r><w:rPr><w:color w:val="' + pagina.cor + '"/><w:sz w:val="' + pagina.tamanho + '"/><w:szCs w:val="' + pagina.tamanho + '"/></w:rPr>' + conteudo + '</w:r>'; }
    return parte('<w:fldChar w:fldCharType="begin"/>') + parte('<w:instrText xml:space="preserve"> ' + nomeCampo + ' </w:instrText>') + parte('<w:fldChar w:fldCharType="separate"/>') + parte('<w:t>1</w:t>') + parte('<w:fldChar w:fldCharType="end"/>');
  }
  function rodape(texto, opts) { return regWordParagrafo_(texto, Object.assign({ alinhar: 'center', depois: 10 }, cinza, opts)); }
  function tipo(parte, sufixo) { return '<Override PartName="/word/' + parte + '.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.' + sufixo + '+xml"/>'; }
  var partes = [
    ['[Content_Types].xml', xml + '<Types xmlns="' + pacote + 'content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      (logo ? '<Default Extension="' + logo.extensao + '" ContentType="image/' + logo.extensao + '"/>' : '') + tipo('document', 'document.main') + tipo('styles', 'styles') + tipo('header1', 'header') + tipo('footer1', 'footer') + '</Types>'],
    ['_rels/.rels', relacoes([['officeDocument', 'word/document.xml']])],
    ['word/document.xml', xml + documento],
    ['word/_rels/document.xml.rels', relacoes([['styles', 'styles.xml'], ['header', 'header1.xml'], ['footer', 'footer1.xml']])],
    ['word/styles.xml', xml + '<w:styles ' + REG_WORD_NS_ + '><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:eastAsia="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="20"/><w:szCs w:val="20"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>'],
    ['word/header1.xml', xml + regWordCabecalho_(logo)],
    ['word/footer1.xml', xml + '<w:ftr ' + REG_WORD_NS_ + '>' +
      regWordParagrafo_(regWordTrecho_('Página ', pagina) + campo('PAGE') + regWordTrecho_(' de ', pagina) + campo('NUMPAGES'), { trechos: true, alinhar: 'right', depois: 60 }) +
      REG_RODAPE_.map(function(linha, i) { return rodape(linha, i ? {} : { linha: 'BFBFBF', linhaEspaco: 6 }); }).join('') + '</w:ftr>']
  ];
  var blobs = partes.map(function(parte) { return Utilities.newBlob(parte[1], 'application/xml', parte[0]); });
  if (logo) {
    blobs.push(Utilities.newBlob(relacoes([['image', 'media/logo.' + logo.extensao]]), 'application/xml', 'word/_rels/header1.xml.rels'));
    blobs.push(Utilities.newBlob(logo.bytes, 'image/' + logo.extensao, 'word/media/logo.' + logo.extensao));
  }
  return Utilities.zip(blobs, nome);
}
