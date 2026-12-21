'use strict';
const { readProjectFile } = require('./load-app-script');

// Autocomplete de projeto real (nome e código), sem a ativação automática por MutationObserver.
function projectAutocompleteSource() {
  const source = readProjectFile('IndexCoreScripts.html').replace(/\r\n/g, '\n');
  const start = source.indexOf('// Texto padrão das opções de projeto'), end = source.indexOf('function ativarAutocompletesProjetoDinamicos');
  if (start < 0 || end < start) throw new Error('Autocomplete de projeto ausente.');
  return 'function normSelectValue(v) { return String(v || "").normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase().trim(); }\n' + source.slice(start, end);
}

// Escolhe pela lista visível, buscando por nome ou código; busca vazia mostra a lista inteira.
async function pickProject(page, selectId, query, label) {
  const input = page.locator('#' + selectId + 'AutocompleteInput');
  await input.click();
  await input.fill(query);
  await page.locator('#' + selectId + 'AutocompleteList .ac-item').filter({ has:page.getByText(label, { exact:true }) }).click();
}

module.exports = { projectAutocompleteSource, pickProject };
