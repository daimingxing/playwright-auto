<script setup lang="ts">
import { useId } from 'vue';
defineProps<{ hash: number }>();
const id = useId();
</script>

<template>
  <svg class="stamp" viewBox="0 0 72 60" aria-hidden="true">
    <defs>
      <radialGradient :id="id">
        <stop stop-color="#050402" offset=".4"/>
        <stop stop-color="#fff9ce" offset=".46"/>
        <stop stop-color="#ffb644" offset=".51"/>
        <stop stop-color="#e67909" stop-opacity=".36" offset=".65"/>
        <stop stop-color="#ea7104" stop-opacity="0" offset="1"/>
      </radialGradient>
    </defs>
    <g :transform="`rotate(${hash % 62 - 31} 36 30)`" fill="none">
      <circle cx="36" cy="30" :r="24 + (hash >>> 8) % 7" :fill="`url(#${id})`"/>
      <ellipse cx="36" cy="31" rx="34" :ry="2 + (hash >>> 5) % 5" stroke="#df892e"/>
      <path d="M1 30 Q36 35 71 30 Q35 41 1 30" fill="#fff1b4"/>
      <path d="M3 33Q32 46 68 33" stroke="#ffcf71" opacity=".7"/>
    </g>
  </svg>
</template>

<style scoped>
.stamp { flex: none; width: 64px; }
</style>
