# Styles: type, shape, motion, elevation, spacing, icons

**State:** first draft, one source only (S1, Material Design 3; pages captured 2026-11-26). These are one system's choices: usable as generic starting suggestions for gap-filling, always marked as suggestions. An imported system's own values win. Colour is out of scope here. Cites are page paths under m3.material.io.

## Type

**Structure** (S1: styles/typography/applying-type; styles/typography/type-scale-tokens)
- Five roles (display, headline, title, body, label), each large, medium and small: 15 baseline styles, plus a matching set of 15 emphasized styles (higher weight, minor other changes). Both sets are meant to be used together.
- One token per style holds all its defaults; each property (font, size, weight, tracking, line height) can also be set through a separate token. Pattern: `md.sys.typescale.display-large`, `md.sys.typescale.emphasized.display-large`.
- Two typeface slots: *brand* for the larger styles (display, headline), *plain* for the smaller ones (body, label). Both default to Roboto.
- Scale: Major Second (1.125), anchored on 14. A product need not use all 15 sizes; it may remove, add or resize styles (S1: styles/typography/type-scale-tokens).

**When to use** (S1: styles/typography/applying-type)

| Role | Use | Font note |
|---|---|---|
| Display | Short, important text or numerals; best on large screens | Expressive faces are fine |
| Headline | Brief, prominent text, suited to small screens; key passages and regions | Expressive faces if line height and tracking are tuned |
| Title | Shortish medium-emphasis text; secondary sections | Take care with expressive faces |
| Body | Long passages | Readable faces, not decorative |
| Label | Text inside components, captions | Quick to read when small; buttons use label large |

- Emphasized: selection, unread, primary actions, headlines, editorial moments; suits badges, primary buttons, extended FAB, selected list and menu items. Components do not use it by default (S1: styles/typography/type-scale-tokens).
- Editorial treatments (custom showcase type): for celebrating, the user's own voice, or special features. Tokenise them, do not clash styles, never use them for labels or plain information. Avoid very light or very heavy small text and wide faces in tight space; match optical size to type size; a negative grade can offset text looking heavier after a light/dark switch (S1: styles/typography/editorial-treatments). That page's grade caption reads as +150 and "negative grade of 200"; verify before use.

**Values**
- Line height: about 1.2 x size for title, headline and display; about 1.5 x for smaller body and label text (S1: styles/typography/applying-type).
- Contrast: 4.5:1 small text, 3:1 large text. Default text role is on surface (on surface variant as alternative). Links are underlined, in primary, or tertiary for less prominence (same page).
- Use tabular figures in tables and changing values. Web: line height equals box height, set with padding. Android: measure to baselines (same page).
- Units: Android sp, web rem; rem = sp / 16. Letter spacing = tracking / font size, in em (Android) or rem (web, as the page states) (S1: styles/typography/type-scale-tokens).
- Customising: change typeface tokens, then tune line height and tracking, for both sets. The page advises against changing sizes (reflow risk), yet also allows resizing the scale when a product needs it. Customising may stop token updates (same page).
- Language height: small is the base; medium about 7% taller, large about 30%, extra large about 100%. Default to medium and switch by detected language. Fixed-height components may not adapt (same page).
- Fallback order for Roboto Flex: Roboto Flex, Roboto, Noto Sans. Roboto Flex is not yet in the type scale. Roboto Mono suits code and aligned numbers (S1: styles/typography/fonts).
- Related: support at least 200% text size (S1: foundations/writing/text-resizing). Line length 40-60 characters (S1: foundations/layout/breakpoints/overview), up to 120 on large screens, with more line height near 120 (S1: components/lists/guidelines).

**Script checks:** text styles resolve to a type token; line-height ratios by role; contrast by text size; links underlined; changing numbers use tabular figures; emphasized set mirrors the baseline names; font stack has a fallback.

## Shape

**Scale** (S1: styles/shape/corner-radius-scale). Ten steps named by roundness, not by component size.

| None | Extra small | Small | Medium | Large | Large increased | Extra large | Extra large increased | Extra extra large | Full |
|---|---|---|---|---|---|---|---|---|---|
| 0dp | 4dp | 8dp | 12dp | 16dp | 20dp | 28dp | 32dp | 48dp | fully rounded |

