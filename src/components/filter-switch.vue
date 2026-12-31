<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from 'reka-ui'
import { tr as t } from '@/modules/i18n'

defineProps<{ label?: string }>()
const checked = defineModel<boolean>({ required: true })
</script>

<template>
  <label class="filter-completed">
    <span>{{ label ?? t('explore.show-completed') }}</span>
    <SwitchRoot v-model="checked" class="filter-completed-switch">
      <SwitchThumb class="filter-completed-thumb" />
    </SwitchRoot>
  </label>
</template>
