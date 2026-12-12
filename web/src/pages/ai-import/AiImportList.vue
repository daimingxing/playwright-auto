<script setup lang="ts">
import EmptyArt from "../../components/EmptyArt.vue";
import ProjectHeading from "../../components/ProjectHeading.vue";
import { Back, Download, MagicStick, Setting, UploadFilled } from "@element-plus/icons-vue";
import { ElMessage } from "element-plus";
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import type {
  AiConfigView,
  AiImportBatchMeta,
  AiImportPreviewResult,
  EnvMeta
} from "../../../../shared/types";
import {
  createAiImportBatch,
  downloadAiImportTemplate,
  listAiImportBatches,
  previewAiImport
} from "../../api/ai-imports";
import { getAuthState } from "../../api/auth";
import { getAiConfig } from "../../api/config";
import { getProject } from "../../api/projects";
import { aiConfigVersion, openAiConfigDialog } from "../../state/ai-config-ui";
import { getProjectEnv, setProjectEnv } from "../../state/project-env";
import { getErrorMessage } from "../../utils/error";
import { formatBatchStatus, formatDateTime } from "./ai-import-view";

const route = useRoute();
const router = useRouter();
const projectKey = String(route.params.projectKey);
const projectName = ref("");

const loading = ref(false);
const previewing = ref(false);
const submitting = ref(false);
const envs = ref<EnvMeta[]>([]);
const selectedEnv = ref("");
const hasAuth = ref(false);
const aiConfig = ref<AiConfigView | null>(null);
const selectedModelId = ref("");
const headedMode = ref(false);
const selectedFile = ref<File | null>(null);
const preview = ref<AiImportPreviewResult | null>(null);
const batches = ref<AiImportBatchMeta[]>([]);
const fileInputRef = ref<HTMLInputElement | null>(null);

const availableModels = computed(() => aiConfig.value?.models ?? []);
const selectedModel = computed(() => availableModels.value.find((item) => item.id === selectedModelId.value) ?? null);
const hasUsableModel = computed(() => Boolean(selectedModel.value && selectedModel.value.hasApiKey));
const canSubmit = computed(
  () =>
    Boolean(selectedFile.value) &&
    Boolean(preview.value) &&
    preview.value!.errors.length === 0 &&
    preview.value!.totalCount > 0 &&
    Boolean(selectedEnv.value) &&
    hasUsableModel.value &&
    !submitting.value
);

async function loadAiModels() {
  const config = await getAiConfig();
  aiConfig.value = config;
  const exists = config.models.some((item) => item.id === selectedModelId.value);
  if (!exists) {
    selectedModelId.value = config.defaultModelId || config.models[0]?.id || "";
  }
}

async function loadAuthStatus(envKey: string) {
  if (!envKey) {
    hasAuth.value = false;
    return;
  }
  try {
    const auth = await getAuthState(projectKey, envKey);
    hasAuth.value = Boolean(auth.exists);
  } catch {
    hasAuth.value = false;
  }
}

async function loadPage() {
  loading.value = true;
  try {
    const [project, batchList] = await Promise.all([
      getProject(projectKey),
      listAiImportBatches(projectKey),
      loadAiModels()
    ]);
    projectName.value = project.name;
    envs.value = project.envs;
    const validEnv = getProjectEnv(project)?.key ?? project.defaultEnv;
    selectedEnv.value = validEnv;
    batches.value = batchList;
    await loadAuthStatus(validEnv);
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  } finally {
    loading.value = false;
  }
}

async function handleEnvChange(envKey: string) {
  setProjectEnv(projectKey, envKey);
  await loadAuthStatus(envKey);
}

async function handleDownloadTemplate() {
  try {
    await downloadAiImportTemplate();
    ElMessage.success("模板已开始下载");
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  }
}

function triggerFilePick() {
  fileInputRef.value?.click();
}

async function handleFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) {
    return;
  }
  selectedFile.value = file;
  preview.value = null;
  previewing.value = true;
  try {
    preview.value = await previewAiImport(projectKey, file);
  } catch (error) {
    selectedFile.value = null;
    ElMessage.error(getErrorMessage(error));
  } finally {
    previewing.value = false;
    input.value = "";
  }
}

async function handleSubmit() {
  if (!selectedFile.value || !canSubmit.value) {
    return;
  }

  submitting.value = true;
  try {
    const detail = await createAiImportBatch(projectKey, {
      file: selectedFile.value,
      envKey: selectedEnv.value,
      modelId: selectedModelId.value,
      mode: headedMode.value ? "headed" : "headless"
    });
    ElMessage.success("已提交后台串行执行，可随时离开并在报告页查看结果");
    await router.push(`/projects/${projectKey}/ai-imports/${detail.batch.id}`);
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  } finally {
    submitting.value = false;
  }
}