**When to use** (same page unless noted)
- Tokens exist for whole shapes and single corners. One scale serves even and uneven corner sets; tightly grouped items (menus, split buttons) use asymmetric "inner corners" mapped to single-corner tokens.
- Customise either a step (all components on it change, unless overridden) or one component's mapping. Buttons default to full. The family can switch from rounded to cut; add padding so content is not clipped.
- Avoid large or full corners on dense components such as cards.
- Nested corners: inner radius = outer radius - padding (example: 48dp - 14dp = 34dp); do not repeat the same radius.
- "Full" replaced the earlier 50%-of-size definition (S1: styles/shape/overview-principles).
- The 35 abstract shapes are for emphasis and decoration, used sparingly, not on text-heavy containers; no shape carries a fixed meaning. Morphing may signal interaction states, progress or environment changes (same page).
- Morph defaults to the expressive scheme (can switch to standard), has no web support, and is used by two components: standard button group, loading indicator (S1: styles/shape/shape-morph).

**Script checks:** radii come from the scale or a declared custom step; nested radius equals outer minus padding (our inference: exempt that result from the scale check, since it can fall off-scale); full uses the full token, not 50%; flag large or full radius on cards and other dense containers.

## Motion

**Two systems**
- *Springs* (current, drives components). The page says they are replacing easing and duration (S1: styles/motion/overview/how-it-works).
- *Easing and duration* (legacy, no longer maintained): still used for transitions and as a fallback (S1: styles/motion/easing-and-duration/applying-easing-and-duration; styles/motion/transitions/applying-transitions).

### Springs (S1: styles/motion/overview/how-it-works)
- A spring is stiffness, damping and initial velocity. Scheme is chosen at product level and left out of token names, e.g. `md.sys.motion.spring.fast.spatial`.
- Schemes: **expressive** (overshoots; recommended for most cases, especially hero moments and key interactions) or **standard** (little bounce; utilitarian products). Custom schemes and per-element swaps are allowed.
- **Spatial** (position, size, rotation, corners) may overshoot. **Effects** (colour, opacity) should not.
- Speeds: **default** for most motion and partial-screen surfaces (bottom sheet, expanded rail); **fast** for small parts (switch, button); **slow** for full-screen. Actual values vary by device class.
- Tension in the source: expressive is the general recommendation, but common transitions should not have bouncy springs (S1: styles/motion/transitions/applying-transitions).

Web approximations, cubic-bezier and duration. Use real springs where possible; curves suit only motion without gestures or interruptions (S1: styles/motion/overview/specs).

| Spring | Expressive | Standard |
|---|---|---|
| fast spatial | 0.42, 1.67, 0.21, 0.90; 350ms | 0.27, 1.06, 0.18, 1.00; 350ms |
| default spatial | 0.38, 1.21, 0.22, 1.00; 500ms | 0.27, 1.06, 0.18, 1.00; 500ms |
| slow spatial | 0.39, 1.29, 0.35, 0.98; 650ms | 0.27, 1.06, 0.18, 1.00; 750ms |
| fast effects | 0.31, 0.94, 0.34, 1.00; 150ms | same |
| default effects | 0.34, 0.80, 0.34, 1.00; 200ms | same |
| slow effects | 0.34, 0.88, 0.34, 1.00; 300ms | same |

### Easing (S1: styles/motion/easing-and-duration/tokens-specs; .../applying-easing-and-duration)
Emphasized set: most transitions. Standard set: small, quick, utility transitions, and the fallback where plain emphasized is unsupported.

| Token (`md.sys.motion.easing.` +) | CSS | Default | Movement |
|---|---|---|---|
| `emphasized` | none (fall back to standard) | 500ms | begins and ends on screen; also temporary (retrievable) exit |
| `emphasized.decelerate` | cubic-bezier(0.05, 0.7, 0.1, 1.0) | 400ms | enter |
| `emphasized.accelerate` | cubic-bezier(0.3, 0.0, 0.8, 0.15) | 200ms | permanent exit |
| `standard` | cubic-bezier(0.2, 0.0, 0, 1.0) | 300ms | begins and ends on screen |
| `standard.decelerate` | cubic-bezier(0, 0, 0, 1) | 250ms | enter |
| `standard.accelerate` | cubic-bezier(0.3, 0, 1, 1) | 200ms | exit |

Plain emphasized on Android is a two-segment path: `M 0,0 C 0.05, 0, 0.133333, 0.06, 0.166666, 0.4 C 0.208333, 0.82, 0.25, 1, 1, 1`.

### Duration (same two pages)
`md.sys.motion.duration.*`, in ms: `short1-4` 50, 100, 150, 200 (small utility); `medium1-4` 250, 300, 350, 400 (medium area); `long1-4` 450, 500, 550, 600 (large, expressive); `extra-long1-4` 700, 800, 900, 1000 (rare, usually ambient, no user input).
- Bigger area, longer duration. Exits, dismissals and collapses are shorter than entrances and persistent motion.
- Examples: selection controls 200ms standard; FAB to sheet 400ms emphasized; card to full screen 500ms emphasized; carousel auto-advance 1000ms emphasized.

