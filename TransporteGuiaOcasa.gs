/**
 * Guia (AWB) da OCASA no passo AWB: le o PDF original, confere com o envio e guarda o arquivo.
 *
 * A OCASA manda um e-mail automatico (OCASAdigital@ocasa.com) com o PDF assim que a guia e gerada no site dela.
 * O app procura esse e-mail no Gmail de quem esta preparando o envio; sem ele, a pessoa anexa o PDF. O numero sai da
 * propria guia, sem digitacao. Estudo, destino ou temperatura diferentes bloqueiam; data, caixa e CEP so avisam.
 * Ver docs/TRANSPORTE_GUIA_OCASA.md. A regra de quando a guia falta fica em TransporteEnvio.gs (transporteGuiaPendente_).
 */
var TRANSPORTE_GUIA_REMETENTE_ = 'ocasadigital@ocasa.com';
var TRANSPORTE_GUIA_BUSCA_DIAS_ = 30;
var TRANSPORTE_GUIA_MAX_BYTES_ = 10 * 1024 * 1024;
// PDFs lidos por busca (cada um tem ~2 MB): a filtragem por assunto deixa poucos candidatos.
var TRANSPORTE_GUIA_MAX_PDFS_ = 5;
// Outras guias do estudo mostradas so como informacao: ate 7 dias da data do envio.
var TRANSPORTE_GUIA_OUTRAS_DIAS_ = 7;

/* ---------- Leitura do PDF ---------- */

// Descompacta um fluxo zlib (RFC 1950/1951) de um texto ISO-8859-1. Utilities.ungzip nao le zlib.
var TRANSPORTE_GUIA_LEN_BASE_ = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
var TRANSPORTE_GUIA_LEN_EXTRA_ = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
var TRANSPORTE_GUIA_DIST_BASE_ = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
var TRANSPORTE_GUIA_DIST_EXTRA_ = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
var TRANSPORTE_GUIA_ORDEM_CODIGOS_ = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

function transporteGuiaHuffman_(tamanhos) {
  var contagem = [], inicio = [0, 0], simbolos = [], i;
  for (i = 0; i < 16; i++) contagem[i] = 0;
  tamanhos.forEach(function(t) { contagem[t]++; });
  contagem[0] = 0;
  for (i = 1; i < 15; i++) inicio[i + 1] = inicio[i] + contagem[i];
  tamanhos.forEach(function(t, simbolo) { if (t) simbolos[inicio[t]++] = simbolo; });
  return { contagem: contagem, simbolos: simbolos };
}

function transporteGuiaInflar_(texto, pos, limite) {
  var reserva = 0, nBits = 0, saida = [], i, ultimo;
  function bits(n) {
    while (nBits < n) {
      if (pos >= texto.length) throw new Error('Fluxo incompleto.');
      reserva |= (texto.charCodeAt(pos++) & 255) << nBits;
      nBits += 8;
    }
    var valor = reserva & ((1 << n) - 1);
    reserva >>>= n;
    nBits -= n;
    return valor;
  }
  function simbolo(arvore) {
    var codigo = 0, primeiro = 0, indice = 0;
    for (var n = 1; n < 16; n++) {
      codigo |= bits(1);
      var quantos = arvore.contagem[n];
      if (codigo - quantos < primeiro) return arvore.simbolos[indice + codigo - primeiro];
      indice += quantos;
      primeiro = (primeiro + quantos) << 1;
      codigo <<= 1;
    }
    throw new Error('Código inválido.');
  }
  function arvoresDinamicas() {
    var nLit = bits(5) + 257, nDist = bits(5) + 1, nCod = bits(4) + 4, curtos = [], tamanhos = [], k;
    for (k = 0; k < 19; k++) curtos[k] = 0;
    for (k = 0; k < nCod; k++) curtos[TRANSPORTE_GUIA_ORDEM_CODIGOS_[k]] = bits(3);
    var arvore = transporteGuiaHuffman_(curtos);
    while (tamanhos.length < nLit + nDist) {
      var s = simbolo(arvore);
      if (s < 16) { tamanhos.push(s); continue; }
      var valor = s === 16 ? (tamanhos[tamanhos.length - 1] || 0) : 0;
      var vezes = s === 16 ? 3 + bits(2) : (s === 17 ? 3 + bits(3) : 11 + bits(7));
      while (vezes--) tamanhos.push(valor);
    }
    return { lit: transporteGuiaHuffman_(tamanhos.slice(0, nLit)), dist: transporteGuiaHuffman_(tamanhos.slice(nLit, nLit + nDist)) };
  }
  function arvoresFixas() {
    var lit = [], dist = [], k;
    for (k = 0; k < 288; k++) lit[k] = k < 144 ? 8 : (k < 256 ? 9 : (k < 280 ? 7 : 8));
    for (k = 0; k < 30; k++) dist[k] = 5;
    return { lit: transporteGuiaHuffman_(lit), dist: transporteGuiaHuffman_(dist) };
  }
  pos += 2; // cabecalho zlib
  do {
    ultimo = bits(1);
    var tipo = bits(2);
    if (tipo === 3) throw new Error('Bloco inválido.');
    if (tipo === 0) {
      reserva = 0; nBits = 0;
      var n = (texto.charCodeAt(pos) & 255) | ((texto.charCodeAt(pos + 1) & 255) << 8);
      pos += 4;
      if (pos + n > texto.length || saida.length + n > limite) throw new Error('Fluxo inválido.');
      while (n--) saida.push(texto.charCodeAt(pos++) & 255);
      continue;
    }
    var arvores = tipo === 1 ? arvoresFixas() : arvoresDinamicas();
    for (;;) {
      var s = simbolo(arvores.lit);
      if (s === 256) break;
      if (s < 256) saida.push(s);
      else {
        s -= 257;
        var tamanho = TRANSPORTE_GUIA_LEN_BASE_[s] + bits(TRANSPORTE_GUIA_LEN_EXTRA_[s]);
        var d = simbolo(arvores.dist);
        var distancia = TRANSPORTE_GUIA_DIST_BASE_[d] + bits(TRANSPORTE_GUIA_DIST_EXTRA_[d]);
        if (!(tamanho > 0) || !(distancia > 0) || distancia > saida.length) throw new Error('Repetição inválida.');
        while (tamanho--) saida.push(saida[saida.length - distancia]);
      }
      if (saida.length > limite) throw new Error('Fluxo grande demais.');
    }
  } while (!ultimo);
  var partes = [];
  for (i = 0; i < saida.length; i += 8192) partes.push(String.fromCharCode.apply(null, saida.slice(i, i + 8192)));
  return partes.join('');
}

