<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { ElMessage } from "element-plus";
import { Back, DocumentChecked } from "@element-plus/icons-vue";
import type { CaseMeta, CaseStatus } from "../../../../shared/types";
import { getCaseScript, updateCaseScript, updateCaseStatus } from "../../api/cases";
import { getErrorMessage } from "../../utils/error";
import { formatDateTime } from "../../utils/time";
import { formatCaseStatus } from "./case-editor";

const props = defineProps<{
  projectKey: string;
  caseItem: CaseMeta;
}>();

const emit = defineEmits<{
  updated: [item: CaseMeta];
}>();

const router = useRouter();
const loading = ref(false);
const saving = ref(false);
const script = ref("");
const savedScript = ref("");
const scriptUpdatedAt = ref("");

const hasUnsavedChanges = computed(() => script.value !== savedScript.value);

watch(
  () => props.caseItem.key,
  () => {
    void loadScript();
  },
);

/**
 * 加载脚本型用例的 case.spec.ts 源码。
 */
async function loadScript() {
  loading.value = true;
  try {
    const payload = await getCaseScript(props.projectKey, props.caseItem.key);
    script.value = payload.script;
    savedScript.value = payload.script;
    scriptUpdatedAt.value = payload.updatedAt;
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  } finally {
    loading.value = false;
  }
}

/**
 * 保存修改后的 Playwright 脚本源码。
 */
async function saveScript() {
  if (!script.value.trim()) {
    ElMessage.warning("测试脚本内容不能为空");
    return;
  }

  saving.value = true;
  try {
    const payload = await updateCaseScript(props.projectKey, props.caseItem.key, script.value);
    savedScript.value = payload.script;
    scriptUpdatedAt.value = payload.updatedAt;
    emit("updated", {
      ...props.caseItem,
      updatedAt: payload.updatedAt,
    });
    ElMessage.success("脚本源码已保存");
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  } finally {
    saving.value = false;
  }
}

/**
 * 切换脚本型用例的启用状态。
 */
async function changeStatus(status: CaseStatus) {
  try {
    const next = await updateCaseStatus(props.projectKey, props.caseItem.key, status);
    emit("updated", next);
    ElMessage.success("用例状态已更新");
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  }
}

/**
 * 支持在源码编辑区使用 Ctrl+S / Cmd+S 快捷保存。
 */
function handleKeydown(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    void saveScript();
  }
}

onMounted(() => {
  void loadScript();
});
</script>

