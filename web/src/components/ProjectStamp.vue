<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ projectKey: string }>();
const colors = ['#e85c22', '#926028', '#396689', '#a44135', '#546941', '#247766', '#99516c', '#387988'];

// 图案和颜色只依赖项目标识，列表排序、筛选或迁移不改变项目外观。
const hash = computed(() => {
  let value = 2166136261;
  for (const char of props.projectKey) {
    value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  }
  return value >>> 0;
});
const shape = computed(() => hash.value % 12);
</script>

<template>
  <svg class="stamp" viewBox="0 0 48 48" aria-hidden="true" :style="{ color: colors[(hash >>> 16) % colors.length] }" fill="currentColor">
    <path v-if="shape === 0" d="M1 40 18 7l7 14 6-11 16 30H32L18 16 6 40z"/>
    <g v-else-if="shape === 1" fill="none" stroke="currentColor" stroke-width="4">
      <circle cx="18" cy="18" r="15"/><circle cx="30" cy="30" r="15"/>
    </g>
    <path v-else-if="shape === 2" d="M1 16 24 3l23 13-23 13zM1 25l6-3 17 10 17-10 6 3-23 13zM1 34l6-3 17 10 17-10 6 3-23 13z"/>
    <g v-else-if="shape === 3">
      <path v-for="i in 12" :key="i" :transform="`rotate(${i * 30} 24 24)`" d="M21 1h6l-1 17h-4z"/>
    </g>
    <path v-else-if="shape === 4" d="M3 13 23 2v19L3 32zm42 0L26 2v19l19 11zM24 24 5 35l19 11 19-11z"/>
    <g v-else-if="shape === 5">
      <path v-for="i in 4" :key="i" :transform="`rotate(${i * 90} 24 24)`" d="M26 2a22 22 0 0 1 20 20H32a9 9 0 0 0-6-6Z"/>
    </g>
    <path v-else-if="shape === 6" d="M23 2 9 17h14zm3 0v15h14zM8 20l15 26V20zm18 0v26l15-26z"/>
    <g v-else-if="shape === 7" stroke="currentColor" fill="none" stroke-width="4">
      <circle cx="24" cy="24" r="16"/><circle cx="24" cy="24" r="4"/>
      <path d="M24 1v12m0 22v12M1 24h12m22 0h12"/>
    </g>
    <path v-else-if="shape === 8" d="M2 25a22 22 0 0 1 44 0zM3 28h42l-3 5H6zm5 8h32l-6 5H14z"/>
    <path v-else-if="shape === 9" d="M2 37 15 9h8L10 37zm12 0L27 9h8L22 37zm12 0L39 9h8L34 37z"/>
    <g v-else-if="shape === 10">
      <path v-for="i in 4" :key="i" :transform="`rotate(${i * 90} 24 24)`" d="M23 23Q1 23 1 1q22 0 22 22"/>
    </g>
    <g v-else stroke="currentColor" stroke-width="4" fill="none">
      <path v-for="i in 4" :key="i" :transform="`translate(0 ${i * 8})`" d="M3 16Q11 0 24 10t21-4"/>
    </g>
  </svg>
</template>

<style scoped>
.stamp {
  width: 42px;
  flex: none;
}
</style>
