export type Zoom = { mode: 'width' | 'page' | 'custom'; scale: number }
type Size = { width: number; height: number }

export const MIN_SCALE = 0.25
export const MAX_SCALE = 5
const STEPS = [0.25, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]

/** Scale that fits `content` into `box` by width or as a whole page, or the custom value. */
export function effectiveScale(zoom: Zoom, content: Size, box: Size): number {
  if (zoom.mode === 'custom') return zoom.scale
  const byWidth = box.width / content.width
  const value = zoom.mode === 'width' ? byWidth : Math.min(byWidth, box.height / content.height)
  return Math.max(MIN_SCALE, Math.min(MAX_SCALE, value))
}

/** Next zoom step up or down from the scale currently shown. */
export function stepZoom(current: number, direction: 1 | -1): Zoom {
  const next = direction > 0 ? STEPS.find(step => step > current + 0.001) ?? MAX_SCALE : [...STEPS].reverse().find(step => step < current - 0.001) ?? MIN_SCALE
  return { mode: 'custom', scale: next }
}
