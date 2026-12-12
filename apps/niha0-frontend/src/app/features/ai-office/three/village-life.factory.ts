import * as THREE from 'three';
import { AISLE_X } from './layout';
import { NIHAO_ROW_LAYOUTS } from '../config/row-layout';
import { teamForRow } from '../config/team-colors';
import { TOWN_HALL_TABLE, townHallSeatForRow } from './village-behaviour';
import { RENDER_PERF, stripCastShadows } from './render-performance';
import type { ScenePalette, SceneTheme } from './types';

/**
 * « Bring the town to life » (étape 1 de la vidéo) transposé dans le canvas
 * Nihao : fumée des cheminées → vapeur des cheminées serveurs ; fontaine
 * animée ; drapeaux des 10 équipes au vent ; oiseaux en fond ; foyer qui
 * crépite ; poussière de lumière. Rien de tout cela ne bouge quand
 * `prefers-reduced-motion` est actif (tick court-circuité).
 */
export interface LivingOfficeRuntime {
  group: THREE.Group;
  tick(t: number, reducedMotion: boolean): void;
}

function mat(
  hex: string,
  opts: {
    roughness?: number;
    metalness?: number;
    emissive?: string;
    emissiveIntensity?: number;
    transparent?: boolean;
    opacity?: number;
    side?: THREE.Side;
  } = {},
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: hex,
    roughness: opts.roughness ?? 0.6,
    metalness: opts.metalness ?? 0.08,
    emissive: opts.emissive ?? hex,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    side: opts.side ?? THREE.FrontSide,
  });
}

