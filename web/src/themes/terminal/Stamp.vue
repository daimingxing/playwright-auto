<script setup lang="ts">
import { computed } from 'vue';
const props = defineProps<{ hash: number }>();
const variant = computed(() => props.hash % 4);
const code = computed(() => (props.hash >>> 8).toString(16).slice(-4).toUpperCase());
</script>

<template>
  <svg class="stamp terminal-stamp" viewBox="0 0 48 48" aria-hidden="true">
    <rect x="3" y="5" width="42" height="31" rx="3" fill="#10251a" stroke="#68c986" stroke-width="2"/>
    <path d="M7 10h34v21H7z" fill="#07120b"/>
    <path v-if="variant===0" d="m12 16 5 4-5 4m8 0h9" fill="none" stroke="#9aefaf" stroke-width="2.5" stroke-linecap="square"/>
    <path v-else-if="variant===1" d="M12 16h17M12 21h22M12 26h12" stroke="#83d99a" stroke-width="2"/>
    <path v-else-if="variant===2" d="M12 16h6v6h-6zm10 0h12v3H22zm0 6h17v4H22z" fill="#83d99a"/>
    <path v-else d="M12 17h20M12 22h14M12 27h23" stroke="#83d99a" stroke-width="2" stroke-dasharray="4 2"/>
    <path d="M18 37h12m-10 0-3 5m11-5 3 5M12 43h24" stroke="#68c986" stroke-width="2" stroke-linecap="square"/>
    <text x="35" y="28" fill="#b7f5c5" font-size="5" font-family="monospace">{{ code }}</text>
  </svg>
</template>

<style scoped>
.stamp { width: 42px; flex: none; }
</style>
