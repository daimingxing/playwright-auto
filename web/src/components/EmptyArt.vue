<script setup lang="ts">
import { activeTheme } from '../themes';

defineProps<{
  kind: 'projects' | 'cases' | 'steps' | 'reports' | 'trash' | 'imports';
  label: string;
}>();
</script>

<template>
  <span class="empty-art">
    <svg viewBox="0 0 180 90" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">
      <g v-if="activeTheme.id === 'precision'">
        <path d="M18 77h144M36 76v-9h42v9M46 66V51l29-35 50 9v12L82 31 63 56v10Z" fill="var(--art-tint)"/>
        <path d="M117 31v11l-7 6v7m14-24v11l7 6v7M56 54l22-30 43 7"/>
        <circle v-for="(x,i) in [55,78,121]" :key="x" :cx="x" :cy="[54,24,31][i]" r="7" fill="var(--el-bg-color)"/>
        <path d="M110 60h21v16h-21zM19 54h15M27 46v16" fill="var(--accent)" stroke="var(--accent-text)"/>
      </g>
      <g v-else-if="activeTheme.id === 'ink'" stroke="none">
        <circle cx="115" cy="25" r="14" fill="var(--accent)"/>
        <path fill="currentColor" opacity=".28" d="M12 53 58 14l11 12 9-6 43 33Z"/>
        <path fill="var(--ink)" d="M47 54 96 29l16 11 14-6 43 20Zm21 10h48l-10 6H78Z"/>
        <path stroke="currentColor" d="M25 60h44m19 4V46l16 18m9 9h31m-88 4h38"/>
      </g>
      <g v-else-if="activeTheme.id === 'obsidian'" stroke="var(--accent)">
        <path d="M61 61 69 28 95 9l23 18 8 29-32 21Z" fill="var(--el-bg-color)"/>
        <path d="M69 28 99 34 95 9ZM99 34 126 56 118 27ZM61 61 94 77 84 51Z" fill="currentColor" fill-opacity=".3"/>
        <path d="M69 28 84 51 99 34 94 77m5-43 19-7M40 41l7-10 7 8-5 8Zm93 17 10-9 4 12Z"/>
      </g>
      <g v-else-if="activeTheme.id === 'luna'">
        <path d="M16 82Q91 56 164 82M31 26h8m-4-4v8m97-16h6m-3-3v6"/>
        <g transform="rotate(-23 90 40)">
          <path d="M43 32h29v16H43zm65 0h29v16h-29Z" fill="var(--art-tint)"/>
          <path d="M43 40h94M53 32v16m9-16v16m56-16v16m9-16v16M90 28V14"/>
          <path d="M77 29h26v22H77zm2-13q11 21 22 0Z" fill="var(--ink)"/>
        </g>
      </g>
      <g v-else-if="activeTheme.id === 'gravity'" transform="rotate(-10 90 45)">
        <ellipse cx="90" cy="45" rx="78" ry="11" stroke="var(--accent)" opacity=".55"/>
        <circle cx="90" cy="45" r="29" fill="#090705" stroke="var(--accent)" stroke-width="5"/>
        <path d="M12 45Q46 44 63 30Q57 47 12 45M168 45Q134 44 117 30Q123 47 168 45M12 45Q90 53 168 45" stroke="#ffdc96" stroke-width="3"/>
      </g>
      <g v-else-if="activeTheme.id === 'strata'" stroke="none">
        <path d="M32 72V26l46 46Z" fill="var(--ink)"/>
        <circle cx="94" cy="31" r="21" fill="var(--accent)"/>
        <path d="M84 72l33-33h32v33Z" fill="var(--el-color-primary)"/>
      </g>
      <g v-else stroke="var(--accent)">
        <rect x="40" y="12" width="100" height="58" rx="4"/>
        <path d="M49 21h82v40H49ZM70 78h40M60 32l10 8-10 8"/>
        <path class="cursor" d="M77 33h9v16h-9Z" fill="var(--accent)"/>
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
  width: min(148px, 100%);
  height: auto;
}

@media (prefers-reduced-motion: no-preference) {
  .cursor { animation: terminal-cursor .48s step-end infinite; }
}

@media (max-height: 720px) {
  svg {
    width: 72px;
  }
}
</style>
