import type { ProgressRow } from '@/domain/exploration'
import type { GameId } from '@/domain/game'
import * as L from 'leaflet'
import { worldToMap } from '@/domain/coordinates'
import { shrineState } from '@/domain/exploration'
import { mapMarkerSvg } from '@/games/map-marker'

export interface LandmarkLayerOptions {
  game: GameId
  pane?: string
  zIndex?: number
  onSelect: (id: string) => void
}

export class LandmarkLayer {
  private readonly map: L.Map
  private readonly game: GameId
  private readonly pane: string
  private readonly onSelect: (id: string) => void
  private readonly group = L.layerGroup()
  private readonly cache = new Map<string, { marker: L.Marker, content: string }>()

  constructor(map: L.Map, options: LandmarkLayerOptions) {
    this.map = map
    this.game = options.game
    this.pane = options.pane ?? 'map-landmarks'
    this.onSelect = options.onSelect
    if (!map.getPane(this.pane))
      map.createPane(this.pane).style.zIndex = String(options.zIndex ?? 480)
    this.group.addTo(map)
  }

  draw(rows: ProgressRow[], selectedId?: string) {
    const bounds = this.map.getBounds().pad(0.15)
    const visible = rows.filter(row => row.point.at && bounds.contains(worldToMap(row.point.at)))
    const visibleIds = new Set(visible.map(row => row.point.id))
    for (const [id, { marker }] of this.cache) {
      if (!visibleIds.has(id))
        this.group.removeLayer(marker)
    }
    for (const row of visible) {
      const { point, status } = row
      const selected = selectedId === point.id
      const html = mapMarkerSvg(this.game, point, status, shrineState(row) === 'discovered')
      const className = `map-marker map-landmark-marker ${status}${selected ? ' selected' : ''}`
      const content = className + html + point.name
      const cached = this.cache.get(point.id)
      if (cached?.content === content) {
        if (!this.group.hasLayer(cached.marker))
          cached.marker.addTo(this.group)
        const element = cached.marker.getElement()
        if (element)
          element.dataset.pointId = point.id
        continue
      }
      const marker = cached?.marker ?? L.marker(worldToMap(point.at!), { pane: this.pane })
      marker.setIcon(L.divIcon({ className, html, iconSize: [24, 28], iconAnchor: [12, 14] }))
      marker.options.title = point.name
      const label = document.createElement('span')
      label.textContent = point.name
      marker.unbindTooltip().bindTooltip(label, {
        permanent: point.category === 'village',
        direction: point.category === 'village' ? 'right' : 'top',
        className: 'map-landmark-label',
      })
      marker.off('click').on('click', (event) => {
        L.DomEvent.stopPropagation(event)
        this.onSelect(point.id)
      })
      marker.addTo(this.group)
      const element = marker.getElement()
      if (element) {
        element.title = point.name
        element.dataset.pointId = point.id
      }
      this.cache.set(point.id, { marker, content })
    }
  }

  attach() {
    if (!this.map.hasLayer(this.group))
      this.group.addTo(this.map)
  }

  detach() {
    this.group.remove()
  }

  clear() {
    this.group.clearLayers()
  }

  destroy() {
    this.group.remove()
    this.cache.clear()
  }
}
