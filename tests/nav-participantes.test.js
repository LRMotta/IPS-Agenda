'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Participantes fica no menu principal, logo abaixo de Agenda, fora de Cadastros', () => {
  const html = read('IndexContent.html');
  const agenda = html.indexOf('data-page="agenda"');
  const participantes = html.indexOf('data-page="participantes"');
  const pendencias = html.indexOf('data-page="pendencias"');
  const cadastrosStart = html.indexOf('id="navCadastrosBody"');
  assert.ok(agenda > -1 && participantes > -1 && pendencias > -1 && cadastrosStart > -1);
  assert.equal(html.split('data-page="participantes"').length - 1, 1);
  assert.ok(agenda < participantes && participantes < pendencias);
  assert.ok(participantes < cadastrosStart);

  const scripts = read('IndexCoreScripts.html');
  const lista = scripts.match(/var cadastros = \[([^\]]*)\];/);
  assert.ok(lista, 'lista de paginas que abrem Cadastros');
  assert.doesNotMatch(lista[1], /'participantes'/);
  assert.match(lista[1], /'medicos'/);
});