/**
 * Campos preenchidos da guia: [{ x, y, texto }]. O PDF da OCASA e um formulario achatado (iText): cada campo e um
 * desenho proprio (/FmN), com o texto literal, posicionado pelo conteudo da pagina. Fontes e imagens nao sao abertas.
 */
function transporteGuiaCamposPdf_(pdf) {
  if (pdf.slice(0, 5) !== '%PDF-') throw new Error('O arquivo não é um PDF.');
  var formularios = {}, objetos = {}, conteudo = '', m;
  var abertura = /(?:^|[\r\n])(\d{1,9}) 0 obj\s*/g;
  while ((m = abertura.exec(pdf))) {
    var inicio = abertura.lastIndex;
    var fluxo = pdf.indexOf('stream', inicio);
    var fim = pdf.indexOf('endobj', inicio);
    if (fim < 0) fim = pdf.length;
    if (fluxo < 0 || fim < fluxo) { objetos[m[1]] = pdf.slice(inicio, fim); continue; }
    var dicionario = pdf.slice(inicio, fluxo);
    var tamanho = Number((/\/Length (\d{1,9})(?!\d| 0 R)/.exec(dicionario) || [])[1]) || 0;
    var dados = fluxo + 6;
    if (pdf.charAt(dados) === '\r') dados++;
    if (pdf.charAt(dados) === '\n') dados++;
    abertura.lastIndex = dados + tamanho;
    // Campos e conteudo que os posiciona sao pequenos; fontes, imagens e o desenho do modelo passam disso.
    if (!tamanho || tamanho > 20000 || dicionario.indexOf('/FlateDecode') < 0 || /\/(Image|XRef|Length1)\b/.test(dicionario)) continue;
    var aberto = transporteGuiaInflar_(pdf, dados, 500000);
    if (/\/Subtype\s*\/Form\b/.test(dicionario)) formularios[m[1]] = aberto;
    else if (dicionario.indexOf('/ObjStm') >= 0) {
      var primeiro = Number((/\/First (\d{1,9})/.exec(dicionario) || [])[1]) || 0;
      var indice = aberto.slice(0, primeiro).trim().split(/\s+/).map(Number);
      for (var i = 0; i + 1 < indice.length; i += 2) {
        objetos[indice[i]] = aberto.slice(primeiro + indice[i + 1], i + 3 < indice.length ? primeiro + indice[i + 3] : aberto.length);
      }
    } else if (/\/Fm\d{1,6} Do/.test(aberto)) conteudo += '\n' + aberto;
  }
  var nomes = {};
  Object.keys(objetos).forEach(function(id) {
    var ref = /\/(Fm\d{1,6}) (\d{1,9}) 0 R/g, r;
    while ((r = ref.exec(objetos[id]))) nomes[r[1]] = r[2];
  });
  var campos = [];
  var posicao = /1 0 0 1 (-?[\d.]{1,12}) (-?[\d.]{1,12}) cm\s{1,4}\/(Fm\d{1,6}) Do/g;
  while ((m = posicao.exec(conteudo))) {
    var partes = [];
    var literal = /\(((?:\\[\s\S]|[^\\()])*)\)\s{0,4}Tj/g, l;
    while ((l = literal.exec(formularios[nomes[m[3]]] || ''))) {
      partes.push(l[1].replace(/\\([0-7]{3}|[\s\S])/g, function(_todo, v) { return v.length === 3 ? String.fromCharCode(parseInt(v, 8)) : v; }));
    }
    var texto = partes.join(' ').replace(/\s+/g, ' ').trim();
    if (texto) campos.push({ x: Number(m[1]), y: Number(m[2]), texto: texto });
  }
  return campos;
}

