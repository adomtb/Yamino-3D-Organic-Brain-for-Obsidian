import { ThemeId, ThemePalette } from "./types";

export const THEMES: Record<ThemeId, ThemePalette> = {
  "yami-neon": {
    id: "yami-neon",
    name: "Yami Neon",
    description: "Noir profond, neurones violet/cyan électrique, impulsions blanc-bleu.",
    background: 0x05050a,
    backgroundCss: "#05050a",
    lobeColors: [
      0x9b5cff, // electric violet
      0x22e3ff, // neon cyan
      0x6b7cff, // indigo glow
      0xd946ef, // vivid orchid
      0x38bdf8, // ice sky
      0x818cf8, // periwinkle
      0x2dd4bf, // cyber teal
      0xc084fc, // soft amethyst
    ],
    defaultNodeColor: 0x8b5cf6,
    linkBaseColor: 0x3b2f6e,
    linkHighlightColor: 0x7dd3fc,
    impulseColor: 0xd8f3ff,
    cascadeColor: 0x67e8f9,
    birthColor: 0xffffff,
    shellColor: 0x6d5cff,
    accentCss: "#7c5cff",
    ambientGlowCss: "rgba(124, 92, 255, 0.22)",
  },
  bioluminescent: {
    id: "bioluminescent",
    name: "Bioluminescent",
    description: "Bleu abyssal, filaments turquoise et vert émeraude organique.",
    background: 0x02090f,
    backgroundCss: "#02090f",
    lobeColors: [
      0x14f1d9, // abyssal turquoise
      0x10b981, // organic emerald
      0x06b6d4, // deep cyan
      0x34d399, // seafoam glow
      0x38bdf8, // pelagic blue
      0x2dd4bf, // biolum teal
      0x4ade80, // phosphor green
      0x67e8f9, // pale aqua
    ],
    defaultNodeColor: 0x14f1d9,
    linkBaseColor: 0x0f4956,
    linkHighlightColor: 0x5eead4,
    impulseColor: 0xccfbf1,
    cascadeColor: 0x34d399,
    birthColor: 0xe6fffb,
    shellColor: 0x14b8a6,
    accentCss: "#14f1d9",
    ambientGlowCss: "rgba(20, 241, 217, 0.2)",
  },
  "sakura-cortex": {
    id: "sakura-cortex",
    name: "Sakura Cortex",
    description: "Noir encre, neurones rose pâle / magenta et impulsions dorées.",
    background: 0x090509,
    backgroundCss: "#090509",
    lobeColors: [
      0xf9a8d4, // sakura petal
      0xec4899, // deep magenta
      0xfda4af, // rose mist
      0xe879f9, // plum blossom
      0xfbbf24, // gold pollen
      0xf472b6, // bright sakura
      0xfecdd3, // pale blush
      0xc026d3, // dark fuchsia
    ],
    defaultNodeColor: 0xf472b6,
    linkBaseColor: 0x56233d,
    linkHighlightColor: 0xfde68a,
    impulseColor: 0xffe8a3,
    cascadeColor: 0xfbbf24,
    birthColor: 0xfff5d6,
    shellColor: 0xdb2777,
    accentCss: "#f472b6",
    ambientGlowCss: "rgba(244, 114, 182, 0.22)",
  },
  "minimalist-gold": {
    id: "minimalist-gold",
    name: "Minimalist White/Gold",
    description: "Style épuré lumineux blanc ivoire et or sur fond sombre.",
    background: 0x070709,
    backgroundCss: "#070709",
    lobeColors: [
      0xf5f5f4, // warm white
      0xf5c86b, // soft gold
      0xe7e5e4, // ivory
      0xd9a441, // antique gold
      0xfef3c7, // champagne
      0xd6d3d1, // silver ash
      0xfbbf24, // luminous amber
      0xffffff, // pure light
    ],
    defaultNodeColor: 0xf5f5f4,
    linkBaseColor: 0x453d2e,
    linkHighlightColor: 0xfde68a,
    impulseColor: 0xfffbeb,
    cascadeColor: 0xf5c86b,
    birthColor: 0xffffff,
    shellColor: 0xd4af37,
    accentCss: "#f5c86b",
    ambientGlowCss: "rgba(245, 200, 107, 0.2)",
  },
};

export function getTheme(id: ThemeId): ThemePalette {
  return THEMES[id] ?? THEMES["yami-neon"];
}

export function getLobeColorHex(theme: ThemePalette, groupIndex: number): number {
  if (theme.lobeColors.length === 0) return theme.defaultNodeColor;
  return theme.lobeColors[Math.abs(groupIndex) % theme.lobeColors.length];
}
