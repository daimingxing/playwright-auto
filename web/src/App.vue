<script setup lang="ts">
import { Setting } from "@element-plus/icons-vue";
import AiConfigDialog from "./components/AiConfigDialog.vue";
import { aiConfigDialogOpen, notifyAiConfigSaved } from "./state/ai-config-ui";
</script>

<template>
  <main class="app-shell">
    <header class="app-header">
      <h1>
        <img src="./mark.svg" alt="" width="35" height="35" />
        Playwright <span>自动化测试平台</span>
      </h1>
      <div class="header-actions">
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
  background: #f6f5ef;
  color: #242520;
  overflow: hidden;
}

.app-header {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 var(--gutter);
  height: 64px;
  background: #fffef9;
  border-bottom: 1px solid #d8d7cc;
}

.app-header h1 {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  letter-spacing: -0.7px;
  font-size: 22px;
  font-weight: 800;
}

.app-header h1 span {
  margin-left: 4px;
  padding-left: 14px;
  border-left: 1px solid var(--el-border-color);
  letter-spacing: 0;
  font-size: 15px;
  font-weight: 500;
  color: #53534b;
}

@media (max-width: 520px) {
  .app-header h1 span {
    display: none;
  }
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.app-main {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
</style>
