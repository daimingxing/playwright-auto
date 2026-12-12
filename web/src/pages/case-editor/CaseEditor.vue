<script setup lang="ts">
import EmptyArt from "../../components/EmptyArt.vue";
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import type { TableInstance } from "element-plus";
import { ElMessage } from "element-plus";
import {
  ArrowDown,
  Aim,
  Clock,
  EditPen,
  Link,
  Mouse,
  Pointer,
  View,
  ArrowUp,
  Back,
  CopyDocument,
  Delete,
  Finished,
  MoreFilled,
  Plus,
  Select,
  Document,
  DocumentChecked
} from "@element-plus/icons-vue";
import LocatorBuilderDrawer from "../../components/LocatorBuilderDrawer.vue";
import ScriptCaseEditor from "./ScriptCaseEditor.vue";
import type {
  CaseMeta,
  CaseStep,
  EnvMeta,
  CaseStatus,
  RunMode,
  StepType,
} from "../../../../shared/types";
import {
  getCase,
  saveCaseDraft,
  updateCase,
  updateCaseStatus,
} from "../../api/cases";
import { getAppStepConfig, getProject } from "../../api/projects";
import { getProjectEnv, setProjectEnv } from "../../state/project-env";
import { getErrorIssues, getErrorMessage } from "../../utils/error";
import { formatDateTime } from "../../utils/time";
import {
  copyStep,
  formatCaseStatus,
  formatCheckStatus,
  formatStepType,
  formatPracticalReviewStatus,
  getFailedPracticalStep,
  getInsertIndex,
  getPracticalReviewTagType,
  getStepIndexLabel,
  getStartPreview,
  hasSelector,
  hasTimeout,
  hasValue,
  insertStep,
  moveStep,
  removeStep,
  stepGroups,
  editorPanels,
  stepLabels,
  stepTimeouts,
} from "./case-editor";
import { useCasePractical, useCaseRecord, useStepBatch } from "./case-editor-composables";
import { formatLocatorSummary, type LocatorBuilderState } from "../../../../shared/locator-builder";

const route = useRoute();
const router = useRouter();
const stepIcons = {
  goto: Link, click: Pointer, doubleClick: Pointer, rightClick: Mouse, hover: Aim,
  fill: EditPen, select: Select, wait: Clock, assertVisible: View,
  assertText: DocumentChecked, assertValue: DocumentChecked, assertUrl: Link, assertTitle: DocumentChecked
} satisfies Record<StepType, unknown>;

const projectKey = String(route.params.projectKey);
const caseKey = String(route.params.caseKey);
const item = ref<CaseMeta | null>(null);
const envs = ref<EnvMeta[]>([]);
const activeEnv = ref<EnvMeta | null>(null);
const selectedEnv = ref("");
const practicalMode = ref<RunMode>("headless");
const stepConfig = ref(stepTimeouts);
const stepTable = ref<TableInstance>();
const selectedId = ref("");
const highlightId = ref("");
const locatorDrawerOpen = ref(false);
const locatorStepId = ref("");
const openPanels = ref<string[]>(editorPanels.filter((panel) => panel.defaultOpen).map((panel) => panel.key));
const isMetaOpen = computed(() => openPanels.value.includes("meta"));
const stepFlashMs = 180;
// 浏览器环境下 `window.setTimeout` 返回数值型定时器句柄，避免与 Node 的 `Timeout` 类型混淆。
let highlightTimer: number | undefined;
const reviewLabels = {
  error: "错误",
  danger: "高危",
  warning: "警告",
  info: "提示",
} as const;
const reviewTypes = {
  error: "danger",
  danger: "warning",
  warning: "warning",
  info: "info",
} as const;
const reviewGroupLabels = {
  integrity: "完整性",
  locator: "定位",
  assertion: "断言",
  timeout: "等待时间",
} as const;
const reviewMap = computed(() => {
  const map = new Map<string, NonNullable<CaseMeta["review"]>["items"]>();

  for (const review of item.value?.review?.items ?? []) {
    const items = map.get(review.stepId) ?? [];
    items.push(review);
    map.set(review.stepId, items);
  }

  return map;
});
const startPreview = computed(() => getStartPreview(item.value, activeEnv.value));
const activeLocatorStep = computed(() => item.value?.steps.find((row) => row.id === locatorStepId.value));
const activeLocatorSelector = computed(() => activeLocatorStep.value?.selector ?? "");
const activeLocatorDraft = computed(() => activeLocatorStep.value?.selectorDraft);
const {
  isBatchMode,
  batchIds,
  hasBatch,
  canBatchUp,
  canBatchDown,
  toggleBatchMode,
  updateBatch,
  selectAllSteps,
  deleteBatch,
  duplicateBatch,
  shiftBatch,
} = useStepBatch({
  item,
  stepTable,
  selectedId,
  setActiveSteps,
  showError,
});
const {
  practicalReviewing,
  practicalHistoryOpen,
  failureDrawerOpen,
  practicalHistory,
  activePracticalRecord,
  runPracticalCheck,
  openPracticalHistory,
  clearPracticalHistory,
  openFailureAnalysis,
  openLatestFailureAnalysis,
} = useCasePractical({
  projectKey,
  caseKey,
  item,
  activeEnv,
  practicalMode,
  saveDraft: () => saveDraft(false),
  showError,
});
const {
  recordId,
  isRecording,
  startRecordCase,
  stopRecordCase,
} = useCaseRecord({
  projectKey,
  caseKey,
  item,
  activeEnv,
  selectedId,
  showError,
});

