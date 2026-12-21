<script setup lang="ts">
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui'
import { tr as t } from '@/modules/i18n'

const props = defineProps<{ items: { id: string, label: string, icon: string, progress: string, complete?: boolean, empty?: boolean }[] }>()
const model = defineModel<string[] | null>({ required: true })
const selectedIds = computed(() => model.value ?? props.items.map(item => item.id))
const allSelected = computed(() => props.items.length > 0 && selectedIds.value.length >= props.items.length)
const noneSelected = computed(() => selectedIds.value.length === 0)
</script>

<template>
  <div v-if="items.length" class="category-toolbar">
    <span class="category-selected-count">{{ t('explore.selected-categories', { selected: selectedIds.length, total: items.length }) }}</span>
    <div class="category-toolbar-actions">
      <button type="button" class="category-toolbar-action" :disabled="allSelected" @click="model = null">
        {{ t('explore.select-all') }}
      </button>
      <button type="button" class="category-toolbar-action" :disabled="noneSelected" @click="model = []">
        {{ t('explore.clear-categories') }}
      </button>
    </div>
  </div>
  <ToggleGroupRoot type="multiple" class="category-tiles" :aria-label="t('explore.filter-categories')" :model-value="selectedIds" @update:model-value="values => model = Array.isArray(values) ? values.filter((value): value is string => typeof value === 'string') : []">
    <div v-for="item in items" :key="item.id" class="category-tile" :data-category="item.id">
      <ToggleGroupItem class="category-toggle" :value="item.id" :data-complete="item.complete || undefined" :data-empty="item.empty || undefined">
        <span class="category-symbol" :class="item.icon" aria-hidden="true" />
        <strong>{{ item.label }}</strong>
        <small v-if="item.progress" class="category-progress"><span class="sr-only">{{ t('status.complete') }} </span>{{ item.progress }}</small>
      </ToggleGroupItem>
      <slot name="actions" :item="item" />
    </div>
  </ToggleGroupRoot>
</template>
