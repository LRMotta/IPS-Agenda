// Complemento do memorando de destruição (22/12/2026): o certificado / MTR costuma sair depois da saída do material.
// O ledger é append-only: a destinação gravada não muda. Cada inclusão ou correção é um registro MEMO_COMPLEMENT;
// vale o último, e os anteriores continuam no histórico. Não altera saldo, posição nem ordem das operações do lote.
function farmaciaMemoComplementData_(value) {
  value = value || {};
  return { memoId: farmaciaText_(value.memoId, 'o memorando', 100),
    // Complemento vigente quando a tela foi aberta ('' se nenhum): recusa gravar por cima de outro lançamento.
    previousId: farmaciaText_(value.previousId, 'o complemento anterior', 100, true),
    certificate: farmaciaText_(value.certificate, 'o número do certificado de destruição / MTR', 120),
    issuedOn: farmaciaDate_(value.issuedOn, 'a data do certificado / MTR'),
    reason: farmaciaText_(value.reason, 'o motivo da correção', 500, true) };
}

// Determinístico no replay: depende só do registro e do que veio antes dele.
function farmaciaApplyMemoComplement_(ledger, record) {
  var data = record.data;
  var memo = ledger.movements.find(function(item) { return item.type === 'LIFECYCLE' && item.data.action === 'destination' && item.data.memoId === data.memoId; });
  if (!memo) throw new Error('Memorando não encontrado. Atualize a lista antes de continuar.');
  if (memo.data.destination !== 'disposal') throw new Error('O certificado / MTR é só do memorando de destruição.');
  var last = ledger.memoComplements.filter(function(item) { return item.data.memoId === data.memoId; }).pop();
  if (data.previousId !== (last ? last.id : '')) throw new Error('O certificado deste memorando foi alterado por outra pessoa. Atualize a lista e confira antes de registrar.');
  var certificate = last ? last.data.certificate : memo.data.certificate || '';
  if (certificate && certificate === data.certificate && last && last.data.issuedOn === data.issuedOn) throw new Error('O certificado informado é igual ao já registrado.');
  if (certificate && !data.reason) throw new Error('Informe o motivo da correção do certificado.');
  ledger.memoComplements.push(record);
  return memo;
}

function registrarCertificadoMemorandoFarmacia(payload) {
  payload = payload || {};
  return codexWithDocumentLock_('farmacia-memo-complement', function() {
    // Mesma permissão do memorando, conferida de novo dentro da seção protegida.
    var context = farmaciaContext_(payload.studyId, payload.restricted, farmaciaLifecyclePermission_('destination'));
    if (context.studyId === FARMACIA_COMMON_SCOPE_ || !context.ss) throw new Error('Selecione um estudo configurado para o ciclo do medicamento.');
    var requestId = farmaciaText_(payload.requestId, 'o identificador da operação', 100);
    farmaciaAssertRequestId_(requestId);
    var data = farmaciaMemoComplementData_(payload.data), dataJson = JSON.stringify(data);
    var ledger = farmaciaReadLedger_(context);
    var previous = ledger.records.find(function(record) { return record.requestId === requestId; });
    if (previous) {
      if (previous.type !== 'MEMO_COMPLEMENT' || previous.dataJson !== dataJson) throw new Error('Esta operação já foi usada com outros dados.');
      return { ok: true, id: previous.id, repeated: true };
    }
    if (data.issuedOn > farmaciaToday_()) throw new Error('A data do certificado / MTR não pode ser futura.');
    var record = { id: 'FMC-' + Utilities.getUuid(), type: 'MEMO_COMPLEMENT', data: data };
    var memo = farmaciaApplyMemoComplement_(ledger, record);
    var row = [record.id, record.type, JSON.stringify(context.studyId), context.restricted, requestId,
      JSON.stringify(new Date().toISOString()), JSON.stringify(context.access.userEmail), dataJson];
    farmaciaAssertLedgerRowReplayable_(context, ledger, row);
    ledger.sheet.getRange(ledger.sheet.getLastRow() + 1, 1, 1, row.length).setValues([row]);
    return { ok: true, id: record.id, memoNumber: memo.data.memoNumber, repeated: false };
  }, { lockScope: 'farmacia' });
}
