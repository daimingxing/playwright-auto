<script setup lang="ts">
import { Back, CircleClose, RefreshRight, View } from "@element-plus/icons-vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import type {
  AiConfigView,
  AiImportBatchMeta,
  AiImportItemDetail,
  AiImportItemStatus,
  AiImportItemSummary
} from "../../../../shared/types";
import {
  cancelAiImportBatch,
  getAiImportArtifactUrl,
  getAiImportBatchDetail,
  getAiImportItemDetail,
  retryAiImportItem
} from "../../api/ai-imports";
import { getAiConfig } from "../../api/config";
import { getErrorMessage } from "../../utils/error";
import {
  computeBatchProgress,
  filterBatchItems,
  formatBatchStatus,
  formatDateTime,
  formatDuration,
  formatFailureCategory,
  formatItemStatus
} from "./ai-import-view";

const route = useRoute();
const router = useRouter();
const projectKey = String(route.params.projectKey);
const batchId = String(route.params.batchId);

const loading = ref(false);
const cancelling = ref(false);
const batch = ref<AiImportBatchMeta | null>(null);
const items = ref<AiImportItemSummary[]>([]);
const statusFilter = ref<AiImportItemStatus | "all">("all");
const moduleFilter = ref("all");

const drawerOpen = ref(false);
const drawerLoading = ref(false);
const activeItem = ref<AiImportItemDetail | null>(null);

const retryDialogOpen = ref(false);
const retrySubmitting = ref(false);
const retryTarget = ref<AiImportItemSummary | null>(null);
const retryExtraHint = ref("");
const retryModelId = ref("");
const retryHeaded = ref(false);
const aiConfig = ref<AiConfigView | null>(null);

let pollTimer: ReturnType<typeof setInterval> | null = null;
let disposed = false;

const moduleOptions = computed(() => {
  const set = new Set(items.value.map((item) => item.module).filter(Boolean));
  return Array.from(set);
});

const filteredItems = computed(() =>
  filterBatchItems(items.value, statusFilter.value, moduleFilter.value)
);

const progress = computed(() =>
  batch.value ? computeBatchProgress(batch.value.counts) : 0
);

const isRunning = computed(() => batch.value?.status === "running");

const batchDetectedUiFrameworks = computed(() => {
  const seen = new Map<string, string>();
  for (const item of items.value) {
    for (const fw of item.detectedUiFrameworks ?? []) {
      if (!seen.has(fw.id)) {
        seen.set(fw.id, fw.label);
      }
    }
  }
  return Array.from(seen.entries()).map(([id, label]) => ({ id, label }));
});

const screenshotUrls = computed(() => {
  if (!activeItem.value) {
    return [];
  }
  return activeItem.value.screenshots.map((fileName) => ({
    fileName,
    url: getAiImportArtifactUrl(projectKey, batchId, activeItem.value!.id, fileName)
  }));
});

