// Validates a pull request that adds a theme to community-themes.json (run
// by validate-theme-entry.yml), and writes the report commented on it.
//
// Two halves:
//   LOCAL   (no network) the whole registry as MindOs reads it
//           (validate-registry.mjs), plus the submission rules: one new
//           entry, at the end, nothing else changed, the checklist kept.
//   REMOTE  (GitHub) the theme repository: public, licensed, a README, a
//           valid manifest.json matching the entry, and a published release
//           tagged with its version that has the files MindOs downloads.
//
// Outcomes:
//   errors        definite problems with the submission → check fails
//   inconclusive  GitHub couldn't be read (rate limit, outage, timeout…) →
//                 check fails so nothing unverified is merged, but the report
//                 says plainly this is NOT a finding about the theme, and a
//                 maintainer can rerun it
//   warnings      worth a look; don't fail the check
// Passing this check means "well-formed and installable", never "safe":
// every theme also needs a maintainer's review.
//
// SECURITY: this runs from a `pull_request_target` workflow, which has a
// token for the registry repository. It never executes anything from the
// pull request: the workflow runs THIS file from the base branch and reads
// the pull request's community-themes.json as data (JSON.parse) after
// checking it is a regular file. No dependencies, no eval, no shelling out.
// Every untrusted value echoed into the report goes through `code()`.
// GitHub is only contacted over https on GitHub's own hosts, with a deadline
// and a streamed size cap on every response; the token goes only to
// api.github.com.
//
// Usage (CI): node scripts/validate-theme-entry.mjs
//   BASE_DIR, PR_DIR, CHANGED_FILES, PR_AUTHOR, PR_BODY_FILE, GITHUB_TOKEN, REPORT_FILE
import { constants } from 'node:fs'
import { lstat, open, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseThemeManifest, parseThemeVersionsJson, THEME_FILES, THEME_LIMITS } from './lib/theme-rules.mjs'
import { code, DEPRECATIONS_FILE, readRegistryFolder, REMOVED_FILE, THEMES_FILE, validateRegistryFiles } from './validate-registry.mjs'

export { code }

/** Every checklist line of the theme pull request template (checked as text). */
export const TEMPLATE_STRINGS = [
  'My repository is public and its README.md describes the theme.',
  'My repository has a LICENSE file.',
  'The `id`, `name`, `description` and `modes` in my entry match manifest.json on my default branch.',
  'A published GitHub release is tagged exactly with the version in manifest.json (no "v" prefix) and has manifest.json and theme.css attached as individual files.',
  'I have tested the theme in MindOs, in every mode it lists.',
  'My theme does not hide, imitate or relabel MindOs controls, dialogs or warnings in a misleading way.'
]

/** Cap on a GitHub REST API response. */
export const MAX_API_BYTES = 8 * 1024 * 1024
/** Cap on a file downloaded from a theme repository or release (theme.css is the largest allowed). */
export const MAX_DOWNLOAD_BYTES = THEME_LIMITS.maxCssBytes
export const REQUEST_TIMEOUT_MS = 20_000
const MAX_REDIRECTS = 5
const MAX_REPORT_LENGTH = 60_000
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/**
 * @typedef {{
 *   getRepo(repo: string): Promise<{ private: boolean, archived: boolean, hasIssues: boolean } | null>,
 *   isOrgMember(org: string, user: string): Promise<boolean>,
 *   getHeadFile(repo: string, path: string): Promise<Uint8Array | null>,
 *   getRelease(repo: string, tag: string): Promise<{ draft: boolean, assets: string[] } | null>,
 *   getReleaseAsset(repo: string, tag: string, name: string): Promise<Uint8Array | null>,
 *   hasLicense(repo: string): Promise<boolean>
 * }} GitHubReader
 * Readers return null for "doesn't exist" (HTTP 404) and THROW GitHubFetchError
 * for anything else.
 */

export class GitHubFetchError extends Error {
  /** @param {string} message @param {{ code: 'rate-limited' | 'http' | 'timeout' | 'network' | 'too-large' | 'blocked-url' | 'invalid-response', status?: number }} details */
  constructor(message, details) {
    super(message)
    this.name = 'GitHubFetchError'
    this.code = details.code
    if (details.status !== undefined) this.status = details.status
  }
}

const lower = (value) => (typeof value === 'string' ? value.toLowerCase() : '')

