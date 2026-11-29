import { App, PluginSettingTab, Setting } from "obsidian";
import type YaminoPlugin from "../main";
import { ColorGroupingMode, DEFAULT_SETTINGS, ThemeId } from "../types";
import { THEMES } from "../themes";

export class YaminoSettingTab extends PluginSettingTab {
  private plugin: YaminoPlugin;

  constructor(app: App, plugin: YaminoPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  public display(): void {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl("h2", { text: "Yamino (闇脳) — Cerveau 3D" });
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "Personnalisez l'apparence bioluminescente, l'enveloppe cérébrale et les animations de votre cerveau numérique. Les changements s'appliquent en temps réel.",
    });

    // --- Section: Direction artistique & Thème ---
    containerEl.createEl("h3", { text: "Direction artistique" });

    new Setting(containerEl)
      .setName("Thème visuel")
      .setDesc("Palette de couleurs des neurones, axones et impulsions synaptiques.")
      .addDropdown((dd) => {
        for (const theme of Object.values(THEMES)) {
          dd.addOption(theme.id, `${theme.name} — ${theme.description}`);
        }
        dd.setValue(this.plugin.settings.theme);
        dd.onChange(async (val) => {
          this.plugin.settings.theme = val as ThemeId;
          await this.plugin.saveSettings(false);
        });
      });

