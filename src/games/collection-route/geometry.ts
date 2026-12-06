export type At = [number, number]
export interface RouteLeg { from: number, to: number, points: At[] }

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
    const control = (at: At, direction: At, adjacent: number, sign: number): At => {
      const handle = Math.min(length, adjacent) * 0.28
      const margin = Math.min(20, length * 0.12)
      return [0, 1].map(axis => Math.max(Math.min(a[axis], b[axis]) - margin, Math.min(Math.max(a[axis], b[axis]) + margin, at[axis] + direction[axis] * handle * sign))) as At
    }
    const c1 = control(a, tangents[index - 1].direction, tangents[index - 1].length, 1)
    const c2 = control(b, tangents[index].direction, tangents[index].length, -1)
    const points: At[] = [a]
    const count = Math.max(2, Math.ceil(length / 4))
    for (let step = 1; step <= count; step++) {
      const t = step / count
      const u = 1 - t
      const at = (step === count ? b : [0, 1].map(axis => u ** 3 * a[axis] + 3 * u ** 2 * t * c1[axis] + 3 * u * t ** 2 * c2[axis] + t ** 3 * b[axis])) as At
      points.push(at)
    }
    legs.push({ from: index - 1, to: index, points })
  }
  return legs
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
export function routeApproachGeometry(anchors: At[], jumps: Set<number>, approaches: Map<number, At[]>) {
  const expanded: At[] = []
  const owners: number[] = []
  const ends: number[] = []
  const expandedJumps = new Set<number>()
  anchors.forEach((at, index) => {
    if (jumps.has(index))
      expandedJumps.add(expanded.length)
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
    legs: legs.map(leg => ({ ...leg, from: owners[leg.from], to: owners[leg.to] })),
    playback: () => {
      const data = routePlayback(expanded, expandedJumps, legs)
      return { ...data, offsets: ends.map(index => data.offsets[index]) }
    },
  }
}