// Posicao de cada campo na via de cima (a guia repete os dados na de baixo). Iguais nas guias de 07/12/2026.
var TRANSPORTE_GUIA_POSICOES_ = {
  data: [271.76, 763.63], awb: [397.87, 763.26], empresa: [294.82, 739.74], endereco: [292.58, 693.74],
  cidade: [293.05, 670.56], cep: [494.79, 670.13], protocolo: [299.12, 579.38], servico: [18.68, 578.94], instrucoes: [19.98, 542.89]
};

/** Dados da guia a partir do PDF (texto ISO-8859-1), ou null se nao for a guia original ou o modelo mudou. */
function transporteGuiaLerPdf_(pdf) {
  var campos;
  try {
    campos = transporteGuiaCamposPdf_(String(pdf || ''));
  } catch (erro) {
    Logger.log('Guia da OCASA nao lida.');
    return null;
  }
  var guia = {};
  Object.keys(TRANSPORTE_GUIA_POSICOES_).forEach(function(nome) {
    var p = TRANSPORTE_GUIA_POSICOES_[nome];
    var achado = campos.filter(function(c) { return Math.abs(c.x - p[0]) < 4 && Math.abs(c.y - p[1]) < 4; })[0];
    guia[nome] = achado ? achado.texto : '';
  });
  guia.awb = guia.awb.replace(/\s/g, '').toUpperCase();
  guia.data = transporteGuiaData_(guia.data);
  // Sem o numero ou sem os campos que bloqueiam, a conferencia nao valeria: trata como nao lida.
  if (!TRANSPORTE_GUIA_AWB_RE_.test(guia.awb) || !guia.cidade || !guia.protocolo || !guia.servico) return null;
  return guia;
}

// dd/MM/yyyy ou yyyy/MM/dd -> yyyy-MM-dd.
function transporteGuiaData_(texto) {
  var br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(texto || '').trim());
  if (br) return br[3] + '-' + br[2] + '-' + br[1];
  var iso = /^(\d{4})[/-](\d{2})[/-](\d{2})/.exec(String(texto || '').trim());
  return iso ? iso[1] + '-' + iso[2] + '-' + iso[3] : '';
}

// Assunto: "2026/12/08 - IQVIA LABORATORIES - J6E-MC-KWAN - Frozen Sample Weekday - PK2AAA000001". A empresa do assunto
// e a da conta, nao o destinatario (guias para a DASA trazem IQVIA): nao serve para conferir o destino.
function transporteGuiaLerAssunto_(assunto) {
  var partes = String(assunto || '').trim().split(' - ').map(function(p) { return p.trim(); });
  var awb = String(partes[partes.length - 1] || '').toUpperCase();
  if (partes.length < 5 || !TRANSPORTE_GUIA_AWB_RE_.test(awb)) return null;
  return { awb: awb, data: transporteGuiaData_(partes[0]), protocolo: partes[2], servico: partes.slice(3, -1).join(' - '),
    empresa: '', endereco: '', cidade: '', cep: '', instrucoes: '' };
}

/* ---------- Conferencia ---------- */

function transporteGuiaCompacto_(valor) {
  return transporteNorm_(valor).replace(/[^a-z0-9]/g, '');
}

function transporteGuiaTemperatura_(guia) {
  function ler(texto) {
    var n = transporteNorm_(texto);
    if (/frozen|congel/.test(n)) return 'CONGELADO';
    if (/refrig/.test(n)) return 'REFRIGERADO';
    return /ambient/.test(n) ? 'AMBIENTE' : '';
  }
  return ler(guia.servico) || ler(guia.instrucoes);
}

