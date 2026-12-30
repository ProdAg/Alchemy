# Token naming and layers

**State:** first draft; design practice from one source (S1), with a format cross-link in section 12 (S4). One system's approach is evidence, not a rule: an imported system keeps its own layers and names. Add sources before treating any point as general practice.

S1 = Material Design 3, pages captured 2026-11-26 (`raw/design-system-knowledge/m3/`). Each section stands alone. Anything under "Our inference" is not in the source.

**Sections:** 1 Naming · 2 Layers · 3 References · 4 Contexts and theming · 5 Colour roles and pairings · 6 Tonal palettes · 7 Contrast · 8 Adding custom colours · 9 Hex-only sources · 10 Not covered · 11 Harness · 12 DTCG cross-link

## 1. Token anatomy and naming (S1)
- A token is a code-like name plus a value: a colour, typeface, measurement or another token. The name states how or where it is used, so it survives value changes. (S1: foundations/design-tokens/overview)
- Dot-separated parts run general to specific: system name (`md`), class (`ref`, `sys`, `comp`), then purpose. Multi-word parts may be hyphenated. (S1: foundations/design-tokens/overview)
- Examples:
  - `md.ref.palette.secondary90`; `md.sys.color.secondary-container`; `md.comp.fab.primary.container.color` (S1: foundations/design-tokens/overview, foundations/glossary)
  - The glossary also shows `md.ref.palette.secondary200`, which does not fit the 0–100 tone scale in section 6; do not copy that form.
  - `md.sys.typescale.display-large`; `md.sys.typescale.emphasized.display-large` (S1: styles/typography/type-scale-tokens)
  - `md.sys.motion.spring.fast.spatial` (S1: styles/motion/overview/how-it-works)
  - `md.sys.measurement.space100` = 8dp. New steps are named by multiplier (`space225` = 18dp). (S1: styles/spacing/tokens, styles/spacing/applying-spacing)
- A **role** is the short nickname of a system token, such as "On surface" (also called a slot). (S1: foundations/glossary)
- Component spacing names now use padding, margin or gap plus a position (horizontal, vertical, top, bottom, leading, trailing). The older names called all of these "space". Leading and trailing swap sides in right-to-left layouts. (S1: styles/spacing/tokens, styles/spacing/overview)

## 2. Classes and layers (S1: foundations/design-tokens/overview)
| Class | Holds | Varies by context? |
|---|---|---|
| Reference (`ref`) | All available options, usually static values | No |
| System (`sys`) | Roles and decisions for a theme or context; where theming happens | Yes |
| Component (`comp`) | Properties of component parts (container, label, icon, states). Marked "in development" | Contextual behaviour of this class is not specifically described |

- The layers let a change apply everywhere or to one component.
- Not every component style choice can be a token. Use one when a choice applies to several components that serve a like purpose.
- Component token tables group by state (enabled, hover, disabled and so on), then by part. Columns: name, token ID, description, value per context.
- Tokens suit new or changing products and multi-product or multi-platform systems. They help less for a stable hard-coded app, or a product with no design system.

## 3. Reference rules
- Reference tokens point to static values, or to other reference tokens. (S1: foundations/design-tokens/overview)
- System tokens should, wherever possible, point to reference tokens, not static values. (same page)
- Component tokens should, wherever possible, point to a system or reference token, with no hard-coded values. (same page)
- Colour is stricter when applying it to elements: use roles, never raw values or tonal-palette values, which break theme and contrast switching. If no role fits, adjust or add colours (section 8). (S1: styles/color/advanced/apply-colors)
- Custom components map to the same colour roles. (S1: styles/color/roles)
- Spacing: most component attributes map (or will; work is ongoing) to system spacing tokens. Products can remap them or add system tokens, including one for a repeated adaptive pattern. The spacing page says these system tokens are used only on Jetpack Compose. (S1: styles/spacing/applying-spacing, styles/spacing/tokens)
- Shape: restyle a component by remapping it to another step on the shape scale; this affects only that component. Inner-corner component tokens always map to individual corner tokens. (S1: styles/shape/corner-radius-scale)

