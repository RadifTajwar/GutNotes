import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { applyTheme } from './lib/theme'

applyTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Fonts the user added for text boxes.
void import('./lib/fonts').then((m) => m.loadFonts())

// Opened from the system ("Open with GutNotes") as an installed app.
type LaunchParams = { files: FileSystemFileHandle[] }
const lq = (window as unknown as { launchQueue?: { setConsumer: (fn: (p: LaunchParams) => void) => void } }).launchQueue
lq?.setConsumer(async ({ files }) => {
  if (!files.length) return
  const { importPdfNotebook, importBackup, importImagesNotebook, importOfficeNotebook, isOfficeFile } = await import('./lib/importers')
  const { go } = await import('./lib/router')
  const all = await Promise.all(files.map((h) => h.getFile()))
  const pdf = all.find((f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'))
  const backup = all.find((f) => f.name.toLowerCase().endsWith('.gutnotes'))
  const images = all.filter((f) => f.type.startsWith('image/'))
  const office = all.find(isOfficeFile)
  if (office) go.notebook((await importOfficeNotebook(office, null)).id)
  else if (pdf) go.notebook((await importPdfNotebook(pdf, null)).id)
  else if (backup) await importBackup(backup)
  else if (images.length) go.notebook((await importImagesNotebook(images, null)).id)
})

// Notebooks left in the trash for more than 30 days are removed at start-up.
void import('./views/Trash').then((m) => m.purgeOldTrash())

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js'))
}
