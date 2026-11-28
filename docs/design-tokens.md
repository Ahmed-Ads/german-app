# Design tokens

Every colour, font, radius, shadow, spacing step, type step, line height,
stacking layer and motion value lives in one `:root` block at the top of
`styles.css`. Changing a token changes every use of it.

- **114 tokens**, one definition each.
- Values are the current production values. The planned navy/gold palette will be
  applied later by changing **values only**, not names.
- Five tokens are overridden in the dark block: `--text-hint`, `--text-skip`,
  `--border-skip-hover`, `--star-outline`, `--star-accent`. The surface tokens
  keep their light values in dark mode (documented in `styles.css`; that is the
  current, verified behaviour).
- "Uses" counts `var(--token)` references in `styles.css`, `index.html` and
  `sync/*.js`.

Regenerate this table with the token list in `styles.css`; check it with
`node tools/design_audit.js`.

| Token | Group | Current value | Uses |
|---|---|---|---|
| `--paper` | Surfaces | `#F7F4EC` | 13 |
| `--card` | Surfaces | `#FFFFFF` | 26 |
| `--surface-flashcard-back` | Surfaces | `#FAF7F0` | 1 |
| `--surface-sync-btn` | Surfaces | `#2a2722` | 1 |
| `--surface-sync-btn-hover` | Surfaces | `#38342e` | 1 |
| `--ink` | Text | `#171512` | 63 |
| `--text-muted` | Text | `#42403b` | 29 |
| `--text-muted-strong` | Text | `#5a5954` | 1 |
| `--text-secondary` | Text | `#555` | 5 |
| `--text-tertiary` | Text | `#666` | 2 |
| `--text-chip` | Text | `#4a4944` | 1 |
| `--text-faint` | Text | `#7a7974` | 2 |
| `--text-faint-2` | Text | `#b3b1a8` | 1 |
| `--text-hint` | Text | `#42403b` | 2 |
| `--text-skip` | Text | `#6b6966` | 2 |
| `--text-sync-meta` | Text | `#ccc` | 1 |
| `--text-on-accent` | Text | `#fff` | 11 |
| `--icon-muted` | Text | `#8a8983` | 1 |
| `--goal-number` | Text | `#b45309` | 1 |
| `--blue` | Brand & status accents | `#1E4FA3` | 23 |
| `--blue-hover` | Brand & status accents | `#163d80` | 1 |
| `--blue-hover-strong` | Brand & status accents | `#173d7f` | 1 |
| `--red` | Brand & status accents | `#C8342A` | 13 |
| `--yellow` | Brand & status accents | `#EBB111` | 9 |
| `--green` | Brand & status accents | `#2C6E49` | 10 |
| `--status-offline-text` | Brand & status accents | `#8a6800` | 1 |
| `--line` | Lines & borders | `rgba(23,21,18,0.14)` | 39 |
| `--border-kbd` | Lines & borders | `rgba(23,21,18,0.14)` | 1 |
| `--border-blue-soft` | Lines & borders | `rgba(30,79,163,0.3)` | 1 |
| `--border-red-soft` | Lines & borders | `rgba(200,52,42,0.3)` | 2 |
| `--border-green-soft` | Lines & borders | `rgba(44,110,73,0.3)` | 1 |
| `--border-yellow-soft` | Lines & borders | `rgba(235,177,17,0.4)` | 1 |
| `--border-yellow-badge` | Lines & borders | `rgba(235,177,17,0.35)` | 1 |
| `--border-red-error` | Lines & borders | `rgba(200,52,42,0.2)` | 1 |
| `--border-skip-hover` | Lines & borders | `#9e9b94` | 2 |
| `--overlay-ink-02` | Neutral overlays | `rgba(23,21,18,0.02)` | 1 |
| `--overlay-ink-04` | Neutral overlays | `rgba(23,21,18,0.04)` | 2 |
| `--overlay-ink-05` | Neutral overlays | `rgba(23,21,18,0.05)` | 1 |
| `--overlay-ink-06` | Neutral overlays | `rgba(23,21,18,0.06)` | 3 |
| `--overlay-ink-08` | Neutral overlays | `rgba(23,21,18,0.08)` | 3 |
| `--overlay-black-04` | Neutral overlays | `rgba(0,0,0,0.04)` | 1 |
| `--overlay-black-06` | Neutral overlays | `rgba(0,0,0,0.06)` | 2 |
| `--overlay-white-08` | Neutral overlays | `rgba(255,255,255,0.08)` | 2 |
| `--overlay-blue-05` | Brand-tinted overlays | `rgba(30,79,163,0.05)` | 1 |
| `--overlay-blue-10` | Brand-tinted overlays | `rgba(30,79,163,0.1)` | 1 |
| `--overlay-blue-12` | Brand-tinted overlays | `rgba(30,79,163,0.12)` | 2 |
| `--overlay-green-08` | Brand-tinted overlays | `rgba(44,110,73,0.08)` | 1 |
| `--overlay-green-12` | Brand-tinted overlays | `rgba(44,110,73,0.12)` | 2 |
| `--overlay-red-08` | Brand-tinted overlays | `rgba(200,52,42,0.08)` | 2 |
| `--overlay-red-12` | Brand-tinted overlays | `rgba(200,52,42,0.12)` | 2 |
| `--overlay-yellow-12` | Brand-tinted overlays | `rgba(235,177,17,0.12)` | 2 |
| `--overlay-yellow-15` | Brand-tinted overlays | `rgba(235,177,17,0.15)` | 1 |
| `--overlay-yellow-18` | Brand-tinted overlays | `rgba(235,177,17,0.18)` | 2 |
| `--overlay-yellow-22` | Brand-tinted overlays | `rgba(235,177,17,0.22)` | 1 |
| `--overlay-yellow-45` | Brand-tinted overlays | `rgba(235,177,17,0.45)` | 1 |
| `--gender-der` | Gender colour-coding | `#1E4FA3` | 1 |
| `--gender-die` | Gender colour-coding | `#C8342A` | 1 |
| `--gender-das` | Gender colour-coding | `#2C6E49` | 1 |
| `--gender-pl` | Gender colour-coding | `#B45309` | 4 |
| `--star-outline` | Stars | `#706d67` | 2 |
| `--star-accent` | Stars | `#b47800` | 4 |
| `--font-ui` | Typography | `'Cairo', sans-serif` | 13 |
| `--font-latin` | Typography | `'Space Grotesk', sans-serif` | 14 |
| `--radius-circle` | Radii | `50%` | 9 |
| `--radius-pill` | Radii | `999px` | 12 |
| `--radius-card` | Radii | `14px` | 3 |
| `--radius-panel` | Radii | `12px` | 9 |
| `--radius-box` | Radii | `10px` | 13 |
| `--radius-control` | Radii | `8px` | 8 |
| `--radius-chip` | Radii | `6px` | 6 |
| `--radius-tag` | Radii | `4px` | 2 |
| `--radius-bar` | Radii | `3px` | 6 |
| `--radius-dot` | Radii | `2px` | 1 |
| `--shadow-toast` | Shadows | `0 6px 20px rgba(0,0,0,0.25)` | 2 |
| `--shadow-streak-hover` | Shadows | `0 2px 8px rgba(200,52,42,0.15)` | 1 |
| `--shadow-search` | Shadows | `0 3px 0 var(--ink)` | 1 |
| `--shadow-search-focus` | Shadows | `0 3px 0 var(--blue)` | 1 |
| `--shadow-panel` | Shadows | `0 8px 24px rgba(0,0,0,0.08)` | 1 |
| `--shadow-pulse` | Shadows | `0 0 12px rgba(235,177,17,0.5)` | 1 |
| `--shadow-fb-box` | Shadows | `0 4px 14px rgba(0,0,0,0.04)` | 1 |
| `--shadow-card-3d` | Shadows | `0 6px 0 var(--ink)` | 1 |
| `--shadow-listen` | Shadows | `0 6px 18px rgba(30,79,163,0.35)` | 1 |
| `--shadow-sync-box` | Shadows | `0 2px 8px rgba(0,0,0,0.04)` | 1 |
| `--space-1` | Spacing scale | `2px` | 12 |
| `--space-2` | Spacing scale | `4px` | 18 |
| `--space-3` | Spacing scale | `6px` | 30 |
| `--space-4` | Spacing scale | `8px` | 43 |
| `--space-5` | Spacing scale | `10px` | 39 |
| `--space-6` | Spacing scale | `12px` | 24 |
| `--space-7` | Spacing scale | `14px` | 18 |
| `--space-8` | Spacing scale | `16px` | 28 |
| `--space-9` | Spacing scale | `18px` | 6 |
| `--space-10` | Spacing scale | `20px` | 9 |
| `--space-11` | Spacing scale | `22px` | 5 |
| `--space-12` | Spacing scale | `24px` | 5 |
| `--space-13` | Spacing scale | `26px` | 4 |
| `--font-size-1` | Type scale | `11px` | 4 |
| `--font-size-2` | Type scale | `12px` | 17 |
| `--font-size-3` | Type scale | `12.5px` | 15 |
| `--font-size-4` | Type scale | `13px` | 14 |
| `--font-size-5` | Type scale | `13.5px` | 5 |
| `--font-size-6` | Type scale | `14px` | 14 |
| `--font-size-7` | Type scale | `14.5px` | 4 |
| `--font-size-8` | Type scale | `15px` | 5 |
| `--font-size-9` | Type scale | `16px` | 9 |
| `--font-size-10` | Type scale | `17px` | 3 |
| `--font-size-11` | Type scale | `18px` | 3 |
| `--font-size-12` | Type scale | `22px` | 3 |
| `--line-height-tight` | Line heights (unitless) | `1` | 4 |
| `--line-height-base` | Line heights (unitless) | `1.4` | 3 |
| `--z-top` | Stacking layer | `9999` | 3 |
| `--duration-fast` | Motion | `.12s` | 21 |
| `--duration-medium` | Motion | `.15s` | 6 |
| `--ease-standard` | Motion | `ease` | 18 |
