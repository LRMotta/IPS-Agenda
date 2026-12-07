# Regulatório (ético)

Ficha ética do estudo, prazo dos relatórios parciais, cartas numeradas (Protocolo IPS/Reg.) e emendas.
Código: `Regulatorio.gs`, `IndexRegulatorio*.html` e a janela `modalRegulatorio` em `IndexContentAfterStock.html`.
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

A ficha usa o ID do Cadastro de Projetos. O CAAE identifica o estudo fora do app; os apelidos ligam as grafias
das planilhas ao projeto. Uma grafia que serve a dois estudos não vincula nenhum.

## Regras

- **1º relatório:** data-base + 6 ou 12 meses. A base é escolhida em cada ficha: aprovação (estudos com
  histórico) ou submissão ao CEP-UCS (estudos novos). Não há data de corte no código.
- **Demais relatórios:** último envio + periodicidade. Relatório final enviado encerra a cobrança.
- **Para fazer:** relatórios vencidos ou a até 45 dias, relatórios em preparo, emendas com próximo passo e cartas
  sem envio. Estudo sem ficha completa não tem prazo calculado, e a tela avisa quantos são.
- **Números do relatório:** sempre editáveis. Partem do último relatório enviado, já com erratas. Óbitos e eventos
  adversos graves começam em branco. A contagem do cadastro aparece ao lado só para conferência: o app não cobre
  o histórico anterior a 2026, e somar os dois contaria em dobro. Divergências geram aviso, não bloqueio.
- **Depois do envio:** números travados. A errata guarda de/para, motivo, autor e data; o documento enviado não
  muda, e o valor corrigido é a base do próximo.
- **Cartas:** sequência por ano, sem repetir. Com nenhuma carta no app, o primeiro número é obrigatório e continua a
  planilha. Carta cancelada mantém o número ocupado. Cancelar a carta de um relatório não enviado devolve o rascunho.
- **Emendas:** a submissão exige treinamento registrado. Centro participante: vigente desde a submissão. Coordenador
  ou unicêntrico: vigente com a aprovação. O papel é copiado da ficha ao criar a emenda. Prazos em dias úteis, com os
  feriados do app: 40 para o parecer (10 + 30), 10 para responder a pendência e 10 para a nova análise.

## Documento

O relatório parcial segue o texto do modelo do Regulatório e é baixado em PDF. Nada é salvo no Drive: o arquivo é
refeito a partir dos dados gravados. O documento assinado continua na Rede UCS, que o Apps Script não acessa.

## Importação

Colar as linhas copiadas do Excel, simular, vincular nomes não reconhecidos e importar. A simulação não grava. A
importação refaz a simulação dentro do lock e só inclui linhas novas; o que diverge do app nunca é alterado.

- **Cartas:** No., Ano, Data, De, Para, Projeto, Assunto, ProDoc, OBS. Entram com a data da carta como envio.
  Números repetidos na planilha ficam de fora até a correção.
- **CAAE:** Apelido, CAAE. Preenche só fichas sem CAAE. As fichas criadas ficam sem data-base e periodicidade, que
  são decisão do Regulatório.

As datas dos últimos relatórios não são importadas: registrar em "Relatório já enviado", no estudo.

## Fora desta etapa

Atas FG-170, aviso de novo TCLE na Agenda, demais modelos de carta, notificações e EAG detalhados, envio à
Plataforma Brasil, senhas e assinatura eletrônica.
