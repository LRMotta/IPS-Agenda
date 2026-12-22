# Regulatório (ético)

Cadastro ético do projeto, relatórios parciais e final, cartas numeradas (Protocolo IPS/Reg.), emendas, o controle das atas
periódicas de ciência de SUSARs e os currículos assinados e certificados GCP E6(R3) da equipe e dos médicos investigadores.
Código: `Regulatorio.gs`, `RegulatorioEquipe.gs` (Currículos e GCP), `RegulatorioTreinamentos.gs` e `RegulatorioTreinamentoFg181.gs` (Treinamentos), `RegulatorioWord.gs`, `IndexRegulatorio*.html` e a janela `modalRegulatorio` em `IndexContentAfterStock.html`.
Testes: `tests/regulatorio.test.js` e `tests/e2e/regulatorio.test.js`.

## Acesso

- Todo usuário ativo consulta. Só altera quem tem `edita` na coluna M de `Users`, sob o cabeçalho exato
  `Acesso ao Regulatório`, e perfil `admin` ou `user`. O perfil Admin sozinho não altera.
- O acesso é dado em Usuários, campo "Edita o Regulatório". A coluna só é criada na primeira concessão.
- Toda gravação autoriza antes do lock e de novo dentro dele.

## Dados

Abas `Regulatorio_Estudos`, `Regulatorio_Cartas`, `Regulatorio_Relatorios`, `Regulatorio_Emendas`, `Regulatorio_Susars`, `Regulatorio_Equipe`, `Regulatorio_Termos`, `Regulatorio_Treinamentos` e `Regulatorio_Treinamento_Participantes`, criadas
somente na primeira gravação. Células em formato texto; datas em `aaaa-mm-dd`. Cada registro tem versão: salvar
sobre uma versão antiga é recusado. O ID dos registros novos nasce no navegador, para que repetir a chamada
depois de uma resposta perdida não duplique. Colunas fora do esperado interrompem leitura e gravação.
Colunas criadas depois da 1ª publicação ficam no fim da aba (`acrescentadas`): a leitura aceita a falta delas, e a
gravação seguinte na aba completa o cabeçalho.

O cadastro usa o ID do Cadastro de Projetos. O CAAE identifica o estudo fora do app; os apelidos ligam as grafias
das planilhas ao projeto. Uma grafia que serve a dois estudos não vincula nenhum. O CEP responsável pela análise é
"CEP-UCS" ou "Outro", com o nome; o app não o deduz do papel do IPS.

**Anuência institucional:** o campo opcional "Anuência institucional" (`dataAnuencia`, coluna `Data_Anuencia`) é a
autorização da instituição antes da submissão ao CEP-UCS, e não a aprovação ou o parecer do CEP (que ficam em "Aprovação do CEP").
Na linha do tempo do projeto o marco se chama "Anuência institucional"; no rastro da aba Submissões fica "Anuência", para não alongar a linha.

**Subestudos:** um projeto da Agenda pode ter vários CAAEs, cada um com relatório próprio (ex.: estudo de plataforma com
um apêndice por intervenção). Cada subestudo é um cadastro com ID próprio e `Projeto_Principal_ID`, criado em "Novo
subestudo", em "Mais ações" na janela do projeto ou no cadastro ainda não preenchido. Cartas, emendas e relatórios usam o ID do subestudo como se fosse o do
projeto. Nome, investigador e situação (ativo ou não) vêm do projeto principal, que não precisa ter cadastro. Ao criar o
subestudo, as cartas sem vínculo com o mesmo nome escrito passam a ser dele. O cadastro de participantes não separa
subestudos, por isso o relatório deles não mostra a contagem para conferência. Subestudo não é excluído: criado por
engano, pode ser renomeado ou ficar com "Acompanhar" em Não.

## Regras

- **Periodicidade única (09/12/2026):** todo ciclo de relatório parcial é de 6 meses da data-base. No 1º relatório, a
  base é escolhida em cada cadastro: aprovação (estudos com histórico) ou submissão ao CEP-UCS (estudos novos). Não há
  data de corte no código. Do 2º em diante, a base é o último envio. Relatório final enviado encerra a cobrança. O cadastro
  não tem mais o campo "Periodicidade", e o registro do envio não pergunta quando é o próximo: projetos que só estavam sem
  prazo por falta da periodicidade passam a ter prazo calculado. A coluna `Periodicidade_Meses` continua nas abas: em
  `Regulatorio_Estudos` é legado, não é lida nem editada; em `Regulatorio_Relatorios` grava o período dos EAG (abaixo).
- **Sem atualização (+6 meses):** sem atualização nem EAG no semestre, o ciclo atual pode ser prorrogado uma vez, passando
  a 12 meses da mesma base (teto de 12 meses). A ação fica em Para fazer, na tarefa de relatório parcial ainda sem
  relatório em preparo, e no cartão "Próximo relatório" da janela do projeto, enquanto o relatório do ciclo não tem número.
  Antes de confirmar, a tela avisa se há carta de EAG ativa do projeto (modelo EAG ou assunto de evento adverso grave)
  com data depois da base. A prorrogação grava a base do ciclo em `Prorrogado_Base` (coluna no fim de
  `Regulatorio_Estudos`, com o rastro do Audit_Log): enquanto ela for a base do prazo, o ciclo vale 12 meses e não pode ser
  prorrogado de novo. O próximo envio muda a base, e o novo ciclo volta sozinho a 6 meses. Se entrar participante ou houver
  EAG depois, "Desfazer prorrogação", no mesmo cartão, volta o ciclo a 6 meses. A lista, Para fazer e o cartão mostram
  "Ciclo de 6 meses" ou "12 meses (prorrogado +6 meses sem atualização)". RPC: `prorrogarRegulatorioRelatorio`.
- **Prazo até o fim do mês:** o relatório pode ser enviado até o último dia do mês da data calculada acima, e só depois
  aparece como atrasado. A janela do projeto mostra as duas datas. O relatório seguinte conta do envio real.
- **Aguardando relatório final:** opção do cadastro, em "Acompanhar prazo do relatório", para estudo finalizado que ainda
  depende de terceiros (ex.: COV do patrocinador). Exige desde quando e o motivo. Fica em Para fazer sem prazo nem
  atraso, mesmo com envios parciais registrados depois, e sai ao registrar o envio do relatório final.
- **Relatório final:** mesmo formulário, números (com óbitos) e documento do parcial. O tipo pode ser trocado enquanto é
  rascunho; com número, só cancelando a carta. O envio encerra os
  prazos. Final enviado fora do app continua em "Relatório já enviado", em "Mais ações" na janela do projeto.
- **Para fazer:** relatórios vencidos ou a até 45 dias da data calculada, relatórios em preparo, emendas com próximo passo,
  submissões iniciais em andamento e cartas sem envio. As tarefas de submissão são as mesmas linhas de "Em andamento" na aba Submissões. O filtro "Submissões" reúne emendas e submissões iniciais. Projeto sem cadastro completo (sem cadastro ou sem a data-base) não tem prazo calculado, e a tela avisa quantos são.
