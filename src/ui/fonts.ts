/**
 * @license
 * Copyright (c) 2026 Xue Studios LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import type { EmbeddedFont, EmbeddedFontDescriptor } from '../types';

export type FontWarningReason =
  | 'restricted-license'
  | 'preview-only-license'
  | 'no-subsetting-license'
  | 'bitmap-only-license'
  | 'too-large'
  | 'download-failed';

export interface FontIssue {
  family: string;
  reason: FontWarningReason;
}

export interface FontEmbedResult {
  fonts: EmbeddedFont[];
  issues: FontIssue[];
}

export type FontLicenseVerdict =
  | { ok: true; fsType?: number }
  | {
      ok: false;
      reason:
        | 'restricted-license'
        | 'preview-only-license'
        | 'no-subsetting-license'
        | 'bitmap-only-license';
    };

/** Canonical regex from the OIM contract for embedded font names */
export const EMBEDDED_FONT_NAME = /^oim-[0-9a-f]{8}-[A-Za-z0-9 ]{1,64}$/;

/** Byte limit per decoded variant, per the OIM contract (400 KB) */
export const EMBEDDED_FONT_MAX_BYTES = 400 * 1024;

const MAGIC = {
  woff: 'wOFF',
  woff2: 'wOF2',
} as const;

/**
 * Detects the font format ('woff' | 'woff2') from the first 4 magic bytes.
 */
export function detectFontFormat(bytes: Uint8Array): 'woff' | 'woff2' | null {
  if (!bytes || bytes.length < 4) return null;
  const magicStr = String.fromCharCode(...bytes.subarray(0, 4));
  if (magicStr === MAGIC.woff) return 'woff';
  if (magicStr === MAGIC.woff2) return 'woff2';
  return null;
}

/**
 * Validates the first 4 magic bytes of the WOFF/WOFF2 file.
 */
export function validateFontMagic(bytes: Uint8Array, format: 'woff' | 'woff2'): boolean {
  if (!bytes || bytes.length < 4) return false;
  const magicStr = String.fromCharCode(...bytes.subarray(0, 4));
  return magicStr === MAGIC[format];
}

