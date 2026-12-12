import * as THREE from 'three';

/** Profil perf 3D — réduit ombres / géométrie sur les 60 bureaux Nihao sans casser le visuel global. */
export const RENDER_PERF = {
  maxPixelRatio: 1.75,
  /** Plafond DPR sur mobile/petits écrans (F-01 : fill-rate maîtrisé). */
  mobilePixelRatio: 1.25,
  antialias: true,
  disableShadowsOnMobile: true,
  mobileMaxWidth: 900,
  mobileMinDpr: 2.5,
  shadowMapSize: 1024,
  shadowMapSizeLow: 512,
  nihaoCastShadow: false,
  nihaoLowSegments: true,
  clickZoneSegments: 16,
  /** 0 = éteint ; `localStorage niha0_perf_debug=1` force 120 frames (F-09). */
  fpsLogIntervalFrames: 0,
} as const;

export type RenderPerfProfile = typeof RENDER_PERF;

/** Terminal « mobile-like » : petit viewport ou écran très dense (F-01/F-02). */
export function isMobileLikePerf(profile: RenderPerfProfile = RENDER_PERF): boolean {
  if (typeof window === 'undefined') return false;
  const smallViewport =
    typeof window.matchMedia === 'function' &&
    window.matchMedia(`(max-width: ${profile.mobileMaxWidth}px)`).matches;
  return smallViewport || (window.devicePixelRatio || 1) >= profile.mobileMinDpr;
}

export function resolvePixelRatio(cap: number): number {
  if (typeof window === 'undefined') return 1;
  const effectiveCap = isMobileLikePerf() ? RENDER_PERF.mobilePixelRatio : cap;
  return Math.min(window.devicePixelRatio || 1, effectiveCap);
}

/** MSAA coupé sur mobile-like (fill-rate) ; le crénelage est borné par le DPR déjà bas. */
export function resolveAntialias(profile: RenderPerfProfile = RENDER_PERF): boolean {
  return profile.antialias && !isMobileLikePerf(profile);
}

/** Évite de forcer le GPU dédié partout (F-02 : batterie/thermique). */
export function resolvePowerPreference(): 'low-power' | 'default' {
  return isMobileLikePerf() ? 'low-power' : 'default';
}

/** Journal FPS : éteint en prod, activable en dev via localStorage (F-09). */
export function resolveFpsLogInterval(): number {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem('niha0_perf_debug') === '1'
      ? 120
      : RENDER_PERF.fpsLogIntervalFrames;
  } catch {
    return RENDER_PERF.fpsLogIntervalFrames;
  }
}

export function shouldDisableShadows(profile: RenderPerfProfile): boolean {
  if (typeof window === 'undefined') return false;
  if (!profile.disableShadowsOnMobile) return false;
  return isMobileLikePerf(profile);
}

export function resolveShadowMapSize(profile: RenderPerfProfile, shadowsEnabled: boolean): number {
  if (!shadowsEnabled) return profile.shadowMapSizeLow;
  return typeof window !== 'undefined' && window.devicePixelRatio > 1.5
    ? profile.shadowMapSizeLow
    : profile.shadowMapSize;
}

export function stripCastShadows(root: THREE.Object3D): void {
  root.traverse((node) => {
    if (node instanceof THREE.Mesh) {
      node.castShadow = false;
    }
  });
}
