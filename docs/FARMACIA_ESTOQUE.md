# Farmácia: produtos, estoque e base do ciclo de vida

Base local com permissões por estudo, estoque comum e ciclo inicial de produtos
fornecidos pelo patrocinador. Há inventário inicial, recebimentos, bloqueio/liberação
e transferência de localização, com histórico. O ciclo visual inclui dispensação,
retorno segregado, adesão para dose diária fixa, transporte e destinação documentada.
Consulte [Ciclo do medicamento](FARMACIA_CICLO.md) para contratos e limites.
Não há importação da planilha anterior, integração com Tasy/IRT, prescrição,
preparo ou administração clínica automatizados.

## Uso

A Farmácia mantém o título de seção **FARMÁCIA** acima do grupo expansível e usa
submenu lateral próprio: **Estoque**, **Produtos**, **Equipamentos**
e **Sondas e calibração**. Cada área tem tabela, busca local e ação de cadastro em
modal, conforme os componentes do app. Trocar de área preserva o estoque selecionado
e não consulta outros estudos. O seletor de estoque aparece somente em Estoque e
Produtos. Equipamentos e Sondas são um catálogo compartilhado, consultado pela RPC
`getFarmaciaCatalogo()` sem ID de projeto, classe restrita ou seleção de estoque.
O cabeçalho azul mantém o ícone de Farmácia (`local_pharmacy`) e o caminho
**Farmácia › Estoque**, **Farmácia › Produtos**, **Farmácia › Equipamentos** ou
**Farmácia › Sondas e calibração**, conforme a subseção atual. O chevron é decorativo.
Não há título repetido na barra da tabela ou parágrafos descritivos.
Não exibem seletor de estoque, linha de contexto ou texto sobre compartilhamento.
O catálogo segue a apresentação de Cadastros: indicadores, barra de busca/ações e
tabela, sem parágrafos descritivos. Carregamento usa a linha com spinner da tabela;
listas vazias mantêm as colunas e uma única mensagem, sem painel de instruções.
Equipamentos e Sondas não exibem botão Atualizar. A consulta é carregada ao abrir
o catálogo e os dados são atualizados após salvar; em falha, reabrir a área permite
nova tentativa. Estoque e Produtos mantêm sua ação de atualização manual.

Formulários usam confirmação de descarte, foco de teclado e bloqueio de fechamento
enquanto a gravação está em andamento. Em falha, preservam dados e requestId para
nova tentativa; sucesso fecha o modal e atualiza a tabela. Revogar acesso ou trocar
o estoque limpa os dados anteriores. Configuração ausente é exibida em um único
estado vazio; não há contagens de zero apresentadas como se fossem dados conhecidos.

Selecionar um estoque autorizado na Farmácia: um estudo ou **Geral (Farmácia)**.
Esse estoque é exclusivo do módulo Farmácia; sua identidade interna continua `@IPS_COMMON`.
O comum atende materiais compartilhados, como equipos e seringas, e tem saldo próprio.
O mesmo produto exclusivo de um protocolo deve ser cadastrado no estoque do estudo.
Não há transferência automática, retirada nem rateio de custos por estudo nesta fase.
A classe padrão é aberta inicialmente nos estudos.
A classe **Informações restritas** só pode ser consultada com a concessão adicional
no estudo e tem registros separados por estudo e classe na mesma base; trocar estudo/classe limpa dados
e formulários anteriores e descarta respostas obsoletas.

- O acesso é único, **Farmacêutico(a) Sim ou Não** (Users L), e Sim concede `manage` no Geral e na
  classe padrão de todos os estudos. A classe restrita depende de liberação por estudo (Users J);
  o Geral não tem classe restrita. Admin não substitui essa concessão. Regras, colunas e níveis
  internos em [FARMACIA_ACESSO.md](FARMACIA_ACESSO.md).
- As guardas do servidor seguem por nível: `read` consulta; `operate` também registra recebimentos
  e as operações de rotina do ciclo (FARMACIA_CICLO.md); só `manage` cadastra produtos, confirma
  inventário inicial, libera, bloqueia ou transfere saldo, faz destinação final e correções.
- `@IPS_COMMON` é identidade reservada do escopo comum nas RPCs e no ledger, jamais
  um ID válido de Projetos ou de concessão por estudo. Os endpoints continuam
  `getFarmaciaEstudo`, `getFarmaciaEstoque`, `cadastrarProdutoFarmacia` e
  `registrarInventarioInicialFarmacia`, todos com autorização do escopo no servidor.
- Produto: ID estável gerado no servidor, nome/rótulo autorizado, marca opcional independente, apresentação,
  unidade e controle por quantidade ou por kit individualizado, condições de
  conservação e referência documental com versão/data. Produtos iguais
  em nome/marca/apresentação/unidade/controle e demais características não são cadastrados duas vezes.
  A marca vale para medicamentos e materiais, aparece na busca e consulta e não é
  inferida do nome. Registros anteriores sem esse campo permanecem sem marca;
  omiti-lo em uma correção preserva o valor, e texto vazio permite limpá-lo.
