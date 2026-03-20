# Infograph - Codebase Reference for AI Coding Sessions

> Last updated: 2026-03-20

## Project Overview

**Infograph** is an interactive treemap/rectangle subdivision visualization tool. Users split and subset rectangles to organize hierarchical concepts visually — think "what fraction of my users are X?" with a visual aid.

- **URL**: Single-page app at `/`
- **Author credit**: gabs (gabs.ventures)
- **Tagline**: "a subset of a segment of a slice — organize your thoughts"

---

## Tech Stack

| Technology | Version | Purpose |
|---|---|---|
| Next.js | 16.2.0 | App Router framework |
| React | 19.2.4 | UI library (with React Compiler enabled) |
| TypeScript | 5 | Type safety |
| Tailwind CSS | 4 | Styling (via `@tailwindcss/postcss`) |
| Chart.js | 4.5.1 | Installed but not currently used in page.tsx |
| react-chartjs-2 | 5.3.1 | Installed but not currently used |
| html-to-image | 1.11.13 | Export charts as PNG/JPEG/SVG |

### Important Notes
- **React Compiler** is enabled in `next.config.ts` (`reactCompiler: true`)
- **Tailwind CSS 4** uses `@theme inline` syntax, NOT the older `theme.extend` in config files
- **No component library** — all UI is hand-built with Tailwind
- **No state management library** — pure React hooks (useState, useRef, useEffect, useCallback)
- **No routing** beyond the single root page

---

## File Structure

```
infograph/
├── src/
│   └── app/
│       ├── favicon.ico
│       ├── globals.css        # Tailwind imports + CSS variables + mobile utilities
│       ├── layout.tsx         # Root layout (fonts, viewport, metadata)
│       └── page.tsx           # Entire app (~970 lines, single "use client" module)
├── public/
│   └── *.svg                  # Default Next.js SVGs (unused)
├── AGENTS.md                  # Agent instructions (references Next.js docs)
├── CLAUDE.md                  # Points to AGENTS.md
├── CODEBASE.md                # This file
├── next.config.ts             # reactCompiler: true
├── package.json
├── postcss.config.mjs         # @tailwindcss/postcss
├── tsconfig.json              # Strict, ES2017 target, @/* path alias
└── eslint.config.mjs          # Flat config, core-web-vitals + typescript
```

---

## Architecture: page.tsx Breakdown

The entire app lives in `src/app/page.tsx`. Here's the structure:

### Data Types

```typescript
interface RectNode {
  id: string;
  color: string;
  children?: [RectNode, RectNode];  // Binary split (always exactly 2)
  subset?: RectNode;                // Nested smaller rectangle
  customLabel?: string;
}

interface DataRow {
  id: string;
  label: string;         // Auto-generated label (e.g. "A half of the whole")
  customLabel: string;    // User-typed label
  color: string;
  depth: number;
  type: "root" | "split" | "subset";
  canSplit: boolean;
  canSubset: boolean;
  hasChildren: boolean;
  parentId: string | null;
}
```

### Key Constants
- `FLAT_COLORS` — 16 predefined colors (flat design palette)
- `MAX_DEPTH = 6` — Maximum nesting depth for splits/subsets

### Utility Functions (pure, no side effects)

| Function | Purpose |
|---|---|
| `makeId()` | Incremental ID generator (module-level `nextId` counter) |
| `lighten(hex, amount)` | Lighten a hex color by blending toward white |
| `pickColor(avoid)` | Pick first unused color from FLAT_COLORS |
| `gcd(a, b)` | Greatest common divisor |
| `ordinalWord(n)` | Convert denominator to English ("half", "third", "quarter") |
| `numberWord(n)` | Convert number to English ("One", "Two", ..., "Ten") |
| `buildLabel(denominator, context, ...)` | Generate smart labels from fractions/percentages |
| `collectAncestorColors(tree, targetId)` | Gather colors from root to a target node |
| `applyToNode(tree, targetId, fn)` | Immutable recursive tree update |
| `splitNode(tree, targetId)` | Binary split: wraps existing content into first child |
| `updateLabel(tree, targetId, label)` | Set custom label on a node |
| `subsetNode(tree, targetId)` | Add a nested subset rectangle |
| `rightmostLeafColor(node)` / `leftmostLeafColor(node)` | Edge color detection |
| `recolorRoot(node, avoid)` | Fix root color to avoid conflicts |
| `fixColors(node)` | Ensure no adjacent siblings share the same color |
| `subtreeDepth(node)` | Calculate max depth of a subtree |
| `treeToRows(node, ...)` | Flatten tree into DataRow[] for the table view |