function transporteGuiaConferirDestino_(guia, registro) {
  var item = { campo: 'destino', rotulo: 'Destino', envio: String(registro.destino || '').trim(), guia: [guia.empresa, guia.cidade].filter(Boolean).join(', ') };
  var lab = transporteLabCentralByDestino_(registro.destino);
  if (!guia.cidade) return [Object.assign(item, { estado: 'aviso', texto: 'Não foi possível ler o destino na guia. Abra o PDF e confira.' })];
  if (!lab) return [Object.assign(item, { estado: 'aviso', texto: 'O destino do envio não está no cadastro de laboratórios. Confira na guia.' })];
  var cidadeGuia = transporteGuiaCompacto_(guia.cidade);
  // "Valencia, CA", "Covington, Ohio - KY": so a cidade, antes da virgula.
  var cidadeIgual = !!cidadeGuia && cidadeGuia === transporteGuiaCompacto_(String(lab.cidade || '').split(',')[0]);
  var cepGuia = transporteGuiaCompacto_(guia.cep), cepLab = transporteGuiaCompacto_(lab.cep);
  var cepIgual = !!cepGuia && cepGuia === cepLab;
  var empresaGuia = transporteNorm_(guia.empresa).split(/[^a-z0-9]+/)[0];
  var empresaIgual = !!empresaGuia && transporteNorm_(String(lab.nomeCompleto || '') + ' ' + String(lab.nomeAbreviado || '')).split(/[^a-z0-9]+/).indexOf(empresaGuia) >= 0;
  if (!cepIgual && !(cidadeIgual && empresaIgual)) return [Object.assign(item, { estado: 'erro' })];
  var itens = [Object.assign(item, { estado: 'ok' })];
  if (cepGuia && cepLab && !cepIgual) {
    itens.push({ campo: 'cep', rotulo: 'Endereço', estado: 'aviso', guia: [guia.endereco, 'CEP ' + guia.cep].filter(Boolean).join(', '),
      envio: [String(lab.endereco || '').trim(), 'CEP ' + lab.cep].filter(Boolean).join(', '), texto: 'Endereço diferente do cadastro do laboratório.' });
  }
  return itens;
}

/**
 * Confere a guia com o envio. Devolve { itens: [{ campo, rotulo, estado: ok|aviso|erro, guia, envio, texto }], bloqueia }.
 * Estudo, destino e temperatura diferentes: erro (bloqueia). Data, caixa Sepio e CEP diferentes, ou campo ilegivel: aviso.
 */
function transporteGuiaConferir_(guia, registro) {
  var itens = [];
  var codigos = transporteProjetoAliases_(registro.protocolo).map(transporteGuiaCompacto_).filter(Boolean);
  itens.push({ campo: 'estudo', rotulo: 'Estudo', guia: guia.protocolo, envio: String(registro.protocolo || '').trim(),
    estado: codigos.indexOf(transporteGuiaCompacto_(guia.protocolo)) >= 0 ? 'ok' : 'erro' });
  itens = itens.concat(transporteGuiaConferirDestino_(guia, registro));
  var temperatura = transporteGuiaTemperatura_(guia);
  var esperada = transporteNormalizeTemperaturaFromCodex_(registro.temperatura);
  itens.push({ campo: 'temperatura', rotulo: 'Temperatura', guia: temperatura || guia.servico, envio: esperada,
    estado: !temperatura ? 'aviso' : (esperada.split(' + ').indexOf(temperatura) >= 0 ? 'ok' : 'erro'),
    texto: temperatura ? '' : 'A guia não diz a temperatura de forma reconhecida. Confira.' });
  var dataEnvio = String(registro.dataEnvio || '').slice(0, 10);
  // Reagendamento com a mesma AWB: a guia segue com a data antiga ate a OCASA ajustar o site dela pelo e-mail.
  var awbAvisada = normalizarAwbCourier_(registro.reagendaAwb);
  var dataAntiga = !!guia.data && guia.data === registro.reagendaDe && !!awbAvisada &&
    awbAvisada === normalizarAwbCourier_(registro.awb) && awbAvisada === normalizarAwbCourier_(guia.awb);
  itens.push({ campo: 'data', rotulo: 'Data', guia: transportePeticionamentoDataBr_(guia.data), envio: transportePeticionamentoDataBr_(dataEnvio),
    estado: guia.data && guia.data === dataEnvio ? 'ok' : 'aviso', texto: guia.data === dataEnvio ? '' : (dataAntiga ? 'A guia ainda tem a data antiga, o que é esperado no reagendamento. A OCASA ajusta a data depois do seu e-mail; pode continuar.' : 'A guia foi gerada para outra data. Confira antes de continuar.') });
  var sepioGuia = /sepio/i.test(guia.servico + ' ' + guia.instrucoes);
  var sepioEnvio = !!(registro.caixaTransporte && registro.caixaTransporte.tipoCaixa === 'SEPIO');
  // So com o PDF lido (o assunto do e-mail nao traz as instrucoes).
  if (guia.instrucoes && (sepioGuia || sepioEnvio)) {
    itens.push({ campo: 'caixa', rotulo: 'Caixa', guia: sepioGuia ? 'Sepio' : 'Sem caixa Sepio', envio: sepioEnvio ? 'Sepio' : 'Sem caixa Sepio',
      estado: sepioGuia === sepioEnvio ? 'ok' : 'aviso', texto: sepioGuia === sepioEnvio ? '' : 'A caixa pedida na guia é diferente da prevista no envio.' });
  }
  return { itens: itens, bloqueia: itens.some(function(i) { return i.estado === 'erro'; }) };
}

/* ---------- E-mail da OCASA ---------- */