/**
 * 切换当前用例状态。
 */
async function changeCaseStatus(status: CaseStatus) {
  if (!item.value) {
    return;
  }

  const previous = item.value.status;

  try {
    item.value.status = status;
    item.value = await updateCaseStatus(projectKey, caseKey, status);
    ElMessage.success("用例状态已更新");
  } catch (error) {
    item.value.status = previous;
    showError(error);
  }
}

/**
 * 加载当前用例。
 */
async function loadCase() {
  const [caseInfo, config, project] = await Promise.all([
    getCase(projectKey, caseKey),
    getAppStepConfig(),
    getProject(projectKey),
  ]);
  item.value = caseInfo;
  stepConfig.value = config.steps.timeouts;
  envs.value = project.envs;
  activeEnv.value = getProjectEnv(project) ?? null;
  selectedEnv.value = activeEnv.value?.key ?? "";
}

/**
 * 切换当前实测检查环境。
 */
function changeEnv() {
  activeEnv.value = envs.value.find((env) => env.key === selectedEnv.value) ?? null;

  if (activeEnv.value) {
    setProjectEnv(projectKey, activeEnv.value.key);
  }
}

/**
 * 按当前选中位置新增一个步骤。
 */
function addStep(type: StepType) {
  if (!item.value) {
    return;
  }

  const row = insertStep(
    item.value.steps,
    getInsertIndex(item.value.steps, selectedId.value),
    type,
    stepConfig.value,
  );
  setActiveStep(row);
}

/**
 * 删除一个步骤。
 */
function deleteStep(index: number) {
  if (!item.value) {
    return;
  }

  const row = item.value.steps[index];
  removeStep(item.value.steps, index);
  if (row?.id === selectedId.value) {
    selectedId.value = "";
  }
}

/**
 * 复制一个步骤并插入到其后方。
 */
function duplicateStep(index: number) {
  if (!item.value) {
    return;
  }

  const row = copyStep(item.value.steps, index);
  if (!row) {
    return;
  }

  setActiveStep(row);
}

/**
 * 调整步骤顺序。
 */
function shiftStep(index: number, offset: -1 | 1) {
  if (!item.value) {
    return;
  }

  const row = moveStep(item.value.steps, index, offset);
  setActiveStep(row);
}

/**
 * 设置当前焦点步骤和短暂高亮。
 */
function setActiveStep(step?: CaseStep) {
  if (!step) {
    return;
  }

  selectedId.value = step.id;
  highlightId.value = step.id;

  if (highlightTimer) {
    window.clearTimeout(highlightTimer);
  }

  // 高亮时长与 CSS 动画保持一致，避免移动后视觉反馈拖沓。
  highlightTimer = window.setTimeout(() => {
    highlightId.value = "";
  }, stepFlashMs);
}

/**
 * 设置多个步骤的短暂高亮。
 */
function setActiveSteps(steps: CaseStep[]) {
  const first = steps[0];

  if (!first) {
    return;
  }

  selectedId.value = first.id;
  highlightId.value = first.id;

  if (highlightTimer) {
    window.clearTimeout(highlightTimer);
  }

  // 批量操作先高亮第一条受影响步骤，避免多个动画同时闪烁造成干扰。
  highlightTimer = window.setTimeout(() => {
    highlightId.value = "";
  }, stepFlashMs);
}