- Inventário: produto, lote, validade civil, localização, kit quando aplicável,
  quantidade física positiva, quantidade bloqueada, data e confirmação da contagem,
  observação opcional, autor autenticado e instante do registro.
- **Material sem lote / sem validade:** em produto de categoria material, lote e validade
  são opcionais no inventário, no recebimento e na correção da entrada; o texto vazio
  registra "sem lote" / "sem validade" (em vez de valores fictícios como N/A e 2030),
  e a tela mostra esses rótulos. Medicamento continua exigindo os dois. Sem validade nunca
  vence: toda comparação de vencimento passa por `farmaciaExpiredOn_()`, que trata o vazio
  como não vencido. Entrada sem validade não é revalidada, e um material com entrada sem
  lote ou sem validade não pode virar medicamento. Duas entradas sem lote do mesmo
  material no mesmo local são a mesma posição.
- Quantidades inteiras para unidades discretas; até três casas para mL/g. Cada kit
  individual tem quantidade física 1 e seu número é único dentro do estudo/classe.
- Não somar unidades diferentes. O disponível é físico menos bloqueado. Vencidos
  entram integralmente bloqueados. Vencimento posterior zera o disponível no DTO,
  sem reescrever a contagem; `initialBlocked` preserva o bloqueio originalmente contado.
- Uma posição nova é produto + lote + equipamento/posição cadastrados + kit, comparados exatamente após
  remoção de espaços nas extremidades. Alterar a validade não cria nova posição.
  Não há correção por nova contagem inicial, exclusão ou edição das entradas nesta
  entrega. Recebimentos do patrocinador são entradas distintas, nunca novas contagens iniciais.

### Última localização do produto (Recebimento e Inventário inicial)

Ao escolher o produto em "Registrar recebimento" ou "Inventário inicial", uma nota fixa
abaixo de Equipamento/Posição (`#farmaciaReceiptLastLocation` e
`#farmaciaInitialLastLocation`, `role="status"`) mostra a última localização de
armazenamento ativo daquele produto no estudo e classe carregados, por exemplo
"Última localização deste produto: IPS AF-01 → Gaveta 3.". Sem histórico, informa que
não há localização anterior. A nota depende só do produto: trocar equipamento ou
posição à mão não a altera.

- O cálculo (`farmaciaLastProductLocation`) é feito no cliente sobre `positions` e
  `movements` já carregados, sem RPC nova e sem mudar o ledger. Considera entradas
  (`RECEIPT`, `INITIAL`), transferências integrais (`MOVEMENT`/`transfer`, que movem a
  posição), parciais (`origin: 'transfer'`, entrada própria no destino), chegadas de transporte para armazenamento (`origin: 'transport'`) e
  revalidações (`origin: 'revalidation'`). Retornos do participante (`returned` ou
  `origin: 'return'`) ficam de fora, para não sugerir a gaveta de quarentena.
- Vale o registro com saldo físico; entre eles, o de `registeredAt` (da entrada ou da
  transferência) mais recente, com desempate pela ordem do histórico. Sem nenhum com
  saldo, vale o mais recente.
- Pré-seleção: se a localização tem `locationRef` de equipamento ativo, não excluído e
  com a posição no catálogo, Equipamento e Posição são preenchidos quando estão vazios
  ou quando vieram da pré-seleção do produto anterior. Escolha manual é preservada.
- Equipamento em manutenção/indisponível, excluído, posição fora do catálogo ou registro
  legado sem `locationRef`: nada é pré-selecionado e a nota mostra o rótulo histórico
  com o aviso correspondente.
- O recebimento também mostra o aviso de conservação/situação do equipamento
  (`#farmaciaReceiptStorageStatus`), com a mesma regra do inventário inicial.
- Nota e estado da pré-seleção são limpos ao abrir os formulários e em
  `farmaciaEstoqueReset()`. Os valores são atribuídos sem disparar eventos, então abrir
  o modal não o marca como alterado.

## Base do ciclo de vida do patrocinador

Produtos novos exigem `supplySource`: `sponsor` (fornecido pelo patrocinador) ou
`site` (próprio do IPS). O estoque comum não aceita produtos do patrocinador.
Registros anteriores sem origem continuam legíveis, sem classificação inferida e
sem habilitar recebimentos/movimentações. Não recriar um produto histórico para
migrar seu saldo: a classificação/migração histórica exige procedimento posterior.

O saldo inicial representa apenas a contagem física. Para produtos do patrocinador,
a parte não bloqueada entra automaticamente como **Aguardando avaliação**. O
recebimento registra data, documento/remessa e item, produto, lote/kit, validade,
quantidade e equipamento/posição; sua quantidade também aguarda avaliação.
Vencidos não ficam disponíveis. A referência documental deve identificar o item
da remessa: mesma referência + produto + lote + kit não pode ser recebida duas vezes.
Kits individuais permanecem únicos no estudo/classe, inclusive entre tipos de entrada.

