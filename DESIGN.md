# PESO Connect design system

One light, civic interface for jobseekers, employers, homeowners and PESO admins.
PESO blue carries action and selection; gold is a highlight, never a default.
Controls are calm and precise: one radius, one border weight, one focus ring, one motion curve.

- Tokens: `tailwind.config.js` (`theme.extend`)
- Component classes: `src/index.css` (`@layer components`)
- React components: `src/components/common/Modal.jsx`, `Select.jsx`, `src/components/forms/Tooltip.jsx`,
  `SearchableSelect.jsx`, `FloatingLabelInput.jsx`, `StepIndicator.jsx`, `TagInput.jsx`
- Live gallery (dev only): `npm run dev`, then `/dev/design-system`

## Colour

| Role | Token | Use |
|---|---|---|
| Action / selection | `primary-700` (#1e4a82), hover `-800`, pressed `-900` | Primary buttons, checked controls, active nav, links |
| Focus | `primary-500` (#3a6bb9) | 2px outline, 2px offset (white on `.on-dark` surfaces) |
| Tints | `primary-50` / `primary-100` | Active nav, selected tiles, info alerts |
| Highlight | `accent-400` (gold) with `primary-900` text | Featured, hero call to action. Never white text on gold |
| Danger | `danger-600/700`, tint `danger-50` | Destructive actions, errors |
| Success / warning | `emerald-*`, `amber-*` | Status only |
| Neutrals | `gray-*` | Text `gray-900`; secondary text `gray-600` minimum; placeholders `gray-500`; borders `gray-300` (fields), `gray-200` (cards) |
| Page | `#f5f7fa` (body) | Flat surface; cards are white |

The admin panel uses the same light theme. Category colours in admin: jobseeker = primary, employer = gold (`accent`), homeowner = emerald.

## Type

Inter, one family. Product scale: body 15px (16px on phones to avoid iOS zoom), labels 14px/500, small meta 13–14px.
Headings use weight and size, never gradient text. Tables use tabular numerals.

## Shape, depth, motion

- Radius: controls `rounded-control` (10px); cards `rounded-2xl`; menus `rounded-xl`; pills `rounded-full`.
- Shadows: `shadow-xs` (fields, secondary buttons), `shadow-card`, `shadow-raised` (hovered clickable card),
  `shadow-popover` (menus, listboxes, tooltips), `shadow-overlay` (dialogs). No coloured glows.
- Motion: 150–250ms, `ease-out-quart` / `ease-out-expo`, state changes only. Menus pop in, dialogs rise,
  phones get a bottom sheet. Reduced motion falls back to fades.
- Z-index: `z-dropdown` (60) < `z-modal` (100) < `z-popover` (110).

## Components

| Need | Use |
|---|---|
| Main action | `btn-primary` (one per area) |
| Alternative / cancel | `btn-secondary` |
| Low-emphasis / inline | `btn-ghost`, `link` in sentences |
| Destructive | `btn-danger-soft` to open a confirm, `btn-danger` to confirm |
| Approve | `btn-success` |
| On a dark brand surface | `btn-on-dark` inside `.on-dark` |
| Icon only | `btn-icon` / `btn-icon-sm` + `aria-label` |
| Sizes | default 44px, `btn-sm` 36px (44px on touch), `btn-lg` 48px; loading = `aria-busy` + disabled |
| Text input, textarea, date | `label` + `input-field` (`textarea`), `field-hint`, `field-error`; error = `aria-invalid="true"` + `aria-describedby` |
| Leading icon | `input-group` > `input-icon` + `input-field pl-10` |
| Dropdown | `<Select id options value onChange invalid size>` (value-based onChange); native fallback `input-select` |
| Searchable dropdown | `<SearchableSelect>` |
| File | `file-input`, or a dashed dropzone label around an `sr-only` input |
| Checkbox / radio / switch | native input + `checkbox` / `radio` / `switch` (`role="switch"`), in a `choice` row or `choice-card` tile |
| Dialog | `<Modal open onClose title description footer size dismissible closeOnBackdrop>` |
| Help text on a label | `<Tooltip text>` |
| Menu | `menu-panel`, `menu-item`, `menu-item-danger`, `menu-separator` |
| Tabs | `tab-list` + `tab` with `role="tab"` / `aria-selected` |
| Filter toggles | `chip` + `aria-pressed` |
| Status | `badge badge-success|warning|error|info|neutral` |
| Inline message | `alert-error|success|warning|info` |
| Surface | `card`, plus `card-hover` only when the whole card is clickable |

## Rules

- No gradient buttons or text, glassy blur, coloured glow shadows, hover lift on static cards, or coloured
  side stripes on rounded boxes.
- Every control has hover, focus-visible, active, disabled and (where relevant) loading and error states.
- Touch targets are 44px on coarse pointers.
- Overlays (Select lists, dialogs) render in a portal so scrolling parents never clip them.
- Keep native date pickers (phones get the OS wheel); the calendar icon is styled globally.
