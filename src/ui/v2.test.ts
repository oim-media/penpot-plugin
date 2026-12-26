/**
 * @license
 * Copyright (c) 2026 Xue Studios LLC
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, it, expect, vi } from 'vitest';
import { toV2FromPayload } from './v2';

const payload = {
  canvas_width: 800,
  canvas_height: 600,
  oim_id: 'oim_penpot_test',
  creator_user_id: 'user-1',
  allowed_domains: [],
  slots_raw: [
    {
      id: 'title',
      type: 'text',
      x_px: 100,
      y_px: 80,
      width_px: 400,
      height_px: 60,
      font_size_px: 32,
      align: 'left',
      content: { es: 'Hola', en: 'Hello' },
      style: { color: '#ffffff' },
    },
  ],
};

describe('toV2FromPayload', () => {
  it('keeps a turned box off the canvas where the plugin placed it', () => {
    const label = { ...payload.slots_raw[0], id: 'label', x_px: -56, y_px: 262, width_px: 204, height_px: 20, style: { rotation: 270 } };
    const doc = toV2FromPayload({ ...payload, slots_raw: [label, payload.slots_raw[0]] } as any);
    const box = (id: string) => doc.layers.find((l: any) => l.id === id).box;
    // Core turns px into % of the canvas and back: a float remainder, not a move.
    expect(box('label').x).toBeCloseTo(-56, 6);
    expect(box('label').y).toBeCloseTo(262, 6);
    expect([box('title').x, box('title').y]).toEqual([100, 80]);
  });

  it('keeps a straight box that starts off the canvas where it is', () => {
    const slot = { ...payload.slots_raw[0], id: 'edge', x_px: -56, y_px: -20 };
    const { box } = toV2FromPayload({ ...payload, slots_raw: [slot] } as any).layers.find((l: any) => l.id === 'edge');
    expect(box.x).toBeCloseTo(-56, 6);
    expect(box.y).toBeCloseTo(-20, 6);
  });

  it('builds the 2.0 document without the network', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const doc = toV2FromPayload(payload as any, [{ family: 'Inter', data: 'AAAA' }]);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
    expect(doc.oim).toMatch(/^2\./);
    expect(doc.signature).toBeUndefined();
    expect(doc.id).toBeUndefined();
    expect(doc.creator_user_id).toBe('user-1');
    expect(doc.fonts).toEqual([{ family: 'Inter', data: 'AAAA' }]);
    expect(doc.layers[0]).toMatchObject({ id: 'oim-base', image: { src: 'oim:base' } });
    expect(doc.layers.find((l: any) => l.id === 'title')).toMatchObject({ box: { x: 100, y: 80, width: 400, height: 60 } });
  });

  it('leaves out the fonts when there are none', () => {
    expect(toV2FromPayload(payload as any, []).fonts).toBeUndefined();
  });
});

describe('rotated auto-width text', () => {
  it('reaches the 2.0 document aligned against the corner Penpot keeps', async () => {
    const { widenAutoWidthSlots } = await import('./auto-width');
    const label: any = {
      id: 'label', type: 'text', is_auto_width: true, x_px: 36, y_px: 170, width_px: 104, height_px: 20, font_size_px: 16,
      align: 'left', content: { en: 'your playlist', es: 'tu lista de reproducción' }, style: { textAlign: 'left', rotation: 270 },
    };
    widenAutoWidthSlots([label], 'en', (t, size) => t.length * size * 0.5);
    const doc = toV2FromPayload({ ...payload, slots_raw: [label] } as any);
    expect(doc.layers.find((l: any) => l.id === 'label').text.align).toBe('right');
  });
});
