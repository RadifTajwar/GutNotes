import type { EraserMode, PenType, ShapeKind, TextBox, Tool } from '../lib/types'
import { t as tr } from '../lib/i18n'
import {
  IconArrow, IconEllipse, IconEraser, IconHand, IconHighlighter, IconImage, IconLasso, IconLine, IconPen, IconRect,
  IconShapes, IconText, IconTriangle, IconTape, IconLaser, IconRuler, IconSticky, IconElements, IconZoomWindow,
} from '../components/Icons'
import { TAPE_COLORS } from './Extras'
import { addFont, listFonts } from '../lib/fonts'
import { useState } from 'react'
import { Menu, Modal } from '../components/Modal'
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
  /** Highlights over PDF or typed text snap to straight bars over the words. */
  hlFollowText: boolean
  textFont: TextBox['font']
  tapeColor: string
  /** Tools hidden from the toolbar. */
  hiddenTools: string[]
  toolbarPos: 'top' | 'bottom' | 'left'
  toolbarHidden: boolean
  presets: PenPreset[]
}

export interface PenPreset {
  color: string
  sizeIdx: number
  penType: PenType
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
  hlFollowText: true,
  textFont: 'sans',
  tapeColor: '#f2c14e',
  hiddenTools: [],
  toolbarPos: 'top',
  toolbarHidden: false,
  presets: [],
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
  const [menu, setMenu] = useState(false)
  const [customize, setCustomize] = useState(false)
  const hide = (label: string) => s.hiddenTools.includes(label.replace(/ \(.*\)$/, ''))
  const colorKey = tool === 'highlighter' ? 'hlColor' : tool === 'text' ? 'textColor' : 'penColor'
  const colors = tool === 'highlighter' ? HIGHLIGHT_COLORS : PEN_COLORS
  const showColors = tool === 'pen' || tool === 'highlighter' || tool === 'shape' || tool === 'text'
  const sizeKey = tool === 'shape' ? 'pen' : tool
  const sizes = sizeKey in SIZES ? SIZES[sizeKey as keyof typeof SIZES] : []
  const activeSize = sizeKey in s.sizeIdx ? s.sizeIdx[sizeKey as keyof ToolSettings['sizeIdx']] : -1

