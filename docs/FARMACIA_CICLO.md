# Ciclo do medicamento na Farmácia

Implementação local das telas de estoque, ciclo do lote/posição, dispensação,
retorno e adesão, transporte e destinação. O visual mantém o sistema do app:
cabeçalho azul, Roboto, Material Symbols, cartões de situação, tabelas e formulários.
As abas do ciclo ficam no conteúdo da Farmácia; a barra inferior do mockup era
somente navegação da proposta.

## Procedimentos e escopo

Base funcional: PA 103 revisão 02; FG 172 revisão 01; FG 173 revisão 02;
FG 174 revisão 00; procedimento de segurança na prescrição/dispensação enviado
como PA 024 revisão 00; PA 010 revisão 06. A correspondência entre a numeração
PA 024/104 e PA 019/103 foi confirmada pelo usuário. Não foi feita alteração nos
documentos controlados.

Somente medicamentos classificados explicitamente como fornecidos pelo patrocinador,
em um estudo autorizado, usam as novas operações. Materiais do patrocinador também entram
quando o cadastro informa o **uso do material** (`materialUse`): `participant` (entregue
ao participante, não retorna) e `loan` (emprestado ao participante, volta para reuso)
aparecem na guia de dispensação junto dos medicamentos; `site` (consumido no centro) fica
fora do ciclo e sai pelo estoque. O uso é obrigatório em material novo e na primeira
correção de um material antigo; material sem o uso fica fora do ciclo até essa correção.
Para isso não passar despercebido, a aba Dispensações e a guia avisam (⚠) quais materiais
do patrocinador com saldo ficam fora da guia: sem uso definido, ou marcados como consumidos
no centro. Na aba, quem é Responsável pela Farmácia tem o botão "Definir uso", que abre a
correção do produto com o campo em foco e o motivo sugerido. Dentro da guia o aviso só
orienta, porque a correção recarrega o estoque. Em Produtos, o material sem uso tem o selo
"⚠ Defina o uso".
Material não confere a validade contra o último dia previsto de uso, só que não saia
vencido. No retorno de material emprestado, a equipe escolhe o destino: **conferido e
higienizado** (`returnTo: 'stock'`) devolve a quantidade ao disponível da posição de
origem, sem posição segregada, pronta para o próximo empréstimo; **avariado ou
incompleto** segue o retorno de sempre, segregado em quarentena. Só material emprestado
aceita `returnTo`, e material vencido não volta ao estoque. Retornos anteriores não têm a
chave. A aba Retornos do participante mostra **Materiais emprestados em uso**: dispensações
de material emprestado ainda não devolvidas, com participante, visita, quantidade, data e
dias com o participante, a mais antiga primeiro, e o atalho "Registrar devolução", no mesmo
desenho das demais listas de registros (Dispensações, Retornos, Devolução e Transporte). A
adesão não aparece no retorno de material. O estoque comum e produtos sem
classificação mantêm seus contratos anteriores. Nenhum vínculo clínico, cronograma,
origem ou autorização é inferido a partir de nomes ou de saldos.

Permissões de consulta e gestão continuam as existentes: leitura no estudo/classe
autorizados. Dispensação, retorno/adesão e transporte (saída e chegada) exigem `operate`
ou `manage`; destinação final exige `manage`. A permissão do app não substitui delegação,
treinamento ou a documentação exigida pelo estudo.

## Situações e navegação

- Cartões filtram disponível, quarentena/bloqueio, dispensações, retornos,
  materiais vencidos/retornados aguardando destinação e todos os lotes/kits.
- Contagens de lotes/kits usam produto + lote + kit. Um mesmo lote pode aparecer
  em mais de uma situação; essas contagens não se somam.
- Aguardando avaliação permanece separado de quarentena. Não se transforma uma
  conferência operacional pendente em decisão clínica automática.
- Quantidades aparecem na unidade do produto. Não há total agregando unidades diferentes.
- O ciclo consolida saldos, linha do tempo, referências e contabilidade do mesmo
  produto + lote + kit em todas as posições, sem duplicar transferências internas.
  Retornos e chegadas têm registros próprios ligados à origem. O seletor de posição
  identifica a entrada usada em cada nova operação; a localização e a revisão
  continuam específicas dessa entrada. Validades divergentes são indicadas,
  sem escolher automaticamente uma delas.
- **Ciclo do lote** abre com a lista do estoque, sem precisar escolher em um seletor: uma
  linha por produto + lote + kit (a mesma conta do cartão Todos os lotes), agrupada por
  produto (A–Z), com validade, local (ou os locais, quando há mais de um), saldo físico no
  IPS e situação. Lotes com saldo vêm primeiro, pela validade mais próxima; os esgotados
  ficam no fim de cada produto, em tom mais claro. Com mais de uma situação, cada cápsula
  traz a quantidade. A busca (produto, lote, kit, local, validade ou situação) filtra
  enquanto se digita, só no navegador. A linha abre o ciclo pela entrada com saldo que não
  é retorno; **Todos os lotes** volta à lista com a busca mantida. No detalhe, o seletor
  **Posição deste lote** só aparece quando o lote tem mais de uma posição e define a
  localização, o documento e a movimentação mostrados. A lista é só consulta.
