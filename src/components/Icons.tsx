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
