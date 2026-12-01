export interface HubModeMedia {
  videoUrl: string;
  cardImageUrl: string;
  cardGradientClass: string;
  glowClass: string;
}

export const HUB_MODE_MEDIA: Record<string, HubModeMedia> = {
  "big-five": {
    videoUrl: "/hub/videos/big-five.mp4",
    cardImageUrl: "/hub/cards/big-five.png",
    cardGradientClass: "from-emerald-500/20 via-ds-surface to-ds-surface",
    glowClass: "group-hover:border-emerald-400/50"
  },
  icons: {
    videoUrl: "/hub/videos/icons.mp4",
    cardImageUrl: "/hub/cards/icons.png",
    cardGradientClass: "from-amber-400/20 via-ds-surface to-ds-surface",
    glowClass: "group-hover:border-amber-400/50"
  },
  brasileirao: {
    videoUrl: "/hub/videos/brasileirao.mp4",
    cardImageUrl: "/hub/cards/brasileirao.png",
    cardGradientClass: "from-lime-400/20 via-ds-surface to-ds-surface",
    glowClass: "group-hover:border-lime-400/50"
  },
  "saudi-pro": {
    videoUrl: "/hub/videos/saudi-pro.mp4",
    cardImageUrl: "/hub/cards/saudi-pro.png",
    cardGradientClass: "from-teal-400/20 via-ds-surface to-ds-surface",
    glowClass: "group-hover:border-teal-400/50"
  },
  all: {
    videoUrl: "/hub/videos/all.mp4",
    cardImageUrl: "/hub/cards/all.png",
    cardGradientClass: "from-sky-400/20 via-ds-surface to-ds-surface",
    glowClass: "group-hover:border-sky-400/50"
  }
};

export function getHubModeMedia(slug: string): HubModeMedia {
  return HUB_MODE_MEDIA[slug] ?? HUB_MODE_MEDIA["big-five"];
}
