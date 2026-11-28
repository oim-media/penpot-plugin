/**
 * @license
 * Copyright (c) 2026 Xue Studios LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect } from 'vitest';
import { detectLanguageFromTexts, getLanguageName, getAvailableLanguages, SUPPORTED_LANGUAGES } from './lang';

describe('Language Utilities (src/ui/lang.ts)', () => {
  it('debe contener la lista oficial de idiomas soportados', () => {
    expect(SUPPORTED_LANGUAGES.map((l) => l.code)).toEqual([
      'es', 'en', 'fr', 'de', 'pt', 'it', 'ja', 'zh', 'ko', 'ru', 'ar', 'hi', 'nl', 'pl', 'tr', 'id', 'vi', 'th'
    ]);
  });

  it('debe formatear los nombres de idioma legibles', () => {
    expect(getLanguageName('es')).toBe('Español (ES)');
    expect(getLanguageName('en')).toBe('English (EN)');
    expect(getLanguageName('fr')).toBe('Français (FR)');
    expect(getLanguageName('unknown')).toBe('UNKNOWN');
  });

  describe('detectLanguageFromTexts', () => {
    it('debe detectar inglés ante textos reales en inglés como los de Josué', () => {
      const texts = [
        'INTERACTIVE',
        'Reinventing Visual Media',
        'Experience multilingual, responsive graphics powered by the OIM open standard.',
        'Explore Studio'
      ];
      expect(detectLanguageFromTexts(texts)).toBe('en');
    });

    it('debe detectar español ante textos en español', () => {
      const texts = [
        'Reinventando los medios visuales',
        'Experimenta gráficos interactivos con el estándar abierto de OIM.',
        'Explorar el estudio'
      ];
      expect(detectLanguageFromTexts(texts)).toBe('es');
    });

    it('debe detectar francés', () => {
      const texts = ['Bienvenue dans le studio', 'Une image interactive avec des calques'];
      expect(detectLanguageFromTexts(texts)).toBe('fr');
    });

    it('debe detectar japonés y chino por caracteres', () => {
      expect(detectLanguageFromTexts(['こんにちは世界'])).toBe('ja');
      expect(detectLanguageFromTexts(['中文测试，你好'])).toBe('zh');
    });

    it('debe devolver español por defecto si la lista está vacía', () => {
      expect(detectLanguageFromTexts([])).toBe('es');
      expect(detectLanguageFromTexts([''])).toBe('es');
    });
  });

  describe('getAvailableLanguages', () => {
    it('debe excluir el idioma base y los activos del listado disponible', () => {
      // Idioma base 'en', activo 'en' y 'es'
      const available = getAvailableLanguages('en', ['en', 'es']);
      const codes = available.map((l) => l.code);

      expect(codes).not.toContain('en');
      expect(codes).not.toContain('es');
      expect(codes).toEqual(['fr', 'de', 'pt', 'it', 'ja', 'zh', 'ko', 'ru', 'ar', 'hi', 'nl', 'pl', 'tr', 'id', 'vi', 'th']);
    });

    it('debe devolver array vacío si todos los idiomas soportados están activos', () => {
      const allCodes = SUPPORTED_LANGUAGES.map((l) => l.code);
      const available = getAvailableLanguages('es', allCodes);
      expect(available.length).toBe(0);
    });

    it('debe manejar mayúsculas y espacios en los códigos de idioma', () => {
      const available = getAvailableLanguages(' EN ', ['EN', 'es ']);
      const codes = available.map((l) => l.code);
      expect(codes).not.toContain('en');
      expect(codes).not.toContain('es');
    });
  });
});
