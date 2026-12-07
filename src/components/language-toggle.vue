<script setup lang="ts">
import { currentLocale, setLocale } from '@/modules/i18n'
import AtlasSelect from './atlas-select.vue'

defineProps<{ side?: 'top' | 'right' | 'bottom' | 'left' }>()
</script>

<template>
  <AtlasSelect class="language-select" :side="side" :model-value="currentLocale" label="Language / 语言 / 語言 / 言語 / 언어" :options="[{ value: 'zh-CN', label: '简体中文' }, { value: 'zh-TW', label: '繁體中文' }, { value: 'ja-JP', label: '日本語' }, { value: 'ko-KR', label: '한국어' }, { value: 'en-US', label: 'English' }]" @update:model-value="setLocale">
    <template #trigger>
      <span class="i-lucide:languages" aria-hidden="true" />
    </template>
  </AtlasSelect>
</template>
