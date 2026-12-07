'use strict';
/* global window, document */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadPlaywright } = require('../helpers/playwright-runtime');
const { agendaBrowserFixture } = require('../helpers/agenda-browser-fixture');
let browser;
before(async () => { browser = await loadPlaywright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

async function scenario(run, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Asia/Tokyo', ...options });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(3000);
    const errors = await agendaBrowserFixture(page);
    assert.equal(await page.title(), 'Agenda — teste local');
    assert.ok((await page.locator('body').innerText()).includes('AGENDA'));
    await run(page);
    assert.deepEqual(errors, [], 'nenhum erro de JavaScript ou console');
  } finally { await context.close(); }
}

test('Visita exige campo Visita na criacao e edicao, inclusive sem SoA ou Lab Central', async () => {
  for (const width of [1280, 390]) {
    for (const editing of [false, true]) {
      await scenario(async page => {
        await page.evaluate(editing => {
          document.getElementById('agendaCreatePanel').classList.remove('open');
          window._agendaEditId = '';
          const data = { ...window._agendaDados, tiposEvento: ['Visita', 'Envio de amostras'], status: ['Agendado'], courierConfig: {}, projectCourierMap: {}, emailLabAtivo: false };
          ['medicos', 'prestadores', 'monitores', 'salasMonitoria', 'couriers', 'temperaturas', 'statusCourier', 'laboratoriosDestino', 'procedimentoChips', 'laboratorios', 'feriados'].forEach(key => { data[key] = []; });
          window.applyAgendaFormData(data);
          if (editing) {
            window.agendaAbrirEdicaoComRegistroPronto_({ id: 'A', tipo: 'Visita', status: 'Agendado', dataIso: '2026-10-06', hora: '08:00', projeto: 'Estudo A', labCentral: 'Nao', visita: '' });
          } else {
            window.agendaAbrirCreatePanelNovoPronto_();
            window.setAgendaSelectValue('agTipo', 'Visita');
            document.getElementById('agData').value = '2026-10-06';
            document.getElementById('agHora').value = '08:00';
            window.setAgendaSelectValue('agProjeto', 'Estudo A');
            document.getElementById('agLabCentral').value = 'Nao';
            window.onAgendaTipoChange();
          }
          window.setAgendaSelectValue('agProjeto', 'Estudo A');
          window.atualizarAgendaVisitasSoA();
          window.calls.filter(c => c.method === 'getAgendaVisitasSoASugeridas').at(-1).success({ visitas: [] });
          window.updateAgendaSaveAvailability(false);
          window.calls.length = 0;
        }, editing);
        assert.equal(await page.locator('#agVisitaRequired').isVisible(), true);
        assert.equal(await page.locator('#agVisita').evaluate(el => el.required), true);
        assert.equal(await page.locator('#agVisita').getAttribute('aria-required'), 'true');
        assert.match(await page.locator('#agVisitaSoAHint').innerText(), /não possui Cronograma de Avaliações/);
        assert.equal(await page.locator('#btnSalvarAgenda').isEnabled(), false);
        await page.locator('#agVisita').fill('   ');
        await page.evaluate(() => window.salvarAgendaEvento());
        assert.equal(await page.locator('#agVisita').getAttribute('aria-invalid'), 'true');
        assert.equal(await page.locator('#errAgVisita').isVisible(), true);
        assert.equal(await page.evaluate(() => window.calls.some(c => /salvarNovoEvento|atualizarAgendaEventoCompleto/.test(c.method))), false);
        if (editing) {
          await page.locator('#agVisitaWrap').scrollIntoViewIfNeeded();
          const dir = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
          fs.mkdirSync(dir, { recursive: true });
          await page.screenshot({ path: path.join(dir, 'visita-obrigatoria-' + width + '.png') });
          await page.locator('#agVisitaWrap').screenshot({ path: path.join(dir, 'visita-obrigatoria-campo-' + width + '.png') });
        }
        await page.locator('#agTipo').selectOption('Envio de amostras');
        assert.equal(await page.locator('#agVisitaRequired').isVisible(), false);
        assert.equal(await page.locator('#agVisita').evaluate(el => el.required), false);
        assert.equal(await page.locator('#errAgVisita').isVisible(), false);
        assert.equal(await page.locator('#btnSalvarAgenda').isEnabled(), true, JSON.stringify(await page.evaluate(() => window.agendaMissingRequiredChecks())));
        await page.locator('#agTipo').selectOption('Visita');
        assert.equal(await page.locator('#btnSalvarAgenda').isEnabled(), false);
        await page.locator('#agVisita').fill('Triagem livre');
        assert.equal(await page.locator('#agVisita').getAttribute('aria-invalid'), 'false');
        assert.equal(await page.locator('#errAgVisita').isVisible(), false);
        // Sem participante (ou com a referencia provisoria legacy-event: da edicao), a Visita nao salva.
        assert.equal(await page.locator('#agParticipanteRequired').isVisible(), true);
        assert.equal(await page.locator('#agParticipante').getAttribute('aria-required'), 'true');
        assert.equal(await page.locator('#btnSalvarAgenda').isEnabled(), false);
        await page.evaluate(() => window.salvarAgendaEvento());
        assert.equal(await page.locator('#errAgParticipante').isVisible(), true);
        assert.equal(await page.evaluate(() => window.calls.some(c => /salvarNovoEvento|atualizarAgendaEventoCompleto/.test(c.method))), false);
        await page.evaluate(() => {
          window.setAgendaSelectValue('agParticipante', 'CAD-TESTE', 'Pessoa de teste');
          window._agendaParticipanteInfo = { id: 'CAD-TESTE', nome: 'Pessoa de teste', numId: '001', projeto: 'Estudo A' };
          window.updateAgendaSaveAvailability(true);
        });
        assert.equal(await page.locator('#errAgParticipante').isVisible(), false);
        assert.equal(await page.locator('#btnSalvarAgenda').isEnabled(), true);
        await page.locator('#btnSalvarAgenda').click();
        const method = editing ? 'atualizarAgendaEventoCompleto' : 'salvarNovoEventoCompleto';
        const payload = await page.evaluate(method => window.calls.find(c => c.method === method)?.args[0], method);
        assert.equal(payload?.visita, 'Triagem livre');
        assert.equal(payload?.participanteCadastroId, 'CAD-TESTE');
      }, { viewport: { width, height: 900 } });
    }
  }
});

test('Envio de amostras mantem medico vazio e inativo na criacao, edicao, referencias e Backup', async () => {
  for (const width of [1280, 390]) {
    await scenario(async page => {
      await page.evaluate(() => {
        document.getElementById('agendaCreatePanel').classList.remove('open');
        window._agendaEditId = '';
        const data = { ...window._agendaDados, tiposEvento: ['Visita', 'Consulta', 'Envio de amostras'], status: ['Agendado'], courierConfig: {}, projectCourierMap: {}, emailLabAtivo: false };
        ['prestadores', 'monitores', 'salasMonitoria', 'statusCourier', 'laboratoriosDestino', 'procedimentoChips', 'laboratorios', 'feriados'].forEach(key => { data[key] = []; });
        Object.assign(data, { medicos: ['Médico A'], couriers: ['Marken'], temperaturas: ['Congelado'] });
        window.doctorTestData = data;
        window.applyAgendaFormData(data);
        window.agendaAbrirCreatePanelNovoPronto_();
        window.setAgendaSelectValue('agTipo', 'Visita');
        window.onAgendaTipoChange();
      });
      const doctor = page.locator('#agMedico');
      await doctor.selectOption('Médico A');
      await page.locator('#agTipo').selectOption('Envio de amostras');
      assert.equal(await doctor.isDisabled(), true);
      assert.equal(await doctor.inputValue(), '');
      assert.equal(await doctor.getAttribute('aria-disabled'), 'true');
      assert.equal(await doctor.evaluate(el => window.getComputedStyle(el).backgroundColor), 'rgb(242, 245, 250)');
      assert.equal(await page.evaluate(() => window.coletarAgendaEvento().medico), '');
      await page.locator('#agTipo').selectOption('Consulta');
      assert.equal(await doctor.isEnabled(), true);
      assert.equal(await page.locator('#agMedicoRequired').isVisible(), true);
      await doctor.selectOption('Médico A');
      await page.evaluate(() => {
        window.agendaAbrirEdicaoComRegistroPronto_({ id: 'ENVIO-LEGADO', tipo: 'Envio de amostras', status: 'Agendado', dataIso: '2026-10-06', hora: '08:00', participante: 'Participante de teste', participanteCadastroId: 'P', projeto: 'Estudo AB', medico: 'Médico A', visita: 'V1', labCentral: 'Sim' });
        window.agendaRestoreEditRecordValues_(true);
        window.atualizarAgendaFormDataOpcoes(window.doctorTestData, { preservarValoresAtuais: true });
        window.setAgendaSelectValue('agMedico', 'Médico A');
      });
      assert.equal(await doctor.isDisabled(), true);
      assert.equal(await doctor.inputValue(), '', 'edicao legada e respostas de referencias nao preenchem medico');
      assert.equal(await page.evaluate(() => window.coletarAgendaEvento().medico), '');
      const dir = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
      fs.mkdirSync(dir, { recursive: true });
      await doctor.scrollIntoViewIfNeeded();
      await page.locator('#agMedicoWrap').screenshot({ path: path.join(dir, 'envio-medico-inativo-' + width + '.png') });
      await page.evaluate(() => { document.getElementById('agMedico').value = 'Médico A'; });
      assert.equal(await page.evaluate(() => window.coletarAgendaEvento().medico), '', 'payload desconsidera valor injetado no controle inativo');
      await page.locator('#agTipo').selectOption('Visita');
      assert.equal(await doctor.isEnabled(), true);
      await doctor.selectOption('Médico A');
      await page.evaluate(() => {
        window.setAgendaSelectValue('agLabCentral', 'Sim');
        window.onAgendaLabCentralChange();
        window.setAgendaSelectValue('agBackupNome', 'Marken');
        window.setAgendaSelectValue('agBackupTemp', 'Congelado');
        window.criarEnvioAmostrasDoBackupAgenda();
      });
      assert.equal(await page.locator('#agTipo').inputValue(), 'Envio de amostras');
      assert.equal(await page.evaluate(() => window._agendaBackupOrigemId), 'ENVIO-LEGADO');
      assert.equal(await doctor.isDisabled(), true);
      assert.equal(await doctor.inputValue(), '', 'Backup nao herda o medico da visita');
      assert.equal(await page.evaluate(() => window.coletarAgendaEvento().medico), '');
    }, { viewport: { width, height: 900 } });
  }
});

test('Close-out fica junto de Monitorias e SIV com tipo correto e secao recolhivel', async () => {
  for (const width of [1280, 390]) {
    await scenario(async page => {
      await page.evaluate(() => {
        document.getElementById('agendaCreatePanel').classList.remove('open');
        const mount = document.createElement('div');
        mount.id = 'closeoutTest';
        document.body.prepend(mount);
        const rows = [
          { id: 'M1', rowIndex: 1, tipo: 'Monitoria', status: 'Agendado', projeto: 'Estudo A' },
          { id: 'S1', rowIndex: 2, tipo: 'SIV', status: 'Agendado', projeto: 'Estudo B' },
          { id: 'C1', rowIndex: 3, tipo: 'Close-out', status: 'Agendado', projeto: 'ENERGIZE', participante: 'legacy-event:01e12b5a', medico: 'Medico de teste', hora: '08:00' },
          { id: 'C2', rowIndex: 4, tipo: 'Close-out', status: 'Cancelado', projeto: 'Estudo C' }
        ];
        window.renderAgendaLista = () => { mount.innerHTML = window.agendaDayRowsHtml(rows, '2026-10-07'); };
        window.renderAgendaLista();
      });
      const group = page.locator('#closeoutTest .ag-monitorias-group');
      assert.equal(await group.locator('.ag-monitoria-compact').count(), 3);
      const closeout = group.locator('#agCard3');
      assert.equal(await closeout.locator('.ag-appt-name').innerText(), 'ENERGIZE');
      assert.ok((await closeout.innerText()).includes('Close-out'));
      assert.ok((await closeout.innerText()).includes('Medico de teste'));
      assert.ok(!(await closeout.innerText()).includes('legacy-event:'));
      assert.equal(await page.locator('#closeoutTest .ag-cancelados-items .ag-appt').count(), 1);
      await group.locator('.ag-monitorias-toggle').click();
      assert.equal(await group.locator('.ag-monitoria-compact').count(), 0);
      await group.locator('.ag-monitorias-toggle').click();
      assert.equal(await group.locator('.ag-monitoria-compact').count(), 3);
    }, { viewport: { width, height: 900 } });
  }
});

test('edicao consulta evento e periodo juntos preservando pulldowns e valores historicos', async () => {
  await scenario(async page => {
    await page.evaluate(() => {
      document.getElementById('agendaCreatePanel').classList.remove('open');
      window._agendaEditId = '';
      const data = { ...window._agendaDados, courierConfig: {}, projectCourierMap: {}, emailLabAtivo: false };
      ['tiposEvento', 'status', 'medicos', 'prestadores', 'monitores', 'salasMonitoria', 'couriers', 'temperaturas', 'statusCourier', 'laboratoriosDestino', 'procedimentoChips', 'laboratorios', 'feriados'].forEach(key => { data[key] = []; });
      Object.assign(data, { tiposEvento: ['Visita', 'Monitoria'], status: ['Agendado', 'Realizado'], medicos: ['Medico A', 'Medico B'], prestadores: ['Prestador A', 'Prestador B'], salasMonitoria: ['Sala 1', 'Sala 2'], couriers: ['Marken', 'Ocasa'], temperaturas: ['Ambiente', 'Congelado'], statusCourier: ['Agendado', 'Enviado'], laboratoriosDestino: ['Lab A', 'Lab B'] });
      window.applyAgendaFormData(data);
      window._agendaEventosScope = 'window';
      window._agendaEventosTruncated = false;
      window.calls.length = 0;
      window.abrirAgendaEdicao('M1', 7);
    });
    assert.equal(await page.locator('#agendaCreatePanel').evaluate(el => el.classList.contains('open')), true);
    assert.equal(await page.locator('#agendaEditLoadingMsg').innerText(), 'Carregando evento…');
    assert.equal(await page.locator('#agendaCreatePanel .ag-create-body').evaluate(el => el.inert), true);
    assert.equal(await page.locator('#btnSalvarAgenda').isEnabled(), false);
    await page.evaluate(() => window.salvarAgendaEvento());
    assert.deepEqual(await page.evaluate(() => window.calls.map(c => ({ method: c.method, args: c.args }))), [{ method: 'getAgendaEdicaoContexto', args: ['M1', 7, true] }]);
    await page.evaluate(() => window.calls[0].success({ evento: { id: 'M1', rowIndex: 7, tipo: 'Monitoria', status: 'Agendado', projeto: 'Estudo A', monitorName: 'Monitor historico', salaMonitoria: 'Sala 1', dataIso: '2026-10-05', hora: '08:00', recordVersion: 'atual', editRecordVersion: 'editavel' }, periodo: { eventoId: 'M1', ids: ['M1', 'M2'], inicio: '2026-10-05', fim: '2026-10-06' } }));
    assert.equal(await page.locator('#agendaCreatePanel').evaluate(el => el.classList.contains('open')), true);
    assert.equal(await page.locator('#agendaEditLoadingMsg').isVisible(), false);
    assert.equal(await page.locator('#agendaCreatePanel .ag-create-body').evaluate(el => el.inert), false);
    assert.equal(await page.locator('#agData').inputValue(), '2026-10-05');
    assert.equal(await page.locator('#agDataFim').inputValue(), '2026-10-06');
    assert.equal(await page.locator('#agMonitor1').inputValue(), 'Monitor historico');
    assert.equal(await page.locator('#agSalaMonitoria').inputValue(), 'Sala 1');
    assert.equal(await page.locator('#btnSalvarAgenda').isEnabled(), true);
    assert.deepEqual(await page.locator('#agMedico option').allTextContents(), ['', 'Medico A', 'Medico B']);
    assert.deepEqual(await page.locator('#agPrestador option').allTextContents(), ['', 'Prestador A', 'Prestador B']);
    assert.ok((await page.locator('#agC1Nome option').allTextContents()).includes('Ocasa'));
    assert.equal(await page.evaluate(() => window.calls.filter(c => ['getAgendaEventoPorId', 'getAgendaPeriodoOperacionalPorEventoId', 'getDadosFormularioAgenda'].includes(c.method)).length), 0);
    assert.equal(await page.evaluate(() => window._agendaEditRecordVersion), 'atual');
    assert.equal(await page.evaluate(() => window.agendaFormularioEstaPronto_()), true);
    assert.equal(await page.evaluate(() => window.calls.filter(c => ['getKitsAgendaBaixaStatus', 'getKitsAgendaReservaStatus', 'getAgendaVisitasSoASugeridas', 'getInfoParticipante', 'getAgendaMateriaisAnteriores'].includes(c.method)).length), 0, 'monitoria comum nao consulta complementos clinicos');
  });
});

test('SIV, Close-out e Auditoria dispensam consultas clinicas mesmo com campos historicos', async () => {
  await scenario(async page => {
    for (const tipo of ['SIV', 'Site initiation visit', 'Close-out', 'Closeout', 'Auditoria']) {
      await page.evaluate(tipoAtual => {
        window.calls.length = 0;
        window.agendaAbrirEdicaoComRegistroPronto_({ id: 'HISTORICO', tipo: tipoAtual, projeto: 'Estudo A', participante: 'Nome historico', participanteCadastroId: 'P', kit: 'Kit historico', dataIso: '2026-10-05', hora: '08:00', recordVersion: 'atual' });
      }, tipo);
      assert.equal(await page.evaluate(() => window.calls.filter(c => ['getKitsAgendaBaixaStatus', 'getKitsAgendaReservaStatus', 'getAgendaVisitasSoASugeridas', 'getInfoParticipante', 'getAgendaMateriaisAnteriores'].includes(c.method)).length), 0, tipo);
      assert.equal(await page.locator('#btnReservarKitsAgenda').isVisible(), false);
      assert.equal(await page.locator('#btnBaixarKitsAgenda').isVisible(), false);
      assert.equal(await page.evaluate(() => window._agendaEditRecord.kit), 'Kit historico');
      assert.equal(await page.evaluate(() => window._agendaEditRecord.participante), 'Nome historico');
      assert.equal(await page.evaluate(() => window._agendaEditRecordVersion), 'atual');
    }
  });
});

test('modal de edicao abre antes das referencias e permanece bloqueado em falha ou resposta obsoleta', async () => {
  for (const width of [1280, 390]) {
    await scenario(async page => {
      await page.evaluate(() => {
        document.getElementById('agendaCreatePanel').classList.remove('open');
        window._agendaEditId = '';
        window.calls.length = 0;
        window.agendaComFormularioPronto_ = callback => { window.resumeEdit = callback; };
        window.abrirAgendaEdicao('A', 2);
      });
      assert.equal(await page.locator('#agendaEditLoadingMsg').innerText(), 'Carregando evento…');
      assert.equal(await page.locator('#agendaCreatePanel .ag-create-body').isVisible(), false);
      assert.equal(await page.locator('#btnSalvarAgenda').isEnabled(), false);
      await page.locator('#agendaCreatePanel .modal-close').click();
      await page.evaluate(() => window.resumeEdit());
      assert.equal(await page.locator('#agendaCreatePanel').evaluate(el => el.classList.contains('open')), false);
      assert.equal(await page.evaluate(() => window.calls.filter(c => c.method === 'getAgendaEdicaoContexto').length), 1, 'consulta ja iniciou durante a espera das referencias');
      await page.evaluate(() => {
        window.calls.length = 0;
        window.agendaComFormularioPronto_ = callback => callback();
        window.abrirAgendaEdicao('A', 2);
        window.abrirAgendaEdicao('B', 3);
        const edits = window.calls.filter(c => c.method === 'getAgendaEdicaoContexto');
        edits[0].success({ evento: { id: 'A', tipo: 'Consulta', dataIso: '2026-10-01' } });
        edits[0].failure(new Error('Falha antiga'));
        edits[1].failure(new Error('Falha atual'));
        window.salvarAgendaEvento();
      });
      assert.ok((await page.locator('#agendaEditLoadingMsg').innerText()).includes('Não foi possível carregar'));
      assert.equal(await page.locator('#agendaCreatePanel .ag-create-body').evaluate(el => el.inert), true);
      assert.equal(await page.locator('#btnSalvarAgenda').isEnabled(), false);
      assert.equal(await page.evaluate(() => window.calls.filter(c => /salvar|atualizarAgendaEvento/.test(c.method)).length), 0);
      await page.evaluate(() => {
        window.agendaLoadPeriodoOperacional_ = (_row, _success, failure) => failure();
        window.agendaAbrirEdicaoResolverPeriodo_({ id: 'B', tipo: 'Monitoria' }, 'B', { requestId: window._agendaEditOpenRequestId });
      });
      assert.ok((await page.locator('#agendaEditLoadingMsg').innerText()).includes('confirmar os dias'));
      assert.equal(await page.locator('#btnSalvarAgenda').isEnabled(), false);
      await page.locator('#agendaCreatePanel .modal-close').click();
      await page.evaluate(() => window.calls.filter(c => c.method === 'getAgendaEdicaoContexto')[1].success({ evento: { id: 'B' } }));
      assert.equal(await page.locator('#agendaCreatePanel').evaluate(el => el.classList.contains('open')), false);
      const dir = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
      fs.mkdirSync(dir, { recursive: true });
      await page.evaluate(() => window.abrirAgendaEdicao('C', 4));
      await page.waitForFunction(() => window.getComputedStyle(document.getElementById('agendaCreatePanel')).opacity === '1');
      await page.locator('#agendaCreatePanel .ag-create-box').screenshot({ path: path.join(dir, 'agenda-carregando-evento-' + width + '.png') });
    }, { viewport: { width, height: 900 } });
  }
});

test('evento e referencias iniciam juntos e a edicao aguarda ambos em qualquer ordem', async () => {
  for (const order of ['event-first', 'references-first']) {
    await scenario(async page => {
      await page.evaluate(() => {
        const data = { ...window._agendaDados, courierConfig: {}, projectCourierMap: {}, emailLabAtivo: false };
        ['tiposEvento', 'status', 'medicos', 'prestadores', 'monitores', 'salasMonitoria', 'couriers', 'temperaturas', 'statusCourier', 'laboratoriosDestino', 'procedimentoChips', 'laboratorios', 'feriados'].forEach(key => { data[key] = []; });
        Object.assign(data, { tiposEvento: ['Visita', 'Monitoria'], status: ['Agendado'], salasMonitoria: ['Sala 1'], medicos: ['Medico A'], prestadores: ['Prestador A'], couriers: ['Marken', 'Ocasa'] });
        window.referenceFixture = data;
        window._agendaReferenceDataConfirmed = false;
        window._agendaEventosScope = 'window';
        window._agendaEditId = 'ANTIGO';
        window.calls.length = 0;
        window.abrirAgendaEdicao('M1', 7);
      });
      assert.deepEqual(await page.evaluate(() => window.calls.filter(c => ['getDadosFormularioAgenda', 'getAgendaEdicaoContexto'].includes(c.method)).map(c => c.method)), ['getDadosFormularioAgenda', 'getAgendaEdicaoContexto']);
      const sendEvent = () => page.evaluate(() => window.calls.find(c => c.method === 'getAgendaEdicaoContexto').success({ evento: { id: 'M1', tipo: 'Monitoria', projeto: 'Estudo A', monitorName: 'Monitor historico', salaMonitoria: 'Sala 1', dataIso: '2026-10-05', hora: '08:00', recordVersion: 'atual' }, periodo: { eventoId: 'M1', ids: ['M1', 'M2'], inicio: '2026-10-05', fim: '2026-10-06' } }));
      const sendReferences = () => page.evaluate(() => window.calls.find(c => c.method === 'getDadosFormularioAgenda').success(window.referenceFixture));
      await (order === 'event-first' ? sendEvent() : sendReferences());
      assert.equal(await page.locator('#btnSalvarAgenda').isEnabled(), false);
      assert.equal(await page.locator('#agendaCreatePanel .ag-create-body').evaluate(el => el.inert), true);
      assert.equal(await page.evaluate(() => window._agendaEditId), 'ANTIGO');
      await (order === 'event-first' ? sendReferences() : sendEvent());
      assert.equal(await page.locator('#btnSalvarAgenda').isEnabled(), true);
      assert.equal(await page.locator('#agendaEditLoadingMsg').isVisible(), false);
      assert.equal(await page.locator('#agDataFim').inputValue(), '2026-10-06');
      assert.equal(await page.locator('#agMonitor1').inputValue(), 'Monitor historico');
      assert.deepEqual(await page.locator('#agMedico option').allTextContents(), ['', 'Medico A']);
      assert.ok((await page.locator('#agC1Nome option').allTextContents()).includes('Ocasa'));
      assert.equal(await page.evaluate(() => window.calls.filter(c => c.method === 'getAgendaEdicaoContexto').length), 1);
      assert.equal(await page.evaluate(() => window.calls.filter(c => c.method === 'getDadosFormularioAgenda').length), 1);
    });
  }
});

test('kits e SoA continuam disponiveis e materiais anteriores carregam antes de acessar a lista', async () => {
  await scenario(async page => {
    await page.evaluate(() => {
      window.calls.length = 0;
      window.agendaAbrirEdicaoComRegistroPronto_({ id: 'A', tipo: 'Visita', projeto: 'Estudo A', participanteCadastroId: 'P', participante: 'Participante de teste', idParticipante: '001', labCentral: 'Sim', kit: 'Kit A', dataIso: '2026-10-05', visita: 'V1', hora: '08:00' });
    });
    assert.equal(await page.evaluate(() => window.calls.filter(c => c.method === 'getKitsAgendaBaixaStatus').length), 1);
    assert.equal(await page.evaluate(() => window.calls.filter(c => c.method === 'getKitsAgendaReservaStatus').length), 1);
    assert.ok(await page.evaluate(() => window.calls.some(c => c.method === 'getAgendaVisitasSoASugeridas')));
    assert.equal(await page.evaluate(() => window.calls.filter(c => c.method === 'getAgendaMateriaisAnteriores').length), 1);
    assert.equal(await page.locator('#agC1MatCopy option').first().innerText(), 'Carregando materiais de visitas anteriores...');
    await page.locator('#agC1MatCopy').focus();
    assert.equal(await page.evaluate(() => window.calls.filter(c => c.method === 'getAgendaMateriaisAnteriores').length), 1);
    await page.evaluate(() => window.calls.find(c => c.method === 'getAgendaMateriaisAnteriores').success({ items: [
      ...Array.from({ length: 7 }, (_, index) => ({
        id: 'OLD-' + (index + 1), data: String(index + 1).padStart(2, '0') + '/10/2026', projeto: 'Estudo A',
        participante: 'Participante de teste', idParticipante: '001', tipo: 'Visita', visita: 'V' + index,
        courier1: { material: 'Material recente ' + index }
      })).reverse(),
      { id: 'OLD-BACKUP', data: '01/09/2026', projeto: 'Estudo A', participante: 'Participante de teste', idParticipante: '001', tipo: 'Visita', visita: 'Backup antigo', backup: { material: 'Backup preservado' } }
    ] }));
    const copy = page.locator('#agC1MatCopy');
    const values = await copy.locator('option').evaluateAll(es => es.map(e => e.value));
    assert.equal(values.filter(value => value.startsWith('OLD-')).length, 5, 'Transporte I mantém seu próprio limite de cinco');
    assert.ok(values.some(value => value.startsWith('OLD-7|')));
    await copy.selectOption(values.find(value => value.startsWith('OLD-7|')));
    await page.evaluate(() => window.agendaMatBioUpdateAllCopyOptions());
    assert.ok((await copy.inputValue()).startsWith('OLD-7|'), 'opcao escolhida preservada');
    await page.evaluate(() => window.agendaMatBioCopyPrevious('agC1'));
    assert.equal(await page.locator('#agC1MatPaste').inputValue(), 'Material recente 6');
    const backupOptions = await page.locator('#agBackupMatCopy option').evaluateAll(es => es.map(e => e.value));
    assert.ok(backupOptions.some(value => value.startsWith('OLD-BACKUP|')), 'Backup antigo continua disponivel apesar dos transportes recentes');
    assert.equal(await page.evaluate(() => window.calls.filter(c => c.method === 'getAgendaMateriaisAnteriores').length), 1);
  });
});

test('novo agendamento disponibiliza e copia Backup anterior antes de salvar, inclusive no fallback', async () => {
  for (const scope of ['window', 'full']) {
    await scenario(async page => {
      await page.evaluate(scope => {
        const history = [
          ...Array.from({ length: 7 }, (_, index) => ({
            id: 'RECENTE-' + (index + 1), dataIso: '2026-10-0' + (index + 1), data: '0' + (index + 1) + '/10/2026',
            projeto: 'Estudo A', tipo: 'Visita', courier1: { material: 'Material recente ' + index }
          })).reverse(),
          { id: 'BACKUP-ANTERIOR', dataIso: '2026-09-01', data: '01/09/2026', projeto: 'Estudo A', tipo: 'Visita', backup: { material: 'Plasma de Backup' } }
        ];
        window._agendaEventosScope = scope;
        window._agendaEventos = scope === 'full' ? history.slice().reverse() : [];
        window._agendaEditId = '';
        document.getElementById('agendaCreatePanel').classList.remove('open');
        window.calls.length = 0;
        window.agendaAbrirCreatePanelNovoPronto_();
        window.agendaSetTipoEnvioAmostras();
        window.onAgendaTipoChange();
        document.getElementById('agProjeto').value = 'Estudo A';
        window.onAgendaProjetoChange();
        document.getElementById('agLabCentral').value = 'Sim';
        window.onAgendaLabCentralChange();
        const request = window.calls.find(c => c.method === 'getAgendaMateriaisAnteriores');
        if (scope === 'full') request.failure(new Error('Consulta especifica indisponivel'));
        else request.success({ items: history.slice(0, 5).concat(history.slice(-1)) });
      }, scope);
      assert.equal(await page.evaluate(() => window._agendaEditId), '', 'continua sendo novo agendamento');
      await page.locator('#btnMostrarAgBackup').click();
      assert.equal(await page.locator('#agBackupMatCopy').isVisible(), true);
      const backup = page.locator('#agBackupMatCopy');
      assert.ok((await backup.locator('option').allTextContents()).some(text => text.includes('Plasma de Backup')));
      await backup.selectOption('BACKUP-ANTERIOR|agBackup|legacy');
      await page.evaluate(() => window.agendaMatBioCopyPrevious('agBackup'));
      assert.equal(await page.locator('#agBackupMatPaste').inputValue(), 'Plasma de Backup');
      assert.equal(await page.evaluate(() => window.calls.filter(c => c.method === 'getAgendaMateriaisAnteriores').length), 1);
      assert.equal(await page.evaluate(() => window.calls.filter(c => ['salvarNovoEventoCompleto', 'atualizarAgendaEventoCompleto'].includes(c.method)).length), 0);
    });
  }
});

test('materiais anteriores do estudo separam o participante, priorizam a mesma visita e protegem a cópia', async () => {
  await scenario(async page => {
    await page.evaluate(() => {
      window._agendaDados.projetos = [{ id: 'PROJ-A', nome: 'Estudo A' }];
      window.calls.length = 0;
      window.agendaAbrirEdicaoComRegistroPronto_({ id: 'A', tipo: 'Visita', projeto: 'Estudo A', participanteCadastroId: 'P', participante: 'Participante de teste', idParticipante: '001', dataIso: '2026-10-05', visita: 'V2', hora: '08:00' });
    });
    const request = await page.evaluate(() => window.calls.find(c => c.method === 'getAgendaMateriaisAnteriores').args[0]);
    assert.equal(request.projetoId, 'PROJ-A', 'o escopo da consulta e o estudo');
    assert.equal(request.participanteNome, 'Participante de teste', 'sem ID carregado, o nome identifica o grupo proprio');
    const invalido = JSON.stringify({ v: 1, items: [{ key: 'soro', tipo: 'Soro', unit: 'mL', segmentos: [{ qtd: 0, vol: -1 }] }] });
    await page.evaluate(invalido => window.calls.find(c => c.method === 'getAgendaMateriaisAnteriores').success({ items: [
      { id: 'MEU', mesmoParticipante: true, idParticipante: '001', projeto: 'Estudo A', data: '01/09/2026', dataIso: '2026-09-01', visita: 'V1', courier1: { material: 'Meu kit' }, materialUsos: { courier1: 1 } },
      { id: 'E-V1', mesmoParticipante: false, projeto: 'Estudo A', data: '10/09/2026', dataIso: '2026-09-10', visita: 'V1', courier1: { material: 'Kit da V1' }, materialUsos: { courier1: 3 }, materialVisitas: { courier1: [['V1', '']] } },
      { id: 'E-V2', mesmoParticipante: false, projeto: 'Estudo A', data: '05/09/2026', dataIso: '2026-09-05', visita: 'V2', courier1: { material: 'Kit da V2' }, materialUsos: { courier1: 2 }, materialVisitas: { courier1: [['V2', '']] } },
      { id: 'E-RUIM', mesmoParticipante: false, projeto: 'Estudo A', data: '01/08/2026', dataIso: '2026-08-01', visita: 'V9', courier1: { matBioJson: invalido }, materialUsos: { courier1: 1 }, materialVisitas: { courier1: [['V9', '']] } }
    ] }), invalido);
    const copy = page.locator('#agC1MatCopy');
    const grupos = await copy.locator('optgroup').evaluateAll(es => es.map(g => ({ label: g.label, values: Array.from(g.querySelectorAll('option')).map(o => o.value.split('|')[0]), texts: Array.from(g.querySelectorAll('option')).map(o => o.textContent) })));
    assert.deepEqual(grupos.map(g => g.label), ['Este participante', 'Outros participantes do estudo']);
    assert.deepEqual(grupos[0].values, ['MEU']);
    assert.deepEqual(grupos[1].values, ['E-V2', 'E-V1', 'E-RUIM'], 'a mesma visita do agendamento vem primeiro; depois a mais recente');
    assert.match(grupos[1].texts[0], /05\/09\/2026 · V2 · Transporte I texto · Kit da V2 · usado em 2 visitas/);
    assert.doesNotMatch(grupos[0].texts[0], /usado em/);
    assert.equal(grupos.flatMap(g => g.texts).some(t => t.includes('?')), false, 'separador legivel');

    await page.evaluate(() => window.agendaMatBioSetItems('agC1', [{ key: 'sangue', formula: '1x4' }]));
    const antes = await page.evaluate(() => window.agendaMatBioSerialize('agC1').items);
    await copy.selectOption('E-RUIM|agC1|structured');
    await page.evaluate(() => window.agendaMatBioCopyPrevious('agC1'));
    assert.deepEqual(await page.evaluate(() => window.agendaMatBioSerialize('agC1').items), antes, 'material invalido nao apaga o que ja foi preenchido');

    await copy.selectOption('E-V2|agC1|legacy');
    await page.evaluate(() => window.agendaMatBioCopyPrevious('agC1'));
    assert.equal(await page.locator('#agC1MatPaste').inputValue(), 'Kit da V2');
  });
});

test('materiais anteriores antecipados ignoram resposta de outra visita e distinguem lista vazia', async () => {
  for (const width of [1280, 390]) {
    await scenario(async page => {
      await page.evaluate(() => {
        window._agendaEventosScope = 'window';
        window._agendaDados.participantes = [
          { id: 'P', nome: 'Pessoa A', numId: '001', projeto: 'Estudo A' },
          { id: 'Q', nome: 'Pessoa B', numId: '002', projeto: 'Estudo A' }
        ];
        window.calls.length = 0;
        window._agendaEditOpenRequestId++;
        window.agendaAbrirEdicaoComRegistroPronto_({ id: 'A', tipo: 'Visita', projeto: 'Estudo A', participanteCadastroId: 'P', participante: 'Pessoa A', idParticipante: '001', dataIso: '2026-10-05' });
        window._agendaEditOpenRequestId++;
        window.agendaAbrirEdicaoComRegistroPronto_({ id: 'B', tipo: 'Visita', projeto: 'Estudo A', participanteCadastroId: 'Q', participante: 'Pessoa B', idParticipante: '002', dataIso: '2026-10-05' });
      });
      assert.equal(await page.evaluate(() => window.calls.filter(c => c.method === 'getAgendaMateriaisAnteriores').length), 2);
      await page.evaluate(() => {
        const requests = window.calls.filter(c => c.method === 'getAgendaMateriaisAnteriores');
        requests[0].success({ items: [{ id: 'OLD-A', participante: 'Pessoa A', idParticipante: '001', courier1: { material: 'Soro de A' } }] });
      });
      assert.equal(await page.locator('#agC1MatCopy').innerText(), 'Carregando materiais de visitas anteriores...');
      await page.evaluate(() => window.calls.filter(c => c.method === 'getAgendaMateriaisAnteriores')[1].success({ items: [] }));
      assert.equal(await page.locator('#agC1MatCopy').innerText(), 'Nenhum material de visita anterior disponível');
      await page.locator('#agC1MatCopy').focus();
      assert.equal(await page.evaluate(() => window.calls.filter(c => c.method === 'getAgendaMateriaisAnteriores').length), 2, 'foco nao repete consulta confirmada');
      await page.waitForFunction(() => window.getComputedStyle(document.getElementById('agendaCreatePanel')).opacity === '1');
      const dir = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
      fs.mkdirSync(dir, { recursive: true });
      await page.locator('#agC1Material').scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(dir, 'transporte-materiais-vazio-' + width + '.png') });
    }, { viewport: { width, height: 900 } });
  }
});