  return (
    <div className={`toolbar pos-${s.toolbarPos}`} role="toolbar" aria-label={tr('Tools')} onPointerDown={(e) => e.stopPropagation()}>
      <div className="tools">
        <ToolBtn hidden={hide("Pen (P)")} label="Pen (P)" on={tool === 'pen'} onClick={() => props.setTool('pen')}><IconPen /></ToolBtn>
        <ToolBtn hidden={hide("Highlighter (H)")} label="Highlighter (H)" on={tool === 'highlighter'} onClick={() => props.setTool('highlighter')}><IconHighlighter /></ToolBtn>
        <ToolBtn hidden={hide("Eraser (E)")} label="Eraser (E)" on={tool === 'eraser'} onClick={() => props.setTool('eraser')}><IconEraser /></ToolBtn>
        <ToolBtn hidden={hide("Lasso (L)")} label="Lasso (L)" on={tool === 'lasso'} onClick={() => props.setTool('lasso')}><IconLasso /></ToolBtn>
        <ToolBtn hidden={hide("Shapes (S)")} label="Shapes (S)" on={tool === 'shape'} onClick={() => props.setTool('shape')}><IconShapes /></ToolBtn>
        <ToolBtn hidden={hide("Text (T)")} label="Text (T)" on={tool === 'text'} onClick={() => props.setTool('text')}><IconText /></ToolBtn>
        <label className="tool" title={tr('Insert image')} aria-label={tr('Insert image')} hidden={hide('Insert image')}>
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
        <ToolBtn hidden={hide("Tape (study aid)")} label="Tape (study aid)" on={tool === 'tape'} onClick={() => props.setTool('tape')}><IconTape /></ToolBtn>
        <ToolBtn hidden={hide("Laser pointer (K)")} label="Laser pointer (K)" on={tool === 'laser'} onClick={() => props.setTool('laser')}><IconLaser /></ToolBtn>
        <ToolBtn hidden={hide("Hand (hold Space)")} label="Hand (hold Space)" on={tool === 'hand'} onClick={() => props.setTool('hand')}><IconHand /></ToolBtn>
      </div>
      <div className="tools extra">
        <ToolBtn hidden={hide("Ruler")} label="Ruler" on={props.ruler} onClick={props.onRuler}><IconRuler /></ToolBtn>
        <ToolBtn hidden={hide("Add sticky note")} label="Add sticky note" on={false} onClick={props.onSticky}><IconSticky /></ToolBtn>
        <ToolBtn hidden={hide("Elements and stickers")} label="Elements and stickers" on={props.elements} onClick={props.onElements}><IconElements /></ToolBtn>
        <ToolBtn hidden={hide("Zoom window")} label="Zoom window" on={props.zoomWindow} onClick={props.onZoomWindow}><IconZoomWindow /></ToolBtn>
      </div>

      {tool === 'pen' && (
        <div className="group">
          <select className="mini-select" value={s.penType} aria-label={tr('Pen type')} onChange={(e) => set({ penType: e.target.value as PenType })}>
            <option value="fountain">{tr('Fountain')}</option>
            <option value="ball">{tr('Ballpoint')}</option>
            <option value="brush">{tr('Brush')}</option>
            <option value="pencil">{tr('Pencil')}</option>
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
            {tr('Fill')}
          </button>
        </div>
      )}
      {tool === 'highlighter' && (
        <div className="group">
          <button
            className={`chip ${s.hlFollowText ? 'on' : ''}`}
            title={tr('Highlights over PDF or typed text become straight bars over the words')}
            onClick={() => set({ hlFollowText: !s.hlFollowText })}
          >
            {tr('Follow text')}
          </button>
        </div>
      )}
      {tool === 'eraser' && (
        <div className="group">
          <div className="seg small">
            <button className={s.eraserMode === 'stroke' ? 'on' : ''} onClick={() => set({ eraserMode: 'stroke' })}>{tr('Whole stroke')}</button>
            <button className={s.eraserMode === 'partial' ? 'on' : ''} onClick={() => set({ eraserMode: 'partial' })}>{tr('Partial')}</button>
          </div>
          <button className={`chip ${s.eraseHighlighterOnly ? 'on' : ''}`} onClick={() => set({ eraseHighlighterOnly: !s.eraseHighlighterOnly })}>
            {tr('Highlighter only')}
          </button>
        </div>
      )}
      {tool === 'text' && (
        <div className="group">
          <select
            className="mini-select"
            value={s.textFont}
            aria-label={tr('Font')}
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
            <option value="+add">{tr('Add a font…')}</option>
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
      {tool === 'lasso' && <div className="group hint">{tr('Draw around anything to select it')}</div>}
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
          <label className="color custom" title={tr('Custom color')}>
            <input type="color" aria-label={tr('Custom colour')} value={s[colorKey]} onChange={(e) => set({ [colorKey]: e.target.value })} />
          </label>
        </div>
      )}
      {tool === 'pen' && (
        <div className="presets" aria-label={tr('Pen presets')}>
          {s.presets.map((pr, i) => (
            <button
              key={i}
              className="preset"
              title={`Preset: ${pr.penType} ${pr.color}`}
              aria-label={`Pen preset ${i + 1}`}
              onClick={() => set({ penColor: pr.color, penType: pr.penType, sizeIdx: { ...s.sizeIdx, pen: pr.sizeIdx } })}
              onContextMenu={(e) => {
                e.preventDefault()
                set({ presets: s.presets.filter((_, j) => j !== i) })
              }}
            >
              <span style={{ background: pr.color, width: 6 + pr.sizeIdx * 4, height: 6 + pr.sizeIdx * 4 }} />
            </button>
          ))}
          {s.presets.length < 6 && (
            <button
              className="preset add"
              title={tr('Save this pen as a preset (right-click a preset to remove it)')}
              aria-label={tr('Save pen preset')}
              onClick={() => set({ presets: [...s.presets, { color: s.penColor, penType: s.penType, sizeIdx: s.sizeIdx.pen }] })}
            >
              +
            </button>
          )}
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
      <div className="new-wrap">
        <button className="tool" aria-label={tr('Toolbar options')} title={tr('Toolbar options')} onClick={() => setMenu((v) => !v)}>
          ⋮
        </button>
        {menu && (
          <Menu
            onClose={() => setMenu(false)}
            items={[
              { label: 'Toolbar at the top', onSelect: () => set({ toolbarPos: 'top' }) },
              { label: 'Toolbar at the bottom', onSelect: () => set({ toolbarPos: 'bottom' }) },
              { label: 'Toolbar on the left', onSelect: () => set({ toolbarPos: 'left' }) },
              { label: 'Hide toolbar (\\)', onSelect: () => set({ toolbarHidden: true }) },
              { label: 'Choose tools…', onSelect: () => setCustomize(true) },
            ]}
          />
        )}
      </div>
      {customize && (
        <Modal title={tr('Choose tools')} onClose={() => setCustomize(false)} footer={<button className="btn primary" onClick={() => setCustomize(false)}>{tr('Done')}</button>}>
          <div className="tool-checks">
            {TOOL_NAMES.map((n) => (
              <label key={n}>
                <input
                  type="checkbox"
                  checked={!s.hiddenTools.includes(n)}
                  onChange={(e) => set({ hiddenTools: e.target.checked ? s.hiddenTools.filter((x) => x !== n) : [...s.hiddenTools, n] })}
                />
                {n}
              </label>
            ))}
          </div>
        </Modal>
      )}
    </div>
  )
}

const TOOL_NAMES = ['Pen', 'Highlighter', 'Eraser', 'Lasso', 'Shapes', 'Text', 'Insert image', 'Tape', 'Laser pointer', 'Hand', 'Ruler', 'Add sticky note', 'Elements and stickers', 'Zoom window']

function ToolBtn(props: { label: string; on: boolean; hidden?: boolean; onClick: () => void; children: React.ReactNode }) {
  if (props.hidden) return null
  const key = / \(.*\)$/.exec(props.label)?.[0] ?? ''
  const label = tr(props.label.slice(0, props.label.length - key.length)) + key
  return (
    <button className={`tool ${props.on ? 'on' : ''}`} aria-label={label} aria-pressed={props.on} title={label} onClick={props.onClick}>
      {props.children}
    </button>
  )
}
