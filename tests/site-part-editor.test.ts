import { describe, expect, it } from 'vitest'
import { sitePartSaveReason } from '../app/utils/site-parts'

describe('sitePartSaveReason', () => {
  it('names the kind, and the label when it is not the kind', () => {
    expect(sitePartSaveReason('header', 'Header', false)).toBe('Saved header in the site-part editor')
    expect(sitePartSaveReason('footer', 'Footer', false)).toBe('Saved footer in the site-part editor')
    expect(sitePartSaveReason('banner', 'Banner', false)).toBe('Saved banner in the site-part editor')
    expect(sitePartSaveReason('footer', 'Main footer', false)).toBe('Saved footer "Main footer" in the site-part editor')
    expect(sitePartSaveReason('menu', 'Main menu', false)).toBe('Saved menu "Main menu" in the site-part editor')
    expect(sitePartSaveReason('banner', 'Top strip', false)).toBe('Saved banner "Top strip" in the site-part editor')
    expect(sitePartSaveReason('menu', undefined, false)).toBe('Saved menu in the site-part editor')
    expect(sitePartSaveReason('footer', '  Footer  ', false)).toBe('Saved footer in the site-part editor')
  })

  it('says autosave when the save was automatic', () => {
    expect(sitePartSaveReason('header', 'Header', true)).toBe('Autosaved header in the site-part editor')
    expect(sitePartSaveReason('footer', 'Main footer', true)).toBe('Autosaved footer "Main footer" in the site-part editor')
  })
})
