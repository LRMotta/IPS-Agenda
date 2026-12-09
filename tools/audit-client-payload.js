'use strict';

// Inventário estático: não faz chamadas externas nem estima latência do navegador.
const fs = require('node:fs');
const path = require('node:path');
const { findScriptBlocks } = require('./validate-syntax');

// O Dashboard faz parte da SPA (sempre incluído); só o Estoque é condicional.
// O Chart.js não entra no inventário: é baixado sob demanda ao abrir o Dashboard.
const DASHBOARD_INCLUDES = ['IndexDashboardStyles.html', 'IndexDashboardContent.html', 'IndexDashboard.html'];

function auditRoute(root, flags) {
  const includes = [];
  let enabled = true;
  for (const line of fs.readFileSync(path.join(root, 'Index.html'), 'utf8').split(/\r?\n/)) {
    const condition = /<\? if \((includeEstoque)\) \{ \?>/.exec(line);
    if (condition) enabled = !!flags[condition[1]];
    if (line.includes('<? } ?>')) enabled = true;
    const include = /include\('([^']+)'\)/.exec(line);
    if (!include || !enabled) continue;
    const source = fs.readFileSync(path.join(root, include[1] + '.html'), 'utf8');
    const scripts = findScriptBlocks(source);
    includes.push({ file: include[1] + '.html', sourceBytes: Buffer.byteLength(source),
      inlineJsBytes: scripts.reduce((total, block) => total + Buffer.byteLength(block.code), 0) });
  }
  return { includes, sourceBytes: includes.reduce((total, item) => total + item.sourceBytes, 0),
    inlineJsBytes: includes.reduce((total, item) => total + item.inlineJsBytes, 0) };
}

// Parcela do Dashboard dentro de uma rota (custo de embuti-lo na SPA).
function dashboardShare(route) {
  const items = route.includes.filter(item => DASHBOARD_INCLUDES.includes(item.file));
  return { includes: items.map(item => item.file),
    sourceBytes: items.reduce((total, item) => total + item.sourceBytes, 0),
    inlineJsBytes: items.reduce((total, item) => total + item.inlineJsBytes, 0) };
}

function main() {
  const root = path.resolve(__dirname, '..');
  const principal = auditRoute(root, { includeEstoque: false });
  console.log(JSON.stringify({
    scope: 'Includes estáticos locais; sem HTML gerado, CDN, compressão ou medição de latência. ' +
      'A rota principal (Agenda, ?page=dashboard e demais páginas) inclui o Dashboard; o Chart.js é baixado sob demanda.',
    principal,
    dashboardNaPrincipal: dashboardShare(principal),
    estoque: auditRoute(root, { includeEstoque: true })
  }, null, 2));
}

module.exports = { auditRoute, dashboardShare, DASHBOARD_INCLUDES };
if (require.main === module) main();
