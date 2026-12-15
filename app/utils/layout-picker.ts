// Drawings for an inspector enum named layout or style.
// The key is the enum value alone, so two sections that share a value share the drawing.
// A value with no drawing is a text label, so a new layout still appears.

export const LAYOUT_SCHEMATIC_WIDTH = 32
export const LAYOUT_SCHEMATIC_HEIGHT = 20

export type LayoutMark =
  | { k: 'rect'; x: number; y: number; w: number; h: number; fill?: boolean }
  | { k: 'line'; x1: number; y1: number; x2: number; y2: number }
  | { k: 'circle'; cx: number; cy: number; r: number; fill?: boolean }

export interface LayoutSegment {
  value: string
  label: string
  schematic: readonly LayoutMark[] | null
}

function rect(x: number, y: number, w: number, h: number, fill = false): LayoutMark {
  return { k: 'rect', x, y, w, h, ...(fill ? { fill: true } : {}) }
}

function line(x1: number, y1: number, x2: number, y2: number): LayoutMark {
  return { k: 'line', x1, y1, x2, y2 }
}

function circle(cx: number, cy: number, r: number, fill = false): LayoutMark {
  return { k: 'circle', cx, cy, r, ...(fill ? { fill: true } : {}) }
}

const LAYOUT_SCHEMATICS: Record<string, readonly LayoutMark[]> = {
  cover: [rect(1, 1, 30, 18), rect(3, 12, 14, 2, true), rect(3, 15.5, 9, 1.5, true)],
  split: [rect(17, 1, 14, 18), rect(2, 4, 12, 2, true), rect(2, 8, 9, 1.5, true), rect(2, 12, 8, 3)],
  text: [rect(4, 2, 24, 2.5, true), rect(6, 6.5, 20, 1.5, true), rect(8, 10, 16, 1.5, true), rect(11, 14, 10, 3)],
  'image-left': [rect(1, 1, 13, 18), rect(16, 5, 14, 2, true), rect(16, 9, 11, 1.5, true), rect(16, 13, 8, 1.5, true)],
  'image-right': [rect(18, 1, 13, 18), rect(2, 5, 13, 2, true), rect(2, 9, 11, 1.5, true), rect(2, 13, 8, 1.5, true)],
  boxes: [rect(1, 3, 9, 14), rect(11.5, 3, 9, 14), rect(22, 3, 9, 14), rect(3, 6, 5, 2, true), rect(13.5, 6, 5, 2, true), rect(24, 6, 5, 2, true)],
  plain: [rect(2, 7, 6, 3, true), line(11, 3, 11, 17), rect(13, 7, 6, 3, true), line(21, 3, 21, 17), rect(24, 7, 6, 3, true)],
  band: [rect(1, 3, 30, 14), rect(4, 8, 6, 3, true), rect(13, 8, 6, 3, true), rect(22, 8, 6, 3, true)],
  cards: [
    rect(1, 1, 14, 8),
    rect(3, 6, 8, 1.5, true),
    rect(17, 1, 14, 8),
    rect(19, 6, 8, 1.5, true),
    rect(1, 11, 14, 8),
    rect(3, 16, 8, 1.5, true),
    rect(17, 11, 14, 8),
    rect(19, 16, 8, 1.5, true),
  ],
  overlay: [rect(1, 1, 30, 18), line(1, 12, 31, 12), rect(3, 14, 14, 2, true)],
  rows: [rect(2, 1, 12, 2.5, true), line(1, 6, 31, 6), rect(2, 7.5, 16, 2.5, true), line(1, 12.5, 31, 12.5), rect(2, 14, 14, 2.5, true), line(1, 18.5, 31, 18.5)],
  panel: [rect(1, 1, 30, 18), rect(6, 4, 20, 12)],
  grid: [rect(1, 1, 14, 8), rect(17, 1, 14, 8), rect(1, 11, 14, 8), rect(17, 11, 14, 8)],
  mosaic: [rect(1, 1, 18, 18), rect(21, 1, 10, 8), rect(21, 11, 10, 8)],
  columns: [rect(2, 8, 8, 11), rect(12, 2, 8, 17), rect(22, 5, 8, 14)],
  picker: [rect(6, 1, 20, 5), rect(6, 7.5, 20, 5, true), rect(6, 14, 20, 5)],
  list: [circle(4, 4, 2), rect(8, 3, 16, 2, true), circle(4, 10, 2), rect(8, 9, 18, 2, true), circle(4, 16, 2), rect(8, 15, 12, 2, true)],
  plans: [rect(1, 4, 9, 14), rect(11.5, 2, 9, 16), rect(22, 4, 9, 14), rect(13.5, 5, 5, 2, true)],
  names: [rect(2, 3, 16, 2, true), rect(2, 9, 22, 2, true), rect(2, 15, 12, 2, true)],
  feature: [rect(2, 1, 28, 18), rect(6, 5, 14, 2, true), rect(6, 9, 18, 2, true), rect(6, 13, 10, 2, true)],
  strip: [rect(1, 5, 9, 10), rect(11.5, 5, 9, 10), rect(22, 5, 9, 10)],
  steps: [line(5, 10, 27, 10), circle(5, 10, 2.5, true), circle(16, 10, 2.5), circle(27, 10, 2.5)],
  milestones: [line(3, 13, 29, 13), circle(6, 13, 1.75, true), circle(16, 13, 1.75, true), circle(26, 13, 1.75, true), rect(3, 3, 6, 2, true), rect(13, 3, 6, 2, true), rect(23, 3, 6, 2, true)],
  agenda: [rect(1, 1, 8, 5), rect(11, 1, 18, 5, true), rect(1, 7.5, 8, 5), rect(11, 7.5, 16, 5, true), rect(1, 14, 8, 5), rect(11, 14, 20, 5, true)],
  contained: [rect(4, 2, 24, 16), rect(6, 4, 9, 12), rect(17, 6, 8, 2, true), rect(17, 10, 6, 1.5, true)],
  bleed: [rect(0, 2, 32, 16), rect(2, 6, 10, 2, true), rect(2, 10, 8, 1.5, true)],
  overlap: [rect(1, 1, 30, 18), rect(8, 8, 16, 9), rect(10, 10, 10, 2, true), rect(10, 13.5, 8, 1.5, true)],
  accordion: [rect(1, 1, 30, 5), rect(26, 2.5, 2, 2, true), rect(1, 7.5, 30, 5), rect(3, 9, 14, 1.5, true), rect(1, 14, 30, 5), rect(26, 15.5, 2, 2, true)],
  '1:1': [rect(1, 2, 14, 16), rect(17, 2, 14, 16)],
  '2:1': [rect(1, 2, 20, 16), rect(23, 2, 8, 16)],
  '1:2': [rect(1, 2, 8, 16), rect(11, 2, 20, 16)],
  '1:1:1': [rect(1, 2, 9, 16), rect(11.5, 2, 9, 16), rect(22, 2, 9, 16)],
  '1:2:1': [rect(1, 2, 7, 16), rect(9, 2, 14, 16), rect(24, 2, 7, 16)],
  '1:1:1:1': [rect(1, 2, 6.5, 16), rect(8.7, 2, 6.5, 16), rect(16.4, 2, 6.5, 16), rect(24.1, 2, 6.5, 16)],
}

/** Title case for a raw enum value, used when the field has no friendlier name. */
export function layoutValueLabel(value: string): string {
  return value.replace(/-/g, ' ').replace(/(^|\s)\p{L}/gu, (letter) => letter.toUpperCase())
}

/** An enum named layout or style. Other enums stay a menu. */
export function isLayoutPickerField(field: { kind: string; name: string }): boolean {
  return field.kind === 'enum' && (field.name === 'layout' || field.name === 'style')
}

/** The drawing for one enum value, or null when the picker should show text only. */
export function layoutSchematic(value: string): readonly LayoutMark[] | null {
  return LAYOUT_SCHEMATICS[value] ?? null
}

/** One segment per schema option, in that order. The drawing depends only on the value. */
export function layoutPickerSegments(options: readonly string[], labelFor: (value: string) => string = layoutValueLabel): LayoutSegment[] {
  return options.map((value) => ({
    value,
    label: labelFor(value),
    schematic: layoutSchematic(value),
  }))
}
