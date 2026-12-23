'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runFiles } = require('./helpers/load-app-script');

const plano = (v) => JSON.parse(JSON.stringify(v));

class FakeDate extends Date {
  constructor(...args) { super(...(args.length ? args : [2026, 9, 2, 12])); } // sexta 02/10/2026
}

function servidor() {
  const s = runFiles(['AgendaServerRules.gs', 'WebApp.gs', 'TransporteCodexConfig.gs', 'TransporteRegistros.gs', 'TransporteTarefas.gs', 'TransporteEmails.gs', 'TransporteEnvio.gs', 'TransportePeticionamento.gs'], {
    Date: FakeDate,
    Logger: { log() {} },
    Utilities: { formatDate: (d) => [String(d.getDate()).padStart(2, '0'), String(d.getMonth() + 1).padStart(2, '0'), d.getFullYear()].join('/') }
  });
  s.getConfigAppValuesByKeys_ = () => ['autorizada@example.invalid'];
  return s;
}

function linha(s, id, data, couriers, extra, ajustar) {
  const cfg = s.AGENDA_CFG;
  const i = cfg.idx;
  const row = Array(cfg.lastCol).fill('');
  row[i.id] = id; row[i.data] = data; row[i.hora] = '09:00'; row[i.status] = 'Agendado';
  row[i.participante] = 'Pessoa ' + id; row[i.projeto] = 'Estudo X'; row[i.visita] = 'V1';
  ['c1', 'c2', 'c3', 'c4'].forEach((slot) => { row[i[slot].nome] = ''; });
  (couriers || []).forEach((c, n) => {
    const slot = i['c' + (n + 1)];
    row[slot.nome] = c.nome; row[slot.status] = c.status || 'Não Agendado'; row[slot.awb] = c.awb || '';
    row[slot.temp] = c.temp || 'CONGELADO'; row[slot.destino] = 'LAB X';
  });
  Object.entries(extra || {}).forEach(([k, v]) => { row[i[k]] = v; });
  if (ajustar) ajustar(row, i);
  return row;
}

function construir(s, linhas, extra) {
  const hoje = new FakeDate();
  return plano(s.transporteTarefasConstruir_(Object.assign({
    hoje, agora: hoje, feriados: { '2026-10-05': true }, linhas, operacoes: [], preparos: {}, nomes: {}
  }, extra || {})));
}

test('Preparar: um transporte, vários transportes e visitas fora da janela', () => {
  const s = servidor();
  const r = construir(s, [
    linha(s, 'a1', '06/10/2026', [{ nome: 'OCASA' }]),
    linha(s, 'a2', '07/10/2026', [{ nome: 'MARKEN' }, { nome: 'DHL', temp: 'AMBIENTE' }]),
    linha(s, 'a3', '15/10/2026', [{ nome: 'OCASA' }]), // 8º dia útil: mais adiante (janela de 7)
    linha(s, 'a4', '30/11/2026', [{ nome: 'OCASA' }, { nome: 'MARKEN' }])
  ]);
  assert.deepEqual(r.tarefas.map((t) => [t.agendaId, t.titulo, t.transportes.length]), [['a1', 'Preparar o transporte', 1], ['a2', 'Preparar 2 transportes', 2]]);
  assert.deepEqual([r.maisAdiante.transportes, r.maisAdiante.visitas, r.maisAdiante.primeiraData], [3, 2, '15/10/2026']);
});

test('ignora cancelados, passados, sem courier, não aplicável e transportes já agendados; backup não vira tarefa', () => {
  const s = servidor();
  const r = construir(s, [
    linha(s, 'c1', '06/10/2026', [{ nome: 'OCASA' }], { status: 'Cancelado' }),
    linha(s, 'c2', '01/10/2026', [{ nome: 'OCASA' }]),
    linha(s, 'c3', '06/10/2026', []),
    linha(s, 'c4', '06/10/2026', [{ nome: 'Não aplicável' }]),
    linha(s, 'c5', '06/10/2026', [{ nome: 'OCASA', status: 'Agendado', awb: '123' }]),
    linha(s, 'c6', '06/10/2026', [{ nome: 'OCASA', status: 'Enviado', awb: '123' }]),
    linha(s, 'c7', '06/10/2026', [], { 'cb.nome': 'x' })
  ]);
  assert.deepEqual(r.tarefas, []);
  assert.deepEqual(r.maisAdiante.transportes, 0);
});

test('documentos gerados sem e-mail enviado viram "Enviar o pedido de coleta", mesmo fora da janela', () => {
  const s = servidor();
  const operacao = (agendaId, slot, extra) => Object.assign({ agendaId, slot, estado: '', pdfId: 'PDF', emailEnviadoEm: '', emailIdentificadoEm: '' }, extra || {});
  const r = construir(s, [
    linha(s, 'd1', '06/10/2026', [{ nome: 'MARKEN', status: 'Docs gerados', awb: '111' }]),
    linha(s, 'd2', '30/11/2026', [{ nome: 'OCASA', status: 'Não Agendado', awb: '222' }]),
    linha(s, 'd3', '06/10/2026', [{ nome: 'OCASA', status: 'Docs gerados', awb: '333' }]),
    linha(s, 'd4', '07/10/2026', [{ nome: 'OCASA', status: 'Não Agendado', awb: '444' }])
  ], { operacoes: [operacao('d2', '1'), operacao('d3', '1', { emailEnviadoEm: new Date() }), operacao('d4', '1', { estado: 'INATIVA' })] });
  assert.deepEqual(r.tarefas.map((t) => [t.agendaId, t.titulo]), [
    ['d1', 'Enviar o pedido de coleta à courier'], ['d3', 'Enviar o pedido de coleta à courier'], ['d4', 'Preparar o transporte'], ['d2', 'Enviar o pedido de coleta à courier']
  ].map((x) => x));
  // d3 tem status Docs gerados mesmo com e-mail enviado: continua pedindo o envio até a Agenda mudar de status.
  assert.equal(r.tarefas.find((t) => t.agendaId === 'd2').transportes[0].situacao, 'enviar_doc');
  assert.equal(r.tarefas.find((t) => t.agendaId === 'd4').transportes[0].situacao, 'preparar');
});

test('DHL congelado: PDF gerado de novo depois do pedido de coleta (status Agendado) não volta a pedir envio', () => {
  const s = servidor();
  // Caso real de 06/11/2026: pedido de coleta enviado e identificado (Agendado); a DHL respondeu com a WB e o PDF
  // foi gerado de novo com ela, o que zerou o e-mail na operação. O documento é para imprimir, não para enviar.
  const r = construir(s, [linha(s, 'g1', '06/10/2026', [{ nome: 'DHL', temp: 'CONGELADO', status: 'Agendado', awb: '4188228590' }])],
    { operacoes: [{ agendaId: 'g1', slot: '1', estado: 'ATIVA', pdfId: 'PDF', emailEnviadoEm: '', emailIdentificadoEm: '' }] });
  assert.deepEqual(r.tarefas, []);
});

test('PINEX (Agendamento) pede a coleta; título prioriza preparar, depois PINEX, depois enviar', () => {
  const s = servidor();
  const r = construir(s, [
    linha(s, 'p1', '06/10/2026', [{ nome: 'PINEX (Agendamento)' }]),
    linha(s, 'p2', '06/10/2026', [{ nome: 'PINEX (Agendamento)' }, { nome: 'OCASA' }]),
    linha(s, 'p3', '06/10/2026', [{ nome: 'MARKEN', status: 'Docs gerados', awb: '9' }, { nome: 'PINEX (Agendamento)' }])
  ]);
  assert.deepEqual(r.tarefas.map((t) => [t.agendaId, t.titulo]), [['p1', 'Pedir a coleta à PINEX'], ['p2', 'Preparar o transporte'], ['p3', 'Pedir a coleta à PINEX']]);
});

test('prazo reaproveita o cálculo das Pendências e as etiquetas de preparo vêm do resumo', () => {
  const s = servidor();
  const ativo = new FakeDate().toISOString();
  const r = construir(s, [linha(s, 'e1', '02/10/2026', [{ nome: 'OCASA' }]), linha(s, 'e2', '09/10/2026', [{ nome: 'OCASA' }])], {
    preparos: { 'e1|1': { passo: 'gerar', passoNumero: 2, versao: 1, emPreparoPor: 'ana@example.invalid', emPreparoDesde: ativo } },
    nomes: { 'ana@example.invalid': 'Ana' }
  });
  const e1 = r.tarefas.find((t) => t.agendaId === 'e1');
  assert.equal(e1.comPessoa, 'Ana');
  assert.equal(e1.parouNoPasso, 2);
  assert.ok(['Atrasada', 'Agora', 'Em 1h'].includes(e1.prazoLabel) || /^Em \d+h$/.test(e1.prazoLabel), e1.prazoLabel);
  assert.equal(r.tarefas.find((t) => t.agendaId === 'e2').prazoLabel, '');
  assert.equal(r.tarefas.find((t) => t.agendaId === 'e2').comPessoa, '');
});

