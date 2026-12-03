'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runFiles } = require('./helpers/load-app-script');
const { FakeSheet } = require('./helpers/fake-spreadsheet');

// Caixas especiais cadastradas na courier: a lista substitui as regras fixas de BioSystem, Sepio, Crēdo Cube e Extreme Ambient.
const CAIXA_DHL = {
  nome: 'Caixa Térmica DHL', temperaturas: ['AMBIENTE', 'REFRIGERADO'], prazoDiasUteis: 4, campoCaixa: '',
  instrucaoEmail: 'ENVIAR CAIXA TÉRMICA', destinatarios: 'caixas@dhl.example.invalid', semCopia: 'copia@ips.example.invalid'
};

function transporte(configs) {
  const s = runFiles(['TransporteCodexConfig.gs', 'TransporteEmails.gs'], {
    Logger: { log() {} },
    Session: { getScriptTimeZone: () => 'America/Sao_Paulo' },
    Utilities: {
      formatDate: (d, _fuso, padrao) => padrao.replace('dd', String(d.getDate()).padStart(2, '0'))
        .replace('MM', String(d.getMonth() + 1).padStart(2, '0')).replace('yyyy', d.getFullYear())
    }
  });
  s.transporteProjetoDisplay_ = (valor) => String(valor || '').trim();
  s.transporteCodexSaudacao_ = () => 'Bom dia';
  s.transporteCnpjTexto_ = () => '00.000.000/0001-00';
  s.transporteReadAgendaCourierConfigs_ = () => configs;
  return s;
}

test('normalização gera código pelo nome, preserva códigos salvos e recusa caixa incompleta', () => {
  const s = transporte({});
  const [nova, antiga] = s.transporteCaixasNormalizar_([
    { ...CAIXA_DHL, pesoInvoiceKg: '2,5', semGeloSeco: 'sim' },
    { codigo: 'EXTREME_AMBIENT', nome: 'Extreme Ambient (nova embalagem)', temperaturas: ['AMBIENTE', 'OUTRA'] }
  ], true);
  assert.equal(nova.codigo, 'CAIXA_TERMICA_DHL');
  assert.deepEqual([...nova.temperaturas], ['AMBIENTE', 'REFRIGERADO']);
  assert.equal(nova.pesoInvoiceKg, 2.5);
  assert.equal(nova.semGeloSeco, false, 'só true marca sem gelo seco');
  assert.equal(antiga.codigo, 'EXTREME_AMBIENT', 'renomear não troca o código usado por projetos e envios');
  assert.deepEqual([...antiga.temperaturas], ['AMBIENTE']);
  // Dois nomes que geram o mesmo código: o segundo ganha sufixo, sem colidir com um código já informado.
  const codigos = s.transporteCaixasNormalizar_([{ nome: 'Caixa A', temperaturas: ['AMBIENTE'] }, { nome: 'Caixa-A', temperaturas: ['AMBIENTE'] },
    { codigo: 'CAIXA_A_2', nome: 'Outra', temperaturas: ['AMBIENTE'] }], true).map((c) => c.codigo);
  assert.deepEqual([...codigos], ['CAIXA_A', 'CAIXA_A_3', 'CAIXA_A_2']);
  for (const [invalida, erro] of [
    [{ nome: '', temperaturas: ['AMBIENTE'] }, /nome/],
    [{ nome: 'Sem temperatura', temperaturas: [] }, /temperatura/],
    [{ nome: 'Prazo', temperaturas: ['AMBIENTE'], prazoDiasUteis: 31 }, /0 a 30/],
    [{ nome: 'E-mail', temperaturas: ['AMBIENTE'], destinatarios: 'sem-arroba' }, /e-mails/],
    [{ nome: 'Peso', temperaturas: ['AMBIENTE'], pesoInvoiceKg: '0' }, /peso/i]
  ]) {
    assert.throws(() => s.transporteCaixasNormalizar_([invalida], true), erro);
    assert.deepEqual([...s.transporteCaixasNormalizar_([invalida], false)], [], 'na leitura, a caixa inválida é ignorada');
  }
  assert.throws(() => s.transporteCaixasNormalizar_([{ nome: 'X', temperaturas: ['AMBIENTE'] }, { nome: 'x', temperaturas: ['AMBIENTE'] }], true), /duas caixas/);
});

