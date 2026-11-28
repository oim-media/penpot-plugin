/**
 * @license
 * Copyright (c) 2026 Xue Studios LLC
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import { unrotateBoxes, widenAutoWidthSlots } from './auto-width';

// 10 px a character at 20 px, scaled by size: this iframe's metrics, half of what Penpot gave.
const measure = (text: string, size: number) => text.length * size * 0.5;
const slot = (over: Record<string, unknown>) => ({
  is_auto_width: true, x_px: 100, width_px: 240, font_size_px: 20, align: 'left',
  content: { en: 'Ada Lovelace', ja: 'エイダ・ラブレス・ラブレス', es: 'Ada' }, ...over,
});

describe('widenAutoWidthSlots', () => {
  it('gives an auto-width box its widest language, scaled by the base width Penpot measured', () => {
    const s = slot({});
    widenAutoWidthSlots([s], 'en', measure);
    // EN: 12 chars = 120 measured for 240 → ×2. JA: 13 chars → 260.
    expect([s.width_px, s.x_px]).toEqual([260, 100]);
  });

  it('keeps the centre or the right edge by alignment', () => {
    const c = slot({ align: 'center' });
    const r = slot({ align: 'right' });
    widenAutoWidthSlots([c, r], 'en', measure);
    expect([c.x_px, r.x_px]).toEqual([90, 80]);
  });

  it('leaves a fixed-width text and a base that is already widest alone', () => {
    const fixed = slot({ is_auto_width: false });
    const widest = slot({ content: { en: 'Ada Lovelace', es: 'Ada' } });
    widenAutoWidthSlots([fixed, widest], 'en', measure);
    expect([fixed.width_px, widest.width_px]).toEqual([240, 240]);
  });

  it('measures each language at its own size', () => {
    const s = slot({ font_sizes_px: { ja: 10 } });
    widenAutoWidthSlots([s], 'en', measure);
    expect(s.width_px).toBe(240);
  });

  it('grows a rotated text from the corner Penpot keeps, not by its alignment', () => {
    const s = slot({ align: 'center', style: { rotation: 270 } });
    widenAutoWidthSlots([s], 'en', measure);
    expect([s.width_px, s.x_px]).toEqual([260, 100]);
  });

  it('sets a rotated text against the corner Penpot keeps: its end when read upwards, its start when read downwards', () => {
    const up = slot({ style: { rotation: 270 } });
    const down = slot({ align: 'right', style: { rotation: 90 } });
    widenAutoWidthSlots([up, down], 'en', measure);
    expect([up.align, down.align]).toEqual(['right', 'left']);
    expect([(up as any).style.textAlign, (down as any).style.textAlign]).toEqual(['right', 'left']);
  });
});

describe('unrotateBoxes', () => {
  it('puts a vertical label where Penpot drew its outline', () => {
    // Penpot: the outline of "your playlist" is 20 x 104.5 with its corner at (36, 170).
    const s = { x_px: 36, y_px: 170, width_px: 104.5, height_px: 20, style: { rotation: 270 } };
    unrotateBoxes([s]);
    // Turned about its centre (46, 222.25), the 104.5 x 20 box covers 36..56 x 170..274.5 again.
    expect(s.x_px).toBeCloseTo(-6.25);
    expect(s.y_px).toBeCloseTo(212.25);
  });

  it('leaves an unrotated box and a half turn alone', () => {
    const flat = { x_px: 10, y_px: 20, width_px: 100, height_px: 20, style: {} };
    const upside = { x_px: 10, y_px: 20, width_px: 100, height_px: 20, style: { rotation: 180 } };
    unrotateBoxes([flat, upside]);
    for (const v of [flat.x_px, upside.x_px]) expect(v).toBeCloseTo(10);
    for (const v of [flat.y_px, upside.y_px]) expect(v).toBeCloseTo(20);
  });
});
