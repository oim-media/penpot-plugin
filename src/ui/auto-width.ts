/**
 * @license
 * Copyright (c) 2026 Xue Studios LLC
 * SPDX-License-Identifier: Apache-2.0
 */

/** Width of `text` in px at `sizePx`, set in the slot's font. */
export type MeasureText = (text: string, sizePx: number, font: { family: string; weight: string; style: string }) => number;

interface EmbeddedFontLike {
  family: string;
  weight?: string | number;
  style?: string;
  format?: string;
  data?: string;
}

/**
 * Penpot grows an auto-width text with its words, so each language has its own width, but a .oim
 * box has one: the player wraps every language at the base one's width («エイダ・ラブレ / ス»).
 * Widens each auto-width box to its widest language. Widths are measured here and scaled by what
 * Penpot gave the base language, so the font metrics of this iframe cancel out. The box keeps its
 * left, centre or right edge by its alignment, as Penpot grows it.
 */
export function widenAutoWidthSlots(slots: any[], baseLang: string, measure: MeasureText): void {
  for (const slot of slots) {
    if (!slot?.is_auto_width || !(slot.width_px > 0)) continue;
    const content: Record<string, string> = slot.content || {};
    const base = content[baseLang];
    if (!base) continue;
    const font = {
      family: String(slot.style?.fontFamily || 'sans-serif'),
      weight: String(slot.style?.fontWeight || '400'),
      style: String(slot.style?.fontStyle || 'normal'),
    };
    const spacing = Number(slot.letter_spacing_px) || 0;
    const sizeOf = (lang: string) => Number(slot.font_sizes_px?.[lang] ?? slot.font_size_px) || 16;
    const widthOf = (lang: string, text: string) =>
      Math.max(...text.split('\n').map((line) => measure(line, sizeOf(lang), font) + spacing * line.length));

    const baseWidth = widthOf(baseLang, base);
    if (!(baseWidth > 0)) continue;
    const scale = slot.width_px / baseWidth;
    let widest = slot.width_px;
    for (const [lang, text] of Object.entries(content)) {
      if (lang !== baseLang && text) widest = Math.max(widest, widthOf(lang, text) * scale);
    }
    const grow = widest - slot.width_px;
    if (grow <= 0.5) continue;
    slot.width_px = Math.ceil(widest);
    // A rotated text keeps the corner of its outline, as Penpot shows it (see unrotateBoxes), and each
    // language sits against that corner: the end of a text read upwards or leftwards, else its start.
    const deg = Number(slot.style?.rotation) % 360;
    if (deg) {
      const rad = (deg * Math.PI) / 180;
      slot.align = Math.cos(rad) + Math.sin(rad) < 0 ? 'right' : 'left';
      // The compile reads style.textAlign before align: both must say it.
      slot.style = { ...slot.style, textAlign: slot.align };
      continue;
    }
    if (slot.align === 'center') slot.x_px -= grow / 2;
    else if (slot.align === 'right') slot.x_px -= grow;
  }
}

/**
 * Penpot places a rotated text by the top-left corner of its rotated outline, while a .oim box is
 * the text before rotation, turned about its centre. Moves each rotated box so its outline's corner
 * lands where Penpot drew it: without this, a vertical label sat half its length off.
 */
export function unrotateBoxes(slots: any[]): void {
  for (const slot of slots) {
    const deg = Number(slot?.style?.rotation) % 360;
    if (!deg || !(slot.width_px > 0)) continue;
    const rad = (deg * Math.PI) / 180;
    const w = slot.width_px;
    const h = Number(slot.height_px) || 0;
    const outerW = Math.abs(w * Math.cos(rad)) + Math.abs(h * Math.sin(rad));
    const outerH = Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad));
    slot.x_px += (outerW - w) / 2;
    slot.y_px += (outerH - h) / 2;
  }
}

/** Measures with a canvas, in the embedded fonts once they are loaded; a missing one falls back to the default. */
export async function canvasMeasure(fonts: EmbeddedFontLike[] | undefined): Promise<MeasureText> {
  const families = new Map<string, string>();
  for (const [i, f] of (fonts || []).entries()) {
    if (!f.data || typeof FontFace === 'undefined') continue;
    const name = `oim-measure-${i}`;
    try {
      const bytes = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
      const face = new FontFace(name, bytes, { weight: String(f.weight ?? '400'), style: f.style || 'normal' });
      await face.load();
      (document.fonts as any).add(face);
      families.set(`${f.family}|${f.weight ?? '400'}|${f.style || 'normal'}`, name);
    } catch {
      // An unreadable font measures in the default one: the scale against Penpot's width still holds.
    }
  }
  const ctx = document.createElement('canvas').getContext('2d');
  return (text, sizePx, font) => {
    if (!ctx) return 0;
    const family = families.get(`${font.family}|${font.weight}|${font.style}`) ?? font.family;
    ctx.font = `${font.style} ${font.weight} ${sizePx}px "${family}", sans-serif`;
    return ctx.measureText(text).width;
  };
}
