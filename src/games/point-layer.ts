import type { ProgressRow } from '@/domain/exploration'
import type { GameId } from '@/domain/game'
import type { FocusPadding } from '@/games/map-focus'
import * as L from 'leaflet'
import { worldToMap } from '@/domain/coordinates'
import { shrineState } from '@/domain/exploration'
import { isRollingPuzzle } from '@/domain/game'
import { materialTimeRanges } from '@/domain/material'
import { pointCategoryLabel } from '@/games/catalog'
import { isExChest } from '@/games/chests'
import { equipmentSourceIcon } from '@/games/equipment-icons'
import { KorokPathLayer } from '@/games/korok-path-layer'
import { centerMapPoint } from '@/games/map-focus'
import { mapMarkerSvg } from '@/games/map-marker'
import { materialMarkerSpec } from '@/games/material-marker'
import { tr as t } from '@/modules/i18n'

let clusterReady: Promise<typeof L> | undefined

async function ensureMarkerCluster() {
  const global = window as unknown as { L: typeof L }
  if (!global.L?.markerClusterGroup) {
    clusterReady ??= (async () => {
      global.L = { ...L }
      await import('leaflet.markercluster')
      return global.L
    })()
    await clusterReady
  }
  return global.L
}

function materialTooltip(row: ProgressRow) {
  const details = row.point.material!
  const place = row.point.regionLabel ? t('material.nearby', { name: row.point.regionLabel }) : row.point.name
  const parts = [place, t(`material.${details.location.kind}`)]
  const stock = details.location.stock?.[details.materialId]?.stock ?? 0
  if (stock > 0)
    parts.push(`${t('material.stock')} ${stock}`)
  else if (details.conditions?.invalidTimes.length)
    parts.push(materialTimeRanges(details.conditions.invalidTimes))
  return parts.join(' · ')
}

export interface PointLayerOptions {
  onSelect: (id: string) => void
  korokPaths?: boolean
}

export class PointLayer {
  private readonly map: L.Map
  private readonly onSelect: (id: string) => void
  private readonly pinned = L.layerGroup()
  private readonly korokPathLayer?: KorokPathLayer
  private readonly onViewportChange: () => void
  private cluster?: L.MarkerClusterGroup
  private focusMarker?: L.CircleMarker
  private attached = false
  private visible = true
  private disposed = false
  private rows: ProgressRow[] = []
  private game: GameId = 'botw'
  private selectedId?: string
  private renderedRows?: ProgressRow[]
  private renderedGame?: GameId
  private renderedSelectedId?: string
  private hasResourceRows = false
  private dirty = false
  private focus?: [number, number]

