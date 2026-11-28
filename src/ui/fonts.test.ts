/**
 * @license
 * Copyright (c) 2026 Xue Studios LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect, vi } from 'vitest';
import { deflateSync } from 'node:zlib';
import {
  embeddedFontName,
  detectFontFormat,
  validateFontMagic,
  checkWoffEmbeddingPermission,
  fetchAndEmbedFonts,
  fetchAndEmbedFontsWithReport,
  sha256Hex,
} from './fonts';

function buildMinimalWoff(fsType: number, compress = true): Uint8Array {
  const os2 = new Uint8Array(78);
  new DataView(os2.buffer).setUint16(8, fsType, false);
  const payload = compress ? new Uint8Array(deflateSync(os2)) : os2;
  const headerLen = 44 + 20;
  const out = new Uint8Array(headerLen + payload.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x774f4646, false); // 'wOFF'
  v.setUint32(4, 0x00010000, false);
  v.setUint32(8, out.length, false);
  v.setUint16(12, 1, false); // numTables = 1
  // Table record 'OS/2'
  out[44] = 0x4f; out[45] = 0x53; out[46] = 0x2f; out[47] = 0x32;
  v.setUint32(48, headerLen, false); // offset
  v.setUint32(52, payload.length, false); // compLength
  v.setUint32(56, os2.length, false); // origLength
  out.set(payload, headerLen);
  return out;
}
import type { EmbeddedFontDescriptor } from '../types';

describe('Penpot Font Embedding for OIM Schema Compliance', () => {
  it('generates canonical embedded font names matching EMBEDDED_FONT_NAME regex', () => {
    const hash = 'a1b2c3d4e5f67890abcdef1234567890abcdef1234567890abcdef1234567890';
    const name = embeddedFontName('Inter', hash);
    expect(name).toBe('oim-a1b2c3d4-Inter');
    expect(/^oim-[0-9a-f]{8}-[A-Za-z0-9 ]{1,64}$/.test(name)).toBe(true);
  });

  it('validates wOFF and wOF2 magic bytes correctly', () => {
    // wOFF: 0x77 0x4F 0x46 0x46
    const woff = new Uint8Array([0x77, 0x4f, 0x46, 0x46, 0x00, 0x01]);
    expect(detectFontFormat(woff)).toBe('woff');
    expect(validateFontMagic(woff, 'woff')).toBe(true);
    expect(validateFontMagic(woff, 'woff2')).toBe(false);

    // wOF2: 0x77 0x4F 0x46 0x32
    const woff2 = new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0x00, 0x01]);
    expect(detectFontFormat(woff2)).toBe('woff2');
    expect(validateFontMagic(woff2, 'woff2')).toBe(true);
    expect(validateFontMagic(woff2, 'woff')).toBe(false);

    // Corrupt bytes
    const corrupt = new Uint8Array([0x00, 0x01, 0x02, 0x03]);
    expect(detectFontFormat(corrupt)).toBeNull();
    expect(validateFontMagic(corrupt, 'woff')).toBe(false);
  });

  it('downloads font bytes and creates conforming EmbeddedFont objects including alias', async () => {
    // Mock WOFF font (valid magic wOFF followed by zeros)
    const mockWoffBytes = new Uint8Array([0x77, 0x4f, 0x46, 0x46, 0x00, 0x00, 0x00, 0x20]);
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: async () => mockWoffBytes.buffer,
    });

    const descriptors: EmbeddedFontDescriptor[] = [
      {
        family: 'sourcesanspro',
        weight: 400,
        style: 'normal',
        format: 'woff',
        url: 'https://design.penpot.app/fonts/sourcesanspro-regular.woff',
      },
    ];

    const embedded = await fetchAndEmbedFonts(descriptors, mockFetch as unknown as typeof fetch);

    // Registra tanto 'sourcesanspro' como el alias 'Source Sans Pro' para infalibilidad de coincidencia
    expect(embedded).toHaveLength(2);
    expect(embedded.some((e) => e.family === 'sourcesanspro')).toBe(true);
    expect(embedded.some((e) => e.family === 'Source Sans Pro')).toBe(true);
    expect(embedded[0].weight).toBe(400);
    expect(embedded[0].style).toBe('normal');
    expect(embedded[0].format).toBe('woff');
    expect(embedded[0].name).toMatch(/^oim-[0-9a-f]{8}-/);
    expect(typeof embedded[0].data).toBe('string');
    expect(embedded[0].data.length).toBeGreaterThan(0);
  });

  it('uses bytes pre-fetched by the plugin context without any network call', async () => {
    const mockFetch = vi.fn();
    const bytes = new Uint8Array([0x77, 0x4f, 0x46, 0x46, 0x00, 0x00, 0x00, 0x20]);
    const embedded = await fetchAndEmbedFonts(
      [{ family: 'Lato', weight: 400, style: 'normal', format: 'woff', url: 'https://design.penpot.app/fonts/lato.woff', bytes }],
      mockFetch as unknown as typeof fetch
    );
    expect(mockFetch).not.toHaveBeenCalled();
    expect(embedded).toHaveLength(1);
    expect(embedded[0].format).toBe('woff');
  });

  it('drops fonts that fail to download or exceed size limit gracefully without throwing', async () => {
    const mockFetch = vi.fn().mockRejectedValue(new Error('Network error'));
    const descriptors: EmbeddedFontDescriptor[] = [
      {
        family: 'brokenfont',
        weight: 700,
        style: 'italic',
        format: 'woff',
        url: 'https://example.com/broken.woff',
      },
    ];

    const { fonts, issues } = await fetchAndEmbedFontsWithReport(descriptors, mockFetch as unknown as typeof fetch);
    expect(fonts).toHaveLength(0);
    expect(issues).toEqual([{ family: 'brokenfont', reason: 'download-failed' }]);
  });

  it('enforces OS/2 fsType embedding permissions on WOFF fonts and emits user warnings', async () => {
    expect((await checkWoffEmbeddingPermission(buildMinimalWoff(0x0000))).ok).toBe(true);
    expect((await checkWoffEmbeddingPermission(buildMinimalWoff(0x0008, false))).ok).toBe(true);
    expect(await checkWoffEmbeddingPermission(buildMinimalWoff(0x0002))).toEqual({
      ok: false,
      reason: 'restricted-license',
    });
    expect(await checkWoffEmbeddingPermission(buildMinimalWoff(0x0004))).toEqual({
      ok: false,
      reason: 'preview-only-license',
    });
    expect(await checkWoffEmbeddingPermission(buildMinimalWoff(0x0100))).toEqual({
      ok: false,
      reason: 'no-subsetting-license',
    });

    const restrictedBytes = buildMinimalWoff(0x0002);
    const { fonts, issues } = await fetchAndEmbedFontsWithReport([
      {
        family: 'Corp Restricted',
        weight: 400,
        style: 'normal',
        format: 'woff',
        url: 'https://example.com/restricted.woff',
        bytes: restrictedBytes,
      },
      {
        family: 'corp-alias',
        weight: 400,
        style: 'normal',
        format: 'woff',
        url: 'https://example.com/restricted.woff',
        bytes: restrictedBytes,
      },
    ]);

    expect(fonts).toHaveLength(0);
    expect(issues).toEqual([{ family: 'Corp Restricted', reason: 'restricted-license' }]);
  });
});
