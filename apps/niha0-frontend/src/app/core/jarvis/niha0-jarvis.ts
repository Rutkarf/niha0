/**
 * Jarvis Niha0 — cerveau local, sans visuel propre.
 *
 * Un Jarvis par entité créée dans Niha0 : chaque agent IA (bureau 3D, carte,
 * définition installée) et chaque assistant IA (CEO staff, mezzanine, chat)
 * porte son cerceau ; le clic dessus scope Jarvis sur cette entité
 * (`scopedCode`), puis la conversation suit « Jarvis, … ».
 *
 * Détection de langue sur l'hôte : choix stocké → navigateur → OS →
 * session (LOCALE_ID) → clavier AZERTY/QWERTY → défaut 'fr' (UI Niha0 FR).
 * Les effets scène passent par `Niha0JarvisPort`, branché par les hôtes
 * (AI Office 3D, cartes agent, chat) sur leurs API existantes.
 */
import type { Agent } from '../api/api.models';

export type JarvisLang = 'fr' | 'en';
export type JarvisEmotion = 'calm' | 'enthusiastic' | 'tired' | 'annoyed';

export const JARVIS_LANG_STORAGE_KEY = 'niha0-jarvis-lang';
export const JARVIS_WAKE_WORDS: readonly string[] = ['jarvis'];

/** Référence minimale d'un agent/assistant pour le cerveau local. */
export interface JarvisAgentRef {
  code: string;
  name: string;
  domain: string;
  description: string;
  mission: string;
  status: string;
}

export function agentToJarvisRef(agent: Agent): JarvisAgentRef {
  return {
    code: agent.code,
    name: agent.name,
    domain: agent.domain,
    description: agent.description ?? '',
    mission: agent.mission ?? '',
    status: agent.status ?? '',
  };
}

/** Port scène branché par les hôtes sur leurs API existantes. */
export interface Niha0JarvisPort {
  agents(): readonly JarvisAgentRef[];
  focusAgent(code: string): void;
  currentAgentCode(): string | null;
}

export interface JarvisContext {
  agents: readonly JarvisAgentRef[];
  lang: JarvisLang;
  emotion: JarvisEmotion;
  lastReply?: string;
  /** Entité cliquée (cerceau 3D / carte) : cible des commandes sans nom. */
  scopedCode: string | null;
  currentCode: string | null;
  now?: Date;
}

export type JarvisIntent =
  | { kind: 'greet' }
  | { kind: 'present' }
  | { kind: 'help' }
  | { kind: 'status' }
  | { kind: 'describe'; code: string }
  | { kind: 'focus'; code: string }
  | { kind: 'next'; code: string }
  | { kind: 'prev'; code: string }
  | { kind: 'announce'; text: string }
  | { kind: 'repeat' }
  | { kind: 'time' }
  | { kind: 'set-lang'; lang: JarvisLang }
  | { kind: 'stop-speaking' }
  | { kind: 'unknown' };

export interface JarvisParseResult {
  intent: JarvisIntent;
  reply: string;
  lang: JarvisLang;
  emotion: JarvisEmotion;
}

// ── Langue de l'utilisateur (hôte) ─────────────────────────────────────────

export interface JarvisLanguageSignals {
  stored?: string | null;
  browserLanguages?: readonly string[];
  osLocale?: string | null;
  sessionLocale?: string | null;
  keyboardLayout?: string | null;
}

export function jarvisLangFromLocale(locale: string | null | undefined): JarvisLang | null {
  if (!locale) return null;
  const primary = locale.toLowerCase().replace(/_/g, '-').split('-')[0];
  if (primary === 'fr') return 'fr';
  if (primary === 'en') return 'en';
  return null;
}