No estoque do estudo, o recebimento é só de produto do patrocinador. O estoque
**Geral (Farmácia)** recebe produtos próprios do IPS (compras), que entram
**disponíveis** (`pending: 0` no registro), como no inventário inicial; as saídas do
Geral continuam pelo ajuste (consumo, perda, recontagem).

Novos recebimentos guardam a **nota fiscal** em `invoice`: número, remetente e valor
unitário do item (o RM pede o valor por item). O número pode ficar em branco quando
a nota não veio com a carga; com número, remetente e valor (≥ 0, até duas casas)
são obrigatórios. O remetente é digitado ou escolhido entre os já usados no Cadastro
de Medicamentos (`getFarmaciaRemetentesNotas`) e nos recebimentos carregados.
Recebimentos anteriores não têm a chave e continuam legíveis.

A nota pode ser **informada depois ou corrigida** pelo detalhe da entrada recebida
(`registrarNotaRecebimentoFarmacia`, nível `operate`): grava um registro
`RECEIPT_INVOICE` (prefixo `FNF-`) com o recebimento, a nota completa (número,
remetente e valor obrigatórios) e o motivo. O recebimento original não muda; o registro
mais recente de cada recebimento passa a valer na entrada e na lista de notas fiscais,
e aparece no histórico como "Nota fiscal informada". Nota igual à atual é recusada.
O mesmo vale para uma entrada de **inventário inicial** ainda não excluída
("Nota fiscal da entrada"), para recebimentos lançados por engano como inventário: a
chave gravada continua `receiptId`, e a entrada só entra na lista de notas fiscais
depois de ter a nota informada (data = data da contagem). Como o inventário pode somar
a nota a unidades que já estavam no centro, a nota do inventário inicial aceita uma
**quantidade na nota** opcional (`invoice.quantity`, positiva e no máximo a contada);
ela substitui a quantidade da entrada na lista de notas, no RM e no e-mail, sem mudar
o estoque. Recebimentos recusam o campo, pois a quantidade recebida já é a da nota.
A nota fica no ledger
do estudo/classe: em estudo cego, o recebimento da classe restrita só é visto por
quem tem a concessão restrita.

### Notas fiscais de medicamentos (Farmácia › Notas fiscais)

A página reúne, por NF + primeira palavra do remetente (`medNfChave_`), os
recebimentos com número de nota de todos os ledgers da Farmácia e as notas antigas
do Cadastro de Medicamentos. O Cadastro virou histórico: corrige registros
existentes, mas `salvarMedicamentoRecebido` recusa criar novos.

- Acesso: só quem tem acesso à Farmácia (estudos ou Geral) lista; registrar
  movimento, anexar PDF, marcar como enviada e preparar o e-mail exigem `operate`
  e entram na trilha de auditoria como módulo Farmácia. Equipamentos continuam no
  Cadastro, com as regras anteriores.
- Estudos cegos: a nota aparece só para quem vê **todos** os itens dela. Um item da
  classe restrita esconde a nota inteira de quem não tem a concessão restrita do
  estudo e a marca como "Acesso restrito" para quem tem. A pasta do Drive dos PDFs
  deve ter acesso compatível; o app não altera permissões do Drive.
- Movimento RM: itens do Cadastro guardam o movimento na própria linha; itens da
  Farmácia, na coluna `Movimento_RM` de `Medicamentos_NF` (o cabeçalho é completado
  na primeira gravação). Um único movimento salvo vale para todos os itens da nota.
- A leitura dos ledgers para a lista não refaz o replay: registros ilegíveis ficam
  fora da lista sem impedir a consulta; o estoque continua validando no replay.

O físico se divide em disponível, aguardando avaliação e bloqueado, sem somar
unidades distintas. Vencimento zera disponível e pendente na consulta e apresenta
todo o físico como bloqueado, preservando os eventos originalmente registrados.

No histórico da entrada, `manage` pode bloquear uma quantidade disponível/pendente
ou liberar uma quantidade pendente/bloqueada. Toda ação exige motivo; liberar e bloquear
exigem também a referência documental, opcional na transferência de local (22/12/2026); liberar é uma declaração explícita do usuário autorizado, baseada nos
documentos do estudo, sem aprovação automática por conservação ou contagem.
Material vencido não pode ser liberado. Não há prescrição, cálculo de dose nem IRT.

A transferência leva o saldo da entrada para outra posição cadastrada; preserva
produto, lote/kit, validade e estudo/classe. Não há transferência entre estudos/classes
e o estoque Geral não usa esta operação.

- **Integral** (quantidade igual ao físico, `from: ''`): a própria entrada muda de local.
- **Parcial** (22/12/2026, quantidade menor, `from` com a situação de onde sai): a origem
  perde a quantidade e nasce outra entrada no destino (`origin: 'transfer'`, ID do registro
  `FMV-`), na mesma situação. É sempre uma linha separada, mesmo que o destino já tenha o
  lote. Herda as datas da origem (entrada e última operação) e, no material retornado, o
  vínculo com o participante e a quarentena (`origin: 'return'`). Vencido sai como bloqueado.
  Kit e última unidade não se dividem; entrada em transporte só depois da chegada.
