# Guia (AWB) da OCASA no passo AWB

Código: `TransporteGuiaOcasa.gs` (leitura, conferência, busca e gravação), `TransporteEnvio.gs` (quando a guia falta e guias
trocadas) e `IndexTransporteCentralEnvio.html` (tela). Só OCASA; as outras couriers seguem com a AWB informada à mão.

## Fluxo

1. A pessoa gera a guia no site da OCASA: Templates, protocolo, Abrir, data e "Gerar pedido". No fluxo do IPS,
   a coleta é solicitada pelo e-mail do passo Enviar (decisão do usuário em 07/12/2026); a tela não diz que a guia já pede a
   coleta. O site também tem Reagendar (muda a data da retirada) e Lista de AWB (baixa o PDF de novo). Textos conferidos no site em 07/12/2026.
2. A OCASA manda um e-mail automático (`OCASAdigital@ocasa.com`) com o PDF. Ao entrar no passo, o app procura esse e-mail no
   Gmail **de quem está preparando** (últimos 30 dias, pelo código do estudo). Não depende do monitor de 15 minutos. A busca se
   repete em "Procurar de novo" e quando a pessoa volta da aba da OCASA.
3. A tela mostra a conferência item a item. "Usar esta guia e continuar" confere de novo no servidor, guarda o PDF na pasta
   dos documentos (`Guia_OCASA_<AWB>.pdf`), grava a AWB da guia e segue para o Gerar.
4. Sem o e-mail: anexar o PDF original (até 10 MB). Sem o PDF: digitar o número; se a guia não está no e-mail, só segue
   com "Continuar sem conferir a guia" (`guiaConferida: nao`). O botão abre uma confirmação que diz o que se perde (conferência
   e guia no rascunho e no peticionamento) e lembra que o e-mail da OCASA pode levar alguns minutos; não bloqueia, para o
   caso de falha da OCASA. Abaixo do campo, o mesmo lembrete pede para esperar e conferir de novo.
5. Guia que faltou (seguiu sem conferir, ou o PDF não foi guardado no Drive): o Gerar e o peticionamento procuram de novo
   a guia da AWB no e-mail de quem executa (`transporteGuiaRecuperar_`). Achada e conferida, ela é guardada, vai no rascunho
   da OCASA ou no e-mail de peticionamento, e os campos da guia (`guiaConferida` sim/parcial, `guiaArquivoId`) são gravados.
   Guia achada que não confere (estudo, destino ou temperatura) não entra; no peticionamento, o e-mail diz o motivo.
   Falha nessa busca nunca impede o Gerar nem o peticionamento.

## O que bloqueia e o que avisa

| Item | Diferente |
| --- | --- |
| Estudo, destino, temperatura | Bloqueia |
| Data, caixa Sepio, CEP do laboratório | Avisa |
| Campo ilegível ou laboratório fora do cadastro | Avisa |

O destino confere pelo CEP ou por empresa e cidade. O CEP sozinho não bloqueia: há guia com CEP diferente do cadastro para o
mesmo laboratório. A empresa do assunto do e-mail é a da conta, não a do destinatário, e não é usada.

## Regras

- Uma página aberta antes da versão 429 ainda mostra o campo de AWB antigo. O servidor recusa a ida ao Gerar sem a guia
  conferida, sem gravar a AWB, e pede para atualizar a página (F5); só reabrir o envio não basta.
- O Gerar recusa enquanto a guia estiver pendente. A conferência vale para AWB, estudo, temperatura, destino e data
  (`guiaChave`): se a Agenda muda um deles antes dos documentos, o passo AWB volta. AWB antiga (`T1234567`) e envios com
  documentos já gerados não pedem guia.
- A AWB da Agenda prevalece. Guia com outro número: corrigir na Agenda.
- AWB de outro envio (histórico `AWB_Utilizadas`, Agenda ou outro preparo) é recusada.
- AWB trocada: a anterior fica em `guiasTrocadas` e a tela lembra de avisar a OCASA ("Responder a todos" no e-mail da guia) até "Já resolvi". O app
  não cancela nada na OCASA.
- A guia guardada segue no rascunho do pedido de coleta (com a CE), sem precisar ser digitalizada, e no e-mail de
  peticionamento (ver `TRANSPORTE_PETICIONAMENTO.md`). O registro guarda `rascunhoGuia` (`sim`/`nao`); com `nao` (seguiu sem
  conferir ou o Drive falhou), o passo Enviar tem um item em destaque para anexar o PDF da guia.
- O monitor de envio exige 2 anexos na MARKEN e na OCASA (a CE e os documentos assinados e digitalizados) e não conta
  `Guia_OCASA_<AWB>.pdf` nem `Peticao_Fiscalizacao_<AWB>.pdf`, que o app põe no rascunho (`TRANSPORTE_ANEXOS_DO_APP_RE_`).
  Sem isso, CE + guia já completariam o mínimo sem os documentos.

- Reagendamento com a mesma AWB: ninguém muda a data no site. A OCASA a ajusta a partir do e-mail de reagendamento
  (dito pelo usuário em 23/12/2026). A guia com a data antiga só recebe um aviso de que isso é esperado.

## Leitura do PDF

O PDF é um formulário achatado (iText): cada campo é um desenho com texto literal em posição fixa
(`TRANSPORTE_GUIA_POSICOES_`, conferida em quatro guias de dezembro de 2026). A leitura é feita em JavaScript, sem conversão
no Drive nem serviço externo. Se a OCASA mudar o modelo, a guia do e-mail aparece como não lida (confere só pelo assunto) e o PDF
anexado é recusado; ajuste as posições. Guia impressa e digitalizada não tem texto e não pode ser lida.

## Testes

`tests/transporte-guia-ocasa.test.js`, `tests/e2e/transporte-guia-ocasa.test.js` e o PDF sintético de
`tests/helpers/guia-ocasa-pdf.js`. Não coloque guias reais no repositório. Tempo no Apps Script: `[CODEX_PERF]`
`buscarGuiaOcasaTransporteEnvio` e `usarGuiaOcasaTransporteEnvio`.
