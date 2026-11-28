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
 * Default base URL of the OIM backend.
 * In Vite, import.meta.env.VITE_BACKEND_URL allows overrides in development/staging,
 * but production never falls back to localhost.
 */
const DEFAULT_BACKEND_URL = resolveBackendUrl(
  typeof import.meta !== 'undefined' ? (import.meta as any).env?.VITE_BACKEND_URL : undefined
);

/**
 * Sends the clean background image with the compiled, signed metadata to the official
 * backend, which injects the tEXt chunk (key OIM_Data, zlib raw deflate) and builds the
 * final .oim.png binary.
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
        // Ignore a failure to read the body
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
 * Consumes one unit of the user's AI quota on the official OIM backend (/v1/ai/quota).
 * Throws if the quota is exhausted or the user is not signed in.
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
      // Ignore a failure to read the JSON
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
 * Translates a slot's text, consuming the signed-in user's AI quota,
 * like the other OIM tools.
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

  // 1. Consume and validate the user's AI quota on the backend
  await consumeAiQuota(token, backendUrl);

  return editorTranslate(text, fromLang, toLang, token);
}

/**
 * «Translate all»: every text in one request to the editor and one unit of AI quota. A text the
 * editor could not translate (too long, say) comes back in `failed` with the reason, and keeps
 * its words: it is never filled with the original text.
 */
export async function translateMultipleSlots(
  items: Array<{ id: string; text: string }>,
  fromLang: string,
  toLang: string,
  token: string,
  backendUrl?: string
): Promise<{ translated: Map<string, string>; failed: Array<{ id: string; reason: string }> }> {
  const translated = new Map<string, string>();
  const failed: Array<{ id: string; reason: string }> = [];
  const pending = (items || []).filter((i) => i.text && i.text.trim());
  if (pending.length === 0) return { translated, failed };

  await consumeAiQuota(token, backendUrl);

  const data = await postTranslate({ items: pending.map((i) => ({ text: i.text })), ...langs(fromLang, toLang) }, token);
  const results: any[] = Array.isArray(data?.results) ? data.results : [];
  pending.forEach((item, i) => {
    const r = results[i];
    if (typeof r?.translatedText === 'string' && r.translatedText) translated.set(item.id, r.translatedText);
    else failed.push({ id: item.id, reason: String(r?.error || 'Not translated.') });
  });
  return { translated, failed };
}

/** The editor's translator: same model, checks and per-user limit as OIM Studio. */
export const TRANSLATE_URL = 'https://studio.oim.media/api/translate';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const langs = (fromLang: string, toLang: string) => ({
  targetLang: toLang.toLowerCase(),
  sourceLang: fromLang === 'auto' ? 'auto' : fromLang.toLowerCase(),
});

/** Posts to the editor's translator, waiting out its per-minute limit (twice at most). */
async function postTranslate(body: Record<string, unknown>, token: string): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(TRANSLATE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token.trim()}` },
      body: JSON.stringify(body),
    });
    if (response.status === 429 && attempt < 2) {
      await sleep((Number(response.headers.get('Retry-After')) || 60) * 1000);
      continue;
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error('Session expired. Sign in to OIM again.');
    }
    if (!response.ok) {
      let reason = `Translation failed (${response.status}).`;
      try {
        const data = await response.json();
        if (data?.error) reason = String(data.error);
      } catch {
        // Not JSON: keep the generic reason.
      }
      throw new Error(reason);
    }
    return response.json();
  }
}

/** Translates one text through the editor. */
export async function editorTranslate(text: string, fromLang: string, toLang: string, token: string): Promise<string> {
  const data = await postTranslate({ text, ...langs(fromLang, toLang) }, token);
  return typeof data?.translatedText === 'string' && data.translatedText ? data.translatedText : text;
}
