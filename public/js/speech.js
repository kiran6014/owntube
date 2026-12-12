// Reading French text aloud, for word lookups, "Listen" and dictation.
//
// Voices come from "providers". The built-in one uses the browser's own
// speech (Web Speech API), which needs no setup: Edge on Windows has natural
// French voices, iPad/iPhone have Amélie and Thomas, Chrome has Google français.
//
// Hook for a better voice later (Piper, Kokoro or another local engine):
// call registerProvider({ id, label, available, voices, speak, stop }) where
//   available(): Promise<boolean>
//   voices(): Promise<[{ id, label }]>
//   speak(text, { voiceId, rate }): Promise<void>   (resolves when finished)
//   stop(): void
// For example a provider that fetches a WAV from a local Piper server and
// plays it with new Audio(). The dictation page lists every available provider.
import { prefs } from './ui.js';

const providers = new Map();

export function registerProvider(p) {
  providers.set(p.id, p);
}

// ---------- browser voice (Web Speech API) ----------
const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;

function frenchVoices() {
  if (!synth) return [];
  return synth
    .getVoices()
    .filter((v) => /^fr([-_]|$)/i.test(v.lang))
    .sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
}
// Natural/online voices first, then France French.
const score = (v) => (/natural|online|premium|enhanced|neural/i.test(v.name) ? 2 : 0) + (/fr[-_]FR/i.test(v.lang) ? 1 : 0);

function loadVoices() {
  if (!synth) return Promise.resolve([]);
  const now = frenchVoices();
  if (now.length) return Promise.resolve(now);
  // Chrome and Edge load voices a moment after the page.
  return new Promise((resolve) => {
    const done = () => resolve(frenchVoices());
    synth.addEventListener?.('voiceschanged', done, { once: true });
    setTimeout(done, 1500);
  });
}

registerProvider({
  id: 'browser',
  label: 'Browser voice',
  available: async () => Boolean(synth) && (await loadVoices()).length > 0,
  voices: async () => (await loadVoices()).map((v) => ({ id: v.voiceURI, label: `${v.name} (${v.lang})` })),
  speak: (text, { voiceId, rate = 1 } = {}) =>
    new Promise((resolve, reject) => {
      if (!synth) return reject(new Error('This browser cannot read text aloud.'));
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const voices = frenchVoices();
      const voice = voices.find((v) => v.voiceURI === voiceId) || voices[0];
      if (voice) u.voice = voice;
      u.lang = voice?.lang || 'fr-FR';
      u.rate = rate;
      u.onend = () => resolve();
      u.onerror = (e) => (e.error === 'interrupted' || e.error === 'canceled' ? resolve() : reject(new Error(`The voice stopped: ${e.error}`)));
      synth.speak(u);
    }),
  stop: () => synth?.cancel(),
});

// ---------- what the pages use ----------
let current = null;

export const SPEEDS = { normal: 0.95, slow: 0.65 };

export function voiceSettings() {
  return { provider: prefs.get('voiceProvider', 'browser'), voiceId: prefs.get('voiceId', ''), speed: prefs.get('voiceSpeed', 'normal') };
}
export function saveVoiceSettings(s) {
  if (s.provider !== undefined) prefs.set('voiceProvider', s.provider);
  if (s.voiceId !== undefined) prefs.set('voiceId', s.voiceId);
  if (s.speed !== undefined) prefs.set('voiceSpeed', s.speed);
}

/** Providers that work in this browser: [{ id, label, voices }]. */
export async function availableVoices() {
  const out = [];
  for (const p of providers.values()) {
    try {
      if (await p.available()) out.push({ id: p.id, label: p.label, voices: await p.voices() });
    } catch {
      /* provider not usable here */
    }
  }
  return out;
}

/** Says the text with the chosen voice. slow: true uses the slow speed. */
export async function speak(text, { slow = false } = {}) {
  const s = voiceSettings();
  const p = providers.get(s.provider) || providers.get('browser');
  stop();
  current = p;
  const rate = slow ? SPEEDS.slow : SPEEDS[s.speed] || SPEEDS.normal;
  await p.speak(text, { voiceId: s.voiceId, rate });
}

export function stop() {
  for (const p of providers.values()) p.stop();
  current = null;
}

export const canSpeak = () => Boolean(synth) || providers.size > 1;
export const speaking = () => current !== null;

/** Splits a sentence into short groups of words, the way a dictation is read. */
export function phrases(sentence) {
  const parts = sentence.split(/(?<=[,;:])\s+/);
  const out = [];
  for (const part of parts) {
    const w = part.split(/\s+/);
    for (let i = 0; i < w.length; i += 6) {
      const chunk = w.slice(i, i + 6);
      // don't leave a lonely word at the end
      if (w.length - (i + 6) > 0 && w.length - (i + 6) < 3) {
        out.push(w.slice(i).join(' '));
        break;
      }
      out.push(chunk.join(' '));
    }
  }
  return out.filter(Boolean);
}