test('RPC: qualquer perfil autorizado, sem lock, sem escrita, e uma leitura de cada fonte', () => {
  const s = servidor();
  const chamadas = [];
  s.codexBootstrapTraceId_ = () => 'trace';
  s.codexMeasureReadPerformance_ = (_op, _etapa, _meta, fn) => fn();
  s.codexWithDocumentLock_ = () => { throw new Error('lock proibido'); };
  s.getDashboardAgendaSheetForRead_ = () => { chamadas.push('agenda'); return {}; };
  s.getDashboardAgendaDisplayRows_ = () => { chamadas.push('linhas'); return [linha(s, 'r1', '06/10/2026', [{ nome: 'OCASA' }])]; };
  s.getAgendaFeriadosPendenciasMap_ = () => { chamadas.push('feriados'); return {}; };
  s.transporteOperacoesRows_ = () => { chamadas.push('operacoes'); return []; };
  s.transporteRegistrosResumo_ = () => { chamadas.push('registros'); return {}; };
  s.codexGetAllowedUsers_ = () => ({});
  s.codexAssertCanRead_ = () => { chamadas.push('acesso'); throw new Error('Acesso negado.'); };
  assert.throws(() => s.getTransporteTarefas({}), /Acesso negado/);
  assert.deepEqual(chamadas, ['acesso']);
  chamadas.length = 0;
  s.codexAssertCanRead_ = () => { chamadas.push('acesso'); return { ok: true, role: 'admin', userEmail: 'Admin@Example.Invalid' }; };
  const resposta = plano(s.getTransporteTarefas({}));
  assert.deepEqual(chamadas, ['acesso', 'agenda', 'linhas', 'feriados', 'operacoes', 'registros']);
  assert.equal(resposta.ok, true);
  assert.equal(resposta.usuario, 'admin@example.invalid');
  assert.equal(resposta.janelaDiasUteis, 7);
  assert.equal(resposta.podePeticionar, false, 'admin fora da lista de peticionamento');
  s.getConfigAppValuesByKeys_ = () => ['ADMIN@example.invalid'];
  assert.equal(plano(s.getTransporteTarefas({})).podePeticionar, true);
  assert.deepEqual(resposta.tarefas.map((t) => t.titulo), ['Preparar o transporte']);
});

test('RPC: os nomes vêm da leitura de Users feita na autorização, sem reler a aba', () => {
  const s = servidor();
  let leiturasUsers = 0;
  s.codexBootstrapTraceId_ = () => 'trace';
  s.codexMeasureReadPerformance_ = (_op, _etapa, _meta, fn) => fn();
  s.getDashboardAgendaSheetForRead_ = () => ({});
  s.getDashboardAgendaDisplayRows_ = () => [linha(s, 'r1', '06/10/2026', [{ nome: 'OCASA' }])];
  s.getAgendaFeriadosPendenciasMap_ = () => ({});
  s.transporteOperacoesRows_ = () => [];
  s.transporteRegistrosResumo_ = () => ({ 'r1|1': { passo: 'conferir', emPreparoPor: 'ana@example.invalid', emPreparoDesde: new FakeDate().toISOString() } });
  s.codexGetAllowedUsers_ = () => { leiturasUsers++; return {}; };
  s.codexAssertCanRead_ = (leitura) => {
    leitura.users = { 'ana@example.invalid': { firstName: 'Ana' } };
    return { ok: true, role: 'user', userEmail: 'outra@example.invalid' };
  };
  const resposta = plano(s.getTransporteTarefas({}));
  assert.equal(leiturasUsers, 0, 'Users lida uma vez, na autorização');
  assert.equal(resposta.tarefas[0].comPessoa, 'Ana');
});

test('resumo dos preparos lê só as colunas necessárias, ignora o JSON e não altera a aba', () => {
  const s = servidor();
  const cab = ['Chave', 'Agenda_ID', 'Slot', 'Dados_JSON', 'Passo', 'Versao', 'Atualizado_Em', 'Atualizado_Por', 'Em_Preparo_Por', 'Em_Preparo_Desde'];
  const rows = [cab, ['k1|1', 'k1', '1', '{"x":1,"peticionamentoEnviadoEm":"2026-09-28T14:00:00.000Z"}', '3', 2, '', 'u', 'ANA@example.invalid', '2026-10-02T10:00:00.000Z'],
    ['k2|1', 'k2', '1', '{"courier":"PINEX (Agendamento)","fasePinex":"resposta","passoNumero":1,"passoTotal":4}', 'pinex_numeros', 4, '', 'u', '', ''], ['', '', '', '', '', '', '', '', '', '']];
  const faixas = [];
  const sh = {
    getLastRow: () => rows.length, writes: 0,
    getRange: (r, c, n, w) => { faixas.push([r, c, n, w]); return { getValues: () => rows.slice(r - 1, r - 1 + n).map((x) => x.slice(c - 1, c - 1 + w)) }; }
  };
  s.transporteRegistrosSheetLeitura_ = () => sh;
  const resumo = plano(s.transporteRegistrosResumo_());
  assert.deepEqual(faixas, [[1, 1, 4, 10]], 'uma leitura só: cabeçalho e linhas juntos (eram quatro chamadas)');
  assert.deepEqual(resumo, {
    'k1|1': { passo: '3', versao: 2, atualizadoEm: '', atualizadoPor: 'u', emPreparoPor: 'ana@example.invalid', emPreparoDesde: '2026-10-02T10:00:00.000Z', fasePinex: '', gruPronta: false, passoNumero: 0, passoTotal: 0, dataEnvio: '', dataAvisada: '', reagendaDe: '', peticionadoEm: '2026-09-28T14:00:00.000Z' },
    'k2|1': { passo: 'pinex_numeros', versao: 4, atualizadoEm: '', atualizadoPor: 'u', emPreparoPor: '', emPreparoDesde: '', fasePinex: 'resposta', gruPronta: false, passoNumero: 1, passoTotal: 4, dataEnvio: '', dataAvisada: '', reagendaDe: '', peticionadoEm: '' }
  });
    s.transporteRegistrosSheetLeitura_ = () => null;
  assert.deepEqual(plano(s.transporteRegistrosResumo_()), {});
});

test('Cobrar agora: só até 2 dias úteis da coleta; sem vínculo ou com cobrança a revisar, sempre', () => {
  const s = servidor();
  const m = [{ nome: 'MARKEN', status: 'Agendado', awb: '1' }];
  const pode = (ctx) => Object.fromEntries(construir(s, ['02', '06', '07', '08', '14', '15', '16'].map((d) => linha(s, 'd' + d, d + '/10/2026', m)), ctx).acompanhar.confirmacao.map((x) => [x.agendaId, x.podeCobrar]));
  const operacoes = ['02', '06', '07', '08', '14', '15'].map((d) => ({ agendaId: 'd' + d, slot: '1', estado: 'ATIVA', pdfId: 'p', gmailMessageId: 'm' + d, emailEnviadoEm: new Date() }));
  // Hoje é sexta, 02/10: o fim de semana e o feriado de 05/10 não contam.
  const r = pode({ operacoes, cobrancas: { 'd14|1': { estado: 'REVISAO', texto: 'Revisar' }, 'd15|1': { estado: 'ENVIADO', texto: 'Cobrança enviada' } } });
  assert.deepEqual(r, { d02: true, d06: true, d07: true, d08: false, d14: true, d15: false, d16: true });
});

