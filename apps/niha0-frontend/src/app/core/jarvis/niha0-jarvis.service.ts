/**
 * Jarvis Niha0 — service Angular (logique seule).
 *
 * Un Jarvis par entité créée : agents IA (bureaux 3D AI Office, cartes,
 * définitions installées) et assistants IA (CEO staff, mezzanine, chat).
 * Le clic sur le cerceau d'une entité — ou sur sa carte — appelle
 * `activateFromClick(code, label)` : Jarvis se scope sur l'entité et
 * bascule l'écoute vocale. Alt+J reste le raccourci global (hôtes qui
 * appellent `bindToggleKey()`), le tchat passe par `hear(text, {speak:false})`.
 *
 * Langue : détectée sur l'hôte (choix stocké → navigateur → OS → session
 * LOCALE_ID → clavier → 'fr'), persistée dès qu'elle est changée à voix.
 * LLM optionnel : `configureLlm(endpoint)` vers un proxy serveur uniquement.
 */
import { Injectable, LOCALE_ID, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { ApiService } from '../api/api.service';
import {
  JARVIS_LANG_STORAGE_KEY,
  agentToJarvisRef,
  detectJarvisKeyboardLayout,
  detectJarvisLang,
  jarvisClickGreeting,
  jarvisLangFromLocale,
  parseJarvisCommand,
  type JarvisAgentRef,
  type JarvisEmotion,
  type JarvisLang,
  type JarvisLanguageSignals,
  type Niha0JarvisPort,
} from './niha0-jarvis';
import { JarvisVoiceIO, type JarvisVoiceStateName } from './niha0-jarvis-voice';

export type JarvisServiceState = JarvisVoiceStateName | 'thinking';

export interface JarvisLlmConfig {
  endpoint: string;
  timeoutMs?: number;
}

@Injectable({ providedIn: 'root' })
export class Niha0JarvisService {
  private readonly localeId = inject(LOCALE_ID, { optional: true });
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  readonly state = signal<JarvisServiceState>('idle');
  readonly lastTranscript = signal('');
  readonly lastReply = signal('');
  readonly lang = signal<JarvisLang>(detectJarvisLang(this.collectLangSignals(), 'fr'));
  readonly emotion = signal<JarvisEmotion>('calm');
  readonly muted = signal(false);
  /** Entité visée par le dernier cerceau/carte cliqué (agent, chef, assistant…). */
  readonly scopedCode = signal<string | null>(null);

  private port: Niha0JarvisPort | null = null;
  private llm: JarvisLlmConfig | null = null;
  private keyListener: ((event: KeyboardEvent) => void) | null = null;
  private agentsCache: JarvisAgentRef[] | null = null;
  private agentsLoading: Promise<readonly JarvisAgentRef[]> | null = null;
  private readonly voice = new JarvisVoiceIO({
    onCommand: (text) => this.hear(text),
    onState: (s) => this.state.set(s),
    onError: () => this.state.set('error'),
    getLang: () => this.lang(),
  });

  constructor() {
    void this.probeKeyboardLayout();
  }

  // ── Langue hôte ──────────────────────────────────────────────────────────

  private collectLangSignals(): JarvisLanguageSignals {
    let stored: string | null = null;
    try {
      stored =
        typeof localStorage !== 'undefined' ? localStorage.getItem(JARVIS_LANG_STORAGE_KEY) : null;
    } catch {
      stored = null;
    }
    return {
      stored,
      browserLanguages: typeof navigator !== 'undefined' ? navigator.languages : undefined,
      osLocale:
        typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().locale : null,
      sessionLocale:
        this.localeId ??
        (typeof document !== 'undefined' ? document.documentElement.lang : null),
    };
  }

  private hasLangSignal(): boolean {
    const signals = this.collectLangSignals();
    return Boolean(
      signals.stored ||
        signals.browserLanguages?.length ||
        signals.osLocale ||
        signals.sessionLocale,
    );
  }

  private async probeKeyboardLayout(): Promise<void> {
    try {
      const keyboard = (
        navigator as Navigator & {
          keyboard?: { getLayoutMap?: () => Promise<ReadonlyMap<string, string>> };
        }
      ).keyboard;
      if (!keyboard?.getLayoutMap || this.hasLangSignal()) return;
      const fromKeyboard = jarvisLangFromLocale(
        detectJarvisKeyboardLayout(await keyboard.getLayoutMap()),
      );
      if (fromKeyboard) this.lang.set(fromKeyboard);
    } catch {
      /* clavier indisponible : la détection synchrone suffit */
    }
  }

  setLang(lang: JarvisLang): void {
    this.lang.set(lang);
    try {
      localStorage.setItem(JARVIS_LANG_STORAGE_KEY, lang);
    } catch {
      /* stockage indisponible : choix pour la session courante seulement */
    }
  }

  // ── Branchements hôtes ───────────────────────────────────────────────────

  attach(port: Niha0JarvisPort): void {
    this.port = port;
  }

  detach(): void {
    this.voice.stop();
    this.unbindToggleKey();
    this.port = null;
  }

  configureLlm(config: JarvisLlmConfig | null): void {
    this.llm = config;
  }

  setMuted(muted: boolean): void {
    this.muted.set(muted);
    if (muted) this.voice.cancelSpeak();
  }

  /** Scope Jarvis sur une entité (cerceau 3D, carte agent, assistant…). */
  scopeTo(code: string | null): void {
    this.scopedCode.set(code);
  }

  bindToggleKey(): void {
    if (this.keyListener || typeof window === 'undefined') return;
    this.keyListener = (event: KeyboardEvent): void => {
      if (!event.altKey || event.code !== 'KeyJ' || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      this.toggleVoice();
    };
    window.addEventListener('keydown', this.keyListener);
  }

  private unbindToggleKey(): void {
    if (this.keyListener && typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.keyListener);
    }
    this.keyListener = null;
  }

  toggleVoice(): boolean {
    return this.toggleVoiceMode() === 'on';
  }

  toggleVoiceMode(): 'on' | 'off' | 'unsupported' {
    if (this.voice.activeMode !== 'off') {
      this.voice.stop();
      return 'off';
    }
    return this.voice.startWakeLoop() ? 'on' : 'unsupported';
  }

  speakText(text: string): boolean {
    if (this.muted()) return false;
    return this.voice.speak(text, { emotion: this.emotion(), lang: this.lang() });
  }

  /**
   * Clic sur le cerceau/carte d'une entité : scope + bascule l'écoute,
   * salut vocal à l'activation (« À votre disposition, monsieur. <agent> »).
   */
  activateFromClick(scopedCode?: string | null, scopedLabel?: string | null): 'on' | 'off' | 'unsupported' {
    if (scopedCode) this.scopedCode.set(scopedCode);
    const mode = this.toggleVoiceMode();
    if (mode === 'on') {
      const label =
        scopedLabel ??
        (scopedCode ? this.peekAgentLabel(scopedCode) : null);
      this.speakText(jarvisClickGreeting(this.lang(), label));
    } else if (mode === 'unsupported') {
      this.speakText(
        this.lang() === 'en'
          ? 'Voice recognition is unavailable in this browser, sir.'
          : 'Reconnaissance vocale indisponible dans ce navigateur, monsieur.',
      );
    }
    return mode;
  }

  startWakeWord(): boolean {
    return this.voice.startWakeLoop();
  }

  stopVoice(): void {
    this.voice.stop();
  }

  // ── Catalogue d'agents ───────────────────────────────────────────────────

  private peekAgentLabel(code: string): string | null {
    const fromPort = this.port?.agents().find((a) => a.code === code);
    const fromCache = this.agentsCache?.find((a) => a.code === code);
    return fromPort?.name ?? fromCache?.name ?? code;
  }

  private async resolveAgents(): Promise<readonly JarvisAgentRef[]> {
    const fromPort = this.port?.agents() ?? [];
    if (fromPort.length > 0) return fromPort;
    if (this.agentsCache && this.agentsCache.length > 0) return this.agentsCache;
    if (!this.agentsLoading) {
      this.agentsLoading = firstValueFrom(this.api.getAgents())
        .then((list) => {
          this.agentsCache = list.map(agentToJarvisRef);
          return this.agentsCache;
        })
        .catch(() => [] as JarvisAgentRef[])
        .finally(() => {
          this.agentsLoading = null;
        });
    }
    return this.agentsLoading;
  }

  private focusAgent(code: string): void {
    if (this.port) {
      this.port.focusAgent(code);
      return;
    }
    void this.router.navigateByUrl(`/app/ai-office?agent=${encodeURIComponent(code)}`).catch(() => undefined);
  }

  // ── Conversation ─────────────────────────────────────────────────────────

  /** Point d'entrée voix/tchat : comprend, agit, répond (parle sauf speak:false). */
  async hear(rawText: string, opts?: { speak?: boolean }): Promise<string> {
    const text = rawText.trim();
    if (!text) return '';

    this.state.set('thinking');
    this.lastTranscript.set(text);

    const agents = await this.resolveAgents();
    const parsed = parseJarvisCommand(text, {
      agents,
      lang: this.lang(),
      emotion: this.emotion(),
      lastReply: this.lastReply() || undefined,
      scopedCode: this.scopedCode(),
      currentCode: this.port?.currentAgentCode() ?? this.scopedCode(),
    });
    this.lang.set(parsed.lang);
    if (parsed.intent.kind === 'set-lang') this.setLang(parsed.lang);
    this.emotion.set(parsed.emotion);
    const { intent } = parsed;
    let reply = parsed.reply;

    switch (intent.kind) {
      case 'stop-speaking':
        this.voice.cancelSpeak();
        this.state.set('idle');
        return '';
      case 'focus':
      case 'describe':
      case 'next':
      case 'prev':
        this.scopedCode.set(intent.code);
        this.focusAgent(intent.code);
        break;
      case 'repeat':
        reply = this.lastReply();
        break;
      case 'unknown':
        if (this.llm) {
          const llmReply = await this.askLlm(text, agents);
          if (llmReply) reply = llmReply;
        }
        break;
      default:
        break;
    }

    if (reply) this.lastReply.set(reply);
    const spoken =
      reply !== '' && opts?.speak !== false && !this.muted()
        ? this.voice.speak(reply, { emotion: parsed.emotion, lang: parsed.lang })
        : false;
    if (!spoken) this.state.set('idle');
    return reply;
  }

  private async askLlm(message: string, agents: readonly JarvisAgentRef[]): Promise<string> {
    if (!this.llm) return '';
    try {
      const timeoutMs = this.llm.timeoutMs ?? 8000;
      const controller =
        typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
          ? AbortSignal.timeout(timeoutMs)
          : undefined;
      const response = await fetch(this.llm.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message,
          context: {
            lang: this.lang(),
            agentCount: agents.length,
            scopedCode: this.scopedCode(),
            currentCode: this.port?.currentAgentCode() ?? null,
          },
        }),
        signal: controller,
      });
      if (!response.ok) return '';
      const data = (await response.json().catch(() => null)) as {
        reply?: unknown;
        response?: unknown;
        text?: unknown;
      } | null;
      const candidate = data?.reply ?? data?.response ?? data?.text;
      return typeof candidate === 'string' ? candidate.trim() : '';
    } catch {
      return '';
    }
  }
}