- A parte levada não tem correção de cadastro: corrigir depois a validade da entrada de
  origem não muda a da parte levada (igual às chegadas de transporte). Corrija antes de dividir.
- A nota fiscal continua na entrada de origem. Na Contabilidade do estudo não há entrada nem saída.
- Uma versão do app anterior a esta recusa o ledger que tiver transferência parcial ou sem documento: corrija
  avançando, sem voltar a implantação.

Equipamentos continuam compartilhados; o catálogo não expõe lotes, saldos ou classes
que ocupam cada equipamento (veja a persiana de projetos no catálogo físico).

As RPCs `registrarRecebimentoFarmacia` (`operate`) e `registrarMovimentacaoFarmacia` (`manage`)
revalidam o nível, configuração, schema e saldo sob lock. Movimentações exigem a revisão atual
da entrada; resposta perdida aceita repetição idêntica do requestId mesmo depois de
outras movimentações, sem duplicar o efeito. O cliente preserva formulário/chave em
falhas e descarta respostas após mudança de estudo/classe ou identidade.

Os eventos ficam na aba do respectivo projeto (ou do estoque comum), com os
tipos `RECEIPT` e `MOVEMENT`, além de `PRODUCT` e `INITIAL`. Cada linha registra
autor autenticado, instante, motivo/referência e payload JSON. Leituras reconstroem
o saldo e validam a sequência sem escrever ou migrar schema. O botão **Histórico**
permite consulta aos perfis autorizados, mantendo as restrições do estudo/classe.
As concessões do WebApp continuam exigindo configuração administrativa antes do uso.

## Painel entre estudos (Farmácia › Painel, 21/12/2026)

Visão gerencial **somente leitura** dos estudos autorizados, do Geral e das sondas. Não cria abas nem colunas,
não envia e-mails e não consulta Agenda ou SoA. A aba **Próximas dispensações** tem leitura própria, que consulta a
Agenda: ver "Previsão de dispensações" em `FARMACIA_CICLO.md`.

- **Servidor:** `getFarmaciaPainel()` (`FarmaciaPainel.gs`) relê o acesso em `Users`, lê todos os ledgers em uma
  chamada (`medNfLerLedgers_`) e usa o mesmo replay do estoque. Recusa quem não tem acesso à Farmácia.
- **Cegamento:** a classe restrita sem concessão não é desserializada nem citada, inclusive no aviso de leitura
  incompleta. Participantes aparecem só pelo código.
- **Leitura parcial:** um ledger inconsistente (ou o catálogo de sondas) marca `incomplete: true`; a tela diz quais
  estoques faltam e não os mostra como zero.
- **Contagem:** lotes / kits (produto + lote + kit) ou registros; quantidades de unidades diferentes nunca são somadas.

| Categoria | Entra quando |
| --- | --- |
| Vencidos com saldo | validade anterior a hoje e saldo físico |
| A vencer | crítico em até 30 dias (inclui hoje); atenção de 31 a 90 |
| Aguardando avaliação | saldo pendente de liberação, não vencido |
| Quarentena / bloqueio | saldo bloqueado, não vencido, inclusive retornos |
| Retornos atrasados | último dia previsto de uso já passou (mesma regra da aba Participantes) ou material emprestado em uso |
| Transportes em aberto | saída sem chegada há mais de 3 dias, ou com excursão |
| Calibração de sondas | só `Em operação`: vencida ou a vencer em até 60 dias; sem validade informada é contada à parte |
| Estoque Geral | disponível no mínimo ou abaixo (exceto `onDemand`) e pedido aberto: atenção de 10 a 15 dias, atrasado depois de 15 |

A tela (`IndexFarmaciaPainel.html`) filtra tudo no cliente. O seletor **Estoque** é o autocomplete padrão de projeto (nome e código, `code` vindo do catálogo; opção vazia = Todos, via `data-ac-permite-vazio="listar"`). **Abrir** guarda um destino, passa pelas consultas normais
do seletor (que autorizam de novo) e só então aplica aba, filtro, busca e classe; qualquer outra navegação descarta o
destino. Prazos em `FARMACIA_PAINEL_LIMITES_`; testes em `tests/farmacia-painel.test.js` e
`tests/e2e/farmacia-painel.test.js`.

## Contagem física e ajustes nos estudos (22/12/2026)

**Estoque › Contagem física** serve a qualquer estoque (estudos, Geral e classe restrita, cada um com a sua lista).
Tela em `IndexFarmaciaContagem.html`; servidor em `FarmaciaContagem.gs`.

- **Folha:** escolhe um local ou todo o estoque e imprime em A4 os itens com saldo, uma linha por situação
  (disponível, aguardando avaliação, quarentena/bloqueado). O saldo do sistema só sai na folha se marcado.