watch(aiConfigVersion, () => {
  void loadAiModels();
});

onMounted(() => {
  void loadPage();
});
</script>

<template>
  <section class="page" v-loading="loading">
    <div class="toolbar">
      <div>
        <el-button text :icon="Back" @click="router.push(`/projects/${projectKey}`)">
          返回用例管理
        </el-button>
        <ProjectHeading :project-key="projectKey" :name="projectName" title="AI 批量导入" />
      </div>
      <div class="toolbar-actions">
        <el-button :icon="Download" @click="handleDownloadTemplate">
          下载 Excel 模板
        </el-button>
      </div>
    </div>

    <div class="page-body">
      <el-card shadow="never" class="import-card">
        <template #header>
          <div class="card-header">
            <span>发起新的 AI 自动化导入</span>
            <span class="card-tip">AI 在浏览器中执行并独立复跑，验证通过的用例自动入库</span>
          </div>
        </template>

        <el-alert
          v-if="availableModels.length === 0"
          type="warning"
          show-icon
          :closable="false"
          class="mb-16"
        >
          <template #title>
            <span>尚未配置可用 AI 模型，请先完成模型配置后再发起导入。</span>
            <el-button link type="primary" :icon="Setting" class="ml-8" @click="openAiConfigDialog">
              立即配置模型
            </el-button>
          </template>
        </el-alert>

        <el-alert
          v-else-if="selectedModel && !selectedModel.hasApiKey"
          type="warning"
          show-icon
          :closable="false"
          class="mb-16"
        >
          <template #title>
            <span>当前所选模型“{{ selectedModel.name }}”未填写密钥，请先补充后再启动。</span>
            <el-button link type="primary" :icon="Setting" class="ml-8" @click="openAiConfigDialog">
              去补充密钥
            </el-button>
          </template>
        </el-alert>

        <el-alert
          v-if="selectedEnv && !hasAuth"
          type="info"
          show-icon
          :closable="false"
          class="mb-16"
          title="当前所选环境尚未保存登录态；若被测系统需要登录，建议先返回用例管理页保存登录态。"
        />

        <div class="form-row">
          <div class="form-item">
            <label>目标环境</label>
            <el-select v-model="selectedEnv" placeholder="选择环境" @change="handleEnvChange">
              <el-option
                v-for="env in envs"
                :key="env.key"
                :label="`${env.name}（${env.key}）`"
                :value="env.key"
              />
            </el-select>
          </div>

          <div class="form-item">
            <label>执行模型</label>
            <el-select v-model="selectedModelId" placeholder="选择 AI 模型">
              <el-option
                v-for="item in availableModels"
                :key="item.id"
                :label="item.hasApiKey ? `${item.name}（${item.model}）` : `${item.name}（未配密钥）`"
                :value="item.id"
              />
            </el-select>
          </div>

          <div class="form-item mode-item">
            <label>浏览器模式</label>
            <el-checkbox v-model="headedMode">
              有头模式（弹出可见浏览器窗口，默认后台无头静默运行）
            </el-checkbox>
          </div>
        </div>

        <div class="upload-bar">
          <input
            ref="fileInputRef"
            type="file"
            accept=".xlsx"
            class="hidden-input"
            @change="handleFileChange"
          />
          <el-button class="pick-file" :icon="UploadFilled" :loading="previewing" @click="triggerFilePick">
            {{ selectedFile ? `重新选择 Excel（当前：${selectedFile.name}）` : "上传测试用例 Excel（.xlsx）" }}
          </el-button>
          <el-button
            type="primary"
            :icon="MagicStick"
            :disabled="!canSubmit"
            :loading="submitting"
            @click="handleSubmit"
          >
            启动 AI 批量导入
          </el-button>
        </div>

        <div v-if="preview" class="preview-panel">
          <div class="preview-summary">
            <el-tag type="info">工作表：{{ preview.sheetName }}</el-tag>
            <el-tag type="primary">共解析 {{ preview.totalCount }} 条</el-tag>
            <el-tag type="success">将执行 {{ preview.runnableCount }} 条</el-tag>
            <el-tag v-if="preview.skippedCount > 0" type="warning">
              已存在将跳过 {{ preview.skippedCount }} 条
            </el-tag>
            <el-tag v-if="preview.errors.length > 0" type="danger">
              格式错误 {{ preview.errors.length }} 处
            </el-tag>
          </div>

          <el-alert
            v-if="preview.errors.length > 0"
            type="error"
            :closable="false"
            show-icon
            class="mb-12"
            title="请先修正以下 Excel 问题再提交"
          >
            <ul class="error-list">
              <li v-for="(err, idx) in preview.errors" :key="idx">{{ err.message }}</li>
            </ul>
          </el-alert>

          <el-table
            v-if="preview.items.length > 0"
            :data="preview.items"
            border
            size="small"
            max-height="260"
          >
            <el-table-column prop="rowNumber" label="行号" width="66" />
            <el-table-column prop="externalId" label="用例编号" width="140" />
            <el-table-column prop="module" label="所属模块" width="120">
              <template #default="{ row }">{{ row.module || "未分组" }}</template>
            </el-table-column>
            <el-table-column prop="name" label="用例名称" min-width="200" />
            <el-table-column prop="entry" label="入口页面" min-width="180" />
            <el-table-column label="导入处理" width="170">
              <template #default="{ row }">
                <el-tag v-if="row.willSkip" type="warning" size="small">
                  已存在，将跳过
                </el-tag>
                <el-tag v-else type="success" size="small">待 AI 执行</el-tag>
              </template>
            </el-table-column>
          </el-table>
        </div>
      </el-card>

      <el-card shadow="never" class="history-card">
        <template #header>
          <div class="card-header">
            <span>历史导入批次（{{ batches.length }}）</span>
          </div>
        </template>

        <el-table :data="batches" border stripe>
          <template #empty><EmptyArt kind="imports" label="暂无导入记录" /></template>
          <el-table-column label="创建时间" width="175">
            <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
          </el-table-column>
          <el-table-column prop="fileName" label="文件名" min-width="180" />
          <el-table-column prop="envKey" label="环境" width="100" />
          <el-table-column prop="modelName" label="模型" min-width="140" />
          <el-table-column label="模式" width="84">
            <template #default="{ row }">
              {{ row.mode === "headed" ? "有头" : "无头" }}
            </template>
          </el-table-column>
          <el-table-column label="执行统计" min-width="210">
            <template #default="{ row }">
              <span>总 {{ row.counts.total }}</span>
              <span class="stat-sep">·</span>
              <span class="text-success">通过 {{ row.counts.passed }}</span>
              <span class="stat-sep">·</span>
              <span class="text-danger">失败 {{ row.counts.failed }}</span>
              <span class="stat-sep">·</span>
              <span class="text-warning">跳过 {{ row.counts.skipped }}</span>
            </template>
          </el-table-column>
          <el-table-column label="状态" width="104">
            <template #default="{ row }">
              <el-tag :type="formatBatchStatus(row.status).type" size="small">
                {{ formatBatchStatus(row.status).label }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="120" fixed="right">
            <template #default="{ row }">
              <el-button
                type="primary"
                link
                @click="router.push(`/projects/${projectKey}/ai-imports/${row.id}`)"
              >
                查看报告
              </el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-card>
    </div>
  </section>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 16px var(--gutter) 18px;
  box-sizing: border-box;
  overflow: hidden;
}

