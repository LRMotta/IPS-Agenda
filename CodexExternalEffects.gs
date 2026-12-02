// Adaptadores para efeitos externos. Regras e testes devem depender deste objeto,
// nunca chamar os servicos Google diretamente.
var CodexExternalEffects_ = (function() {
  'use strict';

  function sendEmail(message) {
    return MailApp.sendEmail(message);
  }

  // Mensagem num espaco do Google Chat por webhook de entrada. Resposta fora de 2xx vira erro.
  function postChat(url, mensagem) {
    var resposta = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json; charset=UTF-8',
      payload: JSON.stringify(mensagem),
      muteHttpExceptions: true
    });
    var codigo = resposta.getResponseCode();
    if (codigo < 200 || codigo >= 300) throw new Error('Google Chat respondeu HTTP ' + codigo + '.');
    return codigo;
  }

  return Object.freeze({
    sendEmail: sendEmail,
    postChat: postChat,
    replyCourierReminder: function(message, body, options) {
      return message.replyAll(body, options || {});
    },
    // Resposta a todos numa conversa do Gmail (cancelamento de transporte confirmado).
    replyAll: function(message, body, options) {
      return message.replyAll(body, options || {});
    }
  });
})();
