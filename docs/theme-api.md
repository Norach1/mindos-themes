# Theme API

A MindOs theme is a folder with a `manifest.json` and a `theme.css`. MindOs adds the CSS to every app window (the main window and the desktop widgets), after its own styles. This page describes the part of MindOs's styling that themes can rely on between versions. For a step-by-step guide, see the [theme author guide](author-guide.md).

## Package

```
my-theme/
  manifest.json    required
  theme.css        required, UTF-8, at most 4 MB
  screenshot.png   optional, PNG, at most 2 MB, shown in Settings › Themes
```

These file names are fixed: a manifest cannot point to other files. The folder name must equal the theme's `id`.

```json
{
  "id": "nord-night",
  "name": "Nord Night",
  "version": "1.0.0",
  "author": "Your Name",
  "minAppVersion": "0.3.0",
  "authorUrl": "https://example.com",
  "description": "Cold blues for long nights.",
  "modes": ["dark", "light"]
}
```

| Field | Required | Rule |
|---|---|---|
| `id` | yes | 2–64 lowercase letters, digits and single hyphens. It is also the folder name. |
| `name` | yes | One line, at most 100 characters. |
| `version` | yes | Semantic version. Community releases must use plain `MAJOR.MINOR.PATCH`, which is also the release tag (no `v`). |
| `author` | yes | One line, at most 100 characters. |
| `minAppVersion` | no | The oldest MindOs version the theme works with. |
| `authorUrl` | no | An `https` address. Anything else is ignored, with a warning. |
| `description` | no | Plain text, at most 500 characters. Community themes need one. |
| `modes` | no | `["dark"]`, `["light"]` or both (the default). Which color schemes the theme styles. |

Other fields are ignored. Names and descriptions are shown as plain text: no HTML, no Markdown.

## What CSS can and cannot do

MindOs adds the theme as text in a `<style>` element. The window's Content-Security-Policy is `default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:`, plus rules for scripts, media and frames that CSS can't use. In practice:

- **No network.** A `url()` or `@import` that points to the internet is refused. A theme can't load remote files, can't tell anyone it was displayed, and can't send anything anywhere. To use a custom font or a background image, embed it as a `data:` URI.
- **Local files aren't what the policy is about.** `'self'` covers MindOs's own files. The installed app is loaded from disk, so `'self'` may also cover other image and font files on the computer. Such a file could only be displayed, never sent anywhere. Still, don't count on the policy to block it, and don't reference local paths in a theme.
- **No code.** CSS can't run scripts. MindOs inserts the theme as text (`textContent`), so nothing in it is ever parsed as HTML.
- **Out of a theme's reach:**
  - the native system dialogs MindOs uses for decisions that matter (installing or removing a theme or plugin, trusting a vault, allowing a plugin);
  - the theme-reset shortcut;
  - plugin widgets, which are separate documents.
- **Everything else is in reach.** Every panel, menu, banner, in-app modal, warning and status indicator inside the window is ordinary page content. A theme can restyle, hide, move or relabel any of it: `content:` can add text, `display: none` can remove a control, and colors can make one state look like another. The policy doesn't prevent this. Only human review, and the user's choice of what to install, guard against it.

A theme that passes every automated check is well-formed. That doesn't make it trustworthy.

If a theme makes the app unusable, the user can press **Ctrl+Alt+Shift+T** (⌘⌥⇧T on macOS, also in the View menu there) in any MindOs window to go back to the default look. The main process handles the shortcut, so CSS can't hide or block it. Starting MindOs with `--safe-mode` skips the theme for that session. If the window crashes while a theme is applied, MindOs turns the theme off by itself.

## Layering

From lowest to highest priority:

1. MindOs's built-in styles, including the Appearance settings (light/dark, style preset, accent mood, density, corners, font).
2. **The active theme's `theme.css`**, added after the built-in styles.
3. Style Studio changes the user made (custom accent, per-element colors and sizes). These are inline styles, so a theme never overrides them.

The Style Studio background tint is mixed into the surfaces derived from your `--base-*` colors. While a tint is on, MindOs also darkens `--muted-text` and `--editor-muted` in light mode to keep text readable.

Because the theme comes after the built-in styles, a rule with the **same specificity** as a built-in rule wins. The built-in light/dark and accent rules use selectors like `:root[data-theme='light']` and `:root[data-accent-mood='blue']`, which weigh as much as two classes. Write your variables with a selector of at least that weight:

