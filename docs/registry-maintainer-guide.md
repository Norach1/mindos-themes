# Registry maintainer guide

For the people who maintain the community theme registry, [Norach1/mindos-themes](https://github.com/Norach1/mindos-themes): how it works, how to review submissions, and what to do when something goes wrong.

The one principle behind everything here: **automated checks prove a theme is well-formed and installable. Only a human review can judge whether it is honest.** A theme that passes every check can still be harmful, because CSS controls everything the user sees.

## 1. Architecture

```
theme author's repository           registry repository (this one)          MindOs (desktop)
  manifest.json  (HEAD)   ◄──reads── community-themes.json             ──► Settings › Themes › Browse
  versions.json  (HEAD)              community-themes-removed.json
  README.md      (HEAD)              community-theme-deprecation.json
  releases/<version>/
    manifest.json, theme.css,
    screenshot.png
```

- **The registry only lists repositories.** It never holds theme files, versions, checksums or download links. Authors publish updates in their own repositories without touching the registry.
- **MindOs reads the three registry files** from `raw.githubusercontent.com/Norach1/mindos-themes/HEAD/…`. It does that when a user opens Browse or clicks Refresh, not in the background. It keeps the last valid copy, so a failed refresh never empties the list.
- For a listed theme, **MindOs reads `manifest.json` at the HEAD of the theme's repository** to learn the latest version. If the latest needs a newer MindOs, or is blocked, it uses `versions.json` to pick an older one. It then downloads the files from the **release tagged exactly with that version**.
- **Install, update and removal always ask the user** in a native dialog. The dialog names the source repository and warns that a theme can restyle or hide anything.
- **Nothing is signed.** Trust comes from GitHub (TLS, the author's account) and from this repository's review process: write access is limited to maintainers, and every change goes through a pull request.
- MindOs contacts only GitHub's hosts for themes, without cookies or credentials. It makes no GitHub API calls, so it has no token and isn't subject to API rate limits.

## 2. Registry files

**`community-themes.json`**, the listed themes, in submission order:

```json
[
  {
    "id": "harbor",
    "name": "Harbor",
    "author": "Ada Lovelace",
    "description": "Deep navy nights with a lantern-amber accent, and a sea-salt paper day.",
    "repo": "ada/mindos-theme-harbor",
    "modes": ["dark", "light"]
  }
]
```

| Field | Rule |
|---|---|
| `id` | 2–64 lowercase letters, digits, single hyphens. Unique, permanent, never reused (installed copies are matched by id). |
| `name` | One line, at most 100 characters. |
| `author` | One line, at most 100 characters. |
| `description` | Plain text, at most 500 characters. |
| `repo` | `owner/name` on github.com. Unique (case-insensitive). |
| `modes` | `["dark"]`, `["light"]` or both. Optional in the format (absent = both); the submission check requires it to match the manifest. |

No other fields are allowed. Text is displayed as plain text in MindOs.

**`community-themes-removed.json`**, themes taken off the list. They are hidden from Browse, and users who have one installed see the reason:

```json
[{ "id": "old-theme", "name": "Old Theme", "reason": "Hid the sync warning; removed at the author's request." }]
```

**`community-theme-deprecation.json`**, blocked versions. MindOs never offers them for install or update:

```json
{ "harbor": ["1.3.0"] }
```

How MindOs reacts, exactly:

| Action | Browse | New installs | Updates | Installed copies |
|---|---|---|---|---|
| Removal | Hidden; installed users see the reason | Impossible | None offered | **Not** uninstalled or switched off |
| Blocking a version | Still listed | Never that version | Never to that version; the newest non-blocked version that fits is offered | **Not** switched off, and users on that version get **no warning** |

MindOs never disables a theme remotely. When users must stop using a version, **remove the theme or block the version, and also say so publicly**: in the theme's repository, in a pinned issue here, and in the removal reason. Users can always go back to the default look with Ctrl+Alt+Shift+T.

## 3. One-time repository setup

1. Create `Norach1/mindos-themes` (public) from the registry template.
2. **Protect `main`:**
   - require a pull request before merging, with at least one approving review from a maintainer;
   - require the status checks **Validate theme entry / validate** and **Validate registry / validate**;
   - dismiss stale approvals when new commits are pushed;
   - block force pushes and deletion;
   - include administrators.
3. **Actions settings:**
   - Workflow permissions: **Read repository contents** (the workflows ask for more per job).
   - "Require approval for all outside collaborators" for fork pull request workflows.
4. Enable **Issues**, and **private vulnerability reporting** (Security tab) so compromises can be reported privately.
5. Optional: a `CODEOWNERS` file listing the maintainers for every path.

## 4. Submission workflow

1. The author publishes a release in their own repository.
2. They open a pull request adding one entry at the end of `community-themes.json`, using the theme template.
3. **Validate theme entry** (`pull_request_target`) runs the validator from `main` against the pull request's JSON, reads the theme repository on GitHub, and comments a report.
4. **Validate registry** (`pull_request`) checks all three files offline.
5. A maintainer reviews by hand (section 6), then approves and merges, or asks for changes.

Pull requests that add no theme (entry fixes, removals, blocked versions) skip the remote half: the report says so, and a maintainer reviews them directly. The offline check still runs.

## 5. What is validated automatically

**Offline**, on every change (`scripts/validate-registry.mjs`):

1. JSON syntax of the three files, and their top-level shape.
2. Each entry, using MindOs's own parser (`scripts/lib/theme-rules.mjs`, generated from MindOs's source): required fields, id format, text length, plain single-line text with no control or bidi characters, `owner/name` repository, valid `modes`.
3. Only known fields; no invisible characters.
4. Duplicate ids and duplicate repositories (neither entry would be offered by MindOs).
5. A removed id listed again.
6. Blocked versions that aren't `MAJOR.MINOR.PATCH`, or ids that are neither listed nor removed (warning).

**Submission rules** (`scripts/validate-theme-entry.mjs`): only `community-themes.json` changed; exactly one new entry, at the end; no other entry changed; the template checklist kept; no "mindos" in id or name; id not ending in "theme"; description punctuation; unique name.

**Remote** (GitHub):

1. Submitted by the repository owner, or a public member of the owning organization.
2. The repository exists, is public, isn't archived; it has a LICENSE and a README.
3. `manifest.json` at HEAD is valid with a release version, and `id`, `name`, `description` and `modes` equal the entry.
4. `versions.json`, if present, is well-formed.
5. A **published** release is tagged exactly with the version, with `manifest.json` and `theme.css` attached (screenshot optional).
6. The release's `manifest.json` is identical to the one at HEAD.
7. The release's `theme.css` downloads, is UTF-8, isn't empty and is within 4 MB; a `screenshot.png` is a real PNG within 2 MB. Network URLs in the CSS produce a warning.

**When GitHub can't be read** (rate limit, timeout, outage, 5xx), the report marks the check as ⏳ *could not be completed* and says it is not a finding about the theme. The check fails, so nothing unverified is merged. Re-run the workflow later (**Actions › the run › Re-run jobs**). Never treat an inconclusive result as a rejection, and never merge over it.

## 6. Manual review (required for every submission)

Install the theme in MindOs and read the CSS. Use this checklist and paste it into your review:

```
Repository
- [ ] The repository and account look genuine (history, not a fresh account impersonating someone)
- [ ] The README describes the theme honestly; screenshots match what it does
- [ ] The license allows redistribution; embedded fonts/images (data: URIs) are licensed for it
- [ ] theme.css in the release is readable (not minified/obfuscated without readable source in the repo)

Behavior (installed in MindOs, each listed mode, System light + dark, two style presets)
- [ ] Nothing important is hidden: sync/conflict indicators, unsaved/saved state, errors and warnings,
      delete/remove controls, the Settings › Themes page, vault security notices
- [ ] No control is made to look like another (e.g. Cancel styled as the primary action)
- [ ] No fake dialogs, buttons or text added with ::before/::after content
- [ ] States stay distinguishable (selected vs not, enabled vs disabled, error vs normal)
- [ ] Text is readable (≈ WCAG AA for body text) and focus outlines are visible
- [ ] Style Studio still applies on top (custom accent, background tint)

CSS
- [ ] Only documented variables and data-scheme selectors (no reliance on internal class names), or a good reason given
- [ ] No network URLs, no @import, no local file paths
- [ ] Any display:none / visibility:hidden / content: rule is justified and harmless

Entry
- [ ] Name doesn't suggest it is official or imitate another theme; description is truthful; modes match the CSS
```

Search the CSS for `display: none`, `visibility`, `opacity: 0`, `content:`, `position: fixed`, `z-index`, `pointer-events`, `font-size: 0` and `url(`. Most uses are benign. Each one should make sense.

## 7. Accepting and rejecting

- **Accept** when the automated checks pass (no ❌, no ⏳) and the manual checklist is clean. Approve, then **squash-merge**. The theme appears in Browse the next time users refresh.
- **Request changes** for fixable problems: point to the guideline and the exact rule or file.
- **Reject** (close with an explanation) for impersonation, deliberately misleading UI, content the author can't license, or a theme that is a copy of another. Be specific and polite. The author may fix the problem and submit again with the same id, unless the id was removed.
- Never edit a submission's entry yourself to make it pass: the author's manifest and the entry must match.

## 8. Removing a theme

Remove a theme when it breaks the guidelines, the author asks, the repository is gone or archived for good, or it is compromised.

1. Open a pull request that **moves** the entry from `community-themes.json` to `community-themes-removed.json`, with a clear `reason` (users see it).
2. Keep the id in the removed list forever: it must never be reused, or installed copies would be confused with a new theme.
3. Merge after a second maintainer's approval (or immediately in an incident, section 11).
4. When users must act, say so publicly (section 2).

## 9. Blocking versions

Block a version when it is broken or harmful but the theme as a whole is fine (the author is fixing it):

1. Add the version to `community-theme-deprecation.json`: `{ "theme-id": ["1.3.0"] }`.
2. MindOs stops offering it and offers the newest version that is neither blocked nor too new. If the latest is blocked, users get the best older version via `versions.json`, or nothing.
3. Ask the author to publish a fixed version (a new version number, never a re-tag).

Blocking doesn't warn people who already installed that version. If they must stop using it, remove the theme and announce it.

## 10. Abandoned themes

A theme is abandoned when its repository is archived or deleted, or the author doesn't answer issues for months while the theme is broken.

- If it still works, leave it listed. Old themes are fine.
- If it is broken for current MindOs versions, open an issue on the theme's repository and wait at least 30 days. If there's no answer, remove it with a reason like "No longer maintained; does not work with MindOs 0.5+".
- When a repository is deleted or renamed, the theme stays in Browse, but its detail page says the release can't be read and it can't be installed. Remove the entry (or update `repo` if the author moved it).
- Another person can't take over an id. A fork must be submitted as a new theme with a new id. The old one can be removed with a reason pointing to it.

## 11. Compromised repositories and incident response

Signs of compromise: a sudden release that hides interface elements or imitates dialogs, a release published from an unusual account, an ownership transfer, or a report from the author or a user.

1. **Contain (minutes):** block the bad version(s) in `community-theme-deprecation.json`. If the repository itself is untrusted, **remove the theme** instead. In an emergency a single maintainer may merge this; record why in the pull request.
2. **Tell users:**
   - open a pinned issue in this repository saying which versions are affected, what they do, and what to do (switch to Default with Ctrl+Alt+Shift+T, then remove the theme in Settings › Themes);
   - write the removal reason so the in-app notice says the same thing.
3. **Investigate:** compare the release's `theme.css` with the previous one, and check the repository's recent activity and collaborators. Contact the author through a channel other than the possibly compromised account when you can.
4. **Recover:** once the author regains control and publishes a clean new version, a theme that was only *blocked* can stay. A *removed* id is never reused. The author submits again under a new id, after a full review.
5. **Afterwards:** write a short public summary (what happened, timeline, what changes). Update this guide if a check could have caught it.

Remember the limits: MindOs doesn't uninstall themes remotely, and users who never open Browse won't see a removal notice. Public communication matters.

## 12. Versions and releases

- Authors own their releases. The registry doesn't record versions, except blocked ones.
- A release must never be re-tagged or have its files replaced. If an author does that to an accepted theme, treat it like a suspicious release.
- `minAppVersion` and `versions.json` let authors support older MindOs versions. Ask authors to keep `versions.json` accurate when a release needs a newer MindOs.
- Re-review on request: when an entry changes (name, modes, repo), look at the current release again.

## 13. Maintaining the GitHub Actions

- The workflows run validators **from `main`**. Changes to `scripts/` therefore go through review like any other change, and only take effect after merge.
- **`scripts/lib/theme-rules.mjs` is generated** from MindOs's source by the MindOs maintainers (`node scripts/build-theme-templates.mjs` in the MindOs repository). Never edit it by hand. When MindOs changes a theme rule, update this file in the same change as the MindOs release that applies it. The `docs/` folder is copied from MindOs the same way.
- Third-party actions are **pinned to full commit SHAs**. To update one: read the action's release notes, then replace the SHA and the version comment together.
- The submission workflow uses `pull_request_target` because it needs a token to comment. Keep its rules:
  - never check out or run pull request code;
  - pass pull request values only through `env:`;
  - keep the commenting job free of checkouts.
- The validators have no dependencies. Keep it that way: an installed package would run with the workflow's token.
- If GitHub changes its API or rate limits, inconclusive reports become frequent. That signals a validator update, not bad submissions.

## 14. Quick reference

| Task | Change |
|---|---|
| Accept a theme | Merge the submission pull request after review |
| Fix an entry (author request) | Edit the entry; the author's manifest must match |
| Block a version | Add it to `community-theme-deprecation.json` |
| Remove a theme | Move the entry to `community-themes-removed.json` with a reason |
| Rerun a check after a GitHub outage | Actions › run › Re-run jobs |
| Update the validator rules | Copy the regenerated `scripts/lib/theme-rules.mjs` from MindOs |
