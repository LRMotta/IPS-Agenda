'use strict';

// A geracao dos documentos pergunta pela CE (anexo e aviso) e pela pasta do estudo (PDF e peticao) mais de uma vez.
// Dentro da mesma execucao, cada busca no Drive acontece uma vez so, inclusive quando a CE nao existe.
const test = require('node:test');
const assert = require('node:assert/strict');
const { runFile } = require('./helpers/load-app-script');

function servidor() {
  const chamadas = { ce: 0, pastas: 0 };
  const s = runFile('TransporteCodexConfig.gs', { Logger: { log() {} } });
  s.transporteCodexFindComunicadoEspecial_ = (_ss, projeto) => {
    chamadas.ce++;
    return projeto === 'Com CE' ? { getName: () => 'Com CE_CE.pdf' } : null;
  };
  const pasta = (nome) => ({
    getFoldersByName: (sub) => { chamadas.pastas++; return { hasNext: () => true, next: () => pasta(sub) }; },
    createFolder: (sub) => pasta(sub), getName: () => nome
  });
  s.DriveApp = { getRootFolder: () => pasta('raiz') };
  s.chamadas = chamadas;
  return s;
}

const memoria = { getId: () => 'email-memoria' };

test('CE ausente: a busca no Drive roda uma vez por execucao', () => {
  const s = servidor();
  assert.equal(s.transporteComunicadoEspecialDaExecucao_(memoria, 'Sem CE'), null);
  assert.equal(s.transporteComunicadoEspecialDaExecucao_(memoria, 'Sem CE'), null);
  assert.equal(s.chamadas.ce, 1);
});

test('CE encontrada continua reaproveitada; outra planilha faz a propria busca', () => {
  const s = servidor();
  assert.equal(s.transporteComunicadoEspecialDaExecucao_(memoria, 'Com CE').getName(), 'Com CE_CE.pdf');
  assert.equal(s.transporteComunicadoEspecialDaExecucao_(memoria, 'Com CE').getName(), 'Com CE_CE.pdf');
  assert.equal(s.chamadas.ce, 1);
  // A planilha real tem a aba Protocolos com o link da CE: a ausencia na planilha em memoria nao vale para ela.
  s.transporteComunicadoEspecialDaExecucao_(memoria, 'Sem CE');
  s.transporteComunicadoEspecialDaExecucao_({ getId: () => 'planilha-real' }, 'Sem CE');
  assert.equal(s.chamadas.ce, 3);
});

test('pasta do estudo: PDF e peticao da mesma geracao usam uma busca so', () => {
  const s = servidor();
  const a = s.transportePdfDestinationFolder_('Estudo X');
  const b = s.transportePdfDestinationFolder_('Estudo X');
  assert.equal(a, b);
  assert.equal(a.getName(), 'Estudo X');
  assert.equal(s.chamadas.pastas, 2);
  s.transportePdfDestinationFolder_('Estudo Y');
  assert.equal(s.chamadas.pastas, 4);
});

// Pasta central (propriedade TRANSPORTE_DOCS_PASTA_ID): subpasta por protocolo dentro dela, para todos os usuarios.
function comPropriedade(s, valor) {
  s.PropertiesService = { getScriptProperties: () => ({ getProperty: (k) => (k === 'TRANSPORTE_DOCS_PASTA_ID' ? valor : null) }) };
}

test('pasta central configurada: documentos na subpasta do protocolo dentro dela', () => {
  const s = servidor();
  const pedidos = [];
  s.DriveApp.getFolderById = (id) => { pedidos.push(id); return { getFoldersByName: () => ({ hasNext: () => false }), createFolder: (sub) => ({ getName: () => 'central/' + sub }) }; };
  comPropriedade(s, 'https://drive.google.com/drive/folders/17vb58Sj1E23ku1-w4q73lz13PEGqyal7?usp=drive_link');
  assert.equal(s.transportePdfDestinationFolder_('Estudo X').getName(), 'central/Estudo X');
  assert.deepEqual(pedidos, ['17vb58Sj1E23ku1-w4q73lz13PEGqyal7']);
  assert.equal(s.TRANSPORTE_DOCS_PASTA_AVISO_, '');
  comPropriedade(s, '17vb58Sj1E23ku1-w4q73lz13PEGqyal7');
  assert.equal(s.transporteDocsPastaCentralId_(), '17vb58Sj1E23ku1-w4q73lz13PEGqyal7');
});

test('pasta central sem acesso: volta ao Meu Drive e avisa; sem propriedade, Meu Drive sem aviso', () => {
  const s = servidor();
  s.DriveApp.getFolderById = () => { throw new Error('Acesso negado'); };
  comPropriedade(s, '17vb58Sj1E23ku1-w4q73lz13PEGqyal7');
  assert.equal(s.transportePdfDestinationFolder_('Estudo X').getName(), 'Estudo X');
  assert.match(s.TRANSPORTE_DOCS_PASTA_AVISO_, /pasta central "Transporte de Amostras"[\s\S]*Meu Drive/);
  const s2 = servidor();
  s2.DriveApp.getFolderById = () => { throw new Error('não deveria consultar'); };
  assert.equal(s2.transportePdfDestinationFolder_('Estudo Y').getName(), 'Estudo Y');
  assert.equal(s2.TRANSPORTE_DOCS_PASTA_AVISO_, '');
});

test('download: PDF dentro da pasta central é permitido', () => {
  const s = servidor();
  comPropriedade(s, '17vb58Sj1E23ku1-w4q73lz13PEGqyal7');
  s.transporteOperacoesRows_ = () => [];
  s.DriveApp.getRootFolder = () => ({ getFoldersByName: () => ({ hasNext: () => false }) });
  const pai = (id, avos) => ({ getId: () => id, getParents: () => { const l = avos.slice(); return { hasNext: () => l.length > 0, next: () => l.shift() }; } });
  const central = pai('17vb58Sj1E23ku1-w4q73lz13PEGqyal7', []);
  const arquivo = { getId: () => 'PDF-1', getParents: () => { const l = [pai('sub-estudo', [central])]; return { hasNext: () => l.length > 0, next: () => l.shift() }; } };
  assert.equal(s.transportePdfDownloadPermitido_(arquivo), true);
  const fora = { getId: () => 'PDF-2', getParents: () => { const l = [pai('outra', [])]; return { hasNext: () => l.length > 0, next: () => l.shift() }; } };
  assert.equal(s.transportePdfDownloadPermitido_(fora), false);
});
