# Farmácia: acesso geral, estudos e informações restritas

O acesso tem um modelo único: **Farmacêutico(a) Sim ou Não**, independente dos perfis
`admin`, `user` e `readonly`. A classe restrita (estudos cegos) exige ainda uma
autorização por estudo. Produtos, estoque e ciclo estão descritos em
[FARMACIA_ESTOQUE.md](FARMACIA_ESTOQUE.md) e [FARMACIA_CICLO.md](FARMACIA_CICLO.md).

## Administração

Em **Usuários > Editar > Farmacêutico(a)**:

| Valor | O que concede |
| --- | --- |
| Não | Nenhum estoque. Continuam abertos os catálogos de Produtos (classe padrão), Equipamentos e Sondas, como para toda a equipe |
| Sim | Farmácia completa (`manage`): estoque **Geral (Farmácia)** e classe padrão de todos os estudos do catálogo, inclusive encerrados e os cadastrados depois |

Contas novas começam em Não. Ser Admin não concede acesso farmacêutico. Um usuário
`readonly` pode ser Farmacêutico(a) sem ganhar escrita nos outros módulos. Equipamentos e
Sondas seguem o perfil geral, não esta opção. Apenas Admin altera a concessão; perfil
próprio e carga rápida não a alteram. A auditoria registra autor, instante e valores
anteriores/novos.

## Estoques restritos (blinded)

Com Farmacêutico(a) em Sim, o formulário mostra **Estoques restritos (blinded) liberados**,
fechados por padrão. Marcar somente os estudos em que a pessoa atua sem cegamento, conforme
definição da equipe responsável. Sim nunca abre a classe restrita por si só, nem para Admin.
A opção não executa quebra de cegamento e não substitui a delegação e os procedimentos do
estudo. Mudar para Não apaga também as liberações restritas.

## Níveis internos

As guardas do servidor continuam distinguindo três níveis, verificados em cada operação:

| Nível | Operações |
| --- | --- |
| `read` | Consultar estoque, histórico e documentos |
| `operate` | Também recebimentos, notas fiscais, dispensações, retornos/adesão e transportes |
| `manage` | Também produtos, inventário inicial, liberar/bloquear/transferir, destinação final e correções |

No modelo atual nenhum usuário recebe `read` ou `operate`: a permissão é `manage` ou
`none`. Os níveis são mantidos como defesa em profundidade e não são opções do cadastro.
A tela mostra `manage` como "Responsável pela Farmácia".

## Armazenamento em `Users`

| Coluna | Cabeçalho | Papel |
| --- | --- | --- |
| I | `Acesso à Farmácia` | Derivada na gravação (`manage`/`none`); não é lida para autorizar |
| J | `Estudos da Farmácia (JSON)` | Somente as concessões com `restricted: true` têm efeito |
| K | `Acesso ao estoque comum da Farmácia` | Derivada na gravação, igual a I; não é lida para autorizar |
| L | `Escopo dos estudos da Farmácia` | **Decide o acesso**: `todos` = Sim; qualquer outro conteúdo = Não |

- `codexFarmaciaPermissionsFromRow_` (`WebApp.gs`) é a fonte da regra. Sem `todos` em L não
  há acesso, mesmo com níveis ou estudos do modelo antigo em I, J ou K.
- Cabeçalhos são comparados sem acentos e sem distinguir maiúsculas. L ausente ou com outro
  cabeçalho nega o acesso de todos; J ausente ou com outro cabeçalho nega só os restritos.
- Leituras não criam cabeçalhos nem migram valores. Só salvar o usuário com a opção informada
  prepara I:L, validando E:L antes da primeira escrita. Coluna ocupada com outro cabeçalho ou
  com dados sem cabeçalho bloqueia o salvamento sem sobrescrever o conteúdo.
- O servidor deriva I, J, K e L da opção Sim/Não. Níveis e concessões não restritas enviados
  pelo cliente são ignorados. Payload que omite a opção preserva as quatro colunas.
- J contém somente IDs e flags, sem informações clínicas:
  `[{"studyId":"ID_ESTAVEL","restricted":true}]`, até 200 estudos e 40.000 caracteres. JSON
  inválido, IDs vazios/coringas/duplicados ou flags não booleanas negam a lista inteira.
- O formulário envia os valores originais de J e L. Se outra edição os alterou, o servidor
  exige reabrir o cadastro. O salvamento revalida Admin sob document lock.
- Liberações restritas de estudos removidos são preservadas e revogáveis, mas não concedem
  dados nem podem ser criadas.
- O catálogo lê apenas Projetos A:C, usa ID exato e exclui IDs duplicados. Não faz
  associação por nome, título de aba, código, posição da linha ou aproximação.

## Fronteira do servidor

`getFarmaciaBootstrap` revalida o usuário ativo e sua permissão em cada consulta.
Retorna o nível, os estudos com estoque autorizado e a lista de estudos para a consulta
geral de Produtos, só com identidade e rótulos. Não usa permissões do cliente nem cache
como autoridade. Menu e rota também verificam o acesso. Respostas obsoletas são ignoradas ao reabrir, navegar, trocar estudo,
revalidar o índice ou alterar acesso.

`codexAssertFarmaciaAccess_` é privado e distingue `read`, `operate` e `manage`.
Com ID de estudo, exige Farmacêutico(a) Sim e existência do ID no catálogo atual.
Com terceiro argumento `true`, também exige `restricted: true` para esse estudo em J.
`codexAssertFarmaciaCommonAccess_` é a guarda do estoque Geral, sem classe restrita.
`getFarmaciaEstudo(studyId)` usa a guarda e retorna somente o contexto mínimo
da própria autorização. ID ausente, vazio, coringa ou fora do catálogo é recusado.

Antes do uso real, definir a política de cegamento e configurar os arquivos e suas
permissões conforme FARMACIA_ESTOQUE.md. As concessões ficam na ACL `Users`, como os perfis atuais; esconder
informações na interface não protege conteúdo que possa ser aberto diretamente
em uma planilha compartilhada. Não colocar conteúdo restrito nesse armazenamento
sem resolver suas permissões de acesso direto.

Toda consulta de dados futura deve exigir ID de estudo; conteúdo restrito deve
usar também a autorização adicional. Mutações revalidam nível e autorização sob lock.
A guarda sem estudo serve somente ao índice, não autoriza consulta global de dados.

O **Painel** (`getFarmaciaPainel`) reúne vários estudos em uma resposta: cada par estudo/classe passa por
`medNfPodeVerEscopo_` antes do replay, e a troca de acesso no cliente apaga os dados carregados.

A **previsão de dispensações** (`getFarmaciaPrevisao`) segue a mesma fronteira: só pares estudo/classe concedidos e
participante por código, nunca por nome. Da Agenda saem apenas data e nome da visita. Gravar exige `manage`.

## Validação local

`npm.cmd run verify` e `npm.cmd run test:ui`. Os testes de Farmácia usam Users e RPCs
simulados, rede bloqueada e dados fictícios; o modelo de acesso está em
`tests/farmacia-access.test.js`. Não substituem a validação com a equipe responsável.