test('GRU: dias desde o envio do formulário a quem peticiona; envio de hoje é marcado como de hoje', () => {
  const s = servidor();
  const r = construir(s, [
    linha(s, 'g1', '06/10/2026', [{ nome: 'OCASA', status: 'Aguardando peticionamento (GRU e extrato)' }]),
    linha(s, 'g2', '06/10/2026', [{ nome: 'OCASA', status: 'Aguardando peticionamento (GRU e extrato)' }]),
    linha(s, 'h1', '02/10/2026', [{ nome: 'OCASA', status: 'Confirmado', awb: '1' }]),
    linha(s, 'h2', '06/10/2026', [{ nome: 'OCASA', status: 'Confirmado', awb: '2' }])
  ], { preparos: { 'g1|1': { passo: 'peticionando', peticionadoEm: '2026-09-28T14:00:00.000Z' } } });
  assert.deepEqual(r.acompanhar.peticionamento.map((x) => [x.agendaId, x.diasAguardando]).sort(), [['g1', 4], ['g2', null]]);
  assert.deepEqual(r.acompanhar.confirmadas.map((x) => [x.agendaId, x.hoje]).sort(), [['h1', true], ['h2', false]]);
});

test('Mais adiante: semanas em ordem, itens por data e quando viram tarefa', () => {
  const s = servidor();
  const r = construir(s, [
    linha(s, 'm1', '19/10/2026', [{ nome: 'OCASA' }]),   // segunda
    linha(s, 'm2', '16/10/2026', [{ nome: 'MARKEN' }]),  // sexta anterior
    linha(s, 'm3', '16/10/2026', [{ nome: 'DHL', temp: 'AMBIENTE' }]),
    linha(s, 'm4', '06/10/2026', [{ nome: 'OCASA' }])    // dentro da janela: tarefa, não adiante
  ]);
  assert.deepEqual(r.maisAdiante.semanas.map((w) => [w.rotulo, w.itens.map((i) => i.agendaId)]),
    [['Semana de 12/10 a 18/10', ['m2', 'm3']], ['Semana de 19/10 a 25/10', ['m1']]]);
  // Hoje: sexta 02/10; segunda 05/10 é feriado. Janela de 7: 8º dia útil anterior a 16/10 (sex): 16,15,14,13,12,09,08,07 -> 07/10.
  assert.equal(r.maisAdiante.semanas[0].itens[0].viraTarefaEm, '07/10/2026');
  // 19/10 (seg): 19,16,15,14,13,12,09,08 -> 08/10.
  assert.equal(r.maisAdiante.semanas[1].itens[0].viraTarefaEm, '08/10/2026');
  const item = r.maisAdiante.semanas[0].itens[0];
  assert.deepEqual([item.slotRotulo, item.courier, item.temperatura, item.destino, item.situacao], ['Transporte I', 'MARKEN', 'CONGELADO', 'LAB X', 'preparar']);
  assert.deepEqual(r.tarefas.map((t) => t.agendaId), ['m4']);
});

test('Acompanhar: confirmação da courier, PINEX e em trânsito, com as regras das Pendências', () => {
  const s = servidor();
  s.codexCourierTrackingUrl_ = (awb, courier) => (courier === 'DHL' ? 'https://rastreio.example.invalid/' + awb : '');
  const r = construir(s, [
    linha(s, 'c1', '06/10/2026', [{ nome: 'OCASA', status: 'Agendado', awb: '111' }]),
    linha(s, 'c2', '07/10/2026', [{ nome: 'Pinex', status: 'Não Agendado' }]),
    linha(s, 'c3', '28/09/2026', [{ nome: 'DHL', status: 'Enviado', awb: '222', temp: 'AMBIENTE' }]),   // passada: trânsito continua
    linha(s, 'c4', '28/09/2026', [{ nome: 'OCASA', status: 'Agendado', awb: '333' }]),                // passada: não aguarda mais confirmação
    linha(s, 'c5', '06/10/2026', [{ nome: 'OCASA', status: 'Entregue', awb: '444' }]),
    linha(s, 'c6', '06/10/2026', [{ nome: 'OCASA', status: 'Enviado', awb: '555' }], { status: 'Cancelado' })
  ], { preparos: { 'c2|1': { passo: 'pinex_numeros', versao: 4, emPreparoPor: '', emPreparoDesde: '', fasePinex: 'resposta' } } });
  assert.deepEqual(r.acompanhar.confirmacao.map((i) => [i.agendaId, i.slotRotulo, i.awb]), [['c1', 'Transporte I', '111']]);
  assert.deepEqual(r.acompanhar.pinex.map((i) => [i.agendaId, i.slot]), [['c2', '1']]);
  assert.deepEqual([r.acompanhar.confirmacao[0].podeCancelar, r.acompanhar.pinex[0].podeCancelar], [true, true]);
  assert.deepEqual(r.tarefas.map((x) => [x.agendaId, x.titulo]), [['c2', 'Informar os números da PINEX']], 'também vira tarefa em Para fazer');
  assert.deepEqual(r.acompanhar.transito.map((i) => [i.agendaId, i.slot, i.slotRotulo, i.awb, i.trackingUrl]), [['c3', '1', 'Transporte I', '222', 'https://rastreio.example.invalid/222']]);
  // Enviada em 28/09 e hoje é 02/10: 4 dias corridos (a contagem da aba Em trânsito).
  assert.equal(r.acompanhar.transito[0].diasDesdeEnvio, 4);
  // A data é a do envio já feito: em trânsito não há prazo, nem "Atrasada" (como no cartão das Pendências).
  assert.deepEqual([r.acompanhar.transito[0].prazoHoras, r.acompanhar.transito[0].prazoLabel], [null, '']);
});

test('Acompanhar: aguardando confirmação sem o e-mail do pedido vinculado vira aviso de cobrança manual', () => {
  const s = servidor();
  const r = construir(s, [
    linha(s, 'v1', '06/10/2026', [{ nome: 'MARKEN', status: 'Agendado', awb: '111' }, { nome: 'OCASA', status: 'Agendado', awb: '222' }]),
    linha(s, 'v2', '06/10/2026', [{ nome: 'OCASA', status: 'Agendado', awb: '333' }]),
    linha(s, 'v3', '06/10/2026', [{ nome: 'OCASA', status: 'Agendado', awb: '444' }])
  ], { operacoes: [
    // v1 T1: documentos gerados de novo depois do envio; o e-mail com o PDF anterior não foi vinculado.
    { agendaId: 'v1', slot: '1', courier: 'MARKEN', estado: 'ATIVA', pdfId: 'PDF', gmailMessageId: '', emailEnviadoEm: '' },
    { agendaId: 'v1', slot: '2', courier: 'OCASA', estado: 'ATIVA', pdfId: 'PDF', gmailMessageId: 'msg-2', emailEnviadoEm: new Date() },
    // v3: só a operação inativa tem o vínculo; a ativa não.
    { agendaId: 'v3', slot: '1', courier: 'OCASA', estado: 'INATIVA', pdfId: 'PDF', gmailMessageId: 'msg-old', emailEnviadoEm: new Date() }
  ] });
  assert.deepEqual(r.acompanhar.confirmacao.map((i) => [i.agendaId, i.slot, !!i.envioSemVinculo]),
    [['v1', '1', true], ['v1', '2', false], ['v2', '1', true], ['v3', '1', true]]);
});

test('Backups não agendados: Backup e Backup II, qualquer data, com prazo e sem virar tarefa', () => {
  const s = servidor();
  // Backup II persiste em uma coluna própria; aqui ela existe no fim da linha, como nos testes de Backup II.
  Object.assign(s.AGENDA_CFG.idx, { backup2Dados: 53 });
  s.AGENDA_CFG.lastCol = Math.max(s.AGENDA_CFG.lastCol, 54);
  const comBackup = (nome, status) => (row, i) => { row[i.cb.nome] = nome; row[i.cb.status] = status; row[i.cb.temp] = 'AMBIENTE'; row[i.cb.destino] = 'LAB Z'; };
  const r = construir(s, [
    linha(s, 'b1', '06/10/2026', [], {}, comBackup('OCASA', 'Não Agendado')),
    linha(s, 'b2', '20/09/2026', [], {}, comBackup('MARKEN', 'Não Agendado')),
    linha(s, 'b3', '06/10/2026', [], {}, comBackup('OCASA', 'Agendado')),
    linha(s, 'b4', '06/10/2026', [], {}, (row, i) => { row[i.backup2Dados] = JSON.stringify({ nome: 'DHL', temperatura: 'CONGELADO', status: 'Não Agendado', destino: 'LAB W' }); })
  ]);
  assert.deepEqual(r.backups.map((b) => [b.agendaId, b.slotRotulo, b.courier, b.temperatura, b.destino]).sort(), [
    ['b1', 'Backup', 'OCASA', 'AMBIENTE', 'LAB Z'], ['b2', 'Backup', 'MARKEN', 'AMBIENTE', 'LAB Z'], ['b4', 'Backup II', 'DHL', 'CONGELADO', 'LAB W']]);
  assert.deepEqual(r.tarefas, []);
  assert.ok(r.backups.every((b) => 'prazoHoras' in b && 'prazoLabel' in b && b.participante));
  // A tela destaca dia, mês e dia da semana a partir de dataOrdem (meia-noite local da data da visita).
  const b2 = r.backups.find((b) => b.agendaId === 'b2');
  assert.equal(b2.dataOrdem, new Date(2026, 8, 20).getTime());
});

