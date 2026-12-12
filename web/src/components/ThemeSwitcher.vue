<script setup lang="ts">
import { Check, Brush } from '@element-plus/icons-vue';
import { ref } from 'vue';
import { activeTheme, selectTheme, themes } from '../themes';

const visible = ref(false);
const trigger = ref<HTMLButtonElement>();

function close() {
  visible.value = false;
  trigger.value?.focus();
}
</script>

<template>
  <el-popover
    v-model:visible="visible"
    trigger="click"
    placement="bottom-end"
    :width="536"
    :show-after="0"
    popper-class="appearance-panel"
    :show-arrow="false"
  >
    <template #reference>
      <button ref="trigger" class="appearance-trigger el-button" type="button"
        :aria-expanded="visible" :title="`外观 · 当前为${activeTheme.name}`" @keydown.esc="close">
        <el-icon><Brush /></el-icon><span>外观</span>
      </button>
    </template>
    <div role="group" aria-label="界面外观" @keydown.esc.stop="close">
      <strong>界面外观</strong>
      <div class="choices">
        <button v-for="theme in themes" :key="theme.id" type="button"
          :aria-pressed="theme.id === activeTheme.id" class="choice"
          @click="selectTheme(theme.id); close()">
          <span class="miniature" :data-theme="theme.id" aria-hidden="true">
            <span class="mini-header"><img :src="theme.logo" alt="" />Playwright</span>
            <img class="mini-banner" :src="theme.banner" alt="" />
          </span>
          <span class="label">{{ theme.name }}<el-icon v-if="theme.id === activeTheme.id"><Check /></el-icon></span>
        </button>
      </div>
    </div>
  </el-popover>
</template>

<style scoped>
:global(.appearance-panel.el-popover) {
  max-width: calc(100vw - 24px);
  max-height: calc(100dvh - 88px);
  overflow-y: auto;
  padding: 16px;
  border-radius: var(--dialog-radius);
  box-shadow: 0 10px 32px #14222e20;
}

.choices {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(125px, 100%), 1fr));
  gap: 12px;
  margin-top: 12px;
}

.choice {
  cursor: pointer;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  color: var(--el-text-color-primary);
  background: var(--el-bg-color);
  padding: 3px;
  font: inherit;
}

.choice:hover, .choice[aria-pressed="true"] {
  border-color: var(--accent);
}

.choice[aria-pressed="true"] {
  box-shadow: 0 0 0 1px var(--accent);
}

.miniature {
  display: block;
  background: var(--banner-bg);
  overflow: hidden;
  border-radius: 5px;
}

.mini-header, .label {
  display: flex;
  align-items: center;
  font-weight: 600;
}

.mini-header {
  gap: 4px;
  padding: 4px 7px;
  background: var(--header-bg);
  color: var(--header-title);
  font-size: 10px;
  line-height: 14px;
  border-bottom: var(--header-border);
}

.mini-header img {
  width: 13px;
}

.mini-banner {
  display: block;
  width: 100%;
  height: 62px;
  object-fit: cover;
  object-position: 62% center;
}

.label {
  padding: 8px 7px 4px;
  justify-content: space-between;
}

.label .el-icon {
  color: var(--accent-text);
}
</style>
