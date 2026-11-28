export interface Point {
  x: number
  y: number
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2
}

/** The points a cursor passes through moving from `from` to `to` in `steps`, eased in and out. */
export function easedPath(from: Point, to: Point, steps: number): Point[] {
  const count = Math.max(1, Math.round(steps))
  return Array.from({ length: count }, (_, index) => {
    const t = easeInOut((index + 1) / count)
    return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }
  })
}
