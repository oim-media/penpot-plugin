/**
 * @license
 * Copyright (c) 2026 Xue Studios LLC
 * SPDX-License-Identifier: Apache-2.0
 */
import { rawToDocument, type CompileInput } from '@oim-media/core/v2';
import { documentSchema } from '@oim-media/core/v2/schema';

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
  const out: Record<string, any> = { ...documentSchema.parse(doc), creator_user_id: payload.creator_user_id };
  if (fonts.length > 0) out.fonts = fonts;
  return out;
}