### Transitions (S1: styles/motion/transitions/transition-patterns; .../applying-transitions)

| Pattern | Suits | Behaviour and limits |
|---|---|---|
| Container transform | Element expanding to detail (cards, lists, images, search, FAB, sheets, chips); hero moments, shallow hierarchies | Persistent container or hero element. Not for deep or frequent utility navigation; needs custom work |
| Forward and backward | Adjacent hierarchy levels (inbox to thread) | Use platform defaults: Android slide with fade, iOS parallax |
| Lateral | Peers: tabs, carousels, galleries | Grouped slide, no fade or parallax. Not for hierarchy or top-level destinations |
| Top level | Navigation bar, rail, drawer destinations | Quick fade out, then fade in; no shared elements |
| Enter and exit | Dialogs, menus, snackbars, tooltips, FABs; also sheets, bars, drawers from off screen | Not for hierarchy. Direction follows screen location. Android expands along x or y (within bounds, scale and z motion avoided); iOS scales in and fades out, or slides off screen |
| Skeleton loader | Loading to loaded | Subtle pulse from top left downwards; content fades in quickly; no layout shift |

- General: be consistent, one main direction, few independently moving elements, simple style, coherent spatial model. Fade old out before new in; keep any cross-fade very short. Do not fade a bottom sheet as it slides.
- Avoid jump cuts by default; they can suit efficiency-first cases such as productivity-app menus (also S1: components/menus/guidelines, dense products).
- Reduced motion: replace large slides and scaling with subtle fades; drop parallax and shape morph (S1: styles/motion/transitions/applying-transitions; components/carousel/accessibility).

**Script checks:** durations and curves match tokens or the spring table; accelerate only on exits and decelerate only on entrances; exit duration no longer than matching enter; colour and opacity never use a curve with a y control value above 1; a reduced-motion branch exists.

## Elevation

**Structure** (S1: styles/elevation/applying-elevation; styles/elevation/tokens)
- Six levels, 0 to 5. A level is z-distance only; tokens carry no shadow or colour, and each platform defines the look (also S1: styles/elevation/overview). Surface tint is deprecated.

| Level | dp | Resting components (S1: styles/elevation/tokens) |
|---|---|---|
| 0 | 0 | Unscrolled app bar; filled, tonal, outlined buttons; filled and outlined cards; button groups, segmented and split buttons, chips, tabs, list, carousel, slider, icon buttons, navigation rail (and FAB or extended FAB inside it), FAB menu list items, docked side sheet, full-screen dialog |
| 1 | 1 | Elevated button, card, chips; banner; modal bottom sheet, side sheet, navigation drawer |
| 2 | 3 | Scrolled app bar, menu, navigation bar, rich tooltip, toolbar |
| 3 | 6 | Modal dialog, FAB, extended FAB, date and time pickers, search, FAB menu close button |
| 4 | 8 | No resting use |
| 5 | 12 | No resting use |

**When to use**
- Rest at 0-3; 4 and 5 are for interaction states such as hover and drag. Keep component defaults and use few levels (S1: styles/elevation/applying-elevation; styles/elevation/overview).
- Hover or focus usually raises one level (S1: styles/elevation/tokens); the overview says all buttons rise one on hover, and similar elements should change alike.
- Separate surfaces by tonal difference by default; shadows only to protect against busy backgrounds or invite interaction. Overlapping areas need different colour roles; surface colour roles are not tied to levels. Interactive edges need sufficient contrast (S1: styles/elevation/applying-elevation).
- Scrim under modals and expanded navigation: scrim colour role at 32% opacity (same page).

**Script checks:** levels in 0-5; resting level at most 3 and matching the table; hover is resting + 1; scrim opacity 32%; no surface-tint tokens.

## Spacing

**Structure** (S1: styles/spacing/overview; styles/spacing/tokens; styles/spacing/applying-spacing)
- Linear scale of multiples of the 8dp base: `space100` = 8dp (`md.sys.measurement.space100`). The name encodes the multiplier: `space225` = 18dp.
- Only recommended steps are defined. Nested non-multiples of 8 in use include 2, 4, 6 and 10dp. Add steps or pattern tokens as needed.
- Component padding attributes map to system tokens; adaptive layout and density remap at component level. Mapping is incomplete; the tokens page limits system spacing tokens to Jetpack Compose, and the overview lists web as unavailable.
- Attribute names: padding, margin, gap plus horizontal, vertical, leading, trailing, top, bottom (older ones use "space") (S1: styles/spacing/tokens).