function stopPolling() {
  if (pollTimer !== null) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function ensurePolling() {
  if (disposed) {
    stopPolling();
    return;
  }
  if (isRunning.value && pollTimer === null) {
    pollTimer = setInterval(() => {
      void refreshDetail(true);
    }, 2500);
  } else if (!isRunning.value) {
    stopPolling();
  }
}

async function refreshDetail(silent = false) {
  if (disposed) {
    return;
  }
  if (!silent) {
    loading.value = true;
  }
  try {
    const detail = await getAiImportBatchDetail(projectKey, batchId);
    if (disposed) {
      return;
    }
    batch.value = detail.batch;
    items.value = detail.items;
    ensurePolling();

    if (drawerOpen.value && activeItem.value) {
      const targetItemId = activeItem.value.id;
      const updated = await getAiImportItemDetail(projectKey, batchId, targetItemId);
      if (!disposed && drawerOpen.value && activeItem.value?.id === targetItemId) {
        activeItem.value = updated;
      }
    }
  } catch (error) {
    if (!silent) {
      ElMessage.error(getErrorMessage(error));
    }
  } finally {
    if (!silent) {
      loading.value = false;
    }
  }
}

async function openItemDrawer(row: AiImportItemSummary) {
  drawerOpen.value = true;
  drawerLoading.value = true;
  try {
    activeItem.value = await getAiImportItemDetail(projectKey, batchId, row.id);
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  } finally {
    drawerLoading.value = false;
  }
}

async function handleCancelBatch() {
  try {
    await ElMessageBox.confirm(
      "确定要中止当前批次吗？正在执行的条目会立即停止，剩余排队条目将不再执行。",
      "中止批量导入",
      { confirmButtonText: "确认中止", cancelButtonText: "继续运行", type: "warning" }
    );
  } catch {
    return;
  }

  cancelling.value = true;
  try {
    await cancelAiImportBatch(projectKey, batchId);
    ElMessage.success("已发送中止指令");
    await refreshDetail(true);
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  } finally {
    cancelling.value = false;
  }
}

async function openRetryDialog(row: AiImportItemSummary) {
  retryTarget.value = row;
  retryExtraHint.value = "";
  retryModelId.value = batch.value?.modelId ?? "";
  retryHeaded.value = batch.value?.mode === "headed";
  retryDialogOpen.value = true;
  if (!aiConfig.value) {
    try {
      aiConfig.value = await getAiConfig();
    } catch {
      // 忽略模型列表刷新失败，保留批次原模型
    }
  }
}

async function submitRetry() {
  if (!retryTarget.value) {
    return;
  }
  retrySubmitting.value = true;
  try {
    await retryAiImportItem(projectKey, batchId, retryTarget.value.id, {
      extraHint: retryExtraHint.value.trim() || undefined,
      modelId: retryModelId.value || undefined,
      mode: retryHeaded.value ? "headed" : "headless"
    });
    retryDialogOpen.value = false;
    ElMessage.success("已提交单条重试，正在后台执行");
    await refreshDetail(true);
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  } finally {
    retrySubmitting.value = false;
  }
}

function goToCase(caseKey: string) {
  void router.push(`/projects/${projectKey}/cases/${caseKey}`);
}

onMounted(() => {
  void refreshDetail(false);
});

onBeforeUnmount(() => {
  disposed = true;
  stopPolling();
});
</script>

<template>
  <section class="page" v-loading="loading">
    <div class="toolbar">
      <div>
        <el-button text :icon="Back" @click="router.push(`/projects/${projectKey}/ai-imports`)">
          返回 AI 导入列表
        </el-button>
        <h2>导入批次诊断报告</h2>
      </div>
      <div class="toolbar-actions">
        <el-button
          v-if="isRunning"
          type="danger"
          plain
          :icon="CircleClose"
          :loading="cancelling"
          @click="handleCancelBatch"
        >
          中止剩余任务
        </el-button>
      </div>
    </div>

    <div v-if="batch" class="page-body">
      <el-card shadow="never" class="summary-card">
        <div class="summary-top">
          <div class="summary-meta">
            <el-tag :type="formatBatchStatus(batch.status).type" size="large">
              {{ formatBatchStatus(batch.status).label }}
            </el-tag>
            <span class="meta-item">文件：<strong>{{ batch.fileName }}</strong></span>
            <span class="meta-item">环境：{{ batch.envKey }}</span>
            <span class="meta-item">模型：{{ batch.modelName }}</span>
            <span class="meta-item">模式：{{ batch.mode === "headed" ? "有头" : "无头" }}</span>
            <span class="meta-item">开始时间：{{ formatDateTime(batch.createdAt) }}</span>
            <span v-if="batchDetectedUiFrameworks.length > 0" class="meta-item ui-framework-meta">
              <span>识别 UI 框架：</span>
              <el-tag
                v-for="fw in batchDetectedUiFrameworks"
                :key="fw.id"
                type="primary"
                effect="plain"
                size="small"
              >
                {{ fw.label }}
              </el-tag>
            </span>
          </div>
          <div class="summary-counts">
            <span>总计 {{ batch.counts.total }}</span>
            <span class="text-success">通过入库 {{ batch.counts.passed }}</span>
            <span class="text-danger">未通过 {{ batch.counts.failed }}</span>
            <span class="text-warning">已跳过 {{ batch.counts.skipped }}</span>
            <span v-if="batch.counts.running > 0" class="text-primary">测试中 {{ batch.counts.running }}</span>
            <span v-if="batch.counts.pending > 0">排队中 {{ batch.counts.pending }}</span>
            <span v-if="batch.counts.cancelled > 0">已中止 {{ batch.counts.cancelled }}</span>
          </div>
        </div>
        <el-progress
          :percentage="progress"
          :status="batch.status === 'completed' && batch.counts.failed === 0 ? 'success' : undefined"
          :stroke-width="10"
        />
      </el-card>

      <el-card shadow="never" class="table-card">
        <div class="filter-bar">
          <el-radio-group v-model="statusFilter" size="small">
            <el-radio-button value="all">全部（{{ items.length }}）</el-radio-button>
            <el-radio-button value="passed">已通过（{{ batch.counts.passed }}）</el-radio-button>
            <el-radio-button value="failed">未通过（{{ batch.counts.failed }}）</el-radio-button>
            <el-radio-button value="skipped">已跳过（{{ batch.counts.skipped }}）</el-radio-button>
            <el-radio-button value="running">测试中（{{ batch.counts.running }}）</el-radio-button>
            <el-radio-button value="cancelled">已中止（{{ batch.counts.cancelled }}）</el-radio-button>
          </el-radio-group>

          <el-select v-model="moduleFilter" size="small" class="module-select">
            <el-option label="全部模块" value="all" />
            <el-option v-for="mod in moduleOptions" :key="mod" :label="mod" :value="mod" />
          </el-select>
        </div>

        <el-table :data="filteredItems" border stripe>
          <el-table-column prop="externalId" label="用例编号" width="135" />
          <el-table-column prop="module" label="所属模块" width="115" />
          <el-table-column prop="name" label="用例名称" min-width="200" />
          <el-table-column label="状态" width="130">
            <template #default="{ row }">
              <el-tag :type="formatItemStatus(row.status).type" size="small">
                {{ formatItemStatus(row.status).label }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="失败归因" width="145">
            <template #default="{ row }">
              <el-tag
                v-if="formatFailureCategory(row.failureCategory)"
                :type="formatFailureCategory(row.failureCategory)!.type"
                size="small"
                effect="plain"
              >
                {{ formatFailureCategory(row.failureCategory)!.label }}
              </el-tag>
              <span v-else class="muted">-</span>
            </template>
          </el-table-column>
          <el-table-column prop="summary" label="结论摘要" min-width="240" show-overflow-tooltip />
          <el-table-column label="耗时" width="90">
            <template #default="{ row }">{{ formatDuration(row.durationMs) }}</template>
          </el-table-column>
          <el-table-column label="操作" width="210" fixed="right">
            <template #default="{ row }">
              <el-button type="primary" link :icon="View" @click="openItemDrawer(row)">
                诊断详情
              </el-button>
              <el-button
                v-if="row.caseKey"
                type="success"
                link
                @click="goToCase(row.caseKey)"
              >
                查看脚本
              </el-button>
              <el-button
                v-else-if="row.existingCaseKey"
                type="warning"
                link
                @click="goToCase(row.existingCaseKey)"
              >
                已有用例
              </el-button>
              <el-button
                v-if="row.status === 'failed' || row.status === 'cancelled'"
                type="warning"
                link
                :icon="RefreshRight"
                @click="openRetryDialog(row)"
              >
                重试
              </el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-card>
    </div>

    <el-drawer
      v-model="drawerOpen"
      :title="activeItem ? `${activeItem.externalId} · ${activeItem.name}` : '条目诊断详情'"
      size="52%"
    >
      <div v-loading="drawerLoading" class="drawer-body">
        <template v-if="activeItem">
          <div class="drawer-status">
            <el-tag :type="formatItemStatus(activeItem.status).type">
              {{ formatItemStatus(activeItem.status).label }}
            </el-tag>
            <el-tag
              v-if="formatFailureCategory(activeItem.failureCategory)"
              :type="formatFailureCategory(activeItem.failureCategory)!.type"
              effect="plain"
            >
              {{ formatFailureCategory(activeItem.failureCategory)!.label }}
            </el-tag>
            <span class="muted">步数：{{ activeItem.stepsUsed }}</span>
            <span class="muted">复跑：{{ activeItem.verifyAttempts }} 次</span>
            <span class="muted">耗时：{{ formatDuration(activeItem.durationMs) }}</span>
          </div>

          <el-alert
            :type="activeItem.status === 'passed' ? 'success' : activeItem.status === 'failed' ? 'error' : 'info'"
            :closable="false"
            show-icon
            :title="activeItem.summary"
            class="mb-16"
          />

          <h4>原始用例信息</h4>
          <el-descriptions :column="1" border size="small" class="mb-16">
            <el-descriptions-item label="识别 UI 框架">
              <div v-if="(activeItem.detectedUiFrameworks ?? []).length > 0" class="ui-framework-tags">
                <el-tag
                  v-for="fw in activeItem.detectedUiFrameworks"
                  :key="fw.id"
                  type="primary"
                  effect="plain"
                  size="small"
                >
                  {{ fw.label }}
                </el-tag>
              </div>
              <span v-else class="muted">通用 Web / 标准 HTML（未命中特定组件库）</span>
            </el-descriptions-item>
            <el-descriptions-item label="入口页面">{{ activeItem.input.entry }}</el-descriptions-item>
            <el-descriptions-item v-if="activeItem.input.precondition" label="前置条件">
              {{ activeItem.input.precondition }}
            </el-descriptions-item>
            <el-descriptions-item label="测试步骤">
              <pre class="pre-text">{{ activeItem.input.stepsText }}</pre>
            </el-descriptions-item>
            <el-descriptions-item v-if="activeItem.input.testData" label="测试数据">
              <pre class="pre-text">{{ activeItem.input.testData }}</pre>
            </el-descriptions-item>
            <el-descriptions-item label="预期结果">
              <pre class="pre-text">{{ activeItem.input.expected }}</pre>
            </el-descriptions-item>
            <el-descriptions-item v-if="activeItem.input.extraHint" label="重试补充说明">
              {{ activeItem.input.extraHint }}
            </el-descriptions-item>
          </el-descriptions>

          <template v-if="screenshotUrls.length > 0">
            <h4>关键截图（点击可放大）</h4>
            <div class="shot-grid mb-16">
              <div v-for="(shot, idx) in screenshotUrls" :key="shot.fileName" class="shot-card">
                <el-image
                  :src="shot.url"
                  :preview-src-list="screenshotUrls.map((s) => s.url)"
                  :initial-index="idx"
                  fit="cover"
                  class="shot-img"
                />
                <span class="shot-label">{{ shot.fileName }}</span>
              </div>
            </div>
          </template>

          <h4>执行时间线（{{ activeItem.timeline.length }} 条记录）</h4>
          <el-timeline v-if="activeItem.timeline.length > 0">
            <el-timeline-item
              v-for="evt in activeItem.timeline"
              :key="evt.id"
              :timestamp="formatDateTime(evt.timestamp)"
              :type="evt.isError ? 'danger' : evt.type === 'verify' ? 'success' : 'primary'"
            >
              <div class="evt-title">{{ evt.title }}</div>
              <div v-if="evt.detail" class="evt-detail">{{ evt.detail }}</div>
            </el-timeline-item>
          </el-timeline>
          <p v-else class="muted">暂无执行过程记录</p>
        </template>
      </div>
    </el-drawer>

    <el-dialog v-model="retryDialogOpen" title="发起单条重试" width="520px">
      <p v-if="retryTarget" class="retry-title">
        目标用例：<strong>{{ retryTarget.externalId }} · {{ retryTarget.name }}</strong>
      </p>
      <el-form label-position="top">
        <el-form-item label="补充说明（可选，会随用例一并发给 AI）">
          <el-input
            v-model="retryExtraHint"
            type="textarea"
            :rows="3"
            placeholder="例如：提交按钮在弹窗右下角，保存后需要等待列表刷新完成"
          />
        </el-form-item>
        <el-form-item v-if="aiConfig && aiConfig.models.length > 0" label="本次重试模型（可选切换）">
          <el-select v-model="retryModelId" style="width: 100%">
            <el-option
              v-for="m in aiConfig.models"
              :key="m.id"
              :label="`${m.name}（${m.model}）`"
              :value="m.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-checkbox v-model="retryHeaded">
            使用有头浏览器（显示浏览器窗口，便于现场观察排查）
          </el-checkbox>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="retryDialogOpen = false">取消</el-button>
        <el-button type="primary" :loading="retrySubmitting" @click="submitRetry">
          确认重试
        </el-button>
      </template>
    </el-dialog>
  </section>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 20px 28px;
  box-sizing: border-box;
  overflow: hidden;
}

.toolbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
}

