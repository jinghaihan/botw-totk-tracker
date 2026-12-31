import type { ProgressRow } from '@/domain/exploration'
import * as L from 'leaflet'
import { worldToMap } from '@/domain/coordinates'
import { isRollingPuzzle } from '@/domain/game'
import { tr } from '@/modules/i18n'
import '@/assets/korok-paths.css'

function labelPosition(direction: 'top' | 'bottom' | 'auto', gap: number): L.TooltipOptions {
  const y = direction === 'auto' ? 0 : direction === 'top' ? -gap : gap
  return { permanent: true, direction, offset: [0, y], className: 'korok-path-label' }
}

export class KorokPathLayer {
  private layer = L.layerGroup()
  private renderer: L.SVG

  constructor(private map: L.Map, private select: (id: string) => void, private route = false) {
    this.renderer = L.svg({ pane: map.getPane('route-lines') ? 'route-lines' : 'overlayPane', padding: 0.3 })
    this.layer.addTo(map)
  }

  draw(rows: ProgressRow[], selectedId?: string) {
    this.layer.clearLayers()
    const bounds = this.map.getBounds().pad(0.15)
    for (const { point, status } of rows) {
      const puzzle = point.korokPath
      if (!puzzle)
        continue
      const selected = point.id === selectedId
      const start = worldToMap(puzzle.points[0])
      const extent = puzzle.otherStarts ? [...puzzle.points, ...puzzle.otherStarts] : puzzle.points
      if (!selected && (this.map.getZoom() < 6 || !bounds.intersects(L.latLngBounds(extent.map(worldToMap)))))
        continue
      const label = document.createElement('span')
      label.textContent = `${point.name} · ${tr(`${puzzle.kind}.start`)}`
      const goal = worldToMap(puzzle.points[puzzle.points.length - 1])
      // Zelda Dungeon uses one seed marker plus a white path, with no second collectible icon.
      // https://github.com/zeldadungeon/maps/blob/develop/src/common/ZDMarker.ts
      const opacity = status === 'complete' ? 0.5 : 1
      const path = L.polyline(puzzle.points.map(worldToMap), { renderer: this.renderer, color: '#ffffff', weight: 3, opacity }).addTo(this.layer)
      path.bindTooltip(label, { sticky: true, className: 'korok-path-label' })
      path.on('click', () => this.select(point.id))
      const element = path.getElement()
      if (element) {
        element.setAttribute('data-korok-path', point.id)
        element.setAttribute('aria-label', label.textContent)
      }
      const rolling = isRollingPuzzle(puzzle)
      const startAbove = start[0] >= goal[0]
      let labelStart = start
      if (rolling) {
        for (const at of [...puzzle.otherStarts ?? [], puzzle.points[0]]) {
          const position = worldToMap(at)
          if (startAbove ? position[0] > labelStart[0] : position[0] < labelStart[0])
            labelStart = position
          const dot = L.circleMarker(position, {
            renderer: this.renderer,
            radius: selected ? 5 : 4,
            color: '#fff',
            weight: 2,
            opacity,
            fillColor: '#24282b',
            fillOpacity: opacity,
          }).addTo(this.layer)
          dot.getElement()?.setAttribute('data-korok-start', point.id)
          dot.bindTooltip(label.cloneNode(true) as HTMLElement, { className: 'korok-path-label' })
          dot.on('click', () => this.select(point.id))
        }
      }
      if (!selected)
        continue
      const markedStart = point.at?.every((v, i) => v === puzzle.points[0][i])
      const compact = this.map.getSize().x <= 760
      const vertical = compact || rolling || markedStart
      const markerAtGoal = this.route || !markedStart
      L.tooltip(labelPosition(vertical ? startAbove ? 'top' : 'bottom' : 'auto', markerAtGoal ? 5 : startAbove ? 32 : 22))
        .setLatLng(labelStart)
        .setContent(tr(compact ? 'path.start' : `${puzzle.kind}.start`))
        .addTo(this.layer)
      L.tooltip(labelPosition(vertical ? startAbove ? 'bottom' : 'top' : 'auto', markerAtGoal ? startAbove ? 22 : 32 : 5))
        .setLatLng(goal)
        .setContent(tr(compact ? 'path.goal' : `${puzzle.kind}.goal`))
        .addTo(this.layer)
    }
  }

  destroy() {
    this.layer.clearLayers()
    this.layer.remove()
    this.renderer.remove()
  }
}
