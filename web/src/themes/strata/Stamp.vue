<script setup lang="ts">
defineProps<{ hash: number }>();
</script>

<template>
  <svg class="stamp" viewBox="0 0 48 48" aria-hidden="true">
    <rect width="48" height="48" fill="#e3e2da"/>
    <g :transform="`rotate(${(hash % 4) * 90} 24 24)`">
      <circle :cx="14 + (hash >>> 7) % 16" cy="16" r="15" fill="#1645d3"/>
      <path d="M0 48V32L26 12 48 32V48Z" fill="#191a1e"/>
      <path v-for="i in 4" :key="i" :d="`M-2 ${26 + i * 5} 30 ${14 + i * 5}l19 9`"
        fill="none" stroke="#f8f6ee" stroke-width="2"/>
      <circle cx="39" cy="9" :r="5 + (hash >>> 3) % 5" fill="#ed482a"/>
    </g>
  </svg>
</template>

<style scoped>
.stamp { width: 44px; flex: none; }
</style>
