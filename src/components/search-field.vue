<script setup lang="ts">
import { tr as t } from '@/modules/i18n'

defineOptions({ inheritAttrs: false })
defineProps<{ label: string, placeholder?: string, closable?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const search = defineModel<string>({ required: true })
const input = ref<HTMLInputElement>()
defineExpose({
  focus: () => input.value?.focus(),
  select() {
    input.value?.focus()
    input.value?.select()
  },
})
</script>

<template>
  <label class="app-search">
    <span class="i-lucide:search" aria-hidden="true" />
    <input ref="input" v-model="search" v-bind="$attrs" autocomplete="off" :aria-label="label" :placeholder="placeholder ?? label">
    <button v-if="search || closable" type="button" class="icon-button" :aria-label="t(search ? 'explore.clear-search' : 'point.close')" @click="search ? search = '' : emit('close')">
      <span class="i-lucide:x" aria-hidden="true" />
    </button>
  </label>
</template>