/**
 * 单击行时切换当前步骤焦点。
 */
function selectStep(row: CaseStep) {
  selectedId.value = row.id;
}

/**
 * 打开指定步骤的定位器构建器。
 */
function openLocatorBuilder(step: CaseStep) {
  locatorStepId.value = step.id;
  locatorDrawerOpen.value = true;
}

/**
 * 把定位器构建器生成的 selector 和结构化草稿写回当前步骤。
 */
function applyLocatorSelector(payload: { selector: string; draft: LocatorBuilderState }) {
  const step = activeLocatorStep.value;

  if (!step) {
    return;
  }

  step.selector = payload.selector;
  step.selectorDraft = payload.draft;
}

/**
 * 生成步骤行的状态类名。
 */
function getRowClass({ row }: { row: CaseStep }) {
  const classes: string[] = [];

  if (row.id === selectedId.value) {
    classes.push("is-selected-step");
  }

  if (row.id === highlightId.value) {
    classes.push("is-step-flash");
  }

  return classes.join(" ");
}

/**
 * 获取步骤对应的审查结果。
 */
function getStepReviews(step: CaseStep) {
  return reviewMap.value.get(step.id) ?? [];
}

/**
 * 保存用例并重新生成测试文件。
 */
async function saveCase() {
  if (!item.value) {
    return;
  }

  try {
    item.value = await updateCase(projectKey, caseKey, item.value);
    await router.push(`/projects/${projectKey}`);
  } catch (error) {
    showError(error);
  }
}

/**
 * 保存当前用例草稿。
 */
