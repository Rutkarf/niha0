import * as THREE from 'three';

/**
 * Auréole Jarvis — le visuel Star Conquest ENG déjà en place dans le graphe
 * R4V3chain, réutilisé autour de la tête de chaque agent/assistant Niha0 :
 *
 * - textures recopiées de `star-conquest-visuals.ts` (noyau étoile avec
 *   spikes de diffraction, disque soft, bloom) — créées une fois, partagées ;
 * - 3 couches de points additives aux ratios du graphe
 *   (`questPointSizes` : core ×1, halo ×2.55, bloom ×4.13, opacités 1/0.3/0.18) ;
 * - les 5 silhouettes zodiacales ENG (Balance, Verseau, Lion, Taureau,
 *   Scorpion — une famille/couleur par constellation) ;
 * - le cercle : arceau teinté de la couleur de l'agent (comme les guides
 *   du graphe teintés par l'aurore de l'univers), opacité mode intro 0.78.
 *
 * Le groupe retourné tourne sur lui-même (spin.y animé par le SceneManager) :
 * les constellations orbitent autour de la tête. Parenté à l'avatar, il se
 * transporte avec lui. Un tube de pick invisible rend le clic fiable sans
 * voler les clics sur le corps de l'avatar.
 *
 * userData : type='jarvis-hoop', jarvisId=<entité scopée>.
 */

interface HaloConstellation {
  id: string;
  rgb: readonly [number, number, number];
  points: readonly { u: number; v: number }[];
  edges: readonly [number, number][];
}

/** Les 5 silhouettes Star Conquest ENG (1 par famille), géométrie source. */
const HALO_CONSTELLATIONS: readonly HaloConstellation[] = [
  {
    id: 'libra',
    rgb: [0.31, 0.88, 0.93],
    points: [
      { u: 0.5, v: 0.12 }, { u: 0.18, v: 0.38 }, { u: 0.82, v: 0.38 },
      { u: 0.12, v: 0.62 }, { u: 0.88, v: 0.62 }, { u: 0.35, v: 0.78 }, { u: 0.65, v: 0.82 },
    ],
    edges: [[0, 1], [0, 2], [1, 3], [2, 4], [1, 5], [2, 6], [5, 6]],
  },
  {
    id: 'aquarius',
    rgb: [0.72, 0.58, 1],
    points: [
      { u: 0.15, v: 0.25 }, { u: 0.4, v: 0.12 }, { u: 0.68, v: 0.28 },
      { u: 0.88, v: 0.18 }, { u: 0.22, v: 0.58 }, { u: 0.55, v: 0.52 }, { u: 0.78, v: 0.72 },
    ],
    edges: [[0, 1], [1, 2], [2, 3], [0, 4], [4, 5], [5, 6], [2, 5]],
  },
  {
    id: 'leo',
    rgb: [0.91, 0.72, 0.43],
    points: [
      { u: 0.5, v: 0.08 }, { u: 0.22, v: 0.28 }, { u: 0.78, v: 0.25 },
      { u: 0.12, v: 0.55 }, { u: 0.88, v: 0.52 }, { u: 0.38, v: 0.78 }, { u: 0.7, v: 0.85 },
    ],
    edges: [[0, 1], [0, 2], [1, 3], [2, 4], [3, 5], [4, 6], [5, 6]],
  },
  {
    id: 'taurus',
    rgb: [0.34, 0.86, 0.66],
    points: [
      { u: 0.35, v: 0.15 }, { u: 0.65, v: 0.18 }, { u: 0.18, v: 0.42 },
      { u: 0.82, v: 0.4 }, { u: 0.28, v: 0.7 }, { u: 0.72, v: 0.68 }, { u: 0.5, v: 0.88 },
    ],
    edges: [[0, 1], [0, 2], [1, 3], [2, 4], [3, 5], [4, 6], [5, 6]],
  },
  {
    id: 'scorpio',
    rgb: [0.91, 0.35, 0.61],
    points: [
      { u: 0.2, v: 0.2 }, { u: 0.45, v: 0.15 }, { u: 0.7, v: 0.28 },
      { u: 0.85, v: 0.48 }, { u: 0.55, v: 0.55 }, { u: 0.35, v: 0.72 }, { u: 0.62, v: 0.88 },
    ],
    edges: [[0, 1], [1, 2], [2, 3], [2, 4], [4, 5], [5, 6], [3, 6]],
  },
];

