# Yamino (闇脳) — 3D Organic Brain for Obsidian

**Yamino** (*闇脳 — "Yami's Brain"*) is a minimalist, bioluminescent **3D brain visualization plugin for Obsidian** powered by Three.js and WebGL. It transforms your vault into a living digital brain that grows organically—birthing new neurons and synaptic pathways as you create and connect notes.

![Yamino 3D Organic Brain in Obsidian](assets/Capture%20d%27%C3%A9cran_20261129_160454.png)

---

## Features

- **Organic 3D Brain Volume & Thematic Lobes**
  Notes are deterministically placed inside a sculpted bi-hemispheric brain volume and clustered spatially and by color into cerebral lobes based on their top-level folder or primary tag.
- **Optional Ghost Brain Shell**
  A whisper-subtle Fresnel rim-glow silhouette outlines the two hemispheres without competing with your notes, adjustable from `0%` (completely hidden) to `100%` in real time.
- **Bioluminescent Neurons & Curved Axons**
  Notes render as gently breathing luminous spheres scaled by connection count, linked by smoothly curved organic Bézier filaments with real-time `UnrealBloomPass` post-processing.
- **Synaptic Impulses & Cascade Waves**
  Glowing light pulses continuously travel across your neural network. Hovering or clicking a neuron displays its metadata and triggers a luminous cascade wave across its rank-1 and rank-2 neighbors.
- **Transparent Background Support**
  An alpha-preserving WebGL bloom pipeline lets the 3D brain float directly over your Obsidian theme background (toggleable anytime in settings).
- **Live Growth & Split-Screen Typing Reaction**
  Listens to vault changes (`create`, `delete`, `rename`, `resolved`) to play a neuron birth shockwave whenever a new note appears. In split-screen, typing inside a note pulses its neuron and fires synaptic waves toward linked notes.
- **Timelapse Mode (*Genesis*)**
  Replay the chronological growth of your brain from your very first note to today using frontmatter `created` dates (or file creation timestamps), with play/pause, speed controls (`1x`, `2x`, `5x`), and scrubbing.
- **Camera Fly-To Search & Cinematic Zen Mode**
  Search any neuron to glide the camera straight to it, or toggle Zen mode to hide all UI controls for an unobstructed showcase.
- **60 FPS Performance**
  Built with GPU `InstancedMesh`, batched `BufferGeometry`, custom GLSL shaders, and spatial-grid force layout to stay smooth even on large vaults (1,000+ notes).

---

## Visual Themes

| Theme | Palette |
| :--- | :--- |
| **Yami Neon** | Deep dark base, electric violet & cyan neurons, ice-blue impulses |
| **Bioluminescent** | Abyssal blue, organic turquoise & phosphor emerald filaments |
| **Sakura Cortex** | Ink black, soft sakura pink & magenta neurons, golden impulses |
| **Minimalist White/Gold** | Clean luminous ivory, champagne & warm gold on dark ground |

---

## Installation

### Manual Installation
1. Build the plugin (or grab the release files): `manifest.json`, `main.js`, and `styles.css`.
2. Copy those three files into your vault's plugin directory:
   ```text
   <your-vault>/.obsidian/plugins/yamino/
   ```
3. In Obsidian, go to **Settings → Community plugins → Reload**, then enable **Yamino**.
4. Click the **brain icon** in the left ribbon or run `Open Yamino 3D Brain` from the Command Palette.

### Build from Source
```bash
git clone https://github.com/adomtb/Yamino-3D-Organic-Brain-for-Obsidian.git yamino
cd yamino
npm install
npm run build
```

For live development with automatic rebuilds:
```bash
npm run dev
```

---

## Shortcuts & Controls

Inside the 3D Brain view:

| Control / Key | Action |
| :--- | :--- |
| **Left drag** | Orbit 360° around the brain |
| **Scroll** | Smooth zoom in / out |
| **Right drag** | Pan camera |
| **Hover neuron** | Show note tooltip & trigger rank-1 / rank-2 cascade wave |
| **Click neuron** | Focus camera smoothly & open the note in Obsidian |
| `/` or `Ctrl+K` | Focus neuron search (`Enter` to fly to neuron, `Shift+Enter` to also open it) |
| `Z` | Toggle Cinematic / Zen mode (`Esc` to exit) |
| `R` | Reset camera to full brain view |

---

## Configuration

All settings under **Settings → Yamino** apply live without reloading Obsidian:

- **Visual Theme** & **Transparent Background**
- **Lobe Grouping** (by root folder or primary tag)
- **Ghost Brain Shell Opacity** (`0%` – `100%`)
- **Bloom Intensity**, **Neuron Scale**, **Axon Opacity**, & **Show Orphan Notes**
- **Impulse Speed**, **Impulse Density**, **Organic Breathing**, & **Live Typing Reaction**
- **Auto-Rotation** & **Rotation Speed**

---

## Tech Stack

- **TypeScript** + **Obsidian API**
- **Three.js** (`OrbitControls`, `EffectComposer`, `UnrealBloomPass`, custom GLSL shaders)
- **esbuild**

---

## License

MIT
