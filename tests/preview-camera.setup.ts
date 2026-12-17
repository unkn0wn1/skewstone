// Unit tests must not launch Chromium. The image does, when this is left unset.
import sharp from 'sharp'
import { setPreviewCamera } from '../server/services/preview-camera'

setPreviewCamera(async (_html, width) => {
  const raw = Buffer.alloc(width * 8 * 3)
  for (let i = 0; i < raw.length; i++) raw[i] = (i * 17) % 251
  return sharp(raw, { raw: { width, height: 8, channels: 3 } }).png().toBuffer()
})
