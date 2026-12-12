<script setup lang="ts">
import EmptyArt from "../../components/EmptyArt.vue";
import ProjectHeading from "../../components/ProjectHeading.vue";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  ArrowDown,
  Plus,
  VideoPlay,
  Back,
  CopyDocument,
  Delete,
  Download,
  EditPen,
  InfoFilled,
  Monitor,
  List,
  MagicStick,
} from "@element-plus/icons-vue";
import { computed, onMounted, reactive, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import type {
  AiImportBatchDetail,
  CaseMeta,
  CaseStatus,
  EnvMeta,
} from "../../../../shared/types";
import AiGenerateCaseDialog from "../../components/AiGenerateCaseDialog.vue";
import {
  batchUpdateCaseStatus,
  copyCase,
  createCase,
  deleteCase,
  exportCase,
  listCases,
  listTrash,
  removeTrashCase,
  restoreCase,
  updateCaseStatus,
} from "../../api/cases";
import { getProject } from "../../api/projects";
import { useProjectAuth } from "../../composables/project-auth";
import { getProjectEnv } from "../../state/project-env";
import { projectUi, type CaseStatusFilter } from "../../state/project-ui";
import { getErrorIssues, getErrorMessage } from "../../utils/error";
import {
  formatCaseCreatedTime,
  formatCaseMode,
  formatCaseStatus,
  formatCheckStatus,
} from "../case-editor/case-editor";
import { formatPracticalReviewTime } from "../run-center/run-center";

const route = useRoute();
const router = useRouter();
const projectKey = String(route.params.projectKey);
const projectName = ref("");
const dialogOpen = ref(false);
const aiGenerateDialogOpen = ref(false);
const cases = ref<CaseMeta[]>([]);
const trash = ref<CaseMeta[]>([]);
const envs = ref<EnvMeta[]>([]);
const activeEnv = ref<EnvMeta | null>(null);
const selectedEnv = ref("");
const selectedKeys = ref<string[]>([]);
const statusFilter = ref<CaseStatusFilter>(projectUi.getCaseStatusFilter(projectKey));
const trashOpen = ref<string[]>([]);
const form = reactive({
  name: "",
  startPath: "/",
});
const statusOptions: Array<{ label: string; value: CaseStatusFilter }> = [
  { label: "全部", value: "all" },
  { label: "草稿", value: "draft" },
  { label: "待启用", value: "ready" },
  { label: "启用", value: "active" },
];

const filteredCases = computed(() =>
  statusFilter.value === "all" ? cases.value : cases.value.filter((item) => item.status === statusFilter.value),
);
const trashTitle = computed(() => `回收站（${trash.value.length}）`);
const auth = useProjectAuth({
  projectKey,
  envs,
  activeEnv,
  selectedEnv,
  savedMessage: "登录态已保存，实测检查和运行测试会自动复用",
});
const {
  hasAuth,
  authPath,
  sessionId,
  loading: loadingLogin,
  saving: savingLogin,
  loadAuthState,
  changeEnv,
  openLogin,
  saveAuth,
} = auth;

/**
 * 加载项目环境和登录态状态。
 */
async function loadProjectAuth() {
  const project = await getProject(projectKey);
  projectName.value = project.name;
  envs.value = project.envs;
  activeEnv.value = getProjectEnv(project) ?? null;
  selectedEnv.value = activeEnv.value?.key ?? "";
  await loadAuthState();
}

/**
 * 加载项目用例和回收站。
 */
async function loadData() {
  const [caseList, trashList] = await Promise.all([
    listCases(projectKey),
    listTrash(projectKey),
  ]);
  cases.value = caseList;
  trash.value = trashList;
  selectedKeys.value = selectedKeys.value.filter((key) => caseList.some((item) => item.key === key));
}

/**
 * 切换用例状态筛选。
 */
function changeStatusFilter(value: CaseStatusFilter) {
  projectUi.setCaseStatusFilter(projectKey, value);
}

/**
 * 同步表格多选用例。
 */
function updateSelection(rows: CaseMeta[]) {
  selectedKeys.value = rows.map((row) => row.key);
}

/**
 * 切换单条用例状态。
 */
async function changeCaseStatus(row: CaseMeta, status: CaseStatus) {
  const previous = row.status;

  try {
    row.status = status;
    const next = await updateCaseStatus(projectKey, row.key, status);
    Object.assign(row, next);
    ElMessage.success("用例状态已更新");
  } catch (error) {
    row.status = previous;
    showError(error);
  }
}

/**
 * 批量切换用例状态。
 */
async function changeBatchStatus(status: CaseStatus) {
  if (selectedKeys.value.length === 0) {
    ElMessage.warning("请先选择测试用例");
    return;
  }

  try {
    const result = await batchUpdateCaseStatus(projectKey, {
      caseKeys: selectedKeys.value,
      status,
    });
    await loadData();

    if (result.failed.length > 0) {
      ElMessage.warning(`已更新 ${result.updated.length} 条，${result.failed.length} 条未更新：${formatBatchFailure(result.failed[0])}`);
      return;
    }

    ElMessage.success(`已更新 ${result.updated.length} 条用例`);
  } catch (error) {
    showError(error);
  }
}

/**
 * 展示接口错误和基础检查问题。
 */
function showError(error: unknown) {
  const issues = getErrorIssues(error);

  if (issues.length > 0) {
    ElMessage.error(`${getErrorMessage(error)}：${issues[0]}`);
    return;
  }

  ElMessage.error(getErrorMessage(error));
}

/**
 * 格式化批量状态切换失败原因。
 */
function formatBatchFailure(failure: { message: string; issues?: unknown[] }) {
  const issue = readBatchIssue(failure.issues);

  if (!issue) {
    return failure.message;
  }

  return `${failure.message}：${issue}`;
}

/**
 * 读取批量失败中的第一条基础检查问题。
 */
function readBatchIssue(issues: unknown[] | undefined) {
  const issue = issues?.[0];

  if (typeof issue !== "object" || issue === null) {
    return "";
  }

  const stepIndex = "stepIndex" in issue && typeof issue.stepIndex === "number" && issue.stepIndex >= 0
    ? `第 ${issue.stepIndex + 1} 步：`
    : "";
  const message = "message" in issue && typeof issue.message === "string" ? issue.message : "";
  const suggestion = "suggestion" in issue && typeof issue.suggestion === "string" ? issue.suggestion : "";

  return `${stepIndex}${message}${suggestion}`;
}

/**
 * 创建新用例。
 */
async function submitCase() {
  const item = await createCase(projectKey, { ...form });
  dialogOpen.value = false;
  await loadData();
  await router.push(`/projects/${projectKey}/cases/${item.key}`);
}

/**
 * 删除用例到回收站。
 */
async function removeCase(item: CaseMeta) {
  try {
    await deleteCase(projectKey, item.key);
    await loadData();
    ElMessage.success("已移入回收站");
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  }
}

/**
 * 导出单条测试用例。
 */
async function exportItem(item: CaseMeta) {
  try {
    await exportCase(projectKey, item.key);
    ElMessage.success("已开始下载测试用例");
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  }
}

/**
 * 复制单条测试用例。
 */
async function copyItem(item: CaseMeta) {
  try {
    await copyCase(projectKey, item.key);
    await loadData();
    ElMessage.success("已复制用例");
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  }
}

/**
 * 恢复回收站中的用例。
 */
async function restoreItem(item: CaseMeta) {
  try {
    await restoreCase(projectKey, item.key);
    await loadData();
    ElMessage.success("已恢复用例");
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  }
}

/**
 * 彻底删除回收站中的用例。
 */
async function removeTrashItem(item: CaseMeta) {
  const confirmed = await ElMessageBox.confirm(
    `确认彻底删除「${item.name}」吗？删除后不可恢复。`,
    "彻底删除用例",
    {
      confirmButtonText: "彻底删除",
      cancelButtonText: "取消",
      type: "warning",
    },
  ).catch(() => false);

  if (!confirmed) {
    return;
  }

  try {
    await removeTrashCase(projectKey, item.key);
    await loadData();
    ElMessage.success("已彻底删除用例");
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  }
}

/**
 * 响应「新建用例」悬停下拉菜单选择。
 */
function handleCreateCommand(command: string | number | object) {
  if (command === "ai") {
    aiGenerateDialogOpen.value = true;
    return;
  }
  dialogOpen.value = true;
}

/**
 * 单条 AI 生成任务提交后直接进入实时诊断页观察执行。
 */
function handleAiCaseCreated(detail: AiImportBatchDetail) {
  router.push(`/projects/${projectKey}/ai-imports/${detail.batch.id}`);
}

onMounted(async () => {
  await Promise.all([loadData(), loadProjectAuth()]);
});
</script>

<template>
  <section class="page">
    <div class="toolbar">
      <div>
        <el-button text :icon="Back" class="back-btn" @click="router.push('/')"
          >返回项目列表</el-button
        >
        <ProjectHeading :project-key="projectKey" :name="projectName" title="用例管理" />
      </div>
      <div class="actions">
        <el-dropdown trigger="hover" @command="handleCreateCommand">
          <el-button class="accent-action" type="primary" :icon="Plus" size="large">
            新建用例
            <el-icon class="el-icon--right"><ArrowDown /></el-icon>
          </el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="manual" :icon="EditPen">
                手动新建 / 录制
              </el-dropdown-item>
              <el-dropdown-item command="ai" :icon="MagicStick">
                AI 自然语言生成
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <el-button
          type="primary"
          plain
          :icon="MagicStick"
          size="large"
          @click="router.push(`/projects/${projectKey}/ai-imports`)"
          >AI 批量导入</el-button
        >
        <el-button
          type="success"
          :icon="VideoPlay"
          size="large"
          @click="router.push(`/projects/${projectKey}/runs`)"
          >运行测试</el-button
        >
      </div>
    </div>

    <div class="content">
      <section class="auth-strip">
        <strong class="auth-title"><el-icon><Monitor /></el-icon>项目环境与登录态</strong>
        <div class="auth-controls">
          <el-select v-model="selectedEnv" class="env-select" @change="changeEnv">
            <el-option
              v-for="env in envs"
              :key="env.key"
              :label="`${env.name}（${env.key}）`"
              :value="env.key"
            />
          </el-select>
          <el-tag :type="hasAuth ? 'success' : 'warning'" effect="plain" class="auth-tag">
            登录态：{{ hasAuth ? "已保存" : "未保存" }}
          </el-tag>
          <el-tooltip v-if="authPath" :content="authPath" placement="top">
            <el-icon class="auth-help"><InfoFilled /></el-icon>
          </el-tooltip>
          <el-button :loading="loadingLogin" @click="openLogin">打开浏览器登录</el-button>
          <el-button
            type="primary"
            plain
            :disabled="!sessionId"
            :loading="savingLogin"
            @click="saveAuth"
          >
            我已完成登录，保存登录态
          </el-button>
        </div>
      </section>
      <section class="list-block">
        <div class="case-tools">
          <h3>用例列表 <small>{{ filteredCases.length }}</small></h3>
          <el-radio-group class="status-filter" aria-label="用例状态筛选" v-model="statusFilter" @change="(value) => changeStatusFilter(value as CaseStatusFilter)">
            <el-radio-button v-for="option in statusOptions" :key="option.value" :value="option.value">
              {{ option.label }}
            </el-radio-button>
          </el-radio-group>
          <div class="batch-actions">
            <el-button size="small" :disabled="selectedKeys.length === 0" @click="changeBatchStatus('draft')">设为草稿</el-button>
            <el-button size="small" :disabled="selectedKeys.length === 0" @click="changeBatchStatus('ready')">设为待启用</el-button>
            <el-button size="small" type="success" :disabled="selectedKeys.length === 0" @click="changeBatchStatus('active')">设为启用</el-button>
          </div>
        </div>
        <div class="table-wrap">
          <el-table class="case-table" :data="filteredCases" border stripe height="100%" row-key="key" @selection-change="updateSelection">
            <template #empty><EmptyArt kind="cases" label="暂无符合条件的用例" /></template>
            <el-table-column type="selection" width="44" reserve-selection />
            <el-table-column prop="name" label="用例名称" min-width="240">
              <template #default="{ row }">
                <div class="case-name-cell">
                  <el-tag
                    :type="formatCaseMode(row.mode).type"
                    size="small"
                    effect="light"
                  >
                    <el-icon><component :is="row.mode === 'script' ? MagicStick : List" /></el-icon>
                    {{ formatCaseMode(row.mode).label }}
                  </el-tag>
                  <span
                    class="case-name-link"
                    title="双击查看或编辑用例"
                    @dblclick="
                      router.push(`/projects/${projectKey}/cases/${row.key}`)
                    "
                  >
                    {{ row.name }}
                  </span>
                </div>
              </template>
            </el-table-column>
            <el-table-column
              prop="startPath"
              label="起始路径"
              min-width="180"
            />
            <el-table-column label="用例状态" width="140">
              <template #default="{ row }">
                <el-select
                  :model-value="row.status"
                  class="status-select"
                  size="small"
                  @change="(value) => changeCaseStatus(row, value as CaseStatus)"
                >
                  <el-option label="草稿" value="draft" />
                  <el-option label="待启用" value="ready" />
                  <el-option label="启用" value="active" />
                </el-select>
              </template>
            </el-table-column>
            <el-table-column label="检查状态" width="112">
              <template #default="{ row }">
                <el-tag
                  :type="formatCheckStatus(row).type"
                  effect="light"
                >
                  {{ formatCheckStatus(row).label }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column
              label="创建时间"
              min-width="130"
              show-overflow-tooltip
            >
              <template #default="{ row }">
                {{ formatCaseCreatedTime(row.createdAt) }}
              </template>
            </el-table-column>
            <el-table-column
              label="最后实测时间"
              min-width="130"
              show-overflow-tooltip
            >
              <template #default="{ row }">
                {{ formatPracticalReviewTime(row.practicalReview) }}
              </template>
            </el-table-column>
            <el-table-column label="操作" width="180">
              <template #default="{ row }">
                <div class="row-actions">
                  <el-button
                    class="icon-btn edit-btn"
                    size="small"
                    :icon="EditPen"
                    title="编辑用例"
                    aria-label="编辑用例"
                    @click="
                      router.push(`/projects/${projectKey}/cases/${row.key}`)
                    "
                  />
                  <el-button
                    class="icon-btn copy-btn"
                    size="small"
                    :icon="CopyDocument"
                    title="复制用例"
                    aria-label="复制用例"
                    @click="copyItem(row)"
                  />
                  <el-button
                    class="icon-btn export-btn"
                    size="small"
                    :icon="Download"
                    title="导出用例"
                    aria-label="导出用例"
                    @click="exportItem(row)"
                  />
                  <el-button
                    class="icon-btn delete-btn"
                    size="small"
                    type="danger"
                    :icon="Delete"
                    title="删除用例"
                    aria-label="删除用例"
                    @click="removeCase(row)"
                  />
                </div>
              </template>
            </el-table-column>
          </el-table>
        </div>
      </section>

      <el-collapse v-model="trashOpen" class="minor-collapse trash-collapse">
        <el-collapse-item name="trash">
          <template #title>
            <div class="collapse-title">
              <span>{{ trashTitle }}</span>
              <span class="hint">展开后可恢复或彻底删除用例</span>
            </div>
          </template>
          <div class="table-wrap minor-table-wrap">
            <!-- 回收站表要保留足够的最小宽度，避免被容器压扁后失去横向滚动。 -->
            <el-table
              class="trash-table"
              :data="trash"
              border
              stripe
              height="100%"
            >
              <template #empty><EmptyArt kind="trash" label="回收站暂无用例" /></template>
              <el-table-column prop="name" label="用例名称" min-width="260" />
              <el-table-column prop="key" label="目录编号" min-width="160" />
              <el-table-column
                label="创建时间"
                min-width="170"
                show-overflow-tooltip
              >
                <template #default="{ row }">
                  {{ formatCaseCreatedTime(row.createdAt) }}
                </template>
              </el-table-column>
              <el-table-column label="操作" width="260">
                <template #default="{ row }">
                  <div class="trash-actions">
                    <el-button size="small" @click="restoreItem(row)"
                      >恢复</el-button
                    >
                    <el-button
                      class="hard-delete-btn"
                      size="small"
                      type="danger"
                      @click="removeTrashItem(row)"
                      >彻底删除</el-button
                    >
                  </div>
                </template>
              </el-table-column>
            </el-table>
          </div>
        </el-collapse-item>
      </el-collapse>
    </div>

    <el-dialog v-model="dialogOpen" title="新建测试用例" width="520px">
      <el-form label-width="90px">
        <el-form-item label="用例名称">
          <el-input v-model="form.name" placeholder="例如：创建订单" />
        </el-form-item>
        <el-form-item label="起始路径">
          <el-input v-model="form.startPath" placeholder="/orders/create" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogOpen = false">取消</el-button>
        <el-button type="primary" @click="submitCase">保存</el-button>
      </template>
    </el-dialog>

    <AiGenerateCaseDialog
      v-model="aiGenerateDialogOpen"
      :project-key="projectKey"
      :envs="envs"
      :default-env-key="selectedEnv"
      :has-auth="hasAuth"
      @created="handleAiCaseCreated"
    />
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

.actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.content {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-rows: auto minmax(240px, 1fr) auto;
  gap: 12px;
  overflow: auto;
}

.auth-strip {
  align-items: center;
  background: var(--el-bg-color);
  display: flex;
  flex: 0 0 auto;
  gap: 16px;
  justify-content: space-between;
  min-width: 0;
  padding: 10px 16px;
}

.auth-title {
  display: flex;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
}

.auth-title .el-icon {
  font-size: 18px;
  color: var(--ink);
}

.auth-tag::before {
  content: "";
  width: 7px;
  height: 7px;
  margin-right: 6px;
  background: currentColor;
  border-radius: 50%;
}

.auth-strip .auth-tag {
  border: none;
  font-size: 13px;
}

.case-name-cell :deep(.el-tag__content) {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.case-name-cell :deep(.el-tag) {
  flex-shrink: 0;
}

.auth-controls {
  flex: 1;
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  justify-content: flex-start;
  min-width: 0;
}

.env-select {
  width: 210px;
}

.auth-tag {
  flex: 0 0 auto;
}

.auth-controls :deep(.el-button:first-of-type) {
  margin-left: auto;
}

@media (max-width: 1040px) {
  .auth-strip {
    flex-wrap: wrap;
  }

  .auth-controls {
    flex-basis: 100%;
    justify-content: flex-start;
  }
}

.auth-help {
  color: var(--el-text-color-secondary);
  cursor: help;
  font-size: 16px;
}

.list-block {
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 12px;
  box-shadow: var(--panel-shadow);
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.list-block h3 {
  flex: 0 0 auto;
  margin: 0;
  font-size: 16px;
}

.list-block small {
  color: var(--el-text-color-secondary);
  font-weight: 500;
}

.status-filter {
  gap: 4px;
}

.status-filter :deep(.el-radio-button) {
  --el-radio-button-checked-bg-color: transparent;
  --el-radio-button-checked-border-color: transparent;
  --el-radio-button-checked-text-color: var(--el-color-primary);
}

.status-filter :deep(.el-radio-button .el-radio-button__inner) {
  outline: none;
  border: 0;
  padding: 9px 15px;
  border-radius: 6px 6px 0 0;
  background: transparent;
  color: var(--el-text-color-regular);
  box-shadow: none;
}

.status-filter :deep(.el-radio-button .el-radio-button__inner:hover) {
  color: var(--el-color-primary);
  background: var(--el-fill-color-light);
}

.status-filter :deep(.el-radio-button.is-active .el-radio-button__inner) {
  background: transparent;
  color: var(--el-color-primary);
  font-weight: 600;
}

.status-filter :deep(.el-radio-button.is-active .el-radio-button__inner::after) {
  content: "";
  position: absolute;
  inset: auto 10px 0;
  height: 3px;
  background: var(--accent);
}

.status-filter :deep(input:focus-visible + .el-radio-button__inner) {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 1px;
}

.case-tools {
  align-items: center;
  display: flex;
  flex: 0 0 auto;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
  flex-wrap: wrap;
}

.batch-actions {
  margin-left: auto;
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.batch-actions :deep(.el-button) {
  margin-left: 0;
}

.status-select {
  width: 112px;
}

.table-wrap {
  flex: 1;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  min-height: 0;
}

.minor-collapse {
  --el-collapse-border-color: var(--el-border-color-light);
  background: var(--el-bg-color);
  flex: 0 0 auto;
  overflow: hidden;
}

.minor-collapse :deep(.el-collapse-item__header) {
  border-bottom: 0;
  height: 44px;
  padding: 0 18px;
}

.minor-collapse :deep(.el-collapse-item__content) {
  padding: 0 18px 16px;
}

.minor-collapse :deep(.el-collapse-item__wrap) {
  border-bottom: 0;
}

.collapse-title {
  align-items: center;
  display: flex;
  flex: 1;
  gap: 16px;
  justify-content: space-between;
  min-width: 0;
}

.collapse-title > span:first-child {
  color: var(--el-text-color-primary);
  font-weight: 600;
}

.hint {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.minor-table-wrap {
  height: min(260px, 32vh);
  overflow: auto;
}

.case-name-cell {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.row-actions {
  display: flex;
  align-items: center;
  width: 100%;
  gap: 8px;
}

.row-actions :deep(.el-button) {
  margin-left: 0;
}

.row-actions :deep(.icon-btn) {
  width: 30px;
  min-width: 30px;
  height: 30px;
  padding: 0;
  border-radius: 7px;
  background: transparent;
  border-color: transparent;
  color: var(--el-text-color-secondary);
}

.row-actions :deep(.icon-btn:hover) {
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}

.row-actions :deep(.delete-btn) {
  margin-left: auto;
}

.row-actions :deep(.delete-btn:hover) {
  background: var(--el-color-danger-light-9);
  color: var(--el-color-danger);
}

.case-name-link {
  font-weight: 500;
  color: var(--el-text-color-primary);
  cursor: pointer;
}

.case-name-link:hover {
  color: var(--el-color-primary);
}

.trash-actions {
  display: flex;
  align-items: center;
  width: 100%;
  gap: 8px;
}

.trash-actions :deep(.el-button) {
  margin-left: 0;
}

.trash-actions :deep(.hard-delete-btn) {
  margin-left: auto;
}

.trash-table {
  min-width: 980px;
}

</style>
