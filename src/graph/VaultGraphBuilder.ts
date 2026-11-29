import { App, TFile } from "obsidian";
import {
  ColorGroupingMode,
  NeuronNode,
  SynapseLink,
  VaultBrainGraph,
} from "../types";
import { computeBrainLayout, hashString } from "../brain/BrainLayout";

/**
 * Extracts notes, wikilinks, tags, folders, and creation timestamps from the Obsidian vault
 * and constructs a 3D brain graph with deterministic anatomical lobe placement.
 */
export class VaultGraphBuilder {
  private app: App;

  constructor(app: App) {
    this.app = app;
  }

  public build(
    colorBy: ColorGroupingMode,
    showOrphans: boolean,
    existingPositions?: Map<string, { x: number; y: number; z: number }>
  ): VaultBrainGraph {
    const files = this.app.vault.getMarkdownFiles();
    const resolvedLinks = this.app.metadataCache.resolvedLinks;

    // 1. Collect raw degrees from resolvedLinks (undirected graph view)
    const linkPairs = new Map<string, { source: string; target: string; weight: number }>();
    const degreeMap = new Map<string, number>();

    const fileSet = new Set<string>(files.map((f) => f.path));

    for (const [sourcePath, targets] of Object.entries(resolvedLinks)) {
      if (!fileSet.has(sourcePath)) continue;
      for (const [targetPath, count] of Object.entries(targets)) {
        if (!fileSet.has(targetPath) || sourcePath === targetPath) continue;
        const a = sourcePath < targetPath ? sourcePath : targetPath;
        const b = sourcePath < targetPath ? targetPath : sourcePath;
        const key = `${a}\0${b}`;
        const existing = linkPairs.get(key);
        if (existing) {
          existing.weight += count;
        } else {
          linkPairs.set(key, { source: a, target: b, weight: count });
          degreeMap.set(a, (degreeMap.get(a) ?? 0) + 1);
          degreeMap.set(b, (degreeMap.get(b) ?? 0) + 1);
        }
      }
    }

    // 2. Filter files if orphans are hidden
    const activeFiles: TFile[] = showOrphans
      ? files
      : files.filter((f) => (degreeMap.get(f.path) ?? 0) > 0);

    // 3. Extract groups (folder or primary tag) & build sorted group list for stable colors/lobes
    const groupCounts = new Map<string, number>();
    const rawMeta = activeFiles.map((file) => {
      const folder = this.extractTopFolder(file);
      const tags = this.extractTags(file);
      const group =
        colorBy === "tag"
          ? tags.length > 0
            ? tags[0]
            : "Sans tag"
          : folder;
      groupCounts.set(group, (groupCounts.get(group) ?? 0) + 1);
      const createdAt = this.extractCreatedTimestamp(file);
      return { file, folder, tags, group, createdAt };
    });

    // Sort groups by descending size then alphabetically so major folders get prime lobes/colors
    const groups = Array.from(groupCounts.keys()).sort((a, b) => {
      const diff = (groupCounts.get(b) ?? 0) - (groupCounts.get(a) ?? 0);
      if (diff !== 0) return diff;
      return a.localeCompare(b);
    });
    const groupIndexMap = new Map<string, number>();
    groups.forEach((g, idx) => groupIndexMap.set(g, idx));

    // 4. Construct NeuronNodes
    const nodes: NeuronNode[] = [];
    const nodeIndexById = new Map<string, number>();
    let minCreatedAt = Number.POSITIVE_INFINITY;
    let maxCreatedAt = 0;

    for (let i = 0; i < rawMeta.length; i++) {
      const { file, folder, tags, group, createdAt } = rawMeta[i];
      const degree = degreeMap.get(file.path) ?? 0;
      const radius = 0.42 + Math.min(1.55, Math.log1p(degree) * 0.44);
      const phase = ((hashString(file.path) % 1000) / 1000) * Math.PI * 2;

      if (createdAt < minCreatedAt) minCreatedAt = createdAt;
      if (createdAt > maxCreatedAt) maxCreatedAt = createdAt;

      nodeIndexById.set(file.path, i);
      nodes.push({
        id: file.path,
        title: file.basename,
        folder,
        tags,
        group,
        groupIndex: groupIndexMap.get(group) ?? 0,
        degree,
        createdAt,
        x: 0,
        y: 0,
        z: 0,
        radius,
        phase,
      });
    }

    if (nodes.length === 0) {
      const now = Date.now();
      minCreatedAt = now;
      maxCreatedAt = now;
    }

    // 5. Construct SynapseLinks & adjacency maps
    const links: SynapseLink[] = [];
    const adjacency = new Map<number, number[]>();
    const linkIndicesByNode = new Map<number, number[]>();

    for (let i = 0; i < nodes.length; i++) {
      adjacency.set(i, []);
      linkIndicesByNode.set(i, []);
    }

    for (const [key, pair] of linkPairs.entries()) {
      const sIdx = nodeIndexById.get(pair.source);
      const tIdx = nodeIndexById.get(pair.target);
      if (sIdx === undefined || tIdx === undefined) continue;

      const linkIdx = links.length;
      links.push({
        id: key,
        sourceIndex: sIdx,
        targetIndex: tIdx,
        sourceId: pair.source,
        targetId: pair.target,
        weight: pair.weight,
        cx: 0,
        cy: 0,
        cz: 0,
      });

      adjacency.get(sIdx)!.push(tIdx);
      adjacency.get(tIdx)!.push(sIdx);
      linkIndicesByNode.get(sIdx)!.push(linkIdx);
      linkIndicesByNode.get(tIdx)!.push(linkIdx);
    }

    // 6. Run organic brain layout (preserving existing positions on live updates!)
    computeBrainLayout(nodes, links, Math.max(1, groups.length), existingPositions);

    return {
      nodes,
      links,
      nodeIndexById,
      adjacency,
      linkIndicesByNode,
      groups,
      minCreatedAt,
      maxCreatedAt,
    };
  }

