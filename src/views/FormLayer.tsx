import { useEffect, useState } from 'react'
import { formFields } from '../lib/pdf'
import { CHECK, RADIO, fieldValue, setFieldValue, type FormField } from '../lib/forms'
import { t as tr } from '../lib/i18n'
import type { Page } from '../lib/types'

const stop = (e: React.SyntheticEvent) => e.stopPropagation()

/**
 * Inputs laid over a PDF page's form fields while filling in a form. Answers
 * are saved as text boxes on the page (see lib/forms.ts) when a field loses focus.
 */
export function FormLayer({ page, zoom, onChange }: { page: Page; zoom: number; onChange: (next: Page) => void }) {
  const [fields, setFields] = useState<FormField[]>([])
  const [draft, setDraft] = useState<Record<string, string>>({})
  useEffect(() => {
    let alive = true
    void formFields(page).then((f) => alive && setFields(f))
    return () => void (alive = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page.pdf?.fileId, page.pdf?.index])
  if (!fields.length) return null
  const save = (f: FormField, value: string) => {
    setDraft((d) => {
      const { [f.id]: _gone, ...rest } = d
      return rest
    })
    if ((fieldValue(page, f) ?? '') !== value) onChange(setFieldValue(page, f, value, fields))
  }
  return (
    <div className="form-layer" onPointerDown={stop} onPointerMove={stop} onPointerUp={stop}>
      {fields.map((f) => {
        const style = { left: f.x * zoom, top: f.y * zoom, width: f.w * zoom, height: f.h * zoom, fontSize: Math.max(10, Math.min(f.h * 0.6, 15) * zoom) }
        const saved = fieldValue(page, f)
        const label = f.name.replace(/[._]/g, ' ')
        if (f.readOnly) return null
        if (f.kind === 'check' || f.kind === 'radio') {
          const on = !!saved
          return (
            <button
              key={f.id}
              type="button"
              className={`form-field mark ${f.kind} ${on ? 'on' : ''}`}
              style={style}
              role={f.kind === 'check' ? 'checkbox' : 'radio'}
              aria-checked={on}
              aria-label={label}
              title={label}
              onClick={() => save(f, on ? '' : f.kind === 'check' ? CHECK : RADIO)}
            />
          )
        }
        const value = draft[f.id] ?? saved ?? f.value ?? ''
        if (f.kind === 'choice' && f.options?.length) {
          return (
            <select key={f.id} className="form-field" style={style} aria-label={label} title={label} value={value} onChange={(e) => save(f, e.target.value)}>
              <option value="">{tr('Choose…')}</option>
              {f.options.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          )
        }
        const props = {
          className: 'form-field',
          style,
          'aria-label': label,
          title: label,
          value,
          onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft((d) => ({ ...d, [f.id]: e.target.value })),
          onBlur: () => draft[f.id] !== undefined && save(f, draft[f.id]),
          onKeyDown: (e: React.KeyboardEvent) => {
            e.stopPropagation() // keep editor shortcuts out of the field
            if (e.key === 'Enter' && !f.multiline) (e.target as HTMLElement).blur()
          },
        }
        return f.multiline ? <textarea key={f.id} {...props} /> : <input key={f.id} {...props} />
      })}
    </div>
  )
}
