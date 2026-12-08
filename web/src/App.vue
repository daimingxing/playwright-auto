<script setup lang="ts">
import { Setting } from "@element-plus/icons-vue";
import AiConfigDialog from "./components/AiConfigDialog.vue";
import { aiConfigDialogOpen, notifyAiConfigSaved } from "./state/ai-config-ui";
</script>

<template>
  <main class="app-shell">
    <header class="app-header">
      <h1>Playwright 自动化测试平台</h1>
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
  background: #f4f8fc;
  color: #1f2937;
  overflow: hidden;
}

.app-header {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 28px;
  background: #ffffff;
  border-bottom: 1px solid #e5e7eb;
}

.app-header h1 {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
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
