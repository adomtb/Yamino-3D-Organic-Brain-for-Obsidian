import { ItemView, WorkspaceLeaf, TFile, setIcon } from "obsidian";
import type YaminoPlugin from "../main";
import { NeuronNode, VaultBrainGraph } from "../types";
import { getLobeColorHex, getTheme } from "../themes";
import { VaultGraphBuilder } from "../graph/VaultGraphBuilder";
import { BrainSceneEngine } from "../scene/BrainSceneEngine";

export const VIEW_TYPE_YAMINO = "yamino-brain-view";

export class YaminoBrainView extends ItemView {
  private plugin: YaminoPlugin;
  private graphBuilder: VaultGraphBuilder;
  private engine: BrainSceneEngine | null = null;
  private graph: VaultBrainGraph | null = null;

  private rootEl!: HTMLElement;
  private canvasHostEl!: HTMLElement;
  private tooltipEl!: HTMLElement;
  private statsEl!: HTMLElement;
  private legendEl!: HTMLElement;
  private searchInputEl!: HTMLInputElement;
  private searchResultsEl!: HTMLElement;

  // Action buttons
  private autoRotateBtn!: HTMLButtonElement;
  private timelapseBtn!: HTMLButtonElement;
  private zenBtn!: HTMLButtonElement;

  // Timelapse ("Genèse") HUD state
  private timelapseBarEl!: HTMLElement;
  private timelapsePlayBtn!: HTMLButtonElement;
  private timelapseSpeedBtn!: HTMLButtonElement;
  private timelapseSliderEl!: HTMLInputElement;
  private timelapseDateEl!: HTMLElement;
  private timelapseCountEl!: HTMLElement;
  private timelapseActive = false;
  private timelapsePlaying = false;
  private timelapseProgress = 1; // 0..1
  private timelapseSpeed = 1; // 1, 2, 5
  private timelapseIntervalId: number | null = null;

  private zenMode = false;
  private knownNoteIds = new Set<string>();
  private pendingBirthIds = new Set<string>();
  private rebuildTimer: number | null = null;
  private lastTypingPulseTime = 0;

  constructor(leaf: WorkspaceLeaf, plugin: YaminoPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.graphBuilder = new VaultGraphBuilder(this.app);
  }

  public getViewType(): string {
    return VIEW_TYPE_YAMINO;
  }

  public getDisplayText(): string {
    return "Yamino (闇脳)";
  }

  public getIcon(): string {
    return "brain-circuit";
  }

  public async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("yamino-view-content");

    this.rootEl = this.contentEl.createDiv({ cls: "yamino-root" });
    this.applyThemeCssVars();

    this.canvasHostEl = this.rootEl.createDiv({ cls: "yamino-canvas-host" });

    this.buildHud();
    this.buildTooltip();

    this.engine = new BrainSceneEngine(
      this.canvasHostEl,
      this.plugin.settings,
      {
        onNodeHover: (node, clientX, clientY) =>
          this.handleNodeHover(node, clientX, clientY),
        onNodeClick: (node) => {
          void this.handleNodeClick(node);
        },
      }
    );

    this.rebuildGraph(false);
    this.registerVaultAndWorkspaceEvents();
    this.registerKeyboardShortcuts();