async function saveDraft(showMessage = true) {
  if (!item.value) {
    return false;
  }

  try {
    item.value = await saveCaseDraft(projectKey, caseKey, item.value);
    if (showMessage) {
      ElMessage.success("草稿已保存");
    }
    return true;
  } catch (error) {
    showError(error);
    return false;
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

onMounted(loadCase);
</script>

<template>
  <ScriptCaseEditor
    v-if="item && item.mode === 'script'"
    :project-key="projectKey"
    :case-item="item"
    @updated="item = $event"
  />
  <section
    v-else-if="item"
    v-loading="practicalReviewing"
    class="page"
    element-loading-background="rgba(255, 255, 255, 0.2)"
  >
    <div class="toolbar">
      <div>
        <el-button text :icon="Back" class="back-btn" @click="router.push(`/projects/${projectKey}`)">返回用例管理</el-button>
        <h2>{{ item.name }}</h2>
      </div>
      <div class="toolbar-actions">
        <el-button v-if="!isRecording" @click="startRecordCase">
          <i style="display: inline-block; width: 10px; height: 10px; border-radius: 50%; background-color: #f56c6c; margin-right: 6px;"></i>开始录制
        </el-button>
        <el-button v-else type="danger" @click="stopRecordCase">
          <i style="display: inline-block; width: 10px; height: 10px; background-color: currentColor; margin-right: 6px;"></i>停止录制
        </el-button>
        <el-button :disabled="isRecording" :icon="Document" @click="saveDraft()">保存草稿</el-button>
        <el-button type="primary" :disabled="isRecording" :icon="DocumentChecked" @click="saveCase"
          >生成测试用例</el-button
        >
      </div>
    </div>

    <div class="content">
      <el-collapse v-model="openPanels" class="minor-collapse meta-collapse">
        <el-collapse-item name="meta">
          <template #title>
            <div class="collapse-title">
              <span>用例配置与实测检查</span>
              <span class="collapse-meta">
                <span class="hint">
                  {{ formatCaseStatus(item.status).label }} / {{ formatCheckStatus(item).label }} /
                  实测{{ formatPracticalReviewStatus(item.practicalReview) }}
                </span>
                <span class="open-cue">{{ isMetaOpen ? "收起配置" : "展开配置" }}</span>
              </span>
            </div>
          </template>
          <div class="meta">
            <el-alert
              v-if="isRecording"
              class="record-alert"
              title="正在录制，请在有头浏览器中完成操作和断言，完成后点击停止录制。"
              type="warning"
              show-icon
              :closable="false"
            />

            <div class="meta-grid">
              <el-form label-width="90px">
                <el-form-item label="用例状态">
                  <div class="case-state-row">
                    <el-select
                      :model-value="item.status"
                      class="case-state-select"
                      @change="(value) => changeCaseStatus(value as CaseStatus)"
                    >
                      <el-option label="草稿" value="draft" />
                      <el-option label="待启用" value="ready" />
                      <el-option label="启用" value="active" />
                    </el-select>
                    <el-tag :type="formatCaseStatus(item.status).type" effect="light">
                      {{ formatCaseStatus(item.status).label }}
                    </el-tag>
                    <el-tag :type="formatCheckStatus(item).type" effect="light">
                      {{ formatCheckStatus(item).label }}
                    </el-tag>
                  </div>
                </el-form-item>
                <el-form-item label="用例名称">
                  <el-input v-model="item.name" />
                </el-form-item>
                <el-form-item label="起始路径">
                  <el-input v-model="item.startPath" />
                </el-form-item>
                <el-form-item label="实际地址">
                  <div class="start-preview">{{ startPreview || "-" }}</div>
                </el-form-item>
              </el-form>

              <section class="practical-panel">
                <div class="panel-head">
                  <strong>实测检查</strong>
                  <el-tag :type="getPracticalReviewTagType(item.practicalReview)" effect="light">
                    {{ formatPracticalReviewStatus(item.practicalReview) }}
                  </el-tag>
                </div>

                <div class="practical-grid">
                  <label class="practical-field">
                    <span>检查环境</span>
                    <el-select v-model="selectedEnv" class="practical-env-select" @change="changeEnv">
                      <el-option
                        v-for="env in envs"
                        :key="env.key"
                        :label="`${env.name}（${env.key}）`"
                        :value="env.key"
                      />
                    </el-select>
                  </label>
                  <label class="practical-field">
                    <span>运行方式</span>
                    <el-segmented
                      v-model="practicalMode"
                      class="practical-mode"
                      block
                      :options="[
                        { label: '无头运行', value: 'headless' },
                        { label: '可视调试', value: 'headed' }
                      ]"
                    />
                  </label>
                </div>

                <div class="practical-result">
                  <span>最后实测时间</span>
                  <strong>{{ formatDateTime(item.practicalReview?.checkedAt) }}</strong>
                </div>
                <p v-if="item.practicalReview?.status === 'failed'" class="failure-summary">
                  第 {{ (item.practicalReview.failedStepIndex ?? 0) + 1 }} 步：{{
                    item.practicalReview.failureMessage
                  }}
                </p>
                <div class="panel-actions">
                  <el-button type="success" :loading="practicalReviewing" @click="runPracticalCheck"
                    >开始实测检查</el-button
                  >
                  <el-button @click="openPracticalHistory">查看历史</el-button>
                  <span style="flex-grow: 1"></span>
                  <el-button :icon="Delete" type="danger" plain @click="clearPracticalHistory">清理历史</el-button>
                </div>
              </section>
            </div>
          </div>
        </el-collapse-item>
      </el-collapse>
      <div class="step-actions">
        <el-dropdown trigger="click" @command="(type) => addStep(type as StepType)">
          <el-button type="primary">
            <el-icon><Plus /></el-icon>
            <span>添加步骤</span>
          </el-button>
          <template #dropdown>
            <el-dropdown-menu class="step-menu">
              <template v-for="group in stepGroups" :key="group.label">
                <el-dropdown-item class="step-menu-title" disabled>{{
                  group.label
                }}</el-dropdown-item>
                <el-dropdown-item v-for="type in group.types" :key="type" :command="type">
                  <span class="step-menu-label">{{ stepLabels[type] }}</span>
                  <span class="step-menu-code">{{ type }}</span>
                </el-dropdown-item>
              </template>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <span class="insert-hint">
          {{ selectedId ? "将插入到选中步骤后方" : "未选中步骤时追加到末尾" }}
        </span>
        <el-divider direction="vertical" />
        <template v-if="!isBatchMode">
          <el-button :icon="Select" @click="toggleBatchMode">批量操作</el-button>
        </template>
        <template v-else>
          <span class="batch-count">已选 {{ batchIds.length }} 条</span>
          <el-button :icon="Finished" @click="selectAllSteps">全选</el-button>
          <el-button :icon="ArrowUp" :disabled="!canBatchUp" @click="shiftBatch(-1)"
            >上移</el-button
          >
          <el-button :icon="ArrowDown" :disabled="!canBatchDown" @click="shiftBatch(1)"
            >下移</el-button
          >
          <el-button :icon="CopyDocument" :disabled="!hasBatch" @click="duplicateBatch"
            >复制</el-button
          >
          <el-button :icon="Delete" type="danger" plain :disabled="!hasBatch" @click="deleteBatch"
            >删除</el-button
          >
          <el-button @click="toggleBatchMode">取消批量</el-button>
        </template>
      </div>
      <div class="table-wrap">
        <el-table
          ref="stepTable"
          :data="item.steps"
          border
          stripe
          height="100%"
          row-key="id"
          :row-class-name="getRowClass"
          @row-click="selectStep"
          @selection-change="updateBatch"
        >
          <template #empty><EmptyArt kind="steps" label="暂无测试步骤" /></template>
          <el-table-column v-if="isBatchMode" type="selection" width="44" reserve-selection />
          <el-table-column label="序号" class-name="step-track" width="60" align="center">
            <template #default="{ row, $index }">
              <span class="step-index">
                {{ getStepIndexLabel($index) }}
                <span v-if="item.practicalReview && getFailedPracticalStep(item.practicalReview, row)"
                  class="failure-pin" title="实测失败" aria-label="实测失败">!</span>
              </span>
            </template>
          </el-table-column>
          <el-table-column label="步骤类型" width="150">
            <template #default="{ row }">
              <div class="step-type" :data-type="row.type">
                <el-icon aria-hidden="true"><component :is="stepIcons[row.type as StepType]" /></el-icon>
                <strong>{{ formatStepType(row.type).label }}</strong>
                <span>{{ formatStepType(row.type).code }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="基础检查" width="170">
            <template #default="{ row }">
              <div class="review-tags">
                <template v-if="getStepReviews(row).length > 0">
                  <el-popover
                    v-for="review in getStepReviews(row)"
                    :key="review.id"
                    placement="top"
                    width="320"
                    trigger="hover"
                  >
                    <template #reference>
                      <el-tag :type="reviewTypes[review.level]" effect="light">{{
                        reviewLabels[review.level]
                      }}</el-tag>
                    </template>
                    <div class="review-popover">
                      <strong>{{ review.message }}</strong>
                      <span class="review-group">{{ reviewGroupLabels[review.group] }}</span>
                      <p>{{ review.suggestion }}</p>
                    </div>
                  </el-popover>
                </template>
                <el-tag
                  v-if="item.practicalReview && getFailedPracticalStep(item.practicalReview, row)"
                  type="danger"
                  effect="light"
                  class="clickable-tag"
                  @click.stop="openLatestFailureAnalysis"
                  >
                  实测失败
                </el-tag>
                <span
                  v-if="
                    getStepReviews(row).length === 0 &&
                    !getFailedPracticalStep(item.practicalReview, row)
                  "
                  class="review-pass"
                >
                  定位通过
                </span>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="选择器">
            <template #default="{ row }">
              <div v-if="hasSelector(row.type)" class="locator-cell">
                <div class="locator-summary">
                  <strong>{{ formatLocatorSummary(row.selector) }}</strong>
                  <span>{{ row.selector || "未设置 selector" }}</span>
                </div>
                <el-button size="small" @click.stop="openLocatorBuilder(row)">编辑定位</el-button>
              </div>
              <span v-else class="field-empty">-</span>
            </template>
          </el-table-column>
          <el-table-column label="输入值/断言值">
            <template #default="{ row }">
              <el-input
                v-if="hasValue(row.type)"
                v-model="row.value"
                placeholder="输入值或断言内容"
              />
              <span v-else class="field-empty">-</span>
            </template>
          </el-table-column>
          <el-table-column label="等待毫秒" width="180">
            <template #default="{ row }">
              <el-input-number
                v-if="hasTimeout(row.type)"
                v-model="row.timeout"
                :min="0"
                :step="500"
              />
              <span v-else class="field-empty">-</span>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="180">
            <template #default="{ $index }">
              <div class="row-actions">
                <el-tooltip content="上移" placement="top" :show-after="500" :hide-after="0">
                  <el-button text class="action-btn" :disabled="$index === 0" @click="shiftStep($index, -1)">
                    <el-icon><ArrowUp /></el-icon>
                  </el-button>
                </el-tooltip>
                <el-tooltip content="下移" placement="top" :show-after="500" :hide-after="0">
                  <el-button
                    text
                    class="action-btn"
                    :disabled="$index === item.steps.length - 1"
                    @click="shiftStep($index, 1)"
                  >
                    <el-icon><ArrowDown /></el-icon>
                  </el-button>
                </el-tooltip>
                <el-tooltip content="复制" placement="top" :show-after="500" :hide-after="0">
                  <el-button text class="action-btn" @click="duplicateStep($index)">
                    <el-icon><CopyDocument /></el-icon>
                  </el-button>
                </el-tooltip>
                <el-dropdown
                  trigger="click"
                  placement="bottom-end"
                  popper-class="step-more-menu"
                  @command="(command) => command === 'delete' && deleteStep($index)"
                >
                  <el-button text class="action-btn" title="更多" @click.stop>
                    <el-icon><MoreFilled /></el-icon>
                  </el-button>
                  <template #dropdown>
                    <el-dropdown-menu>
                      <el-dropdown-item :icon="Delete" command="delete" class="danger-action">
                        删除
                      </el-dropdown-item>
                    </el-dropdown-menu>
                  </template>
                </el-dropdown>
              </div>
            </template>
          </el-table-column>
        </el-table>
      </div>

      <el-drawer v-model="failureDrawerOpen" title="失败分析" size="420px">
        <template v-if="activePracticalRecord">
          <div
            v-for="step in activePracticalRecord.steps.filter((row) => row.status === 'failed')"
            :key="step.stepId"
            class="analysis-block"
          >
            <h3>第 {{ step.stepIndex + 1 }} 步：{{ step.stepType }}</h3>
            <p class="analysis-message">{{ step.analysis?.message }}</p>
            <dl>
              <dt>目标定位</dt>
              <dd>{{ step.selector || "-" }}</dd>
              <dt>当前 URL</dt>
              <dd>{{ step.analysis?.currentUrl || "-" }}</dd>
              <dt>匹配数量</dt>
              <dd>{{ step.analysis?.matchCount ?? "-" }}</dd>
              <dt>建议</dt>
              <dd>{{ step.analysis?.suggestion || "-" }}</dd>
            </dl>
          </div>
        </template>
      </el-drawer>

      <el-drawer v-model="practicalHistoryOpen" title="实测检查历史" size="520px">
        <el-table :data="practicalHistory" border stripe>
          <template #empty><EmptyArt kind="reports" label="暂无实测检查历史" /></template>
          <el-table-column prop="startedAt" label="开始时间" min-width="180" />
          <el-table-column prop="envKey" label="环境" width="100" />
          <el-table-column label="结果" width="90">
            <template #default="{ row }">
              <el-tag :type="getPracticalReviewTagType(row.summary)" effect="light">
                {{ formatPracticalReviewStatus(row.summary) }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="120">
            <template #default="{ row }">
              <el-button
                size="small"
                :disabled="row.status !== 'failed'"
                @click="openFailureAnalysis(row)"
                >失败分析</el-button
              >
            </template>
          </el-table-column>
        </el-table>
      </el-drawer>

      <LocatorBuilderDrawer
        v-model="locatorDrawerOpen"
        :selector="activeLocatorSelector"
        :draft="activeLocatorDraft"
        @apply="applyLocatorSelector"
      />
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

.page :deep(.el-loading-spinner .circular) {
  height: 56px;
  width: 56px;
}

.page :deep(.el-loading-spinner .el-loading-text) {
  font-size: 18px;
  font-weight: 600;
}

.toolbar-actions {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.content {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-rows: auto auto minmax(200px, 1fr);
  gap: 12px;
  overflow: auto;
}

.minor-collapse {
  --el-collapse-border-color: var(--el-border-color);
  background: var(--el-fill-color-light);
  flex: 0 0 auto;
  overflow: hidden;
}

.minor-collapse :deep(.el-collapse-item__header) {
  background: var(--el-bg-color);
  border-bottom: 0;
  cursor: pointer;
  height: 46px;
  padding: 0 18px;
  transition: background-color 0.18s ease, box-shadow 0.18s ease;
}

.minor-collapse :deep(.el-collapse-item__header:hover) {
  background: var(--el-fill-color-light);
  box-shadow: inset 3px 0 0 var(--el-color-primary);
}

.minor-collapse :deep(.el-collapse-item__header:focus-visible) {
  box-shadow: inset 0 0 0 2px var(--el-color-primary);
  outline: 0;
}

.minor-collapse :deep(.el-collapse-item__arrow) {
  color: var(--el-color-primary);
  font-size: 16px;
  font-weight: 700;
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

.collapse-meta {
  align-items: center;
  display: flex;
  flex: 0 1 auto;
  gap: 10px;
  min-width: 0;
}

.hint {
  color: var(--el-text-color-secondary);
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.open-cue {
  background: var(--el-color-primary-light-9);
  border: 1px solid var(--el-color-primary-light-8);
  border-radius: 999px;
  color: var(--el-color-primary);
  flex: 0 0 auto;
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  padding: 5px 10px;
}

.meta {
  min-height: 0;
  max-height: min(300px, 38vh);
  overflow: auto;
  padding-right: 4px;
}

.meta-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 500px;
  gap: 18px;
}

.practical-panel {
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  background: var(--el-bg-color);
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 14px;
}

.panel-head,
.panel-actions {
  align-items: center;
  display: flex;
  justify-content: space-between;
  gap: 10px;
}

.practical-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 12px;
  margin-top: 12px;
}

.practical-field {
  align-items: flex-start;
  color: var(--el-text-color-secondary);
  display: flex;
  flex-direction: column;
  font-size: 13px;
  gap: 6px;
  min-width: 0;
}

.practical-field :deep(.el-select),
.practical-field :deep(.el-radio-group) {
  width: 100%;
}

.practical-result {
  align-items: center;
  color: var(--el-text-color-secondary);
  display: flex;
  font-size: 13px;
  gap: 10px;
  justify-content: space-between;
  margin-top: 12px;
}

.practical-result strong {
  color: var(--el-text-color-primary);
}

.practical-env-select {
  width: 100%;
}

.panel-actions {
  justify-content: flex-start;
  flex-wrap: wrap;
  margin-top: auto;
  padding-top: 14px;
  width: 100%;
}

.failure-summary {
  color: var(--el-color-danger);
  margin: 12px 0 0;
}

.case-state-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.case-state-select {
  width: 128px;
}

.start-preview {
  width: 100%;
  min-height: 32px;
  padding: 6px 11px;
  box-sizing: border-box;
  overflow-wrap: anywhere;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
  font-family: Consolas, "Courier New", monospace;
  font-size: 13px;
  line-height: 1.45;
}

.step-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin: 2px 0;
}

.insert-hint {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.batch-count {
  padding: 0 8px;
  color: var(--el-color-primary);
  font-size: 13px;
  font-weight: 600;
}

.step-menu-label {
  display: inline-block;
  min-width: 72px;
  color: var(--el-text-color-primary);
}

.step-menu-code {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.step-menu-title {
  margin-top: 4px;
  color: var(--el-text-color-secondary);
  font-weight: 600;
  cursor: default;
}

.step-type {
  display: grid;
  grid-template-columns: 26px 1fr;
  gap: 2px 7px;
  line-height: 1.25;
}

.step-type .el-icon {
  grid-row: span 2;
  align-self: center;
  width: 26px;
  height: 28px;
  border-radius: var(--tag-radius);
  font-size: 16px;
  color: var(--accent-text);
  background: color-mix(in srgb, currentColor 12%, transparent);
}

.step-type[data-type^="assert"] .el-icon { color: var(--el-color-success); }
.step-type[data-type="wait"] .el-icon { color: var(--el-color-warning); }
.step-type:is([data-type="fill"], [data-type="select"]) .el-icon { color: var(--el-text-color-regular); }
.step-type span { font-family: Consolas, monospace; overflow-wrap: anywhere; }

.failure-pin {
  position: absolute;
  top: 0;
  right: -7px;
  border-radius: 50%;
  background: var(--el-color-danger);
  color: var(--el-bg-color-page);
  width: 15px;
  font: bold 13px/15px monospace;
  box-shadow: 0 0 0 2px var(--el-bg-color);
}

.table-wrap :deep(.is-selected-step td.step-track::before) {
  background: var(--accent);
}

.step-type strong {
  color: var(--el-text-color-primary);
  font-size: 14px;
  font-weight: 600;
}

.step-type span {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.row-actions {
  display: flex;
  gap: 6px;
  align-items: center;
  justify-content: center;
  flex-wrap: nowrap;
}

.row-actions :deep(.el-button.action-btn) {
  width: 30px;
  height: 30px;
  padding: 0;
  margin-left: 8px;
  border: 1px solid transparent;
  color: var(--el-text-color-secondary);
  border-radius: 4px; /* 统一的方形圆角 */
  transition:
    background-color 160ms ease,
    border-color 160ms ease,
    box-shadow 160ms ease,
    color 160ms ease;
}

.row-actions :deep(.el-button.action-btn .el-icon) {
  font-size: 17px;
}

.row-actions :deep(.el-button.action-btn:not(.is-disabled):hover),
.row-actions :deep(.el-button.action-btn:not(.is-disabled):focus-visible) {
  color: var(--accent-text);
  border-color: var(--step-flash);
  background: var(--row-hover);
  box-shadow: inset 0 0 0 1px rgba(37, 99, 235, 0.2);
}

.row-actions :deep(.el-button.action-btn.is-disabled) {
  color: #cbd5e1;
}

.field-empty {
  color: #c0c4cc;
}

.locator-cell {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
}

.locator-summary {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.locator-summary strong,
.locator-summary span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.locator-summary strong {
  color: var(--el-text-color-primary);
  font-size: 13px;
  font-weight: 600;
}

.locator-summary span {
  color: var(--el-text-color-secondary);
  font-family: Consolas, "Courier New", monospace;
  font-size: 12px;
}

.table-wrap :deep(td.step-track::before) {
  content: "";
  position: absolute;
  inset: -1px auto -1px 50%;
  border-left: 1px solid var(--el-border-color);
}

.table-wrap :deep(tr:first-child td.step-track::before) {
  top: 50%;
}

.table-wrap :deep(tr:last-child td.step-track::before) {
  bottom: 50%;
}

.step-index {
  display: inline-grid;
  place-items: center;
  position: relative;
  min-width: 25px;
  height: 25px;
  border-radius: 20px;
  border: 1px solid var(--el-border-color);
  background: var(--el-bg-color);
  color: var(--el-text-color-regular);
  font: 600 13px Consolas, monospace;
}

.table-wrap :deep(.is-selected-step .step-index) {
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent) 22%, transparent);
  border-color: var(--el-text-color-primary);
  background: var(--el-text-color-primary);
  color: var(--el-bg-color);
}

.table-wrap :deep(.is-selected-step td:first-child) {
  box-shadow: inset 3px 0 var(--accent);
}

.table-wrap {
  min-height: 0;
  overflow: auto;
  padding-right: 4px;
}

.table-wrap :deep(.el-table__row) {
  transition:
    background-color 160ms ease,
    transform 160ms ease;
}

.table-wrap :deep(.el-table__row.is-selected-step > td.el-table__cell) {
  background: var(--step-selected);
}

.table-wrap :deep(.el-table__row.is-step-flash > td.el-table__cell) {
  background: var(--step-flash);
  animation: step-slide 180ms ease;
}

@keyframes step-slide {
  from {
    transform: translateY(-2px);
  }

  to {
    transform: translateY(0);
  }
}

.review-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.clickable-tag {
  cursor: pointer;
}

.review-pass {
  color: var(--el-color-success);
  font-size: 13px;
}

.review-popover p {
  margin: 8px 0 0;
  color: var(--el-text-color-secondary);
  line-height: 1.5;
}

.review-group {
  display: inline-flex;
  margin-left: 8px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
  font-size: 12px;
}

.analysis-block h3 {
  margin: 0 0 10px;
}

.analysis-message {
  color: var(--el-color-danger);
  font-weight: 600;
}

.analysis-block dt {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  margin-top: 12px;
}

.analysis-block dd {
  margin: 4px 0 0;
  overflow-wrap: anywhere;
}

@media (max-width: 960px) {
  .meta-grid {
    grid-template-columns: 1fr;
  }
}
</style>

<style>
.step-more-menu .danger-action {
  --el-dropdown-menuItem-hover-color: var(--el-color-danger);
  --el-dropdown-menuItem-hover-fill: var(--el-color-danger-light-9);
  color: var(--el-color-danger);
}

.step-more-menu .danger-action .el-icon {
  color: var(--el-color-danger);
}

.step-more-menu .danger-action:hover,
.step-more-menu .danger-action:focus {
  background: var(--el-color-danger-light-9);
  color: var(--el-color-danger);
}

.step-more-menu .danger-action:hover .el-icon,
.step-more-menu .danger-action:focus .el-icon {
  color: var(--el-color-danger);
}

.danger-text-btn {
  color: var(--el-color-danger);
}
.danger-text-btn:hover {
  color: var(--el-color-danger);
  border-color: var(--el-color-danger-light-7);
  background-color: var(--el-color-danger-light-9);
}
</style>