test('sem cadastro valem as caixas de antes; lista cadastrada, mesmo vazia, substitui o padrão', () => {
  const s = transporte({});
  assert.deepEqual([...s.transporteCaixasEfetivas_('Marken', '').map((c) => c.codigo)], ['BIOSYSTEM', 'EXTREME_AMBIENT', 'CREDO_CUBE']);
  assert.deepEqual([...s.transporteCaixasEfetivas_('OCASA', undefined).map((c) => c.codigo)], ['SEPIO']);
  assert.deepEqual([...s.transporteCaixasEfetivas_('DHL', '')], []);
  assert.deepEqual([...s.transporteCaixasEfetivas_('Marken', '[]')], []);
  assert.deepEqual([...s.transporteCaixasEfetivas_('Marken', '{')], [], 'JSON ilegível não volta ao padrão por palpite');
  const padrao = s.transporteCaixasEfetivas_('Marken', '');
  padrao[0].nome = 'alterado';
  assert.equal(s.transporteCaixasEfetivas_('Marken', '')[0].nome, 'BioSystem', 'o padrão não é alterado por quem usa a lista');
});

test('caixa DHL cadastrada muda campo, instrução, destinatários e cópia do pedido de coleta', () => {
  const dhl = { nome: 'DHL', email: 'dhl@example.invalid', caixasEspeciais: JSON.stringify([CAIXA_DHL]) };
  const s = transporte({ dhl });
  const registro = (extra) => Object.assign({
    protocolo: 'Estudo', investigador: 'Investigador', temperatura: 'AMBIENTE', dataColeta: '2026-12-10', dataEnvio: '2026-12-10',
    horaEnvio: '13:00 - 15:00', courier: 'DHL', destino: 'Lab', awb: '1234567890', materiais: []
  }, extra || {});
  const caixa = { tipoCaixa: 'CAIXA_TERMICA_DHL' };
  const email = s.transporteEmailDoRegistro_(registro({ caixaTransporte: caixa }));
  assert.deepEqual([...email.destinatarios], ['caixas@dhl.example.invalid']);
  assert.match(email.html, />Solicitar Caixa de Transporte<\/td><td[^>]*>Sim, Caixa Térmica DHL<\/td>/);
  assert.match(email.html, />Instruções especiais:<\/td><td[^>]*>ENVIAR CAIXA TÉRMICA<\/td><\/tr><\/table>/);
  assert.deepEqual([...s.transporteCaixaCopias_(['equipe@ips.example.invalid', 'COPIA@ips.example.invalid'], email.caixaPayload)], ['equipe@ips.example.invalid']);
  assert.equal(s.transporteCaixaRotulo_('DHL', 'CAIXA_TERMICA_DHL'), 'Caixa Térmica DHL');
  assert.match(s.transporteCaixaResumo_(s.transporteCaixaDef_(registro({ caixaTransporte: caixa })), 'DHL'), /Solicitar caixa: Sim, Caixa Térmica DHL · .*Solicite com 4 dias úteis\.$/);
  // Fora das temperaturas da caixa, ou sem caixa: pedido comum da DHL.
  for (const extra of [{ temperatura: 'CONGELADO', caixaTransporte: caixa }, {}]) {
    const comum = s.transporteEmailDoRegistro_(registro(extra));
    assert.deepEqual([...comum.destinatarios], ['dhl@example.invalid']);
    assert.match(comum.html, />Solicitar Caixa de Transporte<\/td><td[^>]*>Sim<\/td>/);
    assert.doesNotMatch(comum.html, /Instruções especiais/);
  }
});

