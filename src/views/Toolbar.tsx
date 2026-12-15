import type { EraserMode, PenType, ShapeKind, TextBox, Tool } from '../lib/types'
import {
  IconArrow, IconEllipse, IconEraser, IconHand, IconHighlighter, IconImage, IconLasso, IconLine, IconPen, IconRect,
  IconShapes, IconText, IconTriangle, IconTape, IconLaser, IconRuler, IconSticky, IconElements, IconZoomWindow,
} from '../components/Icons'
import { TAPE_COLORS } from './Extras'
import { addFont, listFonts } from '../lib/fonts'
import { useState } from 'react'
import { FONTS } from './Overlays'

export const PEN_COLORS = ['#1d1d1f', '#1f4fbf', '#c62f2f', '#1f7a4a', '#7a3fb8', '#ffffff']
export const HIGHLIGHT_COLORS = ['#ffd84d', '#8ef08a', '#ff9ad5', '#8fd3ff', '#ffb35c']
export const SIZES = {
  pen: [2, 3.5, 6],
  highlighter: [12, 20, 30],
  eraser: [6, 14, 28],
  text: [16, 22, 32],
}

export interface ToolSettings {
  penColor: string
  hlColor: string
  textColor: string
  sizeIdx: { pen: number; highlighter: number; eraser: number; text: number }
  penType: PenType
  shapeKind: ShapeKind
  shapeFill: boolean
  eraserMode: EraserMode
  eraseHighlighterOnly: boolean
  textFont: TextBox['font']
  tapeColor: string
}

export const DEFAULT_SETTINGS: ToolSettings = {
  penColor: PEN_COLORS[0],
  hlColor: HIGHLIGHT_COLORS[0],
  textColor: PEN_COLORS[0],
  sizeIdx: { pen: 1, highlighter: 1, eraser: 1, text: 1 },
  penType: 'fountain',
  shapeKind: 'rect',
  shapeFill: false,
  eraserMode: 'stroke',
  eraseHighlighterOnly: false,
  textFont: 'sans',
  tapeColor: '#f2c14e',
}

const SHAPES: { id: ShapeKind; label: string; icon: (p: object) => React.ReactNode }[] = [
  { id: 'line', label: 'Line', icon: IconLine },
  { id: 'arrow', label: 'Arrow', icon: IconArrow },
  { id: 'rect', label: 'Rectangle', icon: IconRect },
  { id: 'ellipse', label: 'Ellipse', icon: IconEllipse },
  { id: 'triangle', label: 'Triangle', icon: IconTriangle },
]