    // Highlight currently open markdown note if any
    const activeFile = this.app.workspace.getActiveFile();
    if (activeFile && activeFile.extension === "md") {
      this.engine.setActiveNote(activeFile.path);
    }
  }

  public async onClose(): Promise<void> {
    this.stopTimelapseLoop();
    if (this.rebuildTimer !== null) {
      window.clearTimeout(this.rebuildTimer);
      this.rebuildTimer = null;
    }
    if (this.engine) {
      this.engine.dispose();
      this.engine = null;
    }
    this.contentEl.empty();
  }

  public onSettingsChanged(requiresGraphRebuild: boolean): void {
    this.applyThemeCssVars();
    if (this.engine) {
      this.engine.updateSettings(this.plugin.settings);
    }
    this.syncActionButtons();
    if (requiresGraphRebuild) {
      this.rebuildGraph(false);
    } else {
      this.renderLegend();
    }
  }

  public toggleZenMode(force?: boolean): void {
    this.zenMode = force !== undefined ? force : !this.zenMode;
    this.rootEl.toggleClass("yamino-zen", this.zenMode);
    this.syncActionButtons();
  }

  public toggleTimelapse(force?: boolean): void {
    const next = force !== undefined ? force : !this.timelapseActive;
    this.timelapseActive = next;
    this.timelapseBarEl.toggleClass("is-visible", this.timelapseActive);

    if (this.timelapseActive) {
      // Start at beginning and auto-play for an immediate "Genèse" showcase
      this.timelapseProgress = 0.02;
      this.timelapseSliderEl.value = String(Math.round(this.timelapseProgress * 1000));
      this.applyTimelapseCutoffFromProgress();
      this.setTimelapsePlaying(true);
    } else {
      this.setTimelapsePlaying(false);
      this.engine?.setTimelapseCutoff(null);
      this.updateStatsLabel();
    }
    this.syncActionButtons();
  }

  public focusSearch(): void {
    if (this.zenMode) {
      this.toggleZenMode(false);
    }
    this.searchInputEl.focus();
    this.searchInputEl.select();
  }

  public flyToNote(filePath: string): void {
    this.engine?.flyToNode(filePath);
  }

  private applyThemeCssVars(): void {
    const theme = getTheme(this.plugin.settings.theme);
    this.rootEl.style.setProperty("--yamino-bg", theme.backgroundCss);
    this.rootEl.style.setProperty("--yamino-accent", theme.accentCss);
    this.rootEl.style.setProperty("--yamino-glow", theme.ambientGlowCss);
    this.rootEl.toggleClass(
      "yamino-opaque-bg",
      !this.plugin.settings.transparentBackground
    );
  }

  private buildHud(): void {
    // Top-left: Identity badge + Search bar
    const topLeft = this.rootEl.createDiv({ cls: "yamino-hud yamino-hud-top-left" });

    const brandRow = topLeft.createDiv({ cls: "yamino-brand-row" });
    const titleSpan = brandRow.createSpan({ cls: "yamino-brand-title" });
    titleSpan.createSpan({ cls: "yamino-brand-kanji", text: "闇脳" });
    titleSpan.createSpan({ text: " Yamino" });

    this.statsEl = brandRow.createSpan({ cls: "yamino-stats-pill", text: "…" });

    const searchWrap = topLeft.createDiv({ cls: "yamino-search-wrap" });
    const searchIcon = searchWrap.createSpan({ cls: "yamino-search-icon" });
    setIcon(searchIcon, "search");

    this.searchInputEl = searchWrap.createEl("input", {
      cls: "yamino-search-input",
      type: "text",
      placeholder: "Voler vers un neurone… (/)",
    });

    this.searchResultsEl = topLeft.createDiv({ cls: "yamino-search-results" });

    this.searchInputEl.addEventListener("input", () => this.renderSearchResults());
    this.searchInputEl.addEventListener("focus", () => this.renderSearchResults());
    this.searchInputEl.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        this.searchInputEl.value = "";
        this.searchResultsEl.empty();
        this.searchResultsEl.removeClass("is-open");
        this.searchInputEl.blur();
      } else if (e.key === "Enter") {
        const first = this.getFilteredNodes(this.searchInputEl.value)[0];
        if (first) {
          this.selectSearchResult(first, e.shiftKey);
        }
      }
    });

    this.rootEl.addEventListener("pointerdown", (e) => {
      if (!topLeft.contains(e.target as Node)) {
        this.searchResultsEl.removeClass("is-open");
      }
    });

    // Top-right: Quick Action Bar
    const topRight = this.rootEl.createDiv({ cls: "yamino-hud yamino-hud-top-right" });

    this.autoRotateBtn = this.createIconButton(
      topRight,
      "orbit",
      "Rotation automatique",
      () => {
        const next = !this.plugin.settings.autoRotate;
        this.plugin.settings.autoRotate = next;
        this.engine?.setAutoRotate(next);
        this.syncActionButtons();
        void this.plugin.saveSettingsSilent();
      }
    );

    this.createIconButton(topRight, "crosshair", "Recentrer la caméra", () => {
      this.engine?.resetCamera();
    });

    this.timelapseBtn = this.createIconButton(
      topRight,
      "history",
      "Mode Timelapse (Genèse)",
      () => this.toggleTimelapse()
    );

    this.zenBtn = this.createIconButton(
      topRight,
      "maximize-2",
      "Mode Cinématique / Zen (Z)",
      () => this.toggleZenMode()
    );

    // Subtle floating exit button visible only in Zen mode on corner hover
    const zenExitBtn = this.rootEl.createEl("button", {
      cls: "yamino-zen-exit-btn",
      attr: { "aria-label": "Quitter le mode Zen" },
    });
    setIcon(zenExitBtn, "minimize-2");
    zenExitBtn.createSpan({ text: " Quitter Zen" });
    zenExitBtn.addEventListener("click", () => this.toggleZenMode(false));

    // Bottom-left: Compact Lobe Legend
    this.legendEl = this.rootEl.createDiv({ cls: "yamino-hud yamino-legend" });

    // Bottom-center: Timelapse ("Genèse") Scrubber Bar
    this.timelapseBarEl = this.rootEl.createDiv({
      cls: "yamino-hud yamino-timelapse-bar",
    });

    this.timelapsePlayBtn = this.timelapseBarEl.createEl("button", {
      cls: "yamino-tl-btn",
      attr: { "aria-label": "Lecture / Pause" },
    });
    setIcon(this.timelapsePlayBtn, "play");
    this.timelapsePlayBtn.addEventListener("click", () => {
      if (!this.timelapsePlaying && this.timelapseProgress >= 0.999) {
        this.timelapseProgress = 0;
      }
      this.setTimelapsePlaying(!this.timelapsePlaying);
    });

    this.timelapseSpeedBtn = this.timelapseBarEl.createEl("button", {
      cls: "yamino-tl-speed-btn",
      text: "1x",
      attr: { "aria-label": "Vitesse du timelapse" },
    });
    this.timelapseSpeedBtn.addEventListener("click", () => {
      const speeds = [1, 2, 5];
      const nextIdx = (speeds.indexOf(this.timelapseSpeed) + 1) % speeds.length;
      this.timelapseSpeed = speeds[nextIdx];
      this.timelapseSpeedBtn.setText(`${this.timelapseSpeed}x`);
    });

    const sliderWrap = this.timelapseBarEl.createDiv({ cls: "yamino-tl-slider-wrap" });
    const metaRow = sliderWrap.createDiv({ cls: "yamino-tl-meta" });
    this.timelapseDateEl = metaRow.createSpan({ cls: "yamino-tl-date", text: "Genèse" });
    this.timelapseCountEl = metaRow.createSpan({ cls: "yamino-tl-count", text: "" });

    this.timelapseSliderEl = sliderWrap.createEl("input", {
      cls: "yamino-tl-slider",
      type: "range",
      attr: { min: "0", max: "1000", value: "1000" },
    });
    this.timelapseSliderEl.addEventListener("input", () => {
      this.setTimelapsePlaying(false);
      this.timelapseProgress = Number(this.timelapseSliderEl.value) / 1000;
      this.applyTimelapseCutoffFromProgress();
    });

    const closeTlBtn = this.timelapseBarEl.createEl("button", {
      cls: "yamino-tl-btn",
      attr: { "aria-label": "Fermer le Timelapse" },
    });
    setIcon(closeTlBtn, "x");
    closeTlBtn.addEventListener("click", () => this.toggleTimelapse(false));

    this.syncActionButtons();
  }

  private createIconButton(
    parent: HTMLElement,
    iconName: string,
    tooltip: string,
    onClick: () => void
  ): HTMLButtonElement {
    const btn = parent.createEl("button", {
      cls: "yamino-icon-btn",
      attr: { "aria-label": tooltip, title: tooltip },
    });
    setIcon(btn, iconName);
    btn.addEventListener("click", onClick);
    return btn;
  }

  private syncActionButtons(): void {
    this.autoRotateBtn?.toggleClass("is-active", this.plugin.settings.autoRotate);
    this.timelapseBtn?.toggleClass("is-active", this.timelapseActive);
    this.zenBtn?.toggleClass("is-active", this.zenMode);
  }

  private buildTooltip(): void {
    this.tooltipEl = this.rootEl.createDiv({ cls: "yamino-tooltip" });
  }

  private handleNodeHover(
    node: NeuronNode | null,
    clientX: number,
    clientY: number
  ): void {
    if (!node) {
      this.tooltipEl.removeClass("is-visible");
      return;
    }

    const theme = getTheme(this.plugin.settings.theme);
    const colorHex = `#${getLobeColorHex(theme, node.groupIndex)
      .toString(16)
      .padStart(6, "0")}`;

    this.tooltipEl.empty();

    const header = this.tooltipEl.createDiv({ cls: "yamino-tooltip-header" });
    const dot = header.createSpan({ cls: "yamino-tooltip-dot" });
    dot.style.backgroundColor = colorHex;
    dot.style.boxShadow = `0 0 8px ${colorHex}`;
    header.createSpan({ cls: "yamino-tooltip-title", text: node.title });

    const meta = this.tooltipEl.createDiv({ cls: "yamino-tooltip-meta" });
    const linksLabel =
      node.degree === 1 ? "1 synapse" : `${node.degree} synapses`;
    meta.setText(`${node.group} · ${linksLabel}`);

    if (node.tags.length > 0) {
      const tagsRow = this.tooltipEl.createDiv({ cls: "yamino-tooltip-tags" });
      for (const t of node.tags.slice(0, 3)) {
        tagsRow.createSpan({ cls: "yamino-tooltip-tag", text: t });
      }
    }

    // Position relative to rootEl while staying inside viewport bounds
    const rect = this.rootEl.getBoundingClientRect();
    let x = clientX - rect.left + 16;
    let y = clientY - rect.top - 12;

    const maxW = rect.width - 230;
    const maxH = rect.height - 90;
    if (x > maxW) x = Math.max(12, clientX - rect.left - 215);
    if (y > maxH) y = Math.max(12, maxH);
    if (y < 12) y = 12;

    this.tooltipEl.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    this.tooltipEl.addClass("is-visible");
  }

  private async handleNodeClick(node: NeuronNode): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(node.id);
    if (!(file instanceof TFile)) return;

    // Open in an existing non-Yamino leaf if available, otherwise open to the side so the 3D brain stays visible
    let targetLeaf: WorkspaceLeaf | null = null;
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (!targetLeaf && leaf !== this.leaf && leaf.view.getViewType() === "markdown") {
        targetLeaf = leaf;
      }
    });

    if (!targetLeaf) {
      targetLeaf = this.app.workspace.getLeaf("split");
    }

    await targetLeaf.openFile(file);
    this.app.workspace.setActiveLeaf(targetLeaf, { focus: true });
    this.engine?.setActiveNote(file.path);
  }

  private getFilteredNodes(query: string): NeuronNode[] {
    if (!this.graph) return [];
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return this.graph.nodes
      .filter(
        (n) =>
          n.title.toLowerCase().includes(q) ||
          n.group.toLowerCase().includes(q) ||
          n.tags.some((t) => t.toLowerCase().includes(q))
      )
      .sort((a, b) => {
        const aStarts = a.title.toLowerCase().startsWith(q) ? 1 : 0;
        const bStarts = b.title.toLowerCase().startsWith(q) ? 1 : 0;
        if (aStarts !== bStarts) return bStarts - aStarts;
        return b.degree - a.degree;
      })
      .slice(0, 8);
  }

  private renderSearchResults(): void {
    const q = this.searchInputEl.value;
    this.searchResultsEl.empty();

    if (!q.trim()) {
      this.searchResultsEl.removeClass("is-open");
      return;
    }

    const matches = this.getFilteredNodes(q);
    if (matches.length === 0) {
      this.searchResultsEl.createDiv({
        cls: "yamino-search-empty",
        text: "Aucun neurone trouvé",
      });
      this.searchResultsEl.addClass("is-open");
      return;
    }

    const theme = getTheme(this.plugin.settings.theme);
    for (const node of matches) {
      const item = this.searchResultsEl.createDiv({ cls: "yamino-search-item" });
      const dot = item.createSpan({ cls: "yamino-tooltip-dot" });
      const hex = `#${getLobeColorHex(theme, node.groupIndex)
        .toString(16)
        .padStart(6, "0")}`;
      dot.style.backgroundColor = hex;

      const textWrap = item.createDiv({ cls: "yamino-search-item-text" });
      textWrap.createDiv({ cls: "yamino-search-item-title", text: node.title });
      textWrap.createDiv({
        cls: "yamino-search-item-sub",
        text: `${node.group} · ${node.degree} liens`,
      });

      item.addEventListener("click", (e) => {
        this.selectSearchResult(node, e.shiftKey);
      });
    }

    this.searchResultsEl.addClass("is-open");
  }

  private selectSearchResult(node: NeuronNode, alsoOpenNote: boolean): void {
    this.searchResultsEl.removeClass("is-open");
    this.searchInputEl.blur();
    this.engine?.flyToNode(node.id);
    if (alsoOpenNote) {
      void this.handleNodeClick(node);
    }
  }

  private renderLegend(): void {
    this.legendEl.empty();
    if (!this.graph || this.graph.groups.length === 0) return;

    const theme = getTheme(this.plugin.settings.theme);
    const topGroups = this.graph.groups.slice(0, 7);

    for (let i = 0; i < topGroups.length; i++) {
      const group = topGroups[i];
      const pill = this.legendEl.createDiv({ cls: "yamino-legend-pill" });
      const dot = pill.createSpan({ cls: "yamino-tooltip-dot" });
      const hex = `#${getLobeColorHex(theme, i).toString(16).padStart(6, "0")}`;
      dot.style.backgroundColor = hex;
      dot.style.boxShadow = `0 0 6px ${hex}`;
      pill.createSpan({ text: group });
    }
  }

  private updateStatsLabel(visibleNodes?: number, visibleLinks?: number): void {
    if (!this.graph) return;
    const n = visibleNodes ?? this.graph.nodes.length;
    const l = visibleLinks ?? this.graph.links.length;
    this.statsEl.setText(`${n} neurones · ${l} synapses`);
  }

  private rebuildGraph(preservePositions: boolean): void {
    const existingPositions = preservePositions
      ? this.engine?.getExistingPositions()
      : undefined;

    const nextGraph = this.graphBuilder.build(
      this.plugin.settings.colorBy,
      this.plugin.settings.showOrphans,
      existingPositions
    );

    const bornIds = new Set<string>();
    if (this.knownNoteIds.size > 0) {
      for (const n of nextGraph.nodes) {
        if (!this.knownNoteIds.has(n.id) || this.pendingBirthIds.has(n.id)) {
          bornIds.add(n.id);
        }
      }
    }

    this.knownNoteIds = new Set(nextGraph.nodes.map((n) => n.id));
    this.pendingBirthIds.clear();
    this.graph = nextGraph;

    this.engine?.setGraph(nextGraph, bornIds.size > 0 ? bornIds : undefined);
    this.updateStatsLabel();
    this.renderLegend();

    if (this.timelapseActive) {
      this.applyTimelapseCutoffFromProgress();
    }
  }

  private scheduleGraphRebuild(): void {
    if (this.rebuildTimer !== null) {
      window.clearTimeout(this.rebuildTimer);
    }
    this.rebuildTimer = window.setTimeout(() => {
      this.rebuildTimer = null;
      this.rebuildGraph(true);
    }, 350);
  }

  private registerVaultAndWorkspaceEvents(): void {
    this.registerEvent(
      this.app.vault.on("create", (file) => {
        if (file instanceof TFile && file.extension === "md") {
          this.pendingBirthIds.add(file.path);
          this.scheduleGraphRebuild();
        }
      })
    );

    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        if (file instanceof TFile && file.extension === "md") {
          this.scheduleGraphRebuild();
        }
      })
    );

    this.registerEvent(
      this.app.vault.on("rename", (file) => {
        if (file instanceof TFile && file.extension === "md") {
          this.scheduleGraphRebuild();
        }
      })
    );

    this.registerEvent(
      this.app.metadataCache.on("resolved", () => {
        this.scheduleGraphRebuild();
      })
    );

    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        const file = this.app.workspace.getActiveFile();
        if (file && file.extension === "md") {
          this.engine?.setActiveNote(file.path);
        }
      })
    );

    // Live typing reaction in split-screen!
    this.registerEvent(
      this.app.workspace.on("editor-change", (_editor, info) => {
        if (!this.plugin.settings.liveTypingReaction) return;
        const now = performance.now();
        if (now - this.lastTypingPulseTime < 220) return;
        this.lastTypingPulseTime = now;

        const file = info.file ?? this.app.workspace.getActiveFile();
        if (file && file.extension === "md") {
          this.engine?.triggerTypingPulse(file.path);
        }
      })
    );
  }

  private registerKeyboardShortcuts(): void {
    this.registerDomEvent(this.rootEl, "keydown", (e: KeyboardEvent) => {
      if (document.activeElement === this.searchInputEl) return;
      if (e.key === "/" || (e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey))) {
        e.preventDefault();
        this.focusSearch();
      } else if (e.key.toLowerCase() === "z") {
        e.preventDefault();
        this.toggleZenMode();
      } else if (e.key === "Escape" && this.zenMode) {
        e.preventDefault();
        this.toggleZenMode(false);
      } else if (e.key.toLowerCase() === "r") {
        this.engine?.resetCamera();
      }
    });
    this.rootEl.tabIndex = 0;
  }

  private setTimelapsePlaying(playing: boolean): void {
    this.timelapsePlaying = playing;
    this.timelapsePlayBtn.empty();
    setIcon(this.timelapsePlayBtn, playing ? "pause" : "play");

    this.stopTimelapseLoop();
    if (playing) {
      this.timelapseIntervalId = window.setInterval(() => {
        const step = 0.0045 * this.timelapseSpeed;
        this.timelapseProgress = Math.min(1, this.timelapseProgress + step);
        this.timelapseSliderEl.value = String(
          Math.round(this.timelapseProgress * 1000)
        );
        this.applyTimelapseCutoffFromProgress();
        if (this.timelapseProgress >= 1) {
          this.setTimelapsePlaying(false);
        }
      }, 50);
    }
  }

  private stopTimelapseLoop(): void {
    if (this.timelapseIntervalId !== null) {
      window.clearInterval(this.timelapseIntervalId);
      this.timelapseIntervalId = null;
    }
  }

  private applyTimelapseCutoffFromProgress(): void {
    if (!this.graph || !this.engine) return;
    const minT = this.graph.minCreatedAt;
    const maxT = this.graph.maxCreatedAt;
    const span = Math.max(1, maxT - minT);
    const cutoff = minT + span * this.timelapseProgress;

    const { visibleNodes, visibleLinks } = this.engine.setTimelapseCutoff(cutoff);
    this.updateStatsLabel(visibleNodes, visibleLinks);

    const dateStr = new Date(cutoff).toLocaleDateString("fr-FR", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    this.timelapseDateEl.setText(dateStr);
    this.timelapseCountEl.setText(
      `${visibleNodes} / ${this.graph.nodes.length} neurones`
    );
  }
}