- **Números do relatório:** sempre editáveis. Partem do último relatório enviado, já com erratas. Óbitos e eventos
  adversos graves começam em branco. A contagem do cadastro aparece ao lado só para conferência: o app não cobre
  o histórico anterior a 2026, e somar os dois contaria em dobro. Divergências geram aviso, não bloqueio.
- **Período dos eventos adversos graves:** sempre os últimos 6 meses, na tela e no documento, mesmo em estudo com
  ciclo prorrogado para 12 meses. Relatório já enviado mantém o texto que foi ao CEP.
- **Relatório consolidado de EAG:** com "Houve", a tela pede todos os eventos do centro desde o início do estudo, por critério
  de gravidade, relacionados ou não. Não é só o período, e os percentuais são sobre os randomizados do próprio relatório. Para numerar, todo
  evento precisa estar classificado; um evento pode ter mais de um critério, então a soma pode passar do total, mas nenhum
  tipo pode. A nota ¹ do modelo dizia "no período do relatório"; no documento, diz "desde o início do estudo", que é o
  número da tabela.
- **Documento:** com eventos adversos graves, Word (`RegulatorioWord.gs`): carta em pé com os totais em tabela e, em página deitada, relatório tabular com as
  14 colunas e uma linha em branco por evento, consolidado e assinatura. O conteúdo do tabular vem do patrocinador e é
  colado no Word; o relato clínico não é gravado no app. Acima de 60 eventos, um aviso realçado pede as linhas que faltam. Número corrigido só no Word não volta para o app. Sem eventos,
  PDF. Relatório enviado antes do consolidado continua em PDF.
- **Depois do envio:** números travados. A errata guarda de/para, motivo, autor e data; o documento enviado não
  muda, e o valor corrigido é a base do próximo.
- **Cartas:** sequência por ano, sem repetir. Com nenhuma carta no app, o primeiro número é obrigatório e continua a
  planilha. Carta cancelada mantém o número ocupado. Cancelar a carta de um relatório não enviado devolve o rascunho.
- **Relatório já enviado com carta existente (10/12/2026):** a janela "Relatório já enviado" lista as cartas ativas do projeto
  sem relatório nem emenda ativa vinculados, as de relatório primeiro (`regTipoCarta`). A escolha é opcional; a carta já enviada
  preenche "Enviado em" com a data dela, e o servidor recusa outra data. Ao registrar, o relatório grava `Carta_ID` e, se a
  carta estava sem envio, ela recebe a data do relatório (não antes da data da carta), com carimbo e auditoria; a carta sai
  de "Sem envio" e de Para fazer. Carta de relatório avulsa (importada ou do app) de projeto com cadastro, sem relatório enviado
  na data dela, mostra na janela o aviso de que o envio só na carta não muda o prazo de relatórios e o botão "Registrar como
  relatório enviado". Salvar essa carta com "Enviada em" preenchido abre em seguida a mesma janela, já com a carta e a data;
  fechar sem registrar mantém só a carta.
- **Carta vinculada a relatório (14/12/2026):** data, projeto e "Enviada em" ficam travados na carta, porque o envio é do
  relatório. O rodapé mostra "Ver relatório", para todos os perfis, que abre o relatório vinculado: enviado, com os números,
  errata e documento; ainda em preparo, o formulário dele. Depois do envio registrado, a data não muda pelo app.
- **Número da carta:** nas telas, mensagens e tarefas aparece como `IPS/Reg. 008/2026`; nos documentos, "Protocolo IPS/Reg. nº 008/2026",
  como no modelo. Na planilha, número e ano ficam em colunas próprias, sem o prefixo. A busca aceita `8/2026`, `008/2026` e o prefixo.
