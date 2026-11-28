/**
 * @license
 * Copyright (c) 2026 Xue Studios LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Board, Shape } from '@penpot/plugin-types';

export interface RawPxShadow {
  offsetX: number;
  offsetY: number;
  blur: number;
  color: string;
  inset?: boolean;
}

export interface RawPxGeometry {
  x_px: number;
  y_px: number;
  width_px: number;
  height_px: number;
  font_size_px?: number;
  align: string;
  border_radius_px?: number | null;
  letter_spacing_px?: number;
  stroke_width_px?: number;
  stroke_color?: string;
  font_sizes_px?: Record<string, number>;
  is_auto_width?: boolean;
  shadows_raw_px?: RawPxShadow[];
  blur_raw_px?: number;
}

export interface OimSlotStyle {
  fontFamily?: string;
  fontWeight?: string;
  textAlign?: string;
  color?: string;
  fontStyle?: string;
  textDecoration?: string;
  textTransform?: string;
  objectFit?: 'fill' | 'contain' | 'cover';
  opacity?: number;
  rotation?: number;
  backgroundColor?: string;
  filter?: string;
  borderRadius?: number;
}

export interface DebugProperties {
  id?: string;
  type?: string;
  name?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  opacity?: number;
  rotation?: number;
  visible?: boolean;
  locked?: boolean;
  parent?: { id: string; type: string; name: string } | null;
  constraints?: unknown;
  layout?: unknown;
  layoutChild?: unknown;
  horizontalSizing?: unknown;
  verticalSizing?: unknown;
  fills?: unknown;
  strokes?: unknown;
  shadows?: unknown;
  borderRadius?: unknown;
  characters?: string;
  fontFamily?: string;
  fontSize?: unknown;
  fontWeight?: unknown;
  fontStyle?: string;
  align?: string;
  textAlignHorizontal?: string;
  textAlignVertical?: string;
  growType?: string;
  letterSpacing?: unknown;
  lineHeight?: unknown;
  textTransform?: string;
  textDecoration?: string;
}

export interface EmbeddedFontDescriptor {
  family: string;
  weight: number;
  style: 'normal' | 'italic';
  format: 'woff' | 'woff2';
  url: string;
  /** Bytes de la fuente descargados en el contexto del plugin (mismo origen que Penpot, sin CORS). */
  bytes?: Uint8Array;
}

export interface EmbeddedFont {
  family: string;
  name: string;
  weight: number;
  style: 'normal' | 'italic';
  format: 'woff' | 'woff2';
  data: string; // base64
}

export interface OimSlot {
  id: string;
  name: string;
  isSuggested: boolean;
  locked: boolean;
  position: [number, number];
  type: 'text';
  content?: Record<string, string>;
  style: OimSlotStyle;
  raw_px: RawPxGeometry;
  debugProperties?: DebugProperties;
  isActive?: boolean;
  /** «Translate all» skips it: brands, names, prices. Plugin only, never exported. */
  noTranslate?: boolean;
  interaction?: Record<string, unknown>;
}

export interface CleanPayloadConfig {
  oimId?: string;
  creatorUserId?: string;
  /** Who may reopen the file in the editor: anyone, its author, or no one. */
  reedit?: 'public' | 'author_only' | 'sealed';
  fonts?: EmbeddedFont[];
}

export interface OimBoardConfig {
  oim_id?: string;
  slots?: OimSlot[];
  [key: string]: unknown;
}

export interface OriginalVisibilityItem {
  node: Shape;
  visible?: boolean;
  hidden?: boolean;
  opacity?: number;
  blocked?: boolean;
}

export interface PenpotExportState {
  board: Board;
  boardWidth: number;
  boardHeight: number;
  slots: OimSlot[];
  activeSlotNodes: Shape[];
  originalVisibility: OriginalVisibilityItem[];
  savedConfig: OimBoardConfig | null;
  creatorUserId: string;
}

export interface PenpotPackageState {
  board: Board;
  hiddenNodes: Shape[];
  originalVisibility: OriginalVisibilityItem[];
}

export type UIToPluginMessage =
  | { type: 'ui-ready' }
  | { type: 'request-export'; baseLang?: string }
  | { type: 'nodes-hidden-confirm-reply' }
  | { type: 'request-package-background'; activeSlotIds: string[]; boardId?: string }
  | { type: 'package-hidden-confirm-reply' }
  | { type: 'save-config'; config: OimBoardConfig }
  | { type: 'update-node-text'; nodeId: string; text?: string; fontSize?: number | string | null };

/** Smallest size, in px, a language may shrink to before the panel warns that it overflows. */
export const MIN_FIT_FONT_PX = 8;

/** Font sizes (px) that make each language fit its slot's base box; `overflow` lists languages that still do not fit. */
export interface SlotFit {
  nodeId: string;
  sizes: Record<string, number>;
  overflow: string[];
}

export type PluginToUIMessage =
  | { type: 'slots-fitted'; fits: SlotFit[] }
  | { type: 'selection-changed'; count: number; sampleTexts?: string[] }
  | { type: 'export-error'; message: string }
  | { type: 'nodes-hidden-confirm' }
  | {
      type: 'export-ready';
      board_id: string;
      oim_id: string;
      natural_width: number;
      natural_height: number;
      slots: OimSlot[];
      image_bytes: Uint8Array | null;
      image_hash: string;
      saved_config: OimBoardConfig | null;
      creator_user_id: string;
      font_descriptors?: EmbeddedFontDescriptor[];
    }
  | { type: 'package-hidden-confirm' }
  | { type: 'package-background-ready'; image_bytes: Uint8Array | null; image_hash: string };
