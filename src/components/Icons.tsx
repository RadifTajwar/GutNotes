import type { SVGProps } from 'react'

const base = {
  width: 22,
  height: 22,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
}

type P = SVGProps<SVGSVGElement>
const I = (d: React.ReactNode) => (p: P) => <svg {...base} {...p}>{d}</svg>

export const Logo = (p: P) => (
  <svg width={30} height={30} viewBox="0 0 32 32" {...p}>
    <rect x="4" y="3" width="22" height="26" rx="4" fill="#1f6f62" />
    <rect x="4" y="3" width="5" height="26" rx="2" fill="#174f46" />
    <path d="M12 19c2.5-5 4.5 3 7-1s2.5-3 4-2" stroke="#f6d77a" strokeWidth="2.2" fill="none" strokeLinecap="round" />
  </svg>
)

export const IconPen = I(<><path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 013 3L8 19l-4 1z" /><path d="M14.5 6.5l3 3" /></>)
export const IconHighlighter = I(<><path d="M9 15l-3 3h-3l2-2" /><path d="M9 15l8.5-8.5a2.1 2.1 0 013 3L12 18z" /><path d="M8.5 14.5l3 3" /><path d="M14 21h7" /></>)
export const IconEraser = I(<><path d="M7 20h13" /><path d="M5.5 15.5l9-9a2 2 0 012.8 0l2.2 2.2a2 2 0 010 2.8L12 19H8z" /><path d="M10 11l5 5" /></>)
export const IconHand = I(<><path d="M8 13V5.5a1.5 1.5 0 013 0V12" /><path d="M11 11.5v-7a1.5 1.5 0 013 0v7" /><path d="M14 11.5V6a1.5 1.5 0 013 0v7.5" /><path d="M8 13l-1.4-1.6a1.6 1.6 0 00-2.5 2l3.4 4.6A6 6 0 0012.4 21H14a5 5 0 005-5v-4.5a1.5 1.5 0 00-2-1.4" /></>)
export const IconUndo = I(<><path d="M9 14L4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 010 11H11" /></>)
export const IconRedo = I(<><path d="M15 14l5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 000 11H13" /></>)
export const IconBack = I(<path d="M15 18l-6-6 6-6" />)
export const IconPlus = I(<path d="M12 5v14M5 12h14" />)
export const IconMinus = I(<path d="M5 12h14" />)
export const IconMore = I(<><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>)
export const IconFolder = I(<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" />)
export const IconSearch = I(<><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4-4" /></>)
export const IconPages = I(<><rect x="6" y="3" width="12" height="16" rx="2" /><path d="M9 21h9a2 2 0 002-2V8" /></>)
export const IconTrash = I(<><path d="M4 7h16" /><path d="M10 11v6M14 11v6" /><path d="M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12" /><path d="M9 7V4h6v3" /></>)
export const IconStylus = I(<><path d="M14 4l6 6" /><path d="M5 19l2-6 8-8 4 4-8 8z" /><path d="M5 19l3-1" /></>)
export const IconLasso = I(<><path d="M7 17c-2.5-1.2-4-3-4-5 0-3.9 4-7 9-7s9 3.1 9 7-4 7-9 7c-1 0-2-.1-2.9-.4" strokeDasharray="3 3" /><circle cx="7" cy="19" r="2" /></>)
export const IconShapes = I(<><rect x="3" y="12" width="8" height="8" rx="1" /><circle cx="16.5" cy="7.5" r="4.5" /></>)
export const IconText = I(<><path d="M5 6V4h14v2" /><path d="M12 4v16" /><path d="M9 20h6" /></>)
export const IconImage = I(<><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="M21 16l-5-5-9 9" /></>)
export const IconLine = I(<path d="M5 19L19 5" />)
export const IconArrow = I(<><path d="M5 19L19 5" /><path d="M10 5h9v9" /></>)
export const IconRect = I(<rect x="4" y="6" width="16" height="12" rx="1" />)
export const IconEllipse = I(<ellipse cx="12" cy="12" rx="8" ry="6" />)
export const IconTriangle = I(<path d="M12 4l9 16H3z" />)
export const IconStar = I(<path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z" />)
export const IconLock = I(<><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></>)
export const IconGrid = I(<><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></>)
export const IconList = I(<><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r="1" /><circle cx="4.5" cy="12" r="1" /><circle cx="4.5" cy="18" r="1" /></>)
export const IconBolt = I(<path d="M13 3L5 14h6l-1 7 8-11h-6z" />)
export const IconPencil = I(<><path d="M4 20l1.2-4.2L15.5 5.5a2 2 0 012.9 0l.1.1a2 2 0 010 2.9L8.2 18.8z" /><path d="M4 20l3-1" /><path d="M13.5 7.5l3 3" /></>)
export const IconTape = I(<><path d="M3 9l3-3 15 9-3 3z" /><path d="M7 7.5l-1 3M11 10l-1 3M15 12.5l-1 3" /></>)
export const IconLaser = I(<><circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" /></>)
export const IconRuler = I(<><rect x="2.5" y="8" width="19" height="8" rx="1.5" /><path d="M6 8v3M9.5 8v4M13 8v3M16.5 8v4" /></>)
export const IconSticky = I(<><path d="M5 4h14v10l-5 6H5z" /><path d="M14 20v-6h5" /></>)
export const IconElements = I(<><circle cx="7.5" cy="7.5" r="3.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><path d="M4 20l3.5-6 3.5 6z" /><path d="M16.5 13.5l1 2.2 2.4.3-1.8 1.6.5 2.4-2.1-1.2-2.1 1.2.5-2.4-1.8-1.6 2.4-.3z" /></>)
export const IconZoomWindow = I(<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 14h18" /><rect x="7" y="6.5" width="6" height="4" rx="1" /></>)
export const IconEye = I(<><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="3" /></>)
export const IconPresent = I(<><rect x="3" y="4" width="18" height="12" rx="1.5" /><path d="M12 16v4M8 20h8" /><path d="M10 8l4 2-4 2z" /></>)
export const IconMic = I(<><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0013 0M12 17.5V21" /></>)
export const IconTimer = I(<><circle cx="12" cy="13" r="7.5" /><path d="M12 9v4l2.5 2M10 2.5h4" /></>)
export const IconShare = I(<><circle cx="18" cy="5.5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="18.5" r="2.5" /><path d="M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1" /></>)
export const IconComment = I(<path d="M4 5h16v11H9l-5 4z" />)
export const IconSparkle = I(<><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" /></>)
export const IconSun = I(<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>)
export const IconMoon = I(<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />)
export const IconMonitor = I(<><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></>)
/** A page with a tick: "check my work". */
export const IconCheckWork = I(<><path d="M6 3h9l4 4v14H6z" /><path d="M15 3v4h4" /><path d="M9 14l2.2 2.2L16 11.4" /></>)
export const IconSigma = I(<><path d="M18 5H6l6 7-6 7h12" /></>)
export const IconGraph = I(<><path d="M4 3v18h17" /><path d="M7 17c2-9 4-11 6-6s4 3 7-6" /></>)
