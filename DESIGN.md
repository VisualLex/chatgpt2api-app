# DESIGN

Visual system for the ChatGPT2API management console. Written from the shipped build
(shadcn-vue + Tailwind v4 tokens in `frontend/src/index.css`).

seed: none (unavailable)

## World: the operations ledger

The pool is a **ledger of records**, not a cockpit. The console keeps the discipline of a
bound account book: hairline rules, tabular numerals, stamped statuses, an index rail on
the left. The old graphite-teal identity survives as material — the accent is functional,
never glowing — but the composition is rebuilt around rows, stamps and rules.

- **Color strategy: Restrained.** Cool neutrals (graphite in dark, paper-cool in light)
  carry the surface; one teal accent carries every primary action, active state and focus
  ring. Statuses are a five-role stamp vocabulary, never new hues.
- **Dark is the default** because the scene is a desk at night beside a proxy client;
  light exists for daylight desks and is toggled per browser, persisted in
  `chatgpt2api.theme`, applied before first paint by the entry module (CSP forbids inline
  scripts).
- **Type:** system CJK stack (`-apple-system, Segoe UI, PingFang SC, Microsoft YaHei,
  Noto Sans SC`) for voice; `ui-monospace/Cascadia/Consolas` with `tabular-nums` for every
  measured value (quotas, tokens, keys, dates, durations, ids). No webfonts: the app runs
  offline under a strict CSP.
- **Shape lock:** panels `rounded-xl` (12px), controls `rounded-md` (8px), stamps 6px.
- **Depth:** borders and tinted surfaces first; shadows only where elevation means
  hierarchy (dialogs, sidebar sheet). No glow, no halos.
- **Icons:** lucide-vue-next at stroke 1.75 (2 for button glyphs). One family, no emoji,
  no unicode glyphs standing in for icons.
- **Motion (intensity 2, feedback only):** copy confirmation flip (2s), skeleton shimmer on
  load, progress transitions, row hover tint. No entrance choreography.

## Tokens

| Role | Dark | Light |
| --- | --- | --- |
| background / card | `#0b1016` / `#101820` | `#f4f6f8` / `#ffffff` |
| border / input | `#1f2b37` / `#2a3947` | `#dde4ea` / `#d3dce4` |
| ink / secondary / muted | `#e2eaf2` / `#9fb0c0` / `#8fa2b3` | `#17242e` / `#4a5b6a` / `#5d6c7a` |
| primary (on-foreground) | `#45d6a8` on `#06251c` | `#0a7d5c` on `#ffffff` |
| status success | `#3ecf8e` / bg `#10291f` | `#127345` / bg `#e4f5eb` |
| status warning | `#e5b567` / bg `#2b2417` | `#916009` / bg `#fdf3dc` |
| status danger | `#ef6f6c` / bg `#2e1b1e` | `#b23c36` / bg `#fdecea` |
| status info | `#6fb3e8` / bg `#142432` | `#2f6fb0` / bg `#e9f2fb` |
| status neutral | `#9fb0c0` / bg `#16212b` | `#5d6c7a` / bg `#edf0f3` |

Stamp badges render as `border + bg + text` in one status role; account and task state map
onto the five roles through `ACCOUNT_STATUS_KINDS` / `taskKind`.

## Type scale

Page title 20/28 semibold tracking-tight · card title 14 semibold · body 13 · help and
captions 12 (muted, leading-5, measure ≤ 72ch) · stat numerals 30 mono semibold ·
table data 12–13, mono for measured columns.

## Direction contract

- **THESIS:** the pool is an operations ledger — the console refuses the dark-cockpit
  default (glowing metrics, radial panels) and the generic shadcn dashboard skin, and keeps
  ruled rows, stamped statuses and an index rail instead.
- **OWN-WORLD:** cool graphite/paper neutrals with one functional teal; five-role stamp
  badges; tabular mono data; hairline borders; 12/8/6 radius lock; lucide at 1.75.
- **STORY:** the owner boots the program, pastes a login token, reads the ledger at a
  glance (counts, quota, tasks, attention), imports and refreshes accounts, issues keys,
  generates images, and audits every record afterwards.
- **FIRST VIEWPORT:** left 232px index sidebar (three groups + session footer), top bar
  with health dot/theme/version, then page header and a four-column stat row of ledger
  cards; primary action sits in the header or card header, never floating.
- **FORM:** sidebar-plus-topbar console with full-width ruled tables and card sections;
  seed: none (unavailable).
- **FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish
  review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.

## Browser surfaces

Selection tint (`color-mix` of primary), primary caret, thin themed scrollbars and
`outline-ring/50` focus rings ship in `index.css` so the parts nobody drew still carry
the world.