// Mensagem do remetente da OCASA com o PDF da guia: { messageId, assunto: dados do assunto, pdf: anexo } ou null.
function transporteGuiaDaMensagem_(mensagem) {
  var remetente = String(mensagem.getFrom() || '').toLowerCase();
  var endereco = (/<([^<>]+)>\s*$/.exec(remetente) || [null, remetente])[1].trim();
  if (endereco !== TRANSPORTE_GUIA_REMETENTE_) return null;
  var assunto = transporteGuiaLerAssunto_(mensagem.getSubject());
  return assunto ? { messageId: String(mensagem.getId()), assunto: assunto, mensagem: mensagem } : null;
}

function transporteGuiaBuscarMensagens_(termo) {
  // So letras, numeros, ponto e hifen: o termo vem do cadastro e entra entre aspas na busca.
  termo = String(termo || '').replace(/[^A-Za-z0-9.\- ]/g, ' ').trim();
  if (!termo) return [];
  var conversas = GmailApp.search('from:' + TRANSPORTE_GUIA_REMETENTE_ + ' newer_than:' + TRANSPORTE_GUIA_BUSCA_DIAS_ + 'd "' + termo + '"', 0, 40);
  if (!conversas.length) return [];
  var vistos = {};
  var achados = [];
  GmailApp.getMessagesForThreads(conversas).forEach(function(mensagens) {
    mensagens.forEach(function(mensagem) {
      var item = transporteGuiaDaMensagem_(mensagem);
      if (item && !vistos[item.assunto.awb]) { vistos[item.assunto.awb] = true; achados.push(item); }
    });
  });
  return achados;
}

// Completa o item com o PDF: guia (dados do PDF ou, se ilegivel, os do assunto), lido e blob.
function transporteGuiaAbrirMensagem_(item) {
  var anexo = item.mensagem.getAttachments({ includeInlineImages: false }).filter(function(a) { return /\.pdf$/i.test(String(a.getName() || '')); })[0] || null;
  var lida = anexo && anexo.getSize() <= TRANSPORTE_GUIA_MAX_BYTES_ ? transporteGuiaLerPdf_(anexo.getDataAsString('ISO-8859-1')) : null;
  // PDF de outra guia no mesmo e-mail nao e esperado: fica como nao lido, com os dados do assunto.
  if (lida && lida.awb !== item.assunto.awb) lida = null;
  return { messageId: item.messageId, guia: lida || item.assunto, lida: !!lida, anexo: anexo };
}

// AWBs que ja sao de outro envio: historico permanente e as escolhidas no passo AWB ainda nao reservadas (a reserva e no Gerar).
function transporteGuiaAwbsDeOutros_(agendaId, slot) {
  var usadas = {};
  var dono = agendaAwbOwner_(agendaId, slot);
  var historico = getCodexSpreadsheet_().getSheetByName('AWB_Utilizadas');
  if (historico && historico.getLastRow() > 1) {
    historico.getRange(2, 1, historico.getLastRow() - 1, 2).getValues().forEach(function(l) {
      if (String(l[1] || '') !== dono) usadas[normalizarAwbCourier_(l[0])] = true;
    });
  }
  var registros = transporteRegistrosSheetLeitura_();
  if (registros && registros.getLastRow() > 1) {
    var chave = transporteRegistroChave_(agendaId, slot).chave;
    registros.getRange(2, 1, registros.getLastRow() - 1, 4).getValues().forEach(function(l) {
      var awb = (/"awb":"([^"]+)"/.exec(String(l[3] || '')) || [])[1];
      if (awb && String(l[0]) !== chave) usadas[normalizarAwbCourier_(awb)] = true;
    });
  }
  return usadas;
}

function transporteGuiaParaTela_(aberta, conferencia) {
  return { messageId: aberta.messageId || '', awb: aberta.guia.awb, lida: aberta.lida, itens: conferencia.itens, bloqueia: conferencia.bloqueia };
}

// Execucao ja autorizada: cadastros lidos uma vez, sem refazer a autorizacao (como em getTransporteFormularioAnvisa).
function transporteGuiaComMemo_(acao) {
  var anterior = TRANSPORTE_ABERTURA_MEMO_;
  TRANSPORTE_ABERTURA_MEMO_ = {};
  try {
    return acao();
  } finally {
    TRANSPORTE_ABERTURA_MEMO_ = anterior;
  }
}

function transporteGuiaAssertOcasa_(registro) {
  if (!registro) throw new Error('Abra o envio antes de conferir a guia.');
  if (transporteNormalizeCourierFromCodex_(registro.courier) !== 'OCASA') throw new Error('A conferência da guia vale só para a OCASA.');
}

/**
 * RPC do passo AWB: procura no Gmail de quem prepara as guias da OCASA que servem a este envio. So leitura.
 * guias: conferem em estudo, temperatura, data e destino (ou a AWB ja informada, com as diferencas).
 * outras: guias do mesmo estudo, sem uso, que nao servem a este envio (numero e motivo).
 */