test('caixa Marken cadastrada aplica peso da Invoice, gelo e resposta do campo; projeto valida pela lista da courier', () => {
  const marken = { nome: 'Marken', caixasEspeciais: [{ codigo: 'NOVA', nome: 'Nova', temperaturas: ['CONGELADO'], pesoInvoiceKg: 3.5, semGeloSeco: true,
    campoCaixa: 'Sim, caixa nova', prazoDiasUteis: 0, instrucaoEmail: '', destinatarios: '', semCopia: '' }] };
  const s = transporte({ marken });
  const payload = { courier: 'MARKEN', temperatura: 'CONGELADO', caixaTransporte: { tipoCaixa: 'NOVA' } };
  assert.equal(s.transporteCaixaPesoInvoice_(payload), '3,5 Kg');
  assert.equal(s.transporteCaixaSemGeloSeco_(payload), true);
  assert.equal(s.transporteSolicitarCaixaMarken_(payload, 'Não'), 'Sim, caixa nova');
  // A BioSystem deixou de existir neste cadastro: um snapshot antigo vira caixa comum e a resposta antiga não persiste.
  const antigo = { courier: 'MARKEN', temperatura: 'REFRIGERADO', caixaTransporte: { tipoCaixa: 'BIOSYSTEM' } };
  assert.equal(s.transporteCaixaDef_(antigo), null);
  assert.equal(s.transporteSolicitarCaixaMarken_(antigo, 'Sim, BioSystem'), 'Não');
  assert.equal(s.transporteSolicitarCaixaMarken_(antigo, 'Sim, caixa nova'), 'Não');
});

function cadastro(caixasSalvas, regrasProjeto) {
  const headers = ['ID_Courier', 'Courier', 'Empresa 1', 'CNPJ 1', 'Telefone 1', 'Fax 1', 'Empresa 2', 'CNPJ 2', 'Telefone 2', 'Fax 2',
    'Declaração', 'E-mail', 'E-mail ambiente', 'E-mail congelado', 'Monitorar confirmação', 'E-mail confirmação', 'Texto confirmação', 'Status confirmação'];
  const sheet = new FakeSheet('Courier', [headers, ['COU-DHL', 'DHL']]);
  const s = runFiles(['WebApp.gs', 'TransporteCodexConfig.gs'], { Logger: { log() {} } });
  s.codexAssertCanWrite_ = () => ({ ok: true });
  s.codexWithDocumentLock_ = (_nome, fn) => fn();
  s.limparCacheCourier_ = () => {};
  s.getCourierSheet_ = () => sheet;
  s.getAgendaCourierRows_ = () => [{ id: 'COU-DHL', nome: 'DHL', caixasEspeciais: caixasSalvas }];
  s.getCodexSheetDataByName_ = (nome) => nome === 'Projetos'
    ? [['ID', 'Nome', 'Codigo', 'Caixas especiais transporte (JSON)'], ['P1', 'Estudo DHL', '', JSON.stringify(regrasProjeto)]] : [];
  return { s, sheet };
}

test('salvar courier grava a lista normalizada e não remove caixa ou temperatura em uso por projeto', () => {
  const salva = [{ ...CAIXA_DHL, codigo: 'CAIXA_TERMICA_DHL' }];
  const emUso = [{ courierId: 'COU-DHL', laboratorioId: 'L1', temperatura: 'REFRIGERADO', tipoCaixa: 'CAIXA_TERMICA_DHL' }];
  const { s, sheet } = cadastro(salva, emUso);
  assert.equal(s.salvarCourier({ id: 'COU-DHL', nome: 'DHL', caixasEspeciais: [...salva, { nome: 'Outra caixa', temperaturas: ['CONGELADO'] }] }), 'Courier atualizada com sucesso.');
  const col = sheet.rows[0].indexOf('Caixas especiais (JSON)');
  assert.ok(col > 0, 'coluna criada no primeiro uso');
  assert.deepEqual(JSON.parse(sheet.rows[1][col]).map((c) => c.codigo), ['CAIXA_TERMICA_DHL', 'OUTRA_CAIXA']);

  const antes = JSON.stringify(sheet.rows);
  assert.throws(() => s.salvarCourier({ id: 'COU-DHL', nome: 'DHL', caixasEspeciais: [] }), /Estudo DHL usa a caixa Caixa Térmica DHL em refrigerado/);
  assert.throws(() => s.salvarCourier({ id: 'COU-DHL', nome: 'DHL', caixasEspeciais: [{ ...salva[0], temperaturas: ['AMBIENTE'] }] }), /refrigerado/);
  assert.throws(() => s.salvarCourier({ id: 'COU-DHL', nome: 'DHL', caixasEspeciais: [{ ...salva[0], destinatarios: 'x' }] }), /e-mails/);
  assert.equal(JSON.stringify(sheet.rows), antes, 'nada é gravado quando a lista é recusada');
  // Cliente antigo, sem o campo: a lista salva fica como está.
  s.salvarCourier({ id: 'COU-DHL', nome: 'DHL' });
  assert.deepEqual(JSON.parse(sheet.rows[1][col]).map((c) => c.codigo), ['CAIXA_TERMICA_DHL', 'OUTRA_CAIXA']);
});

