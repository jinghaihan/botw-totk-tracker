<script setup lang="ts">
import type { EquipmentPointDetails } from '@/domain/equipment'
import { totkResourceUrl } from '@/domain/coordinates'
import { equipmentBonusTiers, equipmentModifierKey } from '@/domain/equipment'
import { currentLocale, tr as t } from '@/modules/i18n'

const props = defineProps<{ equipment: EquipmentPointDetails }>()
const location = computed(() => props.equipment.location)
const modifier = computed(() => location.value.randomBlue ? 'random-blue' : location.value.modifier)
const modifierLabel = computed(() => {
  const key = equipmentModifierKey(props.equipment)
  return key === 'modifier-unknown' ? '' : t(`gear.${key}`)
})
const bonuses = computed(() => {
  const tiers = equipmentBonusTiers(props.equipment)
  return tiers.map(tier => ({
    tier,
    values: (['attack', 'durability', 'guard'] as const).flatMap((stat) => {
      const range = props.equipment.item.bonuses?.[tier]?.[stat]
      return range && range[1] > 0 ? [{ stat, range: range[0] === range[1] ? `+${range[1]}` : `+${range[0]}–${range[1]}` }] : []
    }),
  })).filter(row => row.values.length)
})
const url = computed(() => typeof location.value.hash === 'string' ? totkResourceUrl(location.value.at, location.value.hash) : `https://objmap.zeldamods.org/#/map/z7,${location.value.at[0]},${location.value.at[1]}?q=hashid:${location.value.hash}`)
</script>

<template>
  <section class="equipment-source-details">
    <dl class="detail-equipment">
      <div><dt>{{ t('gear.obtain') }}</dt><dd>{{ t(`gear.${location.kind}`) }}</dd></div>
      <div v-if="equipment.item.kind !== 'armor' && modifierLabel">
        <dt>{{ t('gear.modifier') }}</dt><dd :data-modifier="modifier">
          {{ modifierLabel }}
        </dd>
      </div>
      <div v-if="location.kind === 'enemy' && location.actorNames">
        <dt>{{ t('gear.enemy-carrier') }}</dt><dd>{{ location.actorNames[currentLocale] }}</dd>
      </div>
      <div v-if="location.stock && location.stock > 0">
        <dt>{{ t('material.stock') }}</dt><dd>{{ location.stock }}</dd>
      </div>
      <div v-if="location.revival !== undefined">
        <dt>{{ t('material.refresh') }}</dt><dd>{{ t(location.revival ? 'gear.blood-moon' : 'gear.one-off') }}</dd>
      </div>
    </dl>
    <dl v-if="bonuses.length" class="detail-equipment equipment-bonuses">
      <div v-for="bonus in bonuses" :key="bonus.tier">
        <dt :data-modifier="bonus.tier">
          {{ t(`gear.${bonus.tier}-bonuses`) }}
        </dt><dd><span v-for="value in bonus.values" :key="value.stat">{{ t(`gear.${value.stat}`) }} {{ value.range }}</span></dd>
      </div>
    </dl>
    <p v-if="location.baseItem !== equipment.item.id" class="detail-copy">
      {{ t('gear.variant-hint', { name: equipment.baseName }) }}
    </p>
    <p v-if="location.kind === 'ghost' && equipment.item.requiresBreak" class="detail-copy material-hint">
      {{ t('journal.unlock-note') }}
    </p>
    <p v-if="location.scaling" class="detail-copy material-hint">
      {{ t('gear.scaling-hint') }}
    </p>
    <p v-if="location.kind === 'interior'" class="detail-copy material-hint">
      {{ t('gear.interior-hint') }}
    </p>
    <a v-if="location.kind !== 'reward'" :href="url" target="_blank" rel="noopener noreferrer" class="detail-guide material-source">{{ t('material.source') }} · {{ location.layer && (location.kind === 'shop' || location.kind === 'bargainer') ? 'TOTK Data Sheet' : 'ZeldaMods' }}<span class="i-lucide:external-link" aria-hidden="true" /></a>
  </section>
</template>