- **Lançamento:** o saldo fica oculto até a pessoa marcar **Mostrar saldo do sistema**. Item em branco é "não contado"
  (a quantidade fica registrada); zero é "não encontrado". Divergência exige justificativa. Registros em transporte ficam de fora.
- **Permissão:** todos consultam e reimprimem; registrar exige `manage`.
- **RPC:** `registrarContagemFarmacia({studyId, restricted, requestId, data, items})`. Numa única escrita grava uma linha
  `STOCK_COUNT` (ID `FCT-`, número `CNT-AAAA-NNN`, `CNT-R-` na classe restrita) e um `ADJUSTMENT` de recontagem por divergência,
  com `countId` e o número em `document`. Limite de 400 itens. Repetir o mesmo `requestId` devolve a contagem existente.
- **Conferência no servidor:** o saldo esperado de cada item precisa ser o atual. Se mudou, nada é gravado e a tela oferece
  **Atualizar saldos e manter a contagem**. A data não pode ser futura nem anterior à última operação do lote.

**Perda / recontagem nos estudos:** `registrarAjusteFarmacia` deixou de ser só do Geral. No estudo aceita `loss` e `recount`,
inclusive do saldo em avaliação (`pending`). `consumption` vale só para material com uso **Consumido no centro** (`materialUse: 'site'`). Recontagem não aumenta retorno de participante (registre outro
retorno) nem kit, salvo para desfazer um ajuste anterior. O Geral mantém as regras de antes. O efeito aparece no ciclo do lote
e na Contabilidade do estudo: consumo na coluna **Consumido no centro**, perda e recontagem em **Ajustes**.

**Voltar a versão do app:** a versão anterior não conhece `STOCK_COUNT` nem ajuste em estudo. Se algum já tiver sido gravado,
ela recusa a leitura daquele estoque. Nesse caso, corrija avançando, sem voltar a implantação.

Testes: `tests/farmacia-contagem.test.js`, `tests/farmacia-ajustes.test.js` e `tests/e2e/farmacia-contagem.test.js`.

## Armazenamento no arquivo principal

Todos os projetos continuam na aba Projetos do arquivo principal. A Farmácia usa
esse mesmo arquivo, sem arquivos externos por estudo ou classe:

- Farmacia_ID_<ID estável em hexadecimal>: produtos, inventários, recebimentos, movimentações e correções de cada projeto;
- Farmacia_Comum_v1: registros do estoque comum da Farmácia;
- Farmacia_Locais_v1: equipamentos, posições, sondas, calibrações e histórico.

Cada registro mantém ID, estudo (Estudo_JSON), classe (Restrito), requestId,
instante, autor e payload JSON. A autorização precede a leitura. O replay filtra
estudo e classe antes de interpretar payloads; vínculos a outro contexto são
recusados. RequestId é idempotente por estudo/classe. O comum usa uma aba independente,
com identidade @IPS_COMMON e guarda própria no servidor, sem classe restrita.
Leituras não criam abas nem cabeçalhos; a primeira escrita válida cria o schema
sob lock, preservando outras abas.

O ID do projeto determina o nome da aba, preservado quando seu nome/código muda.
IDs longos ou com caracteres especiais usam SHA-256 para gerar um nome válido.
FARMACIA_STORAGE_V1 não participa do armazenamento. A instalação começa vazia,
conforme a regra solicitada: sem migração nem leitura de arquivos externos.

A autorização por estudo e classe permanece no servidor. O app executa com a
conta de quem acessa, que precisa do acesso adequado apenas ao arquivo principal.
O compartilhamento direto do arquivo permite ler suas abas, inclusive registros
restritos: o Sheets não oferece sigilo de leitura por aba. Proteção de edição não
substitui segregação de leitura.

## Instalação nova

A seleção de um projeto sem aba retorna estoque vazio. O primeiro salvamento
válido cria sua aba e cabeçalho sob lock. Equipamentos e sondas permanecem no
catálogo físico compartilhado. As rotinas de migração foram removidas porque
não há dados a migrar nesta instalação. Nenhuma aba real é criada por testes.

## Integridade, concorrência e auditoria

O ledger é append-only no principal. Correções e exclusões lógicas preservam o
histórico. Texto livre fica em JSON, evitando fórmulas. Datas são ISO e a exibição
usa português e America/Sao_Paulo. A auditoria detalhada fica no ledger e não é
duplicada em Audit_Log.

## Equipamentos, posições e conservação

