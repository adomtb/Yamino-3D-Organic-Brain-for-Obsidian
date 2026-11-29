import * as THREE from "three";
import { NeuronNode, SynapseLink } from "../types";
import {
  BRAIN_SCALE,
  constrainToBrainVolume,
  getLobeAnchor,
} from "./BrainGeometry";

/** Deterministic 32-bit hash for stable layouts across sessions */
export function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Computes organic 3D positions for all neurons inside the bi-hemispheric brain volume,
 * grouping notes by lobe (folder/tag) and applying fast spatial-grid force-directed relaxation.
 */
export function computeBrainLayout(
  nodes: NeuronNode[],
  links: SynapseLink[],
  totalGroups: number,
  existingPositions?: Map<string, { x: number; y: number; z: number }>
): void {
  const n = nodes.length;
  if (n === 0) return;

  const anchors = new Array<THREE.Vector3>(Math.max(1, totalGroups));
  for (let g = 0; g < anchors.length; g++) {
    anchors[g] = getLobeAnchor(g, Math.max(1, totalGroups), BRAIN_SCALE);
  }

  const pos = new Array<THREE.Vector3>(n);
  const disp = new Array<THREE.Vector3>(n);

  for (let i = 0; i < n; i++) {
    const node = nodes[i];
    const prev = existingPositions?.get(node.id);
    if (prev) {
      pos[i] = new THREE.Vector3(prev.x, prev.y, prev.z);
    } else {
      const rand = seededRandom(hashString(node.id));
      const anchor = anchors[node.groupIndex % anchors.length];

      // Hub notes gravitate slightly deeper/more centrally inside their lobe;
      // outer notes populate the cortical shell organically.
      const spread = BRAIN_SCALE * (0.28 + 0.24 * Math.pow(rand(), 0.65));
      const theta = Math.acos(2 * rand() - 1);
      const phi = rand() * Math.PI * 2;

      const v = new THREE.Vector3(
        anchor.x + spread * Math.sin(theta) * Math.cos(phi),
        anchor.y + spread * Math.cos(theta) * 0.85,
        anchor.z + spread * Math.sin(theta) * Math.sin(phi)
      );
      constrainToBrainVolume(v, 0.92, BRAIN_SCALE);
      pos[i] = v;
    }
    disp[i] = new THREE.Vector3();
  }

  // Adaptive iteration budget: crisp & fast even for 1,500+ notes
  const iterations = existingPositions
    ? 14
    : n > 1200
    ? 28
    : n > 500
    ? 40
    : 58;

  const idealDist = Math.max(3.2, Math.min(8.5, (BRAIN_SCALE * 1.45) / Math.cbrt(Math.max(8, n))));
  const cellSize = idealDist * 1.75;
  const invCell = 1 / cellSize;

  const grid = new Map<string, number[]>();
  const diff = new THREE.Vector3();

  for (let iter = 0; iter < iterations; iter++) {
    const cooling = 1 - iter / iterations;
    const stepLimit = 2.6 * (0.25 + 0.75 * cooling);

    for (let i = 0; i < n; i++) {
      disp[i].set(0, 0, 0);
    }

    // 1. Spatial-hash local repulsion (O(N) average instead of O(N^2))
    grid.clear();
    for (let i = 0; i < n; i++) {
      const p = pos[i];
      const cx = Math.floor(p.x * invCell);
      const cy = Math.floor(p.y * invCell);
      const cz = Math.floor(p.z * invCell);
      const key = `${cx},${cy},${cz}`;
      let bucket = grid.get(key);
      if (!bucket) {
        bucket = [];
        grid.set(key, bucket);
      }
      bucket.push(i);
    }

    for (let i = 0; i < n; i++) {
      const pi = pos[i];
      const cx = Math.floor(pi.x * invCell);
      const cy = Math.floor(pi.y * invCell);
      const cz = Math.floor(pi.z * invCell);

      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dz = -1; dz <= 1; dz++) {
            const bucket = grid.get(`${cx + dx},${cy + dy},${cz + dz}`);
            if (!bucket) continue;
            for (let b = 0; b < bucket.length; b++) {
              const j = bucket[b];
              if (j <= i) continue;
              diff.subVectors(pi, pos[j]);
              const distSq = diff.lengthSq();
              const maxDist = cellSize;
              if (distSq > 0.0001 && distSq < maxDist * maxDist) {
                const dist = Math.sqrt(distSq);
                const strength = ((idealDist * idealDist) / (distSq + 1.2)) * 0.42;
                diff.multiplyScalar(strength / dist);
                disp[i].add(diff);
                disp[j].sub(diff);
              } else if (distSq <= 0.0001) {
                disp[i].x += 0.5;
                disp[j].x -= 0.5;
              }
            }
          }
        }
      }
    }

    // 2. Link attraction along synapses
    for (let l = 0; l < links.length; l++) {
      const link = links[l];
      const pi = pos[link.sourceIndex];
      const pj = pos[link.targetIndex];
      diff.subVectors(pj, pi);
      const dist = diff.length();
      if (dist > 0.01) {
        const pull = (dist - idealDist * 0.9) * 0.045;
        diff.multiplyScalar(pull / dist);
        disp[link.sourceIndex].add(diff);
        disp[link.targetIndex].sub(diff);
      }
    }

    // 3. Soft lobe gravity (keeps folders/tags clustered in coherent cerebral lobes)
    for (let i = 0; i < n; i++) {
      const anchor = anchors[nodes[i].groupIndex % anchors.length];
      diff.subVectors(anchor, pos[i]);
      disp[i].addScaledVector(diff, 0.032);
    }

    // 4. Integrate & constrain inside the bi-hemispheric brain volume
    for (let i = 0; i < n; i++) {
      const d = disp[i];
      const len = d.length();
      if (len > stepLimit) {
        d.multiplyScalar(stepLimit / len);
      }
      pos[i].add(d);
      constrainToBrainVolume(pos[i], 0.93, BRAIN_SCALE);
    }
  }

  // Write final coordinates back to nodes
  for (let i = 0; i < n; i++) {
    nodes[i].x = pos[i].x;
    nodes[i].y = pos[i].y;
    nodes[i].z = pos[i].z;
  }

  // Compute organic Bézier control points for all curved axon filaments
  computeAxonControlPoints(nodes, links);
}

