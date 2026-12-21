import type { GraphSpec } from './graph'

export type PaperTemplate = 'blank' | 'lined' | 'grid' | 'dotted' | 'cornell'
export type PaperColor = 'white' | 'cream' | 'dark'

export type Tool = 'pen' | 'highlighter' | 'eraser' | 'lasso' | 'shape' | 'text' | 'hand' | 'tape' | 'laser'
export type PenType = 'fountain' | 'ball' | 'brush' | 'pencil'
export type ShapeKind = 'line' | 'arrow' | 'rect' | 'ellipse' | 'triangle'
export type EraserMode = 'stroke' | 'partial'

/** A point is [x, y, pressure] in page coordinates. */
export type Point = [number, number, number]

export interface Stroke {
  id: string
  tool: 'pen' | 'highlighter'
  color: string
  size: number
  /** true when points carry real stylus pressure */
  pressure: boolean
  points: Point[]
  /** Pen nib; missing means 'fountain'. */
  pen?: PenType
  /** Shapes are drawn with an even line instead of freehand ink. */
  shape?: boolean
  /** Fill colour for closed shapes. */
  fill?: string
  /** Locked items can't be selected or erased until unlocked. */
  locked?: boolean
  /** When the stroke was written (ms since 1970), to sync it with audio. */
  t?: number
  /** A connector: a line or arrow whose ends stay attached to these objects. */
  link?: { from?: string; to?: string; arrow?: boolean }
  /** Layer id; missing means the base layer. */
  layer?: string
  /** Line style: dashed or dotted (drawn with an even width). */
  dash?: 'dash' | 'dot'
  /** Pressure sensitivity 0..1 (how much the line thins); missing = the nib's default. */
  thin?: number
  /** Stabilisation 0..1 (smooths shaky lines); missing = the nib's default. */
  stab?: number
}

export interface Layer {
  id: string
  name: string
  hidden?: boolean
}

export type FontId = 'sans' | 'serif' | 'mono' | 'hand' | `custom:${string}`

/** Line spacing and line colour for ruled, grid and dotted paper. */
export interface PaperOptions {
  spacing?: number
  lineColor?: string
}

export interface TextBox {
  id: string
  x: number
  y: number
  /** Box width in page units. */
  w: number
  text: string
  color: string
  size: number
  font: FontId
  layer?: string
  /** Turn in degrees clockwise about the box's centre. */
  rot?: number
  /** Missing means left. */
  align?: 'center' | 'right'
  /** Each line shown as a bullet or numbered list item. */
  list?: 'bullet' | 'number'
}

export interface ImageItem {
  id: string
  x: number
  y: number
  w: number
  h: number
  /** data: URL of the image. */
  src: string
  locked?: boolean
  layer?: string
  /** Turn in degrees clockwise about the image's centre. */
  rot?: number
  /** Part of the source image shown, as fractions of its width and height (cropping). */
  crop?: { x: number; y: number; w: number; h: number }
  /** A typed equation: the picture is its LaTeX rendered, and can be edited again. */
  math?: MathSource
  /** A plotted graph: the picture is drawn from these equations, and can be edited again. */
  graph?: GraphSpec
}

export interface MathSource {
  tex: string
  color: string
  /** Text size in page units the equation was rendered for. */
  size: number
}

/** A strip of tape that hides what's under it until tapped (a study aid). */
export interface TapeItem {
  id: string
  x: number
  y: number
  w: number
  h: number
  color: string
}

export interface StickyNote {
  id: string
  x: number
  y: number
  w: number
  h: number
  color: string
  text: string
  /** Degrees. */
  rotation: number
}

export interface Page {
  id: string
  notebookId: string
  template: PaperTemplate
  paperColor: PaperColor
  strokes: Stroke[]
  texts?: TextBox[]
  images?: ImageItem[]
  links?: LinkItem[]
  tapes?: TapeItem[]
  stickies?: StickyNote[]
  /** Page size in page units; missing means A4 portrait. */
  w?: number
  h?: number
  /** A PDF page shown under the ink. */
  pdf?: { fileId: string; index: number }
  /** A custom template image (stored file) shown instead of the paper pattern. */
  bgFileId?: string
  paperOpts?: PaperOptions
  /** Recognised handwriting and text in images, for search. */
  ocr?: OcrResult
  /** Ids of strokes erased from this page, kept so sync doesn't bring them back. */
  removedStrokeIds?: string[]
}

export interface TextLine {
  t: string
  x: number
  y: number
  w: number
  h: number
}

export interface OcrResult {
  /** Fingerprint of the content that was recognised, to know when to redo it. */
  key: string
  lang: string
  lines: TextLine[]
}

export interface LinkItem {
  id: string
  x: number
  y: number
  w: number
  h: number
  url?: string
  pageId?: string
}

export interface OutlineEntry {
  id: string
  title: string
  pageId: string
}

export interface Notebook {
  id: string
  title: string
  folderId: string | null
  cover: string
  pageIds: string[]
  createdAt: number
  updatedAt: number
  /** Set when the notebook is in the trash. */
  trashedAt?: number
  outline?: OutlineEntry[]
  /** Starred in the library. */
  favorite?: boolean
  /** Lower-case labels that cut across folders (see lib/tags.ts). */
  tags?: string[]
  /** Uploaded cover image (data: URL), shown instead of the cover colour. */
  coverImage?: string
  /** Password lock (PBKDF2 hash). Hides the notebook's pages until unlocked. */
  lock?: { salt: string; hash: string }
  /** A QuickNote not yet filed into a folder. */
  quick?: boolean
  /** Audio recorded while writing; files live in the files store. */
  recordings?: Recording[]
  cards?: Flashcard[]
  /** Missing means an ordinary paged notebook. */
  kind?: 'whiteboard' | 'document'
  /** Extra layers above the base layer, bottom to top. */
  layers?: Layer[]
  /** Name of the base layer, when renamed. */
  baseLayerName?: string
  /** The base layer is hidden. */
  baseHidden?: boolean
  /** Body of a text document (sanitised HTML). */
  doc?: { html: string }
}

/** A whiteboard starts as one big page that grows as you write near its edges. */
export const BOARD_W = 3200
export const BOARD_H = 2200

export interface Recording {
  id: string
  fileId: string
  /** Wall-clock start, to line strokes up with the audio. */
  startedAt: number
  duration: number
  name: string
}

export interface Flashcard {
  id: string
  front: string
  back: string
  /** Picture of the selection the card was made from. */
  frontImg?: string
  /** Leitner box 0-4; higher boxes come back less often. */
  box: number
  due: number
}

export interface Folder {
  id: string
  name: string
  parentId: string | null
  createdAt: number
  /** Folder colour (any CSS colour) and an emoji shown on the tile. */
  color?: string
  icon?: string
}

/** Default page size in page units (A4 at 96 dpi). */
export const PAGE_W = 794
export const PAGE_H = 1123

export const pageW = (p: Pick<Page, 'w'>) => p.w ?? PAGE_W
export const pageH = (p: Pick<Page, 'h'>) => p.h ?? PAGE_H

export const PAGE_SIZES: { id: string; label: string; w: number; h: number }[] = [
  { id: 'a4', label: 'A4', w: 794, h: 1123 },
  { id: 'letter', label: 'Letter', w: 816, h: 1056 },
  { id: 'a5', label: 'A5', w: 559, h: 794 },
  { id: 'square', label: 'Square', w: 900, h: 900 },
  { id: 'wide', label: '16:9', w: 1280, h: 720 },
]
