import * as THREE from "three";

/**
 * Custom Fresnel rim-glow shader for the optional ultra-subtle ghost brain envelope.
 * Completely transparent in the center; delicately illuminates only the grazing contours.
 */
export function createGhostShellMaterial(
  colorHex: number,
  opacityPercent: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: Math.max(0, Math.min(1, opacityPercent / 100)) },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;

      varying vec3 vNormalWorld;
      varying vec3 vViewDir;

      void main() {
        if (uOpacity <= 0.001) discard;
        float ndotv = abs(dot(normalize(vNormalWorld), normalize(vViewDir)));
        float fresnel = pow(1.0 - clamp(ndotv, 0.0, 1.0), 3.0);
        float breathe = 0.9 + 0.1 * sin(uTime * 0.85);
        // Scale alpha so 5% is whisper-thin and 100% stays refined & translucent
        float alpha = fresnel * uOpacity * 0.55 * breathe;
        if (alpha < 0.002) discard;
        gl_FragColor = vec4(uColor * (0.85 + fresnel * 0.5), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
  });
}

/**
 * Bioluminescent instanced neuron shader.
 * Renders glowing organic spheres with per-instance color, breathing pulsation,
 * hover/cascade/typing/birth glow states, and timelapse visibility.
 */
export function createNeuronMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uBreathing: { value: 1.0 },
      uBirthColor: { value: new THREE.Color(0xffffff) },
      uCascadeColor: { value: new THREE.Color(0x67e8f9) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute vec4 aState; // x: highlight (0..2), y: dim (0..1), z: pulse/birth (0..1), w: visibility (0..1)
      attribute float aPhase;

      uniform float uTime;
      uniform float uBreathing;

      varying vec3 vColor;
      varying vec4 vState;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying float vPulse;

      void main() {
        vColor = aColor;
        vState = aState;

        float vis = aState.w;
        float breathe = 1.0 + sin(uTime * 1.65 + aPhase) * 0.08 * uBreathing;
        float highlightScale = 1.0 + clamp(aState.x, 0.0, 1.5) * 0.28 + aState.z * 0.65;
        float finalScale = vis * breathe * highlightScale;

        vec3 scaledPos = position * finalScale;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(scaledPos, 1.0);

        vNormalView = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        vViewDir = normalize(-mvPosition.xyz);
        vPulse = 0.5 + 0.5 * sin(uTime * 1.65 + aPhase);

        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uBirthColor;
      uniform vec3 uCascadeColor;

      varying vec3 vColor;
      varying vec4 vState;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying float vPulse;

      void main() {
        float vis = vState.w;
        if (vis < 0.02) discard;

        float highlight = vState.x;
        float dim = vState.y;
        float burst = vState.z;

        float ndotv = clamp(dot(normalize(vNormalView), normalize(vViewDir)), 0.0, 1.0);
        float core = pow(ndotv, 1.6);
        float rim = pow(1.0 - ndotv, 2.2);

        // Luminous bioluminescent gradient: bright hot core + rich colored body + subtle halo edge
        vec3 baseCol = mix(vColor, uCascadeColor, clamp(highlight * 0.32, 0.0, 0.55));
        baseCol = mix(baseCol, uBirthColor, clamp(burst * 0.78, 0.0, 0.85));

        float energy = (0.72 + 0.22 * vPulse + highlight * 0.75 + burst * 1.35) * (1.0 - dim * 0.72);
        vec3 finalCol = baseCol * (0.55 + core * 0.95 + rim * 0.35) * energy;
        // White-hot center for bloom pop
        finalCol += vec3(1.0) * pow(core, 4.0) * (0.35 + highlight * 0.45 + burst * 0.85) * (1.0 - dim * 0.7);

        gl_FragColor = vec4(finalCol, clamp(vis, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: true,
  });
}

/**
 * Curved organic axon filament shader (batched LineSegments).
 * Supports per-link highlight waves, dimming on unrelated hover, and timelapse visibility.
 */
export function createAxonMaterial(linkOpacity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uBaseOpacity: { value: linkOpacity },
      uHighlightColor: { value: new THREE.Color(0x7dd3fc) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aCurveT;
      attribute float aHighlight; // 0 = normal, >0 = cascade highlight (0..1.5), <0 = dimmed
      attribute float aVisible;   // 0..1

      varying vec3 vColor;
      varying float vCurveT;
      varying float vHighlight;
      varying float vVisible;

      void main() {
        vColor = aColor;
        vCurveT = aCurveT;
        vHighlight = aHighlight;
        vVisible = aVisible;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uBaseOpacity;
      uniform vec3 uHighlightColor;

      varying vec3 vColor;
      varying float vCurveT;
      varying float vHighlight;
      varying float vVisible;

      void main() {
        if (vVisible < 0.01) discard;

        // Taper opacity delicately near neuron endpoints for organic look
        float taper = sin(clamp(vCurveT, 0.0, 1.0) * 3.14159265);
        float edgeFade = 0.45 + 0.55 * taper;

        float hl = max(0.0, vHighlight);
        float dim = vHighlight < 0.0 ? clamp(-vHighlight, 0.0, 1.0) : 0.0;

        // Flowing luminous shimmer along highlighted axons
        float wave = 0.5 + 0.5 * sin(vCurveT * 10.0 - uTime * 5.0);
        vec3 col = mix(vColor, uHighlightColor, clamp(hl * 0.75, 0.0, 0.9));
        col *= (0.85 + hl * (0.85 + 0.45 * wave));

        float alpha = uBaseOpacity * edgeFade * (1.0 - dim * 0.78);
        alpha = clamp(alpha + hl * 0.52 * edgeFade, 0.0, 0.92) * vVisible;

        if (alpha < 0.005) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/**
 * Synaptic impulse particle shader (batched Points).
 * Renders luminous glowing orbs gliding smoothly along curved Bézier axons.
 */
export function createImpulseMaterial(pixelRatio: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uPixelRatio: { value: pixelRatio },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aAlpha;

      uniform float uPixelRatio;

      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vColor = aColor;
        vAlpha = aAlpha;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float dist = max(1.0, -mvPosition.z);
        gl_PointSize = clamp(aSize * uPixelRatio * (145.0 / dist), 1.5, 42.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        if (vAlpha <= 0.01) discard;
        vec2 c = gl_PointCoord - vec2(0.5);
        float r = length(c) * 2.0;
        if (r > 1.0) discard;

        float halo = exp(-r * r * 4.2);
        float core = exp(-r * r * 18.0);
        vec3 col = vColor * halo * 1.15 + vec3(1.0) * core * 0.9;
        gl_FragColor = vec4(col, halo * vAlpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}
