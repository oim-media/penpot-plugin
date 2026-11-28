/**
 * @license
 * Copyright (c) 2026 Xue Studios LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect } from 'vitest';
import { detectLanguageFromTexts, getLanguageName, getAvailableLanguages, SUPPORTED_LANGUAGES } from './lang';

describe('Language Utilities (src/ui/lang.ts)', () => {
  it('contains the official list of supported languages', () => {
    expect(SUPPORTED_LANGUAGES.map((l) => l.code)).toEqual([
      'es', 'en', 'fr', 'de', 'pt', 'it', 'ja', 'zh', 'ko', 'ru', 'ar', 'hi', 'nl', 'pl', 'tr', 'id', 'vi', 'th'
    ]);
  });

  it('formats readable language names', () => {
    expect(getLanguageName('es')).toBe('Español (ES)');
    expect(getLanguageName('en')).toBe('English (EN)');
    expect(getLanguageName('fr')).toBe('Français (FR)');
    expect(getLanguageName('unknown')).toBe('UNKNOWN');
  });

  describe('detectLanguageFromTexts', () => {
    it('detects English from real English texts', () => {
      const texts = [
        'INTERACTIVE',
        'Reinventing Visual Media',
        'Experience multilingual, responsive graphics powered by the OIM open standard.',
        'Explore Studio'
      ];
      expect(detectLanguageFromTexts(texts)).toBe('en');
    });

    it('detects Spanish from Spanish texts', () => {
      const texts = [
        'Reinventando los medios visuales',
        'Experimenta gráficos interactivos con el estándar abierto de OIM.',
        'Explorar el estudio'
      ];
      expect(detectLanguageFromTexts(texts)).toBe('es');
    });

    it('detects French', () => {
      const texts = ['Bienvenue dans le studio', 'Une image interactive avec des calques'];
      expect(detectLanguageFromTexts(texts)).toBe('fr');
    });

    it('detects Japanese and Chinese by characters', () => {
      expect(detectLanguageFromTexts(['こんにちは世界'])).toBe('ja');
      expect(detectLanguageFromTexts(['中文测试，你好'])).toBe('zh');
    });

    it('defaults to Spanish if the list is empty', () => {
      expect(detectLanguageFromTexts([])).toBe('es');
      expect(detectLanguageFromTexts([''])).toBe('es');
    });
  });

  describe('getAvailableLanguages', () => {
    it('excludes the base language and the active ones from the available list', () => {
      // Base language 'en', active 'en' and 'es'
      const available = getAvailableLanguages('en', ['en', 'es']);
      const codes = available.map((l) => l.code);

      expect(codes).not.toContain('en');
      expect(codes).not.toContain('es');
      expect(codes).toEqual(['fr', 'de', 'pt', 'it', 'ja', 'zh', 'ko', 'ru', 'ar', 'hi', 'nl', 'pl', 'tr', 'id', 'vi', 'th']);
    });

    it('returns an empty array if every supported language is active', () => {
      const allCodes = SUPPORTED_LANGUAGES.map((l) => l.code);
      const available = getAvailableLanguages('es', allCodes);
      expect(available.length).toBe(0);
    });

    it('handles upper case and spaces in language codes', () => {
      const available = getAvailableLanguages(' EN ', ['EN', 'es ']);
      const codes = available.map((l) => l.code);
      expect(codes).not.toContain('en');
      expect(codes).not.toContain('es');
    });
  });
});
