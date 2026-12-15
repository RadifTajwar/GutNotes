import { getFile, saveFile } from './files'

export interface CustomFont {
  id: string
  name: string
  fileId: string
}

const KEY = 'gutnotes.fonts'
export const listFonts = (): CustomFont[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]')
  } catch {
    return []
  }
}

async function register(f: CustomFont) {
  const file = await getFile(f.fileId)
  if (!file) return
  const face = new FontFace(`gn-${f.id}`, await file.data.arrayBuffer())
  await face.load()
  document.fonts.add(face)
}

/** Makes the fonts the user added available to text boxes. */
export async function loadFonts() {
  await Promise.all(listFonts().map((f) => register(f).catch(() => {})))
}

/** Adds a .ttf, .otf or .woff font file. */
export async function addFont(file: File) {
  const id = crypto.randomUUID().slice(0, 8)
  const fileId = (await saveFile(file, file.name)).id
  const f: CustomFont = { id, name: file.name.replace(/\.(ttf|otf|woff2?)$/i, ''), fileId }
  await register(f) // throws on a file that isn't a font
  localStorage.setItem(KEY, JSON.stringify([...listFonts(), f]))
  return f
}