test('Agenda: colagem de AWB excedente permanece visivel e invalida em desktop e celular', async () => {
  for (const width of [1280, 390]) {
    await scenario(async page => {
      await page.evaluate(() => {
        const courier = document.getElementById('agC1Nome');
        courier.innerHTML = '<option value="MARKEN">MARKEN</option>';
        courier.value = 'MARKEN';
        const input = document.getElementById('agC1Awb');
        for (let el = input; el && el !== document.body; el = el.parentElement) {
          if (window.getComputedStyle(el).display === 'none') el.style.display = 'block';
        }
        window.applyAgendaAwbRule('agC1', true);
      });
      const input = page.locator('#agC1Awb');
      await input.fill('AB12CD34EF567');
      assert.equal(await input.inputValue(), 'AB12CD34EF567');
      assert.equal(await input.getAttribute('aria-invalid'), 'true');
      const dir = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
      fs.mkdirSync(dir, { recursive: true });
      await input.scrollIntoViewIfNeeded();
      await input.screenshot({ path: path.join(dir, 'courier-awb-excedente-' + width + '.png') });
      await input.fill('ab-12 cd34 ef56');
      assert.equal(await input.inputValue(), 'AB12CD34EF56');
      assert.equal(await input.getAttribute('aria-invalid'), 'false');
    }, { viewport: { width, height: 900 } });
  }
});

