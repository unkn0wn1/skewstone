import { describe, expect, it } from 'vitest'
import { freezeViewportUnits } from '../app/utils/preview-viewport'

describe('preview viewport units', () => {
  it('pins vh, svh, dvh and lvh to the device height and leaves vw alone', () => {
    const css = '.hero-full{min-height:100vh;min-height:100svh}.hero{min-height:min(70vh,36rem)}.film{max-height:calc(100dvh - 2rem)}.wide{width:100vw}'
    expect(freezeViewportUnits(css, 800)).toBe(
      '.hero-full{min-height:800px;min-height:800px}.hero{min-height:min(560px,36rem)}.film{max-height:calc(800px - 2rem)}.wide{width:100vw}',
    )
  })

  it('rewrites a later device height from the original units, not from already pinned pixels', () => {
    expect(freezeViewportUnits('min-height:100svh', 844)).toBe('min-height:844px')
    expect(freezeViewportUnits('min-height:50vh', 844)).toBe('min-height:422px')
  })
})
