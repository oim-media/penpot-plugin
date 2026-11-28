/**
 * @license
 * Copyright (c) 2026 Xue Studios LLC
 * SPDX-License-Identifier: Apache-2.0
 */

export interface SupportedLanguage {
  code: string;
  name: string;
  nativeName: string;
}

export const SUPPORTED_LANGUAGES: SupportedLanguage[] = [
  { code: 'es', name: 'Spanish', nativeName: 'Español' },
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'fr', name: 'French', nativeName: 'Français' },
  { code: 'de', name: 'German', nativeName: 'Deutsch' },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português' },
  { code: 'it', name: 'Italian', nativeName: 'Italiano' },
  { code: 'ja', name: 'Japanese', nativeName: '日本語' },
  { code: 'zh', name: 'Chinese', nativeName: '中文' },
  { code: 'ko', name: 'Korean', nativeName: '한국어' },
  { code: 'ru', name: 'Russian', nativeName: 'Русский' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'nl', name: 'Dutch', nativeName: 'Nederlands' },
  { code: 'pl', name: 'Polish', nativeName: 'Polski' },
  { code: 'tr', name: 'Turkish', nativeName: 'Türkçe' },
  { code: 'id', name: 'Indonesian', nativeName: 'Bahasa Indonesia' },
  { code: 'vi', name: 'Vietnamese', nativeName: 'Tiếng Việt' },
  { code: 'th', name: 'Thai', nativeName: 'ไทย' },
];

export function getLanguageName(code: string): string {
  const normalized = (code || '').toLowerCase().trim();
  const match = SUPPORTED_LANGUAGES.find((l) => l.code === normalized);
  return match ? `${match.nativeName} (${match.code.toUpperCase()})` : code.toUpperCase();
}

/**
 * Retorna los idiomas disponibles para agregar, excluyendo el idioma base y los que ya están activos.
 */
export function getAvailableLanguages(baseLang: string, activeLangs: string[]): SupportedLanguage[] {
  const normalizedBase = (baseLang || '').toLowerCase().trim();
  const activeSet = new Set(activeLangs.map((l) => (l || '').toLowerCase().trim()));
  activeSet.add(normalizedBase);

  return SUPPORTED_LANGUAGES.filter((lang) => !activeSet.has(lang.code));
}

const EN_WORDS = new Set([
  'the', 'and', 'of', 'to', 'in', 'is', 'you', 'that', 'it', 'he', 'was', 'for', 'on', 'are',
  'as', 'with', 'his', 'they', 'at', 'be', 'this', 'have', 'from', 'or', 'one', 'by', 'word',
  'but', 'not', 'what', 'all', 'were', 'we', 'when', 'your', 'can', 'there', 'use', 'an',
  'each', 'which', 'she', 'do', 'how', 'their', 'if', 'will', 'up', 'other', 'about', 'out',
  'many', 'then', 'them', 'these', 'so', 'some', 'her', 'would', 'make', 'like', 'into', 'time',
  'has', 'look', 'two', 'more', 'write', 'go', 'see', 'number', 'way', 'could', 'people', 'my',
  'than', 'first', 'water', 'been', 'call', 'who', 'its', 'now', 'find', 'long', 'down', 'day',
  'did', 'get', 'come', 'made', 'may', 'part', 'media', 'visual', 'interactive', 'experience',
  'responsive', 'standard', 'explore', 'studio', 'button', 'headline', 'title', 'tag', 'test',
  'campaign', 'start', 'learn', 'more', 'click', 'here', 'read', 'subscribe', 'submit', 'save',
]);

const ES_WORDS = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del', 'en', 'y', 'e', 'o', 'u',
  'pero', 'por', 'para', 'con', 'sin', 'sobre', 'este', 'esta', 'estos', 'estas', 'ese', 'esa',
  'esos', 'esas', 'aquel', 'aquella', 'que', 'como', 'más', 'mas', 'cuando', 'donde', 'donde',
  'quien', 'quienes', 'su', 'sus', 'mi', 'mis', 'tu', 'tus', 'nuestro', 'nuestra', 'nuestros',
  'imagen', 'interactiva', 'interactivo', 'diseño', 'texto', 'estudio', 'explorar', 'aprender',
  'hacer', 'crear', 'guardar', 'enviar', 'bienvenido', 'inicio', 'contacto', 'acerca', 'campaña',
]);

const FR_WORDS = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'de', 'du', 'et', 'en', 'est', 'pour', 'dans', 'par',
  'sur', 'avec', 'ce', 'cette', 'ces', 'qui', 'que', 'quoi', 'dont', 'où', 'plus', 'comme', 'mais',
]);

const DE_WORDS = new Set([
  'der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einer', 'eines', 'einem', 'einen',
  'und', 'in', 'von', 'zu', 'mit', 'auf', 'ist', 'im', 'nicht', 'sie', 'es', 'für', 'an', 'als',
]);

/**
 * Detecta de forma heurística el idioma predominante a partir de un listado de textos.
 * Por defecto devuelve 'es' si no hay suficiente evidencia para otro idioma.
 */
export function detectLanguageFromTexts(texts: string[]): string {
  if (!texts || texts.length === 0) return 'es';

  const fullText = texts.join(' ').trim();
  if (!fullText) return 'es';

  // Detección de caracteres CJK
  if (/[\u3040-\u309F\u30A0-\u30FF]/.test(fullText)) {
    return 'ja';
  }
  if (/[\u4E00-\u9FFF]/.test(fullText)) {
    return 'zh';
  }

  // Tokenizar palabras en caracteres latinos
  const words = fullText
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 2);

  if (words.length === 0) return 'es';

  let enScore = 0;
  let esScore = 0;
  let frScore = 0;
  let deScore = 0;

  for (const w of words) {
    if (EN_WORDS.has(w)) enScore += 1;
    if (ES_WORDS.has(w)) esScore += 1;
    if (FR_WORDS.has(w)) frScore += 1;
    if (DE_WORDS.has(w)) deScore += 1;
  }

  const scores = [
    { lang: 'en', score: enScore },
    { lang: 'es', score: esScore },
    { lang: 'fr', score: frScore },
    { lang: 'de', score: deScore },
  ].sort((a, b) => b.score - a.score);

  if (scores[0].score > 0 && scores[0].score > (scores[1]?.score ?? 0)) {
    return scores[0].lang;
  }

  return 'es';
}