function buscarGuiaOcasaTransporteEnvio(agendaId, slot) {
  // Etapas no log ([CODEX_PERF] buscarGuiaOcasaTransporteEnvio): so nome e duracao.
  var lap = transporteLapStart_('buscarGuiaOcasaTransporteEnvio');
  transporteAssertOperador_();
  var registro = transporteRegistroLerPontual_(agendaId, slot).registro;
  transporteGuiaAssertOcasa_(registro);
  lap('registro');
  return transporteGuiaComMemo_(function() {
    var atual = codexCourierNormalizeAwb_(registro.awb, 'OCASA');
    var guias = [];
    var outras = [];
    if (atual) {
      var daAtual = transporteGuiaBuscarMensagens_(atual).filter(function(i) { return i.assunto.awb === atual; })[0];
      lap('gmail_awb');
      if (daAtual) {
        var aberta = transporteGuiaAbrirMensagem_(daAtual);
        guias.push(transporteGuiaParaTela_(aberta, transporteGuiaConferir_(aberta.guia, registro)));
      }
      lap('pdf_awb');
      // A AWB informada prevalece: outra guia so interessa se esta nao apareceu ou nao confere.
      if (guias.length && !guias[0].bloqueia) return { ok: true, awbAtual: atual, guias: guias, outras: [] };
    }
    var entreParenteses = /\(([^()]+)\)\s*$/.exec(String(registro.protocolo || ''));
    var itens = transporteGuiaBuscarMensagens_(entreParenteses ? entreParenteses[1] : registro.protocolo).filter(function(i) { return i.assunto.awb !== atual; });
    lap('gmail_estudo', itens.length);
    var usadas = itens.length ? transporteGuiaAwbsDeOutros_(agendaId, slot) : {};
    lap('usadas');
    var dataEnvio = String(registro.dataEnvio || '').slice(0, 10);
    var lidos = 0;
    itens.forEach(function(item) {
      if (usadas[item.assunto.awb]) return;
      var dias = Math.abs(Date.parse(item.assunto.data) - Date.parse(dataEnvio)) / 86400000;
      var previa = transporteGuiaConferir_(item.assunto, registro).itens;
      var estado = {};
      previa.forEach(function(p) { estado[p.campo] = p; });
      if (estado.estudo.estado === 'erro' || !(dias <= TRANSPORTE_GUIA_OUTRAS_DIAS_)) return;
      var motivo = estado.temperatura.estado === 'erro' ? estado.temperatura.guia : (estado.data.estado !== 'ok' ? 'data ' + estado.data.guia : '');
      if (motivo) { outras.push({ awb: item.assunto.awb, motivo: motivo }); return; }
      if (lidos++ >= TRANSPORTE_GUIA_MAX_PDFS_) return;
      var lida = transporteGuiaAbrirMensagem_(item);
      var conferencia = transporteGuiaConferir_(lida.guia, registro);
      if (!conferencia.bloqueia) { guias.push(transporteGuiaParaTela_(lida, conferencia)); return; }
      var diferente = conferencia.itens.filter(function(c) { return c.estado === 'erro'; })[0];
      outras.push({ awb: lida.guia.awb, motivo: diferente.rotulo.toLowerCase() + ' ' + diferente.guia });
    });
    lap('pdfs', lidos);
    return { ok: true, awbAtual: atual, guias: guias, outras: outras.slice(0, 4) };
  });
}

/* ---------- Usar a guia ---------- */

function transporteGuiaDoArquivo_(arquivo) {
  var bytes;
  try {
    bytes = Utilities.base64Decode(String(arquivo.base64 || ''));
  } catch (erro) {
    throw new Error('Não foi possível ler o arquivo. Escolha-o de novo.', { cause: erro });
  }
  if (!bytes || !bytes.length) throw new Error('O arquivo está vazio. Escolha-o de novo.');
  if (bytes.length > TRANSPORTE_GUIA_MAX_BYTES_) throw new Error('O arquivo passa de 10 MB. Escolha o PDF original da OCASA.');
  var blob = Utilities.newBlob(bytes, 'application/pdf', 'guia.pdf');
  var guia = transporteGuiaLerPdf_(blob.getDataAsString('ISO-8859-1'));
  return guia ? { guia: guia, lida: true, anexo: blob } : null;
}

// AWB gravada na Agenda para este transporte ('' se vazia). Ela prevalece: o Transporte nunca a sobrescreve.
function transporteGuiaAwbDaAgenda_(agendaId, slot) {
  var i = AGENDA_CFG.idx;
  var cfg = { '1': i.c1, '2': i.c2, '3': i.c3, '4': i.c4 }[String(slot)];
  if (!cfg) return '';
  var agenda = getAgendaSheet_();
  var linha = encontrarLinhaPorId(agenda, agendaId);
  return linha ? codexCourierNormalizeAwb_(agenda.getRange(linha, cfg.awb + 1).getValue(), 'OCASA') : '';
}

