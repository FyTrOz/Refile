// Refile : compilation de l'interface (Svelte + Vite).
//
// En développement, Vite sert l'interface sur 5173 et relaie /api vers le
// serveur Express (npm run dev, port 3000). Au build, chaque fichier texte est
// précompressé en brotli et gzip : Express sert directement ces versions.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

const COMPRESSIBLES = new Set(['.js', '.mjs', '.css', '.html', '.svg', '.json', '.txt', '.webmanifest']);

function precompresser() {
  let dossier = '';
  return {
    name: 'refile-precompression',
    apply: 'build',
    configResolved(config) {
      dossier = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const fichiers = fs.readdirSync(dossier, { recursive: true, withFileTypes: true }).filter((e) => e.isFile());
      for (const e of fichiers) {
        const absolu = path.join(e.parentPath, e.name);
        if (!COMPRESSIBLES.has(path.extname(e.name)) || fs.statSync(absolu).size < 1024) continue;
        const brut = fs.readFileSync(absolu);
        const br = zlib.brotliCompressSync(brut, {
          params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: brut.length },
        });
        const gz = zlib.gzipSync(brut, { level: 9 });
        if (br.length < brut.length) fs.writeFileSync(`${absolu}.br`, br);
        if (gz.length < brut.length) fs.writeFileSync(`${absolu}.gz`, gz);
      }
    },
  };
}

export default defineConfig({
  root: 'client',
  plugins: [svelte(), precompresser()],
  build: {
    outDir: '../dist/client',
    emptyOutDir: true,
    target: 'es2022',
    // Rien en data: (les polices doivent venir de 'self' pour la CSP).
    assetsInlineLimit: 0,
    reportCompressedSize: false,
    // Deux entrées : l'application, et les pages publiques (/r, /t, /d), plus légères.
    rollupOptions: {
      input: { index: path.resolve('client/index.html'), public: path.resolve('client/public.html') },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: { '/api': 'http://127.0.0.1:3000' },
  },
});
