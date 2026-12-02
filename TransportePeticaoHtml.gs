/**
 * Petição de Fiscalização e Liberação Sanitária - Exportação (formulário ANVISA), em HTML.
 *
 * Porta de docs/PETICAO_FISCALIZACAO_REFERENCIA.js.txt (medidas em pt do .doc, posições conferidas no .doc renderizado).
 * Gerada a partir do registro do envio, sem a planilha de Transporte. NAO entra na lista de PDFs enviados à
 * courier e não altera a Petição de Anuência. Aparece no passo ANVISA, para conferir e imprimir.
 *
 * transportePeticaoDados_ devolve { erros, avisos, ... }: com erros o formulário não é gerado.
 */
var TRANSPORTE_PETICAO_EXPORTADOR_ = {
  nome: 'FUNDAÇÃO UNIVERSIDADE DE CAXIAS DO SUL', cnpj: '88.648.761/0001-03', rua: 'FRANCISCO GETÚLIO VARGAS', numero: '1130',
  complemento: 'BL. S SALA 315', bairro: 'PETRÓPOLIS', cep: '95070-560', municipio: 'CAXIAS DO SUL', uf: 'RS', ddd: '54',
  telefone: '3218-2737', dddFax: '54', fax: '3218-2056', email: 'ips@ucs.br'
};
var TRANSPORTE_PETICAO_DDI_ = { usa: '+1', 'estados unidos': '+1', germany: '+49', alemanha: '+49' };
var TRANSPORTE_PETICAO_MAX_MATERIAIS_ = 6;

