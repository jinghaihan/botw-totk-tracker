import type { CatalogPoint } from '@/domain/game'
import paths from './korok-images.json'

const wiki = 'https://www.zeldadungeon.net/wiki/images/'
const imagePaths: Readonly<Record<string, string>> = paths

export function korokImage(point: Pick<CatalogPoint, 'id' | 'category'>) {
  const path = point.category === 'korok' && imagePaths[point.id]
  if (!path)
    return
  // MediaWiki thumbnails wrap the original path in thumb/…/{width}px-{filename}.
  const original = path.startsWith('thumb/') ? wiki + path.slice(6, path.lastIndexOf('/')) : undefined
  return { preview: wiki + path, original }
}