test('regra de projeto aceita caixa cadastrada na DHL e recusa caixa de outra courier', () => {
  const { s } = cadastro([{ ...CAIXA_DHL, codigo: 'CAIXA_TERMICA_DHL' }], []);
  s.getAgendaCourierRows_ = () => [
    { id: 'COU-DHL', nome: 'DHL', caixasEspeciais: s.transporteCaixasNormalizar_([{ ...CAIXA_DHL, codigo: 'CAIXA_TERMICA_DHL' }], true) },
    { id: 'COU-M', nome: 'Marken', caixasEspeciais: s.transporteCaixasEfetivas_('Marken', '') }
  ];
  s.getProjetoCaixasLaboratorios_ = () => [{ id: 'L1', nomeAbreviado: 'Lab' }];
  const regra = { courierId: 'COU-DHL', laboratorioId: 'L1', temperatura: 'Refrigerado', tipoCaixa: 'caixa_termica_dhl' };
  assert.deepEqual(JSON.parse(s.normalizarProjetoCaixasTransporte_([regra])), [{ courierId: 'COU-DHL', temperatura: 'REFRIGERADO', laboratorioId: 'L1', tipoCaixa: 'CAIXA_TERMICA_DHL' }]);
  assert.throws(() => s.normalizarProjetoCaixasTransporte_([{ ...regra, temperatura: 'Congelado' }]), /não está cadastrada para essa temperatura/);
  assert.throws(() => s.normalizarProjetoCaixasTransporte_([{ ...regra, tipoCaixa: 'BIOSYSTEM' }]), /caixa cadastrada na courier DHL/);
  assert.doesNotThrow(() => s.normalizarProjetoCaixasTransporte_([{ ...regra, courierId: 'COU-M', tipoCaixa: 'BIOSYSTEM', temperatura: 'Ambiente' }]));
});

test('material refrigerante da caixa DHL: opções válidas, resumo e leitura no envio', () => {
  const s = transporte({ dhl: { nome: 'DHL', caixasEspeciais: JSON.stringify([{ ...CAIXA_DHL, codigo: 'EXTREME_AMBIENT', nome: 'Extreme Ambient', materialRefrigerante: 'gelo_em_gel' }]) } });
  const [caixa] = s.transporteCaixasNormalizar_([{ ...CAIXA_DHL, materialRefrigerante: 'gelo_em_gel' }], true);
  assert.equal(caixa.materialRefrigerante, 'GELO_EM_GEL');
  assert.equal(s.transporteCaixasNormalizar_([CAIXA_DHL], true)[0].materialRefrigerante, '', 'vazio: segue a temperatura');
  assert.throws(() => s.transporteCaixasNormalizar_([{ ...CAIXA_DHL, materialRefrigerante: 'NITROGENIO' }], true), /Material refrigerante inválido/);
  assert.match(s.transporteCaixaResumo_(caixa, 'DHL'), /Refrigerante: Gelo em gel/);
  assert.doesNotMatch(s.transporteCaixaResumo_(caixa, 'MARKEN'), /Refrigerante/);
  const payload = { courier: 'DHL', temperatura: 'AMBIENTE', caixaTransporte: { tipoCaixa: 'EXTREME_AMBIENT' } };
  assert.equal(s.transporteCaixaMaterialRefrigerante_(payload), 'GELO_EM_GEL');
  assert.equal(s.transporteCaixaMaterialRefrigerante_({ ...payload, caixaTransporte: null }), '');
});
