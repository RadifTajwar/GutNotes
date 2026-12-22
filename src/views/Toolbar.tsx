import type { EraserMode, PenType, ShapeKind, TextBox, Tool } from '../lib/types'
import { t as tr } from '../lib/i18n'
import {
  IconArrow, IconEllipse, IconEraser, IconHand, IconHighlighter, IconImage, IconLasso, IconLine, IconPen, IconRect,
  IconShapes, IconText, IconTriangle, IconSigma, IconGraph, IconTape, IconLaser, IconRuler, IconSticky, IconElements, IconZoomWindow,
} from '../components/Icons'
import { TAPE_COLORS } from './Extras'
import { addFont, listFonts } from '../lib/fonts'
import { useRef, useState } from 'react'
import { Menu, Modal } from '../components/Modal'
import { FONTS } from './Overlays'
import { MiAlignCenter, MiAlignLeft, MiAlignRight, MiEyedropper, MiListBullet, MiListNone, MiListNumber, MiMoreV, MiPlus, MiSliders } from '../components/MenuIcons'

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
  /** Pen line style. */
  penDash: 'solid' | 'dash' | 'dot'
  /** Pressure sensitivity 0..1, or null for the nib's default. */
  penThin: number | null
  /** Stabilisation 0..1, or null for the nib's default. */
  penStab: number | null
  /** Exact pen width from the thickness slider, or null to use the three size buttons. */
  penWidth: number | null
  /** Hand-drawn lines and shapes straighten as soon as they're drawn. */
  autoShapes: boolean
  /** Scribbling back and forth over ink erases it. Off by default: fast, small handwriting can look like a scribble. */
  scribbleErase: boolean
  /** Colours saved from the colour picker, shared by pen, highlighter and text. */
  myColors: string[]
  /** After erasing, switch back to the tool used before the eraser. */
  eraserReturn: boolean
  /** Text box alignment and list style for new and edited boxes. */
  textAlign: 'left' | 'center' | 'right'
  textList: 'none' | 'bullet' | 'number'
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
  penDash: 'solid',
  penThin: null,
  penStab: null,
  penWidth: null,
  autoShapes: false,
  scribbleErase: false,
  myColors: [],
  eraserReturn: false,
  textAlign: 'left',
  textList: 'none',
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
  /** Pick a colour from the page for the current tool. */
  onEyedropper?: () => void
  tool: Tool
  setTool: (t: Tool) => void
  s: ToolSettings
  set: (patch: Partial<ToolSettings>) => void
  onInsertImage: (f: File) => void
  onInsertMath: () => void
  onInsertGraph: () => void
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
  const optionsBtn = useRef<HTMLButtonElement>(null)
  const [customize, setCustomize] = useState(false)
  const [penOpts, setPenOpts] = useState(false)
  const hide = (label: string) => s.hiddenTools.includes(label.replace(/ \(.*\)$/, ''))
  const colorKey = tool === 'highlighter' ? 'hlColor' : tool === 'text' ? 'textColor' : 'penColor'
  const colors = tool === 'highlighter' ? HIGHLIGHT_COLORS : PEN_COLORS
  const showColors = tool === 'pen' || tool === 'highlighter' || tool === 'shape' || tool === 'text'
  const sizeKey = tool === 'shape' ? 'pen' : tool
  const sizes = sizeKey in SIZES ? SIZES[sizeKey as keyof typeof SIZES] : []
  const activeSize = sizeKey in s.sizeIdx ? s.sizeIdx[sizeKey as keyof ToolSettings['sizeIdx']] : -1

  return (
    <div className={`toolbar pos-${s.toolbarPos}`} role="toolbar" aria-label={tr('Tools')} onPointerDown={(e) => e.stopPropagation()}>
      <div className="tb-row tb-tools">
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
        <ToolBtn hidden={hide("Insert equation")} label="Insert equation" on={false} onClick={props.onInsertMath}><IconSigma /></ToolBtn>
        <ToolBtn hidden={hide("Insert graph")} label="Insert graph" on={false} onClick={props.onInsertGraph}><IconGraph /></ToolBtn>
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
      <div className="new-wrap tb-options">
        <button ref={optionsBtn} className={`tool ${menu ? 'open' : ''}`} aria-label={tr('Toolbar options')} title={tr('Toolbar options')} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>
          <MiMoreV width={20} height={20} />
        </button>
        {menu && (
          <Menu
            anchor={optionsBtn.current}
            onClose={() => setMenu(false)}
            items={[
              { label: 'Toolbar at the top', on: s.toolbarPos === 'top', onSelect: () => set({ toolbarPos: 'top' }) },
              { label: 'Toolbar at the bottom', on: s.toolbarPos === 'bottom', onSelect: () => set({ toolbarPos: 'bottom' }) },
              { label: 'Toolbar on the left', on: s.toolbarPos === 'left', onSelect: () => set({ toolbarPos: 'left' }) },
              { label: 'Hide toolbar (\\)', onSelect: () => set({ toolbarHidden: true }) },
              { sep: true, label: 'Choose tools…', onSelect: () => setCustomize(true) },
            ]}
          />
        )}
      </div>
      </div>
      <div className="tb-row tb-opts">

      {tool === 'pen' && (
        <div className="group">
          <select className="mini-select pen-type" value={s.penType} aria-label={tr('Pen type')} onChange={(e) => set({ penType: e.target.value as PenType })}>
            <option value="fountain">{tr('Fountain')}</option>
            <option value="ball">{tr('Ballpoint')}</option>
            <option value="brush">{tr('Brush')}</option>
            <option value="pencil">{tr('Pencil')}</option>
          </select>
          <button
            className={`size ${penOpts || s.penDash !== 'solid' || s.penWidth || s.penThin !== null || s.penStab !== null || s.autoShapes || s.scribbleErase ? 'on' : ''}`}
            title={tr('Pen settings')}
            aria-label={tr('Pen settings')}
            onClick={() => setPenOpts((v) => !v)}
          >
            <MiSliders width={18} height={18} />
          </button>
          {penOpts && (
            <Modal title="Pen settings" onClose={() => setPenOpts(false)} footer={<button className="btn primary" onClick={() => setPenOpts(false)}>{tr('Done')}</button>}>
            <div className="pen-opts" role="group" aria-label={tr('Pen settings')}>
              <div className="pen-row">
                <span>{tr('Line style')}</span>
              <div className="seg small line-style" aria-label={tr('Line style')}>
                {(['solid', 'dash', 'dot'] as const).map((d) => (
                  <button key={d} className={s.penDash === d ? 'on' : ''} title={tr(d === 'solid' ? 'Solid' : d === 'dash' ? 'Dashed' : 'Dotted')} onClick={() => set({ penDash: d })}>
                    {d === 'solid' ? '—' : d === 'dash' ? '- -' : '···'}
                  </button>
                ))}
              </div>
              </div>
              <label>
                <span>{tr('Thickness')}</span>
                <input type="range" min={0.5} max={24} step={0.5} value={s.penWidth ?? SIZES.pen[s.sizeIdx.pen]} onChange={(e) => set({ penWidth: Number(e.target.value) })} />
                <output>{(s.penWidth ?? SIZES.pen[s.sizeIdx.pen]).toFixed(1)}</output>
              </label>
              <label>
                <span>{tr('Pressure sensitivity')}</span>
                <input type="range" min={0} max={0.95} step={0.05} value={s.penThin ?? 0.6} onChange={(e) => set({ penThin: Number(e.target.value) })} />
              </label>
              <label>
                <span>{tr('Stabilisation')}</span>
                <input type="range" min={0} max={1} step={0.05} value={s.penStab ?? 0.35} onChange={(e) => set({ penStab: Number(e.target.value) })} />
              </label>
              <label className="check">
                <input type="checkbox" checked={s.autoShapes} onChange={(e) => set({ autoShapes: e.target.checked })} /> {tr('Straighten lines and shapes automatically')}
              </label>
              <label className="check">
                <input type="checkbox" checked={s.scribbleErase} onChange={(e) => set({ scribbleErase: e.target.checked })} /> {tr('Scribble over ink to erase it')}
              </label>
              <button className="btn" onClick={() => set({ penWidth: null, penThin: null, penStab: null })}>
                {tr('Reset')}
              </button>
            </div>
            </Modal>
          )}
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
          <button
            className={`chip ${s.eraserReturn ? 'on' : ''}`}
            title={tr('After erasing, go back to the tool you used before')}
            onClick={() => set({ eraserReturn: !s.eraserReturn })}
          >
            {tr('Back to last tool')}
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
          <div className="seg small" aria-label={tr('Alignment')}>
            {(['left', 'center', 'right'] as const).map((a) => (
              <button key={a} className={s.textAlign === a ? 'on' : ''} title={tr(a === 'left' ? 'Align left' : a === 'center' ? 'Centre' : 'Align right')} onClick={() => set({ textAlign: a })}>
                {a === 'left' ? <MiAlignLeft width={16} height={16} /> : a === 'center' ? <MiAlignCenter width={16} height={16} /> : <MiAlignRight width={16} height={16} />}
              </button>
            ))}
          </div>
          <div className="seg small" aria-label={tr('List')}>
            {(['none', 'bullet', 'number'] as const).map((l) => (
              <button key={l} className={s.textList === l ? 'on' : ''} title={tr(l === 'none' ? 'No list' : l === 'bullet' ? 'Bullets' : 'Numbers')} onClick={() => set({ textList: l })}>
                {l === 'none' ? <MiListNone width={16} height={16} /> : l === 'bullet' ? <MiListBullet width={16} height={16} /> : <MiListNumber width={16} height={16} />}
              </button>
            ))}
          </div>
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
          {s.myColors.map((c) => (
            <button
              key={`my-${c}`}
              aria-label={`Saved color ${c}`}
              title={tr('Saved colour (right-click to remove)')}
              className={`color mine ${c === s[colorKey] ? 'on' : ''}`}
              style={{ background: c }}
              onClick={() => set({ [colorKey]: c })}
              onContextMenu={(e) => {
                e.preventDefault()
                set({ myColors: s.myColors.filter((x) => x !== c) })
              }}
            />
          ))}
          <label className="color custom" title={tr('Custom color')}>
            <input
              type="color"
              aria-label={tr('Custom colour')}
              value={s[colorKey].slice(0, 7)}
              onChange={(e) => set({ [colorKey]: e.target.value })}
              onBlur={(e) => {
                const c = e.target.value
                if (![...colors, ...s.myColors].includes(c)) set({ myColors: [...s.myColors, c].slice(-8) })
              }}
            />
          </label>
          {props.onEyedropper && (
            <button className="color eyedrop" title={tr('Pick a colour from the page')} aria-label={tr('Eyedropper')} onClick={props.onEyedropper}>
              <MiEyedropper width={16} height={16} />
            </button>
          )}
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
              <MiPlus width={14} height={14} />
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

const TOOL_NAMES = ['Pen', 'Highlighter', 'Eraser', 'Lasso', 'Shapes', 'Text', 'Insert image', 'Insert equation', 'Insert graph', 'Tape', 'Laser pointer', 'Hand', 'Ruler', 'Add sticky note', 'Elements and stickers', 'Zoom window']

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
