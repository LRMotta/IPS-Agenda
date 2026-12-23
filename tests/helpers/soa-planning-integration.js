'use strict';

const crypto = require('node:crypto');
const { runFiles, readProjectFile } = require('./load-app-script');
const { FakeSpreadsheet } = require('./fake-spreadsheet');

function planningIntegration() {
  const spreadsheet = new FakeSpreadsheet();
  const server = runFiles(['WebApp.gs', 'SoAPlanning.gs'], {
    SpreadsheetApp: { getActiveSpreadsheet: () => spreadsheet },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (_, value) => Array.from(crypto.createHash('sha256').update(value).digest()),
      getUuid: () => crypto.randomUUID()
    }
  });
  server.codexAssertCanRead_ = () => ({ role: 'admin' });
  server.codexAssertCanWrite_ = () => ({ role: 'admin' });
  server.codexWithDocumentLock_ = (_, callback) => callback();
  server.getCodexSheetDataByName_ = () => [['ID', 'Nome', 'Código'], ['P1', 'Estudo local', 'EXEMPLO-NAO-CLINICO'], ['P2', 'EXEMPLO-POC-FICTICIO', 'EXEMPLO-POC-FICTICIO']];
  const canonical = JSON.parse(readProjectFile('tests/fixtures/soa-planejamento/planejamento-modelo-1.0.0.json'));
  const poc = JSON.parse(readProjectFile('tests/fixtures/soa-planejamento/planejamento-poc-ficticio.json'));
  return { server, spreadsheet, canonical, poc };
}

module.exports = { planningIntegration };