.toolbar h2 {
  margin: 4px 0 0;
  font-size: 20px;
}

.page-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.summary-top {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.summary-meta,
.summary-counts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  font-size: 13px;
}

.filter-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 14px;
}

.module-select {
  width: 160px;
}

.drawer-body h4 {
  margin: 0 0 10px;
  font-size: 14px;
}

.drawer-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
  font-size: 13px;
}

.pre-text {
  margin: 0;
  white-space: pre-wrap;
  font-family: inherit;
  line-height: 1.5;
}

.shot-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 12px;
}

.shot-card {
  border: 1px solid #e5e7eb;
  border-radius: 6px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.shot-img {
  width: 100%;
  height: 120px;
}

.shot-label {
  padding: 6px 8px;
  font-size: 12px;
  color: #4b5563;
  background: #f9fafb;
}

.evt-title {
  font-weight: 500;
  font-size: 13px;
}

.evt-detail {
  margin-top: 2px;
  font-size: 12px;
  color: #6b7280;
  word-break: break-all;
}

.retry-title {
  margin: 0 0 12px;
  font-size: 14px;
}

.mb-16 {
  margin-bottom: 16px;
}

.muted {
  color: #6b7280;
}

.ui-framework-meta,
.ui-framework-tags {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.text-success {
  color: #16a34a;
}

.text-danger {
  color: #dc2626;
}

.text-warning {
  color: #d97706;
}

.text-primary {
  color: #2563eb;
}
</style>
