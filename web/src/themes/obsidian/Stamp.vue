<script setup lang="ts">
defineProps<{ hash: number }>();
const gems = ['#f7cc87', '#95dcc4', '#b9c6fd', '#efa692', '#ccb0f1', '#8fcced'];
</script>

<template>
  <svg viewBox="0 0 56 56" class="stamp" aria-hidden="true" :style="{ color: gems[(hash >>> 8) % gems.length] }">
    <g :transform="`rotate(${hash % 40 - 20} 28 28)`" stroke="currentColor" stroke-width=".8" fill="#17171a">
      <path d="M5 32 13 13 34 4 50 18 46 40 25 52Z"/>
      <path :d="`M5 32 13 13 34 4 ${19 + hash % 12} 24Z`" fill="currentColor" fill-opacity=".7"/>
      <path d="M34 4 50 18 38 32Z" fill="currentColor" fill-opacity=".4"/>
      <path d="M25 52 38 32 46 40Z" fill="currentColor" fill-opacity=".75"/>
      <path :d="`M5 32 25 52 ${19 + hash % 12} 24 38 32 50 18`" fill="currentColor" fill-opacity=".18"/>
      <path d="m13 13 9 5-5 7 15 10-5 5" fill="none" stroke="white"/>
    </g>
  </svg>
</template>

<style scoped>
.stamp { width: 50px; flex: none; }
</style>