test('Backup: opções persistentes, liberação por temperatura e vínculo em desktop e celular', async () => {
  for (const width of [1280, 390]) {
    await scenario(async page => {
      await page.evaluate(() => {
        const wrap = document.getElementById('agBackupWrap');
        wrap.dataset.forceOpen = '1';
        for (let el = wrap; el && el !== document.body; el = el.parentElement) {
          if (window.getComputedStyle(el).display === 'none') el.style.display = 'block';
        }
        document.getElementById('agBackupTemp').innerHTML = '<option value="">Selecione</option><option value="Congelado">Congelado</option>';
        window._agendaEditRecord = { id: 'A', backup: {} };
        window.atualizarEstadoNovoEnvioBackup_();
      });
      const step = page.locator('#backupAgendaStep');
      const actions = step.locator('button.ag-backup-agenda-choice');
      assert.equal(await step.isVisible(), true);
      assert.equal(await actions.count(), 2);
      for (const action of await actions.all()) assert.equal(await action.isDisabled(), true);
      assert.match(await page.locator('#backupAgendaHint').innerText(), /Informe a temperatura/);
      await page.locator('#agBackupTemp').selectOption('Congelado');
      for (const action of await actions.all()) assert.equal(await action.isEnabled(), true);
      assert.match(await page.locator('#backupAgendaHint').innerText(), /Você já pode agendar/);
      await page.locator('#btnUsarVisitaFuturaBackup').click();
      assert.equal(await page.locator('#backupAgendaVisitas').isVisible(), true);
      assert.equal(await page.evaluate(() => window.calls.at(-1).method), 'getAgendaVisitasFuturasParaBackup');
      await page.locator('#agBackupTemp').selectOption('');
      await page.evaluate(() => window.calls.at(-1).success({ visitas: [] }));
      assert.equal(await page.locator('#backupAgendaVisitas').isVisible(), false, 'resposta tardia não reabre opções bloqueadas');
      await page.locator('#agBackupTemp').selectOption('Congelado');
      await step.scrollIntoViewIfNeeded();
      const box = await step.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width, 'etapa cabe na tela');
      if (width === 390) {
        const save = await page.locator('.ag-modal-actions').boundingBox();
        assert.ok(box.y + box.height <= save.y, 'barra de salvar não cobre as opções');
      }
      await page.locator('#btnUsarVisitaFuturaBackup').click();
      await page.evaluate(() => window.calls.at(-1).success({ visitas: [
        { id: 'VISITA-FUTURA', recordVersion: 'v1', data: '23/11/2026', hora: '08:00', tipo: 'Visita', visita: 'Week 12', transporteII: { disponivel: true }, transporteIII: { disponivel: false } },
        { id: 'ENVIO-FUTURO', recordVersion: 'v2', data: '24/11/2026', hora: '13:00', tipo: 'Envio de amostras', visita: 'Wk12', transporteII: { disponivel: true }, transporteIII: { disponivel: true } }
      ] }));
      const candidates = page.locator('#backupAgendaVisitas .ag-backup-candidate');
      assert.equal(await candidates.count(), 2);
      assert.match(await candidates.nth(0).innerText(), /Visita · Week 12/);
      assert.match(await candidates.nth(1).innerText(), /Envio de amostras · Wk12/);
      assert.match(await candidates.nth(1).innerText(), /24\/11\/2026 às 13:00/);
      assert.equal(await candidates.nth(0).locator('[data-slot="III"]').isDisabled(), true);
      assert.equal(await candidates.nth(1).locator('[data-slot="II"]').isEnabled(), true);
      await page.evaluate(() => {
        window.backupSelection = null;
        window.aplicarBackupEmVisitaFuturaAgenda = (id, version, slot) => { window.backupSelection = { id, version, slot }; };
      });
      await candidates.nth(1).locator('[data-slot="II"]').click();
      assert.deepEqual(await page.evaluate(() => window.backupSelection), { id: 'ENVIO-FUTURO', version: 'v2', slot: 'II' });
      await candidates.nth(1).evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
      if (width === 390) {
        const candidate = await candidates.nth(1).boundingBox();
        const save = await page.locator('.ag-modal-actions').boundingBox();
        assert.ok(candidate.y + candidate.height <= save.y, 'destino e botões ficam acessíveis acima da barra de salvar após rolagem');
      }
      const dir = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
      fs.mkdirSync(dir, { recursive: true });
      await step.screenshot({ path: path.join(dir, 'backup-agendamento-' + width + '.png'), animations: 'disabled' });
      await page.evaluate(() => {
        window._agendaEditRecord = { id: 'A', backup: { agendamento: { id: 'FUTURA', slot: 'III' } } };
        window.atualizarEstadoNovoEnvioBackup_();
      });
      assert.equal(await step.isVisible(), false);
      assert.match(await page.locator('#backupAgendaRefInfo').innerText(), /Agendamento vinculado/);
      await page.evaluate(() => {
        window._agendaEditRecord = { id: 'OUTRO', backup: {} };
        document.getElementById('agBackupTemp').value = '';
        window.atualizarEstadoNovoEnvioBackup_();
      });
      assert.equal(await step.isVisible(), true, 'nova edição recupera a etapa');
      for (const action of await actions.all()) assert.equal(await action.isDisabled(), true);
    }, { viewport: { width, height: 900 } });
  }
});

