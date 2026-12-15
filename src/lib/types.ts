export type PaperTemplate = 'blank' | 'lined' | 'grid' | 'dotted' | 'cornell'
export type PaperColor = 'white' | 'cream' | 'dark'

export type Tool = 'pen' | 'highlighter' | 'eraser' | 'hand'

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
}

export interface Page {
  id: string
  notebookId: string
  template: PaperTemplate
  paperColor: PaperColor
  strokes: Stroke[]
  /** Ids of strokes erased from this page, kept so sync doesn't bring them back. */
  removedStrokeIds?: string[]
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
