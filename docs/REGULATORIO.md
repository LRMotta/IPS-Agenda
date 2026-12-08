# Regulatório (ético)

Ficha ética do estudo, relatórios parciais e final, cartas numeradas (Protocolo IPS/Reg.) e emendas.
Código: `Regulatorio.gs`, `RegulatorioWord.gs`, `IndexRegulatorio*.html` e a janela `modalRegulatorio` em `IndexContentAfterStock.html`.
Testes: `tests/regulatorio.test.js` e `tests/e2e/regulatorio.test.js`.

## Acesso

- Todo usuário ativo consulta. Só altera quem tem `edita` na coluna M de `Users`, sob o cabeçalho exato
  `Acesso ao Regulatório`, e perfil `admin` ou `user`. O perfil Admin sozinho não altera.
- O acesso é dado em Usuários, campo "Edita o Regulatório". A coluna só é criada na primeira concessão.
- Toda gravação autoriza antes do lock e de novo dentro dele.

## Dados

Abas `Regulatorio_Estudos`, `Regulatorio_Cartas`, `Regulatorio_Relatorios` e `Regulatorio_Emendas`, criadas
somente na primeira gravação. Células em formato texto; datas em `aaaa-mm-dd`. Cada registro tem versão: salvar
sobre uma versão antiga é recusado. O ID dos registros novos nasce no navegador, para que repetir a chamada
depois de uma resposta perdida não duplique. Colunas fora do esperado interrompem leitura e gravação.
Colunas criadas depois da 1ª publicação ficam no fim da aba (`acrescentadas`): a leitura aceita a falta delas, e a
gravação seguinte na aba completa o cabeçalho.

A ficha usa o ID do Cadastro de Projetos. O CAAE identifica o estudo fora do app; os apelidos ligam as grafias
das planilhas ao projeto. Uma grafia que serve a dois estudos não vincula nenhum.

**Subestudos:** um projeto da Agenda pode ter vários CAAEs, cada um com relatório próprio (ex.: estudo de plataforma com
um apêndice por intervenção). Cada subestudo é uma ficha com ID próprio e `Projeto_Principal_ID`, criada em "Novo
subestudo", na janela do estudo ou na ficha ainda não preenchida. Cartas, emendas, relatórios e importações usam o ID do subestudo como se fosse o do
projeto. Nome, investigador e situação (ativo ou não) vêm do projeto principal, que não precisa ter ficha. Ao criar o
subestudo, as cartas sem vínculo com o mesmo nome escrito passam a ser dele. O cadastro de participantes não separa
subestudos, por isso o relatório deles não mostra a contagem para conferência. Subestudo não é excluído: criado por
engano, pode ser renomeado ou ficar com "Acompanhar" em Não.

## Regras

- **1º relatório:** data-base + 6 ou 12 meses. A base é escolhida em cada ficha: aprovação (estudos com
  histórico) ou submissão ao CEP-UCS (estudos novos). Não há data de corte no código.
- **Demais relatórios:** último envio + periodicidade. Relatório final enviado encerra a cobrança.
- **6 ou 12 meses:** com eventos adversos graves, o próximo relatório é em 6 meses; sem eles, em 12. Ao registrar o
  envio, a tela sugere pela resposta do relatório, o Regulatório confirma ou troca, e a ficha é atualizada junto. Evento
  que surge entre dois relatórios: trocar a ficha para 6 meses, e o prazo conta do último relatório. Relatório enviado
  fora do app não muda a periodicidade.
- **Prazo até o fim do mês:** o relatório pode ser enviado até o último dia do mês da data calculada acima, e só depois
  aparece como atrasado. A janela do estudo mostra as duas datas. O relatório seguinte conta do envio real.
- **Aguardando relatório final:** opção da ficha, em "Acompanhar prazo do relatório", para estudo finalizado que ainda
  depende de terceiros (ex.: COV do patrocinador). Exige desde quando e o motivo. Fica em Para fazer sem prazo nem
  atraso, mesmo depois de importar prazos, e sai ao registrar o envio do relatório final.
- **Relatório final:** mesmo formulário, números (com óbitos) e documento do parcial. O tipo pode ser trocado enquanto é
  rascunho; com número, só cancelando a carta. Não exige periodicidade nem pede o próximo relatório, e o envio encerra os
  prazos. Final enviado fora do app continua em "Relatório já enviado".
- **Para fazer:** relatórios vencidos ou a até 45 dias da data calculada, relatórios em preparo, emendas com próximo passo e cartas
  sem envio. Estudo sem ficha completa não tem prazo calculado, e a tela avisa quantos são.
- **Números do relatório:** sempre editáveis. Partem do último relatório enviado, já com erratas. Óbitos e eventos
  adversos graves começam em branco. A contagem do cadastro aparece ao lado só para conferência: o app não cobre
  o histórico anterior a 2026, e somar os dois contaria em dobro. Divergências geram aviso, não bloqueio.
