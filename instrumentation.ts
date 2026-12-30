import * as Sentry from "@sentry/nextjs";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
    // Sem `await`: a partida do servidor não espera o banco.
    if (process.env.NEXT_PHASE !== "phase-production-build") {
      void import("@/lib/auth/regua-de-exclusao").then((m) => m.espelharReguaDeExclusao());
    }
  }

  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config");
  }
}

export const onRequestError = Sentry.captureRequestError;