test('Backup II: opções persistentes, liberação por temperatura e vínculo em desktop e celular', async () => {
  for (const width of [1280, 390]) {
    await scenario(async page => {
      await page.evaluate(() => {
        const wrap = document.getElementById('agBackup2Wrap');
        window.atualizarAgendaTransportesOpcionais();
        if (wrap.style.display !== 'none') throw new Error('Backup II vazio deve iniciar recolhido');
        window.mostrarAgendaTransporteOpcional('agBackup2');
        if (wrap.style.display === 'none') throw new Error('Botao deve revelar Backup II');
        for (let el = wrap; el && el !== document.body; el = el.parentElement) {
          if (window.getComputedStyle(el).display === 'none') el.style.display = 'block';
        }
        document.getElementById('agBackup2Temp').innerHTML = '<option value="">Selecione</option><option value="Congelado">Congelado</option>';
        window._agendaEditRecord = { id: 'A', backup2: {} };
        window.atualizarEstadoNovoEnvioBackup_('backup2');
      });
      const step = page.locator('#backup2AgendaStep');
      const actions = step.locator('button.ag-backup-agenda-choice');
      assert.equal(await step.isVisible(), true);
      assert.equal(await actions.count(), 2);
      for (const action of await actions.all()) assert.equal(await action.isDisabled(), true);
      assert.match(await page.locator('#backup2AgendaHint').innerText(), /Informe a temperatura/);
      await page.locator('#agBackup2Temp').selectOption('Congelado');
      for (const action of await actions.all()) assert.equal(await action.isEnabled(), true);
      assert.match(await page.locator('#backup2AgendaHint').innerText(), /Você já pode agendar/);
      await page.locator('#btnUsarVisitaFuturaBackup2').click();
      assert.equal(await page.locator('#backup2AgendaVisitas').isVisible(), true);
      assert.equal(await page.evaluate(() => window.calls.at(-1).method), 'getAgendaVisitasFuturasParaBackup');
      assert.equal(await page.evaluate(() => window.calls.at(-1).args[1]), 'backup2');
      await page.locator('#agBackup2Temp').selectOption('');
      await page.evaluate(() => window.calls.at(-1).success({ visitas: [] }));
      assert.equal(await page.locator('#backup2AgendaVisitas').isVisible(), false, 'resposta tardia não reabre opções bloqueadas');
      await page.locator('#agBackup2Temp').selectOption('Congelado');
      await step.scrollIntoViewIfNeeded();
      const box = await step.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width, 'etapa cabe na tela');
      if (width === 390) {
        const save = await page.locator('.ag-modal-actions').boundingBox();
        assert.ok(box.y + box.height <= save.y, 'barra de salvar não cobre as opções');
      }
      await page.locator('#btnUsarVisitaFuturaBackup2').click();
      await page.evaluate(() => window.calls.at(-1).success({ visitas: [
        { id: 'VISITA-FUTURA', recordVersion: 'v1', data: '23/11/2026', hora: '08:00', tipo: 'Visita', visita: 'Week 12', transporteII: { disponivel: true }, transporteIII: { disponivel: false } },
        { id: 'ENVIO-FUTURO', recordVersion: 'v2', data: '24/11/2026', hora: '13:00', tipo: 'Envio de amostras', visita: 'Wk12', transporteII: { disponivel: true }, transporteIII: { disponivel: true } }
      ] }));
      const candidates = page.locator('#backup2AgendaVisitas .ag-backup-candidate');
      assert.equal(await candidates.count(), 2);
      assert.match(await candidates.nth(0).innerText(), /Visita · Week 12/);
      assert.match(await candidates.nth(1).innerText(), /Envio de amostras · Wk12/);
      assert.match(await candidates.nth(1).innerText(), /24\/11\/2026 às 13:00/);
      assert.equal(await candidates.nth(0).locator('[data-slot="III"]').isDisabled(), true);
      assert.equal(await candidates.nth(1).locator('[data-slot="II"]').isEnabled(), true);
      await page.evaluate(() => {
        window.backupSelection = null;
        window.aplicarBackupEmVisitaFuturaAgenda = (id, version, slot, backupSlot) => { window.backupSelection = { id, version, slot, backupSlot }; };
      });
      await candidates.nth(1).locator('[data-slot="II"]').click();
      assert.deepEqual(await page.evaluate(() => window.backupSelection), { id: 'ENVIO-FUTURO', version: 'v2', slot: 'II', backupSlot: 'backup2' });
      await candidates.nth(1).evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
      if (width === 390) {
        const candidate = await candidates.nth(1).boundingBox();
        const save = await page.locator('.ag-modal-actions').boundingBox();
        assert.ok(candidate.y + candidate.height <= save.y, 'destino e botões ficam acessíveis acima da barra de salvar após rolagem');
      }
      const dir = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
      fs.mkdirSync(dir, { recursive: true });
      await step.screenshot({ path: path.join(dir, 'backup2-agendamento-' + width + '.png'), animations: 'disabled' });
      await page.locator('#agBackup2Wrap').screenshot({ path: path.join(dir, 'backup2-bloco-' + width + '.png'), animations: 'disabled' });
      await page.evaluate(() => {
        window._agendaEditRecord = { id: 'A', backup2: { agendamento: { id: 'FUTURA', slot: 'III' } } };
        window.atualizarEstadoNovoEnvioBackup_('backup2');
      });
      assert.equal(await step.isVisible(), false);
      assert.match(await page.locator('#backup2AgendaRefInfo').innerText(), /Agendamento vinculado/);
      await page.evaluate(() => {
        window._agendaEditRecord = { id: 'OUTRO', backup2: {} };
        document.getElementById('agBackup2Temp').value = '';
        window.atualizarEstadoNovoEnvioBackup_('backup2');
      });
      assert.equal(await step.isVisible(), true, 'nova edição recupera a etapa');
      for (const action of await actions.all()) assert.equal(await action.isDisabled(), true);
    }, { viewport: { width, height: 900 } });
  }
});