- **Nome na tela:** "Projeto", como no restante do app. "Estudo" fica nos textos que vão ao CEP e nas expressões clínicas ("desde o
  início do estudo"), em "Subestudo" e nos nomes internos (`Regulatorio_Estudos`, `estudos`).
- **Indicadores no topo** (`regIndicadoresHtml`, calculados no navegador sobre a mesma leitura):
  - Projetos em andamento: os mesmos números dos filtros "Em andamento" e "Cadastro pendente" da aba Projetos. O projeto dividido em
    subestudos aparece como título do grupo, mas não conta; contam os subestudos.
  - Relatórios no prazo: dos que têm prazo, quantos não estão atrasados, arredondado para baixo.
  - Submissões em andamento: o mesmo número do filtro "Em andamento" da aba Submissões (pacotes iniciais e emendas), sem o
    filtro de tipo da aba. Embaixo, quantas têm pendência do CEP e quantas estão com o próximo passo atrasado; com atraso, o
    cartão fica vermelho. Abre a aba Submissões em "Em andamento".
  - CEP, pacote inicial (único cartão de tempos, 09/12/2026): mediana da submissão à aprovação, em dias corridos, incluindo
    pendências. Datas iguais ficam de fora: no coordenador, marcam projeto em análise; no participante, são a convenção do IPS
    abaixo e não medem o CEP-UCS. Embaixo, só os últimos 12 meses e a mediana das emendas: da submissão à manifestação do CEP
    ou, a partir de 5 emendas com data de recebimento (as importadas não têm), do recebimento à submissão pelo IPS, que no
    centro participante inclui a espera pelo CEP responsável. Mediana, média, n e o ranking de cada etapa ficam na janela
    "Tempos do Regulatório", aberta pelo cartão. Na janela, a etapa do IPS se chama "Emendas: tempo do IPS". No ranking do
    pacote inicial, a pílula laranja "Pendência do CEP em dd/mm/aaaa" vem do campo opcional "Pendência do CEP em" do cadastro
    (`pendenciaInicialEm`, coluna `Pendencia_Inicial_Em` no fim de `Regulatorio_Estudos`; entre a submissão e a aprovação). Só
    explica a demora: não muda prazo, etapa nem o cálculo dos tempos (09/12/2026).
  - Cartas do ano: sem as canceladas.
- **Lista de Para fazer:** filete vermelho no atrasado e âmbar no que vence em até 7 dias. O nome do projeto abre o painel dele; o botão
  da direita abre a tarefa. O aviso de cadastros sem prazo só aparece em Tudo e Relatórios, sem busca. "Imprimir" gera a pauta com o
  filtro e a busca da tela.
- **Lista de projetos:** abre em "Em andamento"; "Encerrados" reúne relatório final enviado, não acompanhados e cadastro incompleto de
  projeto não ativo. Subestudos ficam sob o principal; na ordem por prazo, o grupo entra pela data mais urgente dele. "Imprimir" segue
  filtro, busca e ordem. "Próximos/atrasados" abre pelo prazo mais urgente; "Aguardando final" só aparece quando há algum. Sem emenda em
  andamento, a coluna mostra quantas foram concluídas e a data da última, sem as não aprovadas.
  - **Filete de prazo (14/12/2026):** como em Para fazer e Submissões, a linha do projeto com relatório atrasado leva o filete
    vermelho (`reg-linha-vencida`) e a que vence em até 7 dias, o laranja (`reg-linha-semana`), pelo mesmo `regClasseUrgencia`.
    Vale também para o subestudo, cujo filete fica por cima da guia lateral; "em dia", cadastro incompleto e "aguardando final"
    não levam filete. A data do próximo relatório sai em seminegrito tabular, o CAAE e o botão de cópia formam uma cápsula, o TCLE
    vigente ganha etiqueta própria e "Preencher cadastro" se distingue do "Abrir" neutro. A impressão não muda.
  - **Status do Cadastro de Projetos (10/12/2026):** coluna própria "Status", entre Projeto e CAAE, com o chip colorido padrão do app
    (`projetoStatusChip`; vazio mostra "—"). O texto vem da mesma leitura da aba `Projetos` em `regProjetos_` (`status`, coluna N, e
    `classificacaoStatus`, de `classificarProjetoStatus_`), sem chamada extra ao Sheets; o subestudo herda os dois do principal
    (`regComSubestudos_`) e, logo abaixo dele, mostra o status em texto discreto, sem repetir o chip. A busca também encontra o status.
  - O select "Todos os status", ao lado da ordem, lista os status presentes na aba (pt-BR) e recorta a lista como o tipo e o ano nas
    outras abas: as pílulas contam só o status escolhido. Os indicadores do topo e o resumo do Dashboard ignoram o select. Trocar de
    aba limpa o status; recarregar mantém. Quando só o status esconde os resultados, "Mostrar" limpa o status e o filtro.
  - A folha A4 paisagem leva a coluna Status, e o subtítulo registra "Status: …" quando o select está filtrado.
- **Aba Submissões:** emendas e submissões iniciais, com filtro por tipo (chave interna `emendas`). A submissão inicial não é um registro
  próprio: `regIniciais` a monta no navegador com as datas do cadastro, e "Abrir projeto" leva à janela do projeto. Cadastro sem nenhuma das
  três datas não aparece. Na coluna Submissão, o ícone separa os tipos, como na aba Cartas: `send` verde na inicial, `difference` roxo
  na emenda.
  - Prazo e tarefa (09/12/2026): só com o IPS coordenador ou unicêntrico em análise, o mesmo prazo do parecer das emendas (40 dias
    úteis da submissão, abaixo), calculado no servidor (`regPrazoInicial_`, campo `prazoInicial` do cadastro) com os feriados. A tarefa
    "Registrar a aprovação do CEP" sai de Para fazer quando a aprovação entra no cadastro. No participante, sem prazo: o projeto chega
    aprovado pelo CEP do coordenador e o CEP-UCS não reanalisa (diretrizes de 12/08/2026). Desde 09/12/2026 a tarefa é
    "Arquivar o parecer do CEP-UCS" (o administrativo da Plataforma Brasil), para Para fazer e "Em andamento" mostrarem as
    mesmas submissões; "A submeter" também vira tarefa ("Submeter ao CEP-UCS"). Histórico (regra abaixo) não gera.
  - Centro participante: depois da submissão ao CEP-UCS, fica em andamento como "Submetida, aguarda parecer" até a data de aprovação
    entrar no cadastro (08/12/2026). Aprovação igual à submissão também conclui, porque o projeto já chega aprovado pelo CEP do coordenador.
    Histórico submetido sem aprovação conta como concluído.
  - Coordenador: concluída na aprovação; aprovação igual à submissão é análise em curso.
  - Sem a data que conclui, fica em andamento só em projeto ativo, sem relatório enviado e sem espera pelo final; nos demais, aparece
    apenas em "Todas", como data não informada.
  - Treinamento e vigência (09/12/2026): no IPS, a SIV só ocorre após a aprovação ética, e a equipe é treinada nela. O treinamento
    da submissão inicial é o campo opcional "Equipe treinada em" do cadastro (`dataTreinamento`, coluna `Data_Treinamento` no fim de
    `Regulatorio_Estudos`) ou, em branco, o **fim do 1º bloco de SIV concluída** na Agenda (dias consecutivos formam um bloco; uma
    2ª SIV, como a de troca de equipe, não muda a data). O cadastro prevalece: serve a estudos antigos sem SIV na Agenda e a subestudos
    treinados em data própria. Subestudo sem data no cadastro nem SIV própria usa a SIV do projeto principal. O rastro mostra
    "Treinada em dd/mm/aaaa (SIV)" ou "(cadastro)", e "Vigente desde" recebe essa data quando a submissão ética está concluída.
    Treinamento anterior à aprovação ética do cadastro é erro de preenchimento: aviso discreto em "Vigente desde" (e na linha do tempo), sem
    vigência presumida. Concluída sem treinamento, em projeto ativo e não histórico: "—" com "SIV agendada para dd/mm/aaaa" (próxima
    SIV não concluída nem cancelada, de hoje em diante) ou "aguarda SIV". A SIV concluída também entra como marco na linha do tempo
    da janela do projeto e na impressão dela, e o cadastro mostra como dica a SIV encontrada na Agenda.
  - A SIV não é próximo passo: a aprovação ética continua concluindo a submissão (`proximo` vazio). Assim, "Submissões em andamento"
    e Para fazer não mudam quando a SIV chega e continuam iguais a `getRegulatorioDashboardResumo_` no Dashboard.
  - Desempenho: `getRegulatorioPainel` não lê a Agenda. Depois de mostrar o módulo, o navegador pede `getProjetosSivDatas`
    (`regCarregarSiv`), a mesma RPC do Cadastro de Projetos, que além de `dataSiv`/`dataSivInicio`/`dataSivFim` (último bloco)
    traz `primeiraSivInicio`, `primeiraSivFim` e `proximaSiv` em `aaaa-mm-dd`. As duas telas dividem o cache em memória
    (`PROJ_SIV_CACHE`, mesma validade dos cadastros) e a leitura em andamento (`obterProjetosSiv_`); resposta antiga, de outro
    usuário ou de um pedido substituído é descartada. "Atualizar" no Regulatório relê a Agenda; salvar usa o cache. Até a SIV
    chegar, nada é presumido: sem treinamento da Agenda e sem "aguarda SIV".
- **Lista de submissões:** abre em "Em andamento"; "Com pendência" são as que aguardam resposta ao CEP. O prazo mais urgente vem primeiro, com
  os mesmos filetes de Para fazer. Sob a etapa fica o rastro: datas principais e a carta vinculada, se não cancelada. Sem vigência, a
  coluna diz o motivo ("aguarda aprovação", "aguarda submissão"). Na importada, cuja planilha não traz o treinamento, a célula fica só
  com "—", e uma nota abaixo da lista explica uma vez (09/12/2026: a frase repetida em quase todo o histórico poluía a coluna).
  Concluídas seguem pela data de submissão, como o "Subm." do rastro, e não pela última movimentação. A busca inclui código,
  investigador, etapa e número da carta. "Imprimir" segue filtro e busca.
- **TCLE vigente:** a versão da emenda com vigência mais recente. Não aparece quando não há versão registrada ou quando uma emenda
  importada, sem vigência conhecida, foi submetida depois dela: o app não afirma o que não sabe. A versão inicial não é registrada.
- **Lista de cartas:** o tipo (ícone e filtro) vem do relatório vinculado, do modelo ou do assunto escrito. O destinatário só
  aparece quando não é o CEP. "—" em Envio é carta importada, sem data de envio. A lista de anos aparece com dois anos ou mais.
  O número fica em etiqueta de protocolo (riscada na cancelada), o tipo em medalhão colorido, e embaixo do assunto vêm
  "Assina: <signatário>" e o destinatário; a busca também acha pelo signatário. Como o destinatário (só quando não é o CEP),
  "Assina:" só aparece quando "De" não é o "IPS" genérico da planilha antiga (IPS, IPS-UCS, IPS/UCS). Envio registrado leva um ícone de confirmação.
  Cartas não têm filete lateral: ele é só de prazo vencido ou que vence em até 7 dias.
- **Coluna Projeto:** em todas as listas (e no ranking de Tempos), só a exceção aparece: a pílula "Coordenador" quando o IPS
  coordena; participante não aparece. Em Projetos, o CEP responsável sai embaixo do projeto só quando não é o CEP-UCS.
- **Janela do projeto:** identificação e próximo relatório em cartões, e linha do tempo com filtros (só os grupos que existem).
  Carta de relatório aparece junto do relatório. "Nova carta" e "Nova emenda" já abrem com o projeto escolhido.
  "Relatório já enviado" e "Novo subestudo", de uso raro, ficam em "Mais ações", à esquerda do rodapé.
  "Imprimir", no cabeçalho, abre a folha A4 com o cabeçalho dos relatórios da Agenda (`agendaPrintShell`) e segue o filtro da linha do tempo.
- **Cartas com modelo:** evento adverso grave, desvio de protocolo, violação do protocolo e submissão. Pela lei, violação é o
  desvio que pode comprometer os dados, a pesquisa ou os participantes (LV); quem classifica é o Regulatório. Exigem projeto e quem assina ("De"). O app
  gera o Word com número, data, título, CAAE, texto do modelo e assinatura. O que falta completar sai realçado em amarelo e é
  preenchido no Word: o relato do evento ou do desvio não é gravado no app. Carta de relatório não tem modelo.
- **Termos:** os da Lei 14.874/2024, art. 2º: participante, evento adverso grave, critérios de gravidade (XXIII), produto sob
  investigação, pesquisador e centro de pesquisa (IX), que é como a lei chama o IPS. O consolidado é dos eventos do centro.
  Quem assina é "Pesquisador Responsável", expressão que a lei usa no TCLE; "investigador principal" não aparece nela.
  Relatório enviado antes (coluna `Termos` vazia) mantém "pacientes", "nosso centro" e "Investigador Principal".
- **Emendas:** a submissão exige treinamento registrado ou a opção "Não se aplica a esta emenda" (22/12/2026, ex.: materiais de
  recrutamento; `treinamentoNa`, coluna `Treinamento_Nao_Se_Aplica`). A opção limpa a data e pula o passo do treinamento; a
  vigência segue as mesmas regras. O asterisco dos campos exigidos aparece quando a submissão está preenchida. Centro participante: exige também a data em que o CEP responsável
  aprovou (Lei 14.874/2024, art. 16; Informe Técnico da Inaep, itens 2.9 e 6.3), e a emenda é vigente desde a submissão ao
  CEP-UCS (PA 107), que só registra. Emenda importada ou submetida antes desse campo fica sem a data. Coordenador ou
  unicêntrico: vigente com a aprovação. Implementação imediata por segurança (art. 16, § 1º): vigente desde ela, com os
  demais passos ainda em "Para fazer"; não aprovada, deixa de valer. O papel é copiado do cadastro ao criar a emenda.
- **Envio da carta da emenda (10/12/2026):** emenda ativa com carta vinculada e submissão preenchida grava, na carta ainda sem
  envio, "Enviada em" = data da submissão (com carimbo e auditoria), e a carta sai de "Sem envio" e de Para fazer. Envio já
  preenchido na carta não é trocado, e carta de relatório segue pelo relatório. Submissão anterior à data da carta é recusada
  quando a data ou o vínculo mudam nessa gravação; em registro antigo já assim, a emenda é salva, a carta fica sem envio e a
  mensagem avisa.
- **Carta de emenda sem emenda (10/12/2026):** a aba Submissões lê só as emendas; o envio preenchido só na carta não cria a
  emenda. Carta ativa de tipo emenda (`regTipoCarta`), de projeto com cadastro, sem emenda ativa vinculada nem emenda do
  projeto submetida no dia do envio dela, e sem relatório, mostra na janela (para quem edita) o aviso e o botão "Registrar
  como emenda" (`regCartaSemEmenda`). O botão abre a nova emenda com projeto e carta fixos e "Submetida ao CEP-UCS em" = envio
  da carta (editável), além da aprovação do CEP responsável no centro participante; a manifestação fica para depois, na
  emenda. Salvar essa carta com "Enviada em" preenchido abre em seguida a mesma janela; fechar sem registrar mantém só a carta.
  Envio já preenchido na carta não é trocado. No servidor, vínculo novo recusa carta de relatório e carta de outra emenda ativa;
  vínculo antigo já assim continua editável.
- **Prazos do CEP nas emendas** (Lei 14.874/2024, art. 14, e Despacho Inaep 2/2026), em dias úteis, com os feriados do app:
  - Parecer, com o IPS coordenador: 40 da submissão. É o teto de 10 para o aceite documental e 30 para o parecer; o app não
    registra a data do aceite.
  - Resposta à pendência: 10. O CEP pode prorrogar, com suspensão total de até 20; o app não registra a prorrogação.
  - Depois da resposta: o saldo do prazo do parecer, que fica suspenso durante a pendência. Só a última pendência é
    gravada: outra manifestação depois da resposta apaga a data da resposta (o histórico fica no Audit_Log), e, com mais de
    uma pendência, o prazo mostrado pode ser anterior ao legal.

## Atas de ciência de SUSARs

Controle operacional das atas periódicas em que o investigador registra ciência dos SUSARs recebidos do patrocinador.
O app registra em que pé está cada ciclo e, desde 16/12/2026, gera a ata (IPS - FG 170) em PDF; não colhe assinatura.

- **Regras do projeto** (fim de `Regulatorio_Estudos`, `acrescentadas`): `SUSAR_Regime` (em branco = não configurado;
  `ata` = ata periódica; `aguardando` = aguardando modelo ou 1º SUSAR; `dispensado` = Note to File do patrocinador;
  `encerrado` = não aplicável ou finalizado), `SUSAR_Periodicidade_Meses` (3 = trimestral, padrão; 6 = semestral; 2 = bimestral;
  gravada como 3 quando a ata periódica ou a espera não informam), `SUSAR_Canal` (até 120 caracteres: Investigator Space, PSI Site Room etc.),
  `SUSAR_Observacoes` (até 600) e `SUSAR_Formato_Ata` (17/12/2026: em branco = SUSARs por mês; `relatorios` = relatórios do
  patrocinador; só com ata periódica ou aguardando; subestudo sem formato usa o do principal). Editadas na seção "Ciência de
  SUSARs" do cadastro ou em "Configurar" na aba SUSARs; projeto sem cadastro abre o cadastro completo. Como nos demais campos, o omitido não apaga o valor; o cadastro novo começa sem regime.
- **Ciclos** (`Regulatorio_Susars`): `Susar_ID`, `Projeto_ID` (projeto ou subestudo), `Competencia` (`aaaa-mm`, o mês da ata,
  como na planilha de controle; até 16/12/2026 era o último mês do período), `Situacao` (`previsto`, `fazer`, `assinatura`, `zero` = sem novos SUSARs, `conferir`, `concluido`), `Concluido_Em`
  (não futura; só em concluído ou sem novos SUSARs, senão é limpa; a tela sugere hoje) e `Observacoes` (até 300), mais o rastro.
  Um ciclo ativo por projeto e mês. RPCs `salvarRegulatorioSusar` e `excluirRegulatorioSusar`: a exclusão grava `excluido` na linha,
  que sai da grade e das contas e fica com o rastro do Audit_Log; o mês volta a ficar livre.
- **Próximo ciclo:** ao concluir (ou marcar sem novos SUSARs) um ciclo de projeto com ata periódica, a tela oferece prever o seguinte,
  `competencia + periodicidade` (`regSomarMeses_`), como `previsto`, com ID do navegador; se já existir, nada é criado.
- **Em aberto:** a fazer, em assinatura, a conferir, ou previsto cujo mês já chegou. Previsto futuro não cobra. Ciclos de projeto
  dispensado ou encerrado ficam na grade, mas não contam nem viram tarefa.
- **Independente do relatório parcial ao CEP (11/12/2026):** o relatório parcial não leva informação do FG-170, e a ata segue a
  própria periodicidade (em geral trimestral), enquanto o relatório segue o ciclo de 6 meses (+6). O cruzamento `susarPendenteCep`
  da versão 441, que marcava a ata como pendente para o relatório, foi removido a pedido da equipe: saíram o filtro "Pendentes
  p/ relatório CEP", o aviso e o destaque nas linhas, a coluna "Próximo relatório CEP" da grade e da impressão, a cor do cartão
  e o destaque no Dashboard.
- **Para fazer** (tipo `susar`, filtro SUSARs): uma tarefa por ciclo em aberto ("Preparar", "Concluir … em assinatura", "Conferir"),
  sem prazo; o prazo do relatório não passa para a ata.
- **Aba SUSARs:** grade anual por projeto (subestudos abaixo do principal): trimestres; semestral em dois blocos de duas colunas;
  bimestral com os seis ciclos; aguardando, dispensado e encerrado em faixa com a observação. Filtros: Em andamento (padrão),
  Em assinatura, Aguardando 1º SUSAR, Dispensados / Encerrados e Todos; seletor de ano (anos com
  ciclos, o atual e o próximo); busca por projeto, código, apelido, investigador, canal e observações; impressão A4 paisagem com
  o ano, o filtro e a busca. A janela do ciclo tem atalhos de observação; a do projeto mostra um resumo e as atas concluídas na linha do tempo.
- **Visual da grade (14/12/2026):** o cartão do ciclo traz o mês com ícone e o chip na mesma linha, data e observação abaixo, e o
  fundo pela situação efetiva (`regSusarCicloTom`): concluído verde, sem novos SUSARs verde neutro, em assinatura azul, a fazer e
  previsto já vencido âmbar, conferir coral, previsto futuro neutro com borda tracejada. Célula sem ciclo é um slot tracejado discreto
  ("+ Registrar"), que só acende ao apontar ou focar. Grupo de subestudos ("Por subestudo") e projeto sem regras e sem nenhum ciclo
  ("Regras de SUSAR ainda não definidas"; "Não configurado" na impressão) ocupam uma faixa só, sem os quatro "+ Registrar"; com
  ciclo avulso, o projeto não configurado mantém os quatro blocos. Faixas em cartão interno arredondado; no desktop, divisória entre
  os trimestres e, no ano corrente, o cabeçalho do trimestre atual em destaque.
- **Carga inicial (executada):** a carga única dos 54 estudos da planilha do setor (regras SUSAR e ciclos) foi executada em produção
  pela versão 441. Concluída a carga, o botão "Carga inicial" e a RPC `importarCargaInicialRegulatorioSusars` foram removidos
  (14/12/2026): a partir daí, regras e ciclos são registrados manualmente no app.
- **Cartão "Atas SUSAR em aberto":** ciclos em aberto, com os em assinatura no apoio. Abre a aba SUSARs em Em andamento.
- **Ata FG 170 (16/12/2026, `RegulatorioSusarAta.gs`):** sete colunas acrescentadas ao fim de `Regulatorio_Susars`: `Ata_Em` (data da
  reunião; pode ser futura), `Contagens_JSON` (`{"aaaa-mm": n}`: os meses do período coberto, até 12, inteiros;
  todos em branco = não informado; veja o período abaixo), `Ultimo_Susar_Em` (não futura),
  `EAG_Centro` (total de EAGs no centro até a data da ata, inteiro), `Investigador` (como sai na ata, com Dr./Dra.),
  `Participantes` (um por linha, até 12) e `Complemento_Ata` (até 600, vira o último parágrafo). Aba antiga é lida sem elas e
  completada na próxima gravação. Investigador e participantes vêm da ata anterior ou, sem ela, dos termos de sigilo
  médicos ativos do projeto (responsável primeiro) ou do investigador do Cadastro de Projetos. Nada de EAG é sugerido: a dica
  mostra o número da ata anterior.
  Quem assina vem de Cadastros | Médicos (16/12/2026), para o nome sair padronizado: o investigador é escolhido no
  autocompletar e sai com Dra./Dr. pelo gênero do cadastro (sem gênero, "Dr(a)."); os participantes formam uma lista
  ordenada (subir/remover) e são acrescentados pelo autocompletar, sem repetir. O servidor (`regAplicarSusarPessoas_`) recusa
  nome novo que não esteja no cadastro e grava a grafia de lá, sem tratamento; nome já gravado no ciclo continua aceito
  enquanto não for trocado (médico renomeado depois) e aparece na janela como "fora do cadastro". Quem só consulta vê os nomes
  como gravados.
  "Gerar FG 170" grava o ciclo e baixa o PDF (`gerarRegulatorioSusarAta`, leitura do módulo); quem só consulta baixa a
  ata já completa. Faltando dado (data da ata, SUSARs por mês, data do último SUSAR quando houve algum, EAGs, investigador,
  participantes), a geração é recusada com a lista (`regSusarAtaFalta_` × `regSusarAtaFalta`). O texto é o padrão do setor:
  "O PI"/"A PI" pelo tratamento ("Dra." = feminino); período com a quantidade de cada mês ("do ano de" quando é um ano só);
  EAGs ("Não houve…" com 0); canal (com "mail" = "encaminhados por e-mail", senão "disponíveis na plataforma X"; subestudo sem
  canal usa o do principal); sem SUSARs, "Não foram recebidos novos SUSARs no período."; o último relatório enviado ao CEP com
  `Enviado_Em` até a data da ata (envio posterior não aparece). Protocolo "código (nome)"; arquivo
  "IPS - FG 170 - <projeto>_<Mmmaa>.pdf" pelo mês da ata. Layout do formulário UCS (Revisão 00, Maio/2021): logo da UCS embutido,
  faixas cinza por GIF (o conversor não imprime `background-color`), só o tópico de eventos adversos marcado. O cartão do ciclo
  na grade mostra o total ("N SUSARs em M meses"; "N relatórios" no outro formato).
- **Período coberto e formato da ata (17/12/2026):** as janelas não fecham nas mesmas datas (na planilha de controle, CROSSING
  com intervalos de 8, 4 e 2 meses; atas de recuperação de 7–8 meses), então o período deixou de ser amarrado ao mês do ciclo e à
  periodicidade. Três colunas acrescentadas ao fim de Regulatorio_Susars: Periodo_De e Periodo_Ate (aaa-mm, os dois ou
  nenhum, De ≤ Até, até 12 meses, Até não passa do mês da ata) e Relatorios_Patrocinador (um nome de arquivo por linha, até 12,
  até 200 caracteres cada). A contagem por mês tem de cobrir exatamente o período; contagem gravada sem período (antes de 17/12)
  tem o período tirado dos próprios meses. A tela sugere Até = mês anterior ao da ata e De = mês seguinte ao fim da ata anterior
  (sem anterior, De em branco); enquanto ninguém mexe em De/Até, a sugestão acompanha o mês da ata. No formato
  elatorios, a janela pede só a lista de arquivos (sem período nem contagem; a data do último SUSAR fica opcional) e a ata diz
  "relatórios de segurança recebidos (A; B; C)"; a frase do canal só sai com a data do último SUSAR. Cada formato envia só os
  seus campos, e o do outro fica como gravado.

## Currículos e GCP E6(R3)

Controle do currículo assinado (CV) e do certificado de Boas Práticas Clínicas ICH E6(R3) da equipe fixa do IPS, dos médicos
investigadores e de outros profissionais. Código em `RegulatorioEquipe.gs`; tabela `equipe` de `REG_TABELAS_` (aba `Regulatorio_Equipe`).

- **Registro** (um por pessoa): `Categoria` (`equipe`, `medico` ou `outros`, fixa depois de gravada), `Medico_ID`, `User_Email`, `Nome`,
  `Email`, `Email_GCP` (opcional: conta em que o certificado foi emitido, ex.: Global Health Training), `Acompanhar` (`Sim`/`Nao`;
  `Nao` = inativo, guarda o histórico), `CV_Situacao` (`data`, `assinatura`, `pendente`), `CV_Data`, `GCP_Situacao`
  (`data`, `pendente`, `nao_aplicavel`), `GCP_Data`, `Observacoes` (até 300), `Origem` (`app` ou `carga`) e o rastro.
  Datas não futuras. CV pendente limpa a data; em assinatura guarda a última assinada (apoio "Último assinado em"); GCP sem
  `data` limpa a data.
- **Equipe IPS:** nome obrigatório; vínculo opcional com `Users` (o e-mail precisa existir lá ao vincular; vínculo antigo de
  usuário removido é mantido). Ao escolher o usuário, a janela completa nome e e-mail em branco.
- **Equipe desativada no app (14/12/2026):** membro da equipe vinculado a um usuário com Ativo = Não em `Users` sai do
  monitoramento: conta como inativo ("Desativado no app" na lista e aviso na janela), sem tarefa nem indicador, no módulo e no
  Dashboard. A planilha não muda (`Acompanhar` continua como está): reativado o usuário, o controle volta sozinho. Usuário apagado
  de `Users` não desativa (o vínculo fica como histórico); sem login vinculado, vale só `Acompanhar`. O Dashboard usa a leitura de
  `Users` da própria autorização (`dashboardSecaoRpc_` repassa o snapshot), sem reler a aba.
- **Outros profissionais (14/12/2026):** categoria `outros` só do Regulatório, sem cadastro em outra seção do app (nem `Users`
  nem `🩺 Médicos`): nome obrigatório e e-mail opcional; login e médico, se enviados, são descartados. O e-mail não identifica
  dois registros da categoria. Pílula "Outros profissionais" e filtro próprio.
- **Médico / Investigador:** vínculo obrigatório com `🩺 Médicos` por `Medico_ID`. Nome, especialidade, CREMERS e e-mail
  aparecem sempre como estão no cadastro (o registro guarda só uma cópia de nome e e-mail). Um médico tem um só registro.
  A janela pode criar o médico junto ("+ Cadastrar novo médico"): nome e especialidade obrigatórios (a especialidade vem da
  configuração, padrão "Pesquisa Clínica"), CREMERS e e-mail opcionais; nome ou e-mail iguais a um médico existente são
  recusados com a indicação de selecioná-lo na lista. CPF e telefone se completam depois em Cadastro | Médicos.
  Excluir um médico com controle no Regulatório é recusado: inativa-se o controle.
- **Validade:** CV assinado e GCP E6(R3) valem 12 meses, até a mesma data do ano seguinte (`regSomarMeses_`). Estados:
  `em_dia`, `proximo` (45 dias antes do vencimento), `vencido`, `assinatura`, `pendente` e `nao_aplicavel`. Pendência =
  ativo com algum documento vencido, próximo, em assinatura ou pendente.
- **Observações frequentes** (atalhos da janela): "Na pasta para assinar", "Assinado, falta digitalizar", "Solicitado ao
  profissional" e "Aguardando certificado E6(R3)".
- **Aba Currículos e GCP:** filtros Ativos (padrão), Com pendência, Em assinatura, Inativos e Todos; categoria; busca por nome,
  e-mail, conta GCP, especialidade e CREMERS. Cartões por documento com a cor do estado (verde em dia, laranja próximo,
  vermelho vencido, azul em assinatura, tracejado pendente, cinza não aplicável), em duas linhas (situação e chip; embaixo,
  a data de origem); o cartão é botão e abre o profissional, como o ciclo na grade de SUSARs. A observação aparece na grade,
  embaixo do profissional. Ações: Imprimir (o recorte exibido)
  e Novo profissional. Categorias no filtro: Equipe IPS, Médicos / Investigadores e Outros profissionais.
- **Para fazer** (tipo `gcp`, filtro Currículos e GCP): uma tarefa consolidada por profissional ativo com pendência (ex.:
  "Colher assinatura do CV e renovar GCP E6(R3)"), com prazo no vencimento mais urgente; só em assinatura ou pendente fica sem
  prazo. A coluna passa a "Projeto / Profissional" na tela e na impressão.
- **Cartão "Currículos e GCP"** (7º do módulo): ativos com pendência; apoio com vencidos, próximos, em assinatura e pendentes;
  vermelho com vencido, laranja com próximo, verde sem pendência. Abre a aba em Com pendência.
- **Cadastro | Médicos:** 3º cartão (médicos em dia de N controlados; clicável, liga Com pendência, ou CV/GCP em dia se não
  houver pendência, e volta a Todos no 2º clique), filtro (Todos, CV/GCP em dia, Com pendência, Sem controle
  no Regulatório), coluna Regulatório com a situação do CV e do GCP, e, para quem edita o Regulatório, o botão que abre o
  controle do médico (ou inicia um novo, já vinculado). O resumo vem no bootstrap da tela (`regMedicosBootstrap_`), fora de
  `getMedicosDados_`; se falhar, a tela segue sem ele.
- **Carga inicial (executada):** a carga única das 79 linhas da planilha do setor (12/2026) foi executada em produção.
  Concluída a carga, o botão "Carga inicial", a lista `REG_CARGA_INICIAL_GCP_` e a RPC `importarCargaInicialRegulatorioEquipe`
  foram removidos (14/12/2026): a partir daí, profissionais são registrados manualmente no app. Os registros importados
  mantêm `Origem = carga`.

## Termos de Confidencialidade e Sigilo

Aba "Termos de sigilo" (15/12/2026), em `RegulatorioTermos.gs` e na tabela `Regulatorio_Termos`. Um termo por pessoa e projeto, para os
profissionais ativos de Currículos e GCP. Começou do zero: os termos antigos não foram importados.

- **Envio:** "Enviar termos" abre a lista do projeto com caixas de marcar; quem já tem termo pendente ou assinado no projeto, ou tem cadastro
  incompleto, não pode ser marcado. O pesquisador responsável é sugerido pelo campo Investigador do Cadastro de Projetos e pode ser trocado.
  Depois da confirmação com os nomes, o servidor gera um PDF por pessoa, guarda em `<pasta>/<código do projeto>/Não assinados` e envia **um e-mail
  por pessoa, direto** (não rascunho), pela conta de quem clicou, com a assinatura padrão do Gmail dessa pessoa (como no transporte e na requisição de exames); sem assinatura, fecha com o nome e o setor. O assunto leva o código `[TS-<projeto>-<4 do ID>]`; o texto orienta a assinatura
  no assinador do Gov.br (ou certificado ICP-Brasil) e a resposta com o PDF assinado. Até 25 por vez. Tudo é conferido antes do primeiro envio;
  se um envio falha no meio, os que saíram ficam registrados. O ID nasce no navegador: repetir após resposta perdida não reenvia.
- **Texto:** no código (`regTermoHtml_`, versão `REG_TERMOS_MODELO_`), igual ao modelo do IPS, com a lei corrigida: Lei nº 14.874/2024 (os PDFs
  antigos diziam 14.847), Decreto nº 12.651/2025 e LGPD (Lei nº 13.709/2018). Local e data: "Caxias do Sul, <data da geração>".
- **Assinatura:** médico assina Dr./Dra. pelo gênero de Cadastro | Médicos; equipe e outros, Dr./Dra. com Doutorado, MSc. com Mestrado e
  sem prefixo nas demais titulações. Gênero "Não informado" dá "Dr(a)." e "Pesquisador(a)". Função: Pesquisadora/Pesquisador, mais
  "Responsável" para o pesquisador responsável. Título digitado junto do nome no cadastro ("Dra. Ana") sai antes de aplicar o do termo.
  Sem e-mail, gênero ou (fora médico) titulação, o termo não é gerado.
- **Monitor:** gatilho de hora em hora (`monitorarRegulatorioTermos_`), criado no envio (ou na busca manual de quem ainda tem
  termos seus pendentes), um por remetente, porque o gatilho só lê a caixa de quem o criou. Procura os termos que essa pessoa
  enviou (`Criado_Por`) e, sem nenhum pendente, apaga o próprio gatilho: sem termos aguardando assinatura não há execução.
  Falha ao criar o gatilho não impede o envio. Sem permissão no Regulatório, o gatilho se apaga.
- **Retorno:** "Buscar respostas" procura, na caixa de **quem clica**, a conversa do envio e, se ela não está lá, o código no
  assunto. Conta só a mensagem de outra pessoa com PDF que tenha assinatura digital (`/Sig` e `/ByteRange`); o certificado não é validado
  (conferir em validar.iti.gov.br). "Enviar assinado" aceita o PDF que chegar por outro caminho (até 10 MB). O assinado é guardado como veio,
  em `Assinados`, com SHA-256; um novo assinado renomeia o anterior com `_substituido_<aaaammdd>`, sem apagar.
- **Nome dos arquivos:** pronto para anexar na Plataforma Brasil: só letras sem acento, números e underline, e o ponto só no `.pdf`
  (ex.: `ALF_001_IPS_TERMO_CONFIDENCIALIDADE_SIGILO_Carla_Teste_assinado.pdf`). O manual da Plataforma Brasil recusa nomes com caracteres especiais (/, ~, ç, acentos, pontuação).
- **Situação:** enviado (na tela, "Pendente há X dias"; sem reenvio automático) → assinado; ou cancelado, com motivo, só antes de assinar.
  Cancelar libera novo envio para a pessoa e não desfaz o e-mail nem apaga o PDF.
- **Pasta:** propriedade do script `REGULATORIO_TERMOS_PASTA_ID` (ID ou link da pasta "Termos de sigilo"). Sem ela, ou sem acesso de edição de
  quem clica, o envio para com aviso; nada vai ao Meu Drive.

## Treinamentos (IPS - FG 181)

Aba "Treinamentos" (21/12/2026), em `RegulatorioTreinamentos.gs` (regras e gravação) e `RegulatorioTreinamentoFg181.gs` (PDF). Registra o
treinamento da equipe em um documento e gera, quando a evidência é do IPS, o formulário IPS - FG 181 (Rev 00, Dezembro/2024) para imprimir,
assinar e datar à mão.

- **Abas da planilha:** `Regulatorio_Treinamentos` (um por documento e sessão) e `Regulatorio_Treinamento_Participantes` (um por pessoa),
  criadas na primeira gravação; abrir o módulo ou gerar o PDF não cria nada.
- **Listas fechadas** (`REG_TREINO_*`, enviadas à tela pelo painel e conferidas de novo no servidor):
  - Documento: Protocolo, Emenda, Brochura do Investigador, TCLE, Manual do Laboratório, Manual de Farmácia, Manual de Procedimentos,
    Manual de Sistema, POP e Outro. "Outro" exige o nome; Emenda e POP aceitam complemento. Protocolo, Emenda, Brochura e TCLE exigem
    versão e data para registrar.
  - Método: reunião presencial, reunião online, SIV, leitura e compreensão, plataforma do patrocinador e Outro (especificar).
  - Função no estudo: 11 opções; "Outro" especificado é gravado como "Outro: <função>" e sai no formulário só com a função.
  - Formato da evidência: `fg181`, `patrocinador` e `plataforma_externa`. Só o primeiro gera o FG 181; nos outros, anota-se em cada
    participante onde a evidência está arquivada.
- **Texto padronizado** (`regTreinoTexto_`, igual a `regTreinoTexto` na tela): "<documento> (<complemento>) – Versão <x> – Data: <dd/mm/aaaa>",
  sem a parte que não foi informada. "v3.0" e "Versão 3.0" são gravados como "3.0". O protocolo e o número do centro são sugeridos pelo
  Cadastro de Projetos e podem ser corrigidos. Projeto em branco é documento geral do IPS.
- **Equipe do estudo:** o botão marca o investigador, os subinvestigadores e o coordenador do Cadastro de Projetos encontrados em
  Currículos e GCP, mais quem participou do último treinamento ativo do projeto, com a função usada lá. Nome que serve a mais de uma pessoa não marca
  ninguém. Só profissionais ativos podem ser incluídos.
- **Situação do treinamento:** rascunho (campos podem faltar, não gera PDF) → ativo; ou cancelado, com motivo. Ativo não volta a rascunho nem
  muda de projeto. Não há exclusão de treinamento; cancelado não é editado.
- **Situação do participante**, calculada na leitura: pendente (sem data ou com data futura), realizado (com data), concluído (com data e
  evidência arquivada) ou dispensado. Dispensar exige motivo, e o dispensado não sai no FG 181. Em treinamento ativo o participante não é
  removido, só dispensado; no rascunho pode sair, com registro na auditoria.
- **Registro do dia:** nome e função do participante, nome do instrutor, nome padrão do documento e versão do modelo (`REG_TREINO_MODELO_`)
  ficam gravados; mudar o cadastro depois não altera o treinamento.
- **PDF** (`gerarRegulatorioTreinamentoFg181`, leitura do módulo; quem só consulta também baixa): recusa rascunho, cancelado, formato externo e
  treinamento sem participante obrigatório. São até 12 participantes por página, só com as linhas de quem está na lista (sem linhas vazias, que permitiriam incluir alguém depois da assinatura), e cabeçalho, detalhes e
  instrutor repetidos com "Página X de Y". A data do participante nunca sai impressa, mesmo gravada no app: cada um escreve a sua ao assinar. Instrutor: marca "Nome" ou "Não aplicável". O arquivo se chama
  "IPS - FG 181 - <projeto>_<documento>_v<versão>.pdf" e não é guardado no Drive: o PDF é gerado de novo a cada pedido.
  "Gerar FG 181 (PDF)" registra o que mudou antes de baixar. O cabeçalho do formulário é o mesmo código do FG 170 (`regFormularioCabecalho_`).
- **Diferenças do Word:** o modelo tem 10 linhas de participantes por página; o app usa até 12, mais baixas, e não imprime linhas vazias. "PROTOCLO", no modelo, sai "PROTOCOLO".

## Documento

Visual único nas cartas e nos relatórios, em Word e PDF (aprovado em 08/12/2026): textos justificados; protocolo à direita, no tamanho do texto, e a data
abaixo, com mais espaço sob o logo (09/12/2026); "Ao / Comitê de Ética em Pesquisa da Universidade de Caxias do Sul – CEP-UCS", com a sigla
na mesma linha; Ref. e CAAE em colunas; assinatura centralizada com linha; rodapé do papel timbrado. Endereçamento e rodapé: `regDestinatario_` e `REG_RODAPE_`. O rodapé sai em 6,5 pt no Word e no PDF
(09/12/2026): em 7 pt, as linhas passavam ~1 cm da largura do rodapé do memorando do setor (imagem de 12,5 cm). Fonte Arial
mantida: o memorando não embute a Metropolis (o rodapé dele é imagem). No Word, "Página X de Y" fica à direita, acima da linha
cinza, em 8 pt e cinza mais escuro, separado do endereço; o PDF (carta sem eventos) não tem número de página.
Relatório enviado antes, se baixado de novo, sai com este visual; com a coluna `Termos` vazia, mantém os termos e o endereçamento antigos.

Os relatórios e as cartas seguem o texto dos modelos do Regulatório e são baixados em Word ou PDF. Nada é salvo no Drive: o arquivo é
refeito a partir dos dados gravados. O documento assinado continua na Rede UCS, que o Apps Script não acessa.

## Dashboard Gerencial

A aba Regulatório do Dashboard lê o resumo de `getRegulatorioDashboardResumo_` uma vez (a mesma leitura das cinco abas)
e o servidor devolve só números já agregados, sem listas de registros.

- **Fotografia de hoje (não muda com o recorte):** Projetos em andamento, Relatórios no prazo (com os ciclos prorrogados no
  apoio), Submissões em andamento, Situação dos relatórios periódicos, Submissões em andamento por etapa, Vencimentos dos
  próximos relatórios (atrasados e os 6 meses a partir do mês de hoje, pelo mês do prazo) e o perfil ético, em dois
  gráficos: Papel do IPS e CEP responsável, cada um somando os projetos uma vez.
- **Recorte Global · Ano · Mês (padrão: ano corrente):** Tempo mediano CEP, Cartas emitidas, Cartas emitidas por tipo e
  Entregas regulatórias. `regPeriodosDashboard_` agrega por mês (`aaaa-mm`), ano (`aaaa`) e global; trocar o recorte só
  redesenha no navegador, sem nova consulta.
  - Cartas: o ano da numeração e o mês da data da carta; sem canceladas; "sem envio" exclui as importadas. O tipo segue
    `regTipoCarta_`, igual a `regTipoCarta` do módulo.
  - Tempo mediano: pacote inicial da submissão à aprovação, pelo mês da aprovação (datas iguais ficam de fora); emendas
    na mesma série do cartão (equipe com 5 ou mais, senão CEP), pelo mês da data final. Sem aprovações no período: "—".
  - Entregas, pela data de conclusão: relatórios enviados (parciais e finais) por `Enviado_Em`; submissões iniciais por
    `Data_Aprovacao`, quando diferente da submissão; emendas concluídas pela manifestação ou, no centro participante,
    vigentes desde a submissão; atas de SUSAR concluídas ou sem novos SUSARs por `Concluido_Em` ou, sem ela, pelo mês de
    referência. Canceladas, não aprovadas e ciclos excluídos não contam.
- **Atas de SUSAR (fotografia de hoje):** cartão "Atas SUSAR em aberto" com os mesmos números do cartão do módulo
  (`regSusarResumo_` × `regSusarNumeros`), sem destaque, e atalho para a aba SUSARs; gráfico
  "Situação das atas de SUSAR" por projeto configurado (encerrado fora), na situação mais urgente: Em dia, Em assinatura,
  A fazer / Conferir, Aguardando 1º SUSAR e Dispensados — Note to File. Resumo antigo, sem esses números, mostra zero.
- **Currículos e GCP (fotografia de hoje):** KPI "Currículos e GCP" com os números agregados de `equipeGcp` (`regGcpResumo_`),
  iguais ao cartão do módulo e ao de Cadastro | Médicos, alerta com vencidos ou pendentes e atalho para a aba em Com pendência.
  Resumo antigo, sem `equipeGcp`, mostra zero.
- A impressão da aba leva o recorte no título dos indicadores e dos gráficos que dependem dele.

## Dados importados da planilha antiga

A importação por colagem do Excel foi usada uma única vez, até a versão 435, para trazer CAAE, pacotes iniciais e
emendas, prazos e cartas das planilhas antigas. Concluída a carga, o botão "Importar" e as RPCs de simulação e
importação foram removidos (09/12/2026): a partir daí, tudo é registrado manualmente no app.

Os registros que vieram da planilha continuam com `Origem` = `importada`, e o app os trata assim:

- **Cartas:** o número não comprova envio. "Enviada em" fica em branco ("—" na lista) e não gera tarefa.
- **Emendas:** a planilha não tinha recebimento, treinamento nem aprovação do CEP responsável. A emenda importada pode ser
  editada sem essas datas, e sem o treinamento a vigência não é calculada.
- **Subestudos:** cartas que vieram só com o nome escrito passam a ser do subestudo ao criá-lo com o mesmo nome.

Os números do último relatório não estavam nas planilhas e são digitados no primeiro relatório feito no app.

## Fora desta etapa

Treinamentos: envio por e-mail, cópia do FG 181 no Drive e assinatura eletrônica. Ata de SUSAR (FG 170) em Word e assinatura eletrônica dela, aviso de novo TCLE na Agenda, relato detalhado de EAG e desvio, envio à
Plataforma Brasil, senhas e assinatura eletrônica.
