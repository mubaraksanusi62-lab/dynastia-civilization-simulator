---
name: "DYNASTIA — Imperial Grand Strategy"
description: "An obsidian-and-gilt grand strategy civilization simulator UI pairing regal Old Style serif typography with crisp humanist sans-serif telemetry."
---

## Overview

DYNASTIA is an atmospheric, mobile-first grand strategy civilization simulator where AI-governed kingdoms rise, clash, and fall under the player's omnipotent observation (God Mode). The interface evokes a nocturnal war room and illuminated cartographer's desk: deep obsidian slate surfaces, burnished antique gold accents, muted steel-blue telemetry, and parchment-toned typography. It avoids generic SaaS dashboard aesthetics by relying on subtle cartographic borders, restrained elevation, heraldic framing, and high-craft data density.

## Colors

The palette is anchored in deep obsidian-slate (`#101319`) and midnight iron (`#191E27`) surfaces, paired with burnished gold (`#C6A45A`) for imperial authority, God Mode interventions, and primary actions, alongside muted steel-blue (`#8294A7`) for secondary controls and diplomatic/technological telemetry. Text uses warm parchment (`#E9E4D8`) for primary legibility and cool ash (`#969BA5`) for muted metadata.

- **Primary (Gold Accent):** `#C6A45A` — Reserved for active selections, imperial crests, primary calls to action, and God Mode interventions. Paired with deep bronze-black (`#251A00`) for high-contrast text on gold.
- **Secondary (Steel Accent):** `#8294A7` — Used for secondary navigation, map overlays, diplomatic treaties, and research progress.
- **Surfaces:** `#101319` (`surface`) as the primary canvas, `#191E27` (`surface-container`) for cards and panels, `#232936` (`surface-container-high`) for elevated modals, drawers, and active rows.
- **Text:** `#E9E4D8` (`on-surface`) for primary copy and `#969BA5` (`on-surface-variant`) for secondary labels and timestamps.
- **Semantic Status:** Forest emerald (`#2E6B4E`) for peace, alliances, and blessings; amber (`#D49A3A`) for disputed territories and warnings; crimson (`#B8322E`) for war, rebellions, and curses.

```yaml
colors:
  primary: "#C6A45A"
  on-primary: "#251A00"
  primary-container: "#3F2E00"
  on-primary-container: "#FFDF9D"
  secondary: "#8294A7"
  on-secondary: "#0A1D2C"
  secondary-container: "#203242"
  on-secondary-container: "#D2E4F9"
  tertiary: "#7F8FC2"
  on-tertiary: "#041845"
  tertiary-container: "#1D2E5B"
  on-tertiary-container: "#DBE1FF"
  surface: "#101319"
  surface-container-lowest: "#0B0D12"
  surface-container-low: "#141820"
  surface-container: "#191E27"
  surface-container-high: "#232936"
  surface-container-highest: "#2D3342"
  on-surface: "#E9E4D8"
  on-surface-variant: "#969BA5"
  outline: "#5C626E"
  outline-variant: "#2C323E"
  success: "#2E6B4E"
  on-success: "#FFFFFF"
  success-container: "#143525"
  on-success-container: "#A8E6C5"
  warning: "#D49A3A"
  on-warning: "#251A00"
  warning-container: "#473107"
  on-warning-container: "#FFDF9D"
  error: "#B8322E"
  on-error: "#FFFFFF"
  error-container: "#591311"
  on-error-container: "#FFDAD6"
  info: "#4D5D8C"
  on-info: "#FFFFFF"
```

## Typography

DYNASTIA pairs **Cormorant Garamond** (Old Style serif) for major titles, kingdom names, era headings, and historical chronicle entries with **Imprima** (humanist sans-serif) for statistics, controls, and navigation, and **Red Hat Mono** for years, coordinates, population counts, and API/model identifiers. All numeric telemetry uses `tabular-nums` for clean vertical alignment.

```yaml
typography:
  display-lg:
    fontFamily: "Cormorant Garamond"
    fontSize: 44px
    fontWeight: 700
    lineHeight: 50px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Cormorant Garamond"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 38px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Cormorant Garamond"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Cormorant Garamond"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: 0px
  headline-sm:
    fontFamily: "Cormorant Garamond"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  title-md:
    fontFamily: "Imprima"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0.1px
  title-sm:
    fontFamily: "Imprima"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.1px
  body-lg:
    fontFamily: "Imprima"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0.1px
  body-md:
    fontFamily: "Imprima"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0.15px
  body-sm:
    fontFamily: "Imprima"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0.2px
  label-lg:
    fontFamily: "Imprima"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.25px
  label-md:
    fontFamily: "Imprima"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.4px
  label-sm:
    fontFamily: "Imprima"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.5px
  mono-md:
    fontFamily: "Red Hat Mono"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "Red Hat Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

The layout is **mobile-first** with a fluid single-column flow on phones (`390px`), expanding into a multi-column **Fixed-Max-Width Grid** (`max-w-7xl`) with a persistent left navigation rail on desktop (`1280px+`) and a compact bottom navigation bar on mobile. All spacing adheres to a strict `4px` base grid (`8px`, `12px`, `16px`, `24px`, `32px`).

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 16px
```

## Elevation & Depth

Hierarchy is established through **tonal layering** and **hairline cartographic borders** (`1px solid #2C323E`) rather than heavy drop shadows. Elevated overlays (modals, map popovers, bottom sheets) step up to `surface-container-high` (`#232936`) with a subtle `1px` gold-tinted or slate border and a restrained `0 8px 24px rgba(0, 0, 0, 0.45)` shadow. Never use pure `#000000` backgrounds or neon glow blobs.

## Shapes

Architectural, chamfered-feeling geometry with crisp corners: `4px` (`sm`) for badges, progress bars, and map tags; `6px` (`DEFAULT`) for buttons and inputs; `8px` (`md`) for cards and panels; `12px` (`lg`) for modals and feature containers; `9999px` (`full`) for status dots and circular portrait frames.

```yaml
rounded:
  sm: 4px
  DEFAULT: 6px
  md: 8px
  lg: 12px
  xl: 16px
  full: 9999px
```

## Motion & Micro-interaction

Motion is restrained, tactile, and deliberate—resembling brass astrolabe detents rather than bouncy web widgets. Interactive state changes resolve in `120ms`, while drawers and modals settle in `220ms` with smooth deceleration. No decorative looping animations.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Authoritative, historical, and evocative without melodrama. Concise imperial dispatches ("Treaty of Valengrad ratified", "Famine strikes the Northern Marches") rather than casual UI chatter.
- **Capitalisation:** Title Case for kingdom names, screen titles, and primary action buttons; sentence case for chronicle entries, descriptions, and settings.
- **Terminology:** Consistent domain terms: *Kingdom* (not "nation" or "faction"), *Ruler* (not "leader" or "player"), *Chronicle* (not "log" or "feed"), *God Mode* (not "admin" or "cheats").
- **Numbers & Dates:** Years formatted as `Year 1,248 A.F.` (After Founding) or `1248 AF`; population and treasury use comma-separated integers with `tabular-nums`.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
