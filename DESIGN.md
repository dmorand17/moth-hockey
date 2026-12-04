---
name: M.O.T.H Hockey
description: A dark rink-scoreboard league app, built for a phone at the boards.
colors:
  board-black: "#0b0d10"
  board-2: "#13161b"
  board-3: "#1a1e25"
  board-hover: "#20252d"
  zebra: "#161a20"
  rule: "#262b34"
  rule-strong: "#3a4150"
  ink: "#f4f6f8"
  ink-dim: "#c3c9d4"
  ink-faint: "#9aa3b2"
  rink-ice: "#7ce3f0"
  goal-lamp-red: "#ff3838"
  goal-glow: "#ff5757"
  captains-gold: "#fbbf24"
  win-green: "#34d399"
  loss-red: "#f87171"
typography:
  display-lg:
    fontFamily: "Bebas Neue, Impact, Helvetica Neue, sans-serif"
    fontSize: "40px"
    lineHeight: "44px"
    letterSpacing: "0.02em"
  display:
    fontFamily: "Bebas Neue, Impact, Helvetica Neue, sans-serif"
    fontSize: "26px"
    lineHeight: "30px"
    letterSpacing: "0.02em"
  title:
    fontFamily: "Inter, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: "24px"
  body:
    fontFamily: "Inter, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
  table:
    fontFamily: "Inter, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "15px"
    lineHeight: "20px"
    fontFeature: "tnum"
  label:
    fontFamily: "Inter, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: "16px"
    letterSpacing: "0.08em"
rounded:
  hard: "2px"
  sm: "4px"
  md: "6px"
  panel: "8px"
  sheet: "12px"
spacing:
  tap: "44px"
  tap-primary: "52px"
  tap-goal: "72px"
  gutter: "16px"
components:
  button-primary:
    backgroundColor: "{colors.rink-ice}"
    textColor: "{colors.board-black}"
    rounded: "{rounded.md}"
    typography: "{typography.body}"
    height: "{spacing.tap}"
  button-ice-ghost:
    backgroundColor: "rgba(124, 227, 240, 0.10)"
    textColor: "{colors.rink-ice}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "{spacing.tap}"
  button-goal:
    rounded: "{rounded.hard}"
    height: "{spacing.tap-goal}"
    typography: "{typography.display}"
  chip:
    backgroundColor: "{colors.board-3}"
    textColor: "{colors.ink-dim}"
    rounded: "{rounded.md}"
    padding: "2px 8px"
    typography: "{typography.label}"
  chip-live:
    backgroundColor: "rgba(255, 56, 56, 0.08)"
    textColor: "{colors.goal-lamp-red}"
    rounded: "{rounded.md}"
  input:
    backgroundColor: "{colors.board-3}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "{spacing.tap}"
  panel:
    backgroundColor: "{colors.board-2}"
    rounded: "{rounded.panel}"
  sheet:
    backgroundColor: "{colors.board-2}"
    rounded: "{rounded.sheet}"
---

# Design System: M.O.T.H Hockey

## Overview

**Creative North Star: "The Rink Scoreboard"**

The app is the board hanging over the ice: a dark arena, lit numbers, and team colors worn like jerseys. Everything reads at a glance from a phone at the boards, in bad light, with cold hands. Scores, clocks and stats are the brightest things on any screen; chrome stays dark and quiet so the numbers carry.

It is flat and border-drawn. Surfaces step up in three near-black tones and are separated by 1px rules, never by shadows. Display type is Bebas Neue in short uppercase lockups, like scoreboard lettering; everything you read or tap is Inter with tabular figures. One cold accent, Rink Ice, marks what you can act on. Goal Lamp Red is reserved for goals and anything live.

It rejects four looks outright: a light or white theme, the generic SaaS dashboard (soft-shadow card grids, gradient blobs, pastel charts), pro-league broadcast gloss (bevels, glossy textures, logos as decoration), and the playful or cartoon register (mascots, bubbly shapes, emoji as UI).

