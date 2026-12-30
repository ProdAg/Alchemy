# Token file format (DTCG 2025.10)

**State:** first draft, from three modules captured on 2026-11-28. A script checked for long copied word runs; the claims have not had a second review.

S4 = Design Tokens Community Group (DTCG) Format, Color and Resolver modules, version 2025.10 (`raw/design-system-knowledge/dtcg/`, git-ignored). Cited as module plus section. Anything under "Our inference" is not in the source. All examples here are made up.

**Sections:** 1 Status · 2 File, tokens, names · 3 Groups · 4 References · 5 Types · 6 Colour · 7 Colour naming · 8 Resolver · 9 Gaps · 10 Source defects · 11 Harness

## 1. Status
(S4: the front matter of all three modules)
- Headed "Final Community Group Report", 28 October 2025. **Not a W3C Standard and not on the Standards Track.**
- The status text also says the DTCG published it as a Candidate Recommendation, as the W3C process defines the term; that it is not a W3C Recommendation; that it is stable and intended for implementation; and that changes will come in later versions.
- Licence: W3C Community Final Specification Agreement (FSA); contributions fall under the Community Contributor License Agreement (CLA).
- Examples, notes, diagrams and sections marked non-normative do not bind. Examples sometimes break the rules (section 10), so follow the rule text. (S4: format §1, color §1, resolver §8)

## 2. File, tokens and names
- JSON. Media type `application/design-tokens+json` is preferred; tools that open token files must also accept it and `application/json`. Recommended extensions: `.tokens`, `.tokens.json`. (S4: format §4)
- An object with `$value` is a token; its key is its name. Name and value are required, and a type must be determinable. (S4: format §5.1, §5.2.2)
- Names are case-sensitive. Tools may warn about names differing only by case. (S4: format §5.1)
- Token and group names must not start with `$` or contain `{`, `}` or `.`. The reserved `$root` is the defined `$` name for a token (section 3). (S4: format §5.1.1, §6.2)

| Property | Rule (S4: format §5.2) |
|---|---|
| `$type` | Case-sensitive string naming a defined type. Order: own `$type`; for an alias, the target's resolved type; else the closest parent group's `$type`; else the token is invalid. Never guessed from the value. A value that does not fit the type makes the token invalid (§8) |
| `$description` | Optional plain string |
| `$extensions` | Optional object keyed by vendor (reverse domain recommended), any JSON inside. Tools **must preserve** data they do not understand. Should hold only metadata not needed to understand the value |
| `$deprecated` | `true`, `false` (overrides a group default) or a string giving the reason |

Section 6.7.3 of the format module lists type precedence as token, resolved (extended) group, then parent groups, and does not mention the alias step.

## 3. Groups
- An object without `$value` is a group. An object with both `$value` and child tokens or groups is an error. Empty groups are allowed. (S4: format §6.1, §6.5)
- Group properties: `$description`, `$type` (default for descendants), `$extends`, `$deprecated` (covers children unless overridden), `$extensions`. (S4: format §6.3)
- Groups carry no meaning: tools should not (§3.7, §6), and in one place must not (§9.2), infer type or purpose from them. A group cannot be referenced as a token. (S4: format §9.2)
- **Root token:** `$root` gives a group its own base value beside its variants. The path keeps it: `{color.accent.$root}`; `{color.accent}` is not a token reference. (S4: format §6.2, §6.7.2)
- **Extension:** `"$extends": "{button}"` on a group inherits another group's tokens and properties. (S4: format §6.4)
  - Deep merge: new paths are added; a local token at an inherited path replaces that token **whole**.
  - The target must be a group. Missing targets and cycles are errors.
  - Defined as equivalent to JSON Schema 2020-12 `$ref`, including its constraint checks.
- Processing order within groups: local tokens, root tokens, inherited tokens not overridden, then nested groups. This is not the resolver's `resolutionOrder`. (S4: format §6.7.1)

## 4. References
"Alias" and "reference" mean the same thing here. (S4: format §7)

| | Curly brace | JSON Pointer |
|---|---|---|
| Written | `"$value": "{color.blue}"` | `"$ref": "#/color/blue/$value"` |
| Reaches | Whole tokens only | Any place in the document, including part of a value |
| `$value` | Implied | Written in the path |

(S4: format §7.1)
- Tools must support both. Pointers follow RFC 6901: `~` is written `~0`, `/` is `~1`, and numbers index arrays. (S4: format §7.1.2, §7.4, §7.5.1)
- **Property-level references** need `$ref`. They can stand in for one part, such as `{ "$ref": "#/color/blue/$value/components/0" }` inside another colour, or a dimension's `value` or `unit`. (S4: format §7.3)
- Chains are followed to an explicit value. References should be kept, not flattened (should in §7.2, must in §7.5.1). (S4: format §7.2)
- **Cycles** are forbidden in aliases, `$extends` and `$ref`. Tools must report them; every token in a cyclic chain has no known value. (S4: format §6.7.4, §7.2.3)
- Other required errors: bad syntax, missing target, curly brace aimed at a non-token, type mismatch. (S4: format §7.4.5, §7.5.3)