### Custom Hooks

| Hook | Purpose |
|---|---|
| `useIsMobile(breakpoint=768)` | Returns `true` when viewport <= breakpoint. Uses `matchMedia` with event listener for reactivity. |

### Components

#### `RectView` (recursive)
The core visualization component. Renders a single rectangle that can contain:
- **Two children** (binary split) — renders side by side with auto h/v layout
- **A subset** — renders as 70.7% diagonal overlay in top-right corner
- **Interactive buttons** (Split/Subset) on click
- **Custom label input** centered in the rectangle
- **Root name editor** with click-to-edit on underlined text

**Responsive behavior:**
- `ResizeObserver` measures each rectangle's dimensions
- Automatically chooses horizontal or vertical split based on aspect ratio
- Font size scales dynamically: `Math.max(6, Math.min(48, shorterDimension * 0.08))`
- All interactive buttons scale with font size

#### `DataPanel` (sidebar / mobile overlay)
A tabular view of the tree hierarchy.

**Desktop:** Side panel with drag-to-resize (240–600px), mouse + touch resize support
**Mobile (`isMobile=true`):** Full-screen overlay (`fixed inset-0 z-20`) with:
- Larger touch targets (py-2.5 rows, text-sm base, larger buttons)
- No resize handle
- Larger close button
- Bigger color indicators and indentation

**Columns:** Label | Value (editable) | Actions (Split/Sub/Merge/Remove)

#### `Home` (main page component)
Manages all state and renders the layout:
- **Header**: App title + toolbar buttons (horizontal on mobile, vertical on desktop)
- **Chart area**: Contains the root `RectView` (full width on mobile, letter-ratio constrained on desktop)
- **DataPanel**: Conditionally rendered side panel / overlay
- **Help modal**: Usage instructions (scrollable on mobile)
- **Export menu**: PNG/JPEG/SVG dropdown
- **Depth warning toast**: Bottom-center notification

---

## Styling Patterns

### Tailwind Responsive Breakpoints Used
- `sm:` (640px) — Primary mobile-to-desktop breakpoint for spacing and text
- No `md:`, `lg:`, or `xl:` breakpoints used

### Mobile Responsiveness Strategy
1. **Tailwind responsive classes** for layout/spacing changes (e.g., `px-3 sm:px-6`)
2. **`useIsMobile()` hook** for structural differences (DataPanel overlay vs sidebar, chart maxWidth)
3. **`ResizeObserver`** for container-relative typography and layout direction in RectView
4. **Dynamic inline styles** for font sizes that scale with container dimensions

### Color System
- Background: white (`bg-white`)
- UI chrome: zinc-800/700 buttons, zinc-900 data panel
- Visualization: 16 flat colors from `FLAT_COLORS` array
- Color lightening: `lighten()` function for labels/borders within colored rectangles

### CSS Utilities (globals.css)
- `-webkit-tap-highlight-color: transparent` — removes blue flash on mobile taps
- `-webkit-overflow-scrolling: touch` — smooth scroll momentum on iOS
- `.safe-top` / `.safe-bottom` — env(safe-area-inset-*) for notched phones

---

## Key Behaviors & Business Logic

### Split Operation
When a node is split:
1. The entire existing content (children, subset, label) is wrapped into the **first child**
2. A **new empty child** is created as the second child
3. Colors are fixed to avoid adjacent duplicates

### Subset Operation
- Adds a nested rectangle rendered at 70.7% size (diagonal of a square = √2 ≈ 1.414, so 1/√2 ≈ 0.707)
- Positioned in the top-right with 4% padding
- Only available on leaf nodes without an existing subset

