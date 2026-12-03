'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runFile, runFiles } = require('./helpers/load-app-script');

test('números de Transporte preservam ponto decimal e concordam com volumes das fórmulas', () => {
  const server = runFile('TransporteCodexConfig.gs');
  for (const [text, expected] of [
    ['0.5', 0.5], ['2.5', 2.5], ['0.001', 0.001], ['0.500', 0.5],
    ['1.234', 1.234], ['1.500', 1.5], ['0,5', 0.5], ['2,5', 2.5],
    ['1.234,5', 1234.5], ['1.000.000', 1000000], ['1.000.000,25', 1000000.25]
  ]) {
    assert.equal(server.transporteNumber_(text), expected, text);
    assert.equal(server.transporteTotalMaterial_({ total: text }), expected, text);
    assert.equal(server.transporteCodexVolume_(text), String(expected).replace('.', ','), text);
    assert.equal(server.transporteParseFormula_('1x' + text).total, expected, text);
    assert.equal(server.transporteNumber_(' ' + text + ' '), expected, text);
  }
  assert.equal(server.transporteTotalMaterial_({ formula: '2x0.5' }), 1);
  assert.equal(server.transporteTotalMaterial_({ total: '0', formula: '2x0.5' }), 0);
});

test('quantidade de tubos preserva milhares legados sem remover pontos decimais indiscriminadamente', () => {
  const server = runFile('TransporteCodexConfig.gs');
  for (const [text, expected] of [['1.000', 1000], ['1.234', 1234], ['1.000.000', 1000000], ['1234', 1234]]) {
    assert.equal(server.transporteTubosMaterial_({ tubos: text }), expected, text);
    assert.equal(server.transporteParseFormula_(text + 'x0.5').tubos, expected, text);
  }
  assert.equal(server.transporteTubosMaterial_({ formula: '1.000x0.5' }), 1000);
  for (const text of ['0.5', '2.5', '0,5', '2,5']) {
    assert.equal(server.transporteTubosMaterial_({ tubos: text }), Number(text.replace(',', '.')));
    assert.throws(() => server.codexMatBioValidateTransportPayload_({
      courier: 'MARKEN', materiais: [{ ativo: true, material: 'Soro', tubos: text, total: '0.5' }]
    }), /inválido/);
  }
});

test('parser de Transporte mantém fallback de vazios e inválidos e valores numéricos finitos', () => {
  const server = runFile('TransporteCodexConfig.gs');
  for (const value of [null, undefined, '', ' ', 'abc', '1.2.3', '1,2,3', Infinity, NaN, 'Infinity']) {
    assert.equal(server.transporteNumber_(value), 0, String(value));
  }
  for (const value of [0, 0.5, 2.5, 0.000002, 1234.5]) {
    assert.equal(server.transporteNumber_(value), value);
    assert.equal(server.transporteNumber_(value, true), value);
  }
});

test('DHL grava litros e tubos corretos com strings decimais e milhares legados', () => {
  const server = runFile('TransporteCodexConfig.gs');
  const writes = {};
  function sheet(name) {
    return {
      getRange: cell => ({
        setValue: value => { writes[name + ':' + cell] = value; }, clearContent() {},
        setValues: values => { writes[name + ':' + cell] = values.map(row => row[0]); },
        setWrap() {}, setFontSize() {}, setFontWeight() {}, setHorizontalAlignment() {}
      }),
      getRangeList: () => ({ setNumberFormat() {}, setValue() {} })
    };
  }
  const invoice = sheet('invoice');
  const declaracao = sheet('declaracao');
  server.transporteGetSheet_ = (_ss, name) => name === 'invoiceDhl' ? invoice : declaracao;
  server.transporteParseDate_ = () => new Date('2026-10-07T12:00:00Z');
  server.preencherDhlWebApp_({}, {
    courier: 'DHL', temperatura: 'AMBIENTE', materiais: [
      { ativo: true, material: 'Soro', tubos: '1.000', total: '0.5', unit: 'mL' },
      { ativo: true, material: 'Urina', tubos: '2', total: '2.5', unit: 'L' },
      { ativo: true, material: 'Fezes', tubos: '2', total: '3', unit: 'g' },
      { ativo: false, material: 'Saliva', tubos: '1', total: '99.9', unit: 'L' }
    ]
  });
  // Commercial Invoice: uma linha por material, com o HTS da Marken e os tubos daquele material (milhar legado: 1.000).
  assert.deepEqual([...writes['invoice:H30:H37']], ['3002.12.0020', '3002.90.5250', '0511.99.4070', '', '', '', '', '']);
  assert.deepEqual([...writes['invoice:J30:J37']], [1000, 2, 2, '', '', '', '', '']);
  assert.equal(writes['invoice:B30'], 'Human specimens/Subst. biológicas para análisis');
  assert.equal(writes['declaracao:F18'], 0.0005);
  assert.equal(writes['declaracao:F19'], 2.5);
  assert.equal(writes['declaracao:F20'], '');
  assert.equal(writes['declaracao:F21'], '', 'Fezes nao entra nos litros de outros materiais');
});

test('PINEX usa parser real para volumes decimais textuais e quantidade agrupada', () => {
  const server = runFile('TransporteCodexConfig.gs');
  server.extrairIniciais_ = () => 'P.T.';
  const checked = Array.from({ length: 8 }, (_, i) => [i === 1 || i === 4 || i === 6]);
  const tubos = Array.from({ length: 8 }, (_, i) => [i === 1 ? '1.000' : i === 6 ? '2' : '0']);
  const volumes = Array.from({ length: 8 }, (_, i) => [i === 1 ? '0.5' : i === 4 ? '2.5' : i === 6 ? '3' : '0']);
  assert.equal(server.transportePinexSampleSummary_('Pessoa Teste', checked, tubos, volumes, '2 slides'),
    'Patient P.T. - 1002 tube(s) of human bio sample - Total 0.50 mL / 2 slide(s) / 5.50 g');
});

test('PINEX COL. N° aceita 5 ou 6 dígitos e avisa nos demais casos', () => {
  const server = runFiles(['AgendaServerRules.gs', 'WebApp.gs', 'TransporteCodexConfig.gs']);
  const avisa = pinexColeta => server.transporteValidate_({ courier: 'PINEX', pinexColeta, materiais: [] })
    .some(issue => /PINEX COL/.test(issue.text));
  for (const valor of ['78429', '418207']) assert.equal(avisa(valor), false, valor);
  for (const valor of ['', '1234', '1234567', '78 429', 'ABC12']) assert.equal(avisa(valor), true, valor);
});