/** Pseudo-aléatoire déterministe (rendu stable entre les rebuilds). */
function hash01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export function createLivingOffice(
  palette: ScenePalette,
  theme: SceneTheme,
): LivingOfficeRuntime {
  const group = new THREE.Group();
  group.name = 'village-life';
  const flags: Array<{ pivot: THREE.Group; phase: number }> = [];
  const birds: Array<{
    group: THREE.Group;
    wingL: THREE.Object3D;
    wingR: THREE.Object3D;
    phase: number;
    radius: number;
    speed: number;
    height: number;
  }> = [];
  const droplets: Array<{ mesh: THREE.Mesh; angle: number; phase: number }> = [];
  const steamPuffs: Array<{ sprite: THREE.Sprite; phase: number; x: number; z: number }> = [];
  const flames: Array<{ mesh: THREE.Mesh; phase: number }> = [];
  let motes: THREE.Points | null = null;

  const day = theme !== 'CYBERPUNK';

  // --- Cheminées serveurs + fumée (les « chimney smoke » de la vidéo) ---
  const steamTexture = makeSoftCircleTexture();
  const stackMat = mat(day ? '#3F4A3A' : palette.wall, { roughness: 0.55, metalness: 0.35 });
  const rimMat = mat(palette.digital, { emissive: palette.digital, emissiveIntensity: 0.7 });
  for (const sx of [-3.6, 17.55]) {
    const stack = new THREE.Group();
    stack.position.set(sx, 0, -9.9);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 2.1, 12), stackMat);
    body.position.y = 1.05;
    body.castShadow = true;
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.34, 0.16, 12), rimMat);
    rim.position.y = 2.15;
    stack.add(body, rim);
    group.add(stack);
    for (let i = 0; i < 6; i++) {
      const sm = new THREE.SpriteMaterial({
        map: steamTexture,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        color: day ? '#F4F7F0' : '#9FB4C8',
      });
      const sprite = new THREE.Sprite(sm);
      sprite.userData['steamPhase'] = i / 6;
      group.add(sprite);
      steamPuffs.push({ sprite, phase: i / 6, x: sx, z: -9.9 });
    }
  }

  // --- Drapeaux des 10 équipes, accrochés au rail du mur du fond ---
  const railY = 4.75;
  const railZ = -10.5;
  const firstX = NIHAO_ROW_LAYOUTS[0]!.chief.x - 0.9;
  const lastX = NIHAO_ROW_LAYOUTS[NIHAO_ROW_LAYOUTS.length - 1]!.chief.x + 0.9;
  const rail = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.035, lastX - firstX, 8),
    mat(palette.gold, { emissive: palette.gold, emissiveIntensity: 0.35, metalness: 0.6 }),
  );
  rail.rotation.z = Math.PI / 2;
  rail.position.set((firstX + lastX) / 2, railY, railZ);
  group.add(rail);

  for (const row of NIHAO_ROW_LAYOUTS) {
    const pivot = new THREE.Group();
    pivot.position.set(row.chief.x, railY, railZ);
    const flagGeo = new THREE.PlaneGeometry(0.95, 0.58);
    flagGeo.translate(0, -0.29, 0);
    const flag = new THREE.Mesh(
      flagGeo,
      mat(teamForRow(row.rowId).color, {
        emissive: teamForRow(row.rowId).color,
        emissiveIntensity: 0.32,
        side: THREE.DoubleSide,
        roughness: 0.8,
      }),
    );
    const finial = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 10, 8),
      mat(palette.gold, { emissive: palette.gold, emissiveIntensity: 0.5, metalness: 0.6 }),
    );
    finial.position.y = -0.6;
    pivot.add(flag, finial);
    group.add(pivot);
    flags.push({ pivot, phase: row.rowId * 0.83 });
  }

  // --- Fontaine animée au bout sud de la bande centrale ---
  const fountain = new THREE.Group();
  fountain.position.set(AISLE_X, 0, 8.6);
  const basin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.9, 1.0, 0.38, 24),
    mat(day ? '#8A9A8B' : palette.wall, { roughness: 0.5, metalness: 0.2 }),
  );
  basin.position.y = 0.19;
  basin.castShadow = true;
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(0.78, 24),
    mat(palette.sky, { emissive: palette.sky, emissiveIntensity: 0.55, transparent: true, opacity: 0.9 }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.36;
  water.name = 'fountain-water';
  const spout = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.12, 0.55, 10),
    mat(palette.gold, { emissive: palette.gold, emissiveIntensity: 0.3, metalness: 0.55 }),
  );
  spout.position.y = 0.55;
  fountain.add(basin, water, spout);
  const dropGeo = new THREE.SphereGeometry(0.045, 8, 6);
  const dropMat = mat(palette.sky, { emissive: palette.sky, emissiveIntensity: 0.8, transparent: true, opacity: 0.9 });
  for (let i = 0; i < 10; i++) {
    const drop = new THREE.Mesh(dropGeo, dropMat);
    fountain.add(drop);
    droplets.push({ mesh: drop, angle: (i / 10) * Math.PI * 2, phase: (i % 5) / 5 });
  }
  group.add(fountain);

  // --- Oiseaux en arrière-plan près des fenêtres ---
  for (let i = 0; i < 3; i++) {
    const bird = new THREE.Group();
    const feather = mat(day ? '#F1F5F9' : '#94A3B8', {
      emissive: day ? '#E2E8F0' : '#64748B',
      emissiveIntensity: 0.25,
      side: THREE.DoubleSide,
    });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.22, 4, 8), feather);
    body.rotation.x = Math.PI / 2;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), feather);
    head.position.set(0, 0.05, 0.2);
    const wingGeoR = new THREE.PlaneGeometry(0.62, 0.2);
    wingGeoR.translate(0.31, 0, 0);
    const wingR = new THREE.Mesh(wingGeoR, feather);
    wingR.rotation.x = -Math.PI / 2;
    const wingPivotR = new THREE.Group();
    wingPivotR.add(wingR);
    const wingGeoL = new THREE.PlaneGeometry(0.62, 0.2);
    wingGeoL.translate(-0.31, 0, 0);
    const wingL = new THREE.Mesh(wingGeoL, feather);
    wingL.rotation.x = -Math.PI / 2;
    const wingPivotL = new THREE.Group();
    wingPivotL.add(wingL);
    bird.add(body, head, wingPivotR, wingPivotL);
    group.add(bird);
    birds.push({
      group: bird,
      wingL: wingPivotL,
      wingR: wingPivotR,
      phase: i * 2.1,
      radius: 8 + i * 1.4,
      speed: 0.1 + i * 0.025,
      height: 4.1 + i * 0.25,
    });
  }

  // --- Foyer du coin pause CEO (le « fireplace » de la vidéo) ---
  const hearth = new THREE.Group();
  hearth.position.set(-15.25, 0, 5.2);
  hearth.rotation.y = Math.PI / 2;
  const surround = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 1.3, 0.35),
    mat(day ? '#7C6A58' : palette.wall, { roughness: 0.85 }),
  );
  surround.position.y = 0.65;
  const mouth = new THREE.Mesh(
    new THREE.BoxGeometry(1.05, 0.8, 0.1),
    mat('#1B130C', { roughness: 1 }),
  );
  mouth.position.set(0, 0.5, 0.14);
  hearth.add(surround, mouth);
  for (let i = 0; i < 3; i++) {
    const log = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 0.8, 8),
      mat('#4A3520', { roughness: 1 }),
    );
    log.rotation.z = Math.PI / 2;
    log.rotation.y = (i - 1) * 0.35;
    log.position.set(0, 0.22 + i * 0.05, 0.22);
    hearth.add(log);
  }
  const flameColors = ['#F97316', '#FB923C', '#FACC15'];
  for (let i = 0; i < 3; i++) {
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.14 - i * 0.03, 0.5 - i * 0.08, 8),
      mat(flameColors[i]!, { emissive: flameColors[i]!, emissiveIntensity: 1.6, transparent: true, opacity: 0.9 }),
    );
    flame.position.set((i - 1) * 0.18, 0.45, 0.24);
    hearth.add(flame);
    flames.push({ mesh: flame, phase: i * 1.7 });
  }
  group.add(hearth);

  // --- Poussière de lumière dans la salle ---
  const moteCount = 130;
  const positions = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    positions[i * 3] = -14 + hash01(i * 3 + 1) * 30;
    positions[i * 3 + 1] = 0.4 + hash01(i * 3 + 2) * 4.2;
    positions[i * 3 + 2] = -9 + hash01(i * 3 + 3) * 19;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  motes = new THREE.Points(
    moteGeo,
    new THREE.PointsMaterial({
      color: palette.sky,
      size: 0.05,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    }),
  );
  motes.name = 'light-motes';
  group.add(motes);

  if (!RENDER_PERF.nihaoCastShadow) stripCastShadows(group);

  const centre = { x: 1, z: 0.5 };
  return {
    group,
    tick(t: number, reducedMotion: boolean): void {
      if (reducedMotion) return;
      for (const f of flags) {
        f.pivot.rotation.x = Math.sin(t * 1.25 + f.phase) * 0.09;
        f.pivot.rotation.z = Math.sin(t * 0.9 + f.phase * 1.7) * 0.045;
      }
      for (const b of birds) {
        const a = t * b.speed + b.phase;
        const x = centre.x + Math.cos(a) * b.radius;
        const z = centre.z + Math.sin(a) * b.radius;
        b.group.position.set(x, b.height + Math.sin(t * 0.8 + b.phase) * 0.25, z);
        const dx = -Math.sin(a) * Math.sign(b.speed);
        const dz = Math.cos(a) * Math.sign(b.speed);
        b.group.rotation.y = Math.atan2(dx, dz);
        const flap = Math.sin(t * 9 + b.phase * 3) * 0.55;
        b.wingL.rotation.z = flap;
        b.wingR.rotation.z = -flap;
      }
      for (const d of droplets) {
        const frac = (t * 0.9 + d.phase) % 1;
        const r = frac * 0.62;
        d.mesh.position.set(
          Math.cos(d.angle) * r,
          0.85 + Math.sin(frac * Math.PI) * 0.55 - frac * 0.45,
          Math.sin(d.angle) * r,
        );
      }
      for (const p of steamPuffs) {
        const frac = (t * 0.13 + p.phase) % 1;
        p.sprite.position.set(
          p.x + Math.sin(t * 0.8 + p.phase * 9) * 0.12 * frac,
          2.35 + frac * 1.7,
          p.z,
        );
        const s = 0.55 + frac * 1.5;
        p.sprite.scale.set(s, s, 1);
        const sm = p.sprite.material as THREE.SpriteMaterial;
        sm.opacity = (1 - frac) * 0.34;
      }
      for (const f of flames) {
        const flicker = 0.85 + Math.sin(t * 11 + f.phase * 5) * 0.12 + Math.sin(t * 23 + f.phase) * 0.06;
        f.mesh.scale.set(flicker, 0.9 + Math.sin(t * 13 + f.phase * 7) * 0.18, flicker);
      }
      if (motes) {
        motes.rotation.y = t * 0.012;
        motes.position.y = Math.sin(t * 0.3) * 0.08;
      }
    },
  };
}

function makeSoftCircleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.32)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Table du conseil (« town hall » de la vidéo) au centre de la bande
 * circulatoire, avec les 10 chaises attitrées des directeurs.
 * Cliquer la table (ou les centralisateurs qui la bornent) réunit /
 * disperse le conseil — géré par le scene-manager.
 */
export function createTownHallTable(palette: ScenePalette, theme: SceneTheme): THREE.Group {
  const group = new THREE.Group();
  group.name = 'town-hall-table';
  group.position.set(TOWN_HALL_TABLE.x, 0, TOWN_HALL_TABLE.z);
  group.userData['type'] = 'centralizer';
  group.userData['centralizerId'] = 'hub-table';

  const day = theme !== 'CYBERPUNK';
  const woodMat = mat(day ? '#8A6B48' : palette.wall, { roughness: 0.55, metalness: 0.15 });
  const goldMat = mat(palette.gold, { emissive: palette.gold, emissiveIntensity: 0.4, metalness: 0.6 });

  const top = new THREE.Mesh(
    new THREE.BoxGeometry(TOWN_HALL_TABLE.width, 0.09, TOWN_HALL_TABLE.length),
    woodMat,
  );
  top.position.y = 0.78;
  top.castShadow = true;
  group.add(top);

  const trim = new THREE.Mesh(
    new THREE.BoxGeometry(TOWN_HALL_TABLE.width + 0.1, 0.035, TOWN_HALL_TABLE.length + 0.1),
    goldMat,
  );
  trim.position.y = 0.74;
  group.add(trim);

  for (const dz of [-TOWN_HALL_TABLE.length / 2 + 0.35, TOWN_HALL_TABLE.length / 2 - 0.35]) {
    for (const dx of [-TOWN_HALL_TABLE.width / 2 + 0.18, TOWN_HALL_TABLE.width / 2 - 0.18]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.74, 0.09), woodMat);
      leg.position.set(dx, 0.37, dz);
      group.add(leg);
    }
  }

  const centrepiece = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.2),
    mat(palette.digital, { emissive: palette.digital, emissiveIntensity: 0.9, metalness: 0.3 }),
  );
  centrepiece.position.y = 1.12;
  centrepiece.name = 'townhall-centrepiece';
  group.add(centrepiece);
  group.userData['centrepiece'] = centrepiece;

  // Chaises attitrées (hauteur d'assise 0.45 = cible « assis » des avatars).
  for (let rowId = 1; rowId <= 10; rowId++) {
    const seat = townHallSeatForRow(rowId);
    const chair = new THREE.Group();
    chair.position.set(seat.x - TOWN_HALL_TABLE.x, 0, seat.z);
    chair.rotation.y = seat.rotY;
    const seatMesh = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.06, 0.5), woodMat);
    seatMesh.position.y = 0.45;
    const backMesh = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.55, 0.06), woodMat);
    backMesh.position.set(0, 0.78, -0.24);
    const cushion = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.04, 0.44),
      mat(teamForRow(rowId).color, { emissive: teamForRow(rowId).color, emissiveIntensity: 0.25 }),
    );
    cushion.position.y = 0.5;
    chair.add(seatMesh, backMesh, cushion);
    group.add(chair);
  }

  const hit = new THREE.Mesh(
    new THREE.BoxGeometry(3.1, 2, TOWN_HALL_TABLE.length + 0.6),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  );
  hit.position.y = 1;
  hit.userData['type'] = 'centralizer';
  hit.userData['centralizerId'] = 'hub-table';
  hit.userData['skipBounds'] = true;
  group.add(hit);

  if (!RENDER_PERF.nihaoCastShadow) stripCastShadows(group);
  return group;
}
