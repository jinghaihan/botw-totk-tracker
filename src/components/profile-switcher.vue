<script setup lang="ts">
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuItemIndicator, DropdownMenuPortal, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuTrigger } from 'reka-ui'
import { tr as t } from '@/modules/i18n'

const props = defineProps<{ options: { value: string, label: string }[], compact: boolean, disabled?: boolean }>()
const emit = defineEmits<{ import: [], export: [] }>()
const model = defineModel<string>({ required: true })
const name = computed(() => props.options.find(option => option.value === model.value)?.label ?? '')
</script>

<template>
  <DropdownMenuRoot>
    <DropdownMenuTrigger class="profile-switch-trigger filter-trigger" :class="compact ? 'header-profile' : 'drawer-profile'" :aria-label="t('profile.switch')" :title="name">
      <span>{{ name }}</span><span class="i-lucide:chevrons-up-down" aria-hidden="true" />
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent class="select-menu profile-switch-menu" :class="{ 'profile-switch-desktop': !compact }" align="start" :side-offset="6" :collision-padding="12">
        <DropdownMenuRadioGroup class="profile-switch-options" :model-value="model" :aria-label="t('profile.switch')" @update:model-value="model = String($event)">
          <DropdownMenuRadioItem v-for="option in options" :key="option.value" :value="option.value" class="select-item profile-switch-option">
            <span>{{ option.label }}</span>
            <DropdownMenuItemIndicator class="profile-switch-check">
              <span class="i-lucide:check" />
            </DropdownMenuItemIndicator>
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator class="profile-switch-separator" />
        <DropdownMenuItem class="select-item profile-quick-import" :disabled="disabled" @select="emit('import')">
          <span class="i-lucide:upload" aria-hidden="true" /><span class="profile-quick-label">{{ t('profile.quick-import') }}</span>
        </DropdownMenuItem>
        <DropdownMenuItem class="select-item profile-quick-export" :disabled="disabled" @select="emit('export')">
          <span class="i-lucide:download" aria-hidden="true" /><span class="profile-quick-label">{{ t('profile.quick-export') }}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>

<style>
.profile-switch-trigger > span:first-child {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.profile-switch-trigger > span:last-child {
  flex: none;
}
.profile-switch-menu {
  z-index: 220;
  width: min(288px, calc(100vw - 24px));
  display: flex;
  flex-direction: column;
  max-height: var(--reka-dropdown-menu-content-available-height);
}
.profile-switch-desktop {
  width: var(--reka-dropdown-menu-trigger-width);
}
.profile-switch-options {
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  max-height: min(320px, 45dvh);
}
.profile-switch-menu > .select-item,
.profile-switch-separator {
  flex-shrink: 0;
}
.profile-switch-menu .select-item {
  justify-content: flex-start;
  min-height: 44px;
  padding: 9px 10px;
  gap: 10px;
}
.profile-switch-option > span:first-child {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.profile-switch-menu .profile-quick-import > span[aria-hidden],
.profile-switch-menu .profile-quick-export > span[aria-hidden] {
  display: block;
  flex: none;
  width: 16px;
  height: 16px;
  transform: translateY(-1px);
  color: var(--accent);
}
.profile-quick-label {
  display: block;
  line-height: 20px;
}
.profile-switch-check {
  display: flex;
  flex: none;
}
.profile-switch-check > span {
  display: block;
  width: 16px;
  height: 16px;
}
.profile-switch-separator {
  height: 1px;
  margin: 5px 6px;
  background: var(--line);
}
</style>
