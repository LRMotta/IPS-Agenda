'use strict';

// PDF sintético com a mesma estrutura da guia da OCASA (formulário achatado pelo iText) e dados fictícios.
const zlib = require('node:zlib');

const POSICOES = {
  data: [271.76, 763.63], awb: [397.87, 763.26], empresa: [294.82, 739.74], endereco: [292.58, 693.74],
  cidade: [293.05, 670.56], cep: [494.79, 670.13], protocolo: [299.12, 579.38], servico: [18.68, 578.94], instrucoes: [19.98, 542.89]
};

const PADRAO = {
  data: '09/12/2026', awb: 'PK2AAA000001', empresa: 'LABX LABORATORIES', endereco: '100 Example Avenue', cidade: 'Springfield', cep: '00001',
  protocolo: 'ABC-123', servico: 'Ambient Sample Weekday', instrucoes: 'Caixa comum'
};

function literal(texto) {
  return Array.from(Buffer.from(texto, 'latin1'), (b) => {
    const c = String.fromCharCode(b);
    if ('\\()'.includes(c)) return '\\' + c;
    return b > 126 ? '\\' + b.toString(8).padStart(3, '0') : c;
  }).join('');
}

// opcoes.nivel: nível do zlib (0 = blocos sem compressão); opcoes.estrategia: Z_FIXED cobre a árvore fixa.
function guiaPdf(campos, opcoes) {
  const o = Object.assign({ nivel: 9, estrategia: zlib.constants.Z_DEFAULT_STRATEGY }, opcoes);
  const dados = Object.assign({}, PADRAO, campos);
  const fluxo = (id, dicionario, conteudo) => {
    const z = zlib.deflateSync(Buffer.from(conteudo, 'latin1'), { level: o.nivel, strategy: o.estrategia }).toString('latin1');
    return id + ' 0 obj\n<<' + dicionario + '/Filter/FlateDecode/Length ' + z.length + '>>stream\n' + z + '\nendstream\nendobj\n';
  };
  let pdf = '%PDF-1.6\n';
  let pagina = 'q 0 0 1 rg Q\n';
  let nomes = '';
  Object.keys(POSICOES).forEach((nome, i) => {
    if (!dados[nome]) return;
    pdf += fluxo(10 + i, '/Type/XObject/Subtype/Form/BBox[0 0 100 10]', '/Tx BMC q BT /Helv 8 Tf 2 2 Td (' + literal(dados[nome]) + ') Tj ET Q EMC');
    pagina += 'q 1 0 0 1 ' + POSICOES[nome].join(' ') + ' cm /Fm' + i + ' Do Q\n';
    nomes += '/Fm' + i + ' ' + (10 + i) + ' 0 R';
  });
  pdf += fluxo(40, '', pagina);
  const indice = '5 0 ';
  pdf += fluxo(41, '/Type/ObjStm/N 1/First ' + indice.length, indice + '<</XObject<<' + nomes + '>>>>');
  return pdf + '%%EOF';
}

module.exports = { guiaPdf, PADRAO };
