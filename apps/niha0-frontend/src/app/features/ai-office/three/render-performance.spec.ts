import { afterEach, describe, expect, it, vi } from 'vitest';

import { LED_PULSE_HZ } from './led.factory';
import {
  RENDER_PERF,
  isMobileLikePerf,
  resolveAntialias,
  resolveFpsLogInterval,
  resolvePixelRatio,
  resolvePowerPreference,
} from './render-performance';

function stubViewport(mobile: boolean, dpr: number): void {
  Object.defineProperty(window, 'devicePixelRatio', { value: dpr, configurable: true });
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: mobile && query.includes('max-width'),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    onchange: null,
    dispatchEvent: vi.fn(),
  }));
}

describe(' budgets renderer adaptatifs (audit F-01/F-02/F-09)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.removeItem('niha0_perf_debug');
  });

  it('desktop : DPR plafonné à 1.75, MSAA actif, GPU au choix du navigateur', () => {
    stubViewport(false, 2);
    expect(isMobileLikePerf()).toBe(false);
    expect(resolvePixelRatio(RENDER_PERF.maxPixelRatio)).toBe(1.75);
    expect(resolveAntialias()).toBe(true);
    expect(resolvePowerPreference()).toBe('default');
  });

  it('mobile : DPR plafonné à 1.25, MSAA coupé, low-power', () => {
    stubViewport(true, 3);
    expect(isMobileLikePerf()).toBe(true);
    expect(resolvePixelRatio(RENDER_PERF.maxPixelRatio)).toBe(1.25);
    expect(resolveAntialias()).toBe(false);
    expect(resolvePowerPreference()).toBe('low-power');
  });

  it('FPS log éteint sauf debug explicite localStorage', () => {
    stubViewport(false, 1);
    expect(resolveFpsLogInterval()).toBe(0);
    localStorage.setItem('niha0_perf_debug', '1');
    expect(resolveFpsLogInterval()).toBe(120);
  });

  it('pulsation LED plafonnée sous le seuil photosensibilité (3 Hz)', () => {
    expect(LED_PULSE_HZ).toBeLessThanOrEqual(3);
    expect(LED_PULSE_HZ).toBeGreaterThan(0);
  });
});
