/**
 * @license
 * Copyright (c) 2026 Xue Studios LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  build: {
    target: 'es2022',
    outDir: resolve(import.meta.dirname, 'dist'),
    emptyOutDir: false,
    lib: {
      entry: resolve(import.meta.dirname, 'src/plugin.ts'),
      name: 'OimPenpotPlugin',
      formats: ['iife'],
      fileName: () => 'plugin.js',
    },
    rollupOptions: {
      output: {
        entryFileNames: 'plugin.js',
        banner: `/**\n * @license\n * Copyright (c) 2026 Xue Studios LLC\n * SPDX-License-Identifier: Apache-2.0\n */`,
      },
    },
  },
});