  private extractTopFolder(file: TFile): string {
    const slash = file.path.indexOf("/");
    if (slash === -1) return "Racine";
    return file.path.slice(0, slash);
  }

  private extractTags(file: TFile): string[] {
    const cache = this.app.metadataCache.getFileCache(file);
    if (!cache) return [];

    const set = new Set<string>();

    if (cache.tags) {
      for (const t of cache.tags) {
        const clean = t.tag.replace(/^#/, "").split("/")[0].trim();
        if (clean) set.add(`#${clean}`);
      }
    }

    const fmTags: unknown = cache.frontmatter?.tags ?? cache.frontmatter?.tag;
    if (Array.isArray(fmTags)) {
      for (const t of fmTags as unknown[]) {
        if (typeof t === "string") {
          const clean = t.replace(/^#/, "").split("/")[0].trim();
          if (clean) set.add(`#${clean}`);
        }
      }
    } else if (typeof fmTags === "string") {
      for (const part of fmTags.split(/[,\s]+/)) {
        const clean = part.replace(/^#/, "").split("/")[0].trim();
        if (clean) set.add(`#${clean}`);
      }
    }

    return Array.from(set);
  }

  private extractCreatedTimestamp(file: TFile): number {
    const cache = this.app.metadataCache.getFileCache(file);
    const fm = cache?.frontmatter;
    if (fm) {
      const raw: unknown =
        fm.created ?? fm.created_at ?? fm.date ?? fm["date-creation"];
      if (typeof raw === "string" || typeof raw === "number") {
        const parsed = Date.parse(String(raw));
        if (!Number.isNaN(parsed) && parsed > 0) {
          return parsed;
        }
      } else if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
        return raw.getTime();
      }
    }
    return file.stat.ctime || file.stat.mtime || Date.now();
  }
}