test('Agenda: formulario fixa unidade e rejeita rotulos digitados na formula', async () => {
  for (const width of [1280, 390]) {
    await scenario(async page => {
      await page.evaluate(() => {
        const courier = document.getElementById('agC1Nome');
        courier.innerHTML = '<option value="MARKEN">MARKEN</option>';
        courier.value = 'MARKEN';
        document.getElementById('agTransporteCard').style.display = 'block';
        window.agendaMatBioClear('agC1');
        window.agendaMatBioAddRow('agC1');
      });
      const row = page.locator('.ag-mat-line[data-prefix="agC1"]').first();
      assert.equal(await row.locator('select').count(), 1);
      assert.equal(await row.locator('input').count(), 3);
      await row.locator('.ag-mat-type-select').selectOption('soro');
      const formula = row.locator('.ag-mat-formula');
      await formula.fill('1x500');
      assert.equal(await row.getAttribute('data-formula-unit'), 'mL');
      for (const unit of ['mL', 'L', 'g', 'uL', 'µL', 'mg']) {
        await formula.fill('1x500 ' + unit);
        assert.equal(await formula.getAttribute('aria-invalid'), 'true', unit);
        assert.equal(await row.getAttribute('data-formula-unit'), 'mL', 'texto nao escolhe unidade');
        assert.equal(await page.evaluate(() => window.agendaMatBioValidateAll()), false);
        assert.equal(await page.evaluate(() => window.agendaMatBioSerialize('agC1').items.length), 0);
      }
      await formula.fill('1x500');
      const items = await page.evaluate(() => window.agendaMatBioSerialize('agC1').items);
      assert.equal(items[0].unit, 'mL');
      assert.equal(items[0].total, 500);
    }, { viewport: { width, height: 900 } });
  }
});