export function Toolbar(props: {
  tool: Tool
  setTool: (t: Tool) => void
  s: ToolSettings
  set: (patch: Partial<ToolSettings>) => void
  onInsertImage: (f: File) => void
  ruler: boolean
  onRuler: () => void
  onSticky: () => void
  elements: boolean
  onElements: () => void
  zoomWindow: boolean
  onZoomWindow: () => void
}) {
  const { tool, s, set } = props
  const [fonts, setFonts] = useState(listFonts)
  const [fontInput, setFontInput] = useState<HTMLInputElement | null>(null)
  const colorKey = tool === 'highlighter' ? 'hlColor' : tool === 'text' ? 'textColor' : 'penColor'
  const colors = tool === 'highlighter' ? HIGHLIGHT_COLORS : PEN_COLORS
  const showColors = tool === 'pen' || tool === 'highlighter' || tool === 'shape' || tool === 'text'
  const sizeKey = tool === 'shape' ? 'pen' : tool
  const sizes = sizeKey in SIZES ? SIZES[sizeKey as keyof typeof SIZES] : []
  const activeSize = sizeKey in s.sizeIdx ? s.sizeIdx[sizeKey as keyof ToolSettings['sizeIdx']] : -1

  return (
    <div className="toolbar" onPointerDown={(e) => e.stopPropagation()}>
      <div className="tools">
        <ToolBtn label="Pen (P)" on={tool === 'pen'} onClick={() => props.setTool('pen')}><IconPen /></ToolBtn>
        <ToolBtn label="Highlighter (H)" on={tool === 'highlighter'} onClick={() => props.setTool('highlighter')}><IconHighlighter /></ToolBtn>
        <ToolBtn label="Eraser (E)" on={tool === 'eraser'} onClick={() => props.setTool('eraser')}><IconEraser /></ToolBtn>
        <ToolBtn label="Lasso (L)" on={tool === 'lasso'} onClick={() => props.setTool('lasso')}><IconLasso /></ToolBtn>
        <ToolBtn label="Shapes (S)" on={tool === 'shape'} onClick={() => props.setTool('shape')}><IconShapes /></ToolBtn>
        <ToolBtn label="Text (T)" on={tool === 'text'} onClick={() => props.setTool('text')}><IconText /></ToolBtn>
        <label className="tool" title="Insert image" aria-label="Insert image">
          <IconImage />
          <input
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) props.onInsertImage(f)
              e.target.value = ''
            }}
          />
        </label>
        <ToolBtn label="Tape (study aid)" on={tool === 'tape'} onClick={() => props.setTool('tape')}><IconTape /></ToolBtn>
        <ToolBtn label="Laser pointer (K)" on={tool === 'laser'} onClick={() => props.setTool('laser')}><IconLaser /></ToolBtn>
        <ToolBtn label="Hand (hold Space)" on={tool === 'hand'} onClick={() => props.setTool('hand')}><IconHand /></ToolBtn>
      </div>
      <div className="tools extra">
        <ToolBtn label="Ruler" on={props.ruler} onClick={props.onRuler}><IconRuler /></ToolBtn>
        <ToolBtn label="Add sticky note" on={false} onClick={props.onSticky}><IconSticky /></ToolBtn>
        <ToolBtn label="Elements and stickers" on={props.elements} onClick={props.onElements}><IconElements /></ToolBtn>
        <ToolBtn label="Zoom window" on={props.zoomWindow} onClick={props.onZoomWindow}><IconZoomWindow /></ToolBtn>
      </div>

      {tool === 'pen' && (
        <div className="group">
          <select className="mini-select" value={s.penType} aria-label="Pen type" onChange={(e) => set({ penType: e.target.value as PenType })}>
            <option value="fountain">Fountain</option>
            <option value="ball">Ballpoint</option>
            <option value="brush">Brush</option>
            <option value="pencil">Pencil</option>
          </select>
        </div>
      )}
      {tool === 'shape' && (
        <div className="group">
          {SHAPES.map((x) => (
            <button key={x.id} className={`size ${s.shapeKind === x.id ? 'on' : ''}`} aria-label={x.label} title={x.label} onClick={() => set({ shapeKind: x.id })}>
              {x.icon({ width: 18, height: 18 })}
            </button>
          ))}
          <button className={`chip ${s.shapeFill ? 'on' : ''}`} onClick={() => set({ shapeFill: !s.shapeFill })}>
            Fill
          </button>
        </div>
      )}
      {tool === 'eraser' && (
        <div className="group">
          <div className="seg small">
            <button className={s.eraserMode === 'stroke' ? 'on' : ''} onClick={() => set({ eraserMode: 'stroke' })}>Whole stroke</button>
            <button className={s.eraserMode === 'partial' ? 'on' : ''} onClick={() => set({ eraserMode: 'partial' })}>Partial</button>
          </div>
          <button className={`chip ${s.eraseHighlighterOnly ? 'on' : ''}`} onClick={() => set({ eraseHighlighterOnly: !s.eraseHighlighterOnly })}>
            Highlighter only
          </button>
        </div>
      )}
      {tool === 'text' && (
        <div className="group">
          <select
            className="mini-select"
            value={s.textFont}
            aria-label="Font"
            onChange={(e) => {
              if (e.target.value === '+add') fontInput?.click()
              else set({ textFont: e.target.value as TextBox['font'] })
            }}
          >
            {Object.entries(FONTS).map(([k, f]) => (
              <option key={k} value={k}>{f.label}</option>
            ))}
            {fonts.map((f) => (
              <option key={f.id} value={`custom:${f.id}`}>{f.name}</option>
            ))}
            <option value="+add">Add a font…</option>
          </select>
          <input
            ref={setFontInput}
            type="file"
            hidden
            accept=".ttf,.otf,.woff,.woff2,font/*"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              try {
                const f = await addFont(file)
                setFonts(listFonts())
                set({ textFont: `custom:${f.id}` })
              } catch {
                alert("That file couldn't be read as a font.")
              }
            }}
          />
        </div>
      )}
      {tool === 'lasso' && <div className="group hint">Draw around anything to select it</div>}
      {tool === 'laser' && <div className="group hint">Point at things; the trail fades away</div>}
      {tool === 'tape' && (
        <div className="group">
          {TAPE_COLORS.map((c) => (
            <button key={c} aria-label={`Tape ${c}`} className={`color ${c === s.tapeColor ? 'on' : ''}`} style={{ background: c }} onClick={() => set({ tapeColor: c })} />
          ))}
          <span className="hint">Drag to cover; tap tape to reveal</span>
        </div>
      )}

      {showColors && (
        <div className="colors">
          {colors.map((c) => (
            <button key={c} aria-label={`Color ${c}`} className={`color ${c === s[colorKey] ? 'on' : ''}`} style={{ background: c }} onClick={() => set({ [colorKey]: c })} />
          ))}
          <label className="color custom" title="Custom color">
            <input type="color" value={s[colorKey]} onChange={(e) => set({ [colorKey]: e.target.value })} />
          </label>
        </div>
      )}
      {sizes.length > 0 && (
        <div className="sizes">
          {sizes.map((v, i) => (
            <button key={v} aria-label={`Size ${i + 1}`} className={`size ${i === activeSize ? 'on' : ''}`} onClick={() => set({ sizeIdx: { ...s.sizeIdx, [sizeKey]: i } })}>
              {tool === 'text' ? <b style={{ fontSize: 11 + i * 4 }}>A</b> : <span style={{ width: 4 + i * 5, height: 4 + i * 5 }} />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function ToolBtn(props: { label: string; on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button className={`tool ${props.on ? 'on' : ''}`} aria-label={props.label} title={props.label} onClick={props.onClick}>
      {props.children}
    </button>
  )
}
