/**
 * Quem pode corrigir o texto de uma mensagem enviada, e até quando.
 *
 * Uma regra só para a tela (que esconde o gesto) e para a rota (que recusa):
 * duas cópias divergem, e o atendente vê um "Editar" que o servidor nega.
 *
 * O WhatsApp aceita a edição de qualquer mensagem que saiu do PRÓPRIO número,
 * em qualquer aparelho ligado a ele. Por isso a mensagem digitada no celular da
 * empresa também se edita aqui. O que esta régua acrescenta é de equipe: o texto
 * assinado por um colega é dele, e só ele ou o gestor o corrige.
 */
export const JANELA_EDICAO_MS = 15 * 60 * 1000;

const STATUS_ENTREGUES_AO_CANAL = ["sent", "delivered", "read"];
/** Saíram pelo número da empresa sem o nome de um atendente em cima. */
const SEM_AUTOR_DA_EQUIPE = ["external_device", "ai", "automation"];

export interface MensagemEditavel {
  direction: string;
  type: string;
  status: string;
  sent_via: string;
  sent_by_user_id?: string | null;
  external_id?: string | null;
  revoked_at?: string | null;
  sent_at: string;
  body?: string | null;
}

/** A mensagem, por si, é um texto nosso que o canal já recebeu e não foi apagado. */
export function textoEnviadoEditavel(m: MensagemEditavel): boolean {
  return (
    m.direction === "outbound" &&
    m.type === "text" &&
    Boolean(m.body) &&
    Boolean(m.external_id) &&
    !m.revoked_at &&
    STATUS_ENTREGUES_AO_CANAL.includes(m.status) &&
    (ehDePessoaDoCrm(m) || SEM_AUTOR_DA_EQUIPE.includes(m.sent_via))
  );
}

export function dentroDaJanelaDeEdicao(m: Pick<MensagemEditavel, "sent_at">, agora: number): boolean {
  return agora - new Date(m.sent_at).getTime() <= JANELA_EDICAO_MS;
}

/** Digitada no CRM por esta pessoa: a única que a sessão dela altera direto no banco. */
export function ehPropria(
  m: Pick<MensagemEditavel, "sent_via" | "sent_by_user_id">,
  userId: string,
): boolean {
  return ehDePessoaDoCrm(m) && m.sent_by_user_id === userId;
}

/** Pressupõe papel de atendente ou acima e a conversa ao alcance: quem confere é a rota. */
export function podeEditarTextoDe(
  m: Pick<MensagemEditavel, "sent_via" | "sent_by_user_id">,
  quem: { userId: string; gestor: boolean },
): boolean {
  if (ehDePessoaDoCrm(m)) return ehPropria(m, quem.userId) || quem.gestor;
  return SEM_AUTOR_DA_EQUIPE.includes(m.sent_via);
}

function ehDePessoaDoCrm(m: Pick<MensagemEditavel, "sent_via">): boolean {
  return m.sent_via === "user" || m.sent_via === "crm";
}
