<script setup lang="ts">
import mark from './mark.svg';

defineProps<{ hash: number }>();
</script>

<template>
  <img class="stamp" :src="mark" alt="" :style="{ transform: 'rotate(' + (hash % 45 - 22) + 'deg)' }" />
</template>

<style scoped>
.stamp { flex: none; width: 58px; }
</style>
