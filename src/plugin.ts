/**
 * @license
 * Copyright (c) 2026 Xue Studios LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Board, Shape, Text } from '@penpot/plugin-types';
import { MIN_FIT_FONT_PX } from './types';
import type {
  DebugProperties,
  EmbeddedFontDescriptor,
  OimBoardConfig,
  OimSlot,
  SlotFit,
  OriginalVisibilityItem,
  PenpotExportState,
  PenpotPackageState,
  PluginToUIMessage,
  RawPxGeometry,
  RawPxShadow,
  UIToPluginMessage,
} from './types';

export const FALLBACK_EMPTY_SHA256 =
  'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

let exportState: (PenpotExportState & { font_descriptors?: EmbeddedFontDescriptor[] }) | null = null;
let packageState: PenpotPackageState | null = null;

export function getExportState(): (PenpotExportState & { font_descriptors?: EmbeddedFontDescriptor[] }) | null {
  return exportState;
}

export function setExportState(state: (PenpotExportState & { font_descriptors?: EmbeddedFontDescriptor[] }) | null): void {
  exportState = state;
}

export function getPackageState(): PenpotPackageState | null {
  return packageState;
}

export function setPackageState(state: PenpotPackageState | null): void {
  packageState = state;
}

export function findNodeById(id: string): Shape | null {
  function search(node: Shape | null | undefined): Shape | null {
    if (!node) return null;
    if (node.id === id) return node;
    const container = node as { children?: Shape[] };
    if (container.children && container.children.length > 0) {
      for (const child of container.children) {
        const found = search(child);
        if (found) return found;
      }
    }
    return null;
  }
  return search(penpot.root as unknown as Shape);
}

export function collectSampleTexts(selection: Shape[]): string[] {
  const texts: string[] = [];
  function walk(node: any) {
    if (texts.length >= 10) return;
    if (node && node.type === 'text' && node.characters && typeof node.characters === 'string') {
      const clean = node.characters.trim();
      if (clean) texts.push(clean);
    }
    const container = node as { children?: Shape[] };
    if (container && container.children && Array.isArray(container.children)) {
      for (const child of container.children) walk(child);
    }
  }
  for (const s of selection) walk(s);
  return texts;
}

export function sendSelectionToUi(): void {
  const selection = penpot.selection;
  const msg: PluginToUIMessage = {
    type: 'selection-changed',
    count: selection.length,
    sampleTexts: collectSampleTexts(selection),
  };
  penpot.ui.sendMessage(msg);
}

export function arrayBufferToBase64(buffer: ArrayBuffer | Uint8Array): string {
  let binary = '';
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function hexToRgba(hex: string, opacity: number): string {
  if (!hex || !hex.startsWith('#')) return hex;
  const h = hex.replace('#', '').padEnd(6, '0');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${Number(opacity).toFixed(3)})`;
}

export function toColor(fill: any): string | null {
  // shortcut: a gradient exports as its first stop; export the gradient when text fills support one.
  const stop = fill?.fillColorGradient?.stops?.[0];
  if (stop?.color) return toColor({ fillColor: stop.color, fillOpacity: stop.opacity });
  if (!fill || (!fill.fillColor && !fill.color)) return null;
  const color = fill.fillColor || fill.color;
  const op = fill.fillOpacity !== undefined && fill.fillOpacity !== null ? fill.fillOpacity : 1;
  return op < 0.999 ? hexToRgba(color, op) : color;
}

export async function computeSha256(imageBytes: Uint8Array | null): Promise<string> {
  if (!imageBytes) return FALLBACK_EMPTY_SHA256;
  try {
    if (typeof crypto !== 'undefined' && crypto && crypto.subtle) {
      const hashBuffer = await crypto.subtle.digest('SHA-256', imageBytes as unknown as BufferSource);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
    } else {
      console.warn('[OIM] crypto.subtle is not available in this environment');
    }
  } catch (hashErr) {
    console.warn('[OIM] SHA-256 computation failed:', hashErr);
  }
  return FALLBACK_EMPTY_SHA256;
}

/**
 * Resolves the readable name of a Penpot font (e.g. "Source Sans Pro" instead of "sourcesanspro").
 */
