import { syntaxCoreRange } from '../plugin-core-range'

/** A package that uses every template form added in core 0.3.1, plus an enum default. */

export function rowIndexFiles(): Record<string, string> {
  const manifest = {
    id: 'row-index',
    name: 'Row index',
    version: '1.0.0',
    sitebuilder: syntaxCoreRange,
    permissions: ['blocks'],
    csp: { img: [], frame: [], script: [], connect: [], font: [] },
    blocks: [{
      type: 'Index',
      v: 1,
      label: 'Index',
      category: 'Lists',
      props: {
        type: 'object',
        fields: {
          heading: { type: 'string', max: 80, required: true },
          tone: { type: 'enum', options: ['quiet', 'loud'], default: 'quiet' },
          photo: { type: 'image' },
          more: { type: 'link' },
          note: { type: 'richtext' },
          count: { type: 'number' },
          rows: {
            type: 'list',
            max: 8,
            item: {
              type: 'object',
              fields: {
                name: { type: 'string', max: 80, required: true },
                url: { type: 'link' },
              },
            },
          },
        },
      },
      template: 'index.html',
      example: {
        heading: 'Projects',
        tone: 'loud',
        photo: { media: 'med_00000000000000000000000001', alt: 'A dog' },
        more: { label: 'All work', href: '/work' },
        note: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A note' }] }] },
        count: 0,
        rows: [{ name: 'Ada', url: { label: 'Ada', href: '/ada' } }, { name: 'Bea' }],
      },
    }],
  }
  const template = `<section class="index tone-{{tone}} tail row-{{tone}}">
  <h2>{{heading}}</h2>
  {{#count}}<em>{{count}}</em>{{/count}}
  {{^count}}<small>None</small>{{/count}}
  {{#photo}}<figure>{{image photo}}</figure>{{/photo}}
  {{#note}}{{richtext note}}{{/note}}
  {{#more}}{{textlink more}}{{/more}}
  <ol>{{#rows}}<li>{{#url}}{{textlink url}}{{/url}}{{^url}}<span>{{name}}</span>{{/url}}</li>{{/rows}}</ol>
</section>
`
  return { 'plugin.json': `${JSON.stringify(manifest, null, 2)}\n`, 'index.html': template }
}