// Guarda o PDF na pasta dos documentos. Falha aqui nao impede o preparo: a guia segue conferida, sem o arquivo.
function transporteGuiaGuardar_(registro, aberta) {
  if (!aberta.anexo) return null;
  try {
    var nome = 'Guia_OCASA_' + aberta.guia.awb + '.pdf';
    var blob = Utilities.newBlob(aberta.anexo.getBytes(), 'application/pdf', nome);
    return { id: String(transportePdfDestinationFolder_(registro.protocolo).createFile(blob).getId()), nome: nome };
  } catch (erro) {
    Logger.log('Guia da OCASA nao guardada no Drive.');
    return null;
  }
}

/**
 * RPC do passo AWB: confere de novo no servidor, guarda o PDF e grava a AWB da guia no envio.
 * origem: { messageId } (guia achada no e-mail), { arquivo: { base64 } } (PDF anexado) ou { awb, semConferencia }
 * (numero digitado: procura a guia no e-mail; sem ela, so grava com semConferencia).
 * Recusa de conferencia nao e excecao: { ok: false, guia?, semGuia?, corrigirAgenda?, mensagem }.
 */
function usarGuiaOcasaTransporteEnvio(agendaId, slot, versao, origem) {
  var lap = transporteLapStart_('usarGuiaOcasaTransporteEnvio');
  var usuario = transporteEnvioUsuario_(transporteAssertOperador_());
  origem = origem && typeof origem === 'object' ? origem : {};
  var lido = transporteRegistroLer_(agendaId, slot);
  transporteGuiaAssertOcasa_(lido.registro);
  if (lido.versao !== Number(versao)) throw transporteRegistroErro_('TRANSPORTE_REGISTRO_VERSAO', 'Este transporte foi alterado por outra pessoa. Recarregue antes de continuar.');
  transporteEnvioConferirDonoLido_(lido, usuario, new Date());
  if (lido.registro.pdfArquivoId) throw new Error('Os documentos deste transporte já foram gerados com a AWB atual. Para trocá-la, corrija na Agenda.');
  lap('registro');
  return transporteGuiaComMemo_(function() {
    var registro = lido.registro;
    var aberta = null;
    var awb = '';
    if (origem.arquivo) {
      aberta = transporteGuiaDoArquivo_(origem.arquivo);
      if (!aberta) return { ok: false, mensagem: 'Este arquivo não é o PDF original da guia da OCASA, ou o modelo dela mudou. Guia impressa e digitalizada não pode ser lida. Use o PDF do e-mail da OCASA ou baixe-o no site dela, em Lista de AWB.' };
    } else if (origem.messageId) {
      var item = transporteGuiaDaMensagem_(GmailApp.getMessageById(String(origem.messageId)));
      if (!item) throw new Error('E-mail da OCASA não reconhecido. Procure a guia de novo.');
      aberta = transporteGuiaAbrirMensagem_(item);
    } else {
      awb = codexCourierNormalizeAwb_(origem.awb, 'OCASA');
      if (!TRANSPORTE_GUIA_AWB_RE_.test(awb)) return { ok: false, mensagem: codexCourierAwbValidationMessage_('OCASA') };
      var achado = transporteGuiaBuscarMensagens_(awb).filter(function(i) { return i.assunto.awb === awb; })[0];
      if (achado) aberta = transporteGuiaAbrirMensagem_(achado);
      else if (origem.semConferencia !== true) {
        return { ok: false, semGuia: true, awb: awb, mensagem: 'Não encontrei a guia ' + awb + ' no seu e-mail. Confira letra por letra: é fácil trocar o número 1 pela letra I e o zero pela letra O.' };
      }
    }
    lap('guia');
    var conferencia = aberta ? transporteGuiaConferir_(aberta.guia, registro) : null;
    if (conferencia && conferencia.bloqueia) {
      return { ok: false, guia: transporteGuiaParaTela_(aberta, conferencia), mensagem: 'A guia ' + aberta.guia.awb + ' não é deste envio.' };
    }
    if (aberta) awb = aberta.guia.awb;
    var daAgenda = transporteGuiaAwbDaAgenda_(agendaId, slot);
    if (daAgenda && daAgenda !== awb) {
      return { ok: false, corrigirAgenda: true, mensagem: 'A Agenda já traz a AWB ' + daAgenda + ' para este transporte, e a guia é a ' + awb + '. Corrija a AWB na Agenda e volte.' };
    }
    if (transporteGuiaAwbsDeOutros_(agendaId, slot)[awb]) return { ok: false, mensagem: 'A AWB ' + awb + ' já é de outro envio. Confira qual guia é a deste transporte.' };
    var aviso = transporteAwbAviso_(Object.assign({}, registro, { awb: awb }));
    if (aviso && aviso.text) return { ok: false, mensagem: String(aviso.text) };
    lap('awb_livre');
    // A mesma guia ja guardada (a Agenda mudou e a conferencia foi refeita): nao cria outro arquivo.
    var arquivo = null;
    if (aberta) {
      arquivo = registro.guiaArquivoId && registro.guiaArquivoNome === 'Guia_OCASA_' + awb + '.pdf'
        ? { id: registro.guiaArquivoId, nome: registro.guiaArquivoNome } : transporteGuiaGuardar_(registro, aberta);
    }
    lap('drive');
    var salvo = transporteEnvioSalvar_(agendaId, slot, versao, { awb: awb }, 'gerar', usuario, function(novo) {
      TRANSPORTE_ENVIO_CAMPOS_GUIA_.forEach(function(campo) { delete novo[campo]; });
      novo.guiaChave = transporteGuiaChave_(novo);
      novo.guiaConferida = aberta && aberta.lida ? 'sim' : (aberta ? 'parcial' : 'nao');
      if (arquivo) { novo.guiaArquivoId = arquivo.id; novo.guiaArquivoNome = arquivo.nome; }
      // O passo AWB sai da lista so agora, com a guia resolvida: o numero do passo e refeito.
      transporteEnvioMarcarPasso_(novo, 'gerar');
    }, { lido: lido });
    lap('gravar');
    return { ok: true, versao: salvo.versao, passo: 'gerar', passos: salvo.passos, registro: salvo.registro, perdeuPreparo: !!salvo.perdeuPreparo,
      aviso: aberta && !arquivo ? 'A guia foi conferida, mas o PDF não pôde ser guardado no Drive. Ela não irá no rascunho da OCASA nem no e-mail de peticionamento.' : '' };
  });
}

