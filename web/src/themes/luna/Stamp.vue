<script setup lang="ts">
import { computed, useId } from 'vue';

const props = defineProps<{ hash: number }>();
const id = useId();
// 月相由项目标识确定，避免列表排序后图案改变。
const phase = computed(() => (props.hash >>> 8) % 7);
</script>

<template>
  <svg class="stamp" viewBox="0 0 60 60" aria-hidden="true">
    <defs>
      <radialGradient :id="id" cx="28%" cy="22%" r="78%">
        <stop stop-color="#ffffff"/><stop offset=".8" stop-color="#c5c6c8"/><stop offset="1" stop-color="#8d9097"/>
      </radialGradient>
      <clipPath :id="id + '-light'">
        <path :d="`M30 8a22 22 0 0 0 0 44Q${phase * 9} 30 30 8`"/>
      </clipPath>
    </defs>
    <circle cx="30" cy="30" r="27" stroke="#575960" fill="none" stroke-dasharray="1 4"/>
    <g :transform="`rotate(${hash % 56 - 28 + (hash % 2) * 180} 30 30)`">
      <circle cx="30" cy="30" r="22" fill="#0b0c0e" stroke="#666870"/>
      <g :clip-path="`url(#${id}-light)`">
        <circle cx="30" cy="30" r="22" :fill="`url(#${id})`"/>
        <circle v-for="i in 14" :key="i" :cx="10 + ((hash >>> i) % 35)"
          :cy="10 + ((hash >>> (i + 7)) % 40)" :r="1 + i % 4" fill="#191b20" opacity=".14"/>
      </g>
    </g>
  </svg>
</template>

<style scoped>
.stamp { flex: none; width: 52px; }
</style>
