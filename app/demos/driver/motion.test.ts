import { describe, expect, it } from 'vitest'
import { easedPath } from './motion.ts'

describe('the cursor path between two points', () => {
  it('eases in and out, ending exactly on the target', () => {
    const path = easedPath({ x: 0, y: 0 }, { x: 100, y: 200 }, 4)

    expect(path).toEqual([
      { x: 12.5, y: 25 },
      { x: 50, y: 100 },
      { x: 87.5, y: 175 },
      { x: 100, y: 200 },
    ])
  })

  it('is a single jump when given one step', () => {
    expect(easedPath({ x: 5, y: 5 }, { x: 40, y: 60 }, 1)).toEqual([{ x: 40, y: 60 }])
  })
})