test('Agenda: Courier fixa bloqueia mistura durante transicao, preserva gramas e valida formula completa', async () => {
  await scenario(async page => {
    await page.evaluate(() => {
      const courier = document.getElementById('agC1Nome');
      courier.innerHTML = '<option value="MARKEN">MARKEN</option><option value="DHL">DHL</option>';
      courier.value = 'MARKEN';
      document.getElementById('agTransporteCard').style.display = 'block';
      window.agendaMatBioSetItems('agC1', [{ key: 'soro', formula: '1x500', unit: 'mL' }, { key: 'fezes', formula: '2x5', unit: 'g' }]);
      courier.value = 'DHL';
      window.onAgendaCourierChange('agC1');
      window.agendaMatBioAddRow('agC1', { key: 'soro', formula: '' });
    });
    const soro = page.locator('.ag-mat-line[data-prefix="agC1"]').filter({ has: page.locator('select option:checked[value="soro"]') });
    await soro.last().locator('.ag-mat-formula').fill('1x0,5');
    assert.equal(await soro.first().locator('.ag-mat-formula').getAttribute('aria-invalid'), 'true');
    assert.equal(await page.evaluate(() => window.agendaMatBioValidateAll()), false);
    assert.equal(await soro.first().locator('.ag-mat-formula').inputValue(), '1x500', 'trocar courier nao converte numeros');
    assert.equal(await soro.first().getAttribute('data-formula-unit'), 'mL');
    await page.locator('#agC1MatConvertDhl').click();
    assert.equal(await soro.first().locator('.ag-mat-formula').inputValue(), '1×0,5');
    assert.equal(await soro.first().getAttribute('data-formula-unit'), 'L');
    assert.equal(await page.locator('#agC1MatConvertDhl').isDisabled(), true, 'impede segunda conversao');
    assert.equal(await page.evaluate(() => window.agendaMatBioValidateAll()), true);
    const serialized = await page.evaluate(() => window.agendaMatBioSerialize('agC1'));
    assert.equal(serialized.items.find(item => item.key === 'soro').total, 1);
    assert.equal(serialized.items.find(item => item.key === 'fezes').unit, 'g');
    await soro.last().locator('.ag-mat-formula').fill('-2x5');
    assert.equal(await page.evaluate(() => window.agendaMatBioValidateAll()), false);
    assert.equal(await soro.last().locator('.ag-mat-formula').getAttribute('aria-invalid'), 'true');
    await soro.last().locator('.ag-mat-formula').fill('2x0,5');
    assert.equal(await page.evaluate(() => window.agendaMatBioValidateAll()), true);
    await page.evaluate(() => { document.getElementById('agC1Nome').value = 'MARKEN'; window.onAgendaCourierChange('agC1'); });
    assert.equal(await page.evaluate(() => window.agendaMatBioValidateAll()), false, 'voltar para mL tambem exige revisao');
  });
});

test('Agenda: Fezes usa gramas ao carregar ou selecionar o tipo depois da formula', async () => {
  await scenario(async page => {
    await page.evaluate(() => {
      document.getElementById('agTransporteCard').style.display = 'block';
      window.agendaMatBioSetItems('agC1', [{ key: 'fezes', formula: '2x1,0', unit: 'mL', ensaio: 'A2+A4 Fecal RNA' }]);
    });
    const rows = page.locator('.ag-mat-line[data-prefix="agC1"]');
    const stool = rows.first();
    assert.equal(await stool.locator('.ag-mat-total-line').innerText(), '2,00 g');
    assert.equal(await stool.locator('.ag-mat-formula').inputValue(), '2x1,0');
    const blank = rows.nth(1);
    await blank.locator('.ag-mat-formula').fill('1x3');
    await blank.locator('select').selectOption('fezes');
    assert.equal(await blank.locator('.ag-mat-total-line').innerText(), '3,00 g');
    assert.equal(await page.evaluate(() => window.agendaMatBioValidateAll()), true);
    const item = await page.evaluate(() => window.agendaMatBioSerialize('agC1').items[0]);
    assert.equal(item.unit, 'g');
    assert.equal(item.total, 5);
    assert.equal(item.tubos, 3);
    assert.equal(item.ensaio, 'A2+A4 Fecal RNA');
  });
});

test('Agenda: JSON corrompido nao pode ser silenciosamente salvo como material vazio', async () => {
  await scenario(async page => {
    await page.evaluate(() => window.agendaMatBioLoad('agC1', { matBioJson: '{', material: 'Resumo legado' }));
    assert.equal(await page.evaluate(() => window.agendaMatBioValidateAll()), false);
    await page.evaluate(() => window.agendaMatBioClear('agC1'));
    assert.equal(await page.evaluate(() => window.agendaMatBioValidateAll()), true, 'substituicao explicita libera revisao');
  });
});

test('DOM real: kits filtrados por identidade exata em desktop e celular', async () => {
  for (const width of [1280, 390]) {
    await scenario(async (page) => {
      assert.deepEqual(await page.locator('#agKit1 option').allTextContents(), ['-- kit de coleta --', 'Kit A']);
      await page.locator('#agKit1').selectOption('K1');
      assert.equal(await page.locator('#agKit1').inputValue(), 'K1');
      const dir = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
      fs.mkdirSync(dir, { recursive: true });
      await page.screenshot({ path: path.join(dir, 'agenda-' + width + '.png'), fullPage: true, animations: 'disabled' });
    }, { viewport: { width, height: 900 } });
  }
});

test('resumo remoto preserva projeto, kit e monitor historicos no formulario', async () => {
  await scenario(async (page) => {
    await page.evaluate(() => {
      // Componentes de resumo do shell, fora do contrato exercitado aqui.
      window.atualizarAgendaProjetoLock = window.agendaMatBioUpdateAllCopyOptions = window.agendaMostrarParticipanteInfo = () => {};
      window.onAgendaParticipanteChange({ preservarCampos: true });
      window.calls.find((call) => call.method === 'getInfoParticipante').success({ id: 'P', nome: 'Participante de teste', projeto: 'Estudo AB' });
    });
    assert.equal(await page.locator('#agProjeto').inputValue(), 'Estudo A');
    assert.equal(await page.locator('#agKit1').inputValue(), 'K1');
    assert.equal(await page.locator('#agMonitor1').inputValue(), 'M');
  });
});

test('confirmacao e retorno de reserva, baixa e devolucao nao alteram outra edicao', async () => {
  for (const mode of ['reservar', 'baixar', 'devolver']) {
    await scenario(async (page) => {
      await page.evaluate((mode) => {
        // Payload ja validado: este cenario verifica a confirmacao e o retorno.
        window.coletarAgendaEvento = () => ({ projeto: 'Estudo A', participante: 'Teste' });
        window._agendaKitsBaixados = mode === 'devolver';
      }, mode);
      const button = mode === 'reservar' ? '#btnReservarKitsAgenda' : '#btnBaixarKitsAgenda';
      await page.locator(button).click();
      if (mode === 'reservar') {
        const dir = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
        fs.mkdirSync(dir, { recursive: true });
        await page.screenshot({ path: path.join(dir, 'agenda-confirmacao-kits.png'), animations: 'disabled' });
      }
      await page.locator('#btnConfirmAgendaKits').click();
      assert.equal(await page.evaluate(() => window.calls[0].args[0].agendaId), 'A');
      await page.evaluate(() => {
        window._agendaEditId = 'B'; window._agendaEditOpenRequestId += 1;
        window.setAgendaKitsReservaState(false); window.setAgendaKitsBaixaState(false);
        document.getElementById('btnBaixarKitsAgenda').disabled = false;
        window.calls[0].success({});
        window.calls[0].failure(new Error('Resposta atrasada'));
      });
      assert.equal(await page.locator('#btnReservarKitsAgenda').isEnabled(), true);
      assert.equal(await page.evaluate(() => window._agendaKitsBaixados), false);
      assert.deepEqual(await page.evaluate(() => window.notifications), []);
      // A confirmacao aberta para B tambem deve perder validade ao trocar a edicao.
      await page.locator(button).click();
      await page.evaluate(() => { window._agendaEditId = 'C'; window._agendaEditOpenRequestId += 1; });
      await page.locator('#btnConfirmAgendaKits').click();
      assert.equal(await page.evaluate(() => window.calls.length), 1);
    });
  }
});

test('retorno de salvar A conserva formulario e alteracoes pendentes de B', async () => {
  await scenario(async (page) => {
    await page.evaluate(() => {
      // Isola o ciclo de resposta do salvamento; validacoes de dominio ficam na suite Node.
      window.updateAgendaSaveAvailability = window.validarAgendaCampo = window.validarAgendaAlertasDataPassada = window.validarAgendaRealizadoFuturo = window.validarAgendaCourierStatusData_ = window.validateAgendaAwbs = () => true;
      window.coletarAgendaEvento = () => ({ data: '2026-10-04', status: 'Agendado' });
      window.agendaDataAlteradaInfo_ = () => null;
      document.getElementById('agData').value = '2026-10-04';
      document.getElementById('agHora').value = '10:00';
      document.getElementById('agLabCentral').value = 'Não';
    });
    await page.locator('#btnSalvarAgenda').click();
    assert.equal(await page.evaluate(() => window.calls[0].args[0].id), 'A');
    await page.evaluate(() => {
      window._agendaEditId = 'B'; window._agendaEditOpenRequestId += 1; window.dirty = true;
      document.getElementById('agVisita').value = 'Visita B';
      window.calls[0].success({ id: 'A' });
      window.calls[0].failure(new Error('Atrasada'));
    });
    assert.equal(await page.locator('#agVisita').inputValue(), 'Visita B');
    assert.equal(await page.evaluate(() => window.dirty), true);
    assert.equal(await page.locator('#agendaCreatePanel').evaluate((element) => element.classList.contains('open')), true);
  });
});

test('apagar a busca descarta falha antiga durante debounce', async () => {
  await scenario(async (page) => {
    await page.evaluate(() => {
      // A busca fica fora do diálogo: fechar a edição antes de interagir com a lista.
      window.fecharOverlay('agendaCreatePanel');
      window.renderAgendaOperacional = () => { document.getElementById('agendaViewLista').textContent = 'Lista atual'; };
      document.getElementById('agendaBusca').value = 'Pessoa A';
      window.agendaCarregarHistorico('Pessoa A');
    });
    await page.locator('#agendaBusca').fill('');
    await page.evaluate(() => window.calls[0].failure(new Error('Atrasada')));
    assert.equal(await page.locator('#agendaViewLista').textContent(), 'Lista atual');
  });
});

