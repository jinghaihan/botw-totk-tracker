<script setup lang="ts">
import { tr as t } from '@/modules/i18n'

const props = defineProps<{ steps: number[] }>()
const width = defineModel<number>({ required: true })
const handle = ref<HTMLElement>()
const dragging = ref(false)
let pointer = -1
let origin = 0
let initial = 0

function stop() {
  dragging.value = false
  document.documentElement.classList.remove('panel-resizing')
  if (handle.value?.hasPointerCapture(pointer))
    handle.value.releasePointerCapture(pointer)
  pointer = -1
}
function start(event: PointerEvent) {
  if (event.button !== 0 || !event.isPrimary)
    return
  origin = event.clientX
  initial = width.value
  pointer = event.pointerId
  handle.value?.focus({ preventScroll: true })
  handle.value?.setPointerCapture(pointer)
  dragging.value = true
  document.documentElement.classList.add('panel-resizing')
}
function move(event: PointerEvent) {
  if (!dragging.value || event.pointerId !== pointer)
    return
  const target = initial + event.clientX - origin
  width.value = props.steps.reduce((nearest, step) => Math.abs(step - target) < Math.abs(nearest - target) ? step : nearest)
}
function cancel() {
  if (dragging.value)
    width.value = initial
  stop()
}
function keydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && dragging.value) {
    event.preventDefault()
    cancel()
    return
  }
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key))
    return
  event.preventDefault()
  const index = props.steps.indexOf(width.value)
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? props.steps.length - 1 : index + (event.key === 'ArrowRight' ? 1 : -1)
  width.value = props.steps[Math.max(0, Math.min(props.steps.length - 1, next))]
}
onBeforeUnmount(stop)
</script>

<template>
  <div
    ref="handle"
    class="panel-resize"
    :class="{ 'is-dragging': dragging }"
    role="separator"
    tabindex="0"
    aria-orientation="vertical"
    :aria-label="t('explore.resize-panel')"
    :aria-valuemin="steps[0]"
    :aria-valuemax="steps[steps.length - 1]"
    :aria-valuenow="width"
    :aria-valuetext="t('explore.panel-width', { width })"
    :title="t('explore.resize-panel')"
    @pointerdown.stop.prevent="start"
    @pointermove.stop="move"
    @pointerup.stop="stop"
    @pointercancel="cancel"
    @lostpointercapture="stop"
    @keydown="keydown"
    @dblclick="width = steps.includes(336) ? 336 : steps[steps.length - 1]"
  />
</template>

<style>
.panel-resize {
  position: absolute;
  z-index: 40;
  inset: 0 0 0 auto;
  width: 8px;
  cursor: col-resize;
  touch-action: none;
}
.panel-resize::after {
  content: '';
  position: absolute;
  inset: 0 0 0 auto;
  width: 2px;
  background: transparent;
}
.panel-resize:hover::after,
.panel-resize:focus-visible::after,
.panel-resize.is-dragging::after {
  background: var(--accent-strong);
}
.panel-resize:focus-visible {
  outline: none;
  background: #d1bb861a;
}
.panel-resizing,
.panel-resizing * {
  cursor: col-resize !important;
  user-select: none !important;
}
</style>