test('RPC devolve acompanhar, mais adiante e backups da mesma leitura da Agenda', () => {
  const s = servidor();
  let leituras = 0;
  s.codexBootstrapTraceId_ = () => 't';
  s.codexMeasureReadPerformance_ = (_a, _b, _c, fn) => fn();
  s.codexAssertCanRead_ = () => ({ ok: true, userEmail: 'a@example.invalid' });
  s.getDashboardAgendaSheetForRead_ = () => ({});
  s.getDashboardAgendaDisplayRows_ = () => { leituras++; return [linha(s, 'r1', '30/11/2026', [{ nome: 'OCASA' }])]; };
  s.getAgendaFeriadosPendenciasMap_ = () => ({});
  s.transporteOperacoesRows_ = () => [];
  s.transporteRegistrosResumo_ = () => ({});
  s.codexGetAllowedUsers_ = () => ({});
  const r = plano(s.getTransporteTarefas({}));
  assert.equal(leituras, 1);
  assert.deepEqual(Object.keys(r.acompanhar), ['peticionamento', 'confirmacao', 'pinex', 'transito', 'confirmadas', 'vencidos']);
  assert.deepEqual([r.backups, r.maisAdiante.semanas.length], [[], 1]);
});

test('PINEX por fase: pedir a coleta, aguardar a resposta e preparar os documentos', () => {
  const s = servidor();
  const preparos = {
    'p2|1': { passo: 'pinex_numeros', versao: 3, emPreparoPor: '', emPreparoDesde: '', fasePinex: 'resposta' },
    'p3|1': { passo: 'conferir', versao: 5, emPreparoPor: '', emPreparoDesde: '', fasePinex: 'documentos' }
  };
  const r = construir(s, [
    linha(s, 'p1', '06/10/2026', [{ nome: 'Pinex' }]),
    linha(s, 'p2', '06/10/2026', [{ nome: 'PINEX (Agendamento)' }]),
    linha(s, 'p3', '06/10/2026', [{ nome: 'Pinex' }])
  ], { preparos });
  assert.deepEqual(r.tarefas.map((x) => [x.agendaId, x.titulo]), [['p1', 'Pedir a coleta à PINEX'], ['p2', 'Informar os números da PINEX'], ['p3', 'Preparar o transporte']]);
  assert.deepEqual(r.acompanhar.pinex.map((x) => x.agendaId), ['p2']);
  assert.equal(r.tarefas[1].transportes[0].situacao, 'pinex_numeros');
});

test('PINEX com o pedido de coleta já enviado fora do passo a passo: não pede de novo', () => {
  const s = servidor();
  // Caso real: Formulário enviado pelos dois transportes, operações inativadas pela reconciliação da Agenda
  // ("PINEX (Agendamento)" x "Pinex"); a PINEX respondeu só o Ambiente, lançado como AWB, e o status ficou "Docs gerados".
  const formulario = (agendaId, slot, extra) => Object.assign({ agendaId, slot, courier: 'PINEX (Agendamento)', estado: 'INATIVA', pdfId: 'PDF',
    emailEnviadoEm: '', emailIdentificadoEm: '' }, extra || {});
  const r = construir(s, [
    linha(s, 'f1', '06/10/2026', [{ nome: 'Pinex', temp: 'AMBIENTE', status: 'Docs gerados', awb: '119893' }, { nome: 'Pinex', status: 'Não Agendado' }]),
    linha(s, 'f2', '06/10/2026', [{ nome: 'Pinex' }])
  ], { operacoes: [
    formulario('f1', '1', { emailIdentificadoEm: '10/11/2026' }), formulario('f1', '2', { emailIdentificadoEm: '10/11/2026' }),
    formulario('f1', '1'), // Formulário gerado de novo e não enviado: não muda a fase
    formulario('f2', '1') // gerado e nunca enviado: o pedido ainda não saiu
  ] });
  const f1 = r.tarefas.find((t) => t.agendaId === 'f1');
  assert.deepEqual(f1.transportes.map((t) => [t.slot, t.situacao]), [['1', 'preparar'], ['2', 'pinex_numeros']]);
  assert.equal(f1.titulo, 'Preparar o transporte');
  assert.equal(r.tarefas.find((t) => t.agendaId === 'f2').titulo, 'Pedir a coleta à PINEX');
  assert.deepEqual(r.acompanhar.pinex.map((x) => [x.agendaId, x.slot]), [['f1', '2']]);
  // Documento PINEX gerado e ainda não enviado continua "Enviar o pedido de coleta".
  const comDoc = construir(s, [linha(s, 'f1', '06/10/2026', [{ nome: 'Pinex', status: 'Docs gerados', awb: '119893' }])], { operacoes: [
    formulario('f1', '1', { emailIdentificadoEm: '10/11/2026' }), { agendaId: 'f1', slot: '1', courier: 'PINEX', estado: 'ATIVA', pdfId: 'PDF2', emailEnviadoEm: '', emailIdentificadoEm: '' }
  ] });
  assert.equal(comDoc.tarefas[0].transportes[0].situacao, 'enviar_doc');
});

test('PINEX Confirmado com registro antigo em "resposta": vai para Confirmadas, sem tarefa nem aguardando PINEX', () => {
  const s = servidor();
  // Caso real (19/11): Começar criou o registro em "resposta", mas a coleta já estava confirmada por e-mail.
  const preparos = { 'k1|1': { passo: 'pinex_numeros', passoNumero: 1, versao: 3, emPreparoPor: '', emPreparoDesde: '', fasePinex: 'resposta', gruPronta: false } };
  const r = construir(s, [linha(s, 'k1', '06/10/2026', [{ nome: 'Pinex', status: 'Confirmado', awb: '120447' }])], { preparos });
  assert.deepEqual(r.tarefas, []);
  assert.deepEqual(r.acompanhar.pinex, []);
  assert.deepEqual(r.acompanhar.confirmadas.map((x) => [x.agendaId, x.slot]), [['k1', '1']]);
});

test('PINEX aguardando resposta: a tarefa respeita a janela de dias úteis e fora dela fica em Mais adiante', () => {
  const s = servidor();
  const preparos = { 'q1|1': { passo: 'pinex_numeros', passoNumero: 1, versao: 3, emPreparoPor: '', emPreparoDesde: '', fasePinex: 'resposta', gruPronta: false },
    'q2|1': { passo: 'pinex_numeros', passoNumero: 1, versao: 3, emPreparoPor: '', emPreparoDesde: '', fasePinex: 'resposta', gruPronta: false } };
  const r = construir(s, [linha(s, 'q1', '06/10/2026', [{ nome: 'Pinex' }]), linha(s, 'q2', '30/11/2026', [{ nome: 'Pinex' }])], { preparos });
  assert.deepEqual(r.tarefas.map((x) => [x.agendaId, x.titulo, x.parouNoPasso]), [['q1', 'Informar os números da PINEX', 1]]);
  assert.deepEqual(r.maisAdiante.semanas.flatMap((w) => w.itens.map((i) => [i.agendaId, i.situacao])), [['q2', 'pinex_numeros']]);
});

