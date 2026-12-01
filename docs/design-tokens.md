# Design tokens

Every colour, font, radius, shadow, spacing step, type step, line height,
stacking layer and motion value lives in one `:root` block at the top of
`styles.css`. Changing a token changes every use of it.

- **110 tokens**, one definition each.
- Phase B1 applied the approved light palette: the app is light-only
  (`color-scheme: light`, no `prefers-color-scheme` block), so a device in
  dark mode sees the same light design.
- Colour tokens are named by role, not by hue: `--color-bg`,
  `--color-surface`, `--color-text`, `--color-action` (navy), `--color-gold`
  (decorative only), `--color-der/-die/-das` (article text + chip tint),
  `--color-correct`/`--color-wrong` (status). A later palette change edits
  **values only**, never names.
- Every text/surface pair in `tools/design_audit.js` reaches WCAG AA 4.5:1;
  control borders reach 3:1. The one reported exception is the filled star
  glyph (`--color-gold` on white, 2.19:1) whose state is also shown by shape.
- "Uses" counts `var(--token)` references in `styles.css`, `index.html` and
  `sync/*.js`.

Regenerate this table with the token list in `styles.css`; check it with
`node tools/design_audit.js`.

| Token | Group | Current value | Uses |
|---|---|---|---|
| `--color-bg` | Surfaces | `#F5F6F8` | 4 |
| `--color-surface` | Surfaces | `#FFFFFF` | 28 |
| `--color-subtle` | Surfaces | `#ECEEF2` | 4 |
| `--color-hairline` | Surfaces | `#D5D9E0` | 28 |
| `--color-border-strong` | Surfaces | `#7A8494` | 24 |
| `--color-track` | Surfaces | `#E0E3E9` | 3 |
| `--color-text` | Text | `#14181F` | 56 |
| `--color-text-secondary` | Text | `#4B5360` | 71 |
| `--color-text-tertiary` | Text | `#5F6775` | 8 |
| `--color-on-action` | Text | `#FFFFFF` | 18 |
| `--color-action` | Action (navy) and focus ring | `#10242F` | 34 |
| `--color-action-pressed` | Action (navy) and focus ring | `#0A1820` | 2 |
| `--color-focus` | Action (navy) and focus ring | `#10242F` | 7 |
| `--brand` | Action (navy) and focus ring | `var(--color-action)` | 3 |
| `--color-gold` | Gold | `#DDB238` | 13 |
| `--color-gold-tint` | Gold | `#F9EFCF` | 6 |
| `--color-gold-text` | Gold | `#6B4600` | 6 |
| `--color-gold-border` | Gold | `rgba(221,178,56,0.55)` | 1 |
| `--color-der` | Articles | `#1D55B8` | 2 |
| `--color-der-tint` | Articles | `#E3ECFA` | 1 |
| `--color-der-border` | Articles | `rgba(29,85,184,0.35)` | 1 |
| `--color-die` | Articles | `#B8336A` | 2 |
| `--color-die-tint` | Articles | `#FAE4EE` | 1 |
| `--color-die-border` | Articles | `rgba(184,51,106,0.35)` | 1 |
| `--color-das` | Articles | `#1B7263` | 4 |
| `--color-das-tint` | Articles | `#DFF1EE` | 2 |
| `--color-das-border` | Articles | `rgba(27,114,99,0.35)` | 1 |
| `--color-correct` | Status | `#1B6B33` | 12 |
| `--color-correct-surface` | Status | `#E4F4E8` | 2 |
| `--color-wrong` | Status | `#A32A20` | 12 |
| `--color-wrong-surface` | Status | `#FBE5E3` | 3 |
| `--color-wrong-border` | Status | `rgba(163,42,32,0.30)` | 2 |
| `--overlay-ink-02` | Neutral overlays (ink #14181F) | `rgba(20,24,31,0.02)` | 1 |
| `--overlay-ink-04` | Neutral overlays (ink #14181F) | `rgba(20,24,31,0.04)` | 2 |
| `--overlay-ink-05` | Neutral overlays (ink #14181F) | `rgba(20,24,31,0.05)` | 1 |
| `--overlay-ink-06` | Neutral overlays (ink #14181F) | `rgba(20,24,31,0.06)` | 3 |
| `--overlay-ink-08` | Neutral overlays (ink #14181F) | `rgba(20,24,31,0.08)` | 3 |
| `--overlay-black-04` | Neutral overlays (ink #14181F) | `rgba(0,0,0,0.04)` | 1 |
| `--overlay-black-06` | Neutral overlays (ink #14181F) | `rgba(0,0,0,0.06)` | 2 |
| `--overlay-action-05` | Role-tinted overlays | `rgba(16,36,47,0.05)` | 1 |
| `--overlay-action-10` | Role-tinted overlays | `rgba(16,36,47,0.10)` | 2 |
| `--overlay-correct-12` | Role-tinted overlays | `rgba(27,107,51,0.12)` | 1 |
| `--overlay-wrong-08` | Role-tinted overlays | `rgba(163,42,32,0.08)` | 3 |
| `--overlay-gold-15` | Role-tinted overlays | `rgba(221,178,56,0.15)` | 1 |
| `--overlay-gold-22` | Role-tinted overlays | `rgba(221,178,56,0.22)` | 1 |
| `--overlay-gold-45` | Role-tinted overlays | `rgba(221,178,56,0.45)` | 1 |
| `--font-ui` | Typography | `'IBM Plex Sans Arabic', 'IBM Plex Sans', system-ui, sans-serif` | 13 |
| `--font-latin` | Typography | `'IBM Plex Sans', system-ui, sans-serif` | 15 |
| `--radius-circle` | Radii | `50%` | 6 |
| `--radius-pill` | Radii | `999px` | 12 |
| `--radius-card` | Radii | `14px` | 3 |
| `--radius-panel` | Radii | `12px` | 9 |
| `--radius-box` | Radii | `10px` | 15 |
| `--radius-control` | Radii | `8px` | 8 |
| `--radius-chip` | Radii | `6px` | 6 |
| `--radius-tag` | Radii | `4px` | 2 |
| `--radius-bar` | Radii | `3px` | 6 |
| `--radius-dot` | Radii | `2px` | 3 |
| `--shadow-toast` | Shadows | `0 6px 20px rgba(0,0,0,0.25)` | 2 |
| `--shadow-streak-hover` | Shadows | `0 2px 8px rgba(221,178,56,0.35)` | 1 |
| `--shadow-search` | Shadows | `0 3px 0 var(--color-text)` | 1 |
| `--shadow-search-focus` | Shadows | `0 3px 0 var(--color-focus)` | 1 |
| `--shadow-panel` | Shadows | `0 8px 24px rgba(0,0,0,0.08)` | 1 |
| `--shadow-pulse` | Shadows | `0 0 12px rgba(221,178,56,0.5)` | 1 |
| `--shadow-fb-box` | Shadows | `0 4px 14px rgba(0,0,0,0.04)` | 1 |
| `--shadow-card-3d` | Shadows | `0 6px 0 var(--color-text)` | 1 |
| `--shadow-listen` | Shadows | `0 6px 18px rgba(16,36,47,0.35)` | 1 |
| `--shadow-sync-box` | Shadows | `0 2px 8px rgba(0,0,0,0.04)` | 1 |
| `--space-1` | Spacing scale | `2px` | 13 |
| `--space-2` | Spacing scale | `4px` | 19 |
| `--space-3` | Spacing scale | `6px` | 33 |
| `--space-4` | Spacing scale | `8px` | 46 |
| `--space-5` | Spacing scale | `10px` | 42 |
| `--space-6` | Spacing scale | `12px` | 27 |
| `--space-7` | Spacing scale | `14px` | 18 |
| `--space-8` | Spacing scale | `16px` | 31 |
| `--space-9` | Spacing scale | `18px` | 6 |
| `--space-10` | Spacing scale | `20px` | 10 |
| `--space-11` | Spacing scale | `22px` | 5 |
| `--space-12` | Spacing scale | `24px` | 9 |
| `--space-13` | Spacing scale | `26px` | 4 |
| `--font-size-1` | Type scale | `11px` | 4 |
| `--font-size-2` | Type scale | `12px` | 18 |
| `--font-size-3` | Type scale | `12.5px` | 15 |
| `--font-size-4` | Type scale | `13px` | 14 |
| `--font-size-5` | Type scale | `13.5px` | 5 |
| `--font-size-6` | Type scale | `14px` | 15 |
| `--font-size-7` | Type scale | `14.5px` | 4 |
| `--font-size-8` | Type scale | `15px` | 6 |
| `--font-size-9` | Type scale | `16px` | 9 |
| `--font-size-10` | Type scale | `17px` | 3 |
| `--font-size-11` | Type scale | `18px` | 3 |
| `--font-size-12` | Type scale | `22px` | 3 |
| `--nav-height` | App shell (Phase B2) | `76px` | 6 |
| `--nav-icon` | App shell (Phase B2) | `24px` | 2 |
| `--nav-label-size` | App shell (Phase B2) | `12px` | 1 |
| `--nav-indicator-bottom` | App shell (Phase B2) | `2px` | 1 |
| `--nav-indicator-side` | App shell (Phase B2) | `3px` | 1 |
| `--sidebar-width` | App shell (Phase B2) | `248px` | 2 |
| `--nav-item-height` | App shell (Phase B2) | `48px` | 2 |
| `--content-max` | App shell (Phase B2) | `1100px` | 1 |
| `--content-pad-y` | App shell (Phase B2) | `36px` | 2 |
| `--content-pad-x` | App shell (Phase B2) | `48px` | 3 |
| `--z-nav` | App shell (Phase B2) | `50` | 2 |
| `--line-height-tight` | Line heights (unitless) | `1` | 4 |
| `--line-height-base` | Line heights (unitless) | `1.4` | 4 |
| `--z-top` | Stacking layer | `9999` | 3 |
| `--duration-fast` | Motion | `.12s` | 21 |
| `--duration-medium` | Motion | `.15s` | 6 |
| `--ease-standard` | Motion | `ease` | 18 |
