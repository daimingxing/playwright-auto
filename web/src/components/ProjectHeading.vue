<script setup lang="ts">
import ProjectStamp from './ProjectStamp.vue';

defineProps<{ projectKey: string; name: string; title: string }>();
</script>

<template>
  <h2 class="project-heading">
    <ProjectStamp :project-key="projectKey" />
    <span>{{ name || projectKey }}</span>
    <code v-if="name && name !== projectKey">{{ projectKey }}</code>
    <span class="section-title">{{ title }}</span>
  </h2>
</template>

<style scoped>
.project-heading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.project-heading .stamp {
  width: 28px;
}

code {
  color: var(--el-text-color-secondary);
  font: 14px Consolas, monospace;
}

.section-title {
  border-left: 1px solid var(--el-border-color);
  padding-left: 12px;
  font-size: 16px;
  font-weight: 500;
  color: var(--el-text-color-regular);
}
</style>
