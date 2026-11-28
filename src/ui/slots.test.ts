/**
 * @license
 * Copyright (c) 2026 Xue Studios LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect } from 'vitest';
import {
  convertPxToCqw,
  convertCqwToPx,
  extractAllLanguages,
  addLanguageToAllSlots,
  removeLanguageFromSlot,
  buildCleanOimPayload,
} from './slots';
import type { EmbeddedFont, OimSlot } from '../types';

describe('Penpot Slots Adapter & Geometry Converter', () => {
  describe('convertPxToCqw', () => {
    it('converts px to cqw correctly based on canvas natural width', () => {
      expect(convertPxToCqw(100, 1000)).toBe('10cqw');
      expect(convertPxToCqw(32, 1000)).toBe('3.2cqw');
      expect(convertPxToCqw(16, 800)).toBe('2cqw');
      expect(convertPxToCqw(45, 1200)).toBe('3.75cqw');
    });

    it('handles decimal precision up to 4 decimal places without trailing zeros', () => {
      // 33.333333333333336 -> 3.3333cqw
      expect(convertPxToCqw(33.3333, 1000)).toBe('3.3333cqw');
      expect(convertPxToCqw(12.34567, 1000)).toBe('1.2346cqw');
    });

    it('returns 0cqw on invalid or non-positive canvas width', () => {
      expect(convertPxToCqw(100, 0)).toBe('0cqw');
      expect(convertPxToCqw(100, -500)).toBe('0cqw');
      expect(convertPxToCqw(100, NaN)).toBe('0cqw');
      expect(convertPxToCqw(NaN, 1000)).toBe('0cqw');
    });
  });

  describe('convertCqwToPx', () => {
    it('converts cqw string to rounded px based on canvas width', () => {
      expect(convertCqwToPx('10cqw', 1000)).toBe(100);
      expect(convertCqwToPx('3.2cqw', 1000)).toBe(32);
      expect(convertCqwToPx('2cqw', 800)).toBe(16);
      expect(convertCqwToPx('3.75cqw', 1200)).toBe(45);
    });

    it('converts percentage string to rounded px', () => {
      expect(convertCqwToPx('10%', 1000)).toBe(100);
      expect(convertCqwToPx('50%', 800)).toBe(400);
    });

    it('returns fallback or 0 on invalid inputs', () => {
      expect(convertCqwToPx(undefined, 1000, 24)).toBe(24);
      expect(convertCqwToPx('', 1000, 16)).toBe(16);
      expect(convertCqwToPx('invalid', 1000, 16)).toBe(16);
      expect(convertCqwToPx(undefined, 1000)).toBe(0);
    });
  });

  describe('extractAllLanguages', () => {
    it('extracts unique language codes in appearance order across all slots', () => {
      const slots: OimSlot[] = [
        {
          id: 'slot-1',
          name: 'Title',
          isSuggested: false,
          locked: false,
          position: [0, 0],
          type: 'text',
          content: { es: 'Hola', en: 'Hello' },
          style: {},
          raw_px: { x_px: 0, y_px: 0, width_px: 100, height_px: 50, align: 'left' },
        },
        {
          id: 'slot-2',
          name: 'Subtitle',
          isSuggested: false,
          locked: false,
          position: [0, 0],
          type: 'text',
          content: { es: 'Adiós', en: 'Goodbye', fr: 'Au revoir' },
          style: {},
          raw_px: { x_px: 0, y_px: 50, width_px: 100, height_px: 50, align: 'left' },
        },
      ];

      expect(extractAllLanguages(slots)).toEqual(['es', 'en', 'fr']);
    });

    it('returns empty array when slots have no content', () => {
      expect(extractAllLanguages([])).toEqual([]);
      const emptySlot: OimSlot = {
        id: 'slot-empty',
        name: 'Empty',
        isSuggested: false,
        locked: false,
        position: [0, 0],
        type: 'text',
        style: {},
        raw_px: { x_px: 0, y_px: 0, width_px: 0, height_px: 0, align: 'left' },
      };
      expect(extractAllLanguages([emptySlot])).toEqual([]);
    });

    it('adds a new language to all slots and initializes font metrics', () => {
      const slots: OimSlot[] = [
        {
          id: 'slot-1',
          name: 'Title',
          isSuggested: false,
          locked: false,
          position: [0, 0],
          type: 'text',
          content: { es: 'Hola' },
          style: {
            fontSize: '3.2cqw',
            fontSizes: { es: '3.2cqw' },
          } as any,
          raw_px: {
            x_px: 10,
            y_px: 10,
            width_px: 200,
            height_px: 50,
            font_size_px: 32,
            align: 'center',
            font_sizes_px: { es: 32 },
          },
        },
      ];

      addLanguageToAllSlots(slots, 'pt', 1000);

      expect(slots[0].content).toHaveProperty('pt', '');
      expect(slots[0].raw_px.font_sizes_px).toHaveProperty('pt', 32);
      expect((slots[0].style as any).fontSizes).toHaveProperty('pt', '3.2cqw');
      expect((slots[0].style as any).fontSizeOverrides).toHaveProperty('pt', '3.2cqw');
    });

    it('does not overwrite existing content when adding an existing language', () => {
      const slots: OimSlot[] = [
        {
          id: 'slot-1',
          name: 'Title',
          isSuggested: false,
          locked: false,
          position: [0, 0],
          type: 'text',
          content: { es: 'Hola', en: 'Hello' },
          style: {},
          raw_px: { x_px: 0, y_px: 0, width_px: 100, height_px: 50, align: 'left' },
        },
      ];

      addLanguageToAllSlots(slots, 'en', 1000);
      expect(slots[0].content?.en).toBe('Hello');
    });

    it('removes a language cleanly from a slot', () => {
      const slot: OimSlot = {
        id: 'slot-1',
        name: 'Title',
        isSuggested: false,
        locked: false,
        position: [0, 0],
        type: 'text',
        content: { es: 'Hola', en: 'Hello' },
        style: {
          fontSizes: { es: '3.2cqw', en: '3.2cqw' },
          fontSizeOverrides: { en: '3.2cqw' },
        } as any,
        raw_px: {
          x_px: 0,
          y_px: 0,
          width_px: 100,
          height_px: 50,
          align: 'left',
          font_sizes_px: { es: 32, en: 32 },
        },
      };

      removeLanguageFromSlot(slot, 'en');

      expect(slot.content).not.toHaveProperty('en');
      expect(slot.raw_px.font_sizes_px).not.toHaveProperty('en');
      expect((slot.style as any).fontSizes).not.toHaveProperty('en');
      expect((slot.style as any).fontSizeOverrides).not.toHaveProperty('en');
      expect(slot.content?.es).toBe('Hola');
    });
  });

  describe('buildCleanOimPayload', () => {
    it('sanitizes slots and strips internal properties strictly', () => {
      const slots: OimSlot[] = [
        {
          id: 'slot-header',
          name: 'Main Title',
          isSuggested: true,
          locked: false,
          position: [0, 0],
          type: 'text',
          content: { es: 'Título Principal', en: 'Main Title' },
          style: {
            color: '#FFFFFF',
            fontFamily: 'Inter',
            fontWeight: '700',
            textAlign: 'left',
          },
          raw_px: {
            x_px: 50,
            y_px: 100,
            width_px: 500,
            height_px: 80,
            font_size_px: 36,
            align: 'left',
            font_sizes_px: { es: 36, en: 36 },
          },
          debugProperties: {
            id: 'slot-header',
            type: 'text',
            name: 'Main Title',
            x: 50,
            y: 100,
          },
          isActive: true,
        },
      ];

      const payload = buildCleanOimPayload(slots, 1080, 1080, {
        oimId: 'oim_test_123',
        creatorUserId: 'usr_test_999',
        reedit: 'author_only',
      });

      expect(payload.source).toBe('penpot');
      expect(payload.canvas_width).toBe(1080);
      expect(payload.canvas_height).toBe(1080);
      expect(payload.oim_id).toBe('oim_test_123');
      expect((payload as any).reedit).toBe('author_only');
      expect((payload as any).allowed_domains).toBeUndefined();

      expect(payload.slots_raw).toHaveLength(1);
      const rawSlot = payload.slots_raw[0] as any;

      expect(rawSlot.id).toBe('slot-header');
      expect(rawSlot.type).toBe('text');
      expect(rawSlot.x_px).toBe(50);
      expect(rawSlot.y_px).toBe(100);
      expect(rawSlot.font_size_px).toBe(36);

      // Verify internal properties are stripped
      expect(rawSlot.isActive).toBeUndefined();
      expect(rawSlot.isSuggested).toBeUndefined();
      expect(rawSlot.name).toBeUndefined();
      expect(rawSlot.locked).toBeUndefined();
      expect(rawSlot).not.toHaveProperty('debugProperties');
    });

    it('filters out inactive slots (isActive: false) while keeping active ones', () => {
      const slots: OimSlot[] = [
        {
          id: 'active-slot',
          name: 'Active',
          isSuggested: false,
          locked: false,
          position: [0, 0],
          type: 'text',
          content: { es: 'Activo' },
          style: {},
          raw_px: { x_px: 0, y_px: 0, width_px: 100, height_px: 50, align: 'left' },
          isActive: true,
        },
        {
          id: 'inactive-slot',
          name: 'Inactive Background Layer',
          isSuggested: false,
          locked: true,
          position: [0, 0],
          type: 'text',
          content: { es: 'Fondo' },
          style: {},
          raw_px: { x_px: 0, y_px: 0, width_px: 100, height_px: 50, align: 'left' },
          isActive: false,
        },
        {
          id: 'default-active-slot',
          name: 'Default Active',
          isSuggested: false,
          locked: false,
          position: [0, 0],
          type: 'text',
          content: { es: 'Por Defecto' },
          style: {},
          raw_px: { x_px: 0, y_px: 0, width_px: 100, height_px: 50, align: 'left' },
        },
      ];

      const payload = buildCleanOimPayload(slots, 1000, 1000);
      expect(payload.slots_raw).toHaveLength(2);
      expect(payload.slots_raw.map((s) => s.id)).toEqual(['active-slot', 'default-active-slot']);
    });

    it('attaches embedded fonts conforming to embeddedFontSchema in payload', () => {
      const slots: OimSlot[] = [
        {
          id: 'text-1',
          name: 'Title',
          isSuggested: false,
          locked: false,
          position: [0, 0],
          type: 'text',
          content: { es: 'Hola' },
          style: { fontFamily: 'sourcesanspro' },
          raw_px: { x_px: 0, y_px: 0, width_px: 100, height_px: 50, align: 'left' },
        },
      ];

      const mockFonts: EmbeddedFont[] = [
        {
          family: 'sourcesanspro',
          name: 'oim-a1b2c3d4-sourcesanspro',
          weight: 400,
          style: 'normal',
          format: 'woff',
          data: 'd09GRgABAAAA...',
        },
      ];

      const payload = buildCleanOimPayload(slots, 1000, 1000, {
        fonts: mockFonts,
      });

      expect((payload as any).fonts).toBeDefined();
      expect((payload as any).fonts).toHaveLength(1);
      expect((payload as any).fonts[0].name).toBe('oim-a1b2c3d4-sourcesanspro');
      expect((payload as any).fonts[0].format).toBe('woff');
    });
  });
});

describe('re-edit level', () => {
  it('writes free, author-only or sealed, and locks only a sealed file', () => {
    const out = (['public', 'author_only', 'sealed'] as const).map((reedit) => {
      const p = buildCleanOimPayload([], 100, 100, { reedit }) as any;
      return [p.reedit, p.immutable_lock];
    });
    expect(out).toEqual([['public', false], ['author_only', false], ['sealed', true]]);
    expect((buildCleanOimPayload([], 100, 100, {}) as any).reedit).toBe('author_only');
  });
});

describe('untranslatedItems', () => {
  it('skips own translations but resends a copy of the base text or an empty one', async () => {
    const { untranslatedItems } = await import('./slots');
    const slot = (id: string, content: Record<string, string>) => ({ id, content }) as any;
    const items = untranslatedItems(
      [slot('a', { en: 'Hello' }), slot('b', { en: 'Hello', es: 'Hola' }), slot('c', { en: 'Ada', es: 'Ada' }), slot('d', { en: ' ' })],
      'en', 'es'
    );
    expect(items.map((i) => i.id)).toEqual(['a', 'c']);
  });
});
