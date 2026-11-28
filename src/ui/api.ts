/**
 * @license
 * Copyright (c) 2026 Xue Studios LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  oimEndpoint,
  resolveBackendUrl,
  OIM_PACKAGE_FIELDS,
} from '@oim-media/core/api';

/**
 * URL base por defecto del backend OIM.
 * En Vite import.meta.env.VITE_BACKEND_URL permite sobreescrituras en desarrollo/staging,
 * pero nunca cae en localhost por defecto en producción.
 */
const DEFAULT_BACKEND_URL = resolveBackendUrl(
  typeof import.meta !== 'undefined' ? (import.meta as any).env?.VITE_BACKEND_URL : undefined
);

/**
 * Envía la imagen de fondo limpia junto a los metadatos compilados y firmados al backend
 * oficial para inyectar el chunk tEXt (clave OIM_Data, zlib raw deflate) y generar el
 * binario .oim.png definitivo.
 */
export async function packageOimBinary(
  imageBytes: Uint8Array | number[],
  metadata: any,
  token: string,
  filename?: string,
  backendUrl?: string
): Promise<{ blob: Blob; downloadFileName: string }> {
  if (!token || !token.trim()) {
    throw new Error('Authentication required: you must sign in to OIM.');
  }

  const effectiveFilename = filename?.trim() || 'oim_export.png';
  const bytes = imageBytes instanceof Uint8Array ? imageBytes : new Uint8Array(imageBytes);
  const imgBlob = new Blob([bytes as any], { type: 'image/png' });

  const formData = new FormData();
  formData.append(OIM_PACKAGE_FIELDS.file, imgBlob, effectiveFilename);
  formData.append(OIM_PACKAGE_FIELDS.metadata, JSON.stringify(metadata));

  const endpoint = oimEndpoint('package', backendUrl || DEFAULT_BACKEND_URL);

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token.trim()}`,
    },
    body: formData,
  });

  if (!response.ok) {
    let errorDetail = response.statusText;
    try {
      const errJson = await response.json();
      errorDetail = errJson.error || errJson.detail || errJson.message || errorDetail;
    } catch {
      try {
        const text = await response.text();
        if (text) errorDetail = text;
      } catch {
        // Ignorar fallo al leer cuerpo
      }
    }
    throw new Error(`Error packaging OIM binary (${response.status}): ${errorDetail}`);
  }

  const blob = await response.blob();
  const downloadFileName = `${effectiveFilename.replace(/\.[^.]+$/, '')}.oim.png`;

  return {
    blob,
    downloadFileName,
  };
}

export interface AiQuotaResult {
  allowed: boolean;
  remaining: number;
  plan: string;
  maxQuota: number;
}

/**
 * Consume una unidad de la cuota de IA del usuario en el backend oficial OIM (/v1/ai/quota).
 * Lanza un error si la cuota está agotada o el usuario no está autenticado.
 */
export async function consumeAiQuota(token: string, backendUrl?: string): Promise<AiQuotaResult> {
  if (!token || !token.trim()) {
    throw new Error('Authentication required: you must sign in to OIM to translate.');
  }

  const base = (backendUrl || DEFAULT_BACKEND_URL).replace(/\/+$/, '');
  const endpoint = `${base}/v1/ai/quota`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token.trim()}`,
    },
  });

  if (response.status === 401 || response.status === 403) {
    throw new Error('Session expired or unauthorized. Sign in to OIM again.');
  }

  if (!response.ok) {
    let errorDetail = response.statusText;
    try {
      const errJson = await response.json();
      errorDetail = errJson.error || errJson.detail || errorDetail;
    } catch {
      // Ignorar fallo al leer JSON
    }
    throw new Error(`Error checking AI quota (${response.status}): ${errorDetail}`);
  }

  const data: AiQuotaResult = await response.json();
  if (!data.allowed) {
    const plan = data.plan || 'Free';
    throw new Error(`AI quota exhausted for your plan (${plan}). Upgrade your plan at oim.media for more translations.`);
  }

  return data;
}

/**
 * Traduce el texto de un slot consumiendo la cuota de IA del usuario autenticado
 * al igual que las demás herramientas del ecosistema OIM.
 */
export async function translateSlotText(
  text: string,
  fromLang: string,
  toLang: string,
  token: string,
  backendUrl?: string
): Promise<string> {
  if (!text || !text.trim()) return text;
  if (fromLang === toLang) return text;

  if (!token || !token.trim()) {
    throw new Error('Authentication required: you must sign in to OIM to translate.');
  }

  // 1. Consumir y validar cuota de IA del usuario en el backend
  await consumeAiQuota(token, backendUrl);

  return editorTranslate(text, fromLang, toLang, token);
}

/**
 * Traduce múltiples textos consumiendo una sola unidad de cuota de IA para todo el lote.
 */
export async function translateMultipleSlots(
  items: Array<{ id: string; text: string }>,
  fromLang: string,
  toLang: string,
  token: string,
  backendUrl?: string
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (!items || items.length === 0) return result;

  // 1. Consumir cuota de IA una sola vez para el lote
  await consumeAiQuota(token, backendUrl);

  // 2. One at a time: the editor allows each user a few translations a minute.
  for (const item of items) {
    if (!item.text || !item.text.trim()) {
      result.set(item.id, item.text);
      continue;
    }
    try {
      result.set(item.id, await editorTranslate(item.text, fromLang, toLang, token));
    } catch {
      // Keep the original when one text fails; the rest still translate.
      result.set(item.id, item.text);
    }
  }

  return result;
}

/** The editor's translator: same model, checks and per-user limit as OIM Studio. */
export const TRANSLATE_URL = 'https://studio.oim.media/api/translate';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Translates through the editor, waiting out its per-minute limit (twice at most). */
export async function editorTranslate(text: string, fromLang: string, toLang: string, token: string): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(TRANSLATE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token.trim()}` },
      body: JSON.stringify({
        text,
        targetLang: toLang.toLowerCase(),
        sourceLang: fromLang === 'auto' ? 'auto' : fromLang.toLowerCase(),
      }),
    });
    if (response.status === 429 && attempt < 2) {
      await sleep((Number(response.headers.get('Retry-After')) || 60) * 1000);
      continue;
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error('Session expired. Sign in to OIM again.');
    }
    if (!response.ok) {
      throw new Error(`Translation failed (${response.status}).`);
    }
    const data = await response.json();
    return typeof data?.translatedText === 'string' && data.translatedText ? data.translatedText : text;
  }
}
