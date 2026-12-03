import type { Ref } from 'vue'
import type { CatalogPoint } from '@/domain/game'
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { listIndex, listOffsets, listWindow } from '@/games/collection-route/list-window'

// Measure real rows so wrapping and shrine-chest subtitles keep their natural height.
export function useRouteList(element: Ref<HTMLElement | undefined>, points: () => CatalogPoint[], compact: () => boolean) {
  const measured = shallowRef(new Map<number, number>())
  const scrollTop = ref(0)
  const height = ref(600)
  const offsets = computed(() => listOffsets(points().map((point, index) => measured.value.get(index) ?? (compact() ? point.interior ? 65 : 53 : point.interior ? 61 : 51))))
  const window = computed(() => listWindow(offsets.value, Math.max(0, scrollTop.value - 8), height.value))
  const indices = computed(() => Array.from({ length: window.value.end - window.value.start }, (_, i) => window.value.start + i))
  let observer: ResizeObserver | undefined
  let width = 0
  let frame = 0
  const pending = new Map<number, number>()

  function keepAnchor(update: () => void) {
    const anchor = listIndex(offsets.value, Math.max(0, scrollTop.value - 8))
    const before = offsets.value[anchor]
    update()
    const delta = offsets.value[anchor] - before
    if (element.value && delta) {
      element.value.scrollTop += delta
      scrollTop.value = element.value.scrollTop
    }
  }
  function onScroll() {
    scrollTop.value = element.value?.scrollTop ?? 0
  }
  function scrollTo(index: number) {
    const list = element.value
    if (!list || !list.clientHeight)
      return
    const top = offsets.value[index] + 8
    const bottom = offsets.value[index + 1] + 8
    if (top < list.scrollTop + 8)
      list.scrollTop = top - 8
    else if (bottom > list.scrollTop + list.clientHeight - 8)
      list.scrollTop = bottom - list.clientHeight + 8
    onScroll()
  }
  function observe() {
    observer?.disconnect()
    const list = element.value
    if (!list)
      return
    observer ??= new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === element.value) {
          if (!entry.contentRect.width || !entry.contentRect.height)
            continue
          height.value = element.value.clientHeight
          if (width !== entry.contentRect.width) {
            width = entry.contentRect.width
            keepAnchor(() => {
              measured.value = new Map()
            })
          }
        }
        else {
          const row = entry.target as HTMLElement
          const index = Number(row.dataset.virtualIndex)
          const size = (entry.borderBoxSize[0]?.blockSize ?? row.getBoundingClientRect().height) + 3
          if (size > 3 && Math.abs((measured.value.get(index) ?? 0) - size) > 0.5)
            pending.set(index, size)
        }
      }
      if (pending.size && !frame) {
        frame = requestAnimationFrame(() => {
          frame = 0
          keepAnchor(() => {
            measured.value = new Map([...measured.value, ...pending])
          })
          pending.clear()
        })
      }
    })
    observer.observe(list)
    list.querySelectorAll('[data-virtual-index]').forEach(row => observer!.observe(row))
  }
  watch([element, indices], () => nextTick(observe), { flush: 'post' })
  watch(points, () => {
    pending.clear()
    keepAnchor(() => {
      measured.value = new Map()
    })
    nextTick(observe)
  })
  onBeforeUnmount(() => {
    observer?.disconnect()
    cancelAnimationFrame(frame)
  })
  return { indices, window, onScroll, scrollTo }
}
