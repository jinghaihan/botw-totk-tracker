<script setup lang="ts">
import type { MaterialPointDetails } from '@/domain/material'
import { totkResourceUrl } from '@/domain/coordinates'
import { materialTimeRanges } from '@/domain/material'
import { tr as t } from '@/modules/i18n'

const props = defineProps<{ material: MaterialPointDetails }>()
const stock = computed(() => props.material.location.stock?.[props.material.materialId]?.stock ?? 0)
const weatherKeys = {
  Bluesky: 'weather-clear',
  Cloudy: 'weather-cloudy',
  Rain: 'weather-rain',
  HeavyRain: 'weather-heavy-rain',
  Snow: 'weather-snow',
  HeavySnow: 'weather-heavy-snow',
  ThunderStorm: 'weather-thunder',
  ThunderRain: 'weather-thunder-rain',
  BlueskyRain: 'weather-sunshower',
} as const
const weathers = computed(() => (props.material.conditions?.invalidWeathers ?? []).map((name) => {
  const key = weatherKeys[name as keyof typeof weatherKeys]
  return key ? t(`material.${key}`) : undefined
}).filter(Boolean).join(' · '))
const url = computed(() => props.material.location.layer ? totkResourceUrl(props.material.location.at, props.material.location.id) : props.material.location.source ?? `https://objmap.zeldamods.org/#/map/z7,${props.material.location.at[0]},${props.material.location.at[1]}?q=hashid:${props.material.location.id.split(':')[1]}`)
</script>

<template>
  <section class="material-detail-body">
    <dl class="detail-equipment material-conditions">
      <div v-if="material.conditions?.invalidTimes.length">
        <dt>{{ t('material.time') }}</dt><dd translate="no">
          {{ materialTimeRanges(material.conditions.invalidTimes) }}
        </dd>
      </div>
      <div v-if="weathers">
        <dt>{{ t('material.avoid-weather') }}</dt><dd>{{ weathers }}</dd>
      </div>
      <div v-if="stock > 0">
        <dt>{{ t('material.stock') }}</dt><dd>{{ stock }}</dd>
      </div>
      <div v-if="material.location.revival && material.location.kind !== 'shop'">
        <dt>{{ t('material.refresh') }}</dt><dd>{{ t(`material.refresh-${material.location.revival}`) }}</dd>
      </div>
    </dl>
    <p v-if="material.location.kind !== 'gather'" class="detail-copy material-hint">
      {{ t(`material.hint-${material.location.kind}`) }}
    </p>
    <p v-if="material.materialId === 'Animal_Insect_F'" class="detail-copy material-hint">
      {{ t('material.hint-fairy') }}
    </p>
    <p v-if="material.location.note" class="detail-copy material-hint">
      {{ t(`material.hint-${material.location.note}`) }}
    </p>
    <a :href="url" target="_blank" rel="noopener noreferrer" class="detail-guide material-source">{{ t('material.source') }} · {{ material.location.source ? 'Zelda Dungeon' : material.location.layer && material.location.kind === 'shop' ? 'TOTK Data Sheet' : 'ZeldaMods' }}<span class="i-lucide:external-link" aria-hidden="true" /></a>
  </section>
</template>