```css
:root[data-scheme='dark'] {
  color-scheme: dark;
  --base-canvas: #2e3440;
  --base-panel: #2b303b;
  --app-text: #eceff4;
  --app-accent: #88c0d0;
}

:root[data-scheme='light'] {
  color-scheme: light;
  --base-canvas: #eceff4;
  --app-text: #2e3440;
}
```

A plain `:root { … }` loses to the built-in light theme and accent-mood rules.

Your accent replaces the user's accent mood while the theme is active. A custom accent chosen in Style Studio still wins.

**Style presets.** The `glassy` preset derives `--panel`, `--panel-soft` and `--panel-strong` from your `--surface` and `--canvas`, so it follows your colors. The `terminal` preset sets code colors with the same weight as your rules, so yours win. To style a preset specifically, add the attribute: `:root[data-scheme='dark'][data-style-preset='terminal'] { … }`.

## Attributes on `<html>`

| Attribute | Values | Use |
|---|---|---|
| `data-scheme` | `dark`, `light` | **The scheme actually shown.** It already resolves "follow system". Prefer it over `data-theme`. |
| `data-theme` | `dark`, `light`, `system` | The user's setting. |
| `data-style-preset` | `clean`, `glassy`, `terminal`, `bold` | Built-in preset. |
| `data-accent-mood` | `blue`, `green`, `amber`, `neutral` | Built-in accent. |
| `data-density` | `compact`, `balanced`, `spacious` | Spacing. |
| `data-radius` | `sharp`, `soft`, `round` | Corner roundness. |
| `data-font` | `system`, `inter`, `serif`, `mono` | Font setting. |
| `data-community-theme` | the theme id | Set while a theme is active. |

## Stable variables

These variables are the contract. Other variables and all class names may change in any release.

**Surfaces.** Set the `--base-*` variables. MindOs derives the public surface variables from them, so the user's background tint (Style Studio) keeps working on top of your theme.

| Set this | Read this | Where |
|---|---|---|
| `--base-canvas` | `--canvas` | App background |
| `--base-surface` | `--surface` | Raised surfaces |
| `--base-panel` | `--panel` | Sidebars, panels |
| `--base-panel-soft` | `--panel-soft` | Hover and secondary fills |
| `--base-panel-strong` | `--panel-strong` | Selected and emphasized fills |
| `--base-editor` | `--editor` | Note editor background |

**Text, borders and accent:** `--app-text`, `--muted-text`, `--app-border`, `--app-accent`, `--hairline`, `--row-hover`, `--row-active`, `--row-active-text`, `--highlight-surface`, `--focus-ring`.

**Text on the accent:** `--on-accent` is the text color on buttons filled with `--app-accent`. MindOs works it out from the accent (dark text on a light accent, white on a dark one), so set it only if you want something else.

**Status:** `--danger`, `--success`, `--warning`. They are used as text, so keep them readable on your surfaces.

**Depth:** `--shadow-1`, `--shadow-2`, `--shadow-3` (small to large), `--shadow-overlay` (dialogs) and `--backdrop` (the layer behind dialogs).

**Editor:** `--editor-text`, `--editor-muted`, `--editor-code`, `--editor-code-border`, `--editor-max-width`.

**Code highlighting:** `--code-header`, `--code-gutter`, `--code-kw`, `--code-str`, `--code-num`, `--code-comment`, `--code-fn`, `--code-type`, `--code-attr`, `--code-punc`, `--code-var`, `--code-meta`.

**Shape and type:** `--ui-font-size`, `--radius-scale` (multiplies every corner radius), `--radius-panel`, `--radius-control`, `--motion-fast`, `--motion-medium`.

**Calendar:** `--event-chip-bg`, `--event-chip-bg-hover`, `--today-tint`, `--now-indicator`.

**Soft note colors:** `--soft-rose`, `--soft-peach`, `--soft-butter`, `--soft-sage`, `--soft-mint`, `--soft-sky`, `--soft-lavender`, `--soft-sand`.

Set the `color-scheme` property to match your theme, so scrollbars and form controls follow it.

## Developing a theme

Put the folder in the themes folder (**Settings › Themes › Open folder**) and choose the theme. MindOs reloads `theme.css` when you save it.