## 5. Types
(S4: format §8, §9)

| `$type` | `$value` shape |
|---|---|
| `color` | **Object**, section 6 |
| `dimension` | **Object** `{"value": 8, "unit": "px"}`; unit `px` or `rem` only, required even for 0 |
| `duration` | **Object** `{"value": 200, "unit": "ms"}`; unit `ms` or `s` |
| `fontFamily` | String, or array of strings in preference order |
| `fontWeight` | Number 1–1000, or a listed case-sensitive keyword from `thin` (100) to `ultra-black` (950), such as `regular` (400) or `bold` (700) |
| `cubicBezier` | `[x1, y1, x2, y2]`; x within 0–1, y any number |
| `number` | JSON number |
| **Composite:** `strokeStyle` | A CSS line-style keyword (`solid`, `dashed`, `dotted`, `double`, `groove`, `ridge`, `outset`, `inset`) **or** `{dashArray: [dimensions], lineCap: "round" \| "butt" \| "square"}` |
| `border` | `{color, width (dimension), style (strokeStyle)}` |
| `transition` | `{duration, delay (duration), timingFunction (cubicBezier)}` |
| `shadow` | One object or an array: `{color, offsetX, offsetY, blur, spread, inset?}`; the middle four are dimensions, `inset` defaults to false |
| `gradient` | Array of `{color, position (number)}`; positions outside 0–1 are clamped; end colours extend to the ends |
| `typography` | `{fontFamily, fontSize (dimension), fontWeight, letterSpacing (dimension), lineHeight (number, a multiplier of size)}` |

- `px` is an idealised pixel (dp on Android, pt on iOS). `rem` is relative to the system default font size; platforms without it may need a lossy conversion, usually assuming 16px. (S4: format §8.2.1)
- Each part of a composite takes a literal value or points to a token of the matching type. Composites are tokens, so they can be aliased; adding unknown sub-values makes them invalid. (S4: format §9, §9.2)
- Arrays (such as layered shadows) may mix explicit items and references. The rules say references are never flattened and shadow and gradient references resolve to one object; for gradients this is unclear (section 10). (S4: format §9.1, §9.6, §9.7)
- Tools lacking a stroke style should fall back to the closest one they support. (S4: format §9.3.3)

## 6. Colour values
(S4: color §4)
- `$value` is an object, **not a hex string**: `{"colorSpace": "srgb", "components": [1, 0.6, 0], "alpha": 0.5, "hex": "#ff9900"}`.
  - `colorSpace` and `components` are required. Each component is a number or `"none"` (missing or not applicable, which can mix differently from 0). (§4.1, §4.1.1)
  - `alpha`: optional, 0–1, default 1.
  - `hex`: optional **fallback** only, in 6-digit CSS form, so it cannot clash with `alpha`.

| `colorSpace` (§4.2) | Components and ranges |
|---|---|
| `srgb`, `srgb-linear`, `display-p3`, `a98-rgb`, `prophoto-rgb`, `rec2020` | R, G, B: 0–1 |
| `xyz-d65`, `xyz-d50` | X, Y, Z: 0–1 |
| `hsl` / `hwb` | Hue [0, 360); saturation and lightness, or whiteness and blackness, 0–100 |
| `lab` / `lch` | Lightness 0–100; then a, b (unbounded), or chroma (0 upwards) and hue [0, 360) |
| `oklab` / `oklch` | Lightness 0–1; then a, b (unbounded), or chroma (0 upwards) and hue [0, 360) |

- Hue 360 itself is excluded. More spaces may be added later. (S4: color §4.2, §4.3)
- Concepts follow CSS Color 4, which the module describes as a draft that can change. (S4: color §2.1)
- Gamut mapping and interpolation are left to tools (non-normative); converted output should be checked. (S4: color §5, §6)

## 7. Colour token naming (non-normative)
(S4: color §7)
- Three categories: **base** (lowest level), **alias** (the examples point at other tokens), **component** (decisions for one component).
- Base naming: descriptive (`grass`; friendly, but order and pairing are unclear and it may not travel across languages) or numerical: ordered (100–900, leaving gaps for later steps), bounded (number reflects a value such as lightness) or tool-generated.
- Alias: put category and property early (`color.background.…`); avoid abbreviations. Grouping by concept is also shown.
- Component: the text says names start with the component, sit near its code and commonly point to alias tokens. Its examples start with `color.` and then the component, and one points straight at a palette token.

## 8. Resolver: contexts such as themes
A separate JSON document (`.resolver.json` recommended, served as `application/json`). (S4: resolver §3)

