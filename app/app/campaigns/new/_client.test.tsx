// app/app/campaigns/new/_client.test.tsx
/**
 * O AVISO DO TETO NA PRÉVIA (#2402, #2404).
 *
 * `buscarCandidatos` devolve `truncado` quando o recorte bate o teto de 20.000
 * linhas de negócio; a tela é o ÚNICO lugar onde esse recibo vira informação
 * para o operador. Sem este teste o campo viaja do banco até aqui sem ninguém
 * conferir a última ponta — e a prévia volta a cortar calada.
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PACING_DEFAULTS } from "@/lib/agent-engine/pacing/defaults";

import { NovaCampanha } from "./_client";

const router = vi.hoisted(() => ({ push: vi.fn() }));
const criarCampanha = vi.hoisted(() => ({ mutateAsync: vi.fn() }));
const canais = vi.hoisted(() => ({ data: [] as Array<{ id: string; display_name?: string | null }> }));

const previa = vi.hoisted(() => ({
  isPending: false,
  reset: vi.fn(),
  mutate: vi.fn(),
  data: {
    total: 20_001,
    elegiveis: 500,
    excluidos: 0,
    motivos: {} as Record<string, number>,
    truncado: false,
    amostra: [] as Array<{ nome: string | null; motivo: string | null }>,
    legenda: {} as Record<string, string>,
  },
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: router.push, replace: vi.fn() }) }));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (chave: string) => chave }));
const prepararEAgendar = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/campanhas/useCampanhas", () => ({
  prepararEAgendar,
  useCriarCampanha: () => ({ mutateAsync: criarCampanha.mutateAsync, isPending: false }),
  usePreviaDaAudiencia: () => previa,
  // Número por QR: o formulário mostra o campo de texto, que é o caso deste teste.
  useModelosDaCampanha: () => ({ data: { modo: "text", modelos: [] }, isLoading: false }),
}));
// Os padrões da organização e a importação dos números colados falam com o React Query.
const padroes = vi.hoisted(() => ({ data: undefined as unknown }));
vi.mock("@/hooks/campanhas/useConfiguracao", () => ({ useConfiguracaoDeCampanhas: () => padroes }));
const importar = vi.hoisted(() => ({ enviarLote: vi.fn(), aoTerminar: vi.fn() }));
vi.mock("@/hooks/contacts/useImportContacts", () => ({ useImportContacts: () => importar }));
vi.mock("@/hooks/channels/useChannelSessions", () => ({
  useChannelSessions: () => ({ data: canais.data, isLoading: false }),
  channelLabel: (c: { display_name?: string | null }) => c.display_name ?? "Número sem nome",
}));
// As regras do número, que a previsão de duração lê.
const regras = vi.hoisted(() => ({ data: undefined as unknown, isError: false }));
vi.mock("@/hooks/channels/usePacingKnobs", () => ({ usePacingKnobs: () => regras }));
vi.mock("@/hooks/campanhas/useDestinoDaCampanha", () => ({
  useFunis: () => ({ data: [], isLoading: false }),
  useEtapas: () => ({ data: [], isLoading: false }),
  useAgentesPublicados: () => ({ data: [], isLoading: false }),
}));
// #5649: a tela monta o diálogo de importação de planilha, que fala com o
// React Query. Aqui ele é fronteira, como os outros filhos da tela — o que esta
// suíte mede é a prévia e o canal, não a importação (tem suíte própria).
vi.mock("@/components/contacts/ImportContactsDialog", () => ({
  ImportContactsDialog: () => null,
}));

const vocabulario = vi.hoisted(() => ({
  data: ["vip", "cliente ouro", "são paulo"] as string[],
  // Só a busca completa (`?busca=`) enxerga esta: a leitura sem busca corta em 200.
  completa: ["antiga"] as string[],
  isError: false,
}));

vi.mock("@/hooks/contacts/useContactTagVocabulary", () => ({
  useContactTagVocabulary: (_orgId: string | null, busca = "") => {
    const procurada = busca.trim().toLowerCase();
    if (procurada === "") return { data: vocabulario.data, isError: false };
    return {
      data: [...vocabulario.data, ...vocabulario.completa].filter((tag) =>
        tag.toLowerCase().includes(procurada),
      ),
      isError: false,
    };
  },
}));

function informarEtiqueta(rotulo: string, valor: string) {
  const campo = screen.getByLabelText(rotulo);
  fireEvent.change(campo, { target: { value: valor } });
  fireEvent.keyDown(campo, { key: "Enter" });
}

const AVISO = /bateu o teto de 20\.000 negócios desta prévia/;

describe("prévia da nova campanha: o aviso do teto de 20.000", () => {
  beforeEach(() => {
    previa.data.truncado = false;
    previa.isPending = false;
  });

  it("recorte truncado: o operador VÊ o aviso na prévia", () => {
    previa.data.truncado = true;
    render(<NovaCampanha />);
    expect(screen.getByText(AVISO)).toBeInTheDocument();
  });

  it("recorte inteiro: nenhum aviso — o campo não vira ruído", () => {
    render(<NovaCampanha />);
    expect(screen.queryByText(AVISO)).not.toBeInTheDocument();
  });
});

/**
 * Doc 305 (A): a opção "E-mail" segue o módulo `campanha_por_email`, desligado
 * de fábrica. A página lê a chave e a entrega em `emailLigado`; sem ela a tela
 * é a de antes, só WhatsApp. A recusa do servidor é medida em
 * `lib/campanhas/conteudo-do-canal.test.ts`.
 */
