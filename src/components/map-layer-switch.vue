<script setup lang="ts">
import type { MapLayer } from '@/domain/game'
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui'
import { shortLayout } from '@/composables/compact-layout'
import { useMapCanvas } from '@/composables/map-canvas'
import { tr as t } from '@/modules/i18n'

defineProps<{ available?: ReadonlySet<MapLayer> }>()
const layer = defineModel<MapLayer>({ required: true })
const { layerHost } = useMapCanvas()
const horizontal = useMediaQuery(shortLayout)
const icons = {
  sky: 'i-hyrule:layer-sky',
  surface: 'i-hyrule:layer-surface',
  depths: 'i-hyrule:layer-depths',
} satisfies Record<MapLayer, string>
</script>

<template>
  <Teleport v-if="layerHost" :to="layerHost">
    <ToggleGroupRoot
      type="single" :orientation="horizontal ? 'horizontal' : 'vertical'" class="map-control-stack map-layer-switch"
      :model-value="layer" :aria-label="t('map.layers')"
      @update:model-value="value => { if (value === 'sky' || value === 'surface' || value === 'depths') layer = value }"
    >
      <ToggleGroupItem
        v-for="(icon, key) in icons" :key="key" :value="key" :aria-label="t(`map.${key}`)"
        :disabled="!!available?.size && !available.has(key)"
      >
        <span :class="icon" aria-hidden="true" />
      </ToggleGroupItem>
    </ToggleGroupRoot>
  </Teleport>
</template>