test('envio iniciado fora da janela aparece no Para fazer com o passo e a pessoa; o não iniciado fica em Mais adiante', () => {
  const s = servidor();
  const ativo = new FakeDate().toISOString();
  const preparo = (extra) => Object.assign({ passo: '', passoNumero: 0, passoTotal: 0, versao: 1, emPreparoPor: '', emPreparoDesde: '', fasePinex: '', gruPronta: false }, extra);
  // Caso real (22/12): envios de 07/01 preparados antes das festas sumiam em "Em breve", sem passo nem botão.
  const r = construir(s, [
    linha(s, 'i0', '06/10/2026', [{ nome: 'MARKEN' }]),
    linha(s, 'i1', '30/11/2026', [{ nome: 'OCASA' }, { nome: 'MARKEN' }]),
    linha(s, 'i2', '30/11/2026', [{ nome: 'OCASA' }]),
    linha(s, 'i3', '01/12/2026', [{ nome: 'OCASA', status: 'Docs gerados', awb: '1' }]),
    linha(s, 'i4', '01/12/2026', [{ nome: 'OCASA', status: 'Aguardando peticionamento', awb: '2' }]),
    linha(s, 'i5', '02/12/2026', [{ nome: 'OCASA' }])
  ], {
    preparos: {
      'i1|1': preparo({ passo: 'gerar', passoNumero: 2, passoTotal: 4 }),
      // Aberto agora, ainda sem passo gravado.
      'i2|1': preparo({ emPreparoPor: 'ana@example.invalid', emPreparoDesde: ativo }),
      // Parado no formulário ANVISA, por concluir.
      'i3|1': preparo({ passo: 'anvisa', passoNumero: 3, passoTotal: 3 }),
      'i4|1': preparo({ passo: 'peticionando', passoNumero: 3, passoTotal: 3 }),
      // Posse antiga, já expirada, sem passo: não conta como iniciado.
      'i5|1': preparo({ emPreparoPor: 'ana@example.invalid', emPreparoDesde: '2026-09-01T10:00:00.000Z' })
    },
    nomes: { 'ana@example.invalid': 'Ana' }
  });
  assert.deepEqual(r.tarefas.map((t) => [t.agendaId, t.transportes.map((x) => x.slot), t.parouNoPassoNome, t.comPessoa]),
    [['i0', ['1'], '', ''], ['i1', ['1'], 'gerar', ''], ['i2', ['1'], '', 'Ana'], ['i3', ['1'], 'anvisa', '']], 'a mais próxima continua primeiro');
  assert.deepEqual(r.maisAdiante.semanas.flatMap((w) => w.itens.map((i) => [i.agendaId, i.slot])), [['i1', '2'], ['i5', '1']]);
  assert.equal(r.maisAdiante.transportes, 2);
  assert.deepEqual(r.acompanhar.peticionamento.map((x) => x.agendaId), ['i4'], 'peticionamento em qualquer data, em Acompanhar');
});

test('"Pronto, enviei" sem o e-mail identificado: conferir o envio, com quem marcou e quando; sem marca segue "Enviar"', () => {
  const s = servidor();
  const operacao = (agendaId, slot) => ({ agendaId, slot, estado: 'ATIVA', pdfId: 'PDF', emailEnviadoEm: '', emailIdentificadoEm: '' });
  const concluido = { passo: 'concluido', passoNumero: 0, versao: 5, atualizadoEm: '2026-10-02T11:28:05.383Z', atualizadoPor: 'ana@example.invalid', emPreparoPor: '', emPreparoDesde: '', fasePinex: '', gruPronta: false };
  const r = construir(s, [
    // m1: o caso real (Marken, AWB, Docs gerados, passo a passo concluído).
    linha(s, 'm1', '06/10/2026', [{ nome: 'MARKEN', status: 'Docs gerados', awb: '620X1' }]),
    // m2: documentos gerados, ainda no passo Enviar (não marcou): segue Enviar.
    linha(s, 'm2', '06/10/2026', [{ nome: 'MARKEN', status: 'Docs gerados', awb: '620X2' }]),
    // m3: dois transportes, só um marcado como enviado: título de enviar, marca só no transporte concluído.
    linha(s, 'm3', '06/10/2026', [{ nome: 'MARKEN', status: 'Docs gerados', awb: '620X3' }, { nome: 'OCASA', status: 'Docs gerados', awb: 'PK3' }]),
    // m4: concluído, mas a Agenda já está Agendado (monitor achou o e-mail): sem tarefa.
    linha(s, 'm4', '06/10/2026', [{ nome: 'MARKEN', status: 'Agendado', awb: '620X4' }])
  ], {
    operacoes: [operacao('m1', '1'), operacao('m2', '1'), operacao('m3', '1'), operacao('m3', '2')],
    preparos: { 'm1|1': concluido, 'm2|1': Object.assign({}, concluido, { passo: 'enviar', passoNumero: 3, passoTotal: 3 }), 'm3|1': concluido, 'm4|1': concluido },
    nomes: { 'ana@example.invalid': 'Ana' }
  });
  const t = (id) => r.tarefas.find((x) => x.agendaId === id);
  assert.deepEqual(r.tarefas.map((x) => x.agendaId).sort(), ['m1', 'm2', 'm3']);
  assert.equal(t('m1').titulo, 'Conferir o envio do pedido de coleta');
  assert.deepEqual([t('m1').marcadoEnviadoEm, t('m1').marcadoEnviadoPor], ['2026-10-02T11:28:05.383Z', 'Ana']);
  assert.equal(t('m2').titulo, 'Enviar o pedido de coleta à courier');
  assert.deepEqual([t('m2').marcadoEnviadoEm, t('m2').marcadoEnviadoPor, t('m2').parouNoPasso], ['', '', 3]);
  assert.equal(t('m3').titulo, 'Enviar o pedido de coleta à courier');
  assert.equal(t('m3').marcadoEnviadoPor, 'Ana');
  assert.deepEqual(t('m3').transportes.map((x) => x.marcadoEnviadoPor), ['Ana', '']);
});

test('"Parou no passo N" vem do número gravado com o passo e some quando o passo não é numerável', () => {
  const s = servidor();
  const preparos = { 'n1|1': { passo: 'gerar', passoNumero: 3, passoTotal: 4, versao: 2, emPreparoPor: '', emPreparoDesde: '', fasePinex: '', gruPronta: false },
    'n2|1': { passo: 'concluido', passoNumero: 0, versao: 2, emPreparoPor: '', emPreparoDesde: '', fasePinex: '', gruPronta: false },
    // Gravado antes do total existir: fica só o nome do passo.
    'n4|1': { passo: 'conferir', passoNumero: 1, versao: 2, emPreparoPor: '', emPreparoDesde: '', fasePinex: '', gruPronta: false } };
  const r = construir(s, [linha(s, 'n1', '06/10/2026', [{ nome: 'OCASA' }]), linha(s, 'n2', '06/10/2026', [{ nome: 'OCASA' }]), linha(s, 'n3', '06/10/2026', [{ nome: 'OCASA' }]), linha(s, 'n4', '06/10/2026', [{ nome: 'OCASA' }])], { preparos });
  assert.deepEqual(r.tarefas.map((x) => [x.agendaId, x.parouNoPasso, x.parouNoPassoNome, x.parouNoPassoTotal]),
    [['n1', 3, 'gerar', 4], ['n2', 0, '', 0], ['n3', 0, '', 0], ['n4', 1, 'conferir', 0]]);
});

test('PINEX com os documentos gerados no passo a passo: enviar (com a GRU no título), não preparar de novo', () => {
  const s = servidor();
  const formulario = { agendaId: 'p1', slot: '1', courier: 'PINEX (Agendamento)', estado: 'INATIVA', pdfId: 'PDF', emailIdentificadoEm: '01/10/2026', emailEnviadoEm: '' };
  const linhas = [linha(s, 'p1', '06/10/2026', [{ nome: 'Pinex', status: 'Docs gerados', awb: '94624' }])];
  const preparo = (extra) => ({ 'p1|1': Object.assign({ passo: 'enviar', passoNumero: 1, versao: 9, emPreparoPor: '', emPreparoDesde: '', fasePinex: 'documentos', gruPronta: true }, extra) });
  const titulo = (preparos) => construir(s, linhas, { operacoes: [formulario], preparos }).tarefas.map((t) => [t.titulo, t.transportes[0].situacao]);
  assert.deepEqual(titulo(preparo()), [['Anexar a GRU e o extrato e enviar à courier', 'enviar_doc']]);
  assert.deepEqual(titulo(preparo({ passo: 'concluido', passoNumero: 0 })), [['Anexar a GRU e o extrato e enviar à courier', 'enviar_doc']]);
  // Números recebidos e documentos ainda por gerar: continua "Preparar".
  assert.deepEqual(titulo(preparo({ passo: 'conferir', gruPronta: false })), [['Preparar o transporte', 'preparar']]);
  assert.deepEqual(titulo({}), [['Preparar o transporte', 'preparar']]);
});