/** Rayon de l'arceau (monde avatar) et taille d'une silhouette. */
const HALO_RADIUS = 0.46;
const FIGURE_SIZE = 0.3;
/** Hauteur tête dans le repère avatar (LEDs à 1.52). */
const HEAD_Y = 1.3;
/** Tailles des couches — ratios du graphe (`questPointSizes`, mult = 1). */
const CORE_SIZE = 0.055;
const HALO_SIZE = CORE_SIZE * (2.35 / 0.92);
const BLOOM_SIZE = CORE_SIZE * (3.8 / 0.92);

// ── Textures Star Conquest (star-conquest-visuals.ts, partagées) ───────────

function configureCanvasTexture(tex: THREE.CanvasTexture): THREE.CanvasTexture {
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

function createRadialDiscTexture(
  size: number,
  stops: ReadonlyArray<readonly [number, string]>,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return configureCanvasTexture(new THREE.CanvasTexture(canvas));
  }
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [t, color] of stops) g.addColorStop(t, color);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return configureCanvasTexture(tex);
}

function paintStarCross(tex: THREE.CanvasTexture, size: number, alpha: number): void {
  const canvas = tex.image as HTMLCanvasElement | undefined;
  const ctx = canvas?.getContext?.('2d');
  if (!ctx) return;
  const cx = size / 2;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = `rgba(237, 231, 217,${alpha})`;
  ctx.lineWidth = Math.max(1, size * 0.022);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, size * 0.16);
  ctx.lineTo(cx, size * 0.84);
  ctx.moveTo(size * 0.16, cx);
  ctx.lineTo(size * 0.84, cx);
  ctx.stroke();
  ctx.strokeStyle = `rgba(237, 231, 217,${alpha * 0.38})`;
  ctx.lineWidth = Math.max(1, size * 0.012);
  ctx.beginPath();
  ctx.moveTo(size * 0.28, size * 0.28);
  ctx.lineTo(size * 0.72, size * 0.72);
  ctx.moveTo(size * 0.72, size * 0.28);
  ctx.lineTo(size * 0.28, size * 0.72);
  ctx.stroke();
  ctx.restore();
  tex.needsUpdate = true;
}

let coreTextureCache: THREE.CanvasTexture | null = null;
let discTextureCache: THREE.CanvasTexture | null = null;
let bloomTextureCache: THREE.CanvasTexture | null = null;

function starCoreTexture(): THREE.CanvasTexture {
  if (!coreTextureCache) {
    const tex = createRadialDiscTexture(64, [
      [0, 'rgba(237, 231, 217,1)'],
      [0.05, 'rgba(237, 231, 217,1)'],
      [0.12, 'rgba(237, 231, 217,0.95)'],
      [0.26, 'rgba(237, 231, 217,0.38)'],
      [0.48, 'rgba(139, 157, 173,0.08)'],
      [1, 'rgba(237, 231, 217,0)'],
    ]);
    paintStarCross(tex, 64, 0.42);
    coreTextureCache = tex;
  }
  return coreTextureCache;
}

function softDiscTexture(): THREE.CanvasTexture {
  if (!discTextureCache) {
    discTextureCache = createRadialDiscTexture(64, [
      [0, 'rgba(237, 231, 217,1)'],
      [0.35, 'rgba(237, 231, 217,0.85)'],
      [0.65, 'rgba(237, 231, 217,0.25)'],
      [1, 'rgba(237, 231, 217,0)'],
    ]);
  }
  return discTextureCache;
}

function starBloomTexture(): THREE.CanvasTexture {
  if (!bloomTextureCache) {
    bloomTextureCache = createRadialDiscTexture(96, [
      [0, 'rgba(237, 231, 217,0.55)'],
      [0.12, 'rgba(237, 231, 217,0.28)'],
      [0.36, 'rgba(139, 157, 173,0.1)'],
      [0.68, 'rgba(237, 231, 217,0.03)'],
      [1, 'rgba(237, 231, 217,0)'],
    ]);
  }
  return bloomTextureCache;
}

// ── Auréole ─────────────────────────────────────────────────────────────────

