"use client";

import React, { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { getHubModeMedia } from "@/components/Hub/hubMedia";

export interface HubVideoBackdropProps {
  activeSlug: string | null;
}

/**
 * @example
 * <HubVideoBackdrop activeSlug={hoveredMode} />
 */
export function HubVideoBackdrop({ activeSlug }: HubVideoBackdropProps) {
  const reduceMotion = useReducedMotion();
  const [failedSlugs, setFailedSlugs] = useState<Record<string, boolean>>({});

  const shouldShowVideo = Boolean(
    activeSlug && !reduceMotion && !failedSlugs[activeSlug]
  );
  const media = activeSlug ? getHubModeMedia(activeSlug) : null;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden hidden md:block"
    >
      <AnimatePresence mode="wait">
        {shouldShowVideo && activeSlug && media && (
          <motion.div
            key={activeSlug}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45, ease: "easeOut" }}
            className="absolute inset-0"
          >
            <video
              src={media.videoUrl}
              autoPlay
              muted
              loop
              playsInline
              onError={() =>
                setFailedSlugs((prev) => ({ ...prev, [activeSlug]: true }))
              }
              className="w-full h-full object-cover scale-105 opacity-45"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-ds-canvas/85 via-ds-canvas/70 to-ds-canvas/95" />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
