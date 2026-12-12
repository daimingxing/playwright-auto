<script setup lang="ts">
import { computed } from 'vue';
import { activeTheme } from '../themes';

const props = defineProps<{ projectKey: string }>();
// 同一主题下，图案和颜色只依赖项目标识，列表排序、筛选或迁移不改变项目外观。
const hash = computed(() => {
  let value = 2166136261;
  for (const char of props.projectKey) {
    value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  }
  return value >>> 0;
});
</script>

<template>
  <component :is="activeTheme.stamp" :hash="hash" />
</template>