/** Points des 5 silhouettes fusionnés dans l'espace du spin (hubs sur le cercle). */
function haloStarPositions(): {
  positions: Float32Array;
  colors: Float32Array;
  linePositions: Float32Array;
} {
  const positions: number[] = [];
  const colors: number[] = [];
  const linePositions: number[] = [];

  for (let i = 0; i < HALO_CONSTELLATIONS.length; i++) {
    const constellation = HALO_CONSTELLATIONS[i]!;
    const theta = -Math.PI / 2 + (i / HALO_CONSTELLATIONS.length) * Math.PI * 2;
    const hubX = Math.cos(theta) * HALO_RADIUS;
    const hubZ = Math.sin(theta) * HALO_RADIUS;
    const yaw = Math.atan2(Math.cos(theta), Math.sin(theta));
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);

    const local = constellation.points.map((p) => {
      const x = (p.u - 0.5) * FIGURE_SIZE;
      const y = (0.5 - p.v) * FIGURE_SIZE;
      return { x: hubX + x * cos, y, z: hubZ - x * sin };
    });

    for (const point of local) {
      positions.push(point.x, point.y, point.z);
      colors.push(constellation.rgb[0], constellation.rgb[1], constellation.rgb[2]);
    }
    for (const [a, b] of constellation.edges) {
      const pa = local[a]!;
      const pb = local[b]!;
      linePositions.push(pa.x, pa.y, pa.z, pb.x, pb.y, pb.z);
    }
  }

  return {
    positions: new Float32Array(positions),
    colors: new Float32Array(colors),
    linePositions: new Float32Array(linePositions),
  };
}

/**
 * Auréole Jarvis complète pour un avatar : cercle teinté de l'agent + les
 * 5 constellations Star Conquest (core/halo/bloom additifs, guides zodiac
 * teintés accent) en orbite autour de la tête. Le groupe retourné tourne
 * sur lui-même — parenté à l'avatar, il le suit partout.
 */
export function createJarvisHoop(scopedId: string, accentHex: string): THREE.Group {
  const spin = new THREE.Group();
  spin.name = `jarvis-hoop-${scopedId}`;
  spin.position.y = HEAD_Y;
  spin.userData['type'] = 'jarvis-hoop';
  spin.userData['jarvisId'] = scopedId;

  // L'arceau : le cercle central, teinté de la couleur de l'agent.
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(HALO_RADIUS, 0.018, 8, 64),
    new THREE.MeshStandardMaterial({
      color: accentHex,
      emissive: accentHex,
      emissiveIntensity: 0.85,
      metalness: 0.7,
      roughness: 0.3,
      transparent: true,
      opacity: 0.95,
    }),
  );
  ring.name = 'jarvis-hoop-ring';
  ring.rotation.x = Math.PI / 2;
  ring.userData['type'] = 'jarvis-hoop';
  ring.userData['jarvisId'] = scopedId;
  spin.add(ring);

  // Halo doux autour du cercle (additif, comme le bloom ENG).
  const glow = new THREE.Mesh(
    new THREE.TorusGeometry(HALO_RADIUS, 0.05, 8, 48),
    new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  glow.name = 'jarvis-hoop-glow';
  glow.rotation.x = Math.PI / 2;
  glow.raycast = () => {};
  spin.add(glow);

  // Étoiles des constellations — mêmes textures/opacités que le graphe.
  const { positions, colors, linePositions } = haloStarPositions();
  const positionAttr = new THREE.BufferAttribute(positions, 3);
  const colorAttr = new THREE.BufferAttribute(colors, 3);

  const makeLayer = (
    name: string,
    size: number,
    map: THREE.CanvasTexture,
    opacity: number,
    renderOrder: number,
  ): THREE.Points => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', positionAttr);
    geometry.setAttribute('color', colorAttr);
    const points = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        size,
        map,
        color: 0xede7d9,
        transparent: true,
        opacity,
        vertexColors: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    );
    points.name = name;
    points.renderOrder = renderOrder;
    points.raycast = () => {};
    return points;
  };

  spin.add(makeLayer('jarvis-stars-bloom', BLOOM_SIZE, starBloomTexture(), 0.18, 1));
  spin.add(makeLayer('jarvis-stars-halo', HALO_SIZE, softDiscTexture(), 0.3, 2));
  spin.add(makeLayer('jarvis-stars-core', CORE_SIZE, starCoreTexture(), 1, 3));

  // Guides zodiacaux : teinte de l'agent, opacité du mode intro du graphe.
  const lineGeometry = new THREE.BufferGeometry();
  lineGeometry.setAttribute(
    'position',
    new THREE.BufferAttribute(linePositions, 3),
  );
  const links = new THREE.LineSegments(
    lineGeometry,
    new THREE.LineBasicMaterial({
      color: new THREE.Color(accentHex),
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    }),
  );
  links.name = 'jarvis-links';
  links.renderOrder = 2;
  links.raycast = () => {};
  spin.add(links);

  // Volume de clic invisible autour de l'arceau (fiable, sans voler le corps).
  const hit = new THREE.Mesh(
    new THREE.TorusGeometry(HALO_RADIUS, 0.19, 6, 24),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hit.name = 'jarvis-hoop';
  hit.rotation.x = Math.PI / 2;
  hit.userData['type'] = 'jarvis-hoop';
  hit.userData['jarvisId'] = scopedId;
  spin.add(hit);

  return spin;
}