export function detectJarvisLang(
  signals: JarvisLanguageSignals,
  fallback: JarvisLang = 'fr',
): JarvisLang {
  const stored = jarvisLangFromLocale(signals.stored);
  if (stored) return stored;
  for (const candidate of signals.browserLanguages ?? []) {
    const fromBrowser = jarvisLangFromLocale(candidate);
    if (fromBrowser) return fromBrowser;
  }
  const fromOs = jarvisLangFromLocale(signals.osLocale);
  if (fromOs) return fromOs;
  const fromSession = jarvisLangFromLocale(signals.sessionLocale);
  if (fromSession) return fromSession;
  const fromKeyboard = jarvisLangFromLocale(signals.keyboardLayout);
  if (fromKeyboard) return fromKeyboard;
  return fallback;
}

export function detectJarvisKeyboardLayout(
  map: ReadonlyMap<string, string> | Record<string, string>,
): string | null {
  const get = (code: string): string | undefined =>
    map instanceof Map ? map.get(code) : (map as Record<string, string>)[code];
  const keyQ = get('KeyQ')?.toLowerCase();
  const keyW = get('KeyW')?.toLowerCase();
  const keyA = get('KeyA')?.toLowerCase();
  if (keyQ === 'a' && keyW === 'z' && keyA === 'q') return 'fr';
  if (keyQ === 'q' && keyW === 'w' && keyA === 'a') return 'en';
  return null;
}

// ── Texte ───────────────────────────────────────────────────────────────────

export function normalizeJarvisText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’']/g, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Un message de chat ne parle à Jarvis que s'il commence par son nom. */
export function isJarvisChatCommand(text: string): boolean {
  return normalizeJarvisText(text).split(' ')[0] === 'jarvis';
}

const STOPWORDS = new Set([
  'le', 'la', 'les', 'de', 'des', 'du', 'un', 'une', 'et', 'en', 'au', 'aux', 'a',
  'the', 'of', 'and', 'to', 'on', 'in', 'is', 'me', 'moi', 'je', 'tu', 'il',
  'jarvis', 'niha0', 'agent', 'agents', 'assistant', 'assistante',
  'montre', 'affiche', 'show', 'focus', 'selectionne', 'select', 'ouvre', 'open',
  'zoom', 'vais', 'go', 'va', 'ou', 'est', 'se', 'trouve', 'localise',
  'dis', 'dit', 'tell', 'parle', 'about', 'decris', 'describe', 'details',
  'quel', 'quelle', 'quelles', 'which', 'what', 'find', 'trouve',
  'cet', 'cette', 'celui', 'celui-ci', 'lui', 'lequel',
]);

function splitCamel(text: string): string {
  return text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
}

function tokenize(text: string): string[] {
  return normalizeJarvisText(splitCamel(text)).split(' ').filter(Boolean);
}

function stem(token: string): string {
  return token.length > 3 && token.endsWith('s') ? token.slice(0, -1) : token;
}

function findAgent(normalizedText: string, agents: readonly JarvisAgentRef[]): JarvisAgentRef | null {
  const wanted = new Set(
    normalizedText.split(' ').filter((t) => t && !STOPWORDS.has(t) && !STOPWORDS.has(stem(t))),
  );
  if (wanted.size === 0) return null;
  let best: JarvisAgentRef | null = null;
  let bestScore = 0;
  for (const agent of agents) {
    const hay = new Set<string>();
    for (const token of tokenize(`${agent.code} ${agent.name} ${agent.domain}`)) {
      hay.add(token);
      hay.add(stem(token));
    }
    let score = 0;
    for (const token of wanted) {
      if (hay.has(token) || hay.has(stem(token))) score += 1;
    }
    if (normalizeJarvisText(agent.code) && normalizedText.includes(normalizeJarvisText(agent.code))) {
      score += 5;
    }
    if (score > bestScore) {
      bestScore = score;
      best = agent;
    }
  }
  return bestScore >= 1 ? best : null;
}

export function detectJarvisEmotion(normalized: string): JarvisEmotion | null {
  if (/(enthousi|excited|excit|avec joie|joyeusement)/.test(normalized)) return 'enthusiastic';
  if (/(fatigue|tired|exhaust|epuise)/.test(normalized)) return 'tired';
  if (/(enerve|angry|furious)/.test(normalized)) return 'annoyed';
  if (/(chuchot|whisper)/.test(normalized)) return 'tired';
  return null;
}

