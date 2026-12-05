import data from './videos.json'

export interface RouteVideoGuide {
  url: string
  part: number
  time: string
  scope?: 'shrine'
}

const byId = new Map(data.points.map(point => [point.pointId, point]))

export function routeVideoGuide(pointId?: string): RouteVideoGuide | undefined {
  const point = pointId ? byId.get(pointId) : undefined
  if (!point)
    return undefined
  // Source-omitted shrine chests use an explicit context link, not a claimed opening.
  const scope = 'scope' in point && point.scope === 'shrine' ? 'shrine' as const : undefined
  const anchor = 'contextTime' in point ? point.contextTime! : point.time
  const seconds = Math.max(0, Math.floor(anchor) - data.leadSeconds)
  const minutes = Math.floor(seconds / 60)
  return {
    url: `https://www.bilibili.com/video/${data.bvid}/?p=${point.part}&t=${seconds}`,
    part: point.part,
    time: `${minutes}:${String(seconds % 60).padStart(2, '0')}`,
    ...(scope ? { scope } : {}),
  }
}
