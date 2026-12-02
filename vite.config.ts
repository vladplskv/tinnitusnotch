import tailwindcss from '@tailwindcss/vite';
import * as process from 'node:process';
import { defineConfig } from 'vite';
import solid from '@solidjs/vite-plugin';

export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [solid({ extensions: ['.tsx'] }), tailwindcss()],
  optimizeDeps: {
    exclude: ['@ui-sdk/core'],
  },
  server: {
    port: 3000,
  },
  worker: { rolldownOptions: { output: { minify: true } } },
  build: {
    outDir: 'dist/client',
    // The HTML has one entry. Vite preloads dynamic imports with modulepreload or preload.
    modulePreload: { polyfill: false },
    target: 'baseline-widely-available',
    minify: 'terser',
    terserOptions: { compress: { passes: 3, inline: 1 } },
    rolldownOptions: {
      output: {
        minify: true,
        codeSplitting: { groups: [{ name: 'workspace', tags: ['$initial'] }] },
      },
    },
    // Keep images as asset files instead of inlining them into the JS bundle.
    assetsInlineLimit: 0,
  },
  resolve: {
    tsconfigPaths: true,
  },
});
