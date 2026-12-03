import { build } from 'esbuild'
import { cp } from 'node:fs/promises'

await Promise.all(['cmaps', 'standard_fonts'].map(folder =>
  cp(`node_modules/pdfjs-dist/${folder}`, `dist/main/pdf-assets/${folder}`, { recursive: true })))

await build({
  entryPoints: { app: 'src/main/app.ts', preload: 'src/preload/index.ts' },
  outdir: 'dist/main',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  target: 'node24',
  external: ['electron'],
})