- A referência de documento não representa upload, assinatura eletrônica ou substituição
  dos formulários e documentos originais do estudo.

### Busca (17/12/2026)

- Dispensações, Retornos, Transporte e Devolução e destruição têm campo de busca
  e período De/Até acima da tabela. A busca ignora acentos e maiúsculas e exige
  todas as palavras digitadas (`demo c3d1`). As linhas mostram kit, visita,
  prescrição, IRT e trajeto para que esses dados sejam encontrados. Trocar de aba,
  estudo ou classe limpa a busca; abrir e cancelar um formulário na mesma aba a mantém.
- Nos formulários, as listas de participante, lote / kit (itens da guia, memorando e
  saída para transporte) e dispensação de origem/vinculada têm busca própria. Com um
  único resultado, a opção é selecionada (basta digitar o número de kit informado pelo
  IRT); com vários, a escolha atual é mantida se continuar visível. Enter não envia o formulário.
- Cegamento: a busca roda só no navegador, sobre o estoque já carregado do estudo e
  da classe que a pessoa pode abrir. Procura apenas no texto visível das colunas (a
  coluna Ações fica de fora) e nas opções já montadas; não chama o servidor, não
  procura em campos ocultos ou IDs internos e não conta nem sugere registros da outra
  classe. Busca de participante entre estudos não existe; exigiria agregação no
  servidor respeitando cada concessão restrita.

### Participantes (21/12/2026)

A aba **Participantes** (estudos e Geral) mostra a linha do tempo de um participante. É montada
no navegador com o estoque já carregado do estudo e da classe abertos: não há RPC nem leitura
nova, e nada é dito sobre a outra classe.

- Identidade: `participantId`. Na tela, só o código (`participantLabel`) e, no Geral, o estudo.
  Códigos iguais em cadastros diferentes não se misturam; se o texto ainda coincidir, recebe "(cadastro 2)".
- Sem escolha, aparece a lista de participantes com itens, última dispensação e retornos pendentes.
  A linha inteira abre a linha do tempo (o código é o botão, para teclado e leitor de tela);
  **Todos os participantes** ou o **X** do seletor (só com um participante escolhido) volta à lista, sem busca e com o foco no participante que estava aberto.
  Com um só participante, a linha do tempo abre direto. A escolha é mantida ao trocar de aba e
  descartada ao trocar de estudo ou classe.
- Eventos: dispensações, retornos (`dispenseId`) e transportes (`dispenseId` / `departureId`).
  Itens com o mesmo `guideId` formam um evento. Evento cuja dispensação não foi localizada fica
  de fora. A ordem é a data do fato; o registro desempata o mesmo dia.
- O resumo cobre todo o histórico do participante; o período filtra só a linha do tempo. Unidades
  diferentes não se somam. Quantidades e adesão vêm de `farmaciaAccountParticipantRows`, como na
  Contabilidade. No Geral não há cartão de adesão.
- **Retorno pendente**: último dia previsto de uso já passou e nenhum kit utilizado foi devolvido.
  Depois do retorno do kit (mesmo vazio, quantidade 0), a diferença aparece como "Não retornado",
  sem alerta. Material emprestado fica pendente até voltar por completo; material entregue ao
  participante não tem retorno previsto; no Geral a devolução da sobra é opcional.

### Contabilidade do estudo (22/12/2026)

- Na tela, a visão **Por lote / kit** agrupa os lotes por produto (ID do produto). A faixa do produto
  traz os subtotais nas próprias colunas; produtos diferentes nunca se somam e produto sem cadastro
  não recebe subtotal. Zero aparece como "—" (0 para leitores de tela).
- Destaques, sempre pela data de hoje e só com saldo hoje ou no fim do período: vencido em vermelho;
  até 30 dias em âmbar com etiqueta vermelha; de 31 a 90 dias só a etiqueta laranja. Sem saldo hoje
  nem no fim do período: "Esgotado", em cinza. "Em trânsito" e "aguard. avaliação" aparecem sob o
  saldo de hoje quando existem.
- A busca (produto, lote ou kit) e o filtro **Mostrar** (Todos, Com saldo hoje, Vencidos / quarentena)
  rodam só no navegador e somem ao trocar de estudo ou classe. Com filtro, os subtotais somam só os
  lotes visíveis; a planilha e a impressão continuam com todos os lotes e com zeros numéricos.
