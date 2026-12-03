export function listOffsets(heights: number[]) {
  const offsets = [0]
  for (const height of heights)
    offsets.push(offsets[offsets.length - 1] + height)
  return offsets
}

export function listIndex(offsets: number[], position: number) {
  let low = 0
  let high = offsets.length - 1
  while (low < high) {
    const middle = Math.floor((low + high + 1) / 2)
    if (offsets[middle] <= position)
      low = middle
    else high = middle - 1
  }
  return Math.min(low, Math.max(0, offsets.length - 2))
}

export function listWindow(offsets: number[], scrollTop: number, height: number, overscan = 8) {
  const count = offsets.length - 1
  const start = Math.max(0, listIndex(offsets, scrollTop) - overscan)
  const end = Math.min(count, listIndex(offsets, scrollTop + height) + 1 + overscan)
  return { start, end, top: offsets[start], bottom: offsets[count] - offsets[end] }
}