function transportePeticaoEsc_(valor) {
  return String(valor === null || valor === undefined ? '' : valor).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function transportePeticaoVal_(valor) {
  var texto = String(valor === null || valor === undefined ? '' : valor).trim();
  return texto && texto !== '---' ? texto : '-';
}

// Telefone do laboratório: com "+" o código vai em DDD; senão, DDD pelo país. Sem telefone: "-" e aviso.
function transportePeticaoTelefone_(lab) {
  var telefone = String((lab && lab.telefone) || '').trim();
  if (!telefone) return { ddd: '-', numero: '-', falta: true };
  var m = /^(\+\d{1,3})[\s-]*(.+)$/.exec(telefone);
  if (m) return { ddd: m[1], numero: m[2].trim() };
  return { ddd: TRANSPORTE_PETICAO_DDI_[String((lab && lab.pais) || '').trim().toLowerCase()] || '-', numero: telefone };
}

// Cidade separada na última vírgula (município / UF); sem vírgula, UF "-".
function transportePeticaoCidade_(texto) {
  var s = String(texto || '').trim();
  var i = s.lastIndexOf(',');
  return i < 0 ? { municipio: s, uf: '-' } : { municipio: s.slice(0, i).trim(), uf: s.slice(i + 1).trim() };
}

function transportePeticaoVolume_(valor, unidade) {
  return Number(valor).toFixed(2).replace('.', ',') + ' ' + (unidade === 'g' ? 'g' : 'mL');
}

// Um material por linha: "01. MATERIAL BIOLÓGICO HUMANO. SORO. QUANTIDADE: 2,00 mL".
function transportePeticaoLinhasMaterial_(materiais) {
  return materiais.map(function(m, i) {
    return ('0' + (i + 1)).slice(-2) + '. MATERIAL BIOLÓGICO HUMANO. ' + String(m.tipo).toUpperCase() + '. QUANTIDADE: ' + transportePeticaoVolume_(m.total, m.unidade);
  });
}

// Materiais ativos do registro, com o total do transporte.
function transportePeticaoMateriais_(registro) {
  return (registro.materiais || []).filter(function(m) { return m && m.ativo && m.material; }).map(function(m) {
    return { tipo: String(m.material), total: Number(String(m.total).replace(',', '.')) || 0, unidade: m.unit === 'g' ? 'g' : 'mL' };
  });
}

/**
 * Dados do formulário a partir do registro. fontes (opcional): { lab, courier: { empresa, cnpj }, numeroCE }.
 * Sem fontes, usa os cadastros (LabCentral, aba Courier e Projetos).
 */
function transportePeticaoDados_(registro, fontes) {
  fontes = fontes || {};
  registro = registro || {};
  var erros = [];
  var avisos = [];
  var lab = fontes.lab !== undefined ? fontes.lab : transporteLabCentralByDestino_(registro.destino);
  var cfg = fontes.courier || transporteCourierConfig_(registro.courier);
  var courier = { empresa: String(cfg.empresa || cfg.empresa1 || '').trim(), cnpj: String(cfg.cnpj || cfg.cnpj1 || '').trim() };
  var numeroCE = fontes.numeroCE !== undefined ? fontes.numeroCE : transportePeticaoNumeroCE_(registro.protocolo);
  var materiais = transportePeticaoMateriais_(registro);
  if (!String(registro.awb || '').trim()) erros.push('Informe a AWB antes de gerar.');
  if (!String(numeroCE || '').trim()) erros.push('O estudo não tem N° do CE no cadastro.');
  if (materiais.length > TRANSPORTE_PETICAO_MAX_MATERIAIS_) erros.push('O formulário aceita até 6 materiais.');
  if (!courier.empresa || !courier.cnpj) erros.push('Courier sem razão social ou CNPJ no cadastro.');
  if (!lab) erros.push('Laboratório de destino não encontrado no cadastro.');
  lab = lab || {};
  var tel = transportePeticaoTelefone_(lab);
  if (tel.falta) avisos.push('Laboratório sem telefone no cadastro.');
  var cep = String(lab.cep || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  if (cep.length > 8) avisos.push('O CEP do laboratório tem mais de 8 caracteres.');
  return {
    erros: erros, avisos: avisos, lab: lab, courier: courier, numeroCE: String(numeroCE || '').trim(), awb: String(registro.awb || '').trim(),
    tel: tel, cep: cep, cidade: transportePeticaoCidade_(lab.cidade), linhas: transportePeticaoLinhasMaterial_(materiais)
  };
}

// O envio guarda o protocolo como exibido ("CLEOPATTRA (NN6019-4958)"); o cadastro tem nome e código separados.
// Mesmos apelidos de transporteProjetoInfo_ (nome, código, "nome (código)", "código (nome)"), só pela aba Projetos.
function transportePeticaoNumeroCE_(protocolo) {
  var alvo = transporteParticipantKey_(protocolo);
  if (!alvo) return '';
  var projetos = transporteReadProjetosDireto_() || [];
  for (var i = 0; i < projetos.length; i++) {
    var nome = String(projetos[i].nomeAbreviado || '').trim();
    var codigo = String(projetos[i].codigo || '').trim();
    var apelidos = [nome, codigo, nome && codigo ? nome + ' (' + codigo + ')' : '', nome && codigo ? codigo + ' (' + nome + ')' : ''];
    if (apelidos.filter(Boolean).map(transporteParticipantKey_).indexOf(alvo) >= 0) return String(projetos[i].numeroCE || '').trim();
  }
  return '';
}

// 9 caixas do CEP: 5 dígitos, hífen e 3 dígitos. Como no .doc, só laterais e base.
function transportePeticaoCelulasCep_(cep) {
  var c = String(cep || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase().split('');
  var larguras = [19.15, 19.2, 19.25, 19.2, 19.25, 19.2, 19.25, 19.2, 19.25];
  return larguras.map(function(w, i) {
    return '<td class="cepc" style="width:' + w + 'pt">' + (i === 5 ? '-' : transportePeticaoEsc_(c[i < 5 ? i : i - 1] || '')) + '</td>';
  }).join('');
}

// colunas: [largura, conteúdo, classe]; altura (pt) opcional, aplicada a todas as células da linha.
function transportePeticaoLinha_(colunas, altura) {
  return colunas.map(function(c) {
    return '<td class="' + (c[2] || '') + '" style="width:' + c[0] + 'pt' + (altura ? ';height:' + altura + 'pt' : '') + '">' + c[1] + '</td>';
  }).join('');
}

function transportePeticaoTabela_(largura, conteudo) {
  return '<table style="width:' + largura + 'pt"><tr>' + conteudo + '</tr></table>';
}

// Espaço vertical entre os blocos, medido no .doc (pt).
function transportePeticaoEsp_(altura) {
  return '<div style="height:' + altura + 'pt"></div>';
}

// Cinzas do .doc (#cccccc nas caixas numeradas, #e0e0e0 no cabeçalho do item 08) como GIF de 1 pixel esticado
// sob o texto: o conversor do HtmlService não imprime background-color (mesma técnica de transporteFolhaHtmlTipos_).
var TRANSPORTE_PETICAO_CINZA_NUM_ = 'data:image/gif;base64,R0lGODlhAQABAIAAAMzMzAAAACwAAAAAAQABAAACAkQBADs=';
var TRANSPORTE_PETICAO_CINZA_CABEC_ = 'data:image/gif;base64,R0lGODlhAQABAIAAAODg4AAAACwAAAAAAQABAAACAkQBADs=';

// Medidas em pt; a imagem recebe px (1pt = 4/3 px), como na folha de transporte.
function transportePeticaoFundo_(src, largura, altura) {
  return '<div class="fundo"><img src="' + src + '" alt="" style="width:' + (largura * 4 / 3).toFixed(1) + 'px;height:' + (altura * 4 / 3).toFixed(1) + 'px"></div>';
}

// Caixa numerada cinza (01 a 08) da altura da linha, com o número centralizado sobre o fundo.
function transportePeticaoNum_(numero, largura, altura) {
  return '<td class="num" style="width:' + largura + 'pt;height:' + altura + 'pt">' + transportePeticaoFundo_(TRANSPORTE_PETICAO_CINZA_NUM_, largura - 2, altura - 1) +
    '<div class="sobre" style="line-height:' + (altura - 1) + 'pt">' + numero + '</div></td>';
}

// Linha "NN Título:" dos itens numerados de uma coluna (01, 06, 07 e 08).
function transportePeticaoItem_(numero, titulo) {
  return transportePeticaoTabela_(489.5, transportePeticaoNum_(numero, 22, 12.5) + '<td class="tit" style="width:467.5pt;height:12.5pt">' + titulo + '</td>');
}

// Célula do cabeçalho do item 08: fundo cinza e texto centralizado na altura.
function transportePeticaoCabec_(largura, texto) {
  return '<td class="cabec" style="width:' + largura + 'pt">' + transportePeticaoFundo_(TRANSPORTE_PETICAO_CINZA_CABEC_, largura - 2, 59) +
    '<table class="sobre" style="width:' + largura + 'pt"><tr><td style="height:59pt;text-align:center">' + texto + '</td></tr></table></td>';
}

/**
 * HTML do formulário (3 páginas A4) com as posições do .doc: página 1 até o "Rua/Avenida" do destinatário,
 * página 2 até o item 8 das instruções. O conversor não tem Calibri: o texto em Calibri 11 do .doc sai em
 * Arial 10 (largura equivalente), para não quebrar linhas que cabem no original.
 * dados: resultado de transportePeticaoDados_ sem erros.
 */
function transportePeticaoHtml_(dados) {
  var e = TRANSPORTE_PETICAO_EXPORTADOR_;
  var lab = dados.lab;
  var L = 'rot', B = 'val neg', V = 'val';
  var linha = transportePeticaoLinha_, tab = transportePeticaoTabela_, esc = transportePeticaoEsc_, val = transportePeticaoVal_;
  var esp = transportePeticaoEsp_, item = transportePeticaoItem_, num = transportePeticaoNum_, cabec = transportePeticaoCabec_;
  var itens = [0, 1, 2, 3, 4, 5].map(function(i) {
    return '<tr><td class="val" colspan="3" style="height:23pt">' + esc(dados.linhas[i] || ('0' + (i + 1) + '.')) + '</td></tr>';
  }).join('');
  var estilo = '@page { size: A4; margin: 0; }\nhtml, body { margin: 0; background: #fff; }\n' +
    '.pag { width: 595.3pt; height: 841.9pt; box-sizing: border-box; padding: 72pt 28pt 36pt 68.5pt; overflow: hidden; page-break-after: always; font: 10pt/1.15 Arial, sans-serif; color: #000; }\n' +
    '.pag:last-child { page-break-after: auto; }\n@media screen { body { background: #d9d9d9; } .pag { background: #fff; margin: 12pt auto; } }\n' +
    'table { border-collapse: collapse; table-layout: fixed; }\ntd { padding: 0 3pt; vertical-align: middle; box-sizing: border-box; overflow: hidden; }\n' +
    '.rot, .val, .cx, .cabec { border: 1pt solid #000; }\n.rot { font: 11pt/1.07 "Times New Roman", serif; }\n.neg { font-weight: 700; }\n.topo { vertical-align: top; }\n.dir { text-align: right; }\n' +
    '.cepc { border: 1pt solid #000; border-top: 0; text-align: center; padding: 0; }\n.titulo { text-align: center; height: 13pt; line-height: 13pt; }\n' +
    '.sec { font: 700 11pt/13pt "Times New Roman", serif; height: 13pt; padding-left: 3pt; }\n' +
    '.num { border: 1pt solid #000; padding: 0; vertical-align: top; text-align: center; font-weight: 700; }\n' +
    '.fundo { position: relative; height: 0; } .fundo img { position: absolute; left: 0; top: 0; }\n.sobre { position: relative; }\n' +
    '.tit { font: 700 11pt/1.07 "Times New Roman", serif; padding-left: 4pt; }\n.cabec { padding: 0; vertical-align: top; }\n' +
    '.vermelho { color: #f00; }\n.inst { font: 11pt/1.07 Arial, sans-serif; }\n.inst p { margin: .35pt 0 8pt; }\n.inst .tt { font-weight: 700; margin-bottom: 4pt; }\n' +
    '.inst ol { margin: 0 0 22pt; padding: 0 0 0 18pt; } .inst li { margin: .35pt 0 0; }';
  var pagina1 = '<div class="pag">\n  <div class="titulo">PETIÇÃO DE FISCALIZAÇÃO E LIBERAÇÃO SANITÁRIA - EXPORTAÇÃO</div>\n  ' + esp(38.5) + '\n  ' +
    tab(489.5, linha([[77.75, 'Exportador', L + ' neg'], [411.75, esc(e.nome), B]], 18)) + '\n  ' + esp(33) + '\n  ' +
    tab(489.5, linha([[77.75, 'CPF ou CNPJ', L + ' neg'], [411.75, esc(e.cnpj), B]], 15.5)) + '\n  ' + esp(23.5) + '\n  <div class="sec">Endereço do Exportador</div>\n  ' +
    tab(489.5, linha([[69, 'Rua/Avenida', L], [215.45, esc(e.rua), V], [20.1, 'Nº', V + ' topo'], [39.25, esc(e.numero), V], [69.35, 'Complemento', L], [76.35, esc(e.complemento), V]], 23)) + '\n  ' + esp(23) + '\n  ' +
    tab(489.5, linha([[59, 'Bairro', L], [232, esc(e.bairro), V], [25.55, 'CEP', L]], 22.5) + transportePeticaoCelulasCep_(e.cep)) + '\n  ' + esp(23) + '\n  ' +
    tab(489.5, linha([[59.1, 'Município', L], [232.4, esc(e.municipio), V], [25, 'UF', L], [173, esc(e.uf), V]], 22.5)) + '\n  ' + esp(23) + '\n  ' +
    tab(489.5, linha([[30.85, 'DDD', L], [31.5, esc(e.ddd), V], [51.75, 'Telefone', L], [89.85, esc(e.telefone), V], [30.85, 'DDD', L], [43.55, esc(e.dddFax), V], [29.05, 'FAX', L], [182.1, esc(e.fax), V]], 23)) + '\n  ' + esp(22.5) + '\n  ' +
    tab(489.5, linha([[129.5, 'Endereço eletrônico (e-mail)', V + ' topo'], [360, esc(e.email), V]], 37.5)) + '\n  ' + esp(13) + '\n  ' +
    tab(489.5, linha([[127.35, 'Razão Social da Empresa Remessa Expressa', L + ' neg'], [216.35, esc(dados.courier.empresa), B], [35.45, 'CNPJ', L + ' neg'], [110.35, esc(dados.courier.cnpj), B]], 25)) + '\n  ' + esp(21) + '\n  ' +
    item('01', 'Modalidade de Exportação: <span style="font-weight:400">Remessa Expressa</span>') + '\n  ' + esp(12.5) + '\n  ' +
    tab(489.5, num('02', 22, 22) + '<td class="tit" style="width:264pt;height:22pt">Registro de Exportação:</td><td class="topo" style="width:203.5pt;padding:0">' +
      tab(203.5, num('03', 17.5, 14) + '<td class="tit" style="width:186pt;height:14pt;font-family:Arial,sans-serif;font-size:10pt">N° do CE ou CEE (expediente)</td>') + '</td>') + '\n  ' +
    tab(489.5, linha([[45.5, 'MAWB', ''], [78.5, 'Nº <b>-</b>', 'cx'], [56, 'HAWB', 'dir'], [106.5, 'Nº <b>' + esc(dados.awb) + '</b>', 'cx'], [20, '', ''], [153.5, 'CE ' + esc(dados.numeroCE), 'cx'], [29.5, '', '']], 13)) + '\n  ' + esp(23) + '\n  ' +
    tab(489.5, num('04', 22, 12.5) + '<td class="tit" style="width:258pt;height:12.5pt">Finalidade da Exportação:</td>' + num('05', 28, 12.5) + '<td class="tit" style="width:181.5pt;height:12.5pt">Classe do Produto:</td>') + '\n  ' +
    tab(489.5, linha([[24.5, '', ''], [177.5, '3 - PESQUISA CLÍNICA', V], [106, '', ''], [181.5, '2 - MATERIAL BIOLÓGICO HUMANO', V]], 22.5)) + '\n  ' + esp(23.5) + '\n  ' +
    item('06', 'Nome do Destinatário:') + '\n  ' +
    tab(489.5, linha([[24.5, '', ''], [454, esc(val(lab.nomeCompleto)), V], [11, '', '']], 22)) + '\n  ' + esp(23.5) + '\n  ' +
    item('07', 'Endereço do Destinatário:') + '\n  ' + esp(22.5) + '\n  ' +
    tab(489.5, linha([[70.5, 'Rua/Avenida', L], [213.95, esc(val(lab.endereco)), V], [24.55, 'Nº', V + ' topo'], [34.8, '-', V], [69.35, 'Complemento', L], [76.35, '-', V]], 22.5)) + '\n</div>\n';
  var pagina2 = '<div class="pag">\n  ' + esp(23) + '\n  ' +
    tab(489.5, linha([[59, 'Bairro', L], [232, '-', V], [25.55, 'CEP', L]], 22.5) + transportePeticaoCelulasCep_(dados.cep)) + '\n  ' + esp(19.5) + '\n  ' +
    tab(489.5, linha([[59.1, 'Município', L], [232.4, esc(val(dados.cidade.municipio)), V], [25, 'UF', L], [173, esc(val(dados.cidade.uf)), V]], 22.5)) + '\n  ' + esp(26.5) + '\n  ' +
    tab(489.5, linha([[30.85, 'DDD', L], [31.5, esc(dados.tel.ddd), V], [51, 'Telefone', L], [90.6, esc(dados.tel.numero), V], [30.85, 'DDD', L], [43.55, esc(dados.tel.ddd), V], [33.75, 'FAX', L], [177.4, esc(dados.tel.numero), V]], 23)) + '\n  ' + esp(24) + '\n  ' +
    tab(489.5, linha([[138, 'Endereço eletrônico (e-mail)', V], [351.5, '-', V]], 22.5)) + '\n  ' + esp(40.5) + '\n  ' +
    item('08', 'Descrição das Mercadorias Exportadas (<span class="vermelho">Quando possível preencher com todas as informações</span>)') + '\n' +
    '  <table style="width:489.5pt"><colgroup><col style="width:173.95pt"><col style="width:227.4pt"><col style="width:88.15pt"></colgroup>\n    <tr>' +
    cabec(173.95, 'Nome Produto ou matéria–prima') + cabec(227.4, 'Natureza da mercadoria /Estágio de Fabricação') + cabec(88.15, 'QUANTIDADE EXPORTADA') + '</tr>\n    ' + itens + '\n  </table>\n  ' + esp(25.5) + '\n' +
    '  <div class="inst">\n    <p class="tt">Forma de preenchimento</p>\n    <p>Item 2 – Preencha como número do conhecimento de carga (MAWB ou HAWB);</p>\n' +
    '    <p>Item 3 – Preencha com o número do Comunicado especial (CE) ou do Comunicado especial específico (CEE) emitido pela ANVISA;</p>\n    <p>Item 4 – Preencha com a finalidade de importação;</p>\n' +
    '    <p>Item 5 – Preencha com a classe do produto;</p>\n    <p>Item 6 – Identificar com o nome completo do destinatário da carga/encomenda no exterior;</p>\n    <p>Item 7 – Preencher com o endereço completo do destinatário no exterior;</p>\n' +
    '    <p>Item 8 – Descrever livremente da melhor forma possível cada item solicitado da característica do produto importado, separando-os por hífen; O estágio de fabricação encontra-se delimitado abaixo de Natureza do produto.</p>\n  </div>\n</div>\n';
  var pagina3 = '<div class="pag">\n  ' + esp(21) + '\n  <div class="inst">\n' +
    '    <p class="tt">Classes de Produtos</p>\n    <ol><li>Células e tecidos;</li><li>Material biológico humano;</li><li>Produto de terapia avançada investigacional.</li></ol>\n' +
    '    <p class="tt">Finalidades de Exportação</p>\n    <ol><li>Diagnóstico laboratorial;</li><li>Pesquisa científica;</li><li>Pesquisa clínica;</li><li>Terapia avançada investigacional;</li></ol>\n' +
    '    <p class="tt">Natureza da mercadoria/Estágio de Fabricação</p>\n    <ol><li>Produto acabado;</li><li>Amostras.</li></ol>\n  </div>\n</div>\n';
  return '<!doctype html>\n<html lang="pt-BR"><head><meta charset="utf-8"><title>Petição de Fiscalização e Liberação Sanitária - Exportação</title>\n<style>\n' + estilo + '\n</style></head><body>\n' + pagina1 + pagina2 + pagina3 + '</body></html>';
}

/**
 * Gera o HTML do formulário a partir do registro. Com erros (sem AWB, sem N° do CE, courier sem razão social
 * ou CNPJ, mais de 6 materiais...) nao gera e explica. Avisos (ex.: laboratorio sem telefone) nao bloqueiam.
 */
function transportePeticaoGerar_(registro, fontes) {
  var dados = transportePeticaoDados_(registro, fontes);
  if (dados.erros.length) return { ok: false, erros: dados.erros, avisos: dados.avisos };
  return { ok: true, html: transportePeticaoHtml_(dados), avisos: dados.avisos, erros: [] };
}
