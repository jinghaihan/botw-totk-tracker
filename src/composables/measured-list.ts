import type { Ref } from 'vue'
import { useEventListener } from '@vueuse/core'
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { listIndex, listOffsets, listWindow } from '@/games/collection-route/list-window'

// Share the route list's measured window across data lists, including nested scroll hosts.
export function useMeasuredList<T>(element: Ref<HTMLElement | undefined>, items: () => readonly T[], estimate: (item: T, index: number) => number, options: { scrollElement?: () => HTMLElement | undefined, gap?: number, padding?: number } = {}) {
  const root = computed(() => options.scrollElement?.() ?? element.value)
  const measured = shallowRef(new Map<number, number>())
  const scrollTop = ref(0)
  const origin = ref(options.padding ?? 0)
  const height = ref(600)
  const offsets = computed(() => listOffsets(items().map((item, index) => measured.value.get(index) ?? estimate(item, index))))
  const window = computed(() => listWindow(offsets.value, Math.max(0, scrollTop.value - origin.value), height.value))
  const indices = computed(() => Array.from({ length: window.value.end - window.value.start }, (_, i) => window.value.start + i))
  let observer: ResizeObserver | undefined
  let width = 0
  let frame = 0
  let resetMeasurements = false
  let updateViewport = false
  const pending = new Map<number, number>()

  function onScroll() {
    const host = root.value
    const list = element.value
    if (!host || !list || !host.clientHeight)
      return
    scrollTop.value = host.scrollTop
    height.value = host.clientHeight
    const padding = options.padding ?? (Number.parseFloat(getComputedStyle(list).paddingTop) || 0)
    origin.value = host === list ? padding : list.getBoundingClientRect().top - host.getBoundingClientRect().top + host.scrollTop - host.clientTop + padding
  }
  useEventListener(root, 'scroll', onScroll, { passive: true })

  function keepAnchor(update: () => void) {
    // Anchor the row at the padded start, even when scrollTop rounds to an integer.
    const anchor = listIndex(offsets.value, Math.max(0, scrollTop.value - origin.value + (options.padding ?? 0) + 0.5))
    const before = offsets.value[anchor] ?? 0
    update()
    const delta = (offsets.value[anchor] ?? 0) - before
    if (root.value && delta) {
      root.value.scrollTop += delta
      scrollTop.value = root.value.scrollTop
    }
  }
  function scrollTo(index: number, align: 'nearest' | 'start' = 'nearest') {
    const host = root.value
    if (!host?.clientHeight || index < 0 || index >= items().length)
      return
    onScroll()
    const top = offsets.value[index] + origin.value
    const bottom = offsets.value[index + 1] + origin.value
    if (align === 'start')
      host.scrollTop = Math.max(0, top - (options.padding ?? 0))
    else if (top < host.scrollTop + 8)
      host.scrollTop = Math.max(0, top - 8)
    else if (bottom > host.scrollTop + host.clientHeight - 8)
      host.scrollTop = bottom - host.clientHeight + 8
    onScroll()
  }
  function observe() {
    observer?.disconnect()
    const list = element.value
    const host = root.value
    if (!list || !host)
      return
    onScroll()
    observer ??= new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === root.value || entry.target === element.value) {
          updateViewport = true
          if (entry.target === root.value && entry.contentRect.width && width !== entry.contentRect.width) {
            width = entry.contentRect.width
            // Resetting an empty cache re-observes the same rows during initial layout.
            resetMeasurements ||= measured.value.size > 0
          }
        }
        else {
          const row = entry.target as HTMLElement
          if (!element.value?.contains(row))
            continue
          const index = Number(row.dataset.virtualIndex)
          const style = getComputedStyle(row)
          const gap = options.gap ?? ((Number.parseFloat(style.marginTop) || 0) + (Number.parseFloat(style.marginBottom) || 0))
          const size = (entry.borderBoxSize[0]?.blockSize ?? row.getBoundingClientRect().height) + gap
          if (size > (options.gap ?? 0) && Math.abs((measured.value.get(index) ?? 0) - size) > 0.5)
            pending.set(index, size)
        }
      }
      if ((pending.size || resetMeasurements || updateViewport) && !frame) {
        frame = requestAnimationFrame(() => {
          frame = 0
          // Defer all reactive layout updates beyond the ResizeObserver delivery.
          if (updateViewport)
            onScroll()
          if (pending.size || resetMeasurements) {
            keepAnchor(() => {
              measured.value = new Map([...(resetMeasurements ? [] : measured.value), ...pending])
            })
          }
          updateViewport = false
          resetMeasurements = false
          pending.clear()
        })
      }
    })
    observer.observe(host)
    if (host !== list)
      observer.observe(list)
    list.querySelectorAll('[data-virtual-index]').forEach(row => observer!.observe(row))
  }
  watch([element, root, indices], () => nextTick(observe), { flush: 'post' })
  watch(items, () => {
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