### Label Generation (buildLabel)
Smart auto-labeling based on context:
- **Both siblings have numbers** → Percentage (e.g., "67% of the whole")
- **Any sibling has text** → "A portion of ..."
- **Default** → Fraction (e.g., "A half of ...", "A quarter of ...")

### Merge (Unsplit) Operation
Removes a split by promoting the first child's content to the parent node.

### Color Conflict Prevention
`fixColors()` walks the tree and ensures no two adjacent leaf siblings share the same color by recoloring the right subtree's leftmost leaf.

---

## Export Functionality
- **PNG**: 3x pixel ratio via `toPng()`
- **JPEG**: 3x pixel ratio, 95% quality, white background via `toJpeg()`
- **SVG**: 1x via `toSvg()`
- All use `html-to-image` library targeting the `chartRef` div
- Downloads triggered via dynamically created `<a>` element

---

## Mobile-Specific Implementation Details

### Header
- Title: `text-xs` on mobile, `text-lg` on desktop, truncated with `truncate`
- Subtitle: `text-[10px]` on mobile, `text-xs` on desktop
- Toolbar buttons: **Horizontal row** on mobile (`flex-row`), **vertical column** on desktop (`sm:flex-col`)
- Spacing: `px-3 pt-3` on mobile, `sm:px-6 sm:pt-4` on desktop

### Chart Area
- Padding: `px-3 pb-3` on mobile, `sm:px-8 sm:pb-8` on desktop
- Max width: `100%` on mobile (fills screen), `calc(100% * 8.5 / 11)` on desktop (letter paper ratio)

### DataPanel
- **Mobile**: `fixed inset-0 z-20` full-screen overlay with safe area padding
- **Desktop**: Side panel with pixel width and drag-to-resize handle
- Touch targets: `py-2.5` rows, `text-xs` buttons, `text-base` inputs on mobile
- Close button: 20px icon on mobile, 16px on desktop

### Help Modal
- `max-h-[90vh] overflow-y-auto` — scrollable on short screens
- `p-5` on mobile, `sm:p-6` on desktop
- Close button has `p-1` padding for larger touch target

### Export Menu
- `py-2.5` on mobile, `sm:py-2` on desktop for larger touch targets
- `z-20` to stack above chart content
- Outside-click dismissal works with both `mousedown` and `touchstart`

### Depth Warning Toast
- `text-xs` on mobile, `sm:text-sm` on desktop
- `max-w-[90vw]` prevents overflow on narrow screens
- `safe-bottom` class for notched phones

---

## Viewport Configuration (layout.tsx)
```typescript
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",  // Extends into notch area
};
```

---

## Potential Gotchas for AI Agents

1. **Module-level state**: `nextId` is a module-level variable (not React state). It persists across renders but resets on page reload. `handleReset()` manually resets it to 1.

2. **React Compiler**: The project uses React Compiler (`reactCompiler: true`). Avoid patterns that conflict with it (e.g., mutating objects passed to hooks).

3. **Tailwind CSS 4 syntax**: Uses `@theme inline { ... }` in CSS, NOT the `tailwind.config.js` approach from v3.

4. **Next.js 16**: Check `node_modules/next/dist/docs/` for API differences from older Next.js versions. The `Viewport` export is separate from `Metadata`.

5. **Single-file architecture**: The entire app is in one 970-line file. When modifying, be aware of the component dependency chain: `Home` → `DataPanel`, `Home` → `RectView` → `RectView` (recursive).

6. **No dark mode in the app**: Despite `globals.css` having a `prefers-color-scheme: dark` block, the app uses `bg-white` hardcoded on `<main>`. The dark mode CSS is leftover from the Next.js starter.

7. **Chart.js is installed but unused**: The `chart.js` and `react-chartjs-2` packages are in `package.json` but not imported anywhere. They may be planned for future use.

8. **Binary-only splits**: The tree is strictly binary — each split creates exactly 2 children. There's no n-way split.

9. **html-to-image for export**: The export captures the `chartRef` div as-is. Interactive elements (inputs, buttons) will be visible in the export if the active menu is open.

---

## Development Commands

```bash
npm run dev      # Start dev server (Turbopack)
npm run build    # Production build
npm run start    # Serve production build
npm run lint     # ESLint
```
