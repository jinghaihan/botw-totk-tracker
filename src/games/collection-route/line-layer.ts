import type { RouteLeg } from './geometry'
import type { RouteBounds } from './viewport'
import * as L from 'leaflet'
import { remainingRouteLegs } from './geometry'
import { intersectsRouteBounds, routeBounds } from './viewport'

// Keep the original curves and warp breaks. No shortcut across filtered steps.
export class RouteLineLayer extends L.Layer {
  private canvas = L.DomUtil.create('canvas', 'route-line-canvas')
  private segments: ReturnType<typeof projectLeg>[] = []
  private visible = this.segments
  private completed = new Set<number>()
  private showCompleted = false
  private origin = L.point(0, 0)
  private zoom = 0

  onAdd(map: L.Map) {
    this.canvas.style.pointerEvents = 'none'
    this.canvas.style.transformOrigin = '0 0'
    this.canvas.setAttribute('aria-hidden', 'true')
    map.getPane('route-lines')!.prepend(this.canvas)
    map.on('moveend', this.draw, this)
    map.on('zoom', this.transform, this)
    this.draw()
    return this
  }

  onRemove(map: L.Map) {
    map.off('moveend', this.draw, this)
    map.off('zoom', this.transform, this)
    this.canvas.remove()
    return this
  }

  setRoute(legs: RouteLeg[]) {
    this.segments = legs.map(projectLeg)
    this.updateVisible()
  }

  setProgress(completed: Set<number>, showCompleted: boolean) {
    this.completed = completed
    this.showCompleted = showCompleted
    this.updateVisible()
    if (this.canvas.isConnected)
      this.draw()
  }

  private updateVisible() {
    this.visible = this.showCompleted ? this.segments : remainingRouteLegs(this.segments, this.completed)
  }

  // During a wheel gesture, scale the last frame and redraw once at rest.
  private transform() {
    const factor = this._map.getZoomScale(this._map.getZoom(), this.zoom)
    const offset = this._map.latLngToLayerPoint([0, 0]).subtract(this.origin.multiplyBy(factor))
    L.DomUtil.setTransform(this.canvas, offset, factor)
  }

  private draw() {
    const map = this._map
    const size = map.getSize()
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    const pad = size.multiplyBy(0.15).round()
    this.origin = map.latLngToContainerPoint([0, 0]).add(pad)
    this.zoom = map.getZoom()
    const scale = map.getZoomScale(this.zoom, 6)
    const extent = size.add(pad.multiplyBy(2))
    const bounds = map.getBounds().pad(0.15)
    const viewport: RouteBounds = [bounds.getWest(), -bounds.getNorth(), bounds.getEast(), -bounds.getSouth()]
    const pending = new Path2D()
    const done = new Path2D()
    for (const { from, to, path, box } of this.visible) {
      if (!intersectsRouteBounds(viewport, box))
        continue
      if (this.showCompleted && this.completed.has(from) && this.completed.has(to))
        done.addPath(path)
      else
        pending.addPath(path)
    }
    const canvas = this.canvas
    L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint(pad.multiplyBy(-1)))
    const width = Math.round(extent.x * ratio)
    const height = Math.round(extent.y * ratio)
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    canvas.style.width = `${extent.x}px`
    canvas.style.height = `${extent.y}px`
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, extent.x, extent.y)
    ctx.translate(this.origin.x, this.origin.y)
    ctx.scale(scale, scale)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.lineWidth = (scale < 1 ? 2 : 3) / scale
    ctx.setLineDash([7 / scale, 8 / scale])
    ctx.strokeStyle = '#a3b39a33'
    ctx.stroke(done)
    ctx.strokeStyle = scale < 1 ? '#94e8b080' : '#94e8b0a6'
    ctx.stroke(pending)
  }
}

function projectLeg({ from, to, points, warpOrigins }: RouteLeg) {
  const path = new Path2D()
  path.moveTo(...points[0])
  for (let i = 1; i < points.length; i++)
    path.lineTo(...points[i])
  return { from, to, warpOrigins, path, box: routeBounds(points) }
}
