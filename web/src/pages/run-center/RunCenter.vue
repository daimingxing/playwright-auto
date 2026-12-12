<script setup lang="ts">
import EmptyArt from "../../components/EmptyArt.vue";
import ProjectHeading from "../../components/ProjectHeading.vue";
import { Back, Delete, RefreshRight } from '@element-plus/icons-vue';
import type { TableInstance } from 'element-plus';
import { computed, nextTick, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { CaseMeta, EnvMeta, RunConfig, RunMeta, RunMode } from '../../../../shared/types';
import { listCases } from '../../api/cases';
import { getProject } from '../../api/projects';
import { getRunConfig } from '../../api/runs';
import { getProjectEnv } from '../../state/project-env';
import { projectUi } from '../../state/project-ui';
import { useRunAuth, useRunReports, useRunStart } from './run-center-composables';
import {
  canStartRun,
  formatPracticalReviewStatus,
  formatPracticalReviewTime,
  formatRunCreatedTime,
  getSelectedKeys,
  getPracticalReviewTagType,
  getReportUrl,
  getRunButtonText,
  isRunnableCase,
  mergeSelectedCaseKeys
} from './run-center';

const route = useRoute();
const router = useRouter();
const projectKey = String(route.params.projectKey);
const projectName = ref("");
const envs = ref<EnvMeta[]>([]);
const activeEnv = ref<EnvMeta | null>(null);
const selectedEnv = ref('default');
const runMode = ref<RunMode>('headless');
const runConfig = ref<RunConfig>({
  headlessWorkers: 4,
  headedWorkers: 1,
  maxWorkers: 8
});
const workers = ref(runConfig.value.headlessWorkers);
const cases = ref<CaseMeta[]>([]);
const selectedCaseKeys = ref<string[]>(projectUi.getRunCaseKeys(projectKey));
const caseTable = ref<TableInstance>();
const syncingSelection = ref(false);
const {
  reports,
  refreshingReports,
  loadReports,
  refreshReports,
  openReportUrl,
  openRunReport,
  exportReport,
  removeReport
} = useRunReports({ projectKey });
// 统计返回的报告，分段长度表示报告数量占比。
const reportCounts = computed(() => ({
  created: reports.value.filter(item => item.status === 'created').length,
  running: reports.value.filter(item => item.status === 'running').length,
  passed: reports.value.filter((report) => report.status === 'passed').length,
  failed: reports.value.filter((report) => report.status === 'failed').length
}));

const {
  loading,
  saving,
  hasAuth,
  sessionId,
  loadAuthState,
  changeEnv,
  openLogin,
  saveAuth
} = useRunAuth({
  projectKey,
  envs,
  activeEnv,
  selectedEnv,
  reloadReports: loadReports
});
const {
  running,
  reportPath,
  reportUrl,
  runError,
  startRun
} = useRunStart({
  projectKey,
  selectedEnv,
  runMode,
  workers,
  selectedCaseKeys,
  hasAuth,
  loadReports,
  openReportUrl
});

/**
 * 加载项目环境配置。
 */
async function loadProject() {
  const [project, config, items] = await Promise.all([getProject(projectKey), getRunConfig(projectKey), listCases(projectKey)]);

  projectName.value = project.name;
  envs.value = project.envs;
  activeEnv.value = getProjectEnv(project) ?? null;
  selectedEnv.value = activeEnv.value?.key ?? '';
  runConfig.value = config;
  workers.value = config.headlessWorkers;
  cases.value = items.filter(isRunnableCase);
  selectedCaseKeys.value = mergeSelectedCaseKeys(items, selectedCaseKeys.value);
  projectUi.setRunCaseKeys(projectKey, selectedCaseKeys.value);
  await syncSelection();
}

/**
 * 同步表格多选用例。
 */
function updateSelection(rows: CaseMeta[]) {
  if (syncingSelection.value) {
    return;
  }

  selectedCaseKeys.value = getSelectedKeys(rows);
  projectUi.setRunCaseKeys(projectKey, selectedCaseKeys.value);
}

/**
 * 将已保存的用例选择同步到表格原生多选列。
 */
async function syncSelection() {
  await nextTick();

  if (!caseTable.value) {
    return;
  }

  const selectedSet = new Set(selectedCaseKeys.value);
  syncingSelection.value = true;
  // Element Plus 程序化勾选会触发 selection-change，需要避免覆盖已保存选择。
  caseTable.value.clearSelection();
  cases.value.forEach((row) => {
    caseTable.value?.toggleRowSelection(row, selectedSet.has(row.key));
  });
  syncingSelection.value = false;
}

/**
 * 切换运行模式时使用推荐并发数。
 */
function changeRunMode(mode: RunMode) {
  // 可视调试会打开真实窗口，并发过高容易影响人工观察和本机性能。
  workers.value = mode === 'headless' ? runConfig.value.headlessWorkers : runConfig.value.headedWorkers;
}

/**
 * 打开本次测试的 HTML 报告。
 */
function openReport() {
  openReportUrl(reportUrl.value);
}

/**
 * 显示报告所属环境。
 */
function getEnvLabel(envKey: string) {
  const env = envs.value.find((item) => item.key === envKey);

  return env ? `${env.name}（${env.key}）` : envKey;
}

/**
 * 显示运行状态中文名称。
 */
function getStatusLabel(status: RunMeta['status']) {
  const statusMap: Record<RunMeta['status'], string> = {
    created: '已创建',
    running: '运行中',
    passed: '通过',
    failed: '失败'
  };

  return statusMap[status] ?? status;
}

/**
 * 显示运行状态标签类型。
 */
function getStatusType(status: RunMeta['status']) {
  const typeMap: Record<RunMeta['status'], 'info' | 'primary' | 'success' | 'danger'> = {
    created: 'info',
    running: 'primary',
    passed: 'success',
    failed: 'danger'
  };

  return typeMap[status] ?? 'info';
}

/**
 * 判断运行测试按钮是否可点击。
 */
function canRun() {
  return canStartRun(hasAuth.value, selectedCaseKeys.value, running.value);
}

/**
 * 显示运行测试按钮文案。
 */
function getStartText() {
  return getRunButtonText(selectedCaseKeys.value);
}

onMounted(async () => {
  await loadProject();
  await loadAuthState();
});
</script>

<template>
  <section class="page">
    <div class="toolbar">
      <div>
        <el-button text :icon="Back" class="back-btn" @click="router.push(`/projects/${projectKey}`)">返回用例管理</el-button>
        <ProjectHeading :project-key="projectKey" :name="projectName" title="运行中心" />
      </div>
      <div class="toolbar-actions">
        <el-button
          size="large"
          type="success"
          :disabled="!canRun()"
          :loading="running"
          @click="startRun"
        >
          {{ getStartText() }}
        </el-button>
      </div>
    </div>
    <div class="content">
      <div class="run-area">
        <el-card class="run-card workspace-card" shadow="never">
          <template #header>
            <span>运行设置</span>
          </template>
          <el-form label-width="90px">
            <el-form-item label="运行环境">
              <el-select v-model="selectedEnv" class="env-select" @change="changeEnv">
                <el-option
                  v-for="env in envs"
                  :key="env.key"
                  :label="`${env.name}（${env.key}）`"
                  :value="env.key"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="运行模式">
              <el-segmented
                v-model="runMode"
                @change="changeRunMode"
                :options="[
                  { label: '无头运行', value: 'headless' },
                  { label: '可视调试', value: 'headed' }
                ]"
              />
            </el-form-item>
            <el-form-item label="并发数">
              <el-input-number v-model="workers" :min="1" :max="runConfig.maxWorkers" :step="1" controls-position="right" />
            </el-form-item>
          </el-form>
          <el-alert
            class="result"
            :type="hasAuth ? 'success' : 'warning'"
            :closable="false"
            :title="hasAuth ? '已保存项目登录态，运行测试会自动复用' : '当前项目还没有保存登录态'"
          />

          <div class="actions">
            <el-button type="primary" :loading="loading" @click="openLogin">打开浏览器登录</el-button>
            <el-button :disabled="!sessionId" :loading="saving" @click="saveAuth">我已完成登录，保存登录态</el-button>
          </div>

          <el-alert v-if="reportPath" class="result" type="success" :closable="false">
            <template #default>
              <div class="report-row">
                <span>测试运行完成，已打开 HTML 报告</span>
                <el-button v-if="reportUrl" size="small" type="success" plain @click="openReport">打开报告</el-button>
              </div>
            </template>
          </el-alert>
          <el-alert
            v-if="runError"
            class="result"
            type="error"
            :closable="false"
            :title="runError"
            show-icon
          />
        </el-card>

        <el-card class="case-card workspace-card" shadow="never">
          <template #header>
            <div class="card-header">
              <span>测试用例</span>
              <span class="case-count">已选择 {{ selectedCaseKeys.length }} / {{ cases.length }} 条</span>
            </div>
          </template>
          <div class="table-wrap">
            <el-table ref="caseTable" :data="cases" border stripe height="100%" row-key="key" @selection-change="updateSelection">
              <template #empty><EmptyArt kind="cases" label="暂无可运行用例" /></template>
              <el-table-column type="selection" width="44" reserve-selection />
              <el-table-column prop="name" label="用例名称" min-width="150" show-overflow-tooltip />
              <el-table-column prop="startPath" label="起始路径" min-width="130" show-overflow-tooltip />
              <el-table-column label="实测检查" min-width="120">
                <template #default="{ row }">
                  <el-tag :type="getPracticalReviewTagType(row.practicalReview)" effect="light">
                    {{ formatPracticalReviewStatus(row.practicalReview) }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column label="最后实测时间" min-width="180" show-overflow-tooltip>
                <template #default="{ row }">
                  {{ formatPracticalReviewTime(row.practicalReview) }}
                </template>
              </el-table-column>
            </el-table>
          </div>
        </el-card>
      </div>

      <el-card class="report-card workspace-card" shadow="never">
        <template #header>
          <div class="card-header">
            <span>测试报告</span>
            <div v-if="reports.length" class="report-counts">
              <span>共 {{ reports.length }} 份</span>
              <span class="distribution" aria-hidden="true">
                <i v-for="(count, status) in reportCounts" :key="status"
                  :class="status" :style="{ flexGrow: count }" />
              </span>
              <span v-if="reportCounts.created">已创建 {{ reportCounts.created }}</span>
              <span v-if="reportCounts.running" class="running">运行中 {{ reportCounts.running }}</span>
              <span class="passed">通过 {{ reportCounts.passed }}</span>
              <span class="failed">失败 {{ reportCounts.failed }}</span>
            </div>
            <el-button text class="refresh-btn" @click="refreshReports">
              <el-icon :class="{ 'is-spinning': refreshingReports }"><RefreshRight /></el-icon>
              <span>刷新</span>
            </el-button>
          </div>
        </template>
        <div class="table-wrap">
          <el-table :data="reports" border stripe height="100%">
            <template #empty><EmptyArt kind="reports" label="暂无测试报告" /></template>
            <el-table-column prop="id" class-name="report-id" label="报告编号" min-width="180" />
            <el-table-column label="环境" min-width="170">
              <template #default="{ row }">
                {{ getEnvLabel(row.envKey) }}
              </template>
            </el-table-column>
            <el-table-column label="状态" width="120">
              <template #default="{ row }">
                <el-tag class="result-tag" :class="{ 'is-running': row.status === 'running' }"
                  :type="getStatusType(row.status)">{{ getStatusLabel(row.status) }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="创建时间" min-width="190">
              <template #default="{ row }">
                {{ formatRunCreatedTime(row.createdAt) }}
              </template>
            </el-table-column>
            <el-table-column label="操作" width="260">
              <template #default="{ row }">
                <div class="report-actions">
                  <el-button class="open-btn" size="small" type="primary" @click="openRunReport(row)">打开</el-button>
                  <el-button size="small" @click="exportReport(row)">导出</el-button>
                  <el-button
                    class="delete-report-btn"
                    size="small"
                    type="danger"
                    :icon="Delete"
                    title="删除测试报告"
                    aria-label="删除测试报告"
                    @click="removeReport(row)"
                  />
                </div>
              </template>
            </el-table-column>
          </el-table>
        </div>
      </el-card>
    </div>
  </section>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  padding: 16px var(--gutter) 18px;
  box-sizing: border-box;
  overflow: hidden;
}

.toolbar-actions {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.result {
  margin-top: 10px;
}

.content {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-rows: minmax(324px, 40vh) minmax(180px, 1fr);
  gap: 10px;
  overflow: auto;
}

.content :deep(.el-card__body) {
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.actions {
  display: flex;
  gap: 12px;
  margin-top: 10px;
  flex-wrap: wrap;
}

.run-area {
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(260px, 0.75fr) minmax(0, 1.25fr);
  gap: 10px;
  overflow: hidden;
}

.run-card {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.run-card :deep(.el-card__body) {
  flex: 1;
  overflow-y: auto;
}

.run-card :deep(.el-form),
.run-card :deep(.el-alert),
.run-card .actions {
  flex-shrink: 0;
}

.case-card {
  min-height: 0;
  overflow: hidden;
}

.env-select {
  width: 260px;
  max-width: 100%;
}

.case-count {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.report-row {
  align-items: center;
  display: flex;
  gap: 12px;
  justify-content: space-between;
  width: 100%;
}

.report-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.report-actions :deep(.el-button) {
  margin-left: 0;
}

.report-actions :deep(.el-button:not(.is-disabled):hover),
.report-actions :deep(.el-button:not(.is-disabled):focus-visible) {
  transform: none;
}

.report-actions :deep(.open-btn) {
  border-color: var(--el-color-primary);
}

.report-actions :deep(.delete-report-btn) {
  margin-left: auto;
  width: 30px;
  min-width: 30px;
  height: 30px;
  padding: 0;
  border-radius: 7px;
  background: transparent;
  border-color: transparent;
  color: var(--el-text-color-secondary);
}

.report-actions :deep(.delete-report-btn .el-icon) {
  font-size: 16px;
}

.report-actions :deep(.delete-report-btn:not(.is-disabled):hover),
.report-actions :deep(.delete-report-btn:not(.is-disabled):focus-visible) {
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
}

.run-card :deep(.el-alert__content) {
  width: 100%;
}

.report-card {
  min-height: 0;
}

.card-header {
  align-items: center;
  display: flex;
  justify-content: space-between;
}

.report-counts {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 14px;
  font-variant-numeric: tabular-nums;
  font-size: 13px;
  font-weight: 500;
  color: var(--el-text-color-secondary);
  margin: 0 auto 0 18px;
}

.distribution {
  display: flex;
  width: 128px;
  height: 7px;
  overflow: hidden;
  border-radius: var(--tag-radius);
}
.distribution i { background: currentColor; }
.running { color: var(--accent-text); }
.passed { color: var(--el-color-success); }
.failed { color: var(--el-color-danger); }

@media (max-width: 850px) {
  .distribution { display: none; }
}
@media (prefers-reduced-motion: no-preference) {
  .result-tag.is-running::before { animation: report-pulse 1.4s ease-in-out infinite; }
}
@keyframes report-pulse {
  50% { box-shadow: 0 0 0 4px color-mix(in srgb, currentColor 23%, transparent); }
}

.report-card :deep(td.report-id) {
  font: 14px Consolas, monospace;
}

.result-tag::before {
  content: "";
  width: 6px;
  height: 6px;
  margin-right: 6px;
  border-radius: 50%;
  background: currentColor;
}

.refresh-btn {
  --el-button-hover-bg-color: transparent;
  --el-button-active-bg-color: transparent;
  --el-button-focus-bg-color: transparent;
  gap: 6px;
}

.refresh-btn.el-button.is-text:not(.is-disabled):hover,
.refresh-btn.el-button.is-text:not(.is-disabled):focus-visible,
.refresh-btn.el-button.is-text:not(.is-disabled):active {
  background-color: transparent;
}

.refresh-btn :deep(.el-icon) {
  transition: transform 0.22s ease;
}

.refresh-btn:not(.is-disabled):hover :deep(.el-icon),
.refresh-btn:not(.is-disabled):focus-visible :deep(.el-icon) {
  transform: rotate(-36deg);
}

.refresh-btn :deep(.is-spinning) {
  animation: refresh-spin 0.48s ease;
}

.table-wrap {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding-right: 4px;
}

@keyframes refresh-spin {
  from {
    transform: rotate(0deg);
  }

  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 680px) {
  .content {
    grid-template-rows: minmax(0, auto) minmax(180px, 1fr);
    overflow: auto;
  }

  .run-area {
    grid-template-columns: 1fr;
    overflow: visible;
  }

  .run-card,
  .case-card {
    max-height: none;
  }

  .case-card {
    min-height: 260px;
  }
}
</style>
