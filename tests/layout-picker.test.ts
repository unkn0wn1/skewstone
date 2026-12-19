import { describe, expect, it } from 'vitest'
import { blockCatalog, fieldsForBlock } from '../app/utils/block-fields'
import {
  LAYOUT_SCHEMATIC_HEIGHT,
  LAYOUT_SCHEMATIC_WIDTH,
  isLayoutPickerField,
  layoutPickerSegments,
  layoutSchematic,
  type LayoutMark,
} from '../app/utils/layout-picker'

function inside(mark: LayoutMark): boolean {
  if (mark.k === 'rect') {
    return mark.x >= 0 && mark.y >= 0 && mark.x + mark.w <= LAYOUT_SCHEMATIC_WIDTH && mark.y + mark.h <= LAYOUT_SCHEMATIC_HEIGHT
  }
  if (mark.k === 'line') {
    return [mark.x1, mark.x2].every((n) => n >= 0 && n <= LAYOUT_SCHEMATIC_WIDTH) && [mark.y1, mark.y2].every((n) => n >= 0 && n <= LAYOUT_SCHEMATIC_HEIGHT)
  }
  return mark.cx - mark.r >= 0 && mark.cx + mark.r <= LAYOUT_SCHEMATIC_WIDTH && mark.cy - mark.r >= 0 && mark.cy + mark.r <= LAYOUT_SCHEMATIC_HEIGHT
}

describe('layout picker', () => {
  it('follows each layout enum, in schema order, and reuses one drawing per value', () => {
    const seen = new Map<string, readonly LayoutMark[] | null>()
    const layouts = blockCatalog().flatMap((block) => {
      const field = fieldsForBlock(block.type).find((item) => item.name === 'layout')
      return field ? [{ type: block.type, field }] : []
    })
    expect(layouts.map((row) => row.type).sort()).toEqual(
      ['CallToAction', 'CardGrid', 'FAQ', 'Gallery', 'Hero', 'ImpactTiers', 'PageList', 'Pricing', 'Stats', 'Team', 'Testimonials', 'TextAndImage', 'Timeline'].sort(),
    )

    for (const { type, field } of layouts) {
      expect(isLayoutPickerField(field), type).toBe(true)
      const segments = layoutPickerSegments(field.options ?? [])
      expect(segments.map((segment) => segment.value), type).toEqual(field.options)
      for (const segment of segments) {
        expect(segment.schematic, `${type} ${segment.value}`).not.toBeNull()
        expect(segment.schematic!.length, `${type} ${segment.value}`).toBeGreaterThan(0)
        expect(segment.schematic!.every(inside), `${type} ${segment.value}`).toBe(true)
        const prior = seen.get(segment.value)
        if (prior) expect(segment.schematic, segment.value).toBe(prior)
        else seen.set(segment.value, segment.schematic)
        expect(segment.schematic).toBe(layoutSchematic(segment.value))
      }
    }
  })

  it('keeps the drawing when the visible name is supplied separately', () => {
    const segments = layoutPickerSegments(['band', 'plain'], (value) => (value === 'band' ? 'Centred band' : 'Plain'))
    expect(segments.map((segment) => segment.label)).toEqual(['Centred band', 'Plain'])
    expect(segments[0]!.schematic).toBe(layoutSchematic('band'))
    expect(segments[1]!.schematic).toBe(layoutSchematic('plain'))
  })

  it('draws each text-and-image style from the schema', () => {
    const style = fieldsForBlock('TextAndImage').find((field) => field.name === 'style')!
    expect(isLayoutPickerField(style)).toBe(true)
    const segments = layoutPickerSegments(style.options ?? [])
    expect(segments.map((segment) => segment.value)).toEqual(['contained', 'bleed', 'overlap'])
    for (const segment of segments) {
      expect(segment.schematic, segment.value).not.toBeNull()
      expect(segment.schematic!.every(inside), segment.value).toBe(true)
    }
  })

  it('falls back to a text label when a value has no drawing', () => {
    const style = fieldsForBlock('ButtonGroup').find((field) => field.name === 'buttons')!.item!.find((field) => field.name === 'style')!
    expect(isLayoutPickerField(style)).toBe(true)
    expect(layoutPickerSegments(style.options ?? [])).toEqual([
      { value: 'primary', label: 'Primary', schematic: null },
      { value: 'secondary', label: 'Secondary', schematic: null },
    ])
    expect(layoutPickerSegments(['not-a-layout'])).toEqual([{ value: 'not-a-layout', label: 'Not A Layout', schematic: null }])
    expect(layoutSchematic('not-a-layout')).toBeNull()
  })

  it('leaves other enums as ordinary fields', () => {
    const hero = fieldsForBlock('Hero')
    expect(isLayoutPickerField(hero.find((field) => field.name === 'mode')!)).toBe(false)
    expect(isLayoutPickerField(hero.find((field) => field.name === 'tone')!)).toBe(false)
    expect(isLayoutPickerField(hero.find((field) => field.name === 'size')!)).toBe(false)
    expect(isLayoutPickerField(fieldsForBlock('CardGrid').find((field) => field.name === 'columns')!)).toBe(false)
    expect(isLayoutPickerField({ kind: 'text', name: 'layout' })).toBe(false)
    expect(isLayoutPickerField({ kind: 'enum', name: 'background' })).toBe(false)
  })
})
