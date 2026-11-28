/**
 * @license
 * Copyright (c) 2026 Xue Studios LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import type { OimCompileRequest } from '@oim-media/core/api';
import type { CleanPayloadConfig, OimSlot } from '../types';

/**
 * Convierte un valor en píxeles a unidades adaptativas cqw relativas al ancho del lienzo.
 * Devuelve el valor con hasta 4 decimales seguido de "cqw" (ej. "3.5cqw").
 */
export function convertPxToCqw(px: number, canvasWidth: number): string {
  if (!canvasWidth || isNaN(canvasWidth) || canvasWidth <= 0 || isNaN(px)) {
    return '0cqw';
  }
  const val = parseFloat(((px / canvasWidth) * 100).toFixed(4));
  return `${val}cqw`;
}

/**
 * Convierte un valor en unidades cqw (ej. "3.5cqw") o porcentaje a píxeles redondeados.
 */
export function convertCqwToPx(
  cqw: string | undefined,
  canvasWidth: number,
  fallbackPx?: number
): number {
  if (cqw !== undefined && cqw !== null && typeof cqw === 'string') {
    const val = parseFloat(cqw);
    if (!isNaN(val) && canvasWidth > 0) {
      return Math.round((val * canvasWidth) / 100);
    }
  }
  return fallbackPx !== undefined ? Math.round(fallbackPx) : 0;
}

/**
 * Extrae el conjunto ordenado de códigos de idioma existentes en los slots (preservando el orden de definición).
 */
export function extractAllLanguages(slots: OimSlot[]): string[] {
  const languages = new Set<string>();
  for (const slot of slots) {
    if (slot.content && typeof slot.content === 'object') {
      for (const lang of Object.keys(slot.content)) {
        const trimmed = lang.trim();
        if (trimmed) {
          languages.add(trimmed);
        }
      }
    }
  }
  return Array.from(languages);
}

/**
 * Añade un código de idioma a todos los slots, inicializando el contenido vacío
 * y las métricas de tamaño de fuente copiadas del idioma primario.
 */
export function addLanguageToAllSlots(
  slots: OimSlot[],
  langCode: string,
  naturalWidth: number
): void {
  const code = langCode ? langCode.trim().toLowerCase() : '';
  if (!code) return;

  for (const slot of slots) {
    if (!slot.content) {
      slot.content = {};
    }

    if (slot.content[code] === undefined) {
      const existingLangs = Object.keys(slot.content);
      const firstLang = existingLangs.length > 0 ? existingLangs[0] : 'es';
      slot.content[code] = '';

      if (!slot.raw_px) {
        slot.raw_px = { x_px: 0, y_px: 0, width_px: 0, height_px: 0, align: 'center' };
      }
      if (!slot.raw_px.font_sizes_px) {
        slot.raw_px.font_sizes_px = {};
      }

      const defaultPx = slot.raw_px.font_sizes_px[firstLang] ?? slot.raw_px.font_size_px ?? 16;
      const defaultPxNum =
        typeof defaultPx === 'number' ? defaultPx : parseFloat(String(defaultPx)) || 16;
      slot.raw_px.font_sizes_px[code] = defaultPxNum;

      if (!slot.style) {
        slot.style = {};
      }
      const styleAny = slot.style as Record<string, any>;
      if (!styleAny.fontSizes) {
        styleAny.fontSizes = {};
      }
      const defaultCqw =
        styleAny.fontSizes[firstLang] ||
        styleAny.fontSize ||
        (naturalWidth > 0 ? convertPxToCqw(defaultPxNum, naturalWidth) : '');
      if (defaultCqw) {
        styleAny.fontSizes[code] = defaultCqw;
      }

      if (!styleAny.fontSizeOverrides) {
        styleAny.fontSizeOverrides = {};
      }
      if (code !== firstLang && defaultCqw) {
        styleAny.fontSizeOverrides[code] = styleAny.fontSizeOverrides[firstLang] || defaultCqw;
      }
    }
  }
}

/**
 * Elimina un idioma y sus overrides de tamaño de fuente de un slot individual.
 */
export function removeLanguageFromSlot(slot: OimSlot, langCode: string): void {
  const code = langCode ? langCode.trim().toLowerCase() : '';
  if (!code) return;

  if (slot.content && slot.content[code] !== undefined) {
    delete slot.content[code];
  }
  if (slot.raw_px?.font_sizes_px && slot.raw_px.font_sizes_px[code] !== undefined) {
    delete slot.raw_px.font_sizes_px[code];
  }
  const styleAny = slot.style as Record<string, any> | undefined;
  if (styleAny?.fontSizes && styleAny.fontSizes[code] !== undefined) {
    delete styleAny.fontSizes[code];
  }
  if (styleAny?.fontSizeOverrides && styleAny.fontSizeOverrides[code] !== undefined) {
    delete styleAny.fontSizeOverrides[code];
  }
}

/**
 * Construye el payload limpio y sanitizado previo al compilado local (Format 2.0) y empaquetado (`/v1/oim/package`).
 * Filtra únicamente slots activos, elimina propiedades internas de depuración,
 * preserva textos multilingües y adjunta fuentes incrustadas conformes al esquema oficial.
 */