O catálogo físico também usa o arquivo principal, sem configuração de arquivo externo.
A aba `Farmacia_Locais_v1` e seus cabeçalhos são criados automaticamente no primeiro
cadastro válido, após autorização e validação sob lock; leituras não criam abas ou
registros. Não é necessário fornecer uma relação prévia de equipamentos.
As colunas são `ID`, `Tipo`, `Request_ID`, `Registrado_em_JSON`, `Autor_JSON` e
`Dados_JSON`; os campos do equipamento, posições, sondas e calibrações ficam no
payload JSON, preservando o histórico e evitando interpretação de texto como fórmula.
Abas existentes com estrutura divergente são recusadas, sem sobrescrever dados.
O catálogo pode ser lido por todos os usuários ativos autenticados do app, mesmo
sem concessão de Farmácia ou projeto. O menu de Farmácia permanece disponível para
eles, com Produtos; Estoque e Notas fiscais aparecem somente para Farmacêutico(a).
Farmácia, Equipamentos e Sondas já estão presentes no HTML inicial, antes do retorno
do perfil; o grupo lateral segue o mesmo comportamento expansível dos demais menus.
Estoque e Produtos começam ocultos. A visibilidade da navegação não autoriza RPCs:
o servidor continua validando usuário e perfil em cada consulta ou alteração.
Entrar no catálogo durante a carga do perfil retoma a consulta com a identidade
validada, descartando respostas vinculadas ao estado anterior.
As alterações no catálogo seguem o perfil geral: `admin` e `user` cadastram e
atualizam, `readonly` apenas consulta. Perfil e ativação são revalidados sob lock.
Essas permissões não concedem produtos, saldos, acesso a estudos ou classe restrita.
O catálogo contém metadados físicos, sem ocupação, estudos, produtos ou tratamentos.
Na aba Equipamentos, a persiana de cada equipamento mostra os projetos com saldo físico
nele (decisão de 03/12/2026: saber o projeto não quebra o cego). Tem o mesmo público do
catálogo e `getFarmaciaProjetosPorEquipamento` devolve só o rótulo do projeto: sem lote,
quantidade, posição nem classe; estoque comum e restrito do estudo viram um único chip, e o
estoque comum aparece como "Geral". A consulta lê todos os ledgers numa chamada em lote, só
ao abrir a primeira persiana; o cliente guarda o resultado enquanto o usuário está na aba.
Estoque ilegível não derruba os demais e a persiana avisa que a lista pode estar incompleta.
O Drive também deve permitir leitura/edição de acordo com esses perfis: o app
executa como usuário e não altera automaticamente o compartilhamento dos arquivos.
`@IPS_LOCATIONS` é reservado internamente e não pode ser cadastrado como estudo.

O equipamento tem código interno/patrimonial exclusivo, tipo, fabricante/modelo,
sala, faixa operacional informada (ou pendente), situação e
de 1 a 100 posições internas. Na criação e edição, Gavetas numeradas permite informar
colunas e gavetas por coluna: 3 × 13 gera posições de 1 a 39; 1 × 5 gera de 1 a 5.
O objeto opcional `layout: {columns, drawersPerColumn}` guarda as dimensões para
representação futura, sem inferir a disposição física de registros antigos. O total
deve corresponder às posições (até 100). Posições personalizadas mantém a entrada
de uma por linha. A edição acrescenta posições, preservando os nomes exatos
de todas as posições existentes. Renomear ou excluir posições continua bloqueado
no servidor para preservar os vínculos históricos de estoque. A edição usa revisão
concorrente e registro de histórico. Situação pode mudar entre ativo, manutenção
e indisponível, com motivo e revisão concorrente, sem sobrescrever o histórico.
O formulário de equipamentos não solicita referência documental nem versão/data
da faixa. Esses campos foram removidos do cadastro e dos novos dados persistidos.
Os modais de editar equipamento e sonda usam campos e ações no padrão do app,
com Alterar situação / Atualizar calibração no rodapé, Cancelar e Salvar alterações.
A faixa informada não
comprova qualificação ou medição; referências de conservação dos produtos e
certificados de calibração das sondas continuam com suas regras próprias.

O armário IPS AF-01 e os modelos phcbi MPR-721R-PA, MPR-722R-PA e SF-L6111W-PA
informados pelo usuário servem de referência de preenchimento. Nenhum código de
patrimônio, posição, faixa ou equipamento real foi criado. O modelo não determina
automaticamente a faixa aprovada. Não preencher uma faixa presumida de ambiente,
refrigerado ou congelado.

Produtos novos exigem `storage` no servidor: min/max em °C (ambos numéricos ou
ambos null), instruções, fonte e versão/data. Sem faixa, as instruções são obrigatórias
e a comparação permanece pendente. Produtos históricos sem esse objeto continuam
legíveis e seus replays são preservados, sem migração silenciosa.

Novos inventários exigem `locationRef: {unitId, position}` válido no catálogo. O
rótulo `location` é derivado no servidor. Localizações históricas livres permanecem
intactas, sem inferir vínculos. Igualdade exata do rótulo também impede recontagem
equivalente entre registro livre e estruturado; equivalências não documentadas
precisam de revisão humana, nunca de novo inventário para ajustar o saldo.