**When to use** (S1: styles/spacing/overview)
- Padding is inside an element, gap between siblings, margin outside. Prefer padding and gaps on the parent; keep margins for layouts or extra room, not on child elements.
- Complex components name gaps by their neighbours (icon to label). Layouts use panes, spacers and margins. Leading and trailing mirror in right-to-left.
- Example, search: 8dp vertical padding and horizontal gaps; 24dp side margins, 12dp on focus.
- Keep spacing unchanged by default at 200% text. A change can remap a component (e.g. button top padding `space125` to `space200`) or use density or form-factor mappings (S1: styles/spacing/applying-spacing).

**Script checks:** no hardcoded spacing where a token exists; token value = number / 100 x 8dp; flag values that are neither multiples of 8 nor 2, 4, 6, 10 or a declared custom token; flag child margins.

## Icons

**Structure** (S1: styles/icons/applying-icons; styles/icons/overview)
- Material Symbols variable font in three styles: outlined (light, good in dense UI), rounded (suits heavy type, curves), sharp (straight, crisp at small sizes). Older Material Icons lack the axes.
- Axes: weight 100-700 (400 is the regular, recommended weight); fill 0-1; grade (finer thickness change); optical size 20-48dp.

**When to use** (S1: styles/icons/applying-icons)
- One style and consistent weight. At 24dp, weight at least 200; take care with heavy weights.
- Fill can show state, e.g. selected navigation. Positive grade can mark active; use grade 0 for dark on light, -25 for light on dark; match the text's grade.
- Sizes: 24dp standard; 20dp dense desktop and small visuals; 40 and 48dp for prominent actions, large type and large screens (also S1: styles/icons/designing-icons).
- Beside text: same size and optical weight; shift the symbol's baseline down by about 11.5% of text size.
- Navigation needs labels, as do abstract icons. Below 20dp, label complex or key-action icons. Labels may be dropped to reduce visual weight, but meaning must stay unambiguous. Test icons across locales and cultures.
- Target: 24dp icon, 48dp target by default; with mouse and keyboard, a 20dp icon may use 40dp.

**Drawing custom icons** (S1: styles/icons/designing-icons)
- 24dp canvas, 20dp live area, 2dp padding; content may use padding for weight but never leave the canvas.
- Keylines: square 18dp; circle 20dp; tall rectangle 20 x 16dp (h x w); wide rectangle 16 x 20dp.
- 2dp stroke, squared terminals, pixel-aligned, front-facing, simple and bold. Corner radius 2dp (outlined: square interior corners; rounded: both rounded; sharp: both 0dp); no rounding on shapes 2dp wide or less. 1.5dp strokes are shown as optical corrections for complex icons.

**Script checks:** size in 20, 24, 40, 48 (exempt simple scalable symbols); axes in range; weight at least 200 at 24dp; one style and weight per set; grade by theme; targets; accessible name on unlabelled icon buttons (see inference); custom SVG viewBox 24 x 24 with paths inside it (our inference as a code proxy for the canvas rule).

## Our inference (not in the source)
- Check tolerances are ours to set (e.g. how near 1.2 or 1.5 counts). Rounding to whole units will move line-height ratios.
- An accessible-name check is our code proxy for the source's rule that icon meaning be clear and accessible.
- In the standard web table all three spatial speeds share one curve, so only duration separates them.
- Suggest in layers when filling gaps: type roles, radius steps, level-to-dp, duration and easing pairs and the 8dp rule travel better than component mappings. Non-8dp-based systems should keep their own base.
- For a web product, the bezier tables are the practical motion starting point; state that they approximate springs or come from the legacy system.

## Not covered by the captured pages
Tables or visuals that may exist on the site but did not come through the capture:
- Type: per-style size, line height, weight and tracking for all 30 styles (token tables arrived empty); language-height token values; brand and plain typeface token names; weight values.
- Shape: shape token names; component-to-shape mapping beyond examples; inner-corner values; cut-corner sizes; the 35 shapes.
- Motion: spring stiffness and damping, including per-device values; transition choreography (distances, fade timing); skeleton pulse timing.
- Elevation: shadow specs (left to platforms by design); elevation token names; level for each state of each component; z-order rules.
- Spacing: the full system token list and nested token names; per-component mappings; density steps; adaptive values per breakpoint (grid and layout pages were not summarised here).
- Icons: grade and optical-size token names; full grade range; baseline and target diagrams; icon colour and animation.