## 4. Contexts and theming
- A context is a condition that gives a token a non-default value, which overrides the default. Examples: dark theme, device form factor, dense layout, right-to-left. (S1: foundations/design-tokens/overview)
- A system token can point to a different reference token per context; its name does not change. (same page)
- Light and dark use the same colour roles. (S1: styles/color/system/how-the-system-works)
- Colour has three contrast levels, standard (default), medium and high, applied in both light and dark and tokenized. (S1: styles/color/system/how-the-system-works, styles/color/system/overview)
- Spacing can map to different system tokens per device type, or change vertical padding per density setting. (S1: styles/spacing/applying-spacing)
- Line height has a language-height context (small, medium, large, extra large); medium is the recommended development default. (S1: styles/typography/type-scale-tokens)
- Spring motion token values differ between wearable, phone and tablet; relative speeds stay ordered. (S1: styles/motion/overview/how-it-works)
- Not all variation is described as a context:
  - Emphasized type is a separate token set, marked in the name and swapped per element. (S1: styles/typography/type-scale-tokens)
  - The motion scheme (standard or expressive) is chosen once at product level and is deliberately left out of token names. (S1: styles/motion/overview/how-it-works)
- Colour schemes: **static** (baseline, or hand-built brand) or **dynamic** (generated from a wallpaper or in-app content). Role mappings stay the same across dynamic schemes. (S1: styles/color/choosing-a-scheme, styles/color/static/custom-brand)
- An app using dynamic colour implements a custom theme that user schemes map onto; it is also the fallback. (S1: foundations/customization)
- One app can combine schemes, such as content-based colour in a contained area. Limit a screen to two source types and do not replace semantic colours. (S1: styles/color/advanced/apply-colors)

## 5. Colour roles and pairings (S1: styles/color/roles unless noted)
- Roles are semantic, tokenized links between UI elements and colours. Counts of standard roles differ: "26" (S1: styles/color/system/how-the-system-works) and "26+" (S1: styles/color/system/overview).

**Name words:** *surface* = backgrounds and large quiet areas; *container* = fill for foreground elements, not for text or icons; *on* = text or icons placed on the paired colour; *variant* = lower-emphasis alternative.

| Group | Roles | Use |
|---|---|---|
| Primary | primary, on primary, primary container, on primary container | Most prominent actions and active states |
| Secondary | same four-part pattern | Less prominent elements, such as filter chips |
| Tertiary | same pattern | Contrasting accent, optional, for smaller emphasis |
| Error | same pattern | Error states; does not follow the dynamic source, but adapts to light and dark |
| Surface | surface; on surface, on surface variant (for any surface or surface container) | Backgrounds and their content |
| Surface containers | lowest, low, (default), high, highest | Emphasis levels, nesting, hierarchy; not tied to elevation (S1: styles/color/system/overview) |
| Inverse | inverse surface, inverse on surface, inverse primary | Elements contrasting with the surrounding UI, such as a snackbar |
| Outline | outline, outline variant | See below |

- Use only the intended pairs and layering orders. Other combinations can become illegible when contrast or dynamic settings change.
- **Outline:** important boundaries, such as a text field. **Outline variant:** dividers and multi-element containers such as cards. Do not use it alone to define a target's edge; it is allowed on chips or buttons whose text or icons give 4.5:1.
- Keep a layout region's role (especially surfaces) the same across breakpoints. Larger window sizes may add other surface containers, applied consistently.
- **Add-ons**, which most products do not need:
  - *Fixed* and *fixed dim* accents keep the same tone in light and dark. *On fixed* and *on fixed variant* are their normal and lower-emphasis content colours. Because fixed fills do not change with the theme, they cannot be relied on for contrast; use the regular accent roles where it matters.
  - *Surface dim* and *surface bright* stay relatively dimmest or brightest in both themes, whereas default surface flips from light to dark.
- Do not confuse **static** (does not change with the dynamic source) with **fixed** (does not change between light and dark).
- **States:** a translucent state layer in the content colour (usually the on colour), one at a time: hover 8%, focus 10%, press 10%, drag 16%. For icon buttons, disabled uses different base colours. (S1: foundations/interaction/states/state-layers, components/icon-buttons/specs)

## 6. Tonal palettes and matching visual weight
- Pipeline: one source colour → five key colours (primary, secondary, tertiary, neutral, neutral variant) by changing hue and chroma → a tonal palette per key colour by changing tone and chroma → tones assigned to roles for light and dark. (S1: styles/color/system/how-the-system-works)
- Palettes run from tone 0 (black) to 100 (white): steps of 10 plus 95, 98 and 99; some have more. (same page)
- Example: primary role = primary40; on primary = primary100. Accent roles draw from their own palette, surfaces from neutral. (same page)
- **HCT** = hue (0–360), chroma (0 is grey; tops out around 120 in HCT) and tone (lightness). (same page)
  - Hue and chroma can be changed without affecting tone, unlike HSL or RGB.
  - Colours of equal perceived brightness share a tone; HSL lightness does not track this. HSL and HCT values are not interchangeable.
  - Maximum chroma depends on hue and tone, so chroma may shift along a palette. Some combinations, such as a very vivid light blue or red, are not achievable.