test('envio internacional parado no formulário ANVISA com status "Docs gerados": a tarefa não manda enviar à courier', () => {
  const s = servidor();
  const linhas = [linha(s, 'o1', '06/10/2026', [{ nome: 'OCASA', status: 'Docs gerados', awb: 'PK2' }])];
  const operacoes = [{ agendaId: 'o1', slot: '1', courier: 'OCASA', estado: 'ATIVA', pdfId: 'PDF', emailEnviadoEm: '', emailIdentificadoEm: '' }];
  const titulo = (passo, gruPronta) => construir(s, linhas, { operacoes, preparos: { 'o1|1': { passo, passoNumero: 1, fasePinex: '', gruPronta: !!gruPronta } } }).tarefas[0].titulo;
  assert.equal(titulo('anvisa'), 'Preparar o transporte');
  assert.equal(titulo('peticionando'), 'Preparar o transporte');
  assert.equal(titulo('enviar', true), 'Anexar a GRU e o extrato e enviar à courier');
  assert.equal(titulo('enviar'), 'Enviar o pedido de coleta à courier');
});

// Nome e antecedência como transporteCaixasRegras_ devolve a partir do cadastro da courier.
const CAIXA = {
  BIOSYSTEM: { nome: 'BioSystem', prazoDiasUteis: 0 }, SEPIO: { nome: 'Sepio', prazoDiasUteis: 0 },
  CREDO_CUBE: { nome: 'Crēdo Cube', prazoDiasUteis: 2 }, EXTREME_AMBIENT: { nome: 'Extreme Ambient', prazoDiasUteis: 3 }
};

test('caixa especial pela regra do projeto no Para fazer e no Mais adiante, com o prazo para pedir à courier', () => {
  const s = servidor();
  const regra = (courier, temperatura, tipoCaixa) => ({ nomeAbreviado: 'Estudo X', codigo: '', courier, temperatura, destino: 'LAB X', tipoCaixa, ...CAIXA[tipoCaixa] });
  const regras = [regra('MARKEN', 'AMBIENTE', 'EXTREME_AMBIENT'), regra('MARKEN', 'REFRIGERADO', 'CREDO_CUBE'), regra('OCASA', 'AMBIENTE', 'SEPIO'),
    { nomeAbreviado: 'Outro', erro: 'Revise as caixas especiais no cadastro do projeto.' }];
  const r = construir(s, [
    // Hoje: sexta 02/10; segunda 05/10 é feriado.
    linha(s, 'x1', '08/10/2026', [{ nome: 'MARKEN', temp: 'AMBIENTE' }]),
    linha(s, 'x2', '07/10/2026', [{ nome: 'MARKEN', temp: 'AMBIENTE' }, { nome: 'DHL', temp: 'AMBIENTE' }]),
    linha(s, 'x3', '06/10/2026', [{ nome: 'MARKEN', temp: 'REFRIGERADO' }]),
    linha(s, 'x4', '30/11/2026', [{ nome: 'OCASA', temp: 'AMBIENTE' }])
  ]);
  s.transporteTarefasAnotarCaixas_(r, regras, { '2026-10-05': true }, new FakeDate());
  Object.assign(r, plano(r));
  const porId = Object.fromEntries(r.tarefas.map((t) => [t.agendaId, t.transportes.map((x) => x.caixa || null)]));
  // Extreme Ambient (3 dias úteis): na quinta 08/10, pedir até sexta 02/10 (terça, quarta e quinta depois dela).
  assert.deepEqual(porId.x1, [{ tipo: 'EXTREME_AMBIENT', rotulo: 'Extreme Ambient', pedirAte: '02/10/2026', atrasado: false }]);
  // Na quarta 07/10 o prazo era quinta 01/10 (o feriado não conta): passou. A DHL não tem regra.
  assert.deepEqual(porId.x2, [{ tipo: 'EXTREME_AMBIENT', rotulo: 'Extreme Ambient', pedirAte: '01/10/2026', atrasado: true }, null]);
  // Crēdo Cube (2 dias úteis) na terça 06/10: pedir até quinta 01/10.
  assert.deepEqual(porId.x3, [{ tipo: 'CREDO_CUBE', rotulo: 'Crēdo Cube', pedirAte: '01/10/2026', atrasado: true }]);
  // Sepio não tem prazo; o Mais adiante também recebe a caixa.
  assert.deepEqual(plano(r.maisAdiante.semanas[0].itens[0].caixa), { tipo: 'SEPIO', rotulo: 'Sepio', pedirAte: '', atrasado: false });
});

test('caixa especial com prazo: a tarefa sobe no Para fazer quando o prazo vence antes de outros envios', () => {
  const s = servidor();
  const regras = [{ nomeAbreviado: 'Estudo X', codigo: '', courier: 'MARKEN', temperatura: 'AMBIENTE', destino: 'LAB X', tipoCaixa: 'EXTREME_AMBIENT', ...CAIXA.EXTREME_AMBIENT }];
  // Hoje: sexta 02/10. b1 sai na quinta 08/10, mas a Extreme Ambient precisa ser pedida até segunda 05/10: vem antes de a1 (06/10) e a2.
  const linhas = () => [
    linha(s, 'a1', '06/10/2026', [{ nome: 'DHL', temp: 'AMBIENTE' }]),
    linha(s, 'a2', '07/10/2026', [{ nome: 'DHL', temp: 'CONGELADO' }]),
    linha(s, 'b1', '08/10/2026', [{ nome: 'MARKEN', temp: 'CONGELADO' }, { nome: 'MARKEN', temp: 'AMBIENTE' }])
  ];
  const r = construir(s, linhas());
  assert.deepEqual(r.tarefas.map((t) => t.agendaId), ['a1', 'a2', 'b1'], 'antes das caixas, pela data do envio');
  s.transporteTarefasAnotarCaixas_(r, regras, {}, new FakeDate());
  assert.deepEqual(plano(r.tarefas.map((t) => t.agendaId)), ['b1', 'a1', 'a2']);
  assert.equal(r.tarefas[0].transportes[1].caixa.pedirAte, '05/10/2026');
  assert.equal(Object.keys(r.tarefas[0]).some((k) => k.startsWith('_')), false, 'campos auxiliares não vão para a tela');
  // Caixa sem prazo (Sepio) ou sem regra: a ordem continua a do envio.
  const sem = construir(s, linhas());
  s.transporteTarefasAnotarCaixas_(sem, [Object.assign({}, regras[0], { courier: 'OCASA', tipoCaixa: 'SEPIO', ...CAIXA.SEPIO })], {}, new FakeDate());
  assert.deepEqual(plano(sem.tarefas.map((t) => t.agendaId)), ['a1', 'a2', 'b1']);
});

test('caixa especial: regra duplicada não é resolvida por palpite e sem regras nada muda', () => {
  const s = servidor();
  const r = construir(s, [linha(s, 'y1', '08/10/2026', [{ nome: 'MARKEN', temp: 'AMBIENTE' }])]);
  const regra = { nomeAbreviado: 'Estudo X', courier: 'MARKEN', temperatura: 'AMBIENTE', destino: 'LAB X', tipoCaixa: 'EXTREME_AMBIENT', ...CAIXA.EXTREME_AMBIENT };
  s.transporteTarefasAnotarCaixas_(r, [regra, regra], {}, new FakeDate());
  s.transporteTarefasAnotarCaixas_(r, [], {}, new FakeDate());
  assert.equal(r.tarefas[0].transportes[0].caixa, undefined);
});

test('RPC: regras de caixa lidas uma vez e só com transportes na lista; falha na leitura não derruba a lista', () => {
  const s = servidor();
  let linhas = [linha(s, 'z1', '08/10/2026', [{ nome: 'MARKEN', temp: 'AMBIENTE' }]), linha(s, 'z2', '30/11/2026', [{ nome: 'MARKEN', temp: 'AMBIENTE' }])];
  let leituras = 0;
  s.codexBootstrapTraceId_ = () => 't';
  s.codexMeasureReadPerformance_ = (_a, _b, _c, fn) => fn();
  s.codexAssertCanRead_ = () => ({ ok: true, userEmail: 'a@example.invalid' });
  s.getDashboardAgendaSheetForRead_ = () => ({});
  s.getDashboardAgendaDisplayRows_ = () => linhas;
  s.getAgendaFeriadosPendenciasMap_ = () => ({});
  s.transporteOperacoesRows_ = () => [];
  s.transporteRegistrosResumo_ = () => ({});
  s.codexGetAllowedUsers_ = () => ({});
  s.transporteCaixasRegras_ = () => { leituras++; return [{ nomeAbreviado: 'Estudo X', courier: 'MARKEN', temperatura: 'AMBIENTE', destino: 'LAB X', tipoCaixa: 'BIOSYSTEM', ...CAIXA.BIOSYSTEM }]; };
  const r = plano(s.getTransporteTarefas({}));
  assert.equal(leituras, 1);
  assert.equal(r.tarefas[0].transportes[0].caixa.rotulo, 'BioSystem');
  assert.equal(r.maisAdiante.semanas[0].itens[0].caixa.rotulo, 'BioSystem');
  linhas = [];
  plano(s.getTransporteTarefas({}));
  assert.equal(leituras, 1, 'sem transportes, as regras não são lidas');
  linhas = [linha(s, 'z3', '08/10/2026', [{ nome: 'MARKEN', temp: 'AMBIENTE' }])];
  s.transporteCaixasRegras_ = () => { throw new Error('Projetos indisponível'); };
  const semCaixa = plano(s.getTransporteTarefas({}));
  assert.deepEqual([semCaixa.ok, semCaixa.tarefas.length, semCaixa.tarefas[0].transportes[0].caixa], [true, 1, undefined]);
});

