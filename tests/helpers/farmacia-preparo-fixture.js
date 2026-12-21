'use strict';

// Layout da planilha de dispensação (aba de um projeto): cabeçalho, instruções e documentação, linhas 1 a 17.
function skylineRows() {
  const medicine = 'SPY 001 ou SPY 002\nou SPY 003 ou PBO', dose = '300mg ou 360mg ou 400mg', form = 'Fr para sol. injetável';
  return [
    ['', '', '', 'SKYLINE-UC'],
    ['Medicamento:', 'SPY 001 ou SPY 002 ou SPY 003 ou PBO', '', '', 'Apresentação:', form],
    ['Preparo/manipulação:', 'Sim', '', '', 'Local de preparo:', 'IPS'],
    ['Via de administração:', 'Infusão EV  + SC', 'W0 e W4 - EV | Demais weeks - SC', '', 'Intervalo de ciclo:', ''],
    ['Ciclos:', '97 weeks'],
    ['', '', '', 'INSTRUÇÕES DE PREPARO/DISPENSAÇÃO'],
    ['Medicamentos:', 'Dose:', 'Apresentação:', 'Diluente:', 'Reconstituição:', 'Tempo de equilibrio:', 'Equipo:', 'Tempo de infusão:', 'Armazenamento:', 'Estabilidade:', 'Concentração:', 'Horários:'],
    [medicine, dose, form, 'Cloreto de sódio 0,9% ou Glicose 5%', 'N/A', '30 min', 'COM filtro 0,2 micra', '1h (EV)', '2º a 8º C', '4h T.A OU 24h REF', 'N/A', 'Refrigerador e diluição'],
    [medicine, dose, form, 'N/A', 'N/A', '30 min', 'N/A', 'N/A', '2º a 8º C', '4h T.A OU 24h REF', 'N/A', 'Punção do 1º frasco'],
    ['OBSERVAÇÃO:'],
    ['', '', '', 'DOCUMENTAÇÃO DE PREPARO'],
    ['Worksheet:', 'Sem worksheet', 'OBS.:'],
    ['Embalagem:', 'Colar etiqueta', 'OBS.:', 'Na folha de dispensação (e-mail).', '', 'Somente etiqueta da caixa.'],
    ['IWRS/IRT', 'Suvoda', 'Ações IRT:'],
    ['LOGs:', 'Físico + Eletrônico', 'Desc. LOGs:', 'Subject e Accountability'],
    ['Evolução:', 'Descrever preparo e destruição dos frascos.'],
    ['OBSERVAÇÃO:', 'Preencher no Suvoda "On site destruction" após monitoria e reconciliação']
  ];
}

// Como o Google Sheets copia: tabulação entre células e aspas só em células com quebra de linha.
function skylineTsv(rows = skylineRows()) {
  return rows.map((row) => row.map((v) => /\n/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v).join('\t')).join('\n');
}

function prepLine(overrides = {}) {
  return { route: 'EV', medicine: 'SPY 001 ou PBO', dose: '300 mg', presentation: 'Frasco', diluent: 'NaCl 0,9%', reconstitution: 'N/A', equilibrationTime: '30 min', infusionSet: 'COM filtro 0,2 micra', infusionTime: '1h', storage: '2° a 8° C',
    stability: '4h T.A. ou 24h REF', concentration: 'N/A', requiredTimes: 'Refrigerador e diluição', doubleCheck: true, supplies: ['Seringa Luer Lock 3 mL', 'NaCl 0,9% 10 mL'], ...overrides };
}

function prepContent(overrides = {}) {
  return { manualReference: 'Pharmacy Manual', manualVersion: 'v3.0', effectiveOn: '2026-11-01', requiresPreparation: true, preparationSite: 'IPS', routes: 'Infusão EV + SC', schedule: 'W0 e W4 - EV', cycles: '97 weeks', cycleInterval: '',
    instructionNotes: '', worksheetMode: 'ips', worksheetReference: '', labelRule: 'Colar etiqueta', labelNote: 'Somente etiqueta da caixa', irtSystem: 'Suvoda', irtActions: '', logType: 'both', logDescription: 'Subject e Accountability',
    showArm: false, evolution: '', notes: 'Preencher no Suvoda após reconciliação', lines: [prepLine()], ...overrides };
}

module.exports = { skylineRows, skylineTsv, prepLine, prepContent };