export function resolveFontFamilyName(node: any): string {
  if (typeof penpot !== 'undefined' && penpot.fonts && typeof penpot.fonts.findById === 'function' && node.fontId) {
    try {
      const f = penpot.fonts.findById(node.fontId);
      if (f && f.name) return f.name;
    } catch {}
  }
  if (typeof penpot !== 'undefined' && penpot.fonts && typeof penpot.fonts.findByName === 'function' && node.fontFamily) {
    try {
      const f = penpot.fonts.findByName(node.fontFamily);
      if (f && f.name) return f.name;
    } catch {}
  }
  if (node.fontFamily && typeof node.fontFamily === 'string' && node.fontFamily.trim()) {
    return node.fontFamily.trim();
  }
  return 'Inter';
}

/** Whether an @font-face block's unicode-range includes `cp`; a block without one covers everything. */
function coversCodePoint(block: string, cp: number): boolean {
  const range = block.match(/unicode-range:\s*([^;]+)/i);
  if (!range) return true;
  return range[1].split(',').some((part) => {
    const [lo, hi] = part.trim().replace(/^U\+/i, '').split('-').map((h) => parseInt(h.replace(/\?/g, '0'), 16));
    return cp >= lo && cp <= (hi ?? lo);
  });
}

/**
 * Parses the @font-face blocks returned by `penpot.generateFontFaces` and extracts their descriptors.
 */