- Conventional relationships: primary and tertiary are most prominent, with tertiary a complementary hue. Secondary, neutral variant and neutral share primary's hue, with progressively less chroma in that order. (S1: styles/color/advanced/adjust-existing-colors)
- **Colour fidelity** ("match color") adjusts role tones to sit closer to the input colour without harming contrast. Theme Builder enables it by default for custom baseline schemes and static colours. (same page)
- Content-based schemes also adjust tones to resemble the source image. (S1: styles/color/system/how-the-system-works)
- The Material Color Utilities (MCU) libraries run the algorithms. (same page)

### Our inference (not in the source)
- To match visual weight between two hues, matching HCT tone is the supported lever. It matches perceived lightness, not colourfulness; the pages give no rule for equalising chroma or perceived prominence.
- Giving parallel roles the same tone number in each accent palette is a likely pattern, but these captures only state the primary examples above.

## 7. Contrast
- Ratios run from 1:1 to 21:1, based on relative luminance. W3C recommendations as the page reports them: large text (14pt bold or 18pt regular and up) and graphics at least 3:1; small text at least 4.5:1. Disabled states are exempt. (S1: foundations/designing/color-contrast)
- Non-text elements such as some button containers need 3:1 against the background, particularly in clusters. Standalone prominent elements such as a FAB do not. (same page)
- Tone difference drives contrast: further apart means more. Examples only: tones 50 and 98 give 3:1; 30 and 98 give 7:1. (S1: styles/color/system/how-the-system-works)
- Levels: standard deliberately mixes high and low contrast for hierarchy; medium sets a 3:1 minimum; high uses 7:1 on essential elements (a card's content, not its container). (same page)
- Custom components get level support by using suitable roles, such as primary container with on primary container. (same page)
- **Pair guarantees differ between pages:**
  - Roles page: the built-in colour pairs give at least 3:1. (S1: styles/color/roles)
  - Apply-colors page: "on" roles have sufficient contrast with their matching colour; other pairs may miss 4.5:1 (small text) or 3:1 (large). (S1: styles/color/advanced/apply-colors)
  - When remapping under dynamic colour, test across light, dark and several source hues. (S1: styles/color/advanced/apply-colors)

### Our inference (not in the source)
- Given the differing pair guarantees, do not treat "is a role pair" as proof of 4.5:1; measure.

## 8. Adding custom colours
Order of preference: custom roles only if other Material colour options cannot produce the result. (S1: styles/color/advanced/define-new-colors)

- **Own baseline scheme:** input primary, secondary, tertiary, neutral and neutral variant; the Theme Builder derives the standard roles. Put each input in the matching slot. (S1: styles/color/advanced/adjust-existing-colors) The brand-scheme steps can start from primary alone, then optionally set the others, including error. (S1: styles/color/static/custom-brand)
- A brand colour can be added as a single-use colour or a full tonal palette. (S1: foundations/customization)
- **Own dynamic scheme:** supply hue and chroma values for each of the five groups. (S1: styles/color/advanced/adjust-existing-colors)
- **Static colour** (formerly "custom color"), for brand or meaning such as success: one input yields four roles, in the pattern success, on success, success container, on success container. Error is already provided. (S1: styles/color/advanced/define-new-colors)
- **Harmonize** (optional): shifts a static colour's hue towards primary, by a limited amount so its meaning survives. Check against several schemes. Do not harmonize colours that must not change, such as brand or real-world signage colours. (S1: styles/color/advanced/adjust-existing-colors, styles/color/advanced/define-new-colors)
- **Custom role** must specify (S1: styles/color/advanced/define-new-colors):
  1. a source palette (primary, secondary, tertiary, neutral, neutralVariant or error) and reference tone, for both light and dark;
  2. its pairings, including any tone difference to be preserved;
  3. a contrast check of foreground against background.
  - Example: a "primary graphic" role defaulting to primary tone 50, checked at 3:1 against primary container.

## 9. What can be inferred from hex values only
What S1 supports:
- One source colour (a hex can be entered in Theme Builder) generates a full scheme. (S1: styles/color/static/custom-brand, foundations/customization)
- Output may differ from the input; fidelity affects how closely it matches. (S1: styles/color/advanced/adjust-existing-colors)
- Replacing hex values with roles is done by matching each element's **use** to the closest role. (S1: styles/color/static/baseline, styles/color/dynamic/user-generated-source)
- A token's value does not give its purpose: names encode how or where it is used. (S1: foundations/design-tokens/overview)

### Our inference (not in the source)
S1 describes no method for recovering a system from existing hex values. Generating a scheme from one hex creates a new scheme; it does not reveal the original system's intent. Possible approach:
| Item | From hex alone | Confidence / what is needed |
|---|---|---|
| List of fixed options (reference layer) | Distinct values, exact duplicates merged | High as an inventory; names are ours |
| Colour families and ramps | Convert to HCT (for example with a library such as MCU); group by hue, order by tone | Suggestion only; equal values or hues do not prove intent |
| Contrast between two values | Calculate the W3C ratio | Reliable maths; does not show they are used together |
| Candidate pairs | Pairs passing 3:1 or 4.5:1 | Many false positives; needs usage |
| Primary, secondary, tertiary, neutral slots | Compare hue and chroma with the section 6 relationships | Weak; that is Material's convention, not the source system's |
| Semantic roles, component tokens, states | Not recoverable | Needs usage: code, components, screens |
| Dark and contrast variants | Not recoverable | Needs those values; anything generated is new design, labelled "suggested" |

## 10. What these captures do not cover
- Interactive token modules were not captured: no complete role-to-tone table and almost no token values.
- How multiple contexts combine, or which wins.
- Context syntax in code or files; the DSP file format's structure.
- Algorithm internals (key-colour derivation, dark and contrast-level tone choice, harmonize limits, fidelity adjustments).
- A general tone-difference-to-contrast rule, or focus-indicator contrast.
- Versioning, deprecation process, aliasing depth, circular or skipped-layer rules (component → reference is allowed; other cases are not discussed). S4 covers chained and circular references in the file format (see [token-format.md](token-format.md)), not S1's layer-skipping rules.
- A reference-token naming scheme beyond colour examples.
- Auditing or reverse-engineering an existing system.

## 11. How this bears on the harness
- **Extract tokens, layers:** fixed options → roles → component use is one well-documented model. Map to it only when inferring; never rename an imported system's layers.
- **Possible findings** (relative to S1; report as findings only where the system has comparable concepts):
  - raw values in component or system tokens (section 3);
  - elements using palette tones or raw colour instead of a role;
  - fills with no content colour, or content colours used on unintended fills;
  - text pairs below 4.5:1 (small) or 3:1 (large); clustered controls below 3:1 against the background (standalone elements and disabled states exempt);
  - fixed-style accents where contrast matters;
  - a decorative-border colour used as the only target boundary.
- **Inferred and suggested values:** keep apart. Our inference in section 9 is that roles need usage evidence; generated palettes, dark themes or missing pair colours are suggestions.
- **Contexts:** do not assume every variant is a context; S1 also uses separate token sets and a product-level scheme choice (section 4).
- **Open point (breakpoints):** S1 lists device form factor as a context, like dark theme, and lets spacing and motion differ by device. Colour role mappings per layout region should stay the same across breakpoints, with only extra surface containers at larger sizes. It does not say how contexts combine.
- **Decided for this harness (Adam, 2026-11-29), over the sources above:** Screen sizes are not themes. Keep values per screen size as separate sets. Only keep them as themes where an imported source itself defines them so.

## 12. Cross-link: DTCG categories and M3 layers
S4 = DTCG modules 2025.10; details in [token-format.md](token-format.md). Its three categories sit in the non-normative colour naming section (S4: color §7), so they describe colour naming and are not layers the file format enforces. The matches below are **our inference**.

| DTCG (S4) | Closest M3 class (S1, section 2) | Where they differ |
|---|---|---|
| Base: lowest-level tokens | Reference (`ref`): available options | Close match |
| Alias: examples are intent names pointing at other tokens | System (`sys`): roles and decisions | "Alias" is also the name of the pointing mechanism, usable in any category (S4: format §7). M3 `sys` is defined by role, and is where theming happens |
| Component: decisions for one component, commonly pointing to alias tokens | Component (`comp`) | M3 allows system or reference targets (section 3); a DTCG example also points straight at a palette token. M3 marks `comp` "in development" |

- **Wording trap:** in DTCG, "reference" means an alias, a pointer (S4: format §7). In M3, the "reference" class holds the raw options, closest to DTCG "base".
- **Layer in the name:** M3 names carry the class (`md.comp.…`, section 1). DTCG examples often start with the type or category (`color.…`), and groups must not be relied on for meaning (S4: format §3.7, §9.2), so a layer cannot be assumed from a group name.
- **Context:** M3 lets a system token change target by context under one name (section 4). DTCG handles this outside token names, with resolver modifiers (S4: resolver §4.1.5, §6).
- **Rules:** the DTCG section states recommendations for naming, not M3-style rules on which layer may point to which.
