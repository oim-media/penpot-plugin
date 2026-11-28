/**
 * @license
 * Copyright (c) 2026 Xue Studios LLC
 * SPDX-License-Identifier: Apache-2.0
 */
import { documentSchema, rawToDocument, type CompileInput } from '@oim-media/core/v2';

// Fields of 1.x signing: the backend recomputes them for the 2.0 document.
const SIGNING_KEYS = ['id', 'signature', 'key_version', 'signed_at', 'image_hash', 'image_hash_alg'];

/**
 * The 2.0 document for the slots the plugin extracted, built here with no network: the player
 * paints 2.0 only (1.35.0). The exported PNG stays the base (`oim:base`). The author and the
 * fonts are transport fields added after validation: the 2.0 schema is strict.
 */
export function toV2FromPayload(payload: CompileInput & { creator_user_id?: string }, fonts: unknown[] = []): Record<string, any> {
  const doc: Record<string, any> = { ...rawToDocument(payload).document };
  for (const key of SIGNING_KEYS) delete doc[key];
  keepTurnedBoxesOffCanvas(doc.layers, payload.slots_raw as any[]);
  const out: Record<string, any> = { ...documentSchema.parse(doc), creator_user_id: payload.creator_user_id };
  if (fonts.length > 0) out.fonts = fonts;
  return out;
}

/**
 * Core 1.36.9 clamps every position into the canvas, and a turned box may stand off it before its
 * turn (a vertical label at the edge): clamped, its outline moved. Puts the plugin's position back.
 * shortcut: core keeps it from oim-media/oim#263 on; drop this once the monorepo uses a release with it.
 */
function keepTurnedBoxesOffCanvas(layers: any[] | undefined, slots: any[] | undefined): void {
  const raw = new Map((slots || []).map((s) => [s?.id, s]));
  for (const layer of layers || []) {
    const s = raw.get(layer?.id);
    if (s && layer.box && Number(layer.box.rotation) % 360) {
      layer.box.x = s.x_px;
      layer.box.y = s.y_px;
    }
    keepTurnedBoxesOffCanvas(layer?.children, slots);
  }
}