/* ---------- Guia nos e-mails (pedido de coleta e peticionamento) ---------- */

// Guia guardada, para seguir no rascunho do pedido de coleta e no e-mail de peticionamento. Sem ela os e-mails saem do
// mesmo jeito: o passo Enviar pede para anexa-la e o peticionamento diz que ela nao foi.
function transporteGuiaBlob_(registro) {
  var id = String(registro.guiaArquivoId || '').trim();
  if (!id || registro.guiaArquivoNome !== 'Guia_OCASA_' + codexCourierNormalizeAwb_(registro.awb, 'OCASA') + '.pdf') return null;
  try {
    return DriveApp.getFileById(id).getBlob().setName(registro.guiaArquivoNome);
  } catch (erro) {
    Logger.log('Guia da OCASA nao encontrada no Drive.');
    return null;
  }
}

// Guia que faltou no passo AWB ("Continuar sem conferir" antes de o e-mail da OCASA chegar, ou falha no Drive): o Gerar e o
// peticionamento a procuram de novo no e-mail de quem esta preparando. Achada e conferida, e guardada no Drive e os campos da
// guia vao para o registro (quem chama grava). Guia que nao confere com o envio nao entra. Falha aqui nunca impede o Gerar
// nem o peticionamento. Devolve { blob, recuperada? } com a guia, { mensagem } se a achada nao e deste envio, ou null.
function transporteGuiaRecuperar_(registro) {
  if (!registro || transporteNormalizeCourierFromCodex_(registro.courier) !== 'OCASA') return null;
  var awb = codexCourierNormalizeAwb_(registro.awb, 'OCASA');
  if (!TRANSPORTE_GUIA_AWB_RE_.test(awb)) return null;
  var guardada = transporteGuiaBlob_(registro);
  if (guardada) return { blob: guardada };
  function procurar() {
    var achado = transporteGuiaBuscarMensagens_(awb).filter(function(i) { return i.assunto.awb === awb; })[0];
    if (!achado) return null;
    var aberta = transporteGuiaAbrirMensagem_(achado);
    var conferencia = transporteGuiaConferir_(aberta.guia, registro);
    if (conferencia.bloqueia) {
      var diferentes = conferencia.itens.filter(function(i) { return i.estado === 'erro'; }).map(function(i) { return i.rotulo.toLowerCase(); });
      return { mensagem: 'A guia ' + awb + ' achada no e-mail não confere com este envio (' + diferentes.join(', ') + ') e não foi anexada.' };
    }
    var arquivo = transporteGuiaGuardar_(registro, aberta);
    if (!arquivo) return null;
    registro.guiaArquivoId = arquivo.id;
    registro.guiaArquivoNome = arquivo.nome;
    registro.guiaConferida = aberta.lida ? 'sim' : 'parcial';
    registro.guiaChave = transporteGuiaChave_(registro);
    return { blob: Utilities.newBlob(aberta.anexo.getBytes(), 'application/pdf', arquivo.nome), recuperada: true };
  }
  try {
    // No Gerar a execucao ja tem o memo das leituras; no peticionamento, um proprio.
    return TRANSPORTE_ABERTURA_MEMO_ ? procurar() : transporteGuiaComMemo_(procurar);
  } catch (erro) {
    Logger.log('Guia da OCASA nao procurada de novo: ' + String(erro && erro.message || erro));
    return null;
  }
}

// Campos da guia recuperada, levados para outro registro (o relido dentro do lock do peticionamento).
function transporteGuiaCopiarCampos_(destino, origem) {
  TRANSPORTE_ENVIO_CAMPOS_GUIA_.forEach(function(campo) { if (origem[campo] !== undefined) destino[campo] = origem[campo]; });
  return destino;
}
