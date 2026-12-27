# Theme author guide

This guide takes you from nothing to a theme that MindOs users can find in **Settings › Themes › Browse** and install with one click. You don't need to know anything about MindOs's code. You need a text editor, MindOs, Git, a GitHub account, and Node.js 18 or later to run the checks.

Reference pages:

- [Theme API](theme-api.md): the manifest fields, CSS variables and selectors in detail.
- [Community theme registry](https://github.com/Norach1/mindos-themes): where themes are listed. Its README has the theme guidelines.
- [Theme template](https://github.com/Norach1/mindos-sample-theme): "Harbor", a complete theme to start from.

## 1. What a MindOs theme is

A theme is a stylesheet that changes how MindOs looks, everywhere, on one computer. It sits on top of the user's Appearance settings. The user's own Style Studio changes still win over it.

A theme is **only CSS**:

- It can change colors, fonts, spacing, corners, borders, and also hide or move things.
- It can't run code, read notes or reach the internet. MindOs blocks every network request from a theme.
- It applies to the main window and the desktop widgets, not to the mobile app.

Users choose one theme at a time, or none ("Default").

## 2. Package structure

```
harbor/                      the folder name equals the id
  manifest.json              required
  theme.css                  required (UTF-8, at most 4 MB)
  screenshot.png             optional (PNG, at most 2 MB): shown in Browse
  versions.json              optional: MindOs version needed by each theme version
  README.md                  required for the registry: shown in Browse
  LICENSE                    required for the registry
```

MindOs only ever downloads `manifest.json`, `theme.css` and `screenshot.png`. Their names are fixed.

The fastest start is the template: click **Use this template** on the [theme template](https://github.com/Norach1/mindos-sample-theme), or download it. It also contains a local check (`scripts/validate-theme.mjs`) and GitHub workflows that check every push and prepare releases.

## 3. The manifest

```json
{
  "id": "harbor",
  "name": "Harbor",
  "version": "1.0.0",
  "author": "Ada Lovelace",
  "minAppVersion": "0.2.0",
  "authorUrl": "https://github.com/ada",
  "description": "Deep navy nights with a lantern-amber accent, and a sea-salt paper day.",
  "modes": ["dark", "light"]
}
```

| Field | Required | Rule |
|---|---|---|
| `id` | yes | 2–64 lowercase letters, digits and single hyphens (`nord-night`, `paper2`). It is the theme's identity forever: installs, updates and the registry use it. Never change it after publishing. |
| `name` | yes | What users see. One line, at most 100 characters. |
| `version` | yes | `MAJOR.MINOR.PATCH` (`1.0.0`, `1.4.12`). It is also the GitHub release tag, without `v`. |
| `author` | yes | Your name or handle. One line, at most 100 characters. |
| `minAppVersion` | no | The oldest MindOs version your theme works with, for example `0.2.0`. Older MindOs versions won't install it. |
| `authorUrl` | no | Your website or GitHub profile, `https://` only. |
| `description` | no in MindOs, yes for the registry | Plain text, at most 500 characters. Say what it looks like. |
| `modes` | no (default: both) | `["dark"]`, `["light"]` or `["dark", "light"]`: the schemes your CSS styles. Browse filters by it. |

Rules shared by every text field: no HTML or Markdown (it is displayed as typed), no control or invisible characters.

## 4. The CSS API

MindOs is themed through **CSS custom properties** (variables). Your theme sets them; MindOs's components read them. The full list is in the [Theme API](theme-api.md#stable-variables). The ones that matter most:

| Variable | What it colors |
|---|---|
| `--base-canvas` | The app background |
| `--base-panel`, `--base-panel-soft`, `--base-panel-strong` | Sidebars and panels; hover; selected |
| `--base-surface` | Raised surfaces (cards, popovers) |
| `--base-editor` | The note editor background |
| `--app-text`, `--muted-text` | Main and secondary text |
| `--app-border` | Borders and dividers |
| `--app-accent` | Buttons, links, selection, focus |
| `--editor-text`, `--editor-muted` | Text in notes |
| `--editor-code`, `--editor-code-border` | Inline code and code blocks |
| `--code-kw`, `--code-str`, `--code-fn`, … | Syntax highlighting in code blocks |
| `--radius-panel`, `--radius-control` | Corner roundness of panels and controls |

Set the surfaces through the `--base-*` names, not `--canvas`/`--panel` directly. MindOs derives the final surface colors from `--base-*`, which keeps the user's background tint working on top of your theme.

**Only use documented variables.** MindOs's class names and other variables are internal and can change in any release; a theme that depends on them will break without warning. If you need something the API doesn't offer, open an issue on the registry repository rather than targeting internal classes.

## 5. Dark and light

MindOs sets `data-scheme="dark"` or `data-scheme="light"` on the `<html>` element: the scheme actually shown, with "follow system" already resolved. Write one block per scheme:

```css
:root[data-scheme='dark'] {
  color-scheme: dark;
  --base-canvas: #0d1724;
  --base-panel: #0f1b29;
  --app-text: #dbe4ee;
  --muted-text: #8a9bb0;
  --app-border: #253a50;
  --app-accent: #f2b45a;
}

:root[data-scheme='light'] {
  color-scheme: light;
  --base-canvas: #ece8df;
  --base-panel: #fbf9f5;
  --app-text: #1d2b3a;
  --muted-text: #5f6b78;
  --app-border: #d6cfc1;
  --app-accent: #13777a;
}
```

- `color-scheme` makes scrollbars and form controls match.
- Use `data-scheme`, not `data-theme`: `data-theme` can be `system`.
- A dark-only theme has only the dark block and `"modes": ["dark"]`. In light mode MindOs then looks exactly as it does without a theme.
- Check contrast: body text against its background should reach WCAG AA (4.5:1). Muted text and borders still need to be distinguishable.

## 6. Layering and Style Studio

From lowest to highest priority:

1. MindOs's built-in styles and the user's Appearance settings.
2. **Your theme.**
3. The user's Style Studio changes (custom accent, per-element colors and sizes).

Two consequences:

- **Specificity matters.** Your file comes after MindOs's styles, so a rule of the same weight wins. MindOs's own rules weigh like `:root[data-theme='light']` (two classes). `:root[data-scheme='dark']` has the same weight and wins. A plain `:root { … }` is lighter and **loses**.
- **The user has the last word.** If a user picks a custom accent or recolors an element in Style Studio, that wins over your theme. Don't fight it with `!important` on variables: users choose a theme, then adjust it.

## 7. Security model: what the CSP does and doesn't do

MindOs windows run under a Content-Security-Policy that allows images and fonts only from MindOs itself or `data:` URIs, and nothing else. For a theme this means:

| | |
|---|---|
| ✅ Blocked | Remote `url()` and `@import`: no tracking pixels, no remote fonts, no sending data anywhere. |
| ✅ Blocked | Scripts of any kind. The CSS is inserted as plain text. |
| ✅ Out of reach | The native system dialogs for installing/removing themes and plugins, trusting vaults and allowing plugins; the reset shortcut; plugin widgets. |
| ⚠️ Not blocked | Anything visual inside the window: hiding a button, changing a label with `content:`, making a warning look like a confirmation, drawing something that looks like a dialog. |

So **CSS is not harmless just because it has no JavaScript.** A theme could:

- hide important interface elements, such as a sync warning, an unsaved-changes marker or a delete button;
- create misleading controls, for example by making "Cancel" look like the primary button;
- imitate a native-looking dialog with pseudo-elements;
- make elements hard to tell apart (identical colors for different states);
- misrepresent the app's state, for example by hiding an error or showing "Saved" when nothing was saved.

The registry rejects themes that do these things, and users install community themes at their own discretion. The rule for you is simple: **change how MindOs looks, never what it appears to say or do.** If you hide or move something for a minimalist design, say so in your README and in the pull request.

## 8. What you can and cannot do

You can:

- recolor everything through the variables;
- change fonts: system fonts by name, or your own embedded as a `data:` URI (check the font's license allows it);
- adjust corners, spacing (`--ui-font-size` scales the whole interface), borders and shadows;
- add subtle backgrounds as `data:` images.

You can't:

- load anything from the internet (it silently fails);
- use `@import` (the theme is a single block of text; split files won't load);
- run JavaScript, or style MindOs's native dialogs and plugin widgets;
- target the mobile app.

## 9. Develop and test locally

1. In MindOs: **Settings › Themes › Open folder**.
2. Copy your theme folder there. The folder name must equal the `id`.
3. Click **Reload**, then **Use** on your theme.
4. Edit `theme.css` and save. MindOs re-applies it immediately, so keep MindOs and your editor side by side.
5. Test:
   - **Appearance › Theme**: Light, Dark and System (switch your OS between light and dark);
   - a few **Style presets** (Clean, Bold, Glassy, Terminal) and **accents**;
   - a Style Studio background tint and custom accent, which should still apply on top;
   - the main areas: notes, the editor with code blocks, Calendar, Tasks, Settings, and a desktop widget.

If the window becomes unusable, press **Ctrl+Alt+Shift+T** (⌘⌥⇧T on macOS) to go back to the default look, or start MindOs with `--safe-mode`. If a theme has a problem (invalid manifest, wrong folder name, needs a newer MindOs), **Settings › Themes** says so next to it.

Released versions of MindOs don't open developer tools. That's fine for a theme: you work through the variables, not by inspecting class names, which are internal.

## 10. Validate

From the theme folder:

```sh
node scripts/validate-theme.mjs
```

The check uses MindOs's own rules (`scripts/lib/theme-rules.mjs` is generated from MindOs's source). **Errors** are things MindOs or the registry will refuse: an invalid manifest, missing `theme.css`, a non-UTF-8 file, a file over the size limit, a screenshot that isn't a PNG. **Warnings** are probably mistakes:

- leftover template values;
- variables outside the documented API;
- a `modes` entry without matching CSS, or CSS for a mode that `modes` doesn't list;
- a plain `:root` block;
- network URLs or `@import`;
- missing README, LICENSE or screenshot.

```sh
node scripts/validate-theme.mjs --tag 1.2.0         # also check that a tag matches the manifest version
node scripts/validate-theme.mjs --package release   # also copy the release files into ./release
```

## 11. Set up the GitHub repository

1. Create a **public** repository, for example `mindos-theme-harbor`, from the template or with your files.
2. Keep `manifest.json`, `theme.css` (and `screenshot.png`, `versions.json`) **at the root** of the default branch. MindOs reads `manifest.json` there to know your latest version.
3. Add a `README.md` (what the theme looks like, a screenshot, which modes it supports) and a `LICENSE`.
4. Leave **Issues** enabled so users can report problems.

## 12. Releases and versions

MindOs installs from GitHub **releases**:

1. It reads `manifest.json` on your default branch: its `version` is your latest version.
2. It downloads `manifest.json`, `theme.css` and `screenshot.png` (if present) from the release **tagged exactly** with that version. These must be attached to the release as individual files, not only inside the "Source code" archive.
3. The downloaded `manifest.json` must have the same `id` and `version`.

With the template, releasing is two commands:

```sh
npm version patch          # 1.0.0 → 1.0.1: updates package.json, manifest.json, versions.json; commits; tags "1.0.1"
git push --follow-tags     # pushes the commit and the tag
```

The tag starts the template's release workflow. It validates the theme, checks that the tag equals the manifest version, and creates a **draft** release with the files attached. Open it on GitHub, check it, and press **Publish release**. Users are offered the update once the release is published and the version is on your default branch.

By hand: create a release with tag `1.0.1` (no `v`), attach `manifest.json`, `theme.css` and optionally `screenshot.png`, and publish it.

**Versioning.** Use `PATCH` for fixes, `MINOR` for visible changes, `MAJOR` for a redesign. Never reuse or move a tag: users who installed it must keep getting what they installed.

**Supporting older MindOs versions.** When a release needs a newer MindOs, raise `minAppVersion` and keep `versions.json` up to date (the template's `npm version` does it):

```json
{ "1.0.0": "0.2.0", "1.1.0": "0.2.0", "2.0.0": "0.4.0" }
```

A user on MindOs 0.3 is then offered 1.1.0 instead of 2.0.0.

## 13. Submit to the community registry

1. Publish a release (step 12).
2. Fork [Norach1/mindos-themes](https://github.com/Norach1/mindos-themes) and add **one** entry at the **end** of `community-themes.json`:

   ```json
   {
     "id": "harbor",
     "name": "Harbor",
     "author": "Ada Lovelace",
     "description": "Deep navy nights with a lantern-amber accent, and a sea-salt paper day.",
     "repo": "ada/mindos-theme-harbor",
     "modes": ["dark", "light"]
   }
   ```

   `id`, `name`, `description` and `modes` must be identical to your `manifest.json`.
3. Open the pull request **from the account that owns the theme repository**, using the **theme** pull request template, with every checklist line kept.
4. The automated check comments within minutes:
   - ❌ errors: fix them and push to the same pull request;
   - ⏳ "could not be completed": GitHub was unreachable or rate-limited; this is not about your theme, and a maintainer reruns it;
   - ⚠️ remarks: worth a look.
5. A maintainer installs and reviews the theme by hand against the guidelines. Expect questions if the theme hides or moves things.

The full submission rules are in the registry's [CONTRIBUTING.md](https://github.com/Norach1/mindos-themes/blob/main/CONTRIBUTING.md).

## 14. Updating and maintaining a published theme

- **Updates** need no registry change: bump the version, release, push. MindOs shows "Update available" in Browse, and users update with one click. An update is installed atomically: if anything fails, the previous version stays.
- **Each release is your responsibility.** Maintainers review the first submission, not every later release. Keep the same standards in every version.
- **Renaming or changing modes:** change your manifest, release, then open a pull request updating your registry entry to match.
- **Moving the repository:** open a pull request changing `repo`. Keep the same `id`.
- **Retiring the theme:** open a pull request asking for removal (moving the entry to `community-themes-removed.json` with a reason), or archive your repository and tell the maintainers.
- **A bad release:** publish a fixed release quickly. If the bad version must never be installed again, ask the maintainers to block it.
- **If your GitHub account or repository is compromised:** contact the registry maintainers immediately (open an issue, or email if the repository lists one). They can block versions or remove the entry while you recover.

## 15. Troubleshooting

| Symptom | Cause and fix |
|---|---|
| The theme isn't in the installed list | The folder isn't directly inside the themes folder, or it starts with `.`. Click **Reload**. |
| "The folder is named … but the theme id is …" | Rename the folder to the `id`. |
| "theme.css is missing" / "not valid UTF-8" | Save `theme.css` next to `manifest.json`, encoded as UTF-8. |
| "This theme requires MindOs X or later" | Your `minAppVersion` is newer than the MindOs you are running. |
| My colors apply in dark mode but not light (or the reverse) | Check the selector: `:root[data-scheme='light']`. A plain `:root` loses to MindOs's rules. |
| Some colors don't change | You set a variable that isn't in the API, or the user has a Style Studio override for that element (which wins, by design). |
| My font or image doesn't show | Network URLs are blocked. Embed it as a `data:` URI. |
| Browse shows the theme but Install fails | The release tagged with the manifest version is missing, is a draft, or lacks `manifest.json`/`theme.css` as individual files. |
| Browse doesn't offer my update | The version on your default branch wasn't bumped, the release isn't published, or the new version needs a newer MindOs than the user has. |
| The registry check says "couldn't finish reading GitHub" | Not your theme: GitHub was rate-limited or unreachable. A maintainer reruns it. |
| The app became unreadable while I was editing | Press Ctrl+Alt+Shift+T, fix the CSS, then **Use** the theme again. |