- Clicar no lote / kit abre o Ciclo do lote na entrada com saldo que não é retorno.
- Na visão **Por participante**, cada linha mostra, quando registrados, "Uso até", prescrição e IRT.
  "Retorno pendente" segue a regra da aba Participantes (`farmaciaParticipantReturnState`), sempre
  pela data de hoje e com todos os retornos já registrados: o que voltou depois do fim do período
  aparece como "Retornado após o período", não como pendente.
- **Mostrar** filtra Todas, Retorno pendente, Em aberto (não retornado, exceto material entregue) e
  Adesão fora da faixa. O código do participante abre a aba Participantes; o lote / kit, o Ciclo do
  lote da entrada dispensada. Trocar de visão recomeça a busca. A impressão não traz esses destaques.

## Operações

### Dispensação

Seleciona participação cadastrada pelo ID estável. A RPC de seleção expõe somente
ID e código do participante no estudo, sem nome, nascimento ou outros dados pessoais.
O vínculo de projeto legado explícito só resolve quando corresponde a um único
projeto do catálogo; cadastro duplicado ou vínculo ambíguo não autoriza dispensação.

Exige quantidade disponível, data, visita/ciclo informado e último dia previsto de uso.
Prescrição/Documento Fonte e o número da transação no IRT/plataforma do estudo são
opcionais (nem todo estudo gera esse número). Quando informada, a mesma transação,
entrada de estoque e participante não podem duplicar uma dispensação; sem ela, não há
essa checagem. Uma transação pode identificar itens distintos sem ser recusada apenas
por isso. O servidor verifica validade para o período, unidade, quantidade e confirmação
da conferência. Baixa físico e disponível. Não prescreve, calcula dose, randomiza nem
acessa IRT/Tasy.

A tela registra uma **guia**: participante, visita, datas e referências uma vez, com
um ou mais medicamentos ("Adicionar medicamento", até 20), cada um com lote/kit e
quantidade. A lista de lotes mostra só os que têm saldo disponível, não vencidos e
que não são retorno, com o saldo no próprio rótulo. `registrarDispensacaoFarmacia()`
valida todos os itens sob o mesmo lock, aplica-os em ordem sobre o estado lido e grava
as linhas numa única escrita: se um item falhar (saldo, revisão, validade), nenhum é
gravado. O mesmo lote/kit não pode aparecer duas vezes na guia. Cada item continua
sendo uma dispensação própria (`requestId` da guia + `-n`), com retorno e transporte
vinculados a ele. Guias com mais de um item recebem `guideId` (o `requestId` da guia),
e o documento impresso de qualquer item traz a guia completa. Repetir a mesma guia
devolve os registros existentes; repeti-la com outros dados ou outro número de itens
falha. `registrarCicloFarmacia()` continua aceitando dispensação de um item, sem `guideId`.

### Retorno e adesão

O retorno aponta uma dispensação do mesmo escopo. Retornos acumulados não podem
exceder a quantidade dispensada; material ainda em transporte não pode retornar.
Exige confirmação da contagem e posição segregada cadastrada. Cria uma posição
`origin: return`, integralmente bloqueada, sem aumentar o saldo disponível da origem.
A liberação de produto retornado é recusada, inclusive pela RPC antiga de movimentação.

Adesão é opcional, para comprimidos/cápsulas controlados por quantidade ou contados em embalagens
(ver "Adesão por embalagem").
Exige confirmação de dose diária fixa e ausência de pausas/alterações no período.
O período começa na data da primeira dose e inclui a última data. Consumo estimado
é dispensado menos retornado acumulado. Resultado = consumo / (dose diária × dias).

**Adesão do período (23/12/2026).** O resultado gravado em cada retorno (`adherenceResult`)
compara um único item com a dose do período inteiro; com dois frascos para o mesmo período,
cada um ficava perto de 50%. As telas, a planilha, os PDFs e a ficha de retorno usam
`farmaciaAdherencePeriods()`, que soma na leitura os consumos do mesmo participante, produto,
dose diária, primeira e última dose. O ledger não é reescrito e registros antigos já saem
corrigidos. Concentrações diferentes são produtos diferentes e não se somam.
- **Parcial:** há item do mesmo produto dispensado no mesmo dia ainda sem avaliação, ou avaliado
  com outra dose ou datas que se sobrepõem. Não conta como fora da faixa. O que voltou inteiro ao
  estoque e os períodos seguidos, sem sobreposição, não deixam a conta parcial.
- A dose informada em cada retorno é a **total do período**, não a parte de cada frasco. Quem
  dividiu a dose entre os frascos verá cerca de 200% e deve conferir os dados.
- Classes de acesso têm ledgers separados: frascos em classes diferentes não se somam.