**Key Characteristics:**
- Dark only: three board tones (#0b0d10, #13161b, #1a1e25) separated by 1px rules.
- Bebas Neue for headlines and the GOAL button; Inter with tabular numbers for everything else.
- One action accent (Rink Ice); red means goal or live, nothing else.
- Team colors identify teams everywhere, as a thin bar beside the name or the fill of that team's GOAL button.
- Big tap targets: 44px minimum, 52px for primary actions, 72px for GOAL.

## Colors

A near-black arena lit by one cold accent, with team colors and result colors doing the talking.

### Primary
- **Rink Ice** (rink-ice): the action color. Primary buttons, links, the active bottom-nav tab and its 2px top bar, focus rings, "final" chips and the listening voice meter. Ghost buttons use it at 10% fill with a 40% border.

### Secondary
- **Goal Lamp Red** (goal-lamp-red, with goal-glow for emphasis): goals and anything live only. The LIVE chip, the pulsing live dot and goal moments. Never errors, never decoration.
- **Captain's Gold** (captains-gold): captains, awards, overtime losses, and the voice agent's thinking state.

### Tertiary
- **Win Green** (win-green) and **Loss Red** (loss-red): results only (W/L chips, record colors) and the "linked" account chip. Loss Red is also the invalid-field border.

### Neutral
- **Board Black** (board-black): the page background, edge to edge.
- **Board 2** (board-2): panels, cards, sheets and the scoreboard surface.
- **Board 3** (board-3): inputs, chips, table heads and code; the third step up.
- **Board Hover** (board-hover) and **Zebra** (zebra): table row hover and striping.
- **Rule** (rule) and **Rule Strong** (rule-strong): 1px borders. Rule Strong marks raised score surfaces, chips, inputs and table heads.
- **Ink**, **Ink Dim**, **Ink Faint**: primary text, secondary text and eyebrows, then meta and placeholders.

### Named Rules
**The Goal Lamp Rule.** Red means a goal or something live. If it isn't a goal or live, it isn't red; errors use Loss Red on a border or text, never a red fill.

**The Jersey Rule.** A team's own color identifies that team: a 4px swatch bar next to its name (with a faint white inset outline so dark team colors still show), or the fill of its GOAL button, with text color picked for contrast. Never recolor app chrome with a team color.

## Typography

**Display Font:** Bebas Neue (with Impact, Helvetica Neue)
**Body Font:** Inter (with system-ui, -apple-system, Segoe UI)
**Number Font:** Inter with tabular figures. There is no system monospace anywhere, with one exception: the admin-only voice log (the scorekeeper's VoiceLog and the Milkman's step list) sets raw tool names and payloads in monospace, because they are code.

**Character:** Condensed scoreboard lettering for the headline, then a calm, legible sans that keeps columns of numbers aligned.

### Hierarchy
- **Display Large** (Bebas, 40px/44px, 56px/64px on desktop, 0.02em): page titles.
- **Display** (Bebas, 26px/30px, 32px/36px on desktop, 0.02em): section titles. The GOAL button uses Bebas at 23px with 0.14em tracking.
- **Title** (Inter 700, 20px/24px; 18px and 16px below): headings inside prose and content pages.
- **Body** (Inter 400, 16px, 1.5): default text. Long prose runs 1.65 line height in Ink Dim, at most 70ch wide. Message-board posts run at 15px.
- **Table** (Inter, 15px/20px, tabular numbers): data tables. Heads are 12px uppercase 700 with 0.06em tracking.
- **Label** (Inter 600, 12px/16px, 0.08em, uppercase, Ink Dim): eyebrows, section kickers and chips.

### Named Rules
**The Lockup Rule.** Bebas is for short uppercase lockups only: page and section titles, GOAL. Never for sentences, buttons other than GOAL, or headings inside prose.

**The Tabular Rule.** Every number that can sit in a column or tick on a clock uses tabular figures.

## Layout

Mobile first, designed at 390px and checked down to 360px. Phones get a 57px sticky header that slides away on scroll down and a fixed five-tab bottom bar (57px plus the safe area); desktop gets a 71px header and no bottom bar. Content uses 16px gutters. Data tables scroll sideways inside their own container with a right-edge fade, and tighten cell padding below 640px so the primary columns fit. Anchored sections land 12px below the sticky header.

The live scoring screen turns the site chrome off and runs edge to edge, full screen when installed as a home-screen app, with pull-to-refresh disabled so a reload can't drop the clock or voice.

Spacing follows Tailwind's 4px step. Tap targets are 44px minimum, 52px for primary actions and sheet rows, and 72px for GOAL.

## Elevation & Depth

Flat. There are no shadows for depth. Hierarchy comes from tonal steps (Board Black, Board 2, Board 3) and from border weight: Rule for ordinary panels, Rule Strong for raised score surfaces. The only overlay effects are the sheet backdrop (black at 60%) and the bottom bar's 95% board with a background blur.

### Named Rules
**The Flat Board Rule.** Depth is a darker or lighter board, or a stronger rule. If you reach for a box-shadow, use the next board tone instead.

## Shapes

Mostly squared off. Scoring buttons are nearly square (2px), the scoreboard edge. Ghost buttons are 4px, primary buttons, inputs and chips 6px, panels and cards 8px. Bottom sheets round only their top corners (12px) and carry a 40px grab handle. The only circles are the live dot, small icon wells, and the Milkman pill: the app's single floating action, and the one fully round button.

## Components

### Buttons
- **Shape:** gently squared (6px) for primary, 4px for ghost, 2px for scoring.
- **Primary:** Rink Ice fill, Board Black text, Inter 700 16px, at least 44px tall and often full width. Hover brightens by 10%.
- **Ice ghost:** Rink Ice text on a 10% Rink Ice fill with a 40% Rink Ice border, Inter 600 13px with 0.06em tracking, 44px tall. Hover raises the fill to 20%. This is the default secondary action.
- **Focus:** a 2px Rink Ice outline offset 2px on every control.
- **Disabled:** 40 to 50% opacity. On the live screen the dimming fades in only after 150ms, so quick saves don't blink.

### GOAL and PENALTY (signature)
GOAL fills with the team's own color and its contrast-picked text, Bebas 23px with 0.14em tracking, 72px tall, 2px corners, and presses to 99% scale. PENALTY sits under it at 44px: Inter 600 14px on a faint board fill, bordered in the team color at 40%.

### Chips
- **Style:** Board 3 fill, Rule Strong border, Ink Dim text, 12px uppercase 700 with 0.06em tracking, 6px corners.
- **State:** LIVE (Goal Lamp Red at 8% fill and 40% border, with the pulsing dot), FINAL (Rink Ice), W, L and OTL (Win Green, Loss Red, Captain's Gold), PLAYOFF (Ink on an Ink Faint border).

### Cards / Containers
- **Corner Style:** 8px.
- **Background:** Board 2.
- **Shadow Strategy:** none; see Elevation & Depth.
- **Border:** 1px Rule, or Rule Strong for the scoreboard and leader tiles.
- **Internal Padding:** 16px.

### Inputs / Fields
- **Style:** Board 3 fill, 1px Rule Strong border, 6px corners, 44px tall, 16px text so iOS doesn't zoom, Ink Faint placeholder.
- **Focus:** the border and a 2px outline both turn Rink Ice.
- **Error:** the border turns Loss Red, driven by `aria-invalid`.

### Navigation
- **Phones:** a fixed five-tab bottom bar on a blurred 95% board with a Rule top border. Tabs are icon over label; the active tab is Rink Ice with a 2px Rink Ice bar across its top, the others Ink Dim. "More" opens a bottom sheet of 52px rows, roughly by frequency: Ask the Milkman, Scorekeeper, Season recap, Admin, Account, About, Rules, FAQ, then Sign in or Sign out. The phone header carries only an account icon link; the More sheet replaces the account menu.
- **Desktop:** a sticky header with the same Rink Ice active state, and an account menu for Admin, Scorekeeper and Account.
- **Words:** "Sign in" and "Sign out", never "Log in".

### Milkman pill (the one floating action)
The only floating control and the only fully round button. A solid Rink Ice pill with Board Black text, 48px tall: the carton icon and "Milkman" in Inter 700 15px. A 2px Board Black ring cuts it out from whatever it floats over; it has no shadow. While a call is live it reads "On the line" with a pulsing Board Black dot, and a pending yes turns it Captain's Gold with "Confirm?". It slides away while the page scrolls down and comes back on scroll up or at the top or bottom of the page, not when scrolling stops, so it never lands on the numbers someone paused to read (it only fades under reduced motion), and it never hides during a call. The carton is the Milkman's one icon everywhere, and it is always "the Milkman".

### Data tables (signature)
Board 3 head row in 12px uppercase, 15px tabular body rows separated by Rule, Board Hover on row hover and optional Zebra striping. Secondary stat columns drop to Ink Faint. Heads can stick under the site header.

### Team badge
A 4px team-color bar beside the team name in Inter 500, at 14, 15 or 18px. It links to the team for the right season.

### Bottom sheet
Slides up from the bottom on phones: Board 2, a Rule Strong top border, 12px top corners, a grab handle, and a black 60% backdrop. It traps focus, closes on Escape and returns focus when it closes. Live scoring uses it for goals, penalties and the lineup.

## Do's and Don'ts

### Do:
- **Do** keep every screen dark: Board Black page, Board 2 panels, Board 3 fields.
- **Do** separate surfaces with 1px Rule or Rule Strong borders and tonal steps.
- **Do** use Rink Ice for whatever the user can act on, and a 2px Rink Ice focus outline on every control.
- **Do** show a team with its own color as a 4px bar or the fill of its GOAL button.
- **Do** set numbers in tabular figures and keep tap targets at 44px or more (52px primary, 72px GOAL).
- **Do** design at 390px first.

### Don't:
- **Don't** add a light or white theme, or white cards.
- **Don't** build generic SaaS dashboard looks: soft-shadow card grids, gradient blobs, pastel charts.
- **Don't** add pro-league broadcast gloss: bevels, glossy textures, team logos as decoration.
- **Don't** go playful or cartoon: mascots, bubbly rounded shapes, emoji as UI.
- **Don't** use Goal Lamp Red for anything that isn't a goal or live.
- **Don't** use box-shadows for depth.
- **Don't** set sentences, ordinary buttons or prose headings in Bebas Neue.
