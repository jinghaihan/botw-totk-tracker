<script setup lang="ts">
import type { Zoom } from 'medium-zoom'
import mediumZoom from 'medium-zoom'
import { tr as t } from '@/modules/i18n'
import LoadingIndicator from './loading-indicator.vue'

const props = defineProps<{ name: string, preview: string, original?: string }>()
const src = ref(props.preview)
const ready = ref(false)
let zoom: Zoom | undefined

function onLoad(event: Event) {
  ready.value = true
  zoom = mediumZoom(event.target as HTMLImageElement, { margin: 12, background: 'rgba(10, 12, 14, 0.92)' })
}

function onError() {
  src.value = src.value === props.preview && props.original ? props.original : ''
}

onBeforeUnmount(() => zoom?.detach())
</script>

<template>
  <button v-if="src" class="korok-image" type="button" :disabled="!ready" :aria-label="t('point.zoom-korok', { name })" @click.stop="zoom?.toggle()">
    <LoadingIndicator v-if="!ready" />
    <img v-show="ready" :src="src" :data-zoom-src="src !== original ? original : undefined" :alt="name" referrerpolicy="no-referrer" @load="onLoad" @error="onError">
  </button>
</template>

<style scoped>
.korok-image {
  display: grid;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  place-items: center;
  width: 100%;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  padding: 0;
  margin: 10px 0 0;
  border: 0;
  border-radius: 6px;
  background: #14171a;
  cursor: zoom-in;
}
.korok-image:disabled {
  cursor: wait;
}
.korok-image > img {
  display: block;
  max-width: 100%;
  max-height: 100%;
}
@media (max-width: 760px), (pointer: coarse) and (max-height: 499px) {
  .korok-image {
    aspect-ratio: auto;
    height: var(--korok-preview-height, 140px);
  }
}
:global(.medium-zoom-overlay) {
  z-index: 200;
}
:global(.medium-zoom-image--opened) {
  z-index: 201;
}
</style>
