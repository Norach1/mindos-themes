# MindOs community themes

This repository is the list of community themes that MindOs shows in **Settings › Themes › Browse**.

It only **references** theme repositories. Each theme lives in its author's own GitHub repository, and MindOs downloads the theme from that repository's releases. Nobody re-hosts, signs or edits theme files here, and an author never needs this repository to change to publish an update.

## Files

| File | What it holds |
|---|---|
| `community-themes.json` | The listed themes: `[{ "id", "name", "author", "description", "repo", "modes" }]` |
| `community-themes-removed.json` | Themes taken off the list: `[{ "id", "name", "reason" }]`. MindOs tells users who still have one installed. |
| `community-theme-deprecation.json` | Blocked versions: `{ "<theme id>": ["1.0.0", …] }`. MindOs never offers them. |
| `scripts/` | The automated checks (no dependencies). `scripts/lib/theme-rules.mjs` is generated from MindOs's own source. Don't edit it here. |
| `docs/` | The theme API, the author guide and the maintainer guide. |

An entry:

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

`modes` is optional in the format (absent means both), but submissions state it explicitly.

## What being listed means

**Being listed means a maintainer reviewed the theme when it was submitted. It does not mean the theme is safe.**

A theme is CSS. MindOs blocks themes from reaching the network or running code, but CSS can still change anything you see. A theme could hide a control, make one thing look like another, or imitate a dialog. Maintainers look for that, but later releases are not re-reviewed: an author can publish a new version at any time. Install themes from authors you trust. If a theme makes MindOs hard to use, press **Ctrl+Alt+Shift+T** (⌘⌥⇧T on macOS) to go back to the default look.

## Submitting a theme

Read [CONTRIBUTING.md](CONTRIBUTING.md), then open a pull request that adds your entry at the end of `community-themes.json`, using the theme pull request template.

The full guide for theme authors is [docs/author-guide.md](docs/author-guide.md). The CSS reference is [docs/theme-api.md](docs/theme-api.md).

## Theme guidelines

A theme is accepted when it:

1. **Changes appearance only, honestly.** It must not hide, imitate, relabel or obscure MindOs controls, dialogs, warnings, security or sync indicators, or the theme-reset hint, and it must not make one control look like another.
2. **Keeps MindOs usable.** Text stays readable against its background (aim for WCAG AA contrast), focus outlines stay visible, and nothing important becomes invisible or unclickable.
3. **Uses the documented API.** It relies on the documented variables and `data-scheme` selectors, not on internal class names that change between versions.
4. **Has nothing to hide.** No obfuscated or minified CSS without its readable source in the repository, no network URLs (MindOs blocks them anyway), and no embedded content you don't have the right to share (fonts and images need compatible licenses).
5. **Is described truthfully.** The name doesn't suggest it is official (no "MindOs"), the description says what it looks like, and `modes` lists only schemes it actually styles.

## Maintainers

The procedures for reviewing, accepting, removing and blocking themes are in [docs/registry-maintainer-guide.md](docs/registry-maintainer-guide.md).
