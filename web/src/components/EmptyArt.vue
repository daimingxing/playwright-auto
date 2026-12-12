<script setup lang="ts">
defineProps<{
  kind: 'projects' | 'cases' | 'steps' | 'reports' | 'trash' | 'imports';
  label: string;
}>();
</script>

<template>
  <span class="empty-art">
    <svg viewBox="0 0 124 68" aria-hidden="true" fill="none" stroke="var(--el-text-color-regular)" stroke-width="2" stroke-linejoin="round">
      <circle cx="80" cy="28" r="21" fill="var(--art-tint)" stroke="none"/>
      <path d="M9 57h105m-86 5h52m5 0h8M19 24h10m-5-5v10m75 7h9m-4-4v8" stroke-width="1.3"/>
      <g v-if="kind === 'projects'">
        <path d="m14 57 26-28 10 9 18-19 39 38Z" fill="var(--el-bg-color)"/>
        <path d="m43 57 23-24 5 6 5-4 19 22M68 19V3"/>
        <path d="M69 3v10l18-5Z" fill="var(--accent)"/>
      </g>
      <g v-else-if="kind === 'trash'">
        <path d="M22 24h53l10 22H34z" fill="var(--el-bg-color)"/>
        <path d="M77 28h12l9 11v9H78zM30 31h38" fill="var(--accent)"/>
        <circle v-for="x in [42, 59, 86]" :key="x" :cx="x" cy="49" r="8" fill="var(--el-bg-color)"/>
      </g>
      <g v-else-if="kind === 'steps'">
        <path d="M26 48h49a9 9 0 0 0 0-18H48a9 9 0 0 1 0-18h46" stroke-dasharray="4 3"/>
        <circle cx="26" cy="48" r="6" fill="var(--accent)"/>
        <circle cx="62" cy="30" r="5" fill="var(--el-bg-color)"/>
        <path d="m86 5 9 7-9 7"/>
      </g>
      <g v-else>
        <path d="M35 16h40v41H35z" fill="var(--el-fill-color-light)" transform="rotate(-9 55 37)"/>
        <path d="M44 7h30l12 12v38H44z" fill="var(--el-bg-color)"/>
        <path d="M74 7v13h12" fill="var(--accent)"/>
        <path v-if="kind === 'imports'" d="M65 24v19m-8-8 8 8 8-8m-20 7v6h24v-6" stroke="var(--accent-text)" stroke-width="3"/>
        <path v-else-if="kind === 'reports'" d="M54 47V36h5v11zm9 0V25h5v22zm9 0V31h5v16z" fill="var(--accent)"/>
        <g v-else>
          <path d="M51 23h16M51 31h26M51 39h21M51 47h11"/>
          <path d="m68 49 2-7 21-21 5 5-21 21z" fill="var(--accent)"/>
        </g>
      </g>
    </svg>
    {{ label }}
  </span>
</template>

<style scoped>
.empty-art {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 12px 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

svg {
  width: 96px;
}

@media (max-height: 720px) {
  svg {
    width: 72px;
  }
}
</style>
