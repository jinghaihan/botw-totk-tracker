import type { CatalogPoint, GameId, PointStatus } from '@/domain/game'
import { explorationIcons, pointIconName } from './category-icons'
import { isExChest } from './chests'

export function mapMarkerSvg(game: GameId, point: CatalogPoint, status: PointStatus) {
  const color = status === 'complete' ? '#a89e84' : '#d8bd7f'
  const { body } = explorationIcons.icons[pointIconName(game, point)]
  const badge = '<g class="atlas-marker-check" color="#d8bd7f" stroke="currentColor"><circle cx="24" cy="26" r="5.5" fill="#292b2c"/><path d="m21.5 26 1.5 1.5 3.5-3.5" fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></g>'
  const ex = isExChest(game, point) ? '<g class="atlas-marker-ex"><rect x="12" y="-3" width="20" height="12" rx="3" fill="#292b2c" stroke="currentColor"/><path d="M19.5 0H16v6h3.5M16 3h3M23 0l4 6m0-6-4 6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></g>' : ''
  return `<svg width="24" height="28" viewBox="0 0 30 34" aria-hidden="true" style="color:${color}"><g class="atlas-marker-body"><path d="M15 1 28 8v16l-13 8L2 24V8Z" fill="${status === 'complete' ? '#3e3b32' : '#292b2c'}" stroke="currentColor" stroke-width="1.5"/><g transform="translate(4.44 5.44) scale(.88)">${body}</g>${ex}</g>${status === 'complete' ? badge : ''}</svg>`
}
