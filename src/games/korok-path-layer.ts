import type { ProgressRow } from '@/domain/exploration'
import * as L from 'leaflet'
import { worldToMap } from '@/domain/coordinates'
import { tr } from '@/modules/i18n'
import '@/assets/korok-paths.css'

export class KorokPathLayer {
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
      if (!point.korokPath)
        continue
      const selected = point.id === selectedId
      const start = worldToMap(point.korokPath.points[0])
      if (!selected && (this.map.getZoom() < 6 || !bounds.intersects(L.latLngBounds(point.korokPath.points.map(worldToMap)))))
        continue
      const label = document.createElement('span')
      label.textContent = `${point.name} · ${tr(`${point.korokPath.kind}.start`)}`
      const goal = worldToMap(point.korokPath.points[point.korokPath.points.length - 1])
      // Zelda Dungeon uses one seed marker plus a white path, with no second collectible icon.
      // https://github.com/zeldadungeon/maps/blob/develop/src/common/ZDMarker.ts
      const path = L.polyline(point.korokPath.points.map(worldToMap), { renderer: this.renderer, color: '#ffffff', weight: 3, opacity: status === 'complete' ? 0.5 : 1 }).addTo(this.layer)
      path.bindTooltip(label, { sticky: true, className: 'korok-path-label' })
      path.on('click', () => this.select(point.id))
      const element = path.getElement()
      if (element) {
        element.setAttribute('data-korok-path', point.id)
        element.setAttribute('aria-label', label.textContent)
      }
      if (!selected)
        continue
      L.tooltip({ permanent: true, direction: 'auto', offset: [0, 0], className: 'korok-path-label' })
        .setLatLng(start)
        .setContent(tr(`${point.korokPath.kind}.start`))
        .addTo(this.layer)
      L.tooltip({ permanent: true, direction: 'auto', offset: [0, 0], className: 'korok-path-label' })
        .setLatLng(goal)
        .setContent(tr(`${point.korokPath.kind}.goal`))
        .addTo(this.layer)
    }
  }

  destroy() {
    this.layer.clearLayers()
    this.layer.remove()
    this.renderer.remove()
  }
}
