// Offline check of the whole theme registry: the three JSON files, every
// entry, as strictly as MindOs reads them plus the registry's own rules.
// No network, no dependencies.
//
//   node scripts/validate-registry.mjs [--dir <registry folder>]
//
// Run by validate-registry.yml on every pull request and push, and by
// validate-theme-entry.mjs as the first half of a submission check.
//
// MindOs itself DROPS a malformed entry and keeps the rest (one bad entry
// must not empty everyone's Browse list). The registry is stricter: anything
// MindOs would drop is an error here, so it never reaches main.
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { COMMUNITY_THEME_REGISTRY_FILES, FORBIDDEN_IN_TEXT, isReleaseVersion, parseCommunityThemeRegistry } from './lib/theme-rules.mjs'

export const THEMES_FILE = COMMUNITY_THEME_REGISTRY_FILES.themes
export const REMOVED_FILE = COMMUNITY_THEME_REGISTRY_FILES.removed
export const DEPRECATIONS_FILE = COMMUNITY_THEME_REGISTRY_FILES.deprecations
export const ENTRY_KEYS = ['id', 'name', 'author', 'description', 'repo', 'modes']
const REQUIRED_KEYS = ['id', 'name', 'author', 'description', 'repo']
/** Zero-width characters too (FORBIDDEN_IN_TEXT covers controls and bidi overrides). */
const INVISIBLE = /[​-‏⁠-⁤﻿]/

const UNSAFE_REPORT_TEXT = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁩﻿]/g

/**
 * Renders an untrusted value as a short inline code span for a report: one
 * line, no backticks (they would end the span and let the rest render as
 * Markdown, mentions included), no control or bidi characters, truncated.
 */
export function code(value, max = 80) {
  let text = typeof value === 'string' ? value : (JSON.stringify(value) ?? String(value))
  text = text.slice(0, max * 4).replace(UNSAFE_REPORT_TEXT, '�').replace(/`/g, "'")
  const chars = Array.from(text)
  if (chars.length > max) text = `${chars.slice(0, max).join('')}…`
  return text === '' ? '`""`' : `\`${text}\``
}

function parseJson(text, file, errors, expect) {
  if (text === null || text === undefined) return undefined
  let value
  try {
    value = JSON.parse(text)
  } catch (error) {
    errors.push(`${code(file)} is not valid JSON (${code(error.message, 120)}).`)
    return null
  }
  const ok = expect === 'list' ? Array.isArray(value) : value !== null && typeof value === 'object' && !Array.isArray(value)
  if (!ok) {
    errors.push(`${code(file)} must contain a JSON ${expect === 'list' ? 'list' : 'object'}.`)
    return null
  }
  return value
}

const label = (entry, index) => `${code(THEMES_FILE)} entry ${index + 1}${entry && typeof entry.id === 'string' ? ` (${code(entry.id)})` : ''}`

/**
 * Validates the registry files (text as read from disk; null = file absent,
 * allowed for the two optional files). Returns { errors, warnings, registry }.
 * @param {{ themesText: string | null, removedText?: string | null, deprecationsText?: string | null }} files
 */
export function validateRegistryFiles(files) {
  const errors = []
  const warnings = []
  if (files.themesText === null || files.themesText === undefined) {
    return { errors: [`${code(THEMES_FILE)} is missing.`], warnings, registry: null }
  }
  const themes = parseJson(files.themesText, THEMES_FILE, errors, 'list')
  const removed = parseJson(files.removedText ?? null, REMOVED_FILE, errors, 'list')
  const deprecations = parseJson(files.deprecationsText ?? null, DEPRECATIONS_FILE, errors, 'object')
  if (!themes) return { errors, warnings, registry: null }

  // Rules MindOs doesn't need but the registry keeps: known keys only, no invisible characters.
  themes.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return
    const unknown = Object.keys(entry).filter((key) => !ENTRY_KEYS.includes(key))
    if (unknown.length > 0) errors.push(`${label(entry, index)} has unknown properties ${unknown.map((key) => code(key)).join(', ')}. Allowed: ${ENTRY_KEYS.map((key) => code(key)).join(', ')}.`)
    for (const key of REQUIRED_KEYS) {
      if (typeof entry[key] === 'string' && (INVISIBLE.test(entry[key]) || FORBIDDEN_IN_TEXT.test(entry[key]))) {
        errors.push(`${label(entry, index)}: ${code(key)} contains control or invisible formatting characters.`)
      }
    }
  })

  // MindOs's own parser: every entry it would drop, and why.
  const parsed = parseCommunityThemeRegistry({ themes, removed: removed ?? undefined, deprecations: deprecations ?? undefined })
  if (!parsed.ok) return { errors: [...errors, parsed.error.message], warnings, registry: null }
  for (const issue of parsed.issues) {
    const match = /^community-themes\.json\[(\d+)\]/.exec(issue.path)
    const where = match ? label(themes[Number(match[1])], Number(match[1])) : code(issue.path.split('.')[0].split('[')[0])
    if (issue.code === 'removed') errors.push(`${where}: this id is in ${code(REMOVED_FILE)}. A removed theme can't be listed again.`)
    else if (issue.code === 'duplicate-id' || issue.code === 'duplicate-repo') errors.push(`${code(THEMES_FILE)}: ${issue.message}`)
    else errors.push(`${where}: ${issue.message}`)
  }

  // Deprecations: versions must be real release versions; an id nobody lists is probably a typo.
  const listedIds = new Set(themes.map((entry) => entry?.id))
  const removedIds = new Set((removed ?? []).map((entry) => entry?.id))
  for (const [id, versions] of Object.entries(deprecations ?? {})) {
    if (!Array.isArray(versions)) continue
    for (const version of versions) {
      if (!isReleaseVersion(version)) errors.push(`${code(DEPRECATIONS_FILE)}: ${code(id)} lists ${code(version)}, which is not a MAJOR.MINOR.PATCH version.`)
    }
    if (!listedIds.has(id) && !removedIds.has(id)) warnings.push(`${code(DEPRECATIONS_FILE)}: ${code(id)} is neither listed nor removed. Check the id.`)
  }
  for (const [index, entry] of (removed ?? []).entries()) {
    if (entry && typeof entry === 'object' && (typeof entry.reason !== 'string' || entry.reason.trim() === '')) {
      warnings.push(`${code(REMOVED_FILE)} entry ${index + 1} (${code(entry.id)}) has no "reason": users with the theme installed see it.`)
    }
  }
  return { errors, warnings, registry: parsed.registry }
}

/** Reads the three files from a folder (absent optional files = null). */
export async function readRegistryFolder(dir) {
  const read = (name) => readFile(join(dir, name), 'utf8').catch((error) => (error.code === 'ENOENT' ? null : Promise.reject(error)))
  return { themesText: await read(THEMES_FILE), removedText: await read(REMOVED_FILE), deprecationsText: await read(DEPRECATIONS_FILE) }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2)
  const index = args.indexOf('--dir')
  const dir = resolve(index >= 0 ? args[index + 1] : '.')
  const result = validateRegistryFiles(await readRegistryFolder(dir))
  for (const message of result.errors) console.log(`❌ ${message}`)
  for (const message of result.warnings) console.log(`⚠️ ${message}`)
  if (result.errors.length === 0) console.log(`✅ The registry is valid (${result.registry.themes.length} theme(s)).`)
  process.exit(result.errors.length > 0 ? 1 : 0)
}
