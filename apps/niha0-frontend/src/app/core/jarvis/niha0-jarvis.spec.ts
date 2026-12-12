import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import type { Agent } from '../api/api.models';
import { ApiService } from '../api/api.service';
import {
  detectJarvisKeyboardLayout,
  detectJarvisLang,
  isJarvisChatCommand,
  parseJarvisCommand,
  type JarvisAgentRef,
  type JarvisContext,
} from './niha0-jarvis';
import { Niha0JarvisService } from './niha0-jarvis.service';

const AGENTS: JarvisAgentRef[] = [
  {
    code: 'CRM',
    name: 'Relation Client',
    domain: 'CRM',
    description: 'Suivi des prospects et clients.',
    mission: 'Fidéliser les clients.',
    status: 'AVAILABLE',
  },
  {
    code: 'COMPTABILITE',
    name: 'Comptabilité',
    domain: 'Finance',
    description: 'Factures et paiements.',
    mission: 'Tenir les comptes.',
    status: 'BUSY',
  },
  {
    code: 'R1A1',
    name: 'Prospection',
    domain: 'Ventes',
    description: '',
    mission: '',
    status: 'AVAILABLE',
  },
];

function ctx(partial: Partial<JarvisContext> = {}): JarvisContext {
  return {
    agents: AGENTS,
    lang: 'fr',
    emotion: 'calm',
    scopedCode: null,
    currentCode: null,
    ...partial,
  };
}

describe('Jarvis Niha0 — langue de l’hôte', () => {
  it('suit la priorité stocké → navigateur → OS → session → clavier → défaut', () => {
    expect(detectJarvisLang({ stored: 'en', browserLanguages: ['fr-FR'] })).toBe('en');
    expect(detectJarvisLang({ browserLanguages: ['en-US', 'fr-FR'] })).toBe('en');
    expect(detectJarvisLang({ browserLanguages: ['es-ES'], osLocale: 'fr_CA' })).toBe('fr');
    expect(detectJarvisLang({ sessionLocale: 'en-GB' })).toBe('en');
    expect(detectJarvisLang({ keyboardLayout: 'fr' })).toBe('fr');
    expect(detectJarvisLang({}, 'en')).toBe('en');
  });

  it('déduit AZERTY→fr et QWERTY→en du layout clavier', () => {
    expect(
      detectJarvisKeyboardLayout(
        new Map([
          ['KeyQ', 'a'],
          ['KeyW', 'z'],
          ['KeyA', 'q'],
        ]),
      ),
    ).toBe('fr');
    expect(
      detectJarvisKeyboardLayout(
        new Map([
          ['KeyQ', 'q'],
          ['KeyW', 'w'],
          ['KeyA', 'a'],
        ]),
      ),
    ).toBe('en');
    expect(detectJarvisKeyboardLayout({})).toBeNull();
  });

  it('ne répond dans un tchat que s’il est appelé par son nom', () => {
    expect(isJarvisChatCommand('Jarvis, bilan')).toBe(true);
    expect(isJarvisChatCommand('/jarvis bilan')).toBe(true);
    expect(isJarvisChatCommand('bilan')).toBe(false);
  });
});

describe('Jarvis Niha0 — cerveau agents', () => {
  it('bilan compte les agents par statut', () => {
    const result = parseJarvisCommand('Jarvis, quel est le bilan ?', ctx());
    expect(result.intent.kind).toBe('status');
    expect(result.reply).toContain('3 agents');
    expect(result.reply).toContain('disponibles');
  });

  it('décrit l’agent scopé par le cerceau quand on ne le nomme pas', () => {
    const result = parseJarvisCommand('Jarvis, décris-le', ctx({ scopedCode: 'COMPTABILITE' }));
    expect(result.intent).toEqual({ kind: 'describe', code: 'COMPTABILITE' });
    expect(result.reply).toContain('Comptabilité');
    expect(result.reply).toContain('Tenir les comptes');
  });

  it('retrouve un agent par son nom et focus dessus', () => {
    const result = parseJarvisCommand('Jarvis, montre l’agent comptabilité', ctx());
    expect(result.intent).toEqual({ kind: 'focus', code: 'COMPTABILITE' });
  });

  it('annonce avec enthousiasme', () => {
    const result = parseJarvisCommand(
      'Jarvis, annonce-moi que le bureau vient d’ouvrir avec enthousiasme',
      ctx(),
    );
    expect(result.intent.kind).toBe('announce');
    expect(result.emotion).toBe('enthusiastic');
    expect(result.reply).toContain('bureau vient d’ouvrir');
  });
});

function fakeApiAgents(): Agent[] {
  return AGENTS.map((a, i) => ({
    id: `agent-${i}`,
    organizationId: 'org-1',
    createdAt: '2026-01-01T00:00:00Z',
    code: a.code,
    name: a.name,
    domain: a.domain,
    description: a.description,
    mission: a.mission,
    status: a.status as Agent['status'],
    capabilities: '',
  }));
}

describe('Jarvis Niha0 — service scopé par entité', () => {
  it('exécute sur le port et scope au clic (muet en test)', async () => {
    TestBed.configureTestingModule({
      providers: [
        Niha0JarvisService,
        { provide: ApiService, useValue: { getAgents: () => of(fakeApiAgents()) } },
        { provide: Router, useValue: { navigateByUrl: vi.fn().mockResolvedValue(true) } },
      ],
    });
    const service = TestBed.inject(Niha0JarvisService);
    service.setMuted(true);
    service.setLang('fr');

    const focused: string[] = [];
    service.attach({
      agents: () => AGENTS,
      focusAgent: (code) => focused.push(code),
      currentAgentCode: () => null,
    });

    const mode = service.activateFromClick('COMPTABILITE', 'Comptabilité');
    expect(service.scopedCode()).toBe('COMPTABILITE');
    expect(['on', 'off', 'unsupported']).toContain(mode);
    if (mode === 'on') expect(service.toggleVoiceMode()).toBe('off');

    const described = await service.hear('Jarvis, décris-le', { speak: false });
    expect(described).toContain('Comptabilité');
    expect(focused).toContain('COMPTABILITE');

    const bilan = await service.hear('Jarvis, bilan', { speak: false });
    expect(bilan).toContain('3 agents');
    service.detach();
  });
});
