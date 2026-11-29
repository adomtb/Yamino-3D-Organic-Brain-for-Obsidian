import { Plugin, WorkspaceLeaf } from "obsidian";
import { DEFAULT_SETTINGS, YaminoSettings } from "./types";
import { VIEW_TYPE_YAMINO, YaminoBrainView } from "./view/YaminoBrainView";
import { YaminoSettingTab } from "./settings/YaminoSettingTab";

export default class YaminoPlugin extends Plugin {
  public settings: YaminoSettings = { ...DEFAULT_SETTINGS };

  public async onload(): Promise<void> {
    await this.loadSettings();

    this.registerView(
      VIEW_TYPE_YAMINO,
      (leaf: WorkspaceLeaf) => new YaminoBrainView(leaf, this)
    );

    // Sidebar ribbon button
    this.addRibbonIcon("brain-circuit", "Ouvrir Yamino (闇脳)", () => {
      void this.activateView();
    });

    // Command Palette actions
    this.addCommand({
      id: "open-brain",
      name: "Ouvrir le cerveau 3D",
      callback: () => {
        void this.activateView();
      },
    });

    this.addCommand({
      id: "search-neuron",
      name: "Rechercher un neurone (vol de caméra)",
      callback: async () => {
        const view = await this.activateView();
        view?.focusSearch();
      },
    });

    this.addCommand({
      id: "toggle-timelapse",
      name: "Basculer le mode Timelapse (Genèse)",
      callback: async () => {
        const view = await this.activateView();
        view?.toggleTimelapse();
      },
    });

    this.addCommand({
      id: "toggle-zen",
      name: "Basculer le mode Cinématique / Zen",
      callback: async () => {
        const view = await this.activateView();
        view?.toggleZenMode();
      },
    });

    this.addCommand({
      id: "focus-active-note",
      name: "Centrer le cerveau 3D sur la note active",
      callback: async () => {
        const activeFile = this.app.workspace.getActiveFile();
        if (!activeFile) return;
        const view = await this.activateView();
        view?.flyToNote(activeFile.path);
      },
    });

    this.addSettingTab(new YaminoSettingTab(this.app, this));
  }

  public onunload(): void {
    // Obsidian automatically detaches registered views on plugin unload
  }

  public async activateView(): Promise<YaminoBrainView | null> {
    const { workspace } = this.app;

    let leaf: WorkspaceLeaf | null = null;
    const leaves = workspace.getLeavesOfType(VIEW_TYPE_YAMINO);

    if (leaves.length > 0) {
      leaf = leaves[0];
    } else {
      leaf = workspace.getLeaf("tab");
      await leaf.setViewState({
        type: VIEW_TYPE_YAMINO,
        active: true,
      });
    }

    await workspace.revealLeaf(leaf);
    return leaf.view instanceof YaminoBrainView ? leaf.view : null;
  }

  public async loadSettings(): Promise<void> {
    const saved = (await this.loadData()) as Partial<YaminoSettings> | null;
    this.settings = Object.assign({}, DEFAULT_SETTINGS, saved ?? {});
  }

  public async saveSettings(requiresGraphRebuild = false): Promise<void> {
    await this.saveData(this.settings);
    this.notifyViews(requiresGraphRebuild);
  }

  public async saveSettingsSilent(): Promise<void> {
    await this.saveData(this.settings);
  }

  private notifyViews(requiresGraphRebuild: boolean): void {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_YAMINO);
    for (const leaf of leaves) {
      if (leaf.view instanceof YaminoBrainView) {
        leaf.view.onSettingsChanged(requiresGraphRebuild);
      }
    }
  }
}
