// Farmácia › Contatos do estudo: monitores lidos do cadastro geral (aba Monitores). Somente leitura: não grava,
// não cria colunas e não duplica cadastro. As referências de IWRS/IRT vêm do protocolo de preparo já carregado.
// "Unblinded" descreve o contato; nunca concede nem amplia acesso no app.
function getFarmaciaContatosEstudo(studyId, restricted) {
  if (typeof restricted !== 'boolean') throw new Error('Selecione uma classe de acesso válida.');
  if (studyId === FARMACIA_COMMON_SCOPE_) throw new Error('Os contatos são do estudo; o estoque Geral não tem.');
  // Mesma guarda do estoque: estudo do catálogo e, na classe restrita, a concessão específica.
  var access = codexAssertFarmaciaAccess_('read', studyId, restricted);
  var rotulos = [access.farmaciaStudy.nome, access.farmaciaStudy.codigo].map(function(valor) { return String(valor || '').trim(); }).filter(Boolean);
  var catalogo = monitorCatalogoProjetos_(), monitors = [], unresolved = 0;
  getMonitoresDados_().forEach(function(monitor) {
    var vinculos = monitorVinculosResolvidos_(monitor, catalogo);
    var doEstudo = vinculos.filter(function(v) { return !v.naoResolvido && v.idProjeto === studyId; });
    if (doEstudo.length) {
      // Só os dados do contato neste estudo; os demais projetos da pessoa não saem daqui.
      monitors.push({ name: monitor.nome, email: monitor.email, phone: monitor.telefone,
        unblinded: doEstudo.some(function(v) { return v.unblinded === 'Sim'; }) });
    } else if (vinculos.some(function(v) { return v.naoResolvido && !v.idProjeto && rotulos.indexOf(v.rotulo) !== -1; })) {
      // Nome ou código repetido em outro projeto: avisa a quantidade, sem vincular nem identificar a pessoa.
      unresolved++;
    }
  });
  return { studyId: studyId, restricted: restricted, monitors: monitors, unresolved: unresolved,
    canRegister: access.role === 'admin' || access.role === 'user' };
}