test('busca separa Proximos e Anteriores, ordena horarios e filtra por estudo', async () => {
  await scenario(async (page) => {
    await page.evaluate(() => {
      window.fecharOverlay('agendaCreatePanel');
      window.agendaSetView('lista');
      document.getElementById('agendaBusca').value = 'SUNSCAPE';
      window.agendaCarregarHistorico('SUNSCAPE');
      const ano = new Date().getFullYear();
      const ev = (id, dataIso, hora, projeto) => ({ id, rowIndex: Number(id.replace(/\D/g, '')) + 1, tipo: 'Visita', status: 'Agendado', dataIso, hora, projeto, participante: 'Pessoa ' + id, visita: 'V' + id });
      const call = window.calls.filter(c => c.method === 'pesquisarAgendaHistorico').at(-1);
      call.success({
        proximos: { items: [ev('p1', (ano + 1) + '-01-05', '15:00', 'SUNSCAPE-2'), ev('p2', (ano + 1) + '-01-05', '08:30', 'SUNSCAPE-1'), ev('p3', (ano + 1) + '-02-10', '09:00', 'SUNSCAPE-1')], nextCursor: 40 },
        anteriores: { items: [ev('a1', ano + '-01-20', '10:00', 'SUNSCAPE-1'), ev('a2', (ano - 1) + '-11-03', '11:00', 'SUNSCAPE-2')], nextCursor: null }
      });
    });
    const lista = page.locator('#agendaViewLista');
    const titulos = await lista.locator('.ag-search-section-title').allInnerTexts();
    assert.match(titulos[0], /Próximos\s*3\+/i);
    assert.match(titulos[1], /Anteriores\s*2/i);
    const ordem = await lista.evaluate(el => Array.from(el.querySelectorAll('[id^="agendaDay-"]')).map(h => h.id.replace('agendaDay-', '')));
    const ano = new Date().getFullYear();
    assert.deepEqual(ordem, [(ano + 1) + '-01-05', (ano + 1) + '-02-10', ano + '-01-20', (ano - 1) + '-11-03']);
    const texto = await lista.innerText();
    assert.ok(texto.indexOf('Pessoa p2') < texto.indexOf('Pessoa p1'), '08:30 antes de 15:00 no mesmo dia');
    assert.equal(await lista.locator('.ag-day-year').count(), 3);
    assert.equal(await lista.locator('.ag-search-chip').count(), 3);
    const dir = process.env.PLAYWRIGHT_ARTIFACTS_DIR || path.join(os.tmpdir(), 'ips-agenda-playwright');
    fs.mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: path.join(dir, 'agenda-busca-secoes.png'), fullPage: true });
    await lista.locator('.ag-search-chip', { hasText: 'SUNSCAPE-2' }).click();
    const filtrado = await lista.innerText();
    assert.ok(filtrado.includes('Pessoa p1') && filtrado.includes('Pessoa a2'));
    assert.ok(!filtrado.includes('Pessoa p2') && !filtrado.includes('Pessoa a1'));
    await lista.locator('.ag-search-chip', { hasText: 'Todos' }).click();
    await lista.getByRole('button', { name: /Ver mais próximos/i }).click();
    const mais = await page.evaluate(() => window.calls.filter(c => c.method === 'pesquisarAgendaHistorico').at(-1).args);
    assert.deepEqual(mais, ['SUNSCAPE', 40, 25, 'proximos']);
    assert.equal(await lista.getByText('Carregando…').count(), 1);
    await page.evaluate(() => {
      const ano = new Date().getFullYear();
      window.calls.filter(c => c.method === 'pesquisarAgendaHistorico').at(-1).success({
        proximos: { items: [
          { id: 'p3', rowIndex: 4, tipo: 'Visita', status: 'Agendado', dataIso: (ano + 1) + '-02-10', hora: '09:00', projeto: 'SUNSCAPE-1', participante: 'Pessoa p3' },
          { id: 'p4', rowIndex: 5, tipo: 'Visita', status: 'Agendado', dataIso: (ano + 1) + '-03-01', hora: '09:00', projeto: 'SUNSCAPE-1', participante: 'Pessoa p4' }
        ], nextCursor: null },
        anteriores: null
      });
    });
    assert.match((await lista.locator('.ag-search-section-title').allInnerTexts())[0], /Próximos\s*4$/i);
    assert.equal(await lista.getByRole('button', { name: /Ver mais próximos/i }).count(), 0);
  });
});

test('recibo real descarta resposta antiga e usa a data de Sao Paulo em outro fuso', async () => {
  await scenario(async (page) => {
    await page.evaluate(() => {
      window.abrirAgendaRecibo('A'); window.abrirAgendaRecibo('B');
      const data = { projeto: 'Estudo B', dataVisitaIso: '2026-10-04', beneficiarios: [{ nome: 'Pessoa B de teste', tipo: 'Participante', cpf: '52998224725', valorPadrao: 10 }] };
      window.calls[1].success(data);
      window.calls[0].failure(new Error('Atrasada'));
      window.calls[0].success({ ...data, projeto: 'Estudo A', beneficiarios: [{ nome: 'Pessoa A de teste', tipo: 'Participante' }] });
    });
    assert.equal(await page.locator('#agendaReciboTitular').inputValue(), 'Pessoa B de teste');
    assert.equal(await page.locator('#agendaReciboDataEmissao').inputValue(), '2026-10-04');
    assert.equal(await page.evaluate(() => window.agendaIso(window.agendaWeekStartForOffset_(0))), '2026-09-28');
  });
});

test('referencias pendentes preservam selects durante edicao e aplicam apos fechar', async () => {
  await scenario(async page => {
    const result = await page.evaluate(() => {
      document.getElementById('agendaCreatePanel').classList.remove('open');
      const data = { ...window._agendaDados, courierConfig: {}, projectCourierMap: {}, emailLabAtivo: false };
      ['participantes', 'projetos', 'tiposEvento', 'status', 'medicos', 'prestadores', 'monitores', 'salasMonitoria', 'couriers', 'temperaturas', 'statusCourier', 'laboratoriosDestino', 'kitsColeta', 'procedimentoChips', 'laboratorios', 'feriados'].forEach(key => { data[key] = []; });
      window.applyAgendaFormData(data);
      const anterior = window._agendaDados;
      const novo = { ...anterior, status: [...anterior.status, 'Status novo teste'] };
      window._agendaEditId = 'EVT-TESTE';
      window._agendaEditLoading = false;
      const panel = document.getElementById('agendaCreatePanel');
      panel.classList.add('open');
      const antes = document.getElementById('agStatus').innerHTML;
      const confirmado = window._agendaReferenceDataConfirmed;
      const aceito = window.applyAgendaFormData(novo);
      const preservou = window._agendaDados === anterior && document.getElementById('agStatus').innerHTML === antes && window._agendaReferenceDataConfirmed === confirmado;
      panel.classList.remove('open');
      window.APP_UNSAVED_SCOPES = {};
      window.agendaExecutarRefreshFormDataPendente();
      return { aceito, preservou, aplicado: window._agendaDados === novo, confirmado: window._agendaReferenceDataConfirmed,
        opcao: Array.from(document.getElementById('agStatus').options).some(o => o.value === 'Status novo teste') };
    });
    assert.deepEqual(result, { aceito: true, preservou: true, aplicado: true, confirmado: true, opcao: true });
  });
});

test('OCASA: novas AWBs digitais e preservacao da AWB legada no formulario', async () => {
  await scenario(async page => {
    const result = await page.evaluate(() => {
      const courier = document.getElementById('agC1Nome');
      courier.innerHTML = '<option value="OCASA">OCASA</option>'; courier.value = 'OCASA';
      const input = document.getElementById('agC1Awb');
      input.value = 'A1234567';
      const novoLegado = window.validateAgendaAwb('agC1', false);
      input.value = 'PK2OZB276947';
      const novoDigital = window.validateAgendaAwb('agC1', false);
      window._agendaEditId = 'old'; window._agendaEditRecord = { courier1: { nome: 'OCASA', awb: 'A1234567' } };
      input.value = 'A1234567';
      const antigo = window.applyAgendaAwbRule('agC1', false);
      const htmlAntigo = input.checkValidity();
      input.value = 'B1234567';
      return { novoLegado, novoDigital, antigo, htmlAntigo, substituicao: window.validateAgendaAwb('agC1', false) };
    });
    assert.deepEqual(result, { novoLegado: false, novoDigital: true, antigo: true, htmlAntigo: true, substituicao: false });
  });
});

test('Backup II preserva campos independentes e inicia novo envio com origem correta', async () => {
  await scenario(async page => {
    const collected = await page.evaluate(() => {
      window.initAgendaMatBioForms();
      window.setAgendaSelectValue('agTipo', 'Visita');
      window.setAgendaSelectValue('agLabCentral', 'Sim');
      window.setAgendaFieldValue('agVisita', 'Week 12');
      window._agendaEditRecord = { id: 'A', backup: {}, backup2: {} };
      for (const [prefix, temp, destination] of [['agBackup', 'Refrigerado', 'Lab R'], ['agBackup2', 'Congelado', 'Lab C']]) {
        window.setAgendaSelectValue(prefix + 'Nome', 'Marken');
        window.setAgendaSelectValue(prefix + 'Temp', temp);
        window.setAgendaSelectValue(prefix + 'Destino', destination);
      }
      const data = window.coletarAgendaEvento();
      window._agendaEditFormValues = window.agendaEditValuesFromRecord_(data);
      window._agendaEditTransportValues = window.agendaEditTransportValuesFromRecord_(data);
      window.setAgendaSelectValue('agBackup2Temp', 'Refrigerado');
      window.agendaRestoreEditRecordValues_(true);
      return { backup: data.backup, backup2: data.backup2, restored: document.getElementById('agBackup2Temp').value };
    });
    assert.equal(collected.backup.temperatura, 'Refrigerado');
    assert.equal(collected.backup2.temperatura, 'Congelado');
    assert.equal(collected.backup.destino, 'Lab R');
    assert.equal(collected.backup2.destino, 'Lab C');
    assert.equal(collected.restored, 'Congelado');
    await page.evaluate(() => window.criarEnvioAmostrasDoBackupAgenda('backup2'));
    assert.match(await page.locator('#agTipo').inputValue(), /^Envio de amostras$/i);
    assert.equal(await page.locator('#agC1Temp').inputValue(), 'Congelado');
    assert.equal(await page.locator('#agC1Destino').inputValue(), 'Lab C');
    const payload = await page.evaluate(() => window.coletarAgendaEvento());
    assert.equal(payload.backupOrigemAgendaId, 'A');
    assert.equal(payload.origemBackupSlot, 'backup2');
    assert.equal(payload.backup.temperatura, '');
    assert.equal(payload.backup2.temperatura, '');
    await page.evaluate(() => window.limparAgendaForm());
    assert.equal(await page.evaluate(() => window.coletarAgendaEvento().origemBackupSlot), 'backup');
    assert.equal(await page.locator('#agBackup2Wrap').isVisible(), false);
  });
});

