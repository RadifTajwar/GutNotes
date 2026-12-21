import type { SVGProps } from 'react'

/** Small line icons for menus and the Create panel (24px grid, drawn at 18–22px). */
const base = {
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
}
type P = SVGProps<SVGSVGElement>
const I = (d: React.ReactNode) => (p: P) => <svg {...base} {...p}>{d}</svg>

export const MiNotebook = I(<><rect x="5" y="3" width="14" height="18" rx="2.5" /><path d="M9 3v18M12.5 8h3.5M12.5 11.5h3.5" /></>)
export const MiWhiteboard = I(<><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21l4-4 4 4M7 12c2-3 3 1 5-1.5S15 8 17 10" /></>)
export const MiDoc = I(<><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4M9 12h6M9 15.5h6M9 9h2" /></>)
export const MiTemplate = I(<><rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="13" y="3" width="8" height="8" rx="1.5" /><rect x="3" y="13" width="8" height="8" rx="1.5" /><path d="M17 14v6M14 17h6" /></>)
export const MiFolder = I(<><path d="M3 7.5A2.5 2.5 0 015.5 5H9l2 2.5h7.5A2.5 2.5 0 0121 10v7.5a2.5 2.5 0 01-2.5 2.5h-13A2.5 2.5 0 013 17.5z" /></>)
export const MiCalendar = I(<><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2" /></>)
export const MiPdf = I(<><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4" /><path d="M8.5 17v-4h1.3a1.2 1.2 0 010 2.4H8.5M13 13v4h1a2 2 0 000-4z" /></>)
export const MiImage = I(<><rect x="3" y="4" width="18" height="16" rx="2.5" /><circle cx="9" cy="9.5" r="1.8" /><path d="M21 16l-5-5-8 9" /></>)
export const MiSlides = I(<><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M12 16v4M8 20h8M7 8h6M7 11h4" /></>)
export const MiCloud = I(<><path d="M7 18a4.5 4.5 0 01-.6-9 6 6 0 0111.4 1.6A3.8 3.8 0 0117.5 18z" /></>)
export const MiDownload = I(<><path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14" /></>)
export const MiUpload = I(<><path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M5 19.5h14" /></>)
export const MiHistory = I(<><path d="M4 12a8 8 0 102.3-5.6L4 8.6M4 4v4.6h4.6" /><path d="M12 8v4.5l3 1.8" /></>)
export const MiScan = I(<><path d="M4 8V6a2 2 0 012-2h2M16 4h2a2 2 0 012 2v2M20 16v2a2 2 0 01-2 2h-2M8 20H6a2 2 0 01-2-2v-2" /><path d="M8 13c1.5-3 2.5 2 4 0s2-3 4-1" /></>)
export const MiGlobe = I(<><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.6 3.5 5.4 3.5 8.5s-1 5.9-3.5 8.5c-2.5-2.6-3.5-5.4-3.5-8.5s1-5.9 3.5-8.5z" /></>)
export const MiRename = I(<><path d="M4 20h4L19 9a2.1 2.1 0 00-3-3L5 17z" /><path d="M14 20h6" /></>)
export const MiCopy = I(<><rect x="8" y="8" width="12" height="12" rx="2.5" /><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2" /></>)
export const MiMove = I(<><path d="M3 7.5A2.5 2.5 0 015.5 5H9l2 2.5h7.5A2.5 2.5 0 0121 10v7.5a2.5 2.5 0 01-2.5 2.5h-13A2.5 2.5 0 013 17.5z" /><path d="M10 14h5M13 11.5l2.5 2.5-2.5 2.5" /></>)
export const MiMerge = I(<><path d="M6 4v5a4 4 0 004 4h4a4 4 0 014 4v3M18 4v5a4 4 0 01-4 4" /><path d="M15.5 17.5L18 20l2.5-2.5" /></>)
export const MiPalette = I(<><path d="M12 3.5a8.5 8.5 0 100 17c1.3 0 2-.8 2-1.8 0-1.4-1.4-1.6-1.4-3 0-1 .8-1.7 1.8-1.7H17a3.5 3.5 0 003.5-3.5c0-3.9-3.8-7-8.5-7z" /><circle cx="8" cy="11" r="1" /><circle cx="11" cy="7.5" r="1" /><circle cx="15.5" cy="8.5" r="1" /></>)
export const MiLock = I(<><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8 10.5V8a4 4 0 018 0v2.5" /></>)
export const MiUnlock = I(<><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8 10.5V8a4 4 0 017.7-1.5" /></>)
export const MiTrash = I(<><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5" /></>)
export const MiSync = I(<><path d="M20 11a8 8 0 00-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0014.3 4.9L20 16m0 4v-4h-4" /></>)
export const MiMail = I(<><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M4 7l8 6 8-6" /></>)
export const MiPlug = I(<><path d="M9 3v5M15 3v5M6.5 8h11v3a5.5 5.5 0 01-11 0zM12 16.5V21" /></>)
export const MiSignOut = I(<><path d="M14 4H6.5A2.5 2.5 0 004 6.5v11A2.5 2.5 0 006.5 20H14M10 12h10M16.5 8.5L20 12l-3.5 3.5" /></>)
export const MiUserX = I(<><circle cx="10" cy="8" r="3.5" /><path d="M3.5 20c.7-3.7 3.3-5.8 6.5-5.8 1.4 0 2.6.4 3.6 1.1M16 15l5 5M21 15l-5 5" /></>)
export const MiTag = I(<><path d="M3.5 12.2V4.5a1 1 0 011-1h7.7l8.3 8.3a1.5 1.5 0 010 2.1l-6.4 6.4a1.5 1.5 0 01-2.1 0z" /><circle cx="8" cy="8" r="1.5" /></>)
export const MiChevron = I(<path d="M9 6l6 6-6 6" />)
export const MiPagePlus = I(<><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4M12 10.5v6M9 13.5h6" /></>)
export const MiPaper = I(<><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M8 8h8M8 11.5h8M8 15h8M8 18.5h5" /></>)
export const MiSignature = I(<><path d="M3 17c2.5 0 3.5-7 5.5-7s-1 7 1.5 7 2.5-4 4-4 1 3 2.5 3 2-1.5 4.5-1.5" /><path d="M3 20.5h18" /></>)
export const MiSplit = I(<><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M12 4v16" /></>)
export const MiLayers = I(<><path d="M12 3.5l9 4.8-9 4.8-9-4.8z" /><path d="M3 12.5l9 4.8 9-4.8M3 16.5l9 4.8 9-4.8" /></>)
export const MiCard = I(<><rect x="3" y="6" width="18" height="12" rx="2.5" /><path d="M12 9.5v5M9.5 12h5" /></>)
export const MiCards = I(<><rect x="6" y="7" width="15" height="11" rx="2.2" /><path d="M3 15V6.5A2.5 2.5 0 015.5 4H17" /><path d="M10.5 12.5l2 2 3.5-4" /></>)
export const MiClear = I(<><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4M9.5 11.5l5 5M14.5 11.5l-5 5" /></>)
export const MiSpace = I(<><path d="M4 4h16M4 20h16M12 7.5v9M9 10l3-3 3 3M9 14l3 3 3-3" /></>)
export const MiScrollH = I(<><rect x="3" y="6" width="7" height="12" rx="1.5" /><rect x="14" y="6" width="7" height="12" rx="1.5" /></>)
export const MiScrollV = I(<><rect x="6" y="3" width="12" height="7" rx="1.5" /><rect x="6" y="14" width="12" height="7" rx="1.5" /></>)
export const MiKeyboard = I(<><rect x="2.5" y="6" width="19" height="12" rx="2.5" /><path d="M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M7.5 14.5h9" /></>)
export const MiMarkdown = I(<><rect x="2.5" y="5.5" width="19" height="13" rx="2.5" /><path d="M6 15V9l2.5 3L11 9v6M16.5 9v6M14.5 13l2 2 2-2" /></>)
export const MiVideo = I(<><rect x="3" y="6" width="13" height="12" rx="2.5" /><path d="M16 10.5l5-3v9l-5-3" /></>)
export const MiPrint = I(<><path d="M7 9V3.5h10V9" /><rect x="3" y="9" width="18" height="8" rx="2" /><path d="M7 14h10v6.5H7z" /></>)
export const MiPaste = I(<><rect x="5" y="4.5" width="14" height="16.5" rx="2.5" /><path d="M9 4.5V3h6v1.5M9 3.5h6v2.5H9zM9 11h6M9 14.5h6M9 18h3" /></>)
export const MiForm = I(<><rect x="4" y="3" width="16" height="18" rx="2.5" /><path d="M8 8h8M8 12.5h3.5M8 17h3.5" /><rect x="13.5" y="11" width="3" height="3" rx=".6" /><path d="M13.5 17h3" /></>)
export const MiZoomIn = I(<><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4-4M8.5 11h5M11 8.5v5" /></>)
export const MiZoomOut = I(<><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4-4M8.5 11h5" /></>)
export const MiSliders = I(<><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>)
export const MiEyedropper = I(<><path d="M14.5 5.5l4 4M16 4l4 4-2 2-4-4z" /><path d="M14 8l-8.5 8.5L5 19l2.5-.5L16 10" /></>)
export const MiMoreV = I(<><circle cx="12" cy="5.5" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="12" cy="18.5" r="1" /></>)
export const MiAlignLeft = I(<path d="M4 6h16M4 10h10M4 14h16M4 18h10" />)
export const MiAlignCenter = I(<path d="M4 6h16M7 10h10M4 14h16M7 18h10" />)
export const MiAlignRight = I(<path d="M4 6h16M10 10h10M4 14h16M10 18h10" />)
export const MiListNone = I(<path d="M5 6h14M5 10h14M5 14h14M5 18h9" />)
export const MiListBullet = I(<><path d="M10 6.5h10M10 12h10M10 17.5h10" /><circle cx="5" cy="6.5" r="1.2" /><circle cx="5" cy="12" r="1.2" /><circle cx="5" cy="17.5" r="1.2" /></>)
export const MiListNumber = I(<><path d="M10 6.5h10M10 12h10M10 17.5h10M4 5l1.5-1v5M3.5 14.2c.3-.8 2.2-1 2.2.3 0 1-2.2 1.8-2.2 3h2.4" /></>)
export const MiPlus = I(<path d="M12 5v14M5 12h14" />)
