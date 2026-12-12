<script setup lang="ts">
import ThemeSwitcher from "./components/ThemeSwitcher.vue";
import { activeTheme } from "./themes";
import { Setting } from "@element-plus/icons-vue";
import AiConfigDialog from "./components/AiConfigDialog.vue";
import { aiConfigDialogOpen, notifyAiConfigSaved } from "./state/ai-config-ui";
</script>

<template>
  <main class="app-shell">
    <header class="app-header">
      <h1>
        <img :src="activeTheme.logo" alt="" width="35" height="35" />
        Playwright <span>自动化测试平台</span>
      </h1>
      <div class="header-actions">
        <ThemeSwitcher />
        <el-button
          :icon="Setting"
          plain
          title="AI 模型配置"
          @click="aiConfigDialogOpen = true"
        >
          模型配置
        </el-button>
      </div>
    </header>
    <div class="app-main">
      <router-view />
    </div>
    <AiConfigDialog v-model="aiConfigDialogOpen" @saved="notifyAiConfigSaved" />
  </main>
</template>

<style scoped>
:global(html),
:global(body),
:global(#app) {
  height: 100%;
  margin: 0;
  overflow: hidden;
}

.app-shell {
  display: flex;
  flex-direction: column;
  height: 100dvh;
  min-height: 100vh;
  background: var(--el-bg-color-page);
  color: var(--ink);
  overflow: hidden;
}

.app-header {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 var(--gutter);
  height: var(--header-height);
  background: var(--header-bg);
  border-bottom: var(--header-border);
}

.app-header h1 {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--header-title);
  letter-spacing: -.5px;
  font-size: 22px;
  font-weight: 800;
}

.app-header h1 span {
  margin-left: 4px;
  padding-left: 14px;
  border-left: 1px solid var(--header-divider);
  letter-spacing: 0;
  font-size: 15px;
  font-weight: 500;
  color: var(--header-subtitle);
}

@media (max-width: 620px) {
  .app-header h1 span {
    display: none;
  }
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

@media (max-width: 420px) {
  .app-header h1 {
    font-size: 17px;
    gap: 5px;
  }

  .app-header h1 img {
    width: 26px;
    height: 26px;
  }

  .header-actions {
    gap: 4px;
  }

  .header-actions :deep(.el-button) {
    padding-inline: 7px;
  }
}

.header-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}

@media (max-width: 360px) {
  .app-header h1 img {
    display: none;
  }
}

.app-main {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  isolation: isolate;
  position: relative;
}

/* 只在工作区边缘露出主题图，保留面板的原有底色。 */
.app-main:not(:has(.project-workspace))::before {
  content: var(--depth-content, none);
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background: var(--depth-art);
  mask-image: linear-gradient(90deg, #000, #0002 18%, transparent 44%, #0002 78%, #000);
  opacity: .48;
}
</style>