test('caixa especial com prazo antecipa a entrada no Para fazer: a janela conta até o "pedir até"', () => {
  const s = servidor();
  const regras = [{ nomeAbreviado: 'Estudo X', codigo: '', courier: 'MARKEN', temperatura: 'AMBIENTE', destino: 'LAB X', tipoCaixa: 'EXTREME_AMBIENT',
    nome: 'Extreme Ambient', prazoDiasUteis: 5 }, { nomeAbreviado: 'Outro', erro: 'Revise as caixas especiais no cadastro do projeto.' }];
  const linhas = () => [
    // Hoje: sexta 02/10; segunda 05/10 é feriado. Envio na terça 20/10: 11 dias úteis adiante, fora da janela de 7.
    linha(s, 'c1', '20/10/2026', [{ nome: 'MARKEN', temp: 'AMBIENTE' }, { nome: 'MARKEN', temp: 'CONGELADO' }]),
    linha(s, 'c2', '27/10/2026', [{ nome: 'MARKEN', temp: 'AMBIENTE' }])
  ];
  const sem = construir(s, linhas());
  assert.deepEqual(sem.tarefas.map((t) => t.agendaId), []);
  assert.deepEqual(sem.maisAdiante.semanas.flatMap((w) => w.itens.map((x) => [x.agendaId, x.slotRotulo, x.viraTarefaEm])),
    [['c1', 'Transporte I', '09/10/2026'], ['c1', 'Transporte II', '09/10/2026'], ['c2', 'Transporte I', '16/10/2026']]);
  const r = construir(s, linhas(), { caixasRegras: regras });
  // c1: Extreme Ambient com 5 dias úteis -> pedir até terça 13/10, a 6 dias úteis de hoje: o Transporte I já é tarefa.
  // O Transporte II (congelado, sem caixa) segue a data do envio e fica no Mais adiante.
  assert.deepEqual(r.tarefas.map((t) => [t.agendaId, t.transportes.map((x) => x.slotRotulo)]), [['c1', ['Transporte I']]]);
  // c2: pedir até terça 20/10; entra no Para fazer em 09/10 (7 dias úteis antes do prazo da caixa), não em 16/10.
  assert.deepEqual(r.maisAdiante.semanas.flatMap((w) => w.itens.map((x) => [x.agendaId, x.slotRotulo, x.viraTarefaEm])),
    [['c1', 'Transporte II', '09/10/2026'], ['c2', 'Transporte I', '09/10/2026']]);
  // Caixa sem prazo não muda nada.
  const semPrazo = construir(s, linhas(), { caixasRegras: [Object.assign({}, regras[0], { prazoDiasUteis: 0 })] });
  assert.deepEqual(semPrazo.tarefas.map((t) => t.agendaId), []);
});

test('data passada sem desfecho: aparece por 30 dias, com pedido ou sem; concluídos, cancelados e reagendados ficam fora', () => {
  const s = servidor();
  const r = construir(s, [
    linha(s, 'v1', '01/10/2026', [{ nome: 'MARKEN', status: 'Agendado', awb: '1' }], { status: 'Realizado' }),
    linha(s, 'v2', '30/09/2026', [{ nome: 'OCASA' }, { nome: 'DHL', status: 'Docs gerados', awb: '2' }, { nome: 'DHL', status: 'Enviado', awb: '3' }]),
    linha(s, 'v3', '02/09/2026', [{ nome: 'OCASA' }]), // 30 dias: ainda aparece
    linha(s, 'v4', '01/09/2026', [{ nome: 'OCASA' }]),
    linha(s, 'v5', '01/10/2026', [{ nome: 'OCASA', status: 'Cancelado' }, { nome: 'OCASA', status: 'Entregue' }, { nome: 'OCASA', status: 'Confirmado' }]),
    linha(s, 'v6', '01/10/2026', [{ nome: 'OCASA' }], { status: 'Cancelado' }),
    linha(s, 'v7', '01/10/2026', [{ nome: 'OCASA' }], { status: 'Reagendado' }),
    linha(s, 'v8', '02/10/2026', [{ nome: 'OCASA', status: 'Agendado', awb: '4' }])
  ]);
  assert.deepEqual(r.acompanhar.vencidos.map((v) => [v.agendaId, v.slot, v.pedido]).sort(),
    [['v1', '1', true], ['v2', '1', false], ['v2', '2', false], ['v3', '1', false]]);
  assert.deepEqual(r.acompanhar.confirmacao.map((v) => v.agendaId), ['v8'], 'a de hoje segue em Acompanhar');
  assert.deepEqual(r.tarefas, []);
});

// Leitura em lote (API Sheets): o servidor de teste com a planilha que proíbe a leitura aba a aba.
function servidorLote(batchGet) {
  const s = servidor();
  const proibido = () => { throw new Error('leitura aba a aba'); };
  const ss = { getId: () => 'PLANILHA', getSpreadsheetTimeZone: () => 'America/Sao_Paulo', getSheetByName: proibido };
  const formatDate = s.Utilities.formatDate;
  s.Utilities = { formatDate: (d, fuso, formato) => (formato === 'Z' ? '-0300' : formatDate(d, fuso, formato)) };
  s.getCodexSpreadsheet_ = () => ss;
  s.SpreadsheetApp = { getActiveSpreadsheet: () => ss };
  s.Sheets = { Spreadsheets: { Values: { batchGet } } };
  s.codexBootstrapTraceId_ = () => 'trace';
  s.codexMeasureReadPerformance_ = (_op, _etapa, _meta, fn) => fn();
  s.getDashboardAgendaSheetForRead_ = () => ({});
  s.getDashboardAgendaDisplayRows_ = () => [linha(s, 'r1', '06/10/2026', [{ nome: 'OCASA' }])];
  s.getAgendaFeriadosPendenciasMap_ = () => ({});
  s.codexAssertCanRead_ = (leitura) => {
    leitura.users = { 'ana@example.invalid': { firstName: 'Ana' } };
    return { ok: true, role: 'user', userEmail: 'outra@example.invalid' };
  };
  return s;
}

// Número de série do Sheets para o instante, na hora de Brasília (-03:00).
const serial = (instante) => (instante.getTime() - 3 * 3600000) / 86400000 + 25569;

test('lote: uma chamada traz operações, registros e regras de caixa; linhas completadas e datas convertidas', () => {
  const chamadas = [];
  let s;
  const agora = new FakeDate();
  s = servidorLote((id, opcoes) => {
    chamadas.push([id, opcoes]);
    return { valueRanges: [
      // A API omite as células vazias do fim da linha.
      { values: [s.TRANSPORTE_OPERACOES_HEADERS_.slice(), ['r1', '1', 'IPS-TRP-R1-T1', 'OCASA', serial(agora), 'u', 'PDF1']] },
      { values: [s.TRANSPORTE_REGISTROS_HEADERS_.slice(), ['r1|1', 'r1', '1', '{"passoNumero":2,"passoTotal":4}', 'gerar', 1, serial(agora), 'u', 'ana@example.invalid', serial(agora)]] },
      { values: [['ID', 'Nome', 'Codigo', 'Caixas especiais transporte (JSON)'], ['P1', 'Estudo X']] },
      { values: [['ID_Courier', 'Courier'], ['COU-1', 'OCASA'], ['COU-2']] },
      { values: [['ID', 'Nome'], ['L1', 'LAB X', 'Laboratório X']] },
      { values: [['Chave']] }
    ] };
  });
  let fontes;
  const regrasReais = s.transporteCaixasRegras_;
  s.transporteCaixasRegras_ = (chave, f) => { fontes = f; return regrasReais(chave, f); };
  const r = plano(s.getTransporteTarefas({}));
  assert.equal(chamadas.length, 1, 'uma chamada só');
  assert.equal(chamadas[0][0], 'PLANILHA');
  assert.deepEqual(plano(chamadas[0][1]), { ranges: ["'Transporte_Operacoes'", "'Transporte_Registros'", "'Projetos'", "'Courier'", "'LabCentral'", "'Courier_Lembretes'"],
    valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'SERIAL_NUMBER' });
  // Operação com PDF e sem e-mail: enviar. Registro: com Ana (preparo ativo, data convertida), parado no passo 2 de 4.
  assert.equal(r.tarefas.length, 1);
  assert.equal(r.tarefas[0].transportes[0].situacao, 'enviar_doc');
  assert.equal(r.tarefas[0].comPessoa, 'Ana');
  assert.equal(r.tarefas[0].parouNoPassoTotal, 4);
  // Regras de caixa a partir das abas do lote, sem reler Projetos, Courier e LabCentral.
  assert.deepEqual(plano(fontes.projetos), [['ID', 'Nome', 'Codigo', 'Caixas especiais transporte (JSON)'], ['P1', 'Estudo X', '', '']]);
  assert.deepEqual(plano(fontes.couriers).map((c) => [c.id, c.nome]), [['COU-1', 'OCASA']]);
  assert.deepEqual(plano(fontes.labs), [{ id: 'L1', nome: 'LAB X', nomeAbreviado: 'LAB X', nomeCompleto: 'Laboratório X' }]);
});

