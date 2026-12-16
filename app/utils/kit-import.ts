import { api } from './api'

export async function importKitPictures(key: string, pictureKeys: string[]): Promise<Record<string, string>> {
  const mediaIds: Record<string, string> = {}
  for (let i = 0; i < pictureKeys.length; i += 20) {
    const data = await api<{ media_ids: Record<string, string> }>('/kits/import', {
      method: 'POST',
      body: { key, media: pictureKeys.slice(i, i + 20), reason: 'Imported pictures from a site kit' },
    })
    Object.assign(mediaIds, data.media_ids)
  }
  return mediaIds
}
