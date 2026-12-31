<script setup lang="ts">
import { tr as t } from '@/modules/i18n'

const props = defineProps<{ complete: boolean, name?: string, kind?: 'owned' | 'opened' }>()
const action = computed(() => {
  if (props.kind === 'owned')
    return t(props.complete ? 'gear.unmark-owned' : 'gear.mark-owned')
  if (props.kind === 'opened')
    return t(props.complete ? 'gear.unmark-opened' : 'gear.mark-opened')
  return t(props.complete ? 'point.mark-incomplete' : 'point.mark-complete')
})
</script>

<template>
  <button
    type="button" class="icon-button completion-toggle" :aria-pressed="complete" :data-complete="complete"
    :title="action" :aria-label="name ? `${action} · ${name}` : action"
  >
    <span v-if="complete" class="i-lucide:check" aria-hidden="true" />
  </button>
</template>