**Embalagem devolvida vazia (23/12/2026).** Quando o participante usa tudo, o retorno é gravado com
`quantity: 0` e `emptyContainer: true`; zero sem a marca continua recusado. Vale só para medicamento
do estudo contado em comprimido, cápsula, mL ou g (frasco, caixa e kit vazios retornam como 1
unidade), com quantidade ainda em aberto. Permite avaliar a adesão, encerra o retorno pendente
(também no Painel) e não cria posição segregada: a embalagem vazia fica no histórico, com o local
informado, e não entra como item do memorando de destruição. Depois do primeiro registro assim, não
voltar a implantação para uma versão anterior, que recusa o ledger com essa marca.

**Adesão por embalagem (23/12/2026).** Os orais estão cadastrados em frasco ou caixa ("Caixa com 21
comprimidos"). O estoque continua em embalagens; ao avaliar a adesão, o retorno grava em `adherence`:
`packageUnits` (conteúdo de cada embalagem), `leftoverUnits` (sobra **total** da dispensação, somando
retornos anteriores) e `doseUnit` (comprimido ou cápsula). Vale para medicamento do estudo em frasco,
caixa, kit ou unidade.
- Consumo = (dispensado − devolvido fechado ao estoque) × conteúdo − sobra. A sobra não pode passar do
  conteúdo das embalagens devolvidas. Embalagem ainda não devolvida conta como usada, e a tela avisa.
- A tela sugere o conteúdo pela apresentação e o deixa editável; com blisters, cartelas ou frascos no
  texto, o campo fica em branco. O servidor não lê a apresentação: vale o que foi gravado no retorno.
- A soma do período, a ficha de retorno e a Contabilidade usam o mesmo `farmaciaAdherencePeriods()`.
- Depois do primeiro registro assim, não voltar a implantação para uma versão anterior.

Percentuais acima de 100% permanecem visíveis. O período deve ser compatível com
dispensação e retorno; outros esquemas exigem avaliação específica.

### Transporte

Registra operação (armazenamento, preparo/manipulação ou administração), quantidade,
datas/horários, termômetro, referências e temperaturas. A faixa deve corresponder
à conservação documentada no produto; ausência dessa faixa impede o registro.

Transporte para armazenamento exige destino cadastrado. Origem e destino são
derivados pelo servidor. A saída reserva o disponível, sem reduzir o físico. O DTO
expõe `inTransit`; a quantidade reservada não pode ser dispensada. Movimentação
manual e destinação da entrada ficam impedidas enquanto há reserva em trânsito.
Saída de estoque ativo fora da faixa é recusada para avaliação prévia.

Na chegada, a origem perde o físico transportado e uma nova posição é criada no
destino, preservando a quantidade e o kit. Excursão bloqueia a quantidade chegada;
não afeta indiscriminadamente todo o lote. Registra a ocorrência para avaliação
documentada, sem comunicação externa automática.

Transportes para preparo/administração exigem dispensação vinculada e não baixam
novamente estoque já dispensado. Não permitem que a mesma quantidade esteja em dois
transportes abertos. A chegada registra excursão, se presente na saída ou chegada,
sem modificar saldo que já saiu do IPS por dispensação.

### Destinação

Permite devolução ao patrocinador/ORPC ou descarte efetivamente documentado a partir
de saldo bloqueado ou pendente. Exige data, quantidade, motivo, autorização e
referência documental. Vencidos são baixados do bloqueado apurado na consulta,
preservando os eventos e buckets históricos. Não gera MTR, certificado de destruição,
solicitação de coleta ou comprovação de destinação por conta própria.

A seção **Devolução e destruição** registra um **memorando**: destinação, motivo
classificado, data, autorização e referência documental uma vez, com um ou mais
lotes/kits (até 30), cada um com quantidade, saldo de origem (quarentena ou avaliação),
condição (íntegro, parcialmente utilizado, vazio ou misto, este com observação
obrigatória) e observação. Devolução registra transportadora, AWB, volumes/lacres,
registrador de temperatura e destino (opcionais); destruição exige empresa e método, e o
número do certificado/MTR é opcional, porque costuma sair depois. A observação geral só
é exigida quando o motivo é "Outro". `registrarDestinacaoFarmacia()` segue o modelo da
guia de dispensação: valida todos os itens sob o lock, grava numa única escrita, liga os
itens por `memoId` (o `requestId`) e atribui `memoNumber` (`MEM-AAAA-NNN`, ou
`MEM-R-AAAA-NNN` na classe restrita, sequencial por estudo/classe e ano). Cada registro
guarda um retrato do cadastro do estudo (`memoStudy`: protocolo, patrocinador, CRO,
centro e investigador principal, colunas C, J, K, I e F da aba Projetos). O memorando
impresso traz os itens com origem (retornado pelo participante, vencido ou não
dispensado), totais, dados do envio ou da destruição, declaração de conferência,
assinaturas (farmacêutico com CRF, monitor do patrocinador, transportadora ou empresa de
destruição e investigador principal opcional) e a lista de anexos. Destinações antigas,
sem memorando, continuam legíveis e aparecem como registros avulsos.
`registrarCicloFarmacia()` recusa `memoId`.

**Certificado / MTR depois do memorando (22/12/2026):** na lista, o memorando de destruição sem certificado
mostra "Certificado / MTR pendente" e quem tem `manage` usa **Incluir certificado** (número e data do documento).
`registrarCertificadoMemorandoFarmacia({studyId, restricted, requestId, data})` (`FarmaciaMemorando.gs`, tela em
`IndexFarmaciaMemorando.html`) acrescenta um registro `MEMO_COMPLEMENT` (`FMC-`) ligado por `memoId`; as destinações
gravadas, o saldo e a ordem das operações não mudam. Vale o último. Com certificado já informado, a ação vira
**Corrigir certificado** e exige motivo; o valor anterior fica no histórico e no memorando impresso. `previousId`
recusa a gravação se outra pessoa alterou o certificado depois que a tela foi aberta. Não se aplica à devolução ao
patrocinador nem a destinações antigas sem memorando. O arquivo do certificado não é anexado ao app.
Uma versão do app anterior a esta não reconhece `MEMO_COMPLEMENT` e recusa o ledger do estudo que já tiver um:
nesse caso, corrija avançando, sem voltar a implantação.

### Dispensação e retorno no estoque Geral (26/11/2026)

Pedido da Farmácia: controlar entrada e saída dos medicamentos comprados pelo IPS
(estoque **Geral (Farmácia)**, `@IPS_COMMON`) sem o formulário manual, para saber o que
comprar. Todo medicamento do Geral pode ser dispensado a qualquer participante de qualquer estudo.

- **Produtos:** os mesmos tipos do ciclo, mas próprios do IPS (`supplySource: 'site'`):
  medicamento, ou material entregue / emprestado ao participante. Material consumido no
  centro continua saindo pelo ajuste de quantidade.
- **Operações:** só dispensação (pela guia) e retorno. Transporte e destinação final são
  recusados no Geral; perdas e vencidos seguem pelo ajuste (`registrarAjusteFarmacia`).
  Permissão: `operate` ou `manage` no Geral, que Farmacêutico(a) Sim já concede (FARMACIA_ACESSO.md).
- **Participante:** `getFarmaciaParticipantes('@IPS_COMMON', false)` exige `operate` no Geral e
  lista os participantes de todos os estudos do catálogo, só com código e estudo
  (`studyId`, `studyLabel`), sem nome nem dados pessoais. A tela pede o estudo e depois o participante.
- **Registro:** a dispensação do Geral grava `participantStudyId` (conferido com o cadastro
  dentro do lock) e `participantStudyLabel` (retrato do nome do estudo). Só ela tem essas chaves:
  o replay recusa dispensação do Geral sem estudo e dispensação de estudo com estudo. Visita e
  último dia previsto de uso são opcionais (`validThrough: ''`); não há IRT.
- **Retorno:** a sobra conferida de qualquer item volta ao disponível da posição de origem
  (`returnTo: 'stock'`); avariada ou fora de uso fica segregada, como nos estudos. Adesão não é exibida.
- **Relatório de consumo** (aba do Geral): calculado no navegador com o estoque já carregado,
  sem gravar nada. Por produto e período (padrão: 90 dias até hoje): disponível agora,
  bloqueado/quarentena, entradas (recebimentos e inventário), dispensado, sobra devolvida ao
  estoque, consumo no centro (ajuste "consumo"), perdas e recontagem, consumo no período
  (dispensado − sobra devolvida + consumo no centro), média mensal (consumo ÷ dias × 30),
  cobertura do disponível em dias (destaque abaixo de 30) e próxima validade.
  **Exportar planilha** baixa CSV com `;` e vírgula decimal; **Imprimir / PDF** abre a versão A4 paisagem.
  Desde 18/12/2026 o Planejamento também traz **Estoque mínimo** (do produto; disponível no mínimo
  ou abaixo deixa a linha vermelha e entra em "precisa de atenção"), **Pedido em aberto** (soma do
  pendente dos pedidos de compra não cancelados) e **Sugestão de compra**, a mesma regra da planilha
  antiga da Farmácia: média / mês × 3 meses × 1,2 − disponível − pedido em aberto, arredondada para
  cima e nunca menor que o que falta para voltar ao mínimo. Horizonte e margem são fixos
  (`FARMACIA_ORDER_HORIZON_MONTHS`, `FARMACIA_ORDER_MARGIN`). **Pedir** abre o novo pedido já
  preenchido com o produto e a quantidade sugerida (só com Operação). Produto de **aquisição sob
  demanda** mostra "Sob demanda" no Mínimo, sem alerta, destaque ou sugestão (ver FARMACIA_ESTOQUE.md).
- **Pedidos de compra** (aba do Geral, 18/12/2026; `FarmaciaCompras.gs`, `IndexFarmaciaCompras.html`):
  produto, quantidade, data do pedido, **Nº do Movimento RM** (obrigatório; até 9 dígitos, gravado com
  zeros à esquerda desde 18/12/2026 — antes era "nº da OC" em texto livre, aceito no replay e exibido
  com zeros quando é só número), protocolos e observação opcionais.
  Não há edição: cancela-se (com motivo) e registra-se de novo. O mesmo movimento não pode ficar aberto duas
  vezes para o mesmo produto. **Registrar recebimento** no Geral lista os pedidos abertos do produto
  (já marcado quando há um só); a quantidade recebida abate o pendente. Situação calculada:
  Pendente, Parcial, Recebido, Recebido a mais (conferir) ou Cancelado; aberto há 10 a 15 dias
  mostra atenção e há mais de 15, atrasado (regras da planilha). O histórico do lote mostra o movimento.
  Registros `PURCHASE_ORDER` e `PURCHASE_ORDER_CANCEL` (prefixo `FPC-`) no ledger do Geral;
  o replay recusa pedido de produto inexistente ou do patrocinador, recebimento ligado a pedido
  cancelado, inexistente ou de outro produto e cancelamento de pedido recebido por completo.
  Produto com pedido não pode ser excluído. Permissão: Operação.

### Protocolo e ficha de preparo (21/12/2026)

Substituem o cabeçalho da planilha de dispensação de cada projeto. Servidor em
`FarmaciaPreparo.gs`; aba e importação em `IndexFarmaciaPreparo.html`; ficha A4 em
`IndexFarmaciaDocumentos.html`. O papel assinado no binder continua sendo o documento fonte.

- **Protocolo de preparo** (aba Preparo do estudo; o Geral não tem): Manual de Farmácia, vias e
  esquema, worksheet, etiqueta, IRT, LOGs, cegamento e de 1 a 20 linhas de instrução
  (medicamento/via), com dupla checagem e insumos padrão. Todo leitor do estudo consulta;
  só `manage` grava. Independe de o produto estar marcado com `Exige preparo`.
- **Versões**: cada gravação acrescenta um registro `PREP_PROTOCOL` (`FPP-`) completo ao
  ledger do estudo; a versão é a ordem do registro. Da segunda em diante o motivo é
  obrigatório; revisão obsoleta e gravação sem mudança são recusadas. O protocolo vem em
  `prepProtocol` de `getFarmaciaEstoque`, sem outra leitura.
- **Classes**: a consulta comum e a restrita têm protocolos separados, porque a leitura
  comum não abre registros restritos.
- **Importar da planilha**: células coladas (TSV), CSV ou JSON, interpretados no navegador.
  Não abre planilhas do Drive. A prévia é o próprio formulário: âmbar indica campo vazio
  ou mantido da versão atual, e o conteúdo não reconhecido é listado. Só grava após a caixa
  de conferência. Linhas abaixo da documentação (dispensações) são contadas, nunca exibidas.
- **Ficha de preparo** (Dispensações e Participantes): com uma linha abre direto; com várias,
  pede a escolha. Reúne os medicamentos da mesma guia, sem materiais. Identifica o
  participante só pelo código; o braço aparece como campo em branco e só se habilitado.
  Conferência, horários, BUD, doses, insumos, rótulos, status e assinaturas ficam em branco
  para caneta e não são digitados no app.
  Campo preenchido com N/A (ou NA, N.A.) aparece como "Não aplicável"; vazio, como "Não informado".
  Na ficha e nos cards da aba, os campos N/A da linha de instrução saem juntos em uma única nota;
  na aba, três ou mais ficam recolhidos ("9 campos não aplicáveis"). Na aba, os vazios de cada
  seção saem juntos em "Não informado: …".
  Na aba, a via aparece em chip e o armazenamento ganha chip quando o texto indica refrigeração,
  congelado ou temperatura ambiente (vale a primeira condição citada; é só destaque visual).
  "Exige dupla checagem" fica junto do nome, em laranja: é exigência, não conferência feita.
  Referência, versão e vigência do manual aparecem na barra da versão do protocolo. A partir de 1440 px, cards com até 6 campos preenchidos
  ficam em duas colunas, na ordem do protocolo. Sistema IRT, ações e descrição dos LOGs aparecem
  só em Contatos e IRT; o resumo de baixo mostra LOGs exigidos e cegamento.
- **Siglas de temperatura**: em Tempo de equilíbrio, Armazenamento e Estabilidade / BUD, `REF` e
  `T.A.`/`TA` (maiúsculas) aparecem como "Refrigeração" e "Temperatura ambiente" na aba e na
  ficha (`farmaciaPrepTempText`). As versões gravadas no ledger não são reescritas; a edição e a
  importação já abrem com o texto completo, que é gravado na próxima revisão.
- **Sem ficha**: com worksheet do patrocinador o app só mostra a referência; sem protocolo
  cadastrado, orienta o cadastro.
- Uma versão do app anterior a esta não reconhece `PREP_PROTOCOL` e recusa o ledger do
  estudo que já tiver um protocolo. Considere isso antes de voltar a implantação.

Testes: `tests/farmacia-preparo.test.js` e `tests/e2e/farmacia-preparo.test.js`.

### Contatos e IRT (21/12/2026)

Bloco no topo da aba Preparo do estudo (o Geral não tem). Servidor em `FarmaciaContatos.gs`;
tela em `IndexFarmaciaPreparo.html`. Não há cadastro novo.

- **Monitores**: `getFarmaciaContatosEstudo(studyId, restricted)` lê a aba `Monitores` só depois
  de validar estudo e classe. Devolve nome, e-mail, telefone e Blinded/Unblinded do contato
  neste estudo; não informa os outros estudos da pessoa. **Unblinded é informação de
  contato**, igual à de Cadastros › Monitores, e nunca concede acesso. A partir de 1000 px, dois
  cards por linha; e-mail e telefone são links quando o formato permite.
- **IWRS/IRT**: `irtSystem`, `irtActions` e `logDescription` do protocolo de preparo já
  carregado, da mesma classe.
- **Vínculo**: `ID_Projeto_1..4` decide. Sem ID, vale só o rótulo idêntico ao nome ou código de
  um único projeto. Rótulo ambíguo não vincula: o bloco mostra apenas a quantidade.
- **Colunas** `ID_Projeto_N`: criadas ao final de `Monitores` na primeira gravação, depois da
  última coluna com conteúdo; leituras não alteram a aba. `projetoN` continua gravado, com o
  nome atual do projeto. Vínculo novo ambíguo, inválido ou repetido é recusado; vínculo legado
  inalterado não impede editar os outros dados.
- **Cadastrar monitor**: aparece sem monitores vinculados, para Admin e Usuário, e abre
  Cadastros › Monitores com o projeto escolhido.
- Uma versão anterior do app grava `projetoN` sem atualizar o ID. Considere isso antes de
  voltar a implantação.

Testes: `tests/monitores-id-projeto.test.js` e `tests/e2e/farmacia-contatos.test.js`.

### Previsão de dispensações (23/12/2026)

Compara as próximas dispensações com o saldo utilizável, só nos estudos. É previsão: não reserva lote, não indica
kit, não faz pedido e não envia e-mail. Não depende do SoA. Arquivos: `FarmaciaPrevisao.gs` e
`IndexFarmaciaPrevisao.html`.

- **Regra por medicamento** (aba Preparo): intervalo fixo, fim do uso (dia seguinte ao último dia previsto de uso) ou
  não prever; quantidade habitual e prazo de reposição. Sem regra, o medicamento não entra no cálculo.
- **Quantidade:** a última dispensada ao participante; a habitual vale para quem não tem histórico.
- **Agenda:** a visita mais próxima da data estimada, em até 7 dias, a substitui. A janela encolhe em intervalos
  curtos. Vínculo pelo ID do cadastro; sem ele, pelo código no mesmo estudo. Falha na leitura mantém as datas estimadas e avisa.
- **Saldo:** só o disponível e válido na data prevista. Em avaliação, quarentena, bloqueado e retornado ficam fora.
- **Atraso:** a data passada aparece como "Atrasada, conferir" e continua contando. Depois de um intervalo de atraso
  (mínimo de 30 dias), o participante sai e é listado como "sem dispensação desde".
- **Situação do cadastro:** tratamento encerrado (descontinuado, concluído, óbito, seguimento, falha de triagem) sai.
- **Ajuste, suspensão e inclusão** valem para um participante e um medicamento, até a próxima dispensação registrada.
- **Pedir até** = data da primeira falta menos o prazo de reposição, calculado sobre 90 dias em qualquer período.

Leitura: `getFarmaciaPrevisao(studyId, restricted)`; sem estudo, reúne os autorizados, com o cegamento por classe.
Gravação: `salvarPrevisaoFarmacia` (nível Responsável), registro `DISPENSE_FORECAST` (`FPD-`) no ledger do estudo, com
revisão e `requestId`. **Depois do primeiro registro real, não volte a implantação para uma versão anterior:** ela
recusa o ledger do estudo. Testes: `tests/farmacia-previsao.test.js` e `tests/e2e/farmacia-previsao.test.js`.

### Perda, recontagem e contagem física (22/12/2026)

Nos estudos, a perda e a recontagem são lançadas no detalhe do lote ou pela **Contagem física** da aba Estoque.
Elas contam como operação do lote: as seguintes não podem ter data anterior. Regras em [FARMACIA_ESTOQUE.md](FARMACIA_ESTOQUE.md).

## Persistência, concorrência e segurança

Os eventos usam o mesmo cabeçalho do ledger da Farmácia, com tipo `LIFECYCLE`, prefixo
`FLC-` e `data.action`. São acrescentados sem reescrever registros anteriores.
Leituras não criam planilhas ou colunas. Posições de retorno/chegada são reconstruídas
do histórico, com ID do evento que as criou. Correção/exclusão de inventário com
histórico operacional é impedida.

`registrarCicloFarmacia()` autoriza o escopo sob lock, lê estado fresco, normaliza e
valida tudo antes da primeira escrita. Revisão obsoleta é recusada, exceto no retorno,
que é validado pela dispensação vinculada (mesmo escopo, acumulado e trânsito) e não pela
revisão da entrada de origem, pois não altera o saldo dela. A revisão da origem continua
avançando a cada retorno, para que o histórico gravado permaneça legível. A linha nova é
conferida contra a mesma releitura das consultas antes de ser gravada; se fosse recusada,
nada é gravado. Repetição idêntica
de `requestId` retorna o evento existente mesmo após novas movimentações, sem
duplicação. Reuso do identificador com outros dados falha.

### Lançamento retroativo

As operações seguem a ordem cronológica da entrada: nenhuma pode ter data anterior à
última operação já registrada nela. Retorno e chegada de transporte são a exceção, porque
não reduzem o disponível da origem e costumam ser lançados depois do fato. Eles aceitam a
data real, desde que o motivo seja informado, mesmo anterior à última operação. O registro e o documento de impressão
ficam sinalizados como **Lançamento retroativo**. O critério é apenas a data anterior
à última operação da entrada; um lançamento tardio que não a anteceda não exige motivo.
Retorno ainda não pode anteceder a dispensação, nem a chegada a saída; nada anterior à
entrada do produto é aceito.

O cliente preserva campos e identificador em falha. Navegação, atualização, troca de
estudo/classe e subseção pedem descarte de rascunho quando necessário. Respostas
obsoletas não alteram outro estudo, classe ou formulário. Referências e dados exibidos
usam escape HTML e atributos, sem interpolar entrada em manipuladores JavaScript.

## Validação local

- `tests/farmacia-ciclo.test.js`: saldo, autorização, locks, idempotência, vínculos,
  devoluções cumulativas, adesão, transporte, vencimento, destinação e kits.
- `tests/farmacia-participantes.test.js`: linha do tempo por participante, guia, vínculos,
  situação do retorno, escape de HTML e troca de escopo.
- `tests/e2e/farmacia-cycle.test.js`: DOM real, filtros, abas, formulários, respostas
  obsoletas, preservação de operação, adesão, excursão e desktop/celular.
- `npm run verify` e `npm run test:ui` são os gates de conclusão local.

Todos os testes usam simuladores; não enviam e-mails, alteram prontuários, calendários,
planilhas ou arquivos reais. A entrega local não implica publicação do Apps Script.

## Documentos para impressão

Ações de impressão nas listas, linha do tempo e aba Documentos abrem uma prévia
com botão Imprimir / Salvar em PDF. Há registros de dispensação, retorno/adesão,
transporte (saída e chegada vinculadas), destinação e ficha consolidada do lote/kit.
Todos incluem campos de assinatura manual, nome legível e data. O autor do
lançamento é identificado separadamente da assinatura. Não seguem numeração FG.

A emissão usa exclusivamente a consulta autorizada já carregada, sem RPC, gravação
ou alteração de saldo. Atualize a consulta antes de emitir para incluir operações
recentes. Retornos acumulados e adesão respeitam o ponto do evento no ledger;
saldos da ficha são os da consulta, com localização e validade por posição.

Desde 23/12/2026 a **ficha do lote/kit** traz o Investigador(a) Principal, a faixa de temperatura
do cadastro do produto e uma tabela de movimentações por data da atividade, com entrada, saída e
saldo físico. O saldo vem de `farmaciaAccountWalk()`, o mesmo percurso da Contabilidade; se não
fechar com o saldo atual, a ficha avisa. Movimento interno do lote não muda o saldo. A **ficha de
retorno** traz só o investigador. `getFarmaciaEstoque` devolve `studyInvestigator` pela leitura já
usada no memorando (`farmaciaDestinationMemoStudy_`, agora em `FarmaciaEstoque.gs`): o catálogo de
autorização continua lendo só A:C. No Geral não há investigador.
Catálogo atual é identificado como tal. Não há arquivo imutável das emissões nem
assinatura eletrônica: preserve o PDF ou exemplar assinado. Reimpressões podem
refletir atualizações. As versões anteriores de formulários não são alteradas.

O cabeçalho segue a impressão da Agenda: logo, título e dados de emissão lado a
lado, com linha azul. O nome completo de CURRENT_ACCESS.name preenche o nome
legível da primeira assinatura, sem usar primeiro nome, e-mail ou autor histórico
como substituto. Sem nome cadastrado, o campo fica em branco. No transporte,
a assinatura de emissão é separada das assinaturas de entrega e recebimento.
Assinatura e data continuam manuais.
