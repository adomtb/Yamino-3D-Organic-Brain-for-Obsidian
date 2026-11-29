import * as THREE from "three";

/**
 * Parametric anatomical brain volume helper.
 * Coordinate convention:
 *   X: left (-X) / right (+X) hemispheres, longitudinal fissure near X = 0
 *   Y: inferior (-Y) / superior (+Y)
 *   Z: posterior / occipital (-Z) to anterior / frontal (+Z)
 */
export const BRAIN_SCALE = 36;

/**
 * Evaluates a point on a single brain hemisphere surface from spherical coordinates
 * u in [0, 1] (polar from bottom to top), v in [0, 1] (azimuth around hemisphere).
 * side = -1 (left) or +1 (right).
 */
export function brainSurfacePoint(
  theta: number, // polar angle 0..PI (0 = top +Y, PI = bottom -Y)
  phi: number, // azimuth 0..2PI
  side: -1 | 1,
  scale = BRAIN_SCALE
): THREE.Vector3 {
  // Base unit sphere coordinates
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  let sx = sinT * Math.cos(phi);
  let sy = cosT;
  let sz = sinT * Math.sin(phi);

  // Sculpt single hemisphere: flatten the medial face (towards X=0)
  // For right hemisphere (side = +1), medial face is sx < 0.
  const medialSign = side === 1 ? sx : -sx;
  if (medialSign < 0) {
    // Flatten medial wall cleanly while keeping a gentle curved indentation
    sx *= 0.22;
  }

  // Overall ellipsoid proportions of one hemisphere:
  // Longer front-to-back (Z), medium tall (Y), narrower per hemisphere (X)
  let x = sx * 0.58;
  let y = sy * 0.72;
  let z = sz * 1.05;

  // Frontal pole (+Z) tapers slightly; parietal/occipital (-Z) is broader & fuller
  const frontalTaper = 1.0 - 0.16 * Math.max(0, sz);
  x *= frontalTaper;

  // Temporal lobe outward & downward bulge on the lateral lower-mid section
  const temporalFactor =
    Math.exp(-Math.pow((sz + 0.05) / 0.55, 2)) *
    Math.exp(-Math.pow((sy + 0.32) / 0.38, 2)) *
    Math.max(0, medialSign);
  x += side * temporalFactor * 0.16;
  y -= temporalFactor * 0.08;

  // Subtle occipital fullness at the back (-Z)
  const occipitalFactor =
    Math.exp(-Math.pow((sz + 0.78) / 0.45, 2)) *
    Math.exp(-Math.pow((sy + 0.05) / 0.5, 2));
  z -= occipitalFactor * 0.08;

  // Gentle dorsal arch (higher at the crown, sloping smoothly toward forehead)
  const arch = 0.1 * Math.cos(sz * 1.15) * Math.max(0, sy);
  y += arch;

  // Slightly flatten inferior base (ventral surface), with a slight dip in back for cerebellum curve
  if (y < -0.35) {
    const excess = -0.35 - y;
    const cerebellumDip = Math.exp(-Math.pow((sz + 0.65) / 0.4, 2)) * 0.18;
    y = -0.35 - excess * 0.45 - cerebellumDip;
  }

  // Subtle organic cortical undulations (gyri/sulci hint — very soft so it looks refined)
  const ripple =
    0.022 *
    (Math.sin(sz * 8.5 + sy * 4.2) * Math.cos(sx * 7.0 + sz * 3.1) +
      0.5 * Math.sin(sy * 10.0 - sz * 6.0));
  const len = Math.sqrt(x * x + y * y + z * z) || 1;
  x += (x / len) * ripple;
  y += (y / len) * ripple;
  z += (z / len) * ripple;

  // Offset hemisphere laterally to form the longitudinal fissure gap
  const fissureOffset = 0.29;
  x += side * fissureOffset;

  return new THREE.Vector3(x * scale, y * scale, z * scale);
}

/**
 * Signed-distance-like normalized radius test for whether a point lies inside
 * the bi-hemispheric brain volume. Returns <= 1.0 if inside.
 */
export function brainNormalizedRadius(
  x: number,
  y: number,
  z: number,
  scale = BRAIN_SCALE
): { r: number; side: -1 | 1; centerX: number; rx: number; ry: number; rz: number } {
  const nx = x / scale;
  const ny = y / scale;
  const nz = z / scale;

  const side: -1 | 1 = nx >= 0 ? 1 : -1;

  // Effective hemisphere center and radii modulated by Z and Y for brain contour
  const frontalTaper = 1.0 - 0.15 * Math.max(0, nz);
  const centerX = side * 0.34 * frontalTaper;

  // Base hemisphere semi-axes
  const rx = 0.48 * frontalTaper;
  let ry = 0.68;
  const rz = 1.02;

  // Slight arch on Y center
  const centerY = 0.04 + 0.06 * Math.cos(nz * 1.15) - 0.1 * Math.max(0, -nz - 0.35);

  // Temporal lobe lateral expansion in mid-lower region
  const temporalBoost =
    Math.exp(-Math.pow((nz + 0.05) / 0.55, 2)) *
    Math.exp(-Math.pow((ny + 0.28) / 0.4, 2));
  const effRx = rx + temporalBoost * 0.1;

  // Slightly flatter underside
  if (ny < centerY - 0.25) {
    ry *= 0.86;
  }

  const dx = (nx - centerX) / effRx;
  const dy = (ny - centerY) / ry;
  const dz = nz / rz;

  const r = Math.sqrt(dx * dx + dy * dy + dz * dz);
  return { r, side, centerX, rx: effRx, ry, rz };
}

