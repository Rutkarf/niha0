import { AISLE_X } from './layout';

/**
 * Comportements « village » du canvas Three.js Nihao — logique pure (testable).
 *
 * Adaptation des 7 étapes de la vidéo « Claude Built a Working AI AGENT
 * Village » au canvas Nihao existant (aucun backend, aucun appel externe) :
 *  1. Monde vivant : voir `village-life.factory.ts` (fumée, drapeaux,
 *     fontaine, oiseaux) + la salle/tapis/plateforme déjà en place.
 *  2. Vous + chef d'état-major qui vous suit : `PLAYER_START`, suiveur géré
 *     par le scene-manager.
 *  3. Directeurs (chefs de rangée) + ouvriers en gilet jaune : avatars
 *     existants, gilet ajouté dans `avatar.factory.ts`.
 *  4. Déplacements : zones marchables = grille A* existante + obstacles
 *     bureaux construits par le scene-manager ; les gens se tournent
 *     vers vous quand vous passez.
 *  5. Vrai travail : une tâche part du chef d'état-major (téléphone),
 *     descend au directeur, puis à l'ouvrier — voir `dispatchTaskForRow`.
 *  6. Parler à tout le monde : `nearestPerson` + T (parler) / double-T
 *     (appeler le chef d'état-major où qu'il soit) / réunion R.
 *  7. Rester en charge : rien ne part sans l'accord du CEO — le flux
 *     atterrit sur la validation CEO existante (LED rouge + sonnette).
 */

export const CHIEF_OF_STAFF_SCENIC_ID = 'ceo-protocol';

/** Point de départ de « Vous » (Chief Human Officer) — devant le bureau CEO. */
export const PLAYER_START = { x: -6.2, z: 3.2 } as const;

/** Table du conseil (« town hall ») sur la bande centrale lumineuse. */
export const TOWN_HALL_TABLE = {
  x: AISLE_X,
  z: 0,
  length: 7.2,
  width: 1.5,
  /** Extrémité sud : la place du patron, bout de table. */
  headZ: 4.15,
} as const;

export interface BoxObstacle {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface VillagePoint {
  x: number;
  z: number;
}

/** Personne la plus proche d'un point XZ, dans un rayon donné (distance XZ). */
export function nearestPoint<T extends VillagePoint>(
  points: readonly T[],
  x: number,
  z: number,
  maxDist: number,
): T | null {
  let best: T | null = null;
  let bestDist = maxDist;
  for (const p of points) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d <= bestDist) {
      bestDist = d;
      best = p;
    }
  }
  return best;
}

/** Double-appui clavier (ex. double-T pour appeler le chef d'état-major). */
export function isDoubleTap(lastMs: number, nowMs: number, windowMs = 450): boolean {
  return lastMs > 0 && nowMs - lastMs >= 0 && nowMs - lastMs <= windowMs;
}

/** Collision cercle (joueur) contre boîte d'obstacle gonflée du rayon. */
export function circleHitsBox(
  x: number,
  z: number,
  radius: number,
  box: BoxObstacle,
): boolean {
  return (
    x > box.minX - radius &&
    x < box.maxX + radius &&
    z > box.minZ - radius &&
    z < box.maxZ + radius
  );
}

function seedOf(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return h;
}

function pickLine(lines: readonly string[], seedText: string): string {
  return lines[seedOf(seedText) % lines.length]!;
}

/** Phrase d'un directeur (chef de rangée) quand on lui parle / le croise. */
export function directorTalkLine(department: string, seedText: string): string {
  return pickLine(
    [
      `Équipe ${department} : tout roule.`,
      `On avance bien côté ${department}.`,
      `${department} prêt pour la revue.`,
      `Dossiers ${department} sous contrôle.`,
    ],
    seedText,
  );
}

/** Phrase d'un ouvrier (gilet jaune) quand on lui parle. */
export function workerTalkLine(title: string, seedText: string): string {
  return pickLine(
    [
      `Au travail sur : ${title}.`,
      `Dossier « ${title} » en cours.`,
      `Je m'en occupe, promis.`,
      `${title} : ça avance.`,
    ],
    seedText,
  );
}

/** Réponse du chef d'état-major (double-T ou clic) : état des validations. */
export function chiefOfStaffLine(pendingCount: number, nearestDepartment: string | null): string {
  if (pendingCount > 0) {
    return `${pendingCount} validation(s) t'attend${pendingCount > 1 ? 'ent' : ''}, patron.`;
  }
  if (nearestDepartment) {
    return `Tout est calme côté ${nearestDepartment}.`;
  }
  return 'Tout est calme dans la salle.';
}

/** Garde-fou « rester en charge » (étape 7 de la vidéo), répété par le chef d'état-major. */
export const VILLAGE_GUARDRAIL_LINE = 'Rien ne part sans ton accord, patron.';

export interface DispatchTask {
  label: string;
  /** Une tâche sur trois exige la validation CEO (LED rouge + sonnette). */
  requiresApproval: boolean;
}

const TASK_TEMPLATES: ReadonlyArray<(department: string) => string> = [
  (d) => `Préparer le rapport ${d}`,
  (d) => `Vérifier les demandes ${d} en attente`,
  (d) => `Mettre à jour le suivi ${d}`,
  (d) => `Synthèse ${d} pour le CEO`,
];

/** Tâche confiée au directeur d'une rangée au cycle de dispatch donné. */
export function dispatchTaskForRow(
  department: string,
  cycle: number,
  overrideLabel?: string,
): DispatchTask {
  const label =
    overrideLabel?.trim() ||
    TASK_TEMPLATES[Math.abs(cycle) % TASK_TEMPLATES.length]!(department);
  return { label, requiresApproval: Math.abs(cycle) % 3 === 2 };
}

export interface TownHallSeat {
  rowId: number;
  x: number;
  z: number;
  /** Rotation Y de l'avatar assis, face à la table. */
  rotY: number;
}

/**
 * Siège attitré de chaque directeur autour de la table du conseil :
 * rangées 1–5 à gauche (face +X), 6–10 à droite (face −X).
 */
export function townHallSeatForRow(rowId: number): TownHallSeat {
  const idx = ((rowId - 1) % 10 + 10) % 10;
  const leftSide = idx < 5;
  const slot = leftSide ? idx : idx - 5;
  return {
    rowId,
    x: TOWN_HALL_TABLE.x + (leftSide ? -1.25 : 1.25),
    z: -2.4 + slot * 1.2,
    rotY: leftSide ? Math.PI / 2 : -Math.PI / 2,
  };
}

/** Place du chef d'état-major pendant le conseil : debout au bout de la table. */
export const CHIEF_OF_STAFF_COUNCIL_SPOT = {
  x: TOWN_HALL_TABLE.x - 1.5,
  z: TOWN_HALL_TABLE.headZ,
} as const;