function decodeUtf8(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '')
  } catch {
    return null
  }
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value) ?? 'undefined'
}

/** Top-level fields whose values differ between two manifests (property order ignored). */
export function manifestDifferences(expected, actual) {
  const keys = [...new Set([...Object.keys(expected), ...Object.keys(actual)])].sort()
  return keys.filter((key) => !Object.hasOwn(expected, key) || !Object.hasOwn(actual, key) || canonicalJson(expected[key]) !== canonicalJson(actual[key]))
}

/** Why a GitHub read failed, in words that don't blame the theme. */
function describeFailure(error) {
  if (error instanceof GitHubFetchError) {
    switch (error.code) {
      case 'rate-limited':
        return 'GitHub’s rate limit was reached'
      case 'timeout':
        return 'GitHub did not answer in time'
      case 'network':
        return 'GitHub could not be reached'
      case 'http':
        return `GitHub answered HTTP ${error.status}`
      case 'blocked-url':
        return 'GitHub redirected to an address this check does not contact'
      default:
        return error.message
    }
  }
  return error instanceof Error ? error.message : String(error)
}

/**
 * Checks one submission. Pure apart from `github` (injected, so tests need no
 * network). Returns { errors, warnings, inconclusive, entry, skipped }.
 * @param {{ baseThemesText: string, prThemesText: string, removedText?: string | null, deprecationsText?: string | null, changedFiles: string[], prAuthor: string, prBody: string, github: GitHubReader }} input
 */
export async function validateSubmission(input) {
  const result = { errors: [], warnings: [], inconclusive: [], entry: null, skipped: false }
  const remote = checkLocal(input, result)
  if (!remote) return result
  try {
    await checkRemote(input, remote, result)
  } catch (error) {
    result.inconclusive.push(
      `The check couldn’t finish reading GitHub: ${code(describeFailure(error), 200)}. This says nothing about your theme. A maintainer can rerun the check.`
    )
  }
  return result
}

/** Returns the entry to check remotely, or null when the local half already decided. */
function checkLocal(input, result) {
  const { errors, warnings } = result
  const otherFiles = input.changedFiles.filter((file) => file !== THEMES_FILE)
  if (otherFiles.length > 0) errors.push(`Only ${code(THEMES_FILE)} may be changed in a submission (also changed: ${otherFiles.slice(0, 10).map((file) => code(file)).join(', ')}).`)

  // The whole registry after the pull request, read the way MindOs reads it.
  const registry = validateRegistryFiles({ themesText: input.prThemesText, removedText: input.removedText ?? null, deprecationsText: input.deprecationsText ?? null })
  errors.push(...registry.errors)
  let pr
  let base
  try {
    pr = JSON.parse(input.prThemesText)
    base = JSON.parse(input.baseThemesText)
  } catch {
    return null
  }
  if (!Array.isArray(pr) || !Array.isArray(base)) return null

  const baseById = new Map(base.map((entry) => [entry?.id, JSON.stringify(entry)]))
  const added = pr.filter((entry) => !baseById.has(entry?.id))
  const prIds = new Set(pr.map((entry) => entry?.id))
  const changedExisting = pr.filter((entry) => baseById.has(entry?.id) && baseById.get(entry.id) !== JSON.stringify(entry))
  const dropped = base.filter((entry) => !prIds.has(entry?.id))
  if (added.length === 0) {
    result.skipped = true
    warnings.push('This pull request adds no theme, so it is maintenance: a maintainer reviews it by hand.')
    return null
  }
  if (added.length > 1) errors.push('Add exactly one theme per pull request.')
  if (changedExisting.length > 0 || dropped.length > 0) errors.push('Don’t change or remove other entries in a submission.')
  const entry = added[0]
  result.entry = entry
  if (pr[pr.length - 1] !== entry) errors.push('Add your entry at the end of the list.')
  if (!input.prBody || !TEMPLATE_STRINGS.every((line) => input.prBody.includes(line))) errors.push('Use the theme pull request template and keep every checklist line.')
  if (!entry || typeof entry !== 'object' || Array.isArray(entry) || typeof entry.id !== 'string' || typeof entry.repo !== 'string') return null

  // Registry naming rules (MindOs doesn't need them; they keep the list honest).
  const { id, name, description } = entry
  if (lower(id).includes('mindos')) errors.push('Don’t use “mindos” in the `id`.')
  if (lower(name).includes('mindos')) errors.push('Don’t use “MindOs” in the `name`: it would look official.')
  if (/(^|-)theme$/.test(lower(id))) errors.push('Don’t end the `id` with “theme”.')
  if (lower(name).endsWith(' theme')) warnings.push('Consider dropping “Theme” from the `name`: Browse already says it is a theme.')
  if (typeof description === 'string' && !/[.?!)]$/.test(description.trim())) errors.push('End the `description` with `.`, `?`, `!` or `)`.')
  if (typeof name === 'string' && pr.filter((other) => lower(other?.name) === lower(name)).length > 1) errors.push(`A theme named ${code(name)} already exists.`)
  if (errors.length > 0) return null
  // Only an entry MindOs itself accepted goes on to the remote half.
  const accepted = registry.registry?.themes.find((theme) => theme.id === id)
  return accepted ?? null
}

