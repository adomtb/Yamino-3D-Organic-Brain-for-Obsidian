export type ThemeId =
  | "yami-neon"
  | "bioluminescent"
  | "sakura-cortex"
  | "minimalist-gold";

export type ColorGroupingMode = "folder" | "tag";

export interface YaminoSettings {
  theme: ThemeId;
  transparentBackground: boolean;
  colorBy: ColorGroupingMode;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  impulseSpeed: number;
  impulseDensity: number;
  brainShellOpacity: number; // 0 to 100 (percentage)
  autoRotate: boolean;
  autoRotateSpeed: number;
  nodeScale: number;
  linkOpacity: number;
  showOrphans: boolean;
  liveTypingReaction: boolean;
  breathingIntensity: number;
}

export const DEFAULT_SETTINGS: YaminoSettings = {
  theme: "yami-neon",
  transparentBackground: true,
  colorBy: "folder",
  bloomStrength: 0.95,
  bloomRadius: 0.55,
  bloomThreshold: 0.12,
  impulseSpeed: 1.0,
  impulseDensity: 0.65,
  brainShellOpacity: 5,
  autoRotate: true,
  autoRotateSpeed: 0.35,
  nodeScale: 1.0,
  linkOpacity: 0.28,
  showOrphans: true,
  liveTypingReaction: true,
  breathingIntensity: 1.0,
};

export interface NeuronNode {
  id: string; // vault file path
  title: string; // basename without .md
  folder: string; // top-level folder or "Racine"
  tags: string[];
  group: string; // resolved lobe/color group key
  groupIndex: number;
  degree: number; // number of connected synapses
  createdAt: number; // timestamp (ms) from frontmatter or ctime
  x: number;
  y: number;
  z: number;
  radius: number;
  phase: number; // organic breathing phase offset
}

export interface SynapseLink {
  id: string;
  sourceIndex: number;
  targetIndex: number;
  sourceId: string;
  targetId: string;
  weight: number;
  /** Quadratic Bézier control point for organic curved filament */
  cx: number;
  cy: number;
  cz: number;
}

export interface VaultBrainGraph {
  nodes: NeuronNode[];
  links: SynapseLink[];
  nodeIndexById: Map<string, number>;
  adjacency: Map<number, number[]>; // nodeIndex -> neighbor nodeIndices
  linkIndicesByNode: Map<number, number[]>; // nodeIndex -> incident linkIndices
  groups: string[]; // ordered list of lobe groups
  minCreatedAt: number;
  maxCreatedAt: number;
}

export interface ThemePalette {
  id: ThemeId;
  name: string;
  description: string;
  background: number;
  backgroundCss: string;
  lobeColors: number[];
  defaultNodeColor: number;
  linkBaseColor: number;
  linkHighlightColor: number;
  impulseColor: number;
  cascadeColor: number;
  birthColor: number;
  shellColor: number;
  accentCss: string;
  ambientGlowCss: string;
}
