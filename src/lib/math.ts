/**
 * Renders LaTeX to a self-contained SVG (glyphs as paths, no fonts needed), so typed math can be
 * placed on a page as an image and exported to PDF like any other picture. MathJax loads on first use.
 */
let engine: Promise<(tex: string) => string> | null = null

function load() {
  engine ??= (async () => {
    const [{ mathjax }, { TeX }, { SVG }, { liteAdaptor }, { RegisterHTMLHandler }, { AllPackages }] = await Promise.all([
      import('mathjax-full/js/mathjax.js'),
      import('mathjax-full/js/input/tex.js'),
      import('mathjax-full/js/output/svg.js'),
      import('mathjax-full/js/adaptors/liteAdaptor.js'),
      import('mathjax-full/js/handlers/html.js'),
      import('mathjax-full/js/input/tex/AllPackages.js'),
    ])
    const adaptor = liteAdaptor()
    RegisterHTMLHandler(adaptor)
    const doc = mathjax.document('', {
      InputJax: new TeX({ packages: AllPackages.filter((p: string) => p !== 'bussproofs') }),
      OutputJax: new SVG({ fontCache: 'local' }),
    })
    return (tex: string) => {
      const node = doc.convert(tex, { display: true })
      return adaptor.innerHTML(node)
    }
  })()
  return engine
}

export interface MathImage {
  src: string
  /** Size in page units for the given font size. */
  w: number
  h: number
}

/** LaTeX → SVG data URL sized for text of `size` page units. Throws on invalid LaTeX. */
export async function latexToImage(tex: string, color: string, size = 24): Promise<MathImage> {
  const render = await load()
  let svg = render(tex)
  if (/data-mjx-error|merror/.test(svg)) throw new Error('That math could not be typeset.')
  // MathJax sizes in ex units; 1ex ≈ 0.45em.
  const ex = (attr: string) => Number(new RegExp(`${attr}="([\\d.]+)ex"`).exec(svg)?.[1] ?? 0)
  const w = Math.max(10, ex('width') * size * 0.45)
  const h = Math.max(10, ex('height') * size * 0.45)
  svg = svg
    .replace(/width="[\d.]+ex"/, `width="${w.toFixed(1)}"`)
    .replace(/height="[\d.]+ex"/, `height="${h.toFixed(1)}"`)
    .replace(/currentColor/g, color)
    .replace(/style="[^"]*"/, '')
  if (!svg.includes('xmlns=')) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
  return { src: `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`, w, h }
}
