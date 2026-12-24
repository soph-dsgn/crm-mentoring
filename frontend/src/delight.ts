// «Приятные мелочи»: one gate for every decorative effect. An effect never blocks the action that
// caused it, plays only when the user keeps «Праздничные эффекты» on and the system does not ask
// for reduced motion, and each kind is rate-limited so it does not get tiresome.

let effectsEnabled = true

export function configureDelight(options: { enabled: boolean }) {
  effectsEnabled = options.enabled
}

const prefersReducedMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

/** Decoration (celebrations, easter eggs, ornamental motion) is allowed right now. */
export const decorationAllowed = () => effectsEnabled && !prefersReducedMotion()

const lastShown = new Map<string, number>()

/** True at most once per `intervalMs` for the given key. */
export function allowOnce(key: string, intervalMs: number, now = Date.now()) {
  const previous = lastShown.get(key)
  if (previous !== undefined && now - previous < intervalMs) return false
  lastShown.set(key, now)
  return true
}

const CONFETTI_INTERVAL_MS = 60_000
const COLORS = ['#f2c94c', '#6d8fd6', '#eb7f6f', '#7fc8a9', '#b59ce6']

/** A short burst of confetti on one temporary canvas; at most once a minute. */
export function confetti(origin?: { x: number; y: number }) {
  if (!decorationAllowed() || !allowOnce('confetti', CONFETTI_INTERVAL_MS)) return
  const canvas = document.createElement('canvas')
  canvas.className = 'delight-canvas'
  canvas.setAttribute('aria-hidden', 'true')
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  const width = window.innerWidth
  const height = window.innerHeight
  canvas.width = width * ratio
  canvas.height = height * ratio
  document.body.appendChild(canvas)
  const context = canvas.getContext('2d')
  if (!context) { canvas.remove(); return }
  context.scale(ratio, ratio)
  const startX = origin?.x ?? width / 2
  const startY = origin?.y ?? height / 3
  const pieces = Array.from({ length: 90 }, (_, index) => {
    const angle = Math.random() * Math.PI * 2
    const speed = 4 + Math.random() * 7
    return { x: startX, y: startY, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 5, size: 4 + Math.random() * 5, spin: Math.random() * 6, color: COLORS[index % COLORS.length] }
  })
  const duration = 1600
  const started = performance.now()
  const frame = (time: number) => {
    const elapsed = time - started
    context.clearRect(0, 0, width, height)
    context.globalAlpha = Math.max(0, 1 - elapsed / duration)
    for (const piece of pieces) {
      piece.vy += 0.25
      piece.vx *= 0.99
      piece.x += piece.vx
      piece.y += piece.vy
      context.save()
      context.translate(piece.x, piece.y)
      context.rotate(piece.spin * elapsed / 400)
      context.fillStyle = piece.color
      context.fillRect(-piece.size / 2, -piece.size / 4, piece.size, piece.size / 2)
      context.restore()
    }
    if (elapsed < duration) requestAnimationFrame(frame)
    else canvas.remove()
  }
  requestAnimationFrame(frame)
}