/**
 * Computes gently curved organic quadratic Bézier control points for each axon link.
 * Arcs slightly outward from the brain center + slight deterministic perpendicular twist
 * so overlapping links form natural biological nerve bundles.
 */
export function computeAxonControlPoints(
  nodes: NeuronNode[],
  links: SynapseLink[]
): void {
  const mid = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const perp = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    const a = nodes[link.sourceIndex];
    const b = nodes[link.targetIndex];

    mid.set((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (a.z + b.z) * 0.5);
    dir.set(b.x - a.x, b.y - a.y, b.z - a.z);
    const dist = dir.length();

    if (dist < 0.01) {
      link.cx = mid.x;
      link.cy = mid.y;
      link.cz = mid.z;
      continue;
    }

    dir.divideScalar(dist);

    // Outward radial curvature + subtle organic side bend
    const h = hashString(link.id);
    const sign = (h & 1) === 0 ? 1 : -1;
    const bendScale = Math.min(dist * 0.24, 9.5);

    perp.crossVectors(dir, up);
    if (perp.lengthSq() < 0.01) {
      perp.set(1, 0, 0);
    } else {
      perp.normalize();
    }

    // Subtle lift toward cortex (outward from origin) + perpendicular organic curve
    const outward = mid.clone();
    const midLen = outward.length();
    if (midLen > 0.01) {
      outward.divideScalar(midLen);
    } else {
      outward.set(0, 1, 0);
    }

    // Cross-hemisphere links (corpus callosum style) arch gently upward through the middle
    const crossesHemisphere = (a.x < 0 && b.x > 0) || (a.x > 0 && b.x < 0);
    const corpusLift = crossesHemisphere ? Math.min(dist * 0.16, 6.5) : 0;

    mid
      .addScaledVector(outward, bendScale * 0.45)
      .addScaledVector(perp, sign * bendScale * 0.42);
    mid.y += corpusLift;

    constrainToBrainVolume(mid, 0.96, BRAIN_SCALE);

    link.cx = mid.x;
    link.cy = mid.y;
    link.cz = mid.z;
  }
}