async function checkRemote(input, entry, result) {
  const { errors, warnings } = result
  const github = input.github
  const { repo } = entry

  const [owner] = repo.split('/')
  if (lower(owner) !== lower(input.prAuthor) && !(await github.isOrgMember(owner, input.prAuthor))) {
    errors.push(`Submit from the account that owns ${code(repo)} (or as a PUBLIC member of the ${code(owner)} organization).`)
  }

  const info = await github.getRepo(repo)
  if (!info) {
    errors.push(`${code(repo)} doesn’t exist or isn’t public (GitHub answered 404).`)
    return
  }
  if (info.private) errors.push(`${code(repo)} must be public.`)
  if (info.archived) errors.push(`${code(repo)} is archived.`)
  if (!info.hasIssues) warnings.push('Issues are disabled on your repository, so users can’t report problems.')
  if (!(await github.hasLicense(repo))) errors.push('Add a LICENSE file to your repository.')
  if (!(await github.getHeadFile(repo, THEME_FILES.readme))) errors.push('Add a README.md describing the theme to your repository.')

  // manifest.json on the default branch: what MindOs reads to find the latest version.
  const manifestBytes = await github.getHeadFile(repo, THEME_FILES.manifest)
  if (!manifestBytes) {
    errors.push(`${code(repo)} has no ${code('manifest.json')} at the root of its default branch.`)
    return
  }
  const manifestRaw = parseJsonBytes(manifestBytes)
  if (manifestRaw === undefined) {
    errors.push('`manifest.json` on your default branch is not valid UTF-8 JSON.')
    return
  }
  const parsed = parseThemeManifest(manifestRaw, { requireReleaseVersion: true })
  if (!parsed.ok) {
    errors.push(...parsed.errors.map((issue) => `\`manifest.json\` on your default branch: ${code(issue.message, 300)}`))
    return
  }
  const manifest = parsed.manifest
  warnings.push(...parsed.warnings.map((issue) => `\`manifest.json\`: ${code(issue.message, 300)}`))
  if (manifest.id !== entry.id) errors.push(`The \`id\` in manifest.json (${code(manifest.id)}) must equal the entry’s (${code(entry.id)}).`)
  if (manifest.name !== entry.name) errors.push(`The \`name\` in manifest.json (${code(manifest.name)}) must equal the entry’s (${code(entry.name)}).`)
  if ((manifest.description ?? '') !== entry.description) errors.push('The `description` in manifest.json must equal the entry’s.')
  if (canonicalJson(manifest.modes) !== canonicalJson(entry.modes)) {
    errors.push(`The \`modes\` in manifest.json (${code(manifest.modes)}) must equal the entry’s (${code(entry.modes)}); Browse filters by the entry.`)
  }
  if (errors.length > 0) return

  const versionsBytes = await github.getHeadFile(repo, THEME_FILES.versions)
  if (versionsBytes) {
    const versions = parseJsonBytes(versionsBytes)
    if (versions === undefined || versions === null || typeof versions !== 'object' || Array.isArray(versions)) errors.push('`versions.json` must be a JSON object: `{ "<theme version>": "<minAppVersion>" }`.')
    else {
      const kept = parseThemeVersionsJson(versions)
      const dropped = Object.keys(versions).filter((key) => !(key in kept))
      if (dropped.length > 0) warnings.push(`MindOs ignores these \`versions.json\` entries: ${dropped.slice(0, 10).map((key) => code(key)).join(', ')}.`)
    }
  }

  // The release MindOs downloads from.
  const tag = manifest.version
  const release = await github.getRelease(repo, tag)
  if (!release || release.draft) {
    errors.push(`No published GitHub release is tagged ${code(tag)} (the version in manifest.json). Tags must not have a "v" prefix.`)
    return
  }
  for (const asset of [THEME_FILES.manifest, THEME_FILES.css]) {
    if (!release.assets.includes(asset)) errors.push(`Release ${code(tag)} is missing ${code(asset)} as an individual file (not just inside the source code archive).`)
  }
  if (!release.assets.includes(THEME_FILES.screenshot)) warnings.push(`Release ${code(tag)} has no ${code('screenshot.png')}: Browse shows the theme without a picture.`)
  if (errors.length > 0) return

  const releaseManifestBytes = await github.getReleaseAsset(repo, tag, THEME_FILES.manifest)
  const releaseManifest = releaseManifestBytes ? parseJsonBytes(releaseManifestBytes) : undefined
  if (!releaseManifest || typeof releaseManifest !== 'object' || Array.isArray(releaseManifest)) {
    errors.push(`The manifest.json attached to release ${code(tag)} is missing or is not a JSON object.`)
    return
  }
  const differences = manifestDifferences(manifestRaw, releaseManifest)
  if (differences.length > 0) {
    errors.push(
      `The manifest.json attached to release ${code(tag)} must be identical to manifest.json on your default branch (different: ${differences.slice(0, 10).map((key) => code(key)).join(', ')}). Publish a new release from the current manifest.`
    )
  }

  let css
  try {
    css = await github.getReleaseAsset(repo, tag, THEME_FILES.css)
  } catch (error) {
    if (error instanceof GitHubFetchError && error.code === 'too-large') {
      errors.push(`The theme.css attached to release ${code(tag)} is larger than ${THEME_LIMITS.maxCssBytes / (1024 * 1024)} MB; MindOs refuses it.`)
      return
    }
    throw error
  }
  if (!css) errors.push(`The theme.css attached to release ${code(tag)} could not be downloaded (404).`)
  else {
    const text = decodeUtf8(css)
    if (text === null) errors.push(`The theme.css attached to release ${code(tag)} is not valid UTF-8; MindOs refuses it.`)
    else if (text.trim() === '') errors.push(`The theme.css attached to release ${code(tag)} is empty.`)
    else if (/url\(\s*["']?\s*(https?:)?\/\//i.test(text.replace(/\/\*[\s\S]*?\*\//g, ''))) {
      warnings.push('theme.css references network URLs. MindOs blocks them, so they won’t load; a reviewer will ask why they are there.')
    }
  }

  if (release.assets.includes(THEME_FILES.screenshot)) {
    try {
      const png = await github.getReleaseAsset(repo, tag, THEME_FILES.screenshot)
      if (png && !PNG_SIGNATURE.every((value, index) => png[index] === value)) errors.push(`The screenshot.png attached to release ${code(tag)} is not a PNG image.`)
      if (png && png.byteLength > THEME_LIMITS.maxScreenshotBytes) errors.push(`The screenshot.png attached to release ${code(tag)} is larger than 2 MB.`)
    } catch (error) {
      if (error instanceof GitHubFetchError && error.code === 'too-large') errors.push(`The screenshot.png attached to release ${code(tag)} is larger than 2 MB.`)
      else throw error
    }
  }
}

function parseJsonBytes(bytes) {
  const text = decodeUtf8(bytes)
  if (text === null) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

export function formatReport(result) {
  if (result.errors.length === 0 && result.inconclusive.length === 0 && result.skipped) return `ℹ️ ${result.warnings.join(' ')}`
  const lines = []
  if (result.errors.length > 0) lines.push('❌ Please fix the following, then push to this pull request (the checks run again):', '')
  else if (result.inconclusive.length > 0) lines.push('⏳ The automated checks could not be completed. Nothing below is a finding about your theme.', '')
  else lines.push(result.warnings.length > 0 ? '✅ The automated checks passed, with remarks.' : '✅ The automated checks passed.', '')
  lines.push(...result.errors.map((message) => `- ❌ ${message}`))
  lines.push(...result.inconclusive.map((message) => `- ⏳ ${message}`))
  lines.push(...result.warnings.map((message) => `- ⚠️ ${message}`))
  if (result.errors.length === 0 && result.inconclusive.length === 0) {
    lines.push('', 'Passing these checks means the theme is well-formed and installable, not that it is safe: a maintainer reviews every theme by hand before it is listed.')
  }
  const report = lines.join('\n').replace(/\n+$/, '')
  return report.length > MAX_REPORT_LENGTH ? `${report.slice(0, MAX_REPORT_LENGTH)}\n\n(Report truncated.)` : report
}

// --- Reading the pull request's file --------------------------------------------------

/** Reads a pull request file as data: a regular file (not a symlink) of at most `maxBytes`. */
export async function readPullRequestFile(path, maxBytes = 10 * 1024 * 1024) {
  if (!(await lstat(path)).isFile()) throw new Error(`${THEMES_FILE} is not a regular file`)
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const stats = await handle.stat()
    if (!stats.isFile()) throw new Error(`${THEMES_FILE} is not a regular file`)
    if (stats.size > maxBytes) throw new Error(`${THEMES_FILE} is larger than ${maxBytes} bytes`)
    const buffer = Buffer.alloc(stats.size)
    const { bytesRead } = await handle.read(buffer, 0, stats.size, 0)
    return buffer.subarray(0, bytesRead).toString('utf8')
  } finally {
    await handle.close()
  }
}

// --- GitHub reader (CI) ----------------------------------------------------------------

/** https on GitHub's own hosts only (redirects included). */
export function isAllowedGitHubUrl(value) {
  let url
  try {
    url = new URL(value)
  } catch {
    return false
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || (url.port !== '' && url.port !== '443')) return false
  const host = url.hostname.toLowerCase()
  return host === 'github.com' || host === 'api.github.com' || host === 'raw.githubusercontent.com' || host.endsWith('.githubusercontent.com')
}

const describeUrl = (value) => {
  try {
    const url = new URL(value)
    return `${url.host}${url.pathname}`
  } catch {
    return 'an invalid address'
  }
}

function withDeadline(promise, signal, url) {
  const timeout = () => new GitHubFetchError(`${describeUrl(url)} did not answer in time`, { code: 'timeout' })
  if (signal.aborted) return Promise.reject(timeout())
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(timeout())
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error) => {
        signal.removeEventListener('abort', onAbort)
        reject(signal.aborted ? timeout() : error instanceof GitHubFetchError ? error : new GitHubFetchError(`${describeUrl(url)}: ${error?.message ?? error}`, { code: 'network' }))
      }
    )
  })
}

