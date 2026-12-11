import type { CatalogPoint, GameId, PointAnnotation, PointStatus } from '@/domain/game'
import { explorationIcons, pointIconName } from './category-icons'

export function mapMarkerSvg(game: GameId, point: CatalogPoint, status: PointStatus, discovered?: PointAnnotation['discovered'], symbolBody?: string) {
  const shrine = point.category === 'shrine'
  const color = shrine && status === 'complete' ? '#68b9ee' : shrine && discovered ? '#e4af56' : status === 'complete' ? '#a89e84' : '#d8bd7f'
  const body = symbolBody ?? explorationIcons.icons[pointIconName(game, point)].body
  const badge = `<g class="atlas-marker-check" color="${shrine ? color : '#d8bd7f'}" stroke="currentColor"><circle cx="24" cy="26" r="5.5" fill="#292b2c"/><path d="m21.5 26 1.5 1.5 3.5-3.5" fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></g>`
  return `<svg width="24" height="28" viewBox="0 0 30 34" aria-hidden="true" data-shrine-state="${shrine ? status === 'complete' ? 'complete' : discovered ? 'discovered' : 'undiscovered' : ''}" style="color:${color}"><g class="atlas-marker-body"><path d="M15 1 28 8v16l-13 8L2 24V8Z" fill="${status === 'complete' ? '#3e3b32' : '#292b2c'}" stroke="currentColor" stroke-width="1.5"/><g transform="translate(4.44 5.44) scale(.88)">${body}</g></g>${status === 'complete' ? badge : ''}</svg>`
}
