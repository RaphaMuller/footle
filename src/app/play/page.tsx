import React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PlayArenaBackdrop } from "@/components/Board/PlayArenaBackdrop";
import { ModesHubGrid } from "@/components/Hub/ModesHubGrid";
import { getActiveGameModes } from "@/lib/modes.service";

export const metadata = {
  title: "Footle | Escolha seu Modo de Jogo",
  description:
    "Escolha entre 5 Grandes Ligas, Brasileirão, Liga Saudita, Ícones & Lendas ou Todas as Ligas."
};

export default async function PlayHubPage() {
  const modes = await getActiveGameModes();

  return (
    <>
      <PlayArenaBackdrop />
      <div className="relative z-10 min-h-dvh w-full flex flex-col landing-root">
        <header className="w-full ds-navbar-shell shrink-0 z-30">
          <div className="w-full max-w-5xl mx-auto px-3 sm:px-6 py-3 flex items-center justify-between">
            <Link
              href="/"
              aria-label="Voltar para a página inicial"
              className="inline-flex items-center gap-2 text-sm font-medium text-ds-muted hover:text-ds-ink transition-colors"
            >
              <span className="w-9 h-9 rounded-xl play-hud-icon-btn inline-flex items-center justify-center shrink-0">
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="hidden sm:inline">Início</span>
            </Link>

            <span className="ds-navbar-wordmark font-display text-2xl sm:text-3xl tracking-wider text-ds-ink select-none flex items-center gap-0.5">
              <span>FO</span>
              <span className="text-ds-brand">O</span>
              <span>TLE</span>
            </span>

            <div className="w-9 sm:w-16" aria-hidden="true" />
          </div>
        </header>

        <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-12 flex flex-col gap-8">
          <div className="flex flex-col gap-2 text-center sm:text-left">
            <h1 className="text-3xl md:text-4xl font-extrabold text-ds-ink tracking-tight">
              Escolha seu Desafio
            </h1>
            <p className="text-base text-ds-muted">
              Um jogador secreto por dia em cada arena. Escolha o modo e teste seu conhecimento.
            </p>
          </div>

          <ModesHubGrid modes={modes} />
        </main>
      </div>
    </>
  );
}
