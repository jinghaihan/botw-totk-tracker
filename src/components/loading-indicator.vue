<script setup lang="ts">
import { tr as t } from '@/modules/i18n'

defineProps<{ label?: string }>()
</script>

<template>
  <span class="loading-indicator" role="status">
    <span class="i-lucide:loader-circle animate-spin" aria-hidden="true" />
    <span class="sr-only">{{ label ?? t('common.loading') }}</span>
  </span>
</template>

<style scoped>
.loading-indicator {
  display: flex;
  justify-content: center;
  align-items: center;
  color: var(--accent);
}
.loading-indicator > [aria-hidden] {
  width: 20px;
  height: 20px;
}
</style>
