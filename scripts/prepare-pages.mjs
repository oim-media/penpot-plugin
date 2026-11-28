/**
 * @license
 * Copyright (c) 2026 Xue Studios LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = resolve(root, 'dist');
const penpotDir = resolve(distDir, 'penpot');

mkdirSync(penpotDir, { recursive: true });

// Raíz del paquete (dev server en :5190)
copyFileSync(resolve(distDir, 'plugin.js'), resolve(root, 'plugin.js'));

// Paquete estático bajo /penpot/* para Cloudflare Pages (plugins.oim.media/penpot/manifest.json)
copyFileSync(resolve(root, 'manifest.json'), resolve(penpotDir, 'manifest.json'));
copyFileSync(resolve(root, 'icon.svg'), resolve(penpotDir, 'icon.svg'));
copyFileSync(resolve(root, 'auth-callback.html'), resolve(penpotDir, 'auth-callback.html'));
copyFileSync(resolve(distDir, 'index.html'), resolve(penpotDir, 'index.html'));
copyFileSync(resolve(distDir, 'plugin.js'), resolve(penpotDir, 'plugin.js'));
copyFileSync(resolve(root, 'public', '_headers'), resolve(distDir, '_headers'));

// Retirar copias duplicadas en la raíz de dist/ y dejar una página mínima sin formularios
rmSync(resolve(distDir, 'plugin.js'), { force: true });
writeFileSync(
  resolve(distDir, 'index.html'),
  `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>OIM Plugins</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#09090b;color:#f4f4f5;font:14px/1.5 system-ui,sans-serif}main{text-align:center;padding:24px}code{color:#f59e0b}</style></head><body><main><h1>OIM Plugins</h1><p>Penpot manifest: <code>/penpot/manifest.json</code></p></main></body></html>\n`,
  'utf8'
);