const discard = (response) => response.body?.cancel().catch(() => {})

async function readBounded(response, maxBytes, signal, url) {
  const tooLarge = () => new GitHubFetchError(`${describeUrl(url)} is larger than ${maxBytes} bytes`, { code: 'too-large' })
  const declared = response.headers.get('content-length')
  if (declared !== null && /^\d+$/.test(declared.trim()) && Number(declared) > maxBytes) {
    await discard(response)
    throw tooLarge()
  }
  if (!response.body) return new Uint8Array(0)
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await withDeadline(reader.read(), signal, url)
      if (done) break
      total += value.byteLength
      if (total > maxBytes) throw tooLarge()
      chunks.push(value)
    }
  } catch (error) {
    await reader.cancel().catch(() => {})
    throw error
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

/** GitHub's answer to "too many requests": 429, or 403 with no remaining quota / a Retry-After. */
export function isRateLimited(status, headers) {
  if (status === 429) return true
  return status === 403 && (headers.get('x-ratelimit-remaining') === '0' || headers.get('retry-after') !== null)
}

/**
 * @param {string | undefined} token
 * @param {typeof fetch} [fetchImpl]
 * @param {{ timeoutMs?: number, maxDownloadBytes?: number, maxApiBytes?: number }} [options]
 * @returns {GitHubReader}
 */
export function createGitHubReader(token, fetchImpl = fetch, options = {}) {
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS
  const maxDownloadBytes = options.maxDownloadBytes ?? MAX_DOWNLOAD_BYTES
  const maxApiBytes = options.maxApiBytes ?? MAX_API_BYTES

  /** GET with checked redirects; null for 404; throws GitHubFetchError otherwise. */
  const get = async (url, maxBytes, accept) => {
    const signal = AbortSignal.timeout(timeoutMs)
    let current = url
    for (let hop = 0; ; hop++) {
      if (!isAllowedGitHubUrl(current)) throw new GitHubFetchError(`refused to contact ${describeUrl(current)}`, { code: 'blocked-url' })
      const toApi = new URL(current).hostname.toLowerCase() === 'api.github.com'
      const headers = {
        'User-Agent': 'mindos-community-themes-validator',
        ...(accept ? { Accept: accept } : {}),
        ...(toApi && token ? { Authorization: `Bearer ${token}` } : {})
      }
      const response = await withDeadline(Promise.resolve().then(() => fetchImpl(current, { headers, redirect: 'manual', signal })), signal, current)
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        await discard(response)
        const location = response.headers.get('location')
        if (!location || hop >= MAX_REDIRECTS) throw new GitHubFetchError(`${describeUrl(current)}: too many or invalid redirects`, { code: 'http', status: response.status })
        current = new URL(location, current).href
        continue
      }
      if (response.status === 404) {
        await discard(response)
        return null
      }
      if (isRateLimited(response.status, response.headers)) {
        await discard(response)
        throw new GitHubFetchError(`${describeUrl(current)}: rate limited`, { code: 'rate-limited', status: response.status })
      }
      if (response.status < 200 || response.status > 299) {
        await discard(response)
        throw new GitHubFetchError(`${describeUrl(current)}: HTTP ${response.status}`, { code: 'http', status: response.status })
      }
      if (response.status === 204) {
        await discard(response)
        return new Uint8Array(0)
      }
      return readBounded(response, maxBytes, signal, current)
    }
  }

  const api = async (path) => {
    const bytes = await get(`https://api.github.com${path}`, maxApiBytes, 'application/vnd.github+json')
    if (bytes === null) return null
    if (bytes.byteLength === 0) return {}
    try {
      return JSON.parse(new TextDecoder().decode(bytes))
    } catch {
      throw new GitHubFetchError(`api.github.com${path}: response is not JSON`, { code: 'invalid-response' })
    }
  }
  const raw = (url) => get(url, maxDownloadBytes)

  return {
    async getRepo(repo) {
      const data = await api(`/repos/${repo}`)
      return data ? { private: Boolean(data.private), archived: Boolean(data.archived), hasIssues: Boolean(data.has_issues) } : null
    },
    async isOrgMember(org, user) {
      return Boolean(await api(`/orgs/${encodeURIComponent(org)}/public_members/${encodeURIComponent(user)}`))
    },
    getHeadFile: (repo, path) => raw(`https://raw.githubusercontent.com/${repo}/HEAD/${path.split('/').map(encodeURIComponent).join('/')}`),
    async getRelease(repo, tag) {
      const data = await api(`/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`)
      if (!data) return null
      const assets = Array.isArray(data.assets) ? data.assets.map((asset) => asset?.name).filter((name) => typeof name === 'string') : []
      return { draft: Boolean(data.draft), assets }
    },
    getReleaseAsset: (repo, tag, name) => raw(`https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`),
    async hasLicense(repo) {
      return Boolean(await api(`/repos/${repo}/license`))
    }
  }
}