O servidor sinaliza faixa incompatível, faixa pendente, vínculo histórico e equipamento
indisponível. O cliente antecipa os avisos na seleção. Uma faixa do equipamento só é
compatível se estiver integralmente dentro da faixa do produto. Isso não representa
medição nem verifica condições adicionais (luz, umidade etc.). Material sem faixa
de temperatura (bolsa de transporte, coletor) em equipamento ativo não gera aviso,
mesmo em armário sem faixa (decisão de 18/12/2026); medicamento sem faixa continua
com faixa pendente. Esses avisos não
alteram físico, disponível ou bloqueado e não realizam liberação/quarentena clínica.

## Estoque mínimo (Geral, 18/12/2026)

Produtos do estoque Geral têm o campo opcional **Estoque mínimo** (na unidade do produto; fração só
em mL e g), no cadastro e na edição. Vazio ou zero limpa o valor (`minimumStock: null`); omitido na
edição, preserva. Quando o disponível somado dos lotes chega ao mínimo ou fica abaixo, o Estoque mostra
"Abaixo do mínimo" no produto e o Relatório de consumo pinta a linha de vermelho. Estudos não aceitam
mínimo (o servidor e o replay recusam). A Farmácia digita os mínimos da planilha antiga: não há importação.

**Reposição: aquisição sob demanda** (18/12/2026, pedido da Farmácia na revisão dos mínimos). O campo
**Reposição** ao lado do mínimo escolhe entre "Por estoque mínimo" e "Aquisição sob demanda"
(`onDemand: true`): produtos comprados conforme o estudo ou o participante (alopurinol, carboplatina,
pemetrexede…) ou mantidos com 1 unidade reposta só ao usar ou vencer (hialuronidase, Cavilon). Sob
demanda não tem mínimo (o servidor recusa os dois juntos; a tela desativa e limpa o mínimo), nunca mostra
"Abaixo do mínimo" e, no Relatório de consumo, não gera nenhum alerta (sem saldo, cobertura, validade),
não entra em "precisa de atenção" e não tem sugestão de compra; a coluna Mínimo mostra "Sob demanda".
Pedidos de compra continuam possíveis. Exclusivo do Geral, como o mínimo; omitido na edição, preserva.

## Características do produto

Cadastro, edição e visualização incluem forma farmacêutica (`dosageForm`, até 80), dosagem/concentração
(`strength`, até 120) e via de administração (`route`, até 80). São textos opcionais,
preenchidos conforme rótulo/documento autorizado; não representam dose administrada
ao participante nem revelam características ocultas pelo cegamento. Não há preenchimento
automático de registros anteriores. Apresentação/embalagem continua separada.

Os novos campos aparecem nas tabelas, busca, seleção de produto para inventário e
recebimento e no histórico do lote. Entram na distinção entre cadastros para permitir,
por exemplo, o mesmo nome/embalagem com concentrações diferentes, mantendo o ID como
vínculo estável. Edição documentada preserva valores omitidos; um texto vazio explícito
limpa o campo. O ledger mantém os valores anteriores, revisão, autoria e idempotência.

O modal de cadastro separa identificação/apresentação, controle do estoque e conservação.
Medicamento exige faixa de temperatura ou instruções de conservação. Material (bolsa,
coletor) pode ficar sem as duas, também na edição.
Edição e visualização usam cabeçalho, campos e ações do padrão do app, com rodapé acessível
durante a rolagem. Lotes, kits e validade permanecem nos fluxos de inventário/recebimento.

## Sondas e calibração

Cada sonda é cadastrada individualmente no equipamento, com ID estável, número
interno, número de série, fabricante/modelo e ponto de instalação opcional. Número
interno e série são exclusivos no catálogo inteiro, ignorando maiúsculas/minúsculas.
O IPS informou duas sondas por equipamento: cadastre ambas, sem inventar identidades.
Não há limite fixo de duas, para permitir outros arranjos físicos. Identificador simples
de sensor de registro anterior não é convertido em sonda automaticamente.

A sonda tem operação **Em operação** ou **Fora de operação** (`calibration.operation`).
Sonda fora de operação aparece como **Fora de operação** e não entra nos cartões
"Calibrações em dia" e "a revisar". Registros antigos sem `operation` e com situação
`out_of_service` (o antigo "Fora de uso") são lidos como fora de operação; com
`operation` presente, a calibração só aceita pendente/não informada ou calibrada.
Para declarar calibrada, o servidor exige data realizada não futura, validade
documentada igual ou posterior e o nº do certificado de calibração. Não há prazo padrão.

O arquivo do certificado (PDF, JPG ou PNG, até 10 MB, opcional) é enviado por
`enviarCertificadoCalibracaoFarmacia` antes da gravação, fora do lock, para a pasta da
propriedade do script `FARMACIA_CALIBRACAO_PASTA_ID` (ID ou link), com o nome
`<equipamento> - <sonda> - Certificado <nº> - <data>`. A calibração guarda só
`certificateFile` (`id` e `name`); o envio exige o mesmo perfil de escrita, e quem
envia precisa de acesso de edição à pasta. Uma nova tentativa do mesmo arquivo na
mesma tela reaproveita o envio anterior. Ao atualizar sem arquivo novo, o anexo
anterior só é mantido se o nº do certificado não mudou.
Após a validade civil em America/Sao_Paulo, a consulta exibe **Vencida**, sem escrever
no arquivo. Datas opcionais em registros pendentes também são validadas.