| Root property | Meaning (S4: resolver §4.1) |
|---|---|
| `version` | Required, `"2025.10"` |
| `resolutionOrder` | Required array of sets and modifiers: references or inline |
| `sets` | Named token collections; `sources` is an array of inline tokens and/or `$ref` objects, later wins |
| `modifiers` | Named choices: `contexts` maps each name to an array of sources; optional `default` naming one of them |
| `name`, `description`, `$schema` | Optional |

```json
{ "version": "2025.10",
  "sets": { "base": { "sources": [{ "$ref": "base.tokens.json" }] } },
  "modifiers": { "theme": { "default": "light", "contexts": {
    "light": [], "dark": [{ "$ref": "dark.tokens.json" }] } } },
  "resolutionOrder": [{ "$ref": "#/sets/base" }, { "$ref": "#/modifiers/theme" }] }
```
- A modifier needs at least one context (error at none), should have two or more (tools should error at one), and a context's array may be empty. (§4.1.5.1, §4.1.6)
- A context may reference a set, never a modifier. Only `resolutionOrder` may reference a modifier; nothing may point into `resolutionOrder`. (§4.2.1)
- Inline items need `type` (`set` or `modifier`) and a `name` unique within the array. (§4.1.6.1)
- **Inputs** are chosen outside the document: an object of modifier name to context, string values only; case-insensitivity is recommended. A modifier without a default must be supplied; unknown names or values are errors. (§5, §6.1)
- **Order:** validate input; merge items in `resolutionOrder`, taking only each modifier's selected context, with the last occurrence winning; **only then resolve aliases** (they must be type-correct and non-circular). (§6)
- Combinations equal the product of the context counts (§4.1.5.4). Modifiers need not be orthogonal (touching separate tokens), but it is advised; where they overlap, array order decides. (§2.1)
- Tools must support same-document references; files and URLs are optional. Reference cycles are forbidden. Keys beside `$ref` override the target **shallowly**, unlike `$extends`. (§4.2)
- Sets and modifiers may carry `$extensions`; token properties must survive resolution. (§4.3, §8)

### Our inference (not in the source)
Because aliases resolve after merging, an alias defined in a base set will follow a target that a later theme overrides.

## 9. What the captures do not define
Checked against the type lists, reference rules and a text search of all three captures.
- **Formulas:** no arithmetic or expression syntax, so no "base × 2" and no colour lighten or mix operation. A property `$ref` copies a part; it computes nothing. (S4: format §7.3)
- **Breakpoints:** no breakpoint type and no media or viewport conditions. A width fits `dimension`, with nothing to mark it as a breakpoint. The resolver lists mobile, tablet and desktop sizing as an example context (§1) and shows a `size` modifier (§4.1.5.1, example), but contexts are named strings; nothing says when one applies. (S4: resolver §5)
- **Motion:** no spring or physics type; only `duration`, `cubicBezier` and `transition`. A transition does not say what changes or its end states (open issue 103). (S4: format §8, §9.5)
- **Gradient kind** (linear, radial and so on): open issue 101. (S4: format §9.7)
- **Other units and types:** dimensions take no `%` or `em`. No string or boolean type is defined. Font style, percentage or ratio, and file are only listed as likely later types (non-normative). (S4: format §8.2, §8.8)

## 10. Defects seen in the captures
Do not use the source examples as test fixtures without checking them.
- **Format, value shapes:** examples use the string `"100px"` (§6.4.3), unit `%` (§6.9.2), an undefined `string` type (§6.3), and a nested `$type`/`$value` colour inside a shadow (§3.9). A typography example omits `letterSpacing` (§7.3.3).
- **Format, pointers:** §6.6 says support is optional ("may"; §6.7.4 "if supported"), while §6.6.2, §7.1.2 and §7.5.1 require it. §6.6.2 and the §7.4.6 table also omit `/$value`; we follow §7.1.2 and §7.4.2.
- **Colour:** the HSL and HWB examples give hue 330 with fallback `#ff00ff`; by standard conversion that hex is hue 300. (§4.2.3, §4.2.4)
- **Array references:** §9.1 says a reference in an array never resolves to an array, yet also treats a referenced array as one element. A §9.7 example references gradient tokens, whose values are arrays, inside a gradient array. How they combine is unresolved.
- **Resolver:** some examples write `context` for `contexts` (§5, §6.4); no example includes the required `version` as a root property; a light context loads a dark high-contrast file (§4.1.5.1), while the §4.1.6 results table lists a light one; the capture of §4.1.6.2 stops mid-sentence. Missing input: §5 says tools should error, §6.1 requires a value for each modifier without a default.

## 11. How this bears on the harness (our inference)
- Importing hex or `"8px"` strings means converting to objects. Keep the source's own values and units; anything the types cannot hold (`%`, `em`, springs, formulas) needs a stated approach, not silent conversion.
- Formulas or springs could be kept in `$extensions` beside a computed value where a type allows one, but other tools may ignore them, and the source says not to rely on extensions to understand a value.
- A round trip must keep unknown `$extensions` and should keep references.
