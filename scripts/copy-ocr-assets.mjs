// Copies the handwriting-recognition engine (tesseract.js) and its English model
// into public/ocr so the app can recognise handwriting offline without a CDN.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const out = join(process.cwd(), 'public', 'ocr')
mkdirSync(join(out, 'lang'), { recursive: true })

const pkgDir = (name) => dirname(require.resolve(`${name}/package.json`))
const copies = [
  [join(pkgDir('tesseract.js'), 'dist', 'worker.min.js'), join(out, 'worker.min.js')],
  ...['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js'].map((f) => [
    join(pkgDir('tesseract.js-core'), f),
    join(out, f),
  ]),
  [join(pkgDir('@tesseract.js-data/eng'), '4.0.0_best_int', 'eng.traineddata.gz'), join(out, 'lang', 'eng.traineddata.gz')],
]
for (const [from, to] of copies) {
  if (!existsSync(from)) {
    console.warn(`[ocr] missing ${from}`)
    continue
  }
  copyFileSync(from, to)
}
console.log('[ocr] assets copied to public/ocr')