    new Setting(containerEl)
      .setName("Fond transparent")
      .setDesc(
        "Rend l'arrière-plan WebGL transparent pour laisser apparaître le fond de votre thème Obsidian."
      )
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.transparentBackground)
          .onChange(async (val) => {
            this.plugin.settings.transparentBackground = val;
            await this.plugin.saveSettings(false);
          });
      });

    new Setting(containerEl)
      .setName("Coloration et lobes thématiques")
      .setDesc(
        "Regroupe spatialement et colorimétriquement les neurones par dossier racine ou par tag principal."
      )
      .addDropdown((dd) => {
        dd.addOption("folder", "Par dossier racine");
        dd.addOption("tag", "Par tag principal");
        dd.setValue(this.plugin.settings.colorBy);
        dd.onChange(async (val) => {
          this.plugin.settings.colorBy = val as ColorGroupingMode;
          await this.plugin.saveSettings(true);
        });
      });

    new Setting(containerEl)
      .setName("Opacité de l'enveloppe cérébrale")
      .setDesc(
        "Silhouette fantôme ultra-subtile du cerveau (0 % pour la masquer totalement, ~5 % conseillé pour un rendu sobre)."
      )
      .addSlider((slider) => {
        slider
          .setLimits(0, 100, 1)
          .setValue(this.plugin.settings.brainShellOpacity)
          .setDynamicTooltip()
          .onChange(async (val) => {
            this.plugin.settings.brainShellOpacity = val;
            await this.plugin.saveSettings(false);
          });
      });

    // --- Section: Effets lumineux & Neurones ---
    containerEl.createEl("h3", { text: "Bioluminescence & Réseau" });

    new Setting(containerEl)
      .setName("Intensité du Bloom (halo néon)")
      .setDesc("Puissance du post-processing lumineux (UnrealBloomPass).")
      .addSlider((slider) => {
        slider
          .setLimits(0, 2.2, 0.05)
          .setValue(this.plugin.settings.bloomStrength)
          .setDynamicTooltip()
          .onChange(async (val) => {
            this.plugin.settings.bloomStrength = val;
            await this.plugin.saveSettings(false);
          });
      });

    new Setting(containerEl)
      .setName("Taille des neurones")
      .setDesc("Multiplicateur global du rayon des neurones.")
      .addSlider((slider) => {
        slider
          .setLimits(0.5, 2.0, 0.05)
          .setValue(this.plugin.settings.nodeScale)
          .setDynamicTooltip()
          .onChange(async (val) => {
            this.plugin.settings.nodeScale = val;
            await this.plugin.saveSettings(false);
          });
      });

    new Setting(containerEl)
      .setName("Opacité des filaments (axones)")
      .setDesc("Visibilité au repos des liens courbés entre vos notes.")
      .addSlider((slider) => {
        slider
          .setLimits(0.05, 0.85, 0.02)
          .setValue(this.plugin.settings.linkOpacity)
          .setDynamicTooltip()
          .onChange(async (val) => {
            this.plugin.settings.linkOpacity = val;
            await this.plugin.saveSettings(false);
          });
      });

    new Setting(containerEl)
      .setName("Afficher les notes orphelines")
      .setDesc("Inclut les notes sans aucun lien dans le volume cérébral.")
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.showOrphans)
          .onChange(async (val) => {
            this.plugin.settings.showOrphans = val;
            await this.plugin.saveSettings(true);
          });
      });

    // --- Section: Impulsions & Vie du Cerveau ---
    containerEl.createEl("h3", { text: "Impulsions synaptiques & Animations" });

    new Setting(containerEl)
      .setName("Vitesse des impulsions")
      .setDesc("Vitesse de circulation des décharges lumineuses le long des axones.")
      .addSlider((slider) => {
        slider
          .setLimits(0, 2.5, 0.05)
          .setValue(this.plugin.settings.impulseSpeed)
          .setDynamicTooltip()
          .onChange(async (val) => {
            this.plugin.settings.impulseSpeed = val;
            await this.plugin.saveSettings(false);
          });
      });

    new Setting(containerEl)
      .setName("Densité des impulsions")
      .setDesc("Nombre de particules synaptiques actives en continu dans le réseau.")
      .addSlider((slider) => {
        slider
          .setLimits(0.1, 1.8, 0.05)
          .setValue(this.plugin.settings.impulseDensity)
          .setDynamicTooltip()
          .onChange(async (val) => {
            this.plugin.settings.impulseDensity = val;
            await this.plugin.saveSettings(false);
          });
      });

    new Setting(containerEl)
      .setName("Respiration organique")
      .setDesc("Amplitude de la pulsation douce des neurones.")
      .addSlider((slider) => {
        slider
          .setLimits(0, 2.0, 0.1)
          .setValue(this.plugin.settings.breathingIntensity)
          .setDynamicTooltip()
          .onChange(async (val) => {
            this.plugin.settings.breathingIntensity = val;
            await this.plugin.saveSettings(false);
          });
      });

    new Setting(containerEl)
      .setName("Réaction en direct à l'écriture")
      .setDesc(
        "En écran scindé, chaque frappe dans une note fait pulser son neurone et envoie des impulsions vers ses voisins."
      )
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.liveTypingReaction)
          .onChange(async (val) => {
            this.plugin.settings.liveTypingReaction = val;
            await this.plugin.saveSettings(false);
          });
      });

    // --- Section: Caméra ---
    containerEl.createEl("h3", { text: "Caméra & Navigation" });

    new Setting(containerEl)
      .setName("Rotation lente automatique")
      .setDesc("Mode vitrine / veille faisant tourner doucement le cerveau.")
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.autoRotate)
          .onChange(async (val) => {
            this.plugin.settings.autoRotate = val;
            await this.plugin.saveSettings(false);
          });
      });

    new Setting(containerEl)
      .setName("Vitesse de rotation automatique")
      .setDesc("Vitesse orbitale en mode rotation automatique.")
      .addSlider((slider) => {
        slider
          .setLimits(0.05, 1.5, 0.05)
          .setValue(this.plugin.settings.autoRotateSpeed)
          .setDynamicTooltip()
          .onChange(async (val) => {
            this.plugin.settings.autoRotateSpeed = val;
            await this.plugin.saveSettings(false);
          });
      });

    new Setting(containerEl)
      .setName("Réinitialiser les paramètres")
      .setDesc("Restaure les valeurs par défaut de Yamino.")
      .addButton((btn) => {
        btn.setButtonText("Réinitialiser").onClick(async () => {
          this.plugin.settings = { ...DEFAULT_SETTINGS };
          await this.plugin.saveSettings(true);
          this.display();
        });
      });
  }
}
