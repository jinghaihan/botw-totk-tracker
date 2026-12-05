import data from './videos.json'

export interface RouteVideoGuide {
  url: string
  part: number
  time: string
}

const byId = new Map(data.points.map(point => [point.pointId, point]))

export function routeVideoGuide(pointId?: string): RouteVideoGuide | undefined {
  const point = pointId ? byId.get(pointId) : undefined
  if (!point)
    return undefined
  // Start before the recorded event so the approach is visible too.
  const seconds = Math.max(0, Math.floor(point.time) - data.leadSeconds)
  const minutes = Math.floor(seconds / 60)
  return {
    url: `https://www.bilibili.com/video/${data.bvid}/?p=${point.part}&t=${seconds}`,
    part: point.part,
    time: `${minutes}:${String(seconds % 60).padStart(2, '0')}`,
  }
}