test('Transporte IV: bloco recolhido, payload courier4, restauracao na edicao e vinculo do Backup', async () => {
  for (const width of [1280, 390]) {
    await scenario(async page => {
      const collected = await page.evaluate(() => {
        window.initAgendaMatBioForms();
        window.setAgendaSelectValue('agTipo', 'Visita');
        window.setAgendaSelectValue('agLabCentral', 'Sim');
        const wrap = document.getElementById('agC4Wrap');
        window.atualizarAgendaTransportesOpcionais();
        const iniciaRecolhido = wrap.style.display === 'none';
        window.mostrarAgendaTransporteOpcional('agC4');
        const aposBotao = wrap.style.display !== 'none' && document.getElementById('btnMostrarAgC4').style.display === 'none';
        window.setAgendaSelectValue('agC4Nome', 'Marken');
        window.setAgendaSelectValue('agC4Temp', 'Congelado');
        window.setAgendaSelectValue('agC4Destino', 'Lab C');
        window.setAgendaFieldValue('agC4Awb', '123456789012');
        const data = window.coletarAgendaEvento();
        window._agendaEditFormValues = window.agendaEditValuesFromRecord_(data);
        window._agendaEditTransportValues = window.agendaEditTransportValuesFromRecord_(data);
        window.setAgendaSelectValue('agC4Temp', 'Refrigerado');
        window.agendaRestoreEditRecordValues_(true);
        return { iniciaRecolhido, aposBotao, courier4: data.courier4, courier3: data.courier3, restored: document.getElementById('agC4Temp').value };
      });
      assert.equal(collected.iniciaRecolhido, true, 'Transporte IV vazio inicia recolhido');
      assert.equal(collected.aposBotao, true, 'botao revela o bloco e some');
      assert.equal(collected.courier4.nome, 'Marken');
      assert.equal(collected.courier4.temperatura, 'Congelado');
      assert.equal(collected.courier4.destino, 'Lab C');
      assert.equal(collected.courier3.nome, '', 'III permanece independente do IV');
      assert.equal(collected.restored, 'Congelado', 'edicao restaura o Transporte IV salvo');
      assert.match(await page.locator('#agC4Wrap').innerText(), /Transporte de Amostras IV/i);
      assert.equal(await page.locator('#agC4Wrap .ag-c-doc-btn').getAttribute('onclick'), "gerarTransporteAgenda('4','btnGerarTransp4')");
      const box = await page.locator('#agC4Wrap').boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width, 'bloco cabe na tela');
      await page.evaluate(() => {
        window.agendaBackupVisitasHtml_(document.getElementById('backupAgendaVisitas'), [
          { id: 'FUTURA', recordVersion: 'v1', data: '23/11/2026', hora: '08:00', tipo: 'Visita', visita: 'Week 12',
            transporteII: { disponivel: false }, transporteIII: { disponivel: false }, transporteIV: { disponivel: true } }
        ], 'backup');
      });
      const slotIV = page.locator('#backupAgendaVisitas [data-slot="IV"]');
      assert.equal(await slotIV.isEnabled(), true);
      assert.match(await slotIV.innerText(), /Usar Transporte IV/);
      assert.equal(await page.locator('#backupAgendaVisitas [data-slot="III"]').isDisabled(), true);
    }, { viewport: { width, height: 900 } });
  }
});

test('Backup II descarta visitas futuras de consulta antiga ou de dados alterados', async () => {
  await scenario(async page => {
    const results = await page.evaluate(() => {
      window.initAgendaMatBioForms();
      window.setAgendaSelectValue('agBackup2Temp', 'Congelado');
      window.carregarVisitasFuturasBackupAgenda('backup2');
      const oldRequest = window.calls.at(-1);
      window.carregarVisitasFuturasBackupAgenda('backup2');
      const currentRequest = window.calls.at(-1);
      const visits = id => ({ visitas: [{ id, transporteII: { disponivel: true }, transporteIII: {} }] });
      currentRequest.success(visits('CURRENT'));
      oldRequest.success(visits('OLD'));
      const container = document.getElementById('backup2AgendaVisitas');
      const selectedId = container.querySelector('[data-visita-id]').dataset.visitaId;
      window.carregarVisitasFuturasBackupAgenda('backup2');
      const changedRequest = window.calls.at(-1);
      window.setAgendaSelectValue('agBackup2Temp', 'Refrigerado');
      changedRequest.success(visits('CHANGED'));
      return { selectedId, changed: !!container.querySelector('[data-visita-id="CHANGED"]') };
    });
    assert.equal(results.selectedId, 'CURRENT');
    assert.equal(results.changed, false);
  });
});

test('vinculo do Backup I preserva edicoes do Backup II feitas durante a RPC', async () => {
  await scenario(async page => {
    const result = await page.evaluate(() => {
      window.initAgendaMatBioForms();
      window.setAgendaSelectValue('agBackupTemp', 'Refrigerado');
      window.setAgendaSelectValue('agBackup2Temp', 'Congelado');
      window._agendaEditRecord = { id: 'A', recordVersion: 'old', backup: { temperatura: 'Refrigerado' }, backup2: { temperatura: 'Congelado' } };
      window._agendaEditRecordVersion = 'old';
      window._agendaEditTransportValues = window.agendaEditTransportValuesFromRecord_(window._agendaEditRecord);
      const baseline = JSON.stringify(window._agendaEditTransportValues);
      const refreshes = window.refreshes;
      window.aplicarBackupEmVisitaFuturaAgenda('DEST', 'dest-old', 'II');
      const request = window.calls.at(-1);
      window.setAgendaSelectValue('agBackup2Temp', 'Ambiente');
      request.success({ ok: true, origem: { id: 'A', recordVersion: 'new', backup: { temperatura: 'Refrigerado', status: 'Agendado', agendamento: { id: 'DEST' } }, backup2: { temperatura: 'Congelado' } }, destino: { id: 'DEST', recordVersion: 'dest-new' } });
      return {
        temperature: document.getElementById('agBackup2Temp').value,
        version: window._agendaEditRecordVersion,
        sameBaseline: baseline === JSON.stringify(window._agendaEditTransportValues),
        originCached: window._agendaEventosPorId.A.recordVersion,
        destinationCached: window.agendaFindEventoLocal_('DEST').recordVersion,
        refreshed: window.refreshes > refreshes,
        message: window.notifications.at(-1)
      };
    });
    assert.equal(result.temperature, 'Ambiente');
    assert.equal(result.version, 'old');
    assert.equal(result.sameBaseline, true);
    assert.equal(result.originCached, 'new');
    assert.equal(result.destinationCached, 'dest-new');
    assert.equal(result.refreshed, true);
    assert.match(result.message, /alterações.*preservadas/);
  });
});

test('cancelamento e edicao salvos aparecem na lista antes da resposta da recarga', async () => {
  await scenario(async page => {
    const result = await page.evaluate(() => {
      const row = (id, dataIso, extra) => ({ id, rowIndex: 2, dataIso, hora: '09:00', tipo: 'Visita', status: 'Agendado', participante: 'Pessoa ' + id, projeto: 'Estudo AB', visita: 'V1', ...extra });
      window._agendaView = 'lista';
      window._agendaWeekOffset = 0;
      window.agendaAplicarEventos_([row('X', '2026-10-01'), row('Y', '2026-10-01')], 'window', { inicio: '2026-09-21', fim: '2026-10-12' }, false);
      window.renderAgendaOperacional();
      const text = () => document.getElementById('agendaViewLista').textContent;
      const before = text();
      const refreshes = window.refreshes;
      window.agendaAposCancelamento_({ ok: true, evento: row('X', '2026-10-01', { status: 'Cancelado' }) });
      const cancelled = text();
      window.agendaMostrarSalvosERecarregar_([row('Y', '2026-10-02', { visita: 'Visita remarcada' })]);
      return { before, cancelled, edited: text(), refreshes: window.refreshes - refreshes, message: window.notifications.at(-1) };
    });
    assert.match(result.before, /Pessoa X/);
    assert.doesNotMatch(result.before, /cancelad/i);
    assert.match(result.cancelled, /cancelad/i);
    assert.match(result.edited, /Visita remarcada/);
    assert.equal(result.edited.split('Pessoa Y').length, result.before.split('Pessoa Y').length, 'o registro nao fica duplicado');
    assert.equal(result.refreshes, 2);
    assert.equal(result.message, 'Agendamento cancelado.');
  });
});

test('conflito ao vincular backup nao reabre formulario com edicoes novas durante a RPC ou fetch', async () => {
  for (const changeDuringFetch of [false, true]) {
    await scenario(async page => {
      const result = await page.evaluate(changeDuringFetch => {
        window.initAgendaMatBioForms();
        window.setAgendaSelectValue('agBackup2Temp', 'Congelado');
        window._agendaEditRecord = { id: 'A', recordVersion: 'old', backup: {}, backup2: {} };
        window._agendaEditRecordVersion = 'old';
        let fetched = null;
        let opened = false;
        window.agendaFetchEventoPorId_ = (_id, _retry, success) => { fetched = success; };
        window.abrirAgendaEdicaoComRegistro_ = () => { opened = true; };
        window.aplicarBackupEmVisitaFuturaAgenda('DEST', 'dest-old', 'II');
        const request = window.calls.at(-1);
        if (changeDuringFetch) {
          request.success({ conflito: true, erro: 'Conflito' });
          window.setAgendaSelectValue('agBackup2Temp', 'Refrigerado');
          fetched({ id: 'A', recordVersion: 'new' });
        } else {
          window.setAgendaSelectValue('agBackup2Temp', 'Refrigerado');
          request.success({ conflito: true, erro: 'Conflito' });
        }
        return { opened, fetched: !!fetched, temperature: document.getElementById('agBackup2Temp').value, version: window._agendaEditRecordVersion };
      }, changeDuringFetch);
      assert.equal(result.opened, false);
      assert.equal(result.fetched, changeDuringFetch);
      assert.equal(result.temperature, 'Refrigerado');
      assert.equal(result.version, 'old');
    });
  }
});

test('Estoque congelado: kit gravado fica somente para consulta e novos agendamentos nao mostram kits', async () => {
  await scenario(async page => {
    await page.evaluate(() => {
      window.INDEX_ESTOQUE_CONGELADO = true;
      window.calls.length = 0;
      window.agendaAbrirEdicaoComRegistroPronto_({ id: 'A', tipo: 'Visita', projeto: 'Estudo A', participanteCadastroId: 'P', participante: 'Participante de teste', idParticipante: '001', labCentral: 'Sim', kit: 'Kit sem saldo', dataIso: '2026-10-05', visita: 'V1', hora: '08:00' });
    });
    assert.equal(await page.locator('#agKitCard').isVisible(), true);
    assert.equal(await page.locator('#agKit1').isDisabled(), true);
    assert.equal(await page.locator('#btnReservarKitsAgenda').isVisible(), false);
    assert.equal(await page.locator('#btnBaixarKitsAgenda').isVisible(), false);
    assert.equal(await page.evaluate(() => window.calls.filter(c => ['getKitsAgendaBaixaStatus', 'getKitsAgendaReservaStatus'].includes(c.method)).length), 0);
    assert.equal(await page.evaluate(() => window.coletarAgendaEvento().kit), 'Kit sem saldo');
    await page.evaluate(() => {
      window.limparAgendaForm();
      document.getElementById('agLabCentral').value = 'Sim';
      window.onAgendaLabCentralChange();
    });
    assert.equal(await page.locator('#agKitCard').isVisible(), false);
    assert.equal(await page.evaluate(() => window.coletarAgendaEvento().kit), '');
  });
});
