import { describe, expect, it } from 'vitest';

import { createJarvisHoop } from './jarvis-hoop.factory';

describe('Jarvis hoop (auréole Star Conquest ENG)', () => {
  it('réutilise le visuel du graphe : cercle + guides + core/halo/bloom des 5 constellations', () => {
    const hoop = createJarvisHoop('COMPTABILITE', '#8b9dad');

    expect(hoop.userData['type']).toBe('jarvis-hoop');
    expect(hoop.userData['jarvisId']).toBe('COMPTABILITE');
    expect(hoop.position.y).toBeGreaterThan(1);

    expect(hoop.getObjectByName('jarvis-hoop-ring')).toBeTruthy();
    expect(hoop.getObjectByName('jarvis-hoop-glow')).toBeTruthy();
    expect(hoop.getObjectByName('jarvis-hoop')).toBeTruthy();
    expect(hoop.getObjectByName('jarvis-links')).toBeTruthy();

    for (const layer of ['jarvis-stars-core', 'jarvis-stars-halo', 'jarvis-stars-bloom']) {
      const points = hoop.getObjectByName(layer);
      expect(points, layer).toBeTruthy();
      const geometry = (points as { geometry?: { getAttribute(name: string): { count: number } } })
        .geometry;
      // 5 silhouettes × 7 étoiles, fusionnées dans l'espace de l'auréole.
      expect(geometry?.getAttribute('position').count).toBe(35);
    }
  });
});