async function inflateZlib(compressed: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined' || typeof Response === 'undefined') return null;
  try {
    const ds = new DecompressionStream('deflate');
    const writer = ds.writable.getWriter();
    void writer.write(compressed as unknown as BufferSource);
    void writer.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

/**
 * Inspects the `fsType` field of the `OS/2` table in a WOFF 1 file,
 * following the licence rules of `@oim-media/core`:
 * - Bit 1 (`0x0002`): restricted embedding (forbidden)
 * - Bit 2 (`0x0004`): preview/print only (OIM requires editable/installable)
 * - Bit 3 (`0x0008`) or `0x0000`: embedding allowed
 * - Bit 8 (`0x0100`): no subsetting / Bit 9 (`0x0200`): bitmap only
 */
export async function checkWoffEmbeddingPermission(bytes: Uint8Array): Promise<FontLicenseVerdict> {
  if (!bytes || bytes.length < 44) return { ok: true };
  if (detectFontFormat(bytes) !== 'woff') return { ok: true };

  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const numTables = v.getUint16(12, false);
  if (numTables === 0 || 44 + numTables * 20 > bytes.length) return { ok: true };

  for (let i = 0; i < numTables; i++) {
    const rec = 44 + i * 20;
    const tag = String.fromCharCode(bytes[rec], bytes[rec + 1], bytes[rec + 2], bytes[rec + 3]);
    if (tag !== 'OS/2') continue;

    const offset = v.getUint32(rec + 4, false);
    const compLength = v.getUint32(rec + 8, false);
    const origLength = v.getUint32(rec + 12, false);
    if (compLength === 0 || offset + compLength > bytes.length) return { ok: true };

    const slice = bytes.subarray(offset, offset + compLength);
    const os2 = compLength < origLength ? await inflateZlib(slice) : slice;
    if (!os2 || os2.length < 10) return { ok: true };

    const fsType = new DataView(os2.buffer, os2.byteOffset, os2.byteLength).getUint16(8, false);
    if (fsType & 0x0100) return { ok: false, reason: 'no-subsetting-license' };
    if (fsType & 0x0200) return { ok: false, reason: 'bitmap-only-license' };

    const permission = fsType & 0x000e;
    if (permission === 0 || (permission & 0x0008) !== 0) {
      return { ok: true, fsType };
    }
    if ((permission & 0x0004) !== 0) {
      return { ok: false, reason: 'preview-only-license' };
    }
    return { ok: false, reason: 'restricted-license' };
  }

  return { ok: true };
}

/**
 * Converts a Uint8Array or ArrayBuffer to a Base64 string in a web / worker environment.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Computes the hexadecimal SHA-256 hash of a byte buffer.
 */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hashBuffer = await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Simple deterministic fallback for tests where crypto.subtle is not mocked
  let hash = 0;
  for (let i = 0; i < bytes.length; i++) {
    hash = (hash * 31 + bytes[i]) >>> 0;
  }
  return hash.toString(16).padStart(8, '0').repeat(8);
}

/**
 * Builds the canonical OIM font identifier (`oim-${hash8}-${family}`).
 */
export function embeddedFontName(family: string, hashHex: string): string {
  const cleanFamily = family.replace(/[^A-Za-z0-9 ]/g, '').trim() || 'CustomFont';
  return `oim-${hashHex.slice(0, 8)}-${cleanFamily}`;
}

/**
 * Downloads each described font, validates its integrity and licence (`OS/2.fsType`),
 * and returns the fonts ready to embed plus the warnings for the user.
 */
export async function fetchAndEmbedFontsWithReport(
  descriptors: EmbeddedFontDescriptor[],
  fetchFn: typeof fetch = fetch
): Promise<FontEmbedResult> {
  const embeddedList: EmbeddedFont[] = [];
  const issues: FontIssue[] = [];
  const seenIssueUrls = new Set<string>();

  if (!descriptors || descriptors.length === 0) {
    return { fonts: embeddedList, issues };
  }

  const recordIssue = (family: string, url: string, reason: FontWarningReason) => {
    // Avoid duplicate warnings when the same font file has aliases (e.g. 'Source Sans Pro' and 'sourcesanspro')
    const key = `${url}::${reason}`;
    if (seenIssueUrls.has(key)) return;
    seenIssueUrls.add(key);
    if (!issues.some((i) => i.family.toLowerCase() === family.toLowerCase() && i.reason === reason)) {
      issues.push({ family, reason });
    }
  };

  for (const desc of descriptors) {
    try {
      if (!desc.url || !desc.family) continue;

      let arrayBuffer: ArrayBuffer | null = null;
      let effectiveFormat: 'woff' | 'woff2' = desc.format;

      // 0. Bytes already downloaded by the plugin code (same origin as Penpot)
      if (desc.bytes && desc.bytes.length > 0) {
        const src = desc.bytes;
        arrayBuffer = src.buffer.slice(src.byteOffset, src.byteOffset + src.byteLength) as ArrayBuffer;
      }

      // 1. Try the URL provided by Penpot directly
      if (!arrayBuffer) try {
        const res = await fetchFn(desc.url);
        if (res.ok) {
          arrayBuffer = await res.arrayBuffer();
        }
      } catch {
        // In the Penpot iframe, design.penpot.app may block cross-origin requests with CORS
      }

      // 2. Fall back to the Google Fonts CDN, which has CORS enabled (Access-Control-Allow-Origin: *)
      if (!arrayBuffer) {
        try {
          const familyVariants = [
            desc.family.trim(),
            desc.family.toLowerCase() === 'sourcesanspro' ? 'Source Sans Pro' : null,
          ].filter(Boolean) as string[];

          for (const fam of familyVariants) {
            if (arrayBuffer) break;
            const queryName = fam.replace(/\s+/g, '+');
            const gfontsUrls = [
              `https://fonts.googleapis.com/css2?family=${encodeURIComponent(queryName)}:wght@${desc.weight || 400}`,
              `https://fonts.googleapis.com/css?family=${encodeURIComponent(queryName)}:${desc.weight || 400}`,
            ];

            for (const url of gfontsUrls) {
              if (arrayBuffer) break;
              try {
                const cssRes = await fetchFn(url);
                if (!cssRes.ok) continue;
                const cssText = await cssRes.text();

                // Prefer the /* latin */ block to cover Western-language characters
                let fontUrlMatch = cssText.match(/\/\*\s*latin\s*\*\/[\s\S]*?@font-face\s*\{[^}]*url\(['"]?([^'"\)\s]+)['"]?\)/i);
                if (!fontUrlMatch) {
                  fontUrlMatch = cssText.match(/url\(['"]?([^'"\)\s]+)['"]?\)/i);
                }

                if (fontUrlMatch && fontUrlMatch[1]) {
                  const fontRes = await fetchFn(fontUrlMatch[1]);
                  if (fontRes.ok) {
                    arrayBuffer = await fontRes.arrayBuffer();
                  }
                }
              } catch {}
            }
          }
        } catch (gfontErr) {
          console.warn(`[OIM Font Embedding] Fallback Google Fonts for ${desc.family} failed:`, gfontErr);
        }
      }

      if (!arrayBuffer) {
        console.warn(`[OIM Font Embedding] Font ${desc.family} could not be retrieved from any source.`);
        recordIssue(desc.family, desc.url, 'download-failed');
        continue;
      }

      const bytes = new Uint8Array(arrayBuffer);

      if (bytes.length > EMBEDDED_FONT_MAX_BYTES) {
        console.warn(`[OIM Font Embedding] Font ${desc.family} exceeds 400KB limit (${bytes.length} bytes). Dropping.`);
        recordIssue(desc.family, desc.url, 'too-large');
        continue;
      }

      const detected = detectFontFormat(bytes);
      if (!detected) {
        console.warn(`[OIM Font Embedding] Font ${desc.family} has unrecognized magic header (${String.fromCharCode(...bytes.subarray(0, 4))}). Dropping.`);
        recordIssue(desc.family, desc.url, 'download-failed');
        continue;
      }

      effectiveFormat = detected;

      const license = await checkWoffEmbeddingPermission(bytes);
      if (!license.ok) {
        console.warn(`[OIM Font Embedding] Font ${desc.family} license forbids embedding (${license.reason}). Dropping.`);
        recordIssue(desc.family, desc.url, license.reason);
        continue;
      }

      const hash = await sha256Hex(bytes);
      const name = embeddedFontName(desc.family, hash);
      const base64Data = bytesToBase64(bytes);

      embeddedList.push({
        family: desc.family,
        name,
        weight: desc.weight,
        style: desc.style,
        format: effectiveFormat,
        data: base64Data,
      });

      // If the family is a readable name or a known slug, register aliases so it matches
      // whether the slot has 'Source Sans Pro' or 'sourcesanspro'
      const alias = desc.family === 'Source Sans Pro'
        ? 'sourcesanspro'
        : desc.family === 'sourcesanspro'
          ? 'Source Sans Pro'
          : null;

      if (alias && !embeddedList.some((e) => e.family === alias && e.weight === desc.weight && e.style === desc.style)) {
        embeddedList.push({
          family: alias,
          name: embeddedFontName(alias, hash),
          weight: desc.weight,
          style: desc.style,
          format: effectiveFormat,
          data: base64Data,
        });
      }
    } catch (err) {
      console.warn(`[OIM Font Embedding] Failed to fetch or encode font ${desc.family}:`, err);
      recordIssue(desc.family, desc.url, 'download-failed');
    }
  }

  return { fonts: embeddedList, issues };
}

export async function fetchAndEmbedFonts(
  descriptors: EmbeddedFontDescriptor[],
  fetchFn: typeof fetch = fetch
): Promise<EmbeddedFont[]> {
  const { fonts } = await fetchAndEmbedFontsWithReport(descriptors, fetchFn);
  return fonts;
}
