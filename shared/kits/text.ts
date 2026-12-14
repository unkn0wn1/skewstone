// Rich text stored on a kit. The same helper the seeds used, so a paragraph is the document the editor stores.
import { richTextFromParagraphs, type RichTextDoc } from '../richtext'

export function textDoc(paragraphs: string[]): RichTextDoc {
  return richTextFromParagraphs(paragraphs)
}