- **Período dos eventos adversos graves:** sempre os últimos 6 meses, na tela e no documento, mesmo em estudo com
  relatório anual. Relatório já enviado mantém o texto que foi ao CEP.
- **Relatório consolidado de EAG:** com "Houve", a tela pede todos os eventos do centro desde o início do estudo, por critério
  de gravidade, relacionados ou não. Não é só o período, e os percentuais são sobre os randomizados do próprio relatório. Para numerar, todo
  evento precisa estar classificado; um evento pode ter mais de um critério, então a soma pode passar do total, mas nenhum
  tipo pode.
- **Documento:** com eventos adversos graves, Word em página deitada (`RegulatorioWord.gs`): carta, relatório tabular com as
  14 colunas e uma linha em branco por evento, consolidado e assinatura. O conteúdo do tabular vem do patrocinador e é
  colado no Word; o relato clínico não é gravado no app. Número corrigido só no Word não volta para o app. Sem eventos,
  PDF. Relatório enviado antes do consolidado continua em PDF.
- **Depois do envio:** números travados. A errata guarda de/para, motivo, autor e data; o documento enviado não
  muda, e o valor corrigido é a base do próximo.
- **Cartas:** sequência por ano, sem repetir. Com nenhuma carta no app, o primeiro número é obrigatório e continua a
  planilha. Carta cancelada mantém o número ocupado. Cancelar a carta de um relatório não enviado devolve o rascunho.
- **Cartas com modelo:** evento adverso grave, desvio de protocolo, violação do protocolo e submissão. Pela lei, violação é o
  desvio que pode comprometer os dados, a pesquisa ou os participantes (LV); quem classifica é o Regulatório. Exigem estudo e quem assina ("De"). O app
  gera o Word com número, data, título, CAAE, texto do modelo e assinatura. O que falta completar sai realçado em amarelo e é
  preenchido no Word: o relato do evento ou do desvio não é gravado no app. Carta de relatório não tem modelo.
- **Termos:** os da Lei 14.874/2024, art. 2º: participante, evento adverso grave, critérios de gravidade (XXIII), produto sob
  investigação, pesquisador e centro de pesquisa (IX), que é como a lei chama o IPS. O consolidado é dos eventos do centro.
  Quem assina é "Pesquisador Responsável", expressão que a lei usa no TCLE; "investigador principal" não aparece nela.
  Relatório enviado antes (coluna `Termos` vazia) mantém "pacientes", "nosso centro" e "Investigador Principal".
- **Emendas:** a submissão exige treinamento registrado. Centro participante: vigente desde a submissão. Coordenador
  ou unicêntrico: vigente com a aprovação. O papel é copiado da ficha ao criar a emenda. Prazos em dias úteis, com os
  feriados do app: 40 para o parecer (10 + 30), 10 para responder a pendência e 10 para a nova análise.

## Documento

Os relatórios e as cartas seguem o texto dos modelos do Regulatório e são baixados em Word ou PDF. Nada é salvo no Drive: o arquivo é
refeito a partir dos dados gravados. O documento assinado continua na Rede UCS, que o Apps Script não acessa.

## Importação

Colar as linhas copiadas do Excel, simular, vincular nomes não reconhecidos e importar. A simulação não grava. A
importação refaz a simulação dentro do lock e só inclui linhas novas; o que diverge do app nunca é alterado.

Ordem: CAAE, pacotes iniciais e emendas, prazos, cartas.

- **CAAE:** Apelido, CAAE. Preenche só fichas sem CAAE. As fichas criadas ficam sem data-base e periodicidade.
- **Pacotes iniciais e emendas:** CAAE, Título, Apelido, Tipo, Submissão, Situação, Aprovação. "Pacote inicial" preenche
  submissão e aprovação da ficha; o resto vira emenda. A data de aprovação só vale com situação aprovada. Emenda
  anterior ao pacote inicial é recusada. A planilha não tem treinamento: sem ele, a vigência da emenda importada não é
  calculada.
- **Prazos:** Estudo e as datas do controle de relatórios. A última data é o próximo relatório; as anteriores entram
  como enviados, sem números. O app deduz periodicidade (6 ou 12 meses) e, no 1º relatório, a data-base (aprovação no
  empate), com tolerância de 10 dias; o prazo passa a ser o calculado. Fora disso, a linha não entra. Adiar o 1º
  relatório por mais 6 meses equivale a 12 meses. A cor das células não vem na colagem: tudo a partir da legenda ou de
  "ENCERRADOS" é ignorado, e estudo não ativo é recusado.
- **Cartas:** No., Ano, Data, De, Para, Projeto, Assunto, ProDoc, OBS. O número não comprova envio: "Enviada em" fica em
  branco ("Não informado") e não gera tarefa. Números repetidos ficam de fora até a correção.

Os números do último relatório não estão nas planilhas e são digitados no primeiro relatório feito no app.

## Fora desta etapa

Atas FG-170, aviso de novo TCLE na Agenda, relato detalhado de EAG e desvio, envio à
Plataforma Brasil, senhas e assinatura eletrônica.
