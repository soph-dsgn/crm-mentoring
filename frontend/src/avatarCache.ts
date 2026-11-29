/**
 * Avatars arrive as data URLs (up to ~250 KB). Used directly, the browser parses and decodes them
 * again on every mount, so they blink when a page changes. Each photo is turned into a blob URL
 * once and decoded ahead of time; recent avatars are also kept in localStorage and warmed up on
 * start, so the first page after a reload does not blink either.
 */

const PHOTO = /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=]+$/i
const MEMORY_LIMIT = 400
const INDEX_KEY = 'kuratorskaya.avatars'
const ENTRY_PREFIX = 'kuratorskaya.avatar.'
// localStorage holds about 5 MB of UTF-16 text; avatars may use roughly half of it.
const STORAGE_BUDGET = 2_500_000

const urls = new Map<string, string>()
const valid = new Map<string, boolean>()

export function isPhoto(photo: string): boolean {
  if (!photo) return false
  let result = valid.get(photo)
  if (result === undefined) {
    result = PHOTO.test(photo)
    valid.set(photo, result)
    if (valid.size > MEMORY_LIMIT) valid.delete(valid.keys().next().value as string)
  }
  return result
}

function toBlob(photo: string): Blob {
  const [header, data] = photo.split(',', 2)
  const type = header.slice(5, header.indexOf(';'))
  const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0))
  return new Blob([bytes], { type })
}

/** A stable, pre-decoded URL for the photo; falls back to the data URL where blobs are unavailable. */
export function avatarUrl(photo: string): string {
  if (!isPhoto(photo)) return ''
  const cached = urls.get(photo)
  if (cached) {
    urls.delete(photo); urls.set(photo, cached)
    return cached
  }
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function' || typeof Blob === 'undefined') return photo
  let url: string
  try { url = URL.createObjectURL(toBlob(photo)) } catch { return photo }
  urls.set(photo, url)
  if (typeof Image !== 'undefined') { const image = new Image(); image.src = url; void image.decode?.().catch(() => undefined) }
  if (urls.size > MEMORY_LIMIT) {
    const [oldest, oldUrl] = urls.entries().next().value as [string, string]
    urls.delete(oldest); URL.revokeObjectURL(oldUrl)
  }
  return url
}

function storage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

function readIndex(store: Storage): string[] {
  try { const value: unknown = JSON.parse(store.getItem(INDEX_KEY) ?? '[]'); return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [] } catch { return [] }
}

type Remembered = { photo: string; version?: number }

function readEntry(store: Storage, ownerId: string): Remembered | null {
  const raw = store.getItem(ENTRY_PREFIX + ownerId)
  if (!raw) return null
  try { const value = JSON.parse(raw) as Remembered; return typeof value?.photo === 'string' ? value : null } catch { return null }
}

/** A remembered avatar, only if it belongs to the same profile version. */
export function rememberedAvatar(ownerId: string, version?: number): string {
  const store = storage()
  if (!store || !ownerId) return ''
  try { const entry = readEntry(store, ownerId); return entry && entry.version === version && isPhoto(entry.photo) ? entry.photo : '' } catch { return '' }
}

/** Remember the avatar of a person (student or user) in localStorage, most recent first. */
export function rememberAvatar(ownerId: string, photo: string, version?: number): void {
  const store = storage()
  if (!store || !ownerId) return
  const key = ENTRY_PREFIX + ownerId
  try {
    if (!isPhoto(photo)) {
      if (store.getItem(key) !== null) { store.removeItem(key); store.setItem(INDEX_KEY, JSON.stringify(readIndex(store).filter(id => id !== ownerId))) }
      return
    }
    const value = JSON.stringify({ photo, version } satisfies Remembered)
    if (store.getItem(key) === value) return
    const index = [ownerId, ...readIndex(store).filter(id => id !== ownerId)]
    let used = 0
    const kept: string[] = []
    for (const id of index) {
      const size = id === ownerId ? value.length : (store.getItem(ENTRY_PREFIX + id)?.length ?? 0)
      if (size && used + size <= STORAGE_BUDGET) { kept.push(id); used += size } else if (id !== ownerId) store.removeItem(ENTRY_PREFIX + id)
    }
    if (!kept.includes(ownerId)) return
    store.setItem(key, value)
    store.setItem(INDEX_KEY, JSON.stringify(kept))
  } catch {
    // Quota or privacy mode: the in-memory cache still prevents blinking within the session.
  }
}

/** Decode remembered avatars in the background right after start. */
export function warmUpAvatars(): void {
  const store = storage()
  if (!store) return
  try { for (const id of readIndex(store)) { const entry = readEntry(store, id); if (entry) avatarUrl(entry.photo) } } catch { /* nothing to warm up */ }
}

/** Drop remembered avatars, e.g. on logout from a shared computer. */
export function forgetAvatars(): void {
  const store = storage()
  if (!store) return
  try { for (const id of readIndex(store)) store.removeItem(ENTRY_PREFIX + id); store.removeItem(INDEX_KEY) } catch { /* ignore */ }
}