  constructor(map: L.Map, options: PointLayerOptions) {
    this.map = map
    this.onSelect = options.onSelect
    if (options.korokPaths)
      this.korokPathLayer = new KorokPathLayer(map, options.onSelect)
    this.onViewportChange = () => this.drawKorokPaths()
    void ensureMarkerCluster().then((leaflet) => {
      if (this.disposed)
        return
      this.cluster = leaflet.markerClusterGroup({
        showCoverageOnHover: false,
        maxClusterRadius: 52,
        disableClusteringAtZoom: 7,
        animate: false,
        spiderfyOnMaxZoom: true,
        iconCreateFunction: cluster => L.divIcon({ className: 'map-cluster', html: `<span>${cluster.getChildCount()}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] }),
      })
      if (this.attached && this.dirty)
        this.renderMarkers()
      this.syncVisibility()
    })
  }

  attach() {
    if (this.attached || this.disposed)
      return
    this.attached = true
    if (this.dirty && this.cluster)
      this.renderMarkers()
    if (this.korokPathLayer)
      this.map.on('moveend zoomend', this.onViewportChange)
    this.syncVisibility()
    this.drawKorokPaths()
  }

  detach() {
    if (!this.attached)
      return
    this.attached = false
    if (this.korokPathLayer)
      this.map.off('moveend zoomend', this.onViewportChange)
    this.cluster?.remove()
    this.pinned.remove()
    this.focusMarker?.remove()
    this.korokPathLayer?.draw([])
  }

  setVisible(visible: boolean) {
    this.visible = visible
    this.syncVisibility()
    this.drawKorokPaths()
  }

  setData(rows: ProgressRow[], game: GameId, selectedId?: string) {
    const rowsChanged = rows !== this.renderedRows || game !== this.renderedGame
    if (rowsChanged)
      this.hasResourceRows = rows.some(row => Boolean(row.point.material || row.point.equipmentSource))
    const selectionAffectsMarkers = this.hasResourceRows && selectedId !== this.renderedSelectedId
    this.rows = rows
    this.game = game
    this.selectedId = selectedId
    if (rowsChanged || selectionAffectsMarkers) {
      this.dirty = true
      if (this.attached && this.cluster)
        this.renderMarkers()
    }
    this.drawKorokPaths()
  }

  setFocus(
    focus: [number, number] | undefined,
    options?: {
      fromList?: boolean
      padding?: FocusPadding
      isLandmark?: boolean
      row?: ProgressRow
    },
  ) {
    this.focus = focus
    this.focusMarker?.remove()
    this.focusMarker = undefined
    if (!this.attached || !focus) {
      this.drawKorokPaths()
      return
    }
    const row = options?.row ?? this.rows.find(item => this.selectedId ? item.point.id === this.selectedId : item.point.at?.every((value, index) => value === focus[index]))
    if (options?.padding && (options.fromList || isRollingPuzzle(row?.point.korokPath) || (this.game === 'totk' && row?.point.korokPath))) {
      if ((row?.point.material || row?.point.equipmentSource) && this.map.getZoom() < 7)
        this.map.setZoom(7, { animate: false })
      centerMapPoint(this.map, focus, options.padding, row?.point.korokPath)
    }
    if (!options?.isLandmark) {
      const radius = row?.point.material?.location.kind === 'area' ? 21 : row?.point.material ? 14 : 15
      this.focusMarker = L.circleMarker(worldToMap(focus), { radius, color: '#e2cb8e', fillOpacity: 0, weight: 2, interactive: false })
      if (this.visible)
        this.focusMarker.addTo(this.map)
    }
    this.drawKorokPaths()
  }

  private renderMarkers() {
    if (!this.cluster || this.disposed)
      return
    this.dirty = false
    this.renderedRows = this.rows
    this.renderedGame = this.game
    this.renderedSelectedId = this.selectedId
    this.cluster.clearLayers()
    this.pinned.clearLayers()
    const markers: L.Marker[] = []
    for (const row of this.rows) {
      if (!row.point.at)
        continue
      const material = row.point.material
      const equipment = row.point.equipmentSource
      const title = material
        ? materialTooltip(row)
        : equipment
          ? `${row.point.name} · ${t(`gear.${equipment.location.kind}`)}`
          : isExChest(this.game, row.point)
            ? `${row.point.name} · ${pointCategoryLabel(this.game, row.point)}`
            : row.point.name
      const village = row.point.category === 'village'
      const icon = document.createElement('span')
      const equipmentPickup = equipment && (equipment.location.kind === 'ground' || equipment.location.kind === 'ghost' || (equipment.location.kind === 'enemy' && row.point.category === 'location'))
      const spec = material ? materialMarkerSpec(material.location.kind, this.game) : undefined
      if (spec) {
        icon.innerHTML = spec.html
      }
      else if (equipmentPickup) {
        icon.className = 'equipment-map-symbol'
        icon.innerHTML = mapMarkerSvg(this.game, row.point, row.status, undefined, '')
        const glyph = document.createElement('span')
        glyph.className = `equipment-map-glyph ${equipmentSourceIcon(equipment.location.kind, row.point, this.game)}`
        glyph.setAttribute('aria-hidden', 'true')
        icon.append(glyph)
      }
      else {
        icon.innerHTML = mapMarkerSvg(this.game, row.point, row.status, shrineState(row) === 'discovered')
      }
      const label = document.createElement('span')
      label.textContent = title
      if (village) {
        label.className = 'village-name'
        icon.append(label)
      }
      const selectedResource = Boolean((material || row.point.equipmentSource) && this.selectedId && this.selectedId === row.point.id)
      const marker = L.marker(worldToMap(row.point.at), {
        title,
        icon: L.divIcon({
          className: material ? `map-marker material-map-marker material-kind-${material.location.kind}${selectedResource ? ' selected' : ''}` : `map-marker ${row.status}`,
          html: icon,
          iconSize: spec ? spec.size : [24, 28],
          iconAnchor: spec ? spec.anchor : [12, 14],
          tooltipAnchor: [0, spec ? spec.tooltipOffset : -18],
        }),
      })
      if (!village)
        marker.bindTooltip(label, { direction: 'top' })
      marker.on('click', (event) => {
        L.DomEvent.stopPropagation(event)
        this.onSelect(row.point.id)
      })
      if (village || selectedResource)
        marker.setZIndexOffset(10000).addTo(this.pinned)
      else
        markers.push(marker)
    }
    this.cluster.addLayers(markers)
  }

  private drawKorokPaths() {
    if (!this.korokPathLayer)
      return
    if (!this.attached || !this.visible) {
      this.korokPathLayer.draw([])
      return
    }
    const selected = this.rows.find(row => this.selectedId ? row.point.id === this.selectedId : row.point.at && this.focus && row.point.at.every((value, index) => value === this.focus![index]))
    this.korokPathLayer.draw(this.rows, selected?.point.id)
  }

  private syncVisibility() {
    const show = this.attached && this.visible
    for (const layer of [this.cluster, this.pinned, this.focusMarker]) {
      if (!layer)
        continue
      if (show) {
        if (!this.map.hasLayer(layer))
          layer.addTo(this.map)
      }
      else {
        layer.remove()
      }
    }
  }

  destroy() {
    this.disposed = true
    this.dirty = false
    this.renderedRows = undefined
    this.renderedGame = undefined
    this.renderedSelectedId = undefined
    this.detach()
    this.cluster?.clearLayers()
    this.pinned.clearLayers()
    this.korokPathLayer?.destroy()
  }
}
