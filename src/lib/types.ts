export type PaperTemplate = 'blank' | 'lined' | 'grid' | 'dotted' | 'cornell'
export type PaperColor = 'white' | 'cream' | 'dark'

export type Tool = 'pen' | 'highlighter' | 'eraser' | 'lasso' | 'shape' | 'text' | 'hand'
export type PenType = 'fountain' | 'ball' | 'brush'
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
  font: 'sans' | 'serif' | 'mono' | 'hand'
}

export interface ImageItem {
  id: string
  x: number
  y: number
  w: number
  h: number
  /** data: URL of the image. */
  src: string
}

export interface Page {
  id: string
  notebookId: string
  template: PaperTemplate
  paperColor: PaperColor
  strokes: Stroke[]
  texts?: TextBox[]
  images?: ImageItem[]
}

export interface Notebook {
  id: string
  title: string
  folderId: string | null
  cover: string
  pageIds: string[]
  createdAt: number
  updatedAt: number
}

export interface Folder {
  id: string
  name: string
  parentId: string | null
  createdAt: number
}

/** Page size in page units (A4 at 96 dpi). */
export const PAGE_W = 794
export const PAGE_H = 1123