<template>
  <section class="script-page">
    <div class="toolbar">
      <div class="toolbar-title">
        <el-button
          text
          :icon="Back"
          class="back-btn"
          @click="router.push(`/projects/${projectKey}`)"
        >
          返回用例管理
        </el-button>
        <div class="title-row">
          <h2>{{ caseItem.name }}</h2>
          <el-tag type="primary" effect="light">AI 脚本</el-tag>
          <el-tag :type="formatCaseStatus(caseItem.status).type" effect="light">
            {{ formatCaseStatus(caseItem.status).label }}
          </el-tag>
        </div>
      </div>

      <div class="toolbar-actions">
        <el-select
          :model-value="caseItem.status"
          style="width: 120px"
          @change="(value) => changeStatus(value as CaseStatus)"
        >
          <el-option label="草稿" value="draft" />
          <el-option label="待启用" value="ready" />
          <el-option label="启用" value="active" />
        </el-select>
        <el-button
          type="primary"
          :icon="DocumentChecked"
          :loading="saving"
          :disabled="!hasUnsavedChanges"
          @click="saveScript"
        >
          保存源码
        </el-button>
      </div>
    </div>

    <div class="workspace" :class="{ 'has-source': Boolean(caseItem.source) }">
      <aside v-if="caseItem.source" class="source-panel">
        <h3>原始需求描述</h3>
        <dl class="source-list">
          <div class="source-row">
            <dt>用例编号</dt>
            <dd>{{ caseItem.source.externalId }}</dd>
          </div>
          <div v-if="caseItem.source.module" class="source-row">
            <dt>所属模块</dt>
            <dd>{{ caseItem.source.module }}</dd>
          </div>
          <div class="source-row">
            <dt>入口页面</dt>
            <dd>{{ caseItem.source.entry }}</dd>
          </div>
          <div v-if="caseItem.source.precondition" class="source-row">
            <dt>前置条件</dt>
            <dd>{{ caseItem.source.precondition }}</dd>
          </div>
          <div class="source-row">
            <dt>测试步骤</dt>
            <dd class="pre-wrap">{{ caseItem.source.stepsText }}</dd>
          </div>
          <div v-if="caseItem.source.testData" class="source-row">
            <dt>测试数据</dt>
            <dd class="pre-wrap">{{ caseItem.source.testData }}</dd>
          </div>
          <div class="source-row">
            <dt>预期结果</dt>
            <dd class="pre-wrap">{{ caseItem.source.expected }}</dd>
          </div>
          <div v-if="caseItem.source.note" class="source-row">
            <dt>备注</dt>
            <dd class="pre-wrap">{{ caseItem.source.note }}</dd>
          </div>
        </dl>
      </aside>

      <section v-loading="loading" class="editor-panel">
        <div class="editor-header">
          <div class="editor-title">
            <strong>case.spec.ts</strong>
            <span v-if="hasUnsavedChanges" class="dirty-dot">未保存修改</span>
            <span v-else-if="scriptUpdatedAt" class="updated-time">
              最近更新：{{ formatDateTime(scriptUpdatedAt) }}
            </span>
          </div>
          <span class="shortcut-tip">支持直接微调 Playwright 脚本（Ctrl+S 保存）</span>
        </div>

        <textarea
          v-model="script"
          class="code-textarea"
          spellcheck="false"
          @keydown="handleKeydown"
        />
      </section>
    </div>
  </section>
</template>

<style scoped>
.script-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 16px var(--gutter) 18px;
  box-sizing: border-box;
  overflow: hidden;
}

.toolbar-title {
  align-items: flex-start;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.title-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.title-row h2 {
  margin: 0;
  font-size: 20px;
}

.toolbar-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.workspace {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 1fr;
  gap: 16px;
}

.workspace.has-source {
  grid-template-columns: 340px 1fr;
}

.source-panel,
.editor-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 12px;
  box-shadow: var(--panel-shadow);
  padding: 16px;
}

.source-panel {
  overflow-y: auto;
}

.source-panel h3 {
  margin: 0 0 12px;
  font-size: 15px;
  color: var(--el-text-color-primary);
}

.source-list {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.source-row dt {
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
  margin-bottom: 4px;
}

.source-row dd {
  margin: 0;
  font-size: 13px;
  color: var(--el-text-color-primary);
  line-height: 1.5;
  word-break: break-word;
}

.pre-wrap {
  white-space: pre-wrap;
}

.editor-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}

.editor-title {
  display: flex;
  align-items: center;
  gap: 10px;
}

.dirty-dot {
  font-size: 12px;
  color: var(--el-color-warning);
  font-weight: 600;
}

.updated-time,
.shortcut-tip {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.code-textarea {
  flex: 1;
  min-height: 0;
  width: 100%;
  resize: none;
  box-sizing: border-box;
  padding: 14px;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  background: var(--code-bg);
  color: var(--code-text);
  font-family: "Cascadia Code", "Fira Code", Consolas, monospace;
  font-size: 13px;
  line-height: 1.6;
  outline: none;
}

.code-textarea:focus {
  border-color: var(--el-color-primary);
}
@media (max-width: 900px) {
  .workspace.has-source {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: 200px minmax(360px, 1fr);
    overflow: auto;
  }

  .editor-header, .title-row {
    flex-wrap: wrap;
  }
}
</style>
