import { describe, it, expect } from 'vitest'
import { computeTargetDimensions } from '@/lib/images'

describe('computeTargetDimensions', () => {
  it('leaves small images untouched', () => {
    expect(computeTargetDimensions(800, 600)).toEqual({ width: 800, height: 600 })
  })

  it('leaves an image exactly at the cap untouched', () => {
    expect(computeTargetDimensions(2000, 1500)).toEqual({ width: 2000, height: 1500 })
  })

  it('scales a landscape photo by its long edge', () => {
    expect(computeTargetDimensions(4000, 3000)).toEqual({ width: 2000, height: 1500 })
  })

  it('scales a portrait photo by its long edge', () => {
    expect(computeTargetDimensions(3000, 4000)).toEqual({ width: 1500, height: 2000 })
  })

  it('rounds to whole pixels', () => {
    expect(computeTargetDimensions(4608, 3072)).toEqual({ width: 2000, height: 1333 })
  })

  it('never returns a zero dimension for an extreme panorama', () => {
    const result = computeTargetDimensions(10000, 3)
    expect(result.width).toBe(2000)
    expect(result.height).toBeGreaterThanOrEqual(1)
  })

  it('honours a custom cap', () => {
    expect(computeTargetDimensions(4000, 2000, 1000)).toEqual({ width: 1000, height: 500 })
  })
})
