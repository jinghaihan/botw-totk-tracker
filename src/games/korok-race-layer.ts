import type { ProgressRow } from '@/domain/exploration'
import * as L from 'leaflet'
import { worldToMap } from '@/domain/coordinates'
import { tr } from '@/modules/i18n'
import '@/assets/korok-races.css'

export class KorokRaceLayer {
  private layer = L.layerGroup()
  private renderer: L.SVG

  constructor(private map: L.Map, private select: (id: string) => void) {
    this.renderer = L.svg({ pane: map.getPane('route-lines') ? 'route-lines' : 'overlayPane', padding: 0.3 })
    this.layer.addTo(map)
  }

  draw(rows: ProgressRow[], selectedId?: string) {
    this.layer.clearLayers()
    const bounds = this.map.getBounds().pad(0.15)
    for (const { point, status } of rows) {
      if (!point.korokRace)
        continue
      const selected = point.id === selectedId
      const start = worldToMap(point.korokRace.start)
      if (!selected && (this.map.getZoom() < 6 || !bounds.contains(start)))
        continue
      const label = document.createElement('span')
      label.textContent = `${point.name} · ${tr('race.start')}`
      const goal = worldToMap(point.korokRace.goal)
      // Zelda Dungeon uses one seed marker plus a white path, with no second collectible icon.
      // https://github.com/zeldadungeon/maps/blob/develop/src/common/ZDMarker.ts
      const path = L.polyline([start, goal], { renderer: this.renderer, color: '#ffffff', weight: 3, opacity: status === 'complete' ? 0.5 : 1 }).addTo(this.layer)
      path.bindTooltip(label, { sticky: true, className: 'korok-race-label' })
      path.on('click', () => this.select(point.id))
      const element = path.getElement()
      if (element) {
        element.setAttribute('data-race-start', point.id)
        element.setAttribute('aria-label', label.textContent)
      }
      if (!selected)
        continue
      L.tooltip({ permanent: true, direction: 'top', offset: [0, -8], className: 'korok-race-label' })
        .setLatLng(start)
        .setContent(label)
        .addTo(this.layer)
      L.tooltip({ permanent: true, direction: 'bottom', offset: [0, 20], className: 'korok-race-label' })
        .setLatLng(goal)
        .setContent(tr('race.goal'))
        .addTo(this.layer)
    }
  }
}
