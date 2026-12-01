"use client";

import React, { useState } from "react";
import Link from "next/link";
import { CheckCircle2, Flame, Globe, Play, Shield, Trophy } from "lucide-react";
import { getHubModeMedia } from "@/components/Hub/hubMedia";
import type { GameMode } from "@/lib/schemas";

export type ModeDailyStatus = "idle" | "in_progress" | "won" | "lost";

export interface ModeCardProps {
  mode: GameMode;
  status: ModeDailyStatus;
  attemptsUsed: number;
  onActivate?: (slug: string) => void;
  onDeactivate?: () => void;
}

function renderModeIcon(slug: string) {
  const iconClass = "w-4 h-4 text-ds-brand shrink-0";
  switch (slug) {
    case "big-five":
      return <Trophy className={iconClass} aria-hidden="true" />;
    case "icons":
      return <Flame className={iconClass} aria-hidden="true" />;
    case "all":
      return <Globe className={iconClass} aria-hidden="true" />;
    default:
      return <Shield className={iconClass} aria-hidden="true" />;
  }
}

function renderStatusBadge(status: ModeDailyStatus, attemptsUsed: number) {
  if (status === "won") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-ds-correct/15 text-ds-correct border border-ds-correct/30">
        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
        Vencido ({attemptsUsed}/10)
      </span>
    );
  }
  if (status === "lost") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-ds-danger/15 text-ds-danger border border-ds-danger/30">
        Encerrado
      </span>
    );
  }
  if (status === "in_progress") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-ds-partial/15 text-ds-partial border border-ds-partial/30">
        Em jogo ({attemptsUsed}/10)
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-ds-inset/90 text-ds-muted border border-ds-border">
      Disponível
    </span>
  );
}

/**
 * @example
 * <ModeCard mode={mode} status="idle" attemptsUsed={0} />
 */
export function ModeCard({
  mode,
  status,
  attemptsUsed,
  onActivate,
  onDeactivate
}: ModeCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const media = getHubModeMedia(mode.slug);
  const ctaLabel =
    status === "won" || status === "lost"
      ? "Ver Resultado"
      : status === "in_progress"
        ? "Continuar"
        : "Jogar Agora";

  return (
    <article
      onMouseEnter={() => onActivate?.(mode.slug)}
      onFocus={() => onActivate?.(mode.slug)}
      onMouseLeave={() => onDeactivate?.()}
      className={`group relative rounded-2xl border border-ds-border bg-gradient-to-br ${media.cardGradientClass} ${media.glowClass} backdrop-blur-md transition-all duration-300 hover:-translate-y-1 hover:shadow-2xl mt-5 sm:mt-7`}
    >
      {!imgFailed && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-7 right-2 sm:-top-9 sm:right-3 w-24 h-28 sm:w-28 sm:h-32 z-20 transition-transform duration-300 group-hover:scale-110 group-hover:-translate-y-1"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={media.cardImageUrl}
            alt=""
            onError={() => setImgFailed(true)}
            style={{
              WebkitMaskImage: "linear-gradient(to bottom, black 68%, transparent 100%)",
              maskImage: "linear-gradient(to bottom, black 68%, transparent 100%)"
            }}
            className="w-full h-full object-contain object-bottom drop-shadow-2xl"
          />
        </div>
      )}

      <div className="relative z-10 flex flex-col justify-between h-full p-5 gap-4">
        <div className="flex flex-col gap-3 pr-20 sm:pr-24">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="w-8 h-8 rounded-lg bg-ds-inset/90 border border-ds-border flex items-center justify-center shrink-0">
              {renderModeIcon(mode.slug)}
            </div>
            {renderStatusBadge(status, attemptsUsed)}
          </div>

          <div className="flex flex-col gap-1">
            <h2 className="text-lg font-extrabold text-ds-ink tracking-tight">
              {mode.name}
            </h2>
            {mode.description && (
              <p className="text-xs sm:text-sm text-ds-muted leading-relaxed line-clamp-2">
                {mode.description}
              </p>
            )}
          </div>
        </div>

        <Link
          href={`/play/${mode.slug}`}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-ds-brand text-ds-brand-ink font-semibold text-sm transition-opacity hover:opacity-90"
        >
          <Play className="w-4 h-4" aria-hidden="true" />
          <span>{ctaLabel}</span>
        </Link>
      </div>
    </article>
  );
}