/**
 * Softly constrains a 3D position to stay inside the organic bi-hemispheric brain volume,
 * preserving the longitudinal fissure and cortical shell boundary.
 */
export function constrainToBrainVolume(
  pos: THREE.Vector3,
  maxShellRatio = 0.94,
  scale = BRAIN_SCALE
): void {
  const { r, side, centerX, rx, ry, rz } = brainNormalizedRadius(
    pos.x,
    pos.y,
    pos.z,
    scale
  );

  const nx = pos.x / scale;
  const ny = pos.y / scale;
  const nz = pos.z / scale;
  const centerY = 0.04 + 0.06 * Math.cos(nz * 1.15) - 0.1 * Math.max(0, -nz - 0.35);

  if (r > maxShellRatio && r > 0.0001) {
    const factor = maxShellRatio / r;
    const dx = (nx - centerX) * factor;
    const dy = (ny - centerY) * factor;
    const dz = nz * factor;
    pos.x = (centerX + dx) * scale;
    pos.y = (centerY + dy) * scale;
    pos.z = dz * scale;
  }

  // Keep a delicate longitudinal fissure indentation on the dorsal/frontal midline
  const minFissureHalfWidth = 0.045 * scale;
  const absX = Math.abs(pos.x);
  if (absX < minFissureHalfWidth && pos.y > -0.15 * scale) {
    const push = (minFissureHalfWidth - absX) * 0.45;
    pos.x += side * push;
  }
}

/**
 * Generates an anatomical lobe anchor point inside the brain for a given group index.
 * Distributes folders/tags across left & right frontal, parietal, temporal, and occipital lobes.
 */
export function getLobeAnchor(
  groupIndex: number,
  totalGroups: number,
  scale = BRAIN_SCALE
): THREE.Vector3 {
  // Anatomical region presets (normalized coordinates inside brain hemispheres)
  const presetAnchors: Array<[number, number, number]> = [
    [0.36, 0.18, 0.52],   // Right Frontal
    [-0.36, 0.18, 0.52],  // Left Frontal
    [0.44, 0.28, -0.12],  // Right Parietal
    [-0.44, 0.28, -0.12], // Left Parietal
    [0.52, -0.18, 0.02],  // Right Temporal
    [-0.52, -0.18, 0.02], // Left Temporal
    [0.34, 0.02, -0.62],  // Right Occipital
    [-0.34, 0.02, -0.62], // Left Occipital
    [0.24, -0.26, -0.45], // Right Cerebellar/Inferior
    [-0.24, -0.26, -0.45], // Left Cerebellar/Inferior
    [0.28, 0.34, 0.22],   // Right Motor/Superior
    [-0.28, 0.34, 0.22],  // Left Motor/Superior
  ];

  if (groupIndex < presetAnchors.length) {
    const [ax, ay, az] = presetAnchors[groupIndex];
    const v = new THREE.Vector3(ax * scale, ay * scale, az * scale);
    constrainToBrainVolume(v, 0.72, scale);
    return v;
  }

  // Fallback golden-angle distribution for vaults with >12 groups
  const side: -1 | 1 = groupIndex % 2 === 0 ? 1 : -1;
  const k = (groupIndex - presetAnchors.length + 1) / Math.max(1, totalGroups - presetAnchors.length + 1);
  const angle = groupIndex * 2.3999632; // golden angle
  const v = new THREE.Vector3(
    side * (0.25 + 0.32 * Math.abs(Math.cos(angle))) * scale,
    (Math.sin(angle * 1.3) * 0.38) * scale,
    ((k * 1.4 - 0.7)) * scale
  );
  constrainToBrainVolume(v, 0.74, scale);
  return v;
}

/**
 * Builds a smooth procedural bi-hemispheric BufferGeometry for the optional ultra-subtle
 * ghost brain shell (rendered with a custom Fresnel rim shader).
 */
export function createGhostBrainGeometry(
  latSegments = 36,
  lonSegments = 40,
  scale = BRAIN_SCALE * 1.06
): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];

  const sides: Array<-1 | 1> = [-1, 1];
  let vertexOffset = 0;

  for (const side of sides) {
    for (let lat = 0; lat <= latSegments; lat++) {
      const theta = (lat / latSegments) * Math.PI;
      for (let lon = 0; lon <= lonSegments; lon++) {
        const phi = (lon / lonSegments) * Math.PI * 2;
        const p = brainSurfacePoint(theta, phi, side, scale);
        positions.push(p.x, p.y, p.z);
      }
    }

    const rowLen = lonSegments + 1;
    for (let lat = 0; lat < latSegments; lat++) {
      for (let lon = 0; lon < lonSegments; lon++) {
        const a = vertexOffset + lat * rowLen + lon;
        const b = a + rowLen;
        const c = a + 1;
        const d = b + 1;

        if (lat !== 0) {
          indices.push(a, b, c);
        }
        if (lat !== latSegments - 1) {
          indices.push(c, b, d);
        }
      }
    }

    vertexOffset += (latSegments + 1) * (lonSegments + 1);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
