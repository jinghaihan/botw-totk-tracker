export type At = [number, number]
export interface RouteLeg { from: number, to: number, points: At[], warpOrigins?: number[] }

const distance = (a: At, b: At) => Math.hypot(b[0] - a[0], b[1] - a[1])
function unit(a: At, b: At): At {
  const length = distance(a, b)
  return length < 0.001 ? [0, 0] : [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
}

// Use neighboring objectives to soften turns, without claiming terrain navigation.
export function routeLegs(anchors: At[], jumps = new Set<number>()) {
  const tangent = (index: number): { direction: At, length: number } => {
    const at = anchors[index]
    let before = index - 1
    let after = index + 1
    if (jumps.has(index))
      before = -1
    if (jumps.has(index + 1))
      after = anchors.length
    while (before >= 0 && distance(anchors[before], at) < 1) {
      if (jumps.has(before)) {
        before = -1
        break
      }
      before--
    }
    while (after < anchors.length && distance(at, anchors[after]) < 1) {
      if (jumps.has(after + 1)) {
        after = anchors.length
        break
      }
      after++
    }
    const previous = anchors[before]
    const next = anchors[after]
    if (!previous && !next)
      return { direction: [0, 0], length: 0 }
    if (!previous)
      return { direction: unit(at, next), length: distance(at, next) }
    if (!next)
      return { direction: unit(previous, at), length: distance(previous, at) }
    const incoming = unit(previous, at)
    const outgoing = unit(at, next)
    // Preserve deliberate reversals; a smooth loop would invent a detour.
    if (incoming[0] * outgoing[0] + incoming[1] * outgoing[1] < -0.5)
      return { direction: [0, 0], length: 0 }
    return { direction: unit([0, 0], [incoming[0] + outgoing[0], incoming[1] + outgoing[1]]), length: Math.min(distance(previous, at), distance(at, next)) }
  }
  const tangents = anchors.map((_, index) => tangent(index))
  const legs: RouteLeg[] = []
  for (let index = 1; index < anchors.length; index++) {
    const a = anchors[index - 1]
    const b = anchors[index]
    if (jumps.has(index))
      continue
    const length = distance(a, b)
    const minX = Math.min(a[0], b[0])
    const maxX = Math.max(a[0], b[0])
    const minY = Math.min(a[1], b[1])
    const maxY = Math.max(a[1], b[1])
    const margin = Math.min(20, length * 0.12)
    const clamp = (value: number, min: number, max: number) => Math.max(min - margin, Math.min(max + margin, value))
    const h1 = Math.min(length, tangents[index - 1].length) * 0.28
    const d1 = tangents[index - 1].direction
    const c1x = clamp(a[0] + d1[0] * h1, minX, maxX)
    const c1y = clamp(a[1] + d1[1] * h1, minY, maxY)
    const h2 = Math.min(length, tangents[index].length) * 0.28
    const d2 = tangents[index].direction
    const c2x = clamp(b[0] - d2[0] * h2, minX, maxX)
    const c2y = clamp(b[1] - d2[1] * h2, minY, maxY)
    const points: At[] = [a]
    const count = Math.max(2, Math.ceil(length / 4))
    const ax = a[0]
    const ay = a[1]
    const bx = b[0]
    const by = b[1]
    for (let step = 1; step < count; step++) {
      const t = step / count
      const u = 1 - t
      const u2 = u * u
      const u3 = u2 * u
      const t2 = t * t
      const t3 = t2 * t
      const b1 = 3 * u2 * t
      const b2 = 3 * u * t2
      points.push([
        u3 * ax + b1 * c1x + b2 * c2x + t3 * bx,
        u3 * ay + b1 * c1y + b2 * c2y + t3 * by,
      ])
    }
    points.push(b)
    legs.push({ from: index - 1, to: index, points })
  }
  return legs
}

// Within each uninterrupted walk, trim only the completed ends. Keep all original
// bends between pending stops, including approach legs owned by a single stop.
export function remainingRouteLegs<T extends Pick<RouteLeg, 'from' | 'to' | 'warpOrigins'>>(legs: readonly T[], completed: ReadonlySet<number>) {
  const remaining: T[] = []
  let start = 0
  while (start < legs.length) {
    let end = start + 1
    while (end < legs.length && legs[end - 1].to === legs[end].from)
      end++

    let first = start
    let last = end - 1
    while (first <= last && completed.has(legs[first].from))
      first++
    while (last >= first && completed.has(legs[last].to))
      last--
    // A warp starts a new walk. Suppress its initial approach only if
    // the source pin is hidden. Keep any following puzzle path intact.
    if (first <= last && legs[first].warpOrigins?.every(index => completed.has(index)))
      first++
    for (let i = first; i <= last; i++)
      remaining.push(legs[i])
    start = end
  }
  return remaining
}

export function routePlayback(anchors: At[], jumps: Set<number>, legs: RouteLeg[]) {
  const playback: At[] = anchors.length ? [anchors[0]] : []
  const offsets = anchors.length ? [0] : []
  const starts = anchors.length ? [0] : []
  let legIndex = 0
  for (let index = 1; index < anchors.length; index++) {
    if (jumps.has(index)) {
      playback.push(anchors[index])
      offsets.push(playback.length - 1)
      starts.push(playback.length - 1)
      continue
    }
    const points = legs[legIndex++].points
    for (let i = 1; i < points.length; i++) {
      const previous = points[i - 1]
      const at = points[i]
      const subdivisions = Math.ceil(distance(previous, at) / 0.5)
      for (let j = 1; j <= subdivisions; j++) playback.push([previous[0] + (at[0] - previous[0]) * j / subdivisions, previous[1] + (at[1] - previous[1]) * j / subdivisions])
    }
    offsets.push(playback.length - 1)
  }
  const segments = starts.map((start, index) => ({ layer: 'surface' as const, points: playback.slice(start, starts[index + 1] ?? playback.length), ...(index < starts.length - 1 ? { end: 'warp' as const } : {}) }))
  return { playback, offsets, segments }
}

export function routeGeometry(anchors: At[], jumps = new Set<number>()) {
  const legs = routeLegs(anchors, jumps)
  return { legs, ...routePlayback(anchors, jumps, legs) }
}

// Approach points belong to the same objective and never create checklist stops.
export function routeApproachGeometry(anchors: At[], jumps: Set<number>, approaches: Map<number, At[]>, warps = new Map<number, At>()) {
  const expanded: At[] = []
  const owners: number[] = []
  const ends: number[] = []
  const expandedJumps = new Set<number>()
  const origins = new Map<number, number[]>()
  const pins = new Map<string, number[]>()
  for (const [index, at] of anchors.entries()) {
    const key = at.join(',')
    const group = pins.get(key)
    if (group)
      group.push(index)
    else pins.set(key, [index])
  }
  anchors.forEach((at, index) => {
    if (jumps.has(index))
      expandedJumps.add(expanded.length)
    const warp = warps.get(index)
    if (warp) {
      origins.set(expanded.length, pins.get(warp.join(',')) ?? [])
      expanded.push(warp)
      owners.push(index)
    }
    const approach = approaches.get(index)
    for (const waypoint of approach ?? []) {
      expanded.push(waypoint)
      owners.push(index)
    }
    expanded.push(at)
    owners.push(index)
    ends.push(expanded.length - 1)
  })
  const legs = routeLegs(expanded, expandedJumps)
  return {
    legs: legs.map(leg => ({ ...leg, from: owners[leg.from], to: owners[leg.to], warpOrigins: origins.get(leg.from) })),
    playback: () => {
      const data = routePlayback(expanded, expandedJumps, legs)
      return { ...data, offsets: ends.map(index => data.offsets[index]) }
    },
  }
}