// --- CLI ---------------------------------------------------------------------------------

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const env = process.env
  const readOptional = (path) => readFile(path, 'utf8').catch(() => '')
  let result
  let prThemesText = null
  try {
    prThemesText = await readPullRequestFile(join(env.PR_DIR ?? '.', THEMES_FILE))
  } catch {
    result = { errors: [`${code(THEMES_FILE)} in the pull request must be a regular file (not a link) of at most 10 MiB.`], warnings: [], inconclusive: [], entry: null, skipped: false }
  }
  if (prThemesText !== null) {
    const base = await readRegistryFolder(env.BASE_DIR ?? '.')
    result = await validateSubmission({
      baseThemesText: base.themesText ?? '[]',
      prThemesText,
      removedText: base.removedText,
      deprecationsText: base.deprecationsText,
      changedFiles: (env.CHANGED_FILES ?? '').split('\n').map((line) => line.trim()).filter(Boolean),
      prAuthor: env.PR_AUTHOR ?? '',
      prBody: env.PR_BODY_FILE ? await readOptional(env.PR_BODY_FILE) : '',
      github: createGitHubReader(env.GITHUB_TOKEN)
    })
  }
  const report = formatReport(result)
  console.log(report)
  if (env.REPORT_FILE) await writeFile(env.REPORT_FILE, report)
  process.exit(result.errors.length > 0 || result.inconclusive.length > 0 ? 1 : 0)
}

export { DEPRECATIONS_FILE, REMOVED_FILE, THEMES_FILE }
