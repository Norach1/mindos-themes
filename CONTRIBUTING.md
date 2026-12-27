# Submitting a theme

These steps take a finished theme to the community list. To build the theme itself, start from the MindOs theme template and read [docs/author-guide.md](docs/author-guide.md).

## Before you open a pull request

1. **Your repository is public** and has:
   - `manifest.json` at the root of the default branch, with a plain `MAJOR.MINOR.PATCH` version;
   - `theme.css`;
   - a `README.md` that describes the theme (a screenshot in it helps reviewers);
   - a `LICENSE` file.
2. **A release is published** (not a draft), tagged **exactly** with the version in `manifest.json`, for example `1.0.0` (no `v`). It must have these files attached as individual release files:
   - `manifest.json`, identical to the one on your default branch;
   - `theme.css` (UTF-8, at most 4 MB);
   - `screenshot.png` (optional, PNG, at most 2 MB): Browse shows it.
3. **It passes the local check.** In the theme template, run `node scripts/validate-theme.mjs`.
4. **You tried it in MindOs**, in every mode it lists. In System mode, try both light and dark, and a couple of Style presets and accents.

## The pull request

Fork this repository and add **one** entry at the **end** of `community-themes.json`:

```json
{
  "id": "your-theme-id",
  "name": "Your Theme",
  "author": "Your Name",
  "description": "What it looks like, in one or two sentences.",
  "repo": "your-github-name/your-repository",
  "modes": ["dark", "light"]
}
```

- `id`, `name`, `description` and `modes` must equal your `manifest.json`.
- `id`: 2–64 lowercase letters, digits and single hyphens. Don't put "mindos" in it, and don't end it with "theme". It can never be changed or reused later.
- `description`: plain text, at most 500 characters, ending with `.`, `?`, `!` or `)`.
- Open the pull request from the account that owns the repository, or as a **public** member of the organization that owns it.
- Change nothing else, and use the **theme** pull request template with every checklist line kept.

## What happens next

1. **Automated checks** comment on your pull request within a few minutes:
   - ❌ items must be fixed: push to the same pull request and the checks run again;
   - ⏳ items mean GitHub couldn't be read (rate limit, outage). That is not a problem with your theme; a maintainer reruns the check;
   - ⚠️ items are remarks.
2. **A maintainer reviews the theme by hand.** They install it, look at the CSS, and check it against the theme guidelines in the [README](README.md). Passing the automated checks is required but not enough.
3. **Merged**: the theme appears in MindOs's Browse list the next time users refresh it.

## Updating your theme later

You don't need this repository: publish a new release tagged with the new version and update `manifest.json` on your default branch. MindOs offers the update to users.

Open a pull request here only to change your entry (name, description, modes, a moved repository) or to have the theme removed.
