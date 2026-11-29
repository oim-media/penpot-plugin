/**
 * @license
 * Copyright (c) 2026 Xue Studios LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  autoWidthRoom,
  boxOnText,
  initPlugin,
  exportSelection,
  finishExportSelection,
  preparePackageBackground,
  finishPackageBackground,
  saveConfig,
  updateNodeText,
  handleUIMessage,
  hexToRgba,
  toColor,
  computeSha256,
  arrayBufferToBase64,
  findNodeById,
  parseFontFaces,
  resolveFontFamilyName,
  attachFontBytes,
  collectSampleTexts,
  sendSelectionToUi,
  FALLBACK_EMPTY_SHA256,
} from './plugin';
import type { OimBoardConfig, PluginToUIMessage } from './types';

describe('Penpot OIM Exporter Plugin Core (TypeScript)', () => {
  let sentMessages: PluginToUIMessage[];
  let mockBoard: any;
  let mockShadowEllipse: any;
  let mockTextNode: any;
  let mockBgNode: any;
  let mockPenpot: any;

  beforeEach(() => {
    sentMessages = [];

    mockBoard = {
      id: '626dbdde-4150-8022-8008-206002a321eb',
      name: 'Burger Shop Grand Opening',
      type: 'board',
      x: 2852,
      y: 50,
      width: 1000,
      height: 1000,
      pluginData: {} as Record<string, string>,
      getPluginData: vi.fn((key: string) => mockBoard.pluginData[key] || null),
      setPluginData: vi.fn((key: string, val: string) => {
        mockBoard.pluginData[key] = val;
      }),
      export: vi.fn(async () => new Uint8Array([1, 2, 3, 4])),
    };

    mockShadowEllipse = {
      id: '626dbdde-4150-8022-8008-206002a321ec',
      name: 'shadow [slot]',
      type: 'circle',
      x: 3133,
      y: 787,
      width: 501,
      height: 126,
      bounds: {
        x: 3133,
        y: 787,
        width: 501,
        height: 126,
      },
      boardX: 281,
      boardY: 737,
      parent: mockBoard,
      blur: {
        id: '7904f75f-8221-803e-8008-1f178d7fd6d0',
        type: 'layer-blur',
        value: 16,
        hidden: false,
      },
      fills: [
        {
          fillColor: '#000000',
          fillOpacity: 0.35,
        },
      ],
      strokes: [],
      shadows: [],
      visible: true,
      hidden: false,
      blocked: false,
      opacity: 1,
      export: vi.fn(async () => new Uint8Array([10, 20])),
    };

    mockTextNode = {
      id: 'text-node-slot-1',
      name: 'title [slot]',
      type: 'text',
      x: 2900,
      y: 100,
      width: 400,
      height: 60,
      bounds: {
        x: 2900,
        y: 100,
        width: 400,
        height: 60,
      },
      boardX: 48,
      boardY: 50,
      parent: mockBoard,
      characters: 'Grand Opening Special Burger',
      fontSize: '32',
      fontFamily: 'sourcesanspro',
      fontWeight: '700',
      align: 'left',
      fills: [{ fillColor: '#FFFFFF', fillOpacity: 1 }],
      strokes: [],
      shadows: [],
      visible: true,
      hidden: false,
      blocked: false,
      opacity: 1,
    };

    mockBgNode = {
      id: 'bg-decorative',
      name: 'background',
      type: 'rect',
      x: 2852,
      y: 50,
      width: 1000,
      height: 1000,
      parent: mockBoard,
      fills: [{ fillColor: '#0E1015', fillOpacity: 1 }],
      visible: true,
      hidden: false,
      blocked: false,
    };

    mockBoard.children = [mockBgNode, mockShadowEllipse, mockTextNode];

    mockPenpot = {
      selection: [mockBoard],
      root: mockBoard,
      currentUser: { id: 'usr_mock_123', email: 'test@oim.media' },
      generateFontFaces: vi.fn(async () => `@font-face {
        font-family: 'sourcesanspro';
        font-style: normal;
        font-weight: 400;
        src: url(https://design.penpot.app/fonts/sourcesanspro-regular.woff) format('woff');
      }`),
      ui: {
        open: vi.fn(),
        sendMessage: vi.fn((msg: PluginToUIMessage) => {
          sentMessages.push(msg);
        }),
        onMessage: vi.fn(),
      },
      on: vi.fn(),
    };

    (globalThis as any).penpot = mockPenpot;
  });

  it('keeps the subset that has the basic Latin letters, not the first one listed', () => {
    const css = `
      @font-face { font-family: 'DM Sans'; font-style: normal; font-weight: 600;
        src: url(https://fonts.gstatic.com/dm-latin-ext.woff2) format('woff2');
        unicode-range: U+0100-02BA, U+1E00-1E9F; }
      @font-face { font-family: 'DM Sans'; font-style: normal; font-weight: 600;
        src: url(https://fonts.gstatic.com/dm-latin.woff2) format('woff2');
        unicode-range: U+0000-00FF, U+0131, U+2000-206F; }
    `;
    const parsed = parseFontFaces(css);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].url).toBe('https://fonts.gstatic.com/dm-latin.woff2');
  });

  it('parses @font-face blocks into structured font descriptors', () => {
    const css = `
      @font-face {
        font-family: 'Inter';
        font-style: normal;
        font-weight: 400;
        font-display: block;
        src: url(https://design.penpot.app/fonts/inter-regular.woff) format('woff');
      }
      @font-face {
        font-family: "sourcesanspro";
        font-style: italic;
        font-weight: 700;
        src: url(https://design.penpot.app/fonts/sourcesanspro-bolditalic.woff2) format('woff2');
      }
    `;

    const parsed = parseFontFaces(css);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toEqual({
      family: 'Inter',
      style: 'normal',
      weight: 400,
      format: 'woff',
      url: 'https://design.penpot.app/fonts/inter-regular.woff',
    });
    expect(parsed[1]).toEqual({
      family: 'sourcesanspro',
      style: 'italic',
      weight: 700,
      format: 'woff2',
      url: 'https://design.penpot.app/fonts/sourcesanspro-bolditalic.woff2',
    });
  });

  it('extracts ONLY text nodes as slots and ignores non-text shapes (rectangles, circles, etc.)', async () => {
    await exportSelection('es', 0);

    expect(sentMessages).toContainEqual({ type: 'nodes-hidden-confirm' });

    await finishExportSelection();

    const readyMsg = sentMessages.find((m) => m.type === 'export-ready') as any;
    expect(readyMsg).toBeDefined();

    // Only mockTextNode must be extracted as a slot!
    // mockShadowEllipse (circle) and mockBgNode (rect) must NOT be slots!
    expect(readyMsg.slots).toHaveLength(1);
    expect(readyMsg.slots[0].type).toBe('text');
    expect(readyMsg.slots[0].name).toBe('title [slot]');
    expect(readyMsg.slots[0].content).toEqual({ es: 'Grand Opening Special Burger' });

    // Font descriptors must be extracted from text slots
    expect(readyMsg.font_descriptors).toBeDefined();
    expect(readyMsg.font_descriptors).toHaveLength(1);
    expect(readyMsg.font_descriptors[0].family).toBe('sourcesanspro');
  });

  it('restores node visibility after exporting background snapshot', async () => {
    await exportSelection('es', 0);
    // Hidden by opacity only, so a flex parent keeps its place and the siblings do not shift.
    expect(mockTextNode.opacity).toBe(0);
    expect(mockTextNode.visible).not.toBe(false);
    expect(mockTextNode.hidden).not.toBe(true);

    await finishExportSelection();
    expect(mockTextNode.opacity).toBe(1);
  });

  it('correctly prepares and finishes packaging background', async () => {
    await preparePackageBackground(['text-node-slot-1'], mockBoard.id);
    expect(sentMessages).toContainEqual({ type: 'package-hidden-confirm' });
    // Hidden by opacity only, so a flex parent keeps its place and the siblings do not shift.
    expect(mockTextNode.opacity).toBe(0);
    expect(mockTextNode.visible).not.toBe(false);
    expect(mockTextNode.hidden).not.toBe(true);

    await finishPackageBackground();
    expect(mockTextNode.opacity).toBe(1);
    const bgReady = sentMessages.find((m) => m.type === 'package-background-ready') as any;
    expect(bgReady).toBeDefined();
    expect(bgReady.image_bytes).toBeInstanceOf(Uint8Array);
  });

  it('updates text node characters and font size from UI in real time', () => {
    updateNodeText('text-node-slot-1', 'Updated Burger Text', 42);
    expect(mockTextNode.characters).toBe('Updated Burger Text');
    expect(mockTextNode.fontSize).toBe('42');

    updateNodeText('text-node-slot-1', undefined, 28);
    expect(mockTextNode.characters).toBe('Updated Burger Text');
    expect(mockTextNode.fontSize).toBe('28');
  });

  it('shrinks each language to fit the base box and reports one that cannot', async () => {
    // Fixed-width Penpot text, 100px wide: a line holds 100/(size*0.5) characters, each line is size*1.2 tall.
    const node: any = { id: 'multi-lang', type: 'text', width: 100, parent: mockBoard, fontSize: '20' };
    const layout = () => {
      const perLine = Math.floor(100 / (Number(node.fontSize) * 0.5));
      const lines = String(node._chars).split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / perLine)), 0);
      node.height = lines * Number(node.fontSize) * 1.2;
    };
    Object.defineProperty(node, 'characters', { get: () => node._chars, set: (v: string) => { node._chars = v; layout(); } });
    let size = '20';
    Object.defineProperty(node, 'fontSize', { get: () => size, set: (v: string) => { size = String(v); if (node._chars) layout(); } });
    node.characters = 'Discover';
    mockBoard.children = [node];

    await handleUIMessage({
      type: 'save-config',
      config: {
        base_lang: 'en',
        slots: [{ id: 'multi-lang', content: { en: 'Discover', es: 'Descubrir ahora', ja: 'x'.repeat(400) } } as any],
      },
    });

    const fitted = sentMessages.find((m) => m.type === 'slots-fitted') as any;
    // EN: 8 chars on one 24px line at 20px. ES (15 chars) fits one line from 13px down.
    expect(fitted.fits).toEqual([{ nodeId: 'multi-lang', sizes: { es: 13, ja: 8 }, overflow: ['ja'] }]);
    // The canvas is left as it was.
    expect(node.characters).toBe('Discover');
    expect(node.fontSize).toBe('20');
  });

  it('saves and recovers oim-config metadata correctly on Board', () => {
    const config: OimBoardConfig = {
      oim_id: 'oim_custom_id_123',
      slots: [],
    };
    saveConfig(config);
    expect(mockBoard.setPluginData).toHaveBeenCalledWith(
      'oim-config',
      JSON.stringify(config)
    );
  });

  it('converts hex to rgba and parses fill colors properly', () => {
    expect(hexToRgba('#FFFFFF', 0.5)).toBe('rgba(255,255,255,0.500)');
    expect(toColor({ fillColor: '#FF0000', fillOpacity: 0.8 })).toBe('rgba(255,0,0,0.800)');
    expect(toColor({ fillColor: '#00FF00', fillOpacity: 1 })).toBe('#00FF00');
    expect(toColor(null)).toBeNull();
    // A gradient fill keeps its first stop instead of falling back to white.
    expect(
      toColor({ fillColorGradient: { stops: [{ color: '#F5F57A', opacity: 1, offset: 0 }, { color: '#2A546A', opacity: 1, offset: 1 }] } })
    ).toBe('#F5F57A');
  });

  it('exports layer opacity on the 0-100 scale the compile reads', async () => {
    mockTextNode.opacity = 0.8;
    await exportSelection('es', 0);
    await finishExportSelection();
    const readyMsg = sentMessages.find((m) => m.type === 'export-ready') as any;
    expect(readyMsg.slots[0].style.opacity).toBe(80);
  });

  it('correctly handles UI message routing', async () => {
    handleUIMessage({ type: 'ui-ready' });
    expect(mockPenpot.ui.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'selection-changed',
        count: 1,
        sampleTexts: expect.any(Array),
      })
    );

    handleUIMessage({
      type: 'update-node-text',
      nodeId: 'text-node-slot-1',
      text: 'Direct message update',
    });
    expect(mockTextNode.characters).toBe('Direct message update');
  });

  it('resolves human-readable font family name from penpot font catalog', () => {
    (globalThis as any).penpot = {
      fonts: {
        findById: vi.fn((id: string) => (id === 'sourcesanspro' ? { name: 'Source Sans Pro' } : null)),
        findByName: vi.fn((name: string) => (name === 'sourcesanspro' ? { name: 'Source Sans Pro' } : null)),
      },
    };

    expect(resolveFontFamilyName({ fontId: 'sourcesanspro', fontFamily: 'sourcesanspro' })).toBe('Source Sans Pro');
    expect(resolveFontFamilyName({ fontFamily: 'sourcesanspro' })).toBe('Source Sans Pro');
    expect(resolveFontFamilyName({ fontFamily: 'Roboto' })).toBe('Roboto');
    expect(resolveFontFamilyName({})).toBe('Inter');
  });

  it('attaches font bytes fetched in plugin context, once per URL', async () => {
    const fetchFn = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new Uint8Array([0x77, 0x4f, 0x46, 0x46]).buffer }));
    const descs: any[] = [
      { family: 'Source Sans Pro', weight: 400, style: 'normal', format: 'woff', url: 'u1' },
      { family: 'sourcesanspro', weight: 400, style: 'normal', format: 'woff', url: 'u1' },
    ];
    await attachFontBytes(descs, fetchFn as any);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(descs[0].bytes.length).toBe(4);
    expect(descs[1].bytes.length).toBe(4);
  });

  it('manifest.json declares version 2 for subpath hosting and initPlugin opens relative root', () => {
    const manifestPath = resolve(__dirname, '../manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

    // Penpot v1 strips the path from manifest URLs (origin = domain root), breaking /penpot/*
    expect(manifest.version).toBeGreaterThanOrEqual(2);
    expect(manifest.description.length).toBeLessThanOrEqual(200);
    expect(manifest.icon).toBe('icon.svg');
    expect(manifest.code).toBe('plugin.js');

    initPlugin();
    expect(mockPenpot.ui.open).toHaveBeenCalledWith('OIM', './', {
      width: 320,
      height: 520,
    });
  });

  it('extracts texts inside nested boards/flex containers using root-board-relative coordinates and skips hidden containers', async () => {
    const nestedVisibleText = {
      id: 'nested-text-1',
      name: 'button label',
      type: 'text',
      x: 2920,
      y: 800,
      width: 200,
      height: 24,
      boardX: 16,
      boardY: 12,
      characters: "Let's start",
      fontSize: '16',
      fontFamily: 'Inter',
      fontWeight: '600',
      align: 'center',
      fills: [{ fillColor: '#111111', fillOpacity: 1 }],
      strokes: [],
      shadows: [],
      visible: true,
      hidden: false,
      blocked: false,
      opacity: 1,
    };

    const nestedFlexBoard = {
      id: 'nested-board-button',
      name: 'button',
      type: 'board',
      x: 2904,
      y: 788,
      width: 232,
      height: 48,
      visible: true,
      hidden: false,
      children: [nestedVisibleText],
    };

    const hiddenNestedText = {
      id: 'hidden-text-1',
      name: 'hidden label',
      type: 'text',
      x: 2950,
      y: 200,
      width: 100,
      height: 20,
      characters: 'Should not extract',
      fills: [{ fillColor: '#FFFFFF', fillOpacity: 1 }],
      visible: true,
      hidden: false,
    };

    const hiddenNestedBoard = {
      id: 'hidden-board',
      name: 'hidden container',
      type: 'board',
      hidden: true,
      visible: false,
      children: [hiddenNestedText],
    };

    mockBoard.children = [mockTextNode, nestedFlexBoard, hiddenNestedBoard];

    await exportSelection('en', 0);
    await finishExportSelection();

    const readyMsg = sentMessages.find((m) => m.type === 'export-ready') as any;
    expect(readyMsg).toBeDefined();
    expect(readyMsg.slots).toHaveLength(2);
    expect(readyMsg.slots.map((s: any) => s.id)).toEqual(['text-node-slot-1', 'nested-text-1']);
    expect(readyMsg.slots[1].content).toEqual({ en: "Let's start" });
    // Auto-width and centred: 10 % room (20px) split on both sides.
    expect(readyMsg.slots[1].raw_px.x_px).toBe(2920 - 2852 - 10);
    expect(readyMsg.slots[1].raw_px.width_px).toBe(220);
    expect(readyMsg.slots[1].raw_px.y_px).toBe(800 - 50);
  });

  it('exports a rotated text with its box before rotation, not the rotated outline', async () => {
    const vertical = {
      id: 'vertical-text', name: 'your playlist', type: 'text', x: 2900, y: 300, width: 120, height: 20,
      bounds: { x: 2950, y: 250, width: 20, height: 120 }, rotation: 270, growType: 'fixed',
      characters: 'your playlist', fontSize: '16', align: 'left', fills: [{ fillColor: '#000000', fillOpacity: 1 }],
      visible: true, hidden: false, opacity: 1,
    };
    mockBoard.children = [vertical];
    await exportSelection('en', 0);
    await finishExportSelection();
    const slot = (sentMessages.find((m) => m.type === 'export-ready') as any).slots[0];
    expect([slot.raw_px.width_px, slot.raw_px.height_px]).toEqual([120, 20]);
    expect(slot.style.rotation).toBe(270);
    expect(slot.raw_px.is_auto_width).toBe(false);
  });

  it('marks an auto-width text so other languages grow its box, and leaves it out of the fit', async () => {
    const label = {
      id: 'auto-text', name: 'Discover', type: 'text', x: 30, y: 37, width: 160, height: 46,
      growType: 'auto-width', characters: 'Discover', fontSize: '38', align: 'left',
      fills: [{ fillColor: '#000000', fillOpacity: 1 }], visible: true, hidden: false, opacity: 1,
    };
    mockBoard.children = [label];
    await exportSelection('en', 0);
    await finishExportSelection();
    const slot = (sentMessages.find((m) => m.type === 'export-ready') as any).slots[0];
    expect(slot.raw_px.is_auto_width).toBe(true);

    // Grows with its words, as Penpot's auto-width does: without the skip, ES would be shrunk.
    let chars = 'Discover';
    Object.defineProperty(label, 'characters', { get: () => chars, set: (v: string) => { chars = v; label.width = v.length * 20; } });
    sentMessages.length = 0;
    await handleUIMessage({
      type: 'save-config',
      config: { base_lang: 'en', slots: [{ id: 'auto-text', content: { en: 'Discover', es: 'Descubrir' }, raw_px: { is_auto_width: true } } as any] },
    });
    expect(sentMessages.find((m) => m.type === 'slots-fitted')).toBeUndefined();
  });

  it('gives an auto-width text room by its alignment and leaves a fixed one alone', () => {
    expect(autoWidthRoom(true, 100, 'left')).toBe(0);
    expect(autoWidthRoom(true, 100, 'center')).toBe(5);
    expect(autoWidthRoom(true, 100, 'right')).toBe(10);
    expect(autoWidthRoom(true, 20, 'right')).toBe(4);
    expect(autoWidthRoom(false, 100, 'right')).toBe(0);
    expect(autoWidthRoom(true, 95, 'right', 270)).toBe(0);
  });

  it('moves a fixed box onto its text, since the viewer centres the text in its box', () => {
    expect(boxOnText(220, 96, 'bottom')).toEqual({ dy: 124, height: 96 });
    expect(boxOnText(220, 96, 'top')).toEqual({ dy: 0, height: 96 });
    expect(boxOnText(220, 96, undefined)).toEqual({ dy: 0, height: 96 }); // Penpot's default is top
    expect(boxOnText(220, 96, 'center')).toEqual({ dy: 0, height: 220 });
    expect(boxOnText(80, 96, 'bottom')).toEqual({ dy: 0, height: 80 }); // overflowing text: keep the box
    expect(boxOnText(220, 96, 'bottom', 90)).toEqual({ dy: 0, height: 220 });
  });
});