test('lote: datas do registro voltam ao mesmo instante, e o que não é número passa igual', () => {
  const s = servidorLote(() => ({}));
  const instante = new Date(Date.UTC(2026, 11, 4, 17, 7, 50));
  const m = s.transporteTarefasMatrizLote_([['A', 'B', 'C'], ['x', serial(instante)], [], ['y', '2026-12-04T17:07:50.000Z', 3]], [1], 'America/Sao_Paulo');
  assert.equal(m[1][1].toISOString(), instante.toISOString());
  assert.deepEqual(m.map((row) => row.length), [3, 3, 3, 3]);
  assert.deepEqual(plano(m[2]), ['', '', '']);
  assert.equal(m[3][1], '2026-12-04T17:07:50.000Z');
  assert.equal(m[0][1], 'B', 'cabeçalho não é convertido');
});

test('lote: sem a API ou com falha (aba ausente), cada etapa lê a sua aba como antes', () => {
  for (const batchGet of [() => { throw new Error('Unable to parse range'); }, () => ({ valueRanges: [] }), null]) {
    const s = servidorLote(batchGet);
    if (!batchGet) s.Sheets = undefined;
    const args = [];
    s.transporteOperacoesRows_ = (l) => { args.push(['operacoes', l]); return []; };
    s.transporteRegistrosResumo_ = (l) => { args.push(['registros', l]); return {}; };
    s.transporteCaixasRegras_ = (_k, f) => { args.push(['caixas', f]); return []; };
    assert.equal(plano(s.getTransporteTarefas({})).ok, true);
    assert.deepEqual(args, [['operacoes', undefined], ['registros', undefined], ['caixas', undefined]]);
  }
});

// 04/12: logo depois do "Pronto, enviei", antes do monitor rodar, a visita marcada virava a Próxima tarefa com alerta.
test('visita já marcada como enviada vai para depois das pendentes, mesmo com envio mais cedo', () => {
  const s = servidor();
  const operacao = (agendaId, slot) => ({ agendaId, slot, estado: 'ATIVA', pdfId: 'PDF', emailEnviadoEm: '', emailIdentificadoEm: '' });
  const concluido = { passo: 'concluido', passoNumero: 0, versao: 5, atualizadoEm: '2026-10-02T11:28:05.383Z', atualizadoPor: 'ana@example.invalid', emPreparoPor: '', emPreparoDesde: '', fasePinex: '', gruPronta: false };
  const r = construir(s, [
    linha(s, 'cedo', '05/10/2026', [{ nome: 'MARKEN', status: 'Docs gerados', awb: '620X1' }]),
    linha(s, 'meio', '06/10/2026', [{ nome: 'MARKEN', status: 'Docs gerados', awb: '620X3' }, { nome: 'OCASA', status: 'Docs gerados', awb: 'PK3' }]),
    linha(s, 'tarde', '07/10/2026', [{ nome: 'MARKEN', status: 'Docs gerados', awb: '620X2' }])
  ], {
    operacoes: [operacao('cedo', '1'), operacao('meio', '1'), operacao('meio', '2'), operacao('tarde', '1')],
    preparos: { 'cedo|1': concluido, 'meio|1': concluido },
    nomes: { 'ana@example.invalid': 'Ana' }
  });
  // "meio" tem um transporte ainda por enviar: continua pendente, na ordem da data.
  assert.deepEqual(r.tarefas.map((x) => [x.agendaId, x.aguardandoEnvio]), [['meio', false], ['tarde', false], ['cedo', true]]);
});

test('reagendamento: data mudou depois do pedido sai de Acompanhar e Confirmadas e vai para o topo do Para fazer', () => {
  const s = servidor();
  const linhas = [
    linha(s, 'antes', '06/10/2026', [{ nome: 'OCASA' }]),
    linha(s, 'r1', '30/11/2026', [{ nome: 'MARKEN', status: 'Confirmado', awb: '1' }]),
    linha(s, 'r2', '20/10/2026', [{ nome: 'OCASA', status: 'Agendado', awb: '2' }]),
    linha(s, 'igual', '20/10/2026', [{ nome: 'OCASA', status: 'Agendado', awb: '3' }]),
    linha(s, 'avisada', '20/10/2026', [{ nome: 'OCASA', status: 'Agendado', awb: '4' }]),
    linha(s, 'semreg', '20/10/2026', [{ nome: 'OCASA', status: 'Confirmado', awb: '5' }]),
    linha(s, 'enviado', '20/10/2026', [{ nome: 'OCASA', status: 'Enviado', awb: '6' }]),
    linha(s, 'coletado', '20/10/2026', [{ nome: 'OCASA', status: 'Coletado', awb: '7' }]),
    linha(s, 'preparando', '20/10/2026', [{ nome: 'OCASA', status: 'Agendado', awb: '8' }])
  ];
  const p = (extra) => Object.assign({ passo: 'concluido', passoNumero: 0, passoTotal: 0, dataEnvio: '2026-10-08' }, extra || {});
  const r = construir(s, linhas, { preparos: {
    'r1|1': p({ dataEnvio: '2026-10-07' }), 'r2|1': p({ passo: 'enviar', passoNumero: 3, passoTotal: 3 }), 'igual|1': p({ dataEnvio: '2026-10-20' }),
    'avisada|1': p({ dataAvisada: '2026-10-20' }), 'enviado|1': p(), 'coletado|1': p(),
    'preparando|1': p({ passo: 'gerar', passoNumero: 2, passoTotal: 3, dataEnvio: '2026-10-20', reagendaDe: '2026-10-09' })
  } });
  assert.deepEqual(r.tarefas.map((t) => t.agendaId), ['r1', 'r2', 'preparando', 'antes']);
  assert.deepEqual([r.tarefas[0].titulo, r.tarefas[0].reagendaDe, r.tarefas[0].transportes[0].situacao], ['Reagendar: era 07/10, agora 30/11', '07/10', 'reagendar']);
  // O passo do pedido anterior nao e ponto de parada; o do reagendamento em curso, sim.
  assert.deepEqual(r.tarefas.map((t) => t.parouNoPasso), [0, 0, 2, 0]);
  assert.deepEqual(r.acompanhar.confirmacao.map((i) => i.agendaId), ['igual', 'avisada']);
  assert.deepEqual(r.acompanhar.confirmadas.map((i) => i.agendaId), ['semreg']);
});

test('resumo dos registros lê as datas do reagendamento sem interpretar texto digitado', () => {
  const s = servidor();
  const cab = [...s.TRANSPORTE_REGISTROS_HEADERS_];
  const json = JSON.stringify({ observacoes: '"reagendaDe":"2020-01-01"', dataEnvio: '2027-01-12', dataAvisada: '2027-01-12' });
  const r = plano(s.transporteRegistrosResumo_([cab, ['a|1', 'a', '1', json, 'concluido', 3, '', '', '', '']]));
  assert.deepEqual([r['a|1'].dataEnvio, r['a|1'].dataAvisada, r['a|1'].reagendaDe], ['2027-01-12', '2027-01-12', '']);
});