A calibração pode ser atualizada com revisão do registro, referência e observação;
o valor anterior permanece no ledger. Cadastro, situação e calibração usam o mesmo
document lock, a autorização do perfil geral (`admin` e `user`; `readonly` só consulta, independentemente do nível de Farmácia) e requestId persistido para idempotência.
Cada linha inclui autor e instante. Arquivo é append-only pela aplicação, sem garantir
imutabilidade contra edição direta. Não há importação de leituras,
integração com sondas, alarmes automáticos ou bloqueio de estoque por calibração.

RPCs adicionais: `cadastrarLocalFarmacia`, `atualizarSituacaoLocalFarmacia`,
`cadastrarSondaFarmacia` e `atualizarCalibracaoSondaFarmacia`. São autorizadas no
servidor; ocultar o formulário não é a proteção de acesso.

As RPCs revalidam autorização e configuração sob document lock. Validam schema,
registros anteriores, referências e duplicidades antes da primeira escrita.
Leituras não criam schema, alteram saldos ou corrigem inconsistências silenciosamente.
Novas gravações são append-only pela aplicação; a permissão de edição direta do
arquivo continua sendo uma fronteira operacional e não há promessa de trilha
criptográfica imutável contra edição externa.

O identificador da operação é persistido junto com os dados: mesmo identificador e
payload devolvem o registro existente; payload diferente é recusado. A interface
preserva o identificador e o formulário após falha, inclusive resposta perdida
depois da gravação. Nova chave também não permite repetir posição ou kit.

## Validação local

`npm.cmd run verify` e `npm.cmd run test:ui`, com simuladores de Users, Projetos,
ScriptProperties, arquivos segregados, locks e RPCs. Rede bloqueada nas fixtures.
Cobertura inclui isolamento, revogação sob lock, vencimento, corrupção, fórmulas,
retentativas após gravação, duplicidade de kits e troca de estudo/classe.

Antes de operação real: configurar e conferir arquivos/ACLs, definir permissões
nominais e política de cegamento e validar um inventário físico de um estudo com a
equipe. Publicação exige solicitação explícita e o fluxo de PUBLICACAO_SEGURA.md.

## Consulta geral de produtos

Usuários ativos da equipe (incluindo somente leitura) podem consultar Produtos
de todos os projetos e do estoque comum, sem concessão de estoque. A RPC
getFarmaciaProdutos autoriza no servidor e retorna apenas identidade e campos
gerais do catálogo: apresentação, categoria, unidade, códigos gerais do produto,
forma farmacêutica, concentração, via, conservação e origem do fornecimento.
Não retorna autoria, datas de cadastro, lotes, kits, participantes, saldos,
localizações ou movimentações. Somente eventos de produto da classe autorizada
são interpretados, incluindo correções e exclusões lógicas.

A classe restrita continua exigindo concessão específica. Cadastro e edição
continuam exigindo manage por estudo/classe, revalidado sob lock. A tela de
Produtos usa a RPC própria e não consulta estoque; o seletor de Estoque continua
mostrando somente os projetos autorizados. Respostas atrasadas de outra área
não substituem a tela atual.


A consulta de Produtos carrega diretamente o catálogo geral, sem a etapa de autorização
do estoque. Criação, edição e exclusão continuam condicionadas a `manage`, com
revalidação no servidor. A unidade de controle inclui Caixa (`caixa`), com contagem
inteira. O código do produto no estudo foi removido dos formulários e da exibição;
o leitor de eventos antigos continua tolerando esse atributo, sem migração de dados.
Na tabela, o tipo aparece em chip, as características farmacêuticas ficam abaixo
do nome e a origem do fornecimento acompanha a apresentação.

## Regras de integridade das gravações

- **Replay antes de gravar:** toda linha nova do ledger é validada pelo mesmo replay das consultas antes do `setValues`; se o replay a recusar, nada é gravado.
- **Identificador da operação:** precisa ter 12 a 100 caracteres `A-Za-z0-9_-` e **não pode ser numérico** (o Sheets converteria o texto em número e o ledger ficaria ilegível). O cliente usa UUID.
- **Destinação de material vencido:** se a destinação for lançada depois da validade (dia do registro, apurado no ledger), usa o saldo apresentado como bloqueado, mesmo com data até a validade. Datas posteriores à validade seguem a regra anterior.
- **Bloqueio de material vencido:** recebe mensagem própria ("já está integralmente bloqueado"); a liberação continua proibida.
- **Retorno e transporte para armazenamento:** o equipamento de destino precisa estar ativo (a tela já só o oferece).
- **Transporte para armazenamento:** origem e destino são derivados do cadastro; o formulário não os solicita.
