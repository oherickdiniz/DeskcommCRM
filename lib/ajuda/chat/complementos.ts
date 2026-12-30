/**
 * O que as pessoas perguntam e nenhum guia de `curso/licoes` ensina. Cada texto
 * foi conferido na tela que ele cita; mudou a tela, muda aqui. Se o assunto
 * ganhar guia próprio, apague-o daqui.
 */
export const COMPLEMENTOS: ReadonlyArray<{
  titulo: string;
  tela: string;
  nomeDaTela: string;
  texto: string;
}> = [
  {
    titulo: "Começar uma conversa com quem ainda não é contato",
    tela: "/app/inbox",
    nomeDaTela: "Inbox",
    texto:
      '1. Abra a Inbox. No computador, clique no ícone de balão ao lado da busca, chamado "Iniciar conversa". No celular, toque em "Nova conversa", embaixo.\n' +
      '2. Em "Para quem", digite o telefone com DDD. Se a pessoa já for contato, dá para digitar o nome.\n' +
      "3. Se for um número novo, preencha o nome (opcional). O contato é cadastrado sozinho.\n" +
      '4. Escreva a primeira mensagem, se quiser, e clique em "Criar conversa".\n' +
      "5. Se a empresa tiver mais de um número, escolha por qual número a mensagem sai.\n" +
      "A conversa abre no nome de quem criou, e a IA não assume esse atendimento.",
  },
  {
    titulo: "Corrigir uma mensagem que já foi enviada",
    tela: "/app/inbox",
    nomeDaTela: "Inbox",
    texto:
      "1. Abra a conversa na Inbox e ache a mensagem.\n" +
      '2. Abra o menu da mensagem e clique em "Editar mensagem".\n' +
      "3. Corrija o texto e salve. A correção aparece também no WhatsApp do cliente.\n" +
      "Só vale para texto, até 15 minutos depois do envio. O atendente corrige as próprias mensagens e as que saíram pelo celular da empresa, pela IA ou por automação. A mensagem de um colega, só o próprio colega ou o dono corrige.",
  },
  {
    titulo: "Esqueci a minha senha",
    tela: "/app/settings/security",
    nomeDaTela: "Segurança",
    texto:
      'Na tela de entrada, clique em "Esqueci minha senha" e digite o seu e-mail. Chega uma mensagem com o link para criar outra senha. Olhe também a caixa de spam.\n' +
      "Se nada chegar, o envio de e-mails do sistema pode não estar configurado: avise o administrador do sistema.",
  },
];