// ── Réponses ────────────────────────────────────────────────────────────────

const STATUS_LABEL_FR: Record<string, string> = {
  AVAILABLE: 'disponibles',
  IDLE: 'au repos',
  BUSY: 'occupés',
  WORKING: 'au travail',
  WAITING_APPROVAL: 'en attente de validation',
  VALIDATION: 'en validation',
  ERROR: 'en erreur',
  OFFLINE: 'hors ligne',
};

const STATUS_LABEL_EN: Record<string, string> = {
  AVAILABLE: 'available',
  IDLE: 'idle',
  BUSY: 'busy',
  WORKING: 'working',
  WAITING_APPROVAL: 'waiting for approval',
  VALIDATION: 'in validation',
  ERROR: 'in error',
  OFFLINE: 'offline',
};

function statusCounts(agents: readonly JarvisAgentRef[], lang: JarvisLang): string {
  const counts = new Map<string, number>();
  for (const agent of agents) {
    const key = (agent.status || 'AVAILABLE').toUpperCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const labels = lang === 'en' ? STATUS_LABEL_EN : STATUS_LABEL_FR;
  return [...counts.entries()]
    .map(([status, count]) => `${count} ${labels[status] ?? status.toLowerCase()}`)
    .join(', ');
}

function agentLine(agent: JarvisAgentRef, lang: JarvisLang): string {
  const status = lang === 'en'
    ? (STATUS_LABEL_EN[agent.status.toUpperCase()] ?? agent.status.toLowerCase())
    : (STATUS_LABEL_FR[agent.status.toUpperCase()] ?? agent.status.toLowerCase());
  return lang === 'en'
    ? `${agent.name} (${agent.code}) — ${agent.domain}, ${status}`
    : `${agent.name} (${agent.code}) — ${agent.domain}, ${status}`;
}

function describeReply(agent: JarvisAgentRef, lang: JarvisLang): string {
  const parts = [agentLine(agent, lang)];
  if (agent.mission) parts.push(agent.mission);
  if (agent.description && agent.description !== agent.mission) parts.push(agent.description);
  return parts.join('. ') + '.';
}

function statusReply(ctx: JarvisContext, lang: JarvisLang): string {
  const base =
    lang === 'en'
      ? `Nihao office: ${ctx.agents.length} agents, sir. ${statusCounts(ctx.agents, lang)}.`
      : `Bureau Nihao : ${ctx.agents.length} agents, monsieur. ${statusCounts(ctx.agents, lang)}.`;
  const scoped = ctx.scopedCode ? ctx.agents.find((a) => a.code === ctx.scopedCode) : undefined;
  if (!scoped) return base;
  return lang === 'en'
    ? `${base} You are with ${agentLine(scoped, lang)}.`
    : `${base} Vous êtes sur ${agentLine(scoped, lang)}.`;
}

function helpReply(lang: JarvisLang): string {
  return lang === 'en'
    ? 'Say my name, then: show agent…, describe…, next agent, status. Click an agent’s hoop or card to scope me to it. I can also speak with enthusiasm, or answer in French. Sir.'
    : 'Dites mon nom, puis : « montre l’agent… », « décris… », « agent suivant », « bilan ». Cliquez le cerceau d’un agent ou sa carte pour me cibler dessus. Je peux aussi parler avec enthousiasme, ou répondre en anglais. Monsieur.';
}

function unknownReply(lang: JarvisLang): string {
  return lang === 'en'
    ? 'I did not quite catch that, sir. Try “show the accounting agent”, “status”, or say “help”.'
    : 'Je n’ai pas bien saisi, monsieur. Essayez « montre l’agent comptabilité », « bilan », ou dites « aide ».';
}

function cleanAnnounceText(raw: string): string {
  let text = raw.trim();
  text = text.replace(/^jarvis[\s,]+/i, '');
  text = text.replace(/\s+(avec (beaucoup d')?enthousiasme|with enthusiasm|enthusiastically)\s*\.?$/i, '');
  text = text.replace(/\s+(comme si tu étais (fatigué|énervé|enthousiaste).*)$/i, '');
  text = text.replace(/[.\s]+$/, '');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function jarvisNeighborAgent(
  direction: 'next' | 'prev',
  agents: readonly JarvisAgentRef[],
  currentCode: string | null,
): JarvisAgentRef | null {
  if (agents.length === 0) return null;
  const idx = currentCode ? agents.findIndex((a) => a.code === currentCode) : -1;
  if (idx < 0) return agents[0] ?? null;
  const step = direction === 'next' ? 1 : -1;
  const len = agents.length;
  return agents[((idx + step) % len + len) % len] ?? null;
}

/** Parse une commande Jarvis Niha0 (voix ou tchat) en intent + réponse. */
export function parseJarvisCommand(rawText: string, ctx: JarvisContext): JarvisParseResult {
  const raw = rawText.trim();
  let lang: JarvisLang = ctx.lang;
  let emotion: JarvisEmotion = ctx.emotion;
  let n = normalizeJarvisText(raw);

  const finish = (intent: JarvisIntent, reply: string): JarvisParseResult => ({
    intent,
    reply,
    lang,
    emotion,
  });

  if (!raw) return finish({ kind: 'unknown' }, unknownReply(lang));

  if (/\b(stop|tais toi|taisez vous|silence|arrete de parler|be quiet|shut up)\b/.test(n)) {
    return finish({ kind: 'stop-speaking' }, '');
  }

  const langMatch = n.match(/(en anglais|in english|parle anglais|speak english)\b/)
    ? ('en' as JarvisLang)
    : n.match(/(en francais|in french|parle francais|speak french)\b/)
      ? ('fr' as JarvisLang)
      : null;
  if (langMatch) {
    lang = langMatch;
    n = n
      .replace(/en anglais|in english|parle anglais|speak english/g, ' ')
      .replace(/en francais|in french|parle francais|speak french/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const rest = n.replace(/jarvis/g, '').trim();
    if (!rest || (/^(reponds|repond|dis|dit|parle|respond|answer|say|mets|passe)/.test(rest) && rest.split(' ').length <= 3)) {
      return finish(
        { kind: 'set-lang', lang },
        lang === 'en' ? 'Very well, sir. English it is.' : 'Très bien, monsieur. En français.',
      );
    }
  }

  const detectedEmotion = detectJarvisEmotion(n);
  if (detectedEmotion) emotion = detectedEmotion;

  const announce = raw.match(/annonce(?:-moi|-le| me| nous)?(?:\s+que|\s+that)?\s+(.+)/is);
  if (announce?.[1]) {
    const text = cleanAnnounceText(announce[1]);
    if (text) {
      const spoken =
        lang === 'fr' && !/^monsieur/i.test(text)
          ? `Monsieur, ${text.charAt(0).toLowerCase()}${text.slice(1)}.`
          : `${text}.`;
      return finish({ kind: 'announce', text: spoken }, spoken);
    }
  }

  if (
    detectedEmotion &&
    ctx.lastReply &&
    /(meme chose|meme phrase|redis|repeat|say it again|dis la|avec enthousiasme|fatigue|enerve)/.test(n)
  ) {
    return finish({ kind: 'repeat' }, ctx.lastReply);
  }

  if (/(quelle heure|what time|quel jour|what day|date du jour|what.*date)/.test(n)) {
    const now = ctx.now ?? new Date();
    const locale = lang === 'en' ? 'en-GB' : 'fr-FR';
    const reply =
      lang === 'en'
        ? `It is ${new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(now)}, sir, ${new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(now)}.`
        : `Il est ${new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(now)}, monsieur, ${new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(now)}.`;
    return finish({ kind: 'time' }, reply);
  }

  if (/(presente toi|qui es tu|who are you|introduce yourself)/.test(n)) {
    return finish(
      { kind: 'present' },
      lang === 'en'
        ? 'I am Jarvis, assistant to the Nihao agents, sir. Every agent and assistant carries my hoop — click one, or talk to me here. At your service.'
        : 'Je suis Jarvis, l’assistant des agents Nihao, monsieur. Chaque agent et chaque assistant porte mon cerceau — cliquez-en un, ou parlez-moi ici. À votre disposition.',
    );
  }

  if (/(aide|help|que peux tu faire|what can you do|commandes|fonctions)/.test(n)) {
    return finish({ kind: 'help' }, helpReply(lang));
  }

  const shortText = n.replace(/jarvis/g, '').trim();

  if (/^(bonjour|salut|bonsoir|hello|hi|hey)\b/.test(shortText) && shortText.split(' ').length <= 3) {
    return finish(
      { kind: 'greet' },
      lang === 'en' ? 'At your service, sir.' : 'À votre disposition, monsieur.',
    );
  }

  if (/(bilan|statut|status|combien|ou en est|recap|resume des agents)/.test(n) && !/(montre|focus)/.test(n)) {
    return finish({ kind: 'status' }, statusReply(ctx, lang));
  }

  const neighborDirection: 'next' | 'prev' | null =
    /(suivant|next)/.test(n) && /(agent|assistant)/.test(n)
      ? 'next'
      : /(precedent|previous)/.test(n) && /(agent|assistant)/.test(n)
        ? 'prev'
        : null;
  if (neighborDirection) {
    const neighbor = jarvisNeighborAgent(
      neighborDirection,
      ctx.agents,
      ctx.currentCode ?? ctx.scopedCode,
    );
    if (neighbor) {
      return finish(
        { kind: neighborDirection, code: neighbor.code },
        lang === 'en'
          ? `Next stop, sir: ${agentLine(neighbor, lang)}.`
          : `Prochain arrêt, monsieur : ${agentLine(neighbor, lang)}.`,
      );
    }
  }

  const matched = findAgent(n, ctx.agents);
  const scopedAgent = ctx.scopedCode
    ? ctx.agents.find((a) => a.code === ctx.scopedCode)
    : undefined;
  const pronouncesScoped = /(cet agent|cet assistant|celui-ci|celui la|lui|le|elle|this agent|this one|him|her)/.test(n);
  const target = matched ?? (pronouncesScoped ? scopedAgent : undefined);

  if (target && /(decris|describe|details|parle moi de|tell me about|c.est quoi|what is|qui est|who is)/.test(n)) {
    return finish({ kind: 'describe', code: target.code }, describeReply(target, lang));
  }

  const focusVerb = /(montre|affiche|focus|selectionne|select|zoom|ouvre|open|va a|go to|localise|ou est|where is|amene|emmene)/.test(n);
  const bareMention = shortText.length > 0 && shortText.split(' ').length <= 6 && !!target;
  if (target && (focusVerb || bareMention)) {
    return finish(
      { kind: 'focus', code: target.code },
      lang === 'en'
        ? `On it, sir. ${agentLine(target, lang)}.`
        : `Bien reçu, monsieur. ${agentLine(target, lang)}.`,
    );
  }

  if (target && /(parle|dis|raconte|tell|say)/.test(n)) {
    return finish({ kind: 'describe', code: target.code }, describeReply(target, lang));
  }

  return finish({ kind: 'unknown' }, unknownReply(lang));
}

/** Salut au clic sur le cerceau d'une entité (scopé ou global). */
export function jarvisClickGreeting(
  lang: JarvisLang,
  scopedLabel: string | null | undefined,
): string {
  const base = lang === 'en' ? 'At your service, sir.' : 'À votre disposition, monsieur.';
  if (!scopedLabel) return base;
  return lang === 'en' ? `${base} ${scopedLabel}.` : `${base} ${scopedLabel}.`;
}
