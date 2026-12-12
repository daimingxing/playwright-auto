<script setup lang="ts">

defineProps<{ hash: number }>();
const colors = ['#007e8b', '#336cb4', '#087aa9', '#556ab2', '#127d69', '#3564ad', '#276a86', '#327b94'];

</script>

<template>
  <svg class="stamp" viewBox="0 0 48 48" aria-hidden="true" :style="{ color: colors[(hash >>> 16) % colors.length] }">
    <path fill="currentColor" opacity=".09" d="M0 0h39l9 9v39H9l-9-9Z"/>
    <g transform="translate(24 23)" fill="currentColor" stroke="currentColor" stroke-linejoin="round">
      <path d="M-15 9 0 17 15 9" fill="none" stroke-width="2"/>
      <path d="M-13-5 0-12 13-5 0 2Z" opacity=".55"/>
      <path d="M-13-2 0 5v8l-13-7Z"/>
      <path d="M13-2 0 5v8l13-7Z" opacity=".78"/>
      <path v-if="hash % 3 === 0" d="M-7-9 6-2M-7-1 6-8" stroke="white"/>
      <path v-else-if="hash % 3 === 1" d="M-5-5 0-8 5-5 0-2Z" fill="white" stroke="none"/>
      <path v-else d="m-5-5 4 2 6-4" stroke="white" stroke-width="2" fill="none"/>
    </g>
  </svg>
</template>

<style scoped>
.stamp {
  width: 44px;
  flex: none;
}
</style>