export function buildCleanOimPayload(
  slots: OimSlot[],
  naturalWidth: number,
  naturalHeight: number,
  config: CleanPayloadConfig = {}
): OimCompileRequest {
  // 1. Filtrar únicamente slots activos (isActive !== false)
  const activeSlots = slots.filter((s) => s.isActive !== false);

  // 2. Extraer todos los idiomas activos presentes en el documento
  const activeLangsSet = new Set<string>();
  for (const slot of activeSlots) {
    if (slot.content) {
      for (const [lang, val] of Object.entries(slot.content)) {
        if (typeof val === 'string' && val.trim() !== '') {
          activeLangsSet.add(lang.trim());
        }
      }
    }
  }

  if (activeLangsSet.size === 0) {
    for (const slot of activeSlots) {
      if (slot.content) {
        for (const lang of Object.keys(slot.content)) {
          if (lang.trim()) activeLangsSet.add(lang.trim());
        }
      }
    }
  }

  if (activeLangsSet.size === 0) {
    activeLangsSet.add('es');
  }

  // 3. Procesar y sanitizar cada slot de texto
  const slots_raw = activeSlots.map((s) => {
    const clone: Record<string, any> = JSON.parse(JSON.stringify(s));

    // Eliminación estricta de propiedades internas y de depuración
    delete clone.isActive;
    delete clone.noTranslate;
    delete clone.isSuggested;
    delete clone.name;
    delete clone.locked;
    delete clone.debugProperties;

    // Sanitizar traducciones vacías
    const filteredContent: Record<string, string> = {};
    if (clone.content && typeof clone.content === 'object') {
      for (const [lang, val] of Object.entries(clone.content)) {
        if (typeof val === 'string' && val.trim() !== '') {
          filteredContent[lang] = val;
        }
      }
      if (Object.keys(filteredContent).length === 0) {
        const firstLang = Object.keys(clone.content)[0] || 'es';
        filteredContent[firstLang] = clone.content[firstLang] || '';
      }
    } else {
      filteredContent['es'] = '';
    }
    clone.content = filteredContent;

    const rawPx = clone.raw_px || {};
    const fontSizesPx = rawPx.font_sizes_px
      ? Object.fromEntries(
          Object.entries(rawPx.font_sizes_px)
            .map(([l, v]) => [l, typeof v === 'number' ? v : parseFloat(String(v))])
            .filter(([, v]) => !isNaN(v as number))
        )
      : undefined;

    return {
      id: clone.id,
      type: 'text' as const,
      x_px: typeof rawPx.x_px === 'number' ? rawPx.x_px : 0,
      y_px: typeof rawPx.y_px === 'number' ? rawPx.y_px : 0,
      width_px: typeof rawPx.width_px === 'number' ? rawPx.width_px : 0,
      height_px: typeof rawPx.height_px === 'number' ? rawPx.height_px : 0,
      font_size_px:
        rawPx.font_size_px !== undefined && rawPx.font_size_px !== null
          ? typeof rawPx.font_size_px === 'number'
            ? rawPx.font_size_px
            : parseFloat(String(rawPx.font_size_px))
          : undefined,
      align: rawPx.align || 'center',
      border_radius_px: rawPx.border_radius_px ?? undefined,
      letter_spacing_px: rawPx.letter_spacing_px ?? undefined,
      stroke_width_px: rawPx.stroke_width_px ?? undefined,
      stroke_color: rawPx.stroke_color ?? undefined,
      font_sizes_px: fontSizesPx,
      is_auto_width: rawPx.is_auto_width ?? undefined,
      shadows_raw_px: rawPx.shadows_raw_px ?? undefined,
      blur_raw_px: rawPx.blur_raw_px ?? undefined,
      style: clone.style,
      content: clone.content,
      interaction: clone.interaction ?? { action_type: 'none' },
    };
  });

  const payload: any = {
    source: 'penpot',
    canvas_width: naturalWidth,
    canvas_height: naturalHeight,
    oim_id: config.oimId,
    creator_user_id: config.creatorUserId,
    immutable_lock: (config.reedit ?? 'author_only') === 'sealed',
    reedit: config.reedit ?? 'author_only',
    slots_raw,
    ...(config.fonts && config.fonts.length > 0 ? { fonts: config.fonts } : {}),
  };

  return payload as OimCompileRequest;
}

/**
 * What «Translate all» sends: each text from the base language, unless it already has its own
 * words in `target`. A copy of the base text counts as untranslated, so a hand-made translation
 * is never overwritten.
 */
export function untranslatedItems(slots: OimSlot[], baseLang: string, target: string): Array<{ id: string; text: string }> {
  const items: Array<{ id: string; text: string }> = [];
  for (const s of slots) {
    const text = s.content?.[baseLang] || Object.values(s.content || {})[0] || '';
    if (!text.trim()) continue;
    const own = (s.content?.[target] ?? '').trim();
    if (own && own !== text.trim()) continue;
    items.push({ id: s.id, text });
  }
  return items;
}
