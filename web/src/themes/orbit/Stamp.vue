<script setup lang="ts">
import { useId } from 'vue';
defineProps<{ hash: number }>();
const id = useId();
const hues = ['#53deff', '#baabff', '#ffbc80', '#66ead4', '#8fb4ff', '#ff9baf'];
</script>

<template>
  <svg class="stamp" viewBox="0 0 60 60" aria-hidden="true" :style="{ color: hues[(hash >>> 8) % hues.length] }">
    <defs>
      <radialGradient :id="id" cx="28%" cy="20%" r="81%">
        <stop stop-color="white"/><stop offset=".32" stop-color="currentColor"/>
        <stop offset="1" stop-color="#08142d"/>
      </radialGradient>
      <clipPath :id="id + '-disk'"><circle cx="30" cy="30" r="19"/></clipPath>
    </defs>
    <g :transform="`rotate(${hash % 75 - 37} 30 30)`">
      <ellipse cx="30" cy="30" rx="29" ry="9" stroke="currentColor" fill="none"/>
      <circle cx="30" cy="30" r="19" :fill="`url(#${id})`" stroke="currentColor"/>
      <g :clip-path="`url(#${id}-disk)`" fill="none">
        <path v-for="i in 5" :key="i" :d="`M9 ${i * 7 + 5}q18 ${(hash >>> i) % 12} 42 -2`"
          stroke="#fff" opacity=".21" :stroke-width="(hash >>> i) % 4 + 1"/>
      </g>
      <path d="M1 30a29 9 0 0 0 58 0" fill="none" stroke="currentColor" :stroke-width="1 + hash % 3"/>
      <circle cx="53" cy="12" r="2" fill="currentColor"/>
    </g>
  </svg>
</template>

<style scoped>
.stamp { width: 54px; flex: none; }
</style>