.page-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-weight: 600;
}

.card-tip {
  font-size: 13px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}

.form-row {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  align-items: flex-end;
  margin-bottom: 16px;
}

.form-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 220px;
}

.form-item label {
  font-size: 13px;
  color: var(--el-text-color-regular);
}

.mode-item {
  min-width: 300px;
}

.pick-file {
  max-width: 100%;
  min-height: 42px;
  height: auto;
  border-style: dashed;
  border-color: var(--el-border-color);
  background: var(--el-fill-color-light);
  flex: 1 1 320px;
}

.pick-file :deep(span) {
  white-space: normal;
  overflow-wrap: anywhere;
  line-height: 1.5;
}

.pick-file :deep(.el-icon) {
  color: var(--accent-text);
  font-size: 19px;
}

.upload-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.hidden-input {
  display: none;
}

.preview-panel {
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid var(--el-border-color-light);
}

.preview-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}

.error-list {
  margin: 4px 0 0;
  padding-left: 18px;
}

.mb-16 {
  margin-bottom: 16px;
}

.mb-12 {
  margin-bottom: 12px;
}

.ml-8 {
  margin-left: 8px;
}

.stat-sep {
  margin: 0 4px;
  color: var(--el-text-color-secondary);
}

.text-success {
  color: var(--el-color-success);
}

.text-danger {
  color: var(--el-color-danger);
}

.text-warning {
  color: var(--el-color-warning);
}
</style>
