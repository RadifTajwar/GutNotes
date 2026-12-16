# GutNotes design system

GutNotes' look is "calm paper, sharp tools": warm paper neutrals so handwriting
stays the hero, one confident ink-teal accent for actions, and quiet chrome that
gets out of the way. Everything lives as CSS custom properties at the top of
`src/index.css`; components use tokens only, never raw values.

## Breakpoints

| Name    | Width        | Typical device                   | Layout                                                      |
|---------|--------------|----------------------------------|-------------------------------------------------------------|
| phone   | < 640px      | iPhone, Android phones           | Bottom tab bar, sheets for menus and dialogs, 2-row toolbar |
| tablet  | 640–1023px   | iPad portrait, small laptops     | Icon rail, compact editor header (extras in More menu)      |
| laptop  | 1024–1279px  | iPad landscape, 13" laptops      | Full sidebar, toolbar wraps tools / options into two rows   |
| desktop | ≥ 1280px     | Desktop monitors                 | Full sidebar, single-row floating toolbar                   |

On touch screens (`pointer: coarse`) every tap target is at least 44px.
Safe-area insets (`env(safe-area-inset-*)`) pad every bar that touches a screen edge.

## Colour

Light and dark share token names; dark is set by `:root[data-theme='dark']`.

| Token            | Light     | Dark      | Use                                   |
|------------------|-----------|-----------|---------------------------------------|
| `--bg`           | `#f5f3ee` | `#101214` | App background                        |
| `--surface`      | `#ffffff` | `#191c20` | Cards, bars, sheets                   |
| `--surface-2`    | `#efece5` | `#22262b` | Inputs, hover, segmented controls     |
| `--ink`          | `#17191c` | `#eceae5` | Primary text and icons                |
| `--muted`        | `#676b73` | `#a0a5ae` | Secondary text                        |
| `--line`         | `#e5e1d8` | `#2b2f35` | Hairlines and borders                 |
| `--accent`       | `#0f7a69` | `#3ec2aa` | Primary actions, focus, selection     |
| `--accent-hover` | `#0b6657` | `#5fd3bd` | Hover/pressed primary                 |
| `--accent-soft`  | `#e0f1ec` | `#15302b` | Active nav, selected chips            |
| `--on-accent`    | `#ffffff` | `#06201b` | Text on accent                        |
| `--highlight`    | `#f5c84c` | `#f5c84c` | Brand marker yellow (logo, accents)   |
| `--danger`       | `#c2402f` | `#ef7366` | Destructive actions                   |

The notebook covers keep their own colours, and paper stays white/cream/dark as the
user chose: the theme never recolours a page.

## Type

System UI stack (SF Pro on Apple, Segoe UI Variable on Windows, Roboto on Android).

| Token         | Size / line height | Use                          |
|---------------|--------------------|------------------------------|
| `--text-xs`   | 12 / 16            | Captions, meta               |
| `--text-sm`   | 13 / 18            | Secondary UI, chips          |
| `--text-md`   | 15 / 22            | Body, buttons, inputs        |
| `--text-lg`   | 18 / 26            | Dialog titles                |
| `--text-xl`   | 24 / 30            | Page titles                  |
| `--text-2xl`  | clamp(28–40px)     | Auth headline                |

Headings use weight 700 with -0.02em tracking; numbers use tabular figures.

## Spacing, radius, elevation, motion

- Spacing: 4px grid, `--sp-1` (4) to `--sp-10` (64).
- Radius: `--r-sm` 8, `--r-md` 12, `--r-lg` 16, `--r-xl` 24, `--r-pill` 999.
- Elevation: `--shadow-sm` (cards), `--shadow-md` (floating bars), `--shadow-lg` (menus, dialogs).
- Motion: 160ms `cubic-bezier(.2,.8,.2,1)`; disabled under `prefers-reduced-motion`.

## Patterns

- **App shell:** library and trash share a navigation (sidebar ≥1024, icon rail 640–1023, bottom tab bar on phones).
- **Menus and dialogs** float near their trigger on tablet and desktop and become bottom sheets on phones.
- **Editor header:** essentials always visible (back, pages, title, undo, redo, stylus-only, share, More); on tablet and phone the rest move into More.
- **Toolbar:** one floating pill on desktop; two rows (tools, then colours/sizes) on smaller screens, each row scrolling sideways on phones.