describe("nova campanha: a opção E-mail segue o módulo campanha_por_email", () => {
  it("desligado (o padrão): não há escolha de canal nem campo de assunto", () => {
    render(<NovaCampanha />);
    expect(screen.queryByRole("radio", { name: "E-mail" })).not.toBeInTheDocument();
    expect(screen.queryByText("Por onde a campanha fala")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Assunto do e-mail")).not.toBeInTheDocument();
    // O número continua onde sempre esteve.
    expect(screen.getByLabelText("Enviar pelo número")).toBeInTheDocument();
  });

  it("ligado: a opção aparece, e escolhê-la troca o número pelo assunto", () => {
    render(<NovaCampanha emailLigado />);
    const radio = screen.getByRole("radio", { name: "E-mail" });
    expect(radio).not.toBeChecked();
    expect(screen.queryByLabelText("Assunto do e-mail")).not.toBeInTheDocument();

    fireEvent.click(radio);
    expect(screen.getByLabelText("Assunto do e-mail")).toBeInTheDocument();
    expect(screen.queryByLabelText("Enviar pelo número")).not.toBeInTheDocument();
  });
});

/**
 * #6378: quando a rota recusa a criação (ex.: 409 "Este canal não envia
 * campanhas."), a recusa JÁ aparece na tela pelo onError do hook — o que não
 * pode acontecer é a promessa rejeitada escapar do `void salvar()` como
 * rejeição não tratada (o navegador registra um `pageerror`).
 */
describe("a recusa da rota ao salvar não escapa como rejeição não tratada", () => {
  beforeEach(() => {
    router.push.mockClear();
    criarCampanha.mutateAsync.mockReset();
  });

  it("salvar com a rota recusando: não navega e o console fica limpo", async () => {
    canais.data = [{ id: "num-1", display_name: "Número 1" }];
    criarCampanha.mutateAsync.mockRejectedValue(new Error("Este canal não envia campanhas."));
    render(<NovaCampanha />);

    fireEvent.change(screen.getByLabelText("Nome da campanha"), { target: { value: "Campanha recusada" } });
    fireEvent.change(screen.getByLabelText("Enviar pelo número"), { target: { value: "num-1" } });
    fireEvent.change(screen.getByLabelText("Texto da mensagem"), { target: { value: "Olá!" } });
    informarEtiqueta("Com alguma destas etiquetas", "etiqueta");

    // Com o defeito, o flush da cadeia de promessas aqui solta a rejeição não
    // tratada e derruba esta suíte.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));
    });

    expect(criarCampanha.mutateAsync).toHaveBeenCalledOnce();
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe("daily sending hours", () => {
  beforeEach(() => {
    canais.data = [{ id: "num-1", display_name: "Sales" }];
    criarCampanha.mutateAsync.mockReset().mockResolvedValue({ id: "draft" });
    render(<NovaCampanha emailLigado />);
    fireEvent.change(screen.getByLabelText("Nome da campanha"), { target: { value: "Demo" } });
    fireEvent.change(screen.getByLabelText("Enviar pelo número"), { target: { value: "num-1" } });
    fireEvent.change(screen.getByLabelText("Texto da mensagem"), { target: { value: "Hello" } });
    informarEtiqueta("Com alguma destas etiquetas", "demo");
  });

  it("requires both hours or neither and preserves midnight", async () => {
    const save = screen.getByRole("button", { name: "Salvar rascunho" });
    const start = screen.getByLabelText("Enviar só a partir das (hora)");
    expect(save).toBeEnabled();
    fireEvent.change(start, { target: { value: "0" } });
    expect(save).toBeDisabled();
    expect(start).toHaveAccessibleDescription(/não agenda o início da campanha/);
    fireEvent.change(screen.getByLabelText("Parar de enviar às (hora)"), { target: { value: "24" } });
    await act(async () => { fireEvent.click(save); });
    expect(criarCampanha.mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ janela_inicio_hora: 0, janela_fim_hora: 24 }),
    );
  });

  it("does not submit hidden hours when switching to email", async () => {
    fireEvent.change(screen.getByLabelText("Parar de enviar às (hora)"), { target: { value: "18" } });
    fireEvent.click(screen.getByRole("radio", { name: "E-mail" }));
    fireEvent.change(screen.getByLabelText("Assunto do e-mail"), { target: { value: "Demo" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" })); });
    expect(criarCampanha.mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ janela_inicio_hora: null, janela_fim_hora: null }),
    );
  });
});

/**
 * #6404 — o público por etiqueta escolhe chips do vocabulário da organização em
 * vez de copiar e colar nomes separados por vírgula. O valor SALVO continua a
 * lista de nomes; o texto livre que ainda não existe continua aceito.
 */
describe("público por etiquetas: seletor de chips nas duas pontas (#6404)", () => {
  beforeEach(() => {
    router.push.mockClear();
    criarCampanha.mutateAsync.mockReset().mockResolvedValue({ id: "draft" });
    canais.data = [{ id: "num-1", display_name: "Número 1" }];
  });

  it("os dois campos são seletor com chips e busca, não input livre", () => {
    render(<NovaCampanha />);
    expect(screen.queryByPlaceholderText("separe por vírgula")).not.toBeInTheDocument();
    for (const id of ["com-tags", "sem-tags"]) {
      const campo = screen.getByTestId(`campo-${id}`);
      expect(within(campo).getByPlaceholderText("Digite para buscar etiquetas…")).toBeInTheDocument();
      expect(within(campo).getByTestId("sugestao-sao paulo")).toBeInTheDocument();
    }
  });

  it("escolher chip e digitar etiqueta nova salva a mesma lista separada por vírgula", async () => {
    render(<NovaCampanha />);
    fireEvent.change(screen.getByLabelText("Nome da campanha"), { target: { value: "Onda 6404" } });
    fireEvent.change(screen.getByLabelText("Enviar pelo número"), { target: { value: "num-1" } });
    fireEvent.change(screen.getByLabelText("Texto da mensagem"), { target: { value: "Olá!" } });

    const com = screen.getByTestId("campo-com-tags");
    fireEvent.click(within(com).getByTestId("sugestao-vip"));
    expect(within(com).getByText("vip")).toBeInTheDocument();

    informarEtiqueta("Sem nenhuma destas etiquetas", "Cliente Novo");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));
    });
    expect(criarCampanha.mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        audience_filter: expect.objectContaining({
          com_alguma_tag: ["vip"],
          sem_tags: ["cliente novo"],
        }),
      }),
    );
  });

  it("texto digitado sem Enter conta na prévia e no salvar — não some", async () => {
    render(<NovaCampanha />);
    fireEvent.change(screen.getByLabelText("Nome da campanha"), { target: { value: "Onda 6404" } });
    fireEvent.change(screen.getByLabelText("Enviar pelo número"), { target: { value: "num-1" } });
    fireEvent.change(screen.getByLabelText("Texto da mensagem"), { target: { value: "Olá!" } });

    fireEvent.change(screen.getByLabelText("Com alguma destas etiquetas"), {
      target: { value: "VIP" },
    });
    fireEvent.change(screen.getByLabelText("Sem nenhuma destas etiquetas"), {
      target: { value: "Cliente Novo" },
    });

    // Sem Enter ainda é rascunho: não virou chip.
    expect(screen.queryByRole("button", { name: "Remover etiqueta vip" })).toBeNull();

    previa.mutate.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Ver quantas pessoas" }));
    expect(previa.mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        audience_filter: expect.objectContaining({
          com_alguma_tag: ["vip"],
          sem_tags: ["cliente novo"],
        }),
      }),
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));
    });
    expect(criarCampanha.mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        audience_filter: expect.objectContaining({
          com_alguma_tag: ["vip"],
          sem_tags: ["cliente novo"],
        }),
      }),
    );
  });

  it("nome que não existe vira chip e aparece no aviso da prévia", async () => {
    render(<NovaCampanha />);
    informarEtiqueta("Com alguma destas etiquetas", "fantasma");

    const aviso = await screen.findByTestId("aviso-etiquetas-desconhecidas");
    expect(aviso).toHaveTextContent("Estas etiquetas não existem na organização:");
    expect(aviso).toHaveTextContent("fantasma");
  });

  it("etiqueta fora das 200 da leitura sem busca NÃO aparece no aviso", async () => {
    render(<NovaCampanha />);
    // "antiga" só a busca completa (`?busca=`) devolve; a lista sem busca não a tem.
    informarEtiqueta("Com alguma destas etiquetas", "antiga");

    expect(screen.getByRole("button", { name: "Remover etiqueta antiga" })).toBeInTheDocument();
    expect(screen.queryByTestId("aviso-etiquetas-desconhecidas")).toBeNull();
  });
});