export function parseFontFaces(css: string): EmbeddedFontDescriptor[] {
  const descriptors: EmbeddedFontDescriptor[] = [];
  if (!css) return descriptors;

  const blockRegex = /@font-face\s*\{([^}]+)\}/gi;
  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(css)) !== null) {
    const block = match[1];
    const familyMatch = block.match(/font-family:\s*['"]?([^'";\n]+)['"]?/i);
    const styleMatch = block.match(/font-style:\s*['"]?(normal|italic)['"]?/i);
    const weightMatch = block.match(/font-weight:\s*['"]?([0-9]+)['"]?/i);
    const urlMatch = block.match(/url\(['"]?([^'"\)\s]+)['"]?\)/i);
    const formatMatch = block.match(/format\(['"]?([^'"\)\s]+)['"]?\)/i);

    if (familyMatch && urlMatch) {
      const rawFamily = familyMatch[1].trim();
      let family = rawFamily;
      if (typeof penpot !== 'undefined' && penpot.fonts && typeof penpot.fonts.findById === 'function') {
        try {
          const f = penpot.fonts.findById(rawFamily);
          if (f && f.name) family = f.name;
        } catch {}
      }
      const url = urlMatch[1].trim();
      const style = (styleMatch ? styleMatch[1].toLowerCase() : 'normal') as 'normal' | 'italic';
      const weight = weightMatch ? parseInt(weightMatch[1], 10) : 400;
      const format = (formatMatch ? formatMatch[1].toLowerCase() : 'woff') as 'woff' | 'woff2';

      // shortcut: one file per weight, so non-Latin scripts in other subsets are not embedded.
      // Google Fonts lists latin-ext before latin: keep the subset with the basic Latin letters.
      const hasBasicLatin = coversCodePoint(block, 0x61);
      for (const fam of rawFamily !== family ? [family, rawFamily] : [family]) {
        const i = descriptors.findIndex((d) => d.family === fam && d.weight === weight && d.style === style);
        if (i === -1) descriptors.push({ family: fam, weight, style, format, url });
        else if (hasBasicLatin) descriptors[i] = { ...descriptors[i], format, url };
      }
    }
  }
  return descriptors;
}

/**
 * Downloads the font binaries from the plugin context.
 *
 * The plugin code runs inside the Penpot page (same origin as
 * `/fonts/*.woff`), so CORS does not apply here. The UI iframe lives on another
 * origin and Penpot sends no `Access-Control-Allow-Origin`, so the UI cannot
 * download them. URLs that share a binary are downloaded once.
 */
export async function attachFontBytes(
  descriptors: EmbeddedFontDescriptor[],
  fetchFn: typeof fetch = typeof fetch !== 'undefined' ? fetch : (undefined as any)
): Promise<void> {
  if (!fetchFn) return;
  const cache = new Map<string, Uint8Array | null>();
  for (const d of descriptors) {
    if (!d.url) continue;
    if (!cache.has(d.url)) {
      try {
        const res = await fetchFn(d.url);
        cache.set(d.url, res.ok ? new Uint8Array(await res.arrayBuffer()) : null);
      } catch (e) {
        console.warn('[OIM] Could not download the font from the plugin:', d.url, e);
        cache.set(d.url, null);
      }
    }
    const bytes = cache.get(d.url);
    if (bytes && bytes.length > 0) d.bytes = bytes;
  }
}

function selectedBoard(): any {
  let board: any = penpot.selection[0];
  while (board && board.type !== 'board') {
    board = board.parent;
  }
  return board;
}

/**
 * Room added to an auto-width text's box. Penpot sizes it to the text exactly, and the web's font
 * metrics come out a hair wider, so the last letter wrapped («Discove / r»). Returns the shift of
 * the left edge for `align`, or the whole extra width for 'right'; the text stays where it was.
 */
export function autoWidthRoom(isAutoWidth: boolean, width: number, align: string, rotation = 0): number {
  // A turned text's room runs along its own axis, not the canvas x: unrotateBoxes places it.
  if (!isAutoWidth || !(width > 0) || Number(rotation) % 360) return 0;
  const room = Math.max(4, width * 0.1);
  return align === 'right' ? room : align === 'center' ? room / 2 : 0;
}

/**
 * Where a fixed box sits once fitted to its text. The viewer centres a text in its box, while
 * Penpot puts it at the top (its default) or the bottom: a box cut to the text keeps it there.
 */
export function boxOnText(boxH: number, textH: number, verticalAlign?: string, rotation = 0): { dy: number; height: number } {
  // shortcut: a turned text keeps its box, its offset runs along its own axis; fit it when one shows it.
  if (verticalAlign === 'center' || !(textH > 0) || textH >= boxH || Number(rotation) % 360) return { dy: 0, height: boxH };
  return { dy: verticalAlign === 'bottom' ? boxH - textH : 0, height: textH };
}

/**
 * The height a fixed text's lines take, read by letting Penpot grow the box to them and putting it
 * back. Penpot lays the text out a moment later, so the height is read once it changes.
 */
async function textLinesHeight(node: any): Promise<number> {
  if (node.growType !== 'fixed' || typeof node.resize !== 'function') return 0;
  const { width, height } = node;
  try {
    node.growType = 'auto-height';
    // shortcut: a text whose lines fill the box exactly waits the whole 300 ms; fine for a handful of slots.
    for (let waited = 0; waited < 300 && node.height === height; waited += 25) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    return node.height;
  } catch {
    return 0;
  } finally {
    node.growType = 'fixed';
    node.resize(width, height);
  }
}

export function saveConfig(config: OimBoardConfig): void {
  const board = selectedBoard();
  if (board && config) {
    board.setPluginData('oim-config', JSON.stringify(config));
  }
}

/**
 * Fits every language of each text slot into the box its base language takes. The .oim
 * is fixed layout: a longer language cannot push its neighbours as Penpot's flex does,
 * so it shrinks instead. Penpot lays out each language in the node at the base size and
 * steps the size down until it fits the base box; a language that only fits below
 * MIN_FIT_FONT_PX is reported as overflowing. The node is left as it was.
 */
export function fitSlotsToBoxes(slots: OimSlot[], baseLang: string): SlotFit[] {
  const fits: SlotFit[] = [];
  for (const slot of slots) {
    const content = slot.content || {};
    const base = content[baseLang];
    const node = findNodeById(slot.id) as any;
    if (!node || node.type !== 'text' || typeof base !== 'string' || !base) continue;
    // An auto-width text grows to fit each language, as Penpot shows it: nothing to shrink.
    if (slot.raw_px?.is_auto_width) continue;

    const shown = node.characters;
    const shownSize = node.fontSize;
    const baseSize = Number(slot.raw_px?.font_size_px ?? shownSize) || 16;
    const fit: SlotFit = { nodeId: slot.id, sizes: {}, overflow: [] };
    try {
      node.fontSize = String(baseSize);
      node.characters = base;
      const boxW = node.width + 0.5;
      const boxH = node.height + 0.5;
      for (const [lang, text] of Object.entries(content)) {
        if (lang === baseLang || typeof text !== 'string' || !text) continue;
        let size = baseSize;
        node.fontSize = String(size);
        node.characters = text;
        while ((node.width > boxW || node.height > boxH) && size > MIN_FIT_FONT_PX) {
          size -= 1;
          node.fontSize = String(size);
        }
        if (size < baseSize) fit.sizes[lang] = size;
        if (node.width > boxW || node.height > boxH) fit.overflow.push(lang);
      }
    } finally {
      node.characters = shown;
      node.fontSize = shownSize;
    }
    if (Object.keys(fit.sizes).length > 0 || fit.overflow.length > 0) fits.push(fit);
  }
  return fits;
}

export function updateNodeText(
  nodeId: string,
  text?: string,
  fontSize?: number | string | null
): void {
  const node = findNodeById(nodeId);
  if (node && node.type === 'text') {
    const textNode = node as unknown as Text;
    if (text !== undefined) {
      textNode.characters = text || ' ';
    }
    if (fontSize !== undefined && fontSize !== null) {
      try {
        (textNode as any).fontSize = String(fontSize);
      } catch {
        try {
          (textNode as any).fontSize = Number(fontSize);
        } catch {}
      }
    }
  }
}

/**
 * Extracts the geometry of the active text slots in the selected Board.
 *
 * ARCHITECTURE NOTE:
 * Per the OIM spec, interactive slots are strictly text (multilingual and dynamic).
 * Non-text elements (backgrounds, rectangles, photos, badges) are static and are rendered
 * into the clean base PNG (`image_bytes`).
 */
export async function exportSelection(
  baseLang = 'es',
  renderDelayMs = 250
): Promise<void> {
  try {
    const selection = penpot.selection;
    if (selection.length === 0) {
      penpot.ui.sendMessage({
        type: 'export-error',
        message: 'Please select a Board on the canvas first.',
      } as PluginToUIMessage);
      return;
    }

    // Find the containing Board
    let board: any = selection[0];
    while (board && board.type !== 'board') {
      board = board.parent;
    }

    if (!board) {
      penpot.ui.sendMessage({
        type: 'export-error',
        message: 'The selected element must be inside a Board.',
      } as PluginToUIMessage);
      return;
    }

    const boardWidth = board.width;
    const boardHeight = board.height;
    const slots: OimSlot[] = [];
    const activeSlotNodes: Shape[] = [];

    function processTextNode(node: any): void {
      if (node.type !== 'text') return;

      activeSlotNodes.push(node as Shape);

      const isSuggested =
        /^(?:\[slot\]|\[oim\]|\+1|slot:|oim:|slot$|oim$|slot[-_\s]|oim[-_\s])/i.test(
          node.name || ''
        );

      const align = node.align || node.textAlignHorizontal || 'left';
      // The box before rotation: `bounds` is the rotated outline's box, so a vertical text would export as a
      // narrow column and wrap at every letter. The player rotates the box itself.
      const w = typeof node.width === 'number' ? node.width : node.bounds?.width;
      const h = typeof node.height === 'number' ? node.height : node.bounds?.height;

      const firstLang = baseLang;

      const isAutoWidth =
        !node.growType ||
        node.growType === 'auto-width' ||
        node.growType === 'auto' ||
        (node.layoutChild && node.layoutChild.horizontalSizing === 'auto') ||
        node.horizontalSizing === 'auto';

      const resolvedFamily = resolveFontFamilyName(node);

      const slotObj: OimSlot = {
        id: node.id || `slot_${Math.random().toString(36).substr(2, 9)}`,
        name: node.name || 'Text Slot',
        isSuggested,
        locked: !!node.blocked,
        position: [0, 0],
        type: 'text',
        content: {
          [firstLang]: node.characters || '',
        },
        style: {
          fontFamily: resolvedFamily,
          fontWeight: String(node.fontWeight || '400'),
          textAlign: align,
          color:
            node.fills && node.fills.length > 0
              ? toColor(node.fills[0]) || node.fills[0].color || '#FFFFFF'
              : node.strokes && node.strokes.length > 0
                ? 'transparent'
                : '#FFFFFF',
          ...(node.fontStyle && node.fontStyle !== 'normal'
            ? { fontStyle: node.fontStyle }
            : {}),
          ...(node.textDecoration && node.textDecoration !== 'none'
            ? { textDecoration: node.textDecoration }
            : {}),
          ...(node.textTransform && node.textTransform !== 'none'
            ? { textTransform: node.textTransform }
            : {}),
          ...(node.opacity !== null &&
          node.opacity !== undefined &&
          node.opacity !== 1
            ? { opacity: node.opacity * 100 } // Penpot gives 0-1; the compile reads 0-100
            : {}),
          ...(node.rotation ? { rotation: node.rotation } : {}),
        },
        raw_px: {
          x_px:
            (typeof node.x === 'number' && typeof board.x === 'number'
              ? node.x - board.x
              : (node.boardX ?? 0)) - autoWidthRoom(isAutoWidth, w, align, node.rotation),
          y_px:
            (typeof node.y === 'number' && typeof board.y === 'number'
              ? node.y - board.y
              : (node.boardY ?? 0)),
          width_px: w + autoWidthRoom(isAutoWidth, w, 'right'),
          height_px: h,
          // Another language grows the box as Penpot does; core >= 1.36.9 caps it by the canvas.
          is_auto_width: isAutoWidth,
          font_size_px: parseFloat(node.fontSize) || 16,
          align,
          border_radius_px: node.borderRadius !== undefined ? node.borderRadius : undefined,
          letter_spacing_px:
            (() => {
              if (!node.letterSpacing || node.letterSpacing === 'normal') return 0;
              if (typeof node.letterSpacing === 'number') return node.letterSpacing;
              const parsed = parseFloat(node.letterSpacing);
              if (isNaN(parsed)) return 0;
              if (String(node.letterSpacing).includes('%')) {
                return (parsed / 100) * (node.fontSize || 16);
              }
              if (String(node.letterSpacing).includes('em')) {
                return parsed * (node.fontSize || 16);
              }
              return parsed;
            })() || undefined,
          stroke_width_px:
            node.strokes && node.strokes.length > 0
              ? node.strokes[0].strokeWidth || node.strokes[0].width || 1
              : undefined,
          stroke_color:
            node.strokes && node.strokes.length > 0
              ? node.strokes[0].strokeColor || node.strokes[0].color || '#000000'
              : undefined,
          font_sizes_px: { [firstLang]: parseFloat(node.fontSize) || 16 },
          shadows_raw_px:
            node.shadows && node.shadows.length > 0
              ? node.shadows.map(
                  (s: any): RawPxShadow => ({
                    offsetX: s.offsetX || 0,
                    offsetY: s.offsetY || 0,
                    blur: s.blur || 0,
                    color: s.color || 'rgba(0,0,0,0.5)',
                    inset: s.type === 'inner-shadow' || s.style === 'inner-shadow',
                  })
                )
              : undefined,
          blur_raw_px:
            node.blur &&
            node.blur.type === 'layer-blur' &&
            !node.blur.hidden &&
            node.blur.value > 0
              ? node.blur.value
              : undefined,
        },
        debugProperties: {
          id: node.id,
          type: node.type,
          name: node.name,
          characters: node.characters,
          fontFamily: node.fontFamily,
          fontSize: node.fontSize,
          fontWeight: node.fontWeight,
          fontStyle: node.fontStyle,
          align,
        } as DebugProperties,
      };

      slots.push(slotObj);
    }

    function traverse(node: any): void {
      if (!node) return;
      if (node.hidden === true || node.visible === false) return;
      if (node.type === 'text') {
        processTextNode(node);
        return;
      }
      if (Array.isArray(node.children)) {
        for (const child of node.children) {
          traverse(child);
        }
      }
    }

    if (board.children) {
      for (const child of board.children) {
        traverse(child);
      }
    }

    // The viewer centres a text in its box: cut each fixed box to its lines, where Penpot puts them.
    for (const slot of slots) {
      const node = slot.type === 'text' && slot.raw_px ? (findNodeById(slot.id) as any) : null;
      if (!node) continue;
      const onText = boxOnText(slot.raw_px!.height_px, await textLinesHeight(node), node.verticalAlign, node.rotation);
      slot.raw_px!.y_px += onText.dy;
      slot.raw_px!.height_px = onText.height;
    }

    // Extract WOFF font descriptors through the native Penpot API
    let font_descriptors: EmbeddedFontDescriptor[] = [];
    try {
      if (typeof penpot.generateFontFaces === 'function' && activeSlotNodes.length > 0) {
        const fontFacesCss = await penpot.generateFontFaces(activeSlotNodes);
        font_descriptors = parseFontFaces(fontFacesCss);
        await attachFontBytes(font_descriptors);
      }
    } catch (fontErr) {
      console.warn('[OIM] Error generating font faces from Penpot:', fontErr);
    }

    let savedConfig: OimBoardConfig | null = null;
    try {
      const configStr = board.getPluginData('oim-config');
      if (configStr) {
        savedConfig = JSON.parse(configStr);
      }
    } catch (e) {
      console.warn('Could not load oim-config:', e);
    }

    const user = penpot.currentUser;
    const creatorUserId = user ? user.id || (user as any).email : 'usr_anonymous';

    if (renderDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, renderDelayMs));
    }

    // Hide the text slots so the background capture has no text on top
    const originalVisibility: OriginalVisibilityItem[] = [];
    for (const node of activeSlotNodes as any[]) {
      originalVisibility.push({
        node: node as Shape,
        visible: node.visible,
        hidden: node.hidden,
        opacity: node.opacity,
        blocked: node.blocked,
      });
      try {
        if (node.blocked) node.blocked = false;
      } catch {}
      // Opacity only: a hidden child leaves its flex parent's flow and its siblings shift in the snapshot.
      try {
        node.opacity = 0;
      } catch {}
    }

    exportState = {
      board: board as Board,
      boardWidth,
      boardHeight,
      slots,
      activeSlotNodes,
      originalVisibility,
      savedConfig,
      creatorUserId,
      font_descriptors,
    };

    penpot.ui.sendMessage({
      type: 'nodes-hidden-confirm',
    } as PluginToUIMessage);
  } catch (err: any) {
    penpot.ui.sendMessage({
      type: 'export-error',
      message: 'Execution error: ' + (err?.message || String(err)),
    } as PluginToUIMessage);
  }
}

export async function finishExportSelection(): Promise<void> {
  if (!exportState) return;
  const {
    board,
    boardWidth,
    boardHeight,
    slots,
    originalVisibility,
    savedConfig,
    creatorUserId,
    font_descriptors,
  } = exportState;

  try {
    let imageBytes: Uint8Array | null = null;
    let imageHash = FALLBACK_EMPTY_SHA256;

    try {
      imageBytes = (await (board as any).export({ type: 'png' })) as Uint8Array;
      if (imageBytes) {
        imageHash = await computeSha256(imageBytes);
      }
    } finally {
      // Restore the original visibility of the text layers
      for (const item of originalVisibility) {
        const node = item.node as any;
        try {
          node.visible = item.visible !== undefined && item.visible !== null ? item.visible : true;
        } catch {}
        try {
          node.hidden = item.hidden !== undefined && item.hidden !== null ? item.hidden : false;
        } catch {}
        try {
          node.opacity = item.opacity !== undefined && item.opacity !== null ? item.opacity : 1;
        } catch {}
        try {
          if (item.blocked !== undefined && item.blocked !== null) {
            node.blocked = item.blocked;
          }
        } catch {}
      }
    }

    const readyMsg: PluginToUIMessage = {
      type: 'export-ready',
      board_id: board.id,
      oim_id: savedConfig
        ? (savedConfig.oim_id as string) || `oim_${Math.random().toString(36).substr(2, 9)}`
        : `oim_${Math.random().toString(36).substr(2, 9)}`,
      natural_width: boardWidth,
      natural_height: boardHeight,
      slots,
      image_bytes: imageBytes,
      image_hash: imageHash,
      saved_config: savedConfig,
      creator_user_id: creatorUserId,
      font_descriptors: font_descriptors || [],
    };
    penpot.ui.sendMessage(readyMsg);
  } catch (err: any) {
    penpot.ui.sendMessage({
      type: 'export-error',
      message: 'Execution error in the second phase: ' + (err?.message || String(err)),
    } as PluginToUIMessage);
  } finally {
    exportState = null;
  }
}

export async function preparePackageBackground(
  activeSlotIds: string[],
  boardId?: string
): Promise<void> {
  try {
    let board: any = boardId ? findNodeById(boardId) : null;
    if (!board) {
      const selection = penpot.selection;
      board = selection[0];
      while (board && board.type !== 'board') {
        board = board.parent;
      }
    }
    if (!board) {
      penpot.ui.sendMessage({
        type: 'export-error',
        message: 'No board selected for packaging.',
      } as PluginToUIMessage);
      return;
    }

    const originalVisibility: OriginalVisibilityItem[] = [];
    const hiddenNodes: Shape[] = [];

    for (const id of activeSlotIds) {
      const node = findNodeById(id) as any;
      if (node) {
        originalVisibility.push({
          node: node as Shape,
          visible: node.visible,
          hidden: node.hidden,
          opacity: node.opacity,
          blocked: node.blocked,
        });
        hiddenNodes.push(node as Shape);
        try {
          if (node.blocked) node.blocked = false;
        } catch {}
        // Opacity only: a hidden child leaves its flex parent's flow and its siblings shift in the snapshot.
        try {
          node.opacity = 0;
        } catch {}
      }
    }

    packageState = {
      board: board as Board,
      hiddenNodes,
      originalVisibility,
    };

    penpot.ui.sendMessage({
      type: 'package-hidden-confirm',
    } as PluginToUIMessage);
  } catch (err: any) {
    penpot.ui.sendMessage({
      type: 'export-error',
      message: 'Error preparing background: ' + (err?.message || String(err)),
    } as PluginToUIMessage);
  }
}

export async function finishPackageBackground(): Promise<void> {
  if (!packageState) return;
  const { board, originalVisibility } = packageState;

  try {
    let imageBytes: Uint8Array | null = null;
    let imageHash = FALLBACK_EMPTY_SHA256;

    try {
      imageBytes = (await (board as any).export({ type: 'png' })) as Uint8Array;
      if (imageBytes) {
        imageHash = await computeSha256(imageBytes);
      }
    } finally {
      // Restore visibility
      for (const item of originalVisibility) {
        const node = item.node as any;
        try {
          node.visible = item.visible !== undefined && item.visible !== null ? item.visible : true;
        } catch {}
        try {
          node.hidden = item.hidden !== undefined && item.hidden !== null ? item.hidden : false;
        } catch {}
        try {
          node.opacity = item.opacity !== undefined && item.opacity !== null ? item.opacity : 1;
        } catch {}
        try {
          if (item.blocked !== undefined && item.blocked !== null) {
            node.blocked = item.blocked;
          }
        } catch {}
      }
    }

    const readyMsg: PluginToUIMessage = {
      type: 'package-background-ready',
      image_bytes: imageBytes,
      image_hash: imageHash,
    };
    penpot.ui.sendMessage(readyMsg);
  } catch (err: any) {
    penpot.ui.sendMessage({
      type: 'export-error',
      message: 'Error finishing background export: ' + (err?.message || String(err)),
    } as PluginToUIMessage);
  } finally {
    packageState = null;
  }
}

export async function handleUIMessage(message: UIToPluginMessage): Promise<void> {
  if (message.type === 'ui-ready') {
    sendSelectionToUi();
  } else if (message.type === 'request-export') {
    await exportSelection(message.baseLang || 'es');
  } else if (message.type === 'nodes-hidden-confirm-reply') {
    await finishExportSelection();
  } else if (message.type === 'request-package-background') {
    await preparePackageBackground(message.activeSlotIds, message.boardId);
  } else if (message.type === 'package-hidden-confirm-reply') {
    await finishPackageBackground();
  } else if (message.type === 'save-config') {
    saveConfig(message.config);
    const fits = fitSlotsToBoxes(message.config.slots || [], String(message.config.base_lang || 'en'));
    if (fits.length > 0) {
      penpot.ui.sendMessage({ type: 'slots-fitted', fits } as PluginToUIMessage);
    }
  } else if (message.type === 'update-node-text') {
    updateNodeText(message.nodeId, message.text, message.fontSize);
  }
}

export function initPlugin(): void {
  if (typeof penpot === 'undefined') return;

  penpot.ui.open('OIM', './', {
    width: 320,
    height: 520,
  });

  penpot.ui.onMessage((message: UIToPluginMessage) => {
    void handleUIMessage(message);
  });

  penpot.on('selectionchange', () => {
    sendSelectionToUi();
  });
}

// Auto-initialize when executing in Penpot runtime
if (typeof penpot !== 'undefined') {
  initPlugin();
}