describe("tipo, agenda, padrões e números colados", () => {
  beforeEach(() => {
    padroes.data = undefined;
    canais.data = [{ id: "num-1", display_name: "Número 1" }];
    router.push.mockClear();
    prepararEAgendar.mockReset().mockResolvedValue(true);
    importar.enviarLote.mockReset();
    criarCampanha.mutateAsync.mockReset().mockResolvedValue({ id: "nova" });
  });

  function preencher() {
    fireEvent.change(screen.getByLabelText("Nome da campanha"), { target: { value: "Onda" } });
    fireEvent.change(screen.getByLabelText("Enviar pelo número"), { target: { value: "num-1" } });
    fireEvent.change(screen.getByLabelText("Texto da mensagem"), {
      target: { value: "Oi *{{primeiro_nome}}*" },
    });
    informarEtiqueta("Com alguma destas etiquetas", "vip");
  }

  it("o celular mostra a mensagem com os dados do contato de exemplo", () => {
    render(<NovaCampanha />);
    const celular = screen.getByTestId("previa-no-celular");
    expect(within(celular).getByText("Escreva a mensagem para ver aqui como ela chega.")).toBeInTheDocument();
    preencher();
    expect(within(celular).getByText("Ana").tagName).toBe("STRONG");
  });

  it("escolher um tipo com arquivo pede o arquivo antes de salvar", () => {
    render(<NovaCampanha />);
    preencher();
    const salvar = screen.getByRole("button", { name: "Salvar rascunho" });
    expect(salvar).toBeEnabled();
    fireEvent.change(screen.getByLabelText("Tipo de mensagem"), { target: { value: "image" } });
    expect(salvar).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Tipo de mensagem"), { target: { value: "texto" } });
    expect(salvar).toBeEnabled();
  });

  it("nasce com os padrões da organização e os envia ao salvar", async () => {
    padroes.data = {
      configuracao: { intervalo_segundos: 60, intervalo_max_segundos: 180, pausa_cada_envios: 15, pausa_min_minutos: 15, pausa_max_minutos: 20 },
    };
    render(<NovaCampanha />);
    preencher();
    expect(screen.getByLabelText("Pausar a cada quantas mensagens")).toHaveValue(15);
    fireEvent.change(screen.getByLabelText("Pausa máxima (minutos, opcional)"), { target: { value: "30" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));
    });
    expect(criarCampanha.mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        intervalo_segundos: 60,
        intervalo_max_segundos: 180,
        pausa_cada_envios: 15,
        pausa_min_minutos: 15,
        pausa_max_minutos: 30,
      }),
    );
    expect(prepararEAgendar).not.toHaveBeenCalled();
  });

  it("com data, agenda; com data no passado, não deixa", async () => {
    render(<NovaCampanha />);
    preencher();
    const campo = screen.getByLabelText("Agendar para (opcional)");
    fireEvent.change(campo, { target: { value: "2020-01-01T10:00" } });
    expect(screen.getByRole("button", { name: "Agendar campanha" })).toBeDisabled();
    fireEvent.change(campo, { target: { value: "2099-01-01T10:00" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Agendar campanha" }));
    });
    expect(prepararEAgendar).toHaveBeenCalledWith("nova", new Date("2099-01-01T10:00").toISOString());
    expect(router.push).toHaveBeenCalledWith("/app/campaigns/nova");
  });

  it("a previsão do fim da página acompanha o ritmo que está na tela", () => {
    // Aberto o dia todo, para a conta não depender da hora em que o teste roda.
    regras.data = {
      items: [
        {
          channel_session: { id: "num-1", daily_message_limit: null },
          effective: { ...PACING_DEFAULTS, windowStartHour: 0, windowEndHour: 24 },
          warmup: { age_days: 60 },
        },
      ],
    };
    previa.data.elegiveis = 30;
    render(<NovaCampanha />);
    const quadro = screen.getByTestId("estimativa-do-envio");
    expect(quadro).toHaveTextContent("Escolha o número que vai enviar para ver a previsão.");
    preencher();
    expect(quadro).toHaveTextContent("Para 30 pessoas, começando agora.");
    expect(quadro).toHaveTextContent("cerca de30 minutos");
    fireEvent.change(screen.getByLabelText("Intervalo mínimo entre mensagens (segundos)"), {
      target: { value: "60" },
    });
    fireEvent.change(screen.getByLabelText("Intervalo máximo (segundos, opcional)"), {
      target: { value: "180" },
    });
    expect(quadro).toHaveTextContent("no mínimo30 minutos");
    expect(quadro).toHaveTextContent("no máximo1 h 57 min");
    fireEvent.change(screen.getByLabelText("Intervalo máximo (segundos, opcional)"), {
      target: { value: "10" },
    });
    expect(quadro).toHaveTextContent("Acerte os campos do ritmo para ver a previsão.");
    previa.data.elegiveis = 500;
    regras.data = undefined;
  });

  it("números colados entram pela importação e viram o público da campanha", async () => {
    importar.enviarLote.mockResolvedValue({ imported: 2, skipped_duplicates: 0, entraram_na_lista: 2, errors: [] });
    render(<NovaCampanha />);
    fireEvent.change(screen.getByLabelText("Cole os números"), {
      target: { value: "5511988887777\n21977776666\nMaria" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Adicionar à lista (2)" }));
    });
    const [csv, etiqueta, acrescentar] = importar.enviarLote.mock.calls[0]!;
    expect(csv).toBe("telefone\n+5511988887777\n+5521977776666\n");
    expect(acrescentar).toBe(true);
    expect(screen.getByRole("button", { name: `Remover etiqueta ${etiqueta}` })).toBeInTheDocument();
    // O que não é telefone fica no campo, para a pessoa corrigir.
    expect(screen.getByLabelText("Cole os números")).toHaveValue("Maria");
  });
});
