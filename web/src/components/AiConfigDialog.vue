<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import { Delete, Plus, Star } from "@element-plus/icons-vue";
import type {
  AiConfigInput,
  AiConfigView,
  AiModelConfigInput,
  AiModelConfigView,
  AiReasoningEffort,
} from "../../../shared/types";
import { getAiConfig, saveAiConfig, testAiModel } from "../api/config";
import { getErrorMessage } from "../utils/error";

interface ModelDraft {
  id: string;
  name: string;
  provider: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  clearApiKey: boolean;
  hasApiKey: boolean;
  apiKeyMasked: string;
  reasoningEffort: AiReasoningEffort;
  contextWindow: number | null;
}

const props = defineProps<{
  modelValue: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
  saved: [config: AiConfigView];
}>();

const loading = ref(false);
const loaded = ref(false);
const saving = ref(false);
const activeModelId = ref("");
const advancedOpen = ref<string[]>([]);
const globalOpen = ref<string[]>([]);
const state = reactive({
  defaultModelId: "",
  maxSteps: 40,
  caseTimeoutMs: 300000,
  models: [] as ModelDraft[],
});

const providerOptions = [
  { label: "OpenAI / 兼容接口 (openai)", value: "openai" },
  { label: "Anthropic (anthropic)", value: "anthropic" },
  { label: "Google Gemini (google)", value: "google" },
];

const reasoningOptions: Array<{ label: string; value: AiReasoningEffort }> = [
  { label: "关闭 (off)", value: "off" },
  { label: "低 (low)", value: "low" },
  { label: "中 (medium)", value: "medium" },
  { label: "高 (high，默认)", value: "high" },
];

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit("update:modelValue", value),
});

const activeModel = computed(
  () => state.models.find((item) => item.id === activeModelId.value) ?? null,
);

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      void loadConfig();
    }
  },
);

/**
 * 将后端脱敏配置转为表单草稿。
 */
function applyConfig(config: AiConfigView) {
  state.defaultModelId = config.defaultModelId;
  state.maxSteps = config.maxSteps;
  state.caseTimeoutMs = config.caseTimeoutMs;
  state.models = config.models.map(toDraft);

  if (state.models.length === 0) {
    activeModelId.value = "";
    return;
  }

  const preferred = state.models.find(
    (item) => item.id === activeModelId.value || item.id === config.defaultModelId,
  );
  activeModelId.value = preferred?.id ?? state.models[0].id;
}

/**
 * 将单条模型视图转为可编辑草稿。
 */
function toDraft(item: AiModelConfigView): ModelDraft {
  return {
    id: item.id,
    name: item.name,
    provider: item.provider,
    baseUrl: item.baseUrl,
    model: item.model,
    apiKey: "",
    clearApiKey: false,
    hasApiKey: item.hasApiKey,
    apiKeyMasked: item.apiKeyMasked,
    reasoningEffort: item.reasoningEffort,
    contextWindow: item.contextWindow ?? null,
  };
}

/**
 * 从后端拉取最新 AI 配置。
 */
async function loadConfig() {
  loading.value = true;
  loaded.value = false;
  try {
    const config = await getAiConfig();
    applyConfig(config);
    loaded.value = true;
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  } finally {
    loading.value = false;
  }
}

/**
 * 新增一条空白模型配置草稿并选中编辑。
 */
function addModel() {
  const id = createUniqueModelId();
  const draft: ModelDraft = {
    id,
    name: `新模型 ${state.models.length + 1}`,
    provider: "openai",
    baseUrl: "",
    model: "",
    apiKey: "",
    clearApiKey: false,
    hasApiKey: false,
    apiKeyMasked: "",
    reasoningEffort: "high",
    contextWindow: null,
  };

  state.models.push(draft);
  if (!state.defaultModelId) {
    state.defaultModelId = id;
  }
  activeModelId.value = id;
}

/**
 * 删除指定模型配置，并自动修正默认模型与当前选中项。
 */
function removeModel(id: string) {
  const index = state.models.findIndex((item) => item.id === id);
  if (index < 0) {
    return;
  }

  state.models.splice(index, 1);

  if (state.defaultModelId === id) {
    state.defaultModelId = state.models[0]?.id ?? "";
  }

  if (activeModelId.value === id) {
    activeModelId.value = state.models[Math.max(0, index - 1)]?.id ?? "";
  }
}

/**
 * 将指定模型设为默认执行模型。
 */
function setDefaultModel(id: string) {
  state.defaultModelId = id;
}

/**
 * 生成全局唯一且不复用已删模型标识的 ID，避免保存时误继承旧模型密钥。
 */
function createUniqueModelId() {
  const existing = new Set(state.models.map((item) => item.id));
  let candidate = `model-${crypto.randomUUID().slice(0, 8)}`;

  while (existing.has(candidate)) {
    candidate = `model-${crypto.randomUUID().slice(0, 8)}`;
  }

  return candidate;
}

function toModelInput(item: ModelDraft): AiModelConfigInput {
  return {
    id: item.id.trim(),
    name: item.name.trim() || item.model.trim(),
    provider: item.provider.trim() || "openai",
    baseUrl: item.baseUrl.trim(),
    apiKey: item.apiKey.trim(),
    clearApiKey: item.clearApiKey,
    model: item.model.trim(),
    reasoningEffort: item.reasoningEffort,
    contextWindow: item.contextWindow && item.contextWindow > 0 ? Math.trunc(item.contextWindow) : null,
  };
}

const testing = ref(false);
const result = ref<{ success: boolean; message: string } | null>(null);
let pending: AbortController | undefined;

watch([activeModel, visible], () => {
  pending?.abort();
  testing.value = false;
  result.value = null;
}, { deep: true });

async function testConnection() {
  if (!activeModel.value || testing.value) return;
  const input = toModelInput(activeModel.value);
  if (!input.model) {
    result.value = { success: false, message: "请填写模型 ID" };
    return;
  }
  pending = new AbortController();
  const { signal } = pending;
  testing.value = true;
  result.value = null;
  try {
    const { elapsedMs } = await testAiModel(input, signal);
    if (!signal.aborted) {
      result.value = { success: true, message: `测试成功，模型响应正常（${elapsedMs} ms）` };
    }
  } catch (error) {
    if (!signal.aborted) result.value = { success: false, message: getErrorMessage(error) };
  } finally {
    if (!signal.aborted) testing.value = false;
  }
}

/**
 * 校验表单并保存 AI 配置到 playwright-auto.config.json。
 */
async function submit() {
  const seenIds = new Set<string>();

  for (const item of state.models) {
    const id = item.id.trim();
    const model = item.model.trim();

    if (!id) {
      activeModelId.value = item.id;
      ElMessage.warning("请填写模型配置标识（ID）");
      return;
    }

    if (seenIds.has(id)) {
      activeModelId.value = item.id;
      ElMessage.warning(`模型配置标识重复：${id}`);
      return;
    }
    seenIds.add(id);

    if (!model) {
      activeModelId.value = item.id;
      ElMessage.warning(`请填写模型「${item.name || id}」的模型 ID`);
      return;
    }
  }

  const payload: AiConfigInput = {
    defaultModelId: state.defaultModelId,
    maxSteps: state.maxSteps,
    caseTimeoutMs: state.caseTimeoutMs,
    models: state.models.map(toModelInput),
  };

  saving.value = true;
  try {
    const saved = await saveAiConfig(payload);
    applyConfig(saved);
    emit("saved", saved);
    ElMessage.success("AI 模型配置已保存并同步到配置文件");
    visible.value = false;
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    title="AI 模型配置"
    width="860px"
    destroy-on-close
    class="ai-config-dialog"
  >
    <div v-loading="loading" class="dialog-body">
      <div class="models-layout">
        <aside class="model-sidebar">
          <div class="sidebar-header">
            <strong>模型列表（{{ state.models.length }}）</strong>
            <el-button type="primary" size="small" :icon="Plus" @click="addModel">
              新增模型
            </el-button>
          </div>

          <div v-if="state.models.length === 0" class="empty-sidebar">
            暂未配置模型，点击上方“新增模型”添加
          </div>

          <ul v-else class="model-list">
            <li
              v-for="item in state.models"
              :key="item.id"
              class="model-item"
              :class="{ active: item.id === activeModelId }"
              @click="activeModelId = item.id"
            >
              <div class="model-item-main">
                <div class="model-item-title">
                  <span class="model-name">{{ item.name || item.model || "未命名模型" }}</span>
                  <el-tag v-if="item.id === state.defaultModelId" size="small" type="success" effect="light">
                    默认
                  </el-tag>
                </div>
                <div class="model-item-sub">
                  <span>{{ item.model || "未填写模型 ID" }}</span>
                  <span v-if="item.hasApiKey && !item.clearApiKey" class="key-badge">已配密钥</span>
                </div>
              </div>
              <div class="model-item-actions" @click.stop>
                <el-button
                  v-if="item.id !== state.defaultModelId"
                  text
                  size="small"
                  :icon="Star"
                  title="设为默认模型"
                  @click="setDefaultModel(item.id)"
                />
                <el-button
                  text
                  type="danger"
                  size="small"
                  :icon="Delete"
                  title="删除模型"
                  @click="removeModel(item.id)"
                />
              </div>
            </li>
          </ul>
        </aside>

        <section class="model-editor">
          <div v-if="!activeModel" class="empty-editor">
            请选择左侧模型进行编辑，或点击“新增模型”创建配置。
          </div>

          <el-form v-else label-width="110px" label-position="left" size="default">
            <div class="editor-header">
              <strong>基础配置</strong>
              <el-button
                v-if="activeModel.id !== state.defaultModelId"
                size="small"
                plain
                @click="setDefaultModel(activeModel.id)"
              >
                设为默认模型
              </el-button>
              <el-tag v-else size="small" type="success">当前默认模型</el-tag>
            </div>

            <el-form-item label="展示名称">
              <el-input v-model="activeModel.name" placeholder="例如：GPT-6.2 Sol（强模型）" />
            </el-form-item>

            <el-form-item label="提供方">
              <el-select
                v-model="activeModel.provider"
                filterable
                allow-create
                default-first-option
                style="width: 100%"
              >
                <el-option
                  v-for="option in providerOptions"
                  :key="option.value"
                  :label="option.label"
                  :value="option.value"
                />
              </el-select>
            </el-form-item>

            <el-form-item label="接口地址">
              <el-input
                v-model="activeModel.baseUrl"
                placeholder="可选，如 https://api.deepseek.com 或兼容代理地址"
              />
            </el-form-item>

            <el-form-item label="模型 ID" required>
              <el-input v-model="activeModel.model" placeholder="例如：deepseek-flash、gpt-6.2-sol" />
            </el-form-item>

            <el-form-item label="API 密钥">
              <div class="api-key-field">
                <el-input
                  v-model="activeModel.apiKey"
                  type="password"
                  show-password
                  :placeholder="
                    activeModel.hasApiKey && !activeModel.clearApiKey
                      ? `已配置（${activeModel.apiKeyMasked}），留空则保留原密钥`
                      : '请输入 API Key'
                  "
                  @input="activeModel.clearApiKey = false"
                />
                <el-button
                  v-if="activeModel.hasApiKey && !activeModel.clearApiKey"
                  text
                  type="danger"
                  size="small"
                  @click="activeModel.clearApiKey = true; activeModel.apiKey = ''"
                >
                  清空密钥
                </el-button>
                <span v-else-if="activeModel.clearApiKey" class="cleared-hint">保存后将清空密钥</span>
              </div>
            </el-form-item>

            <el-collapse v-model="advancedOpen" class="sub-collapse">
              <el-collapse-item name="advanced" title="进阶配置（可选，均带默认值）">
                <el-form-item label="推理强度">
                  <el-select v-model="activeModel.reasoningEffort" style="width: 100%">
                    <el-option
                      v-for="option in reasoningOptions"
                      :key="option.value"
                      :label="option.label"
                      :value="option.value"
                    />
                  </el-select>
                </el-form-item>
                <el-form-item label="上下文长度">
                  <el-input-number
                    v-model="activeModel.contextWindow"
                    :min="1024"
                    :max="2000000"
                    :step="8192"
                    controls-position="right"
                    placeholder="默认模型自带，兜底 256000"
                    style="width: 100%"
                  />
                  <div class="field-hint">留空时优先使用模型自带上下文长度，未提供则默认兜底 256000。</div>
                </el-form-item>
              </el-collapse-item>
            </el-collapse>
          </el-form>
        </section>
      </div>

      <el-collapse v-model="globalOpen" class="global-collapse">
        <el-collapse-item name="global" title="全局执行上限（默认 40 步 / 180 秒）">
          <div class="global-grid">
            <div class="global-item">
              <label>单条最大步数（默认 40）</label>
              <el-input-number
                v-model="state.maxSteps"
                :min="1"
                :max="200"
                controls-position="right"
              />
            </div>
            <div class="global-item">
              <label>单条超时毫秒（默认 300000）</label>
              <el-input-number
                v-model="state.caseTimeoutMs"
                :min="10000"
                :max="1800000"
                :step="10000"
                controls-position="right"
              />
            </div>
          </div>
        </el-collapse-item>
      </el-collapse>
    </div>

    <template #footer>
      <div class="dialog-footer">
        <div class="connection-test">
          <el-button :loading="testing" :disabled="!loaded || !activeModel || saving" @click="testConnection">
            {{ testing ? "测试中…" : "测试连接" }}
          </el-button>
          <span role="status" class="footer-tip" :class="result && (result.success ? 'success' : 'failure')">
            {{ result?.message ?? "仅验证当前模型能否回复，不会保存配置或执行导入。" }}
          </span>
        </div>
        <div class="footer-actions">
          <el-button @click="visible = false">取消</el-button>
          <el-button type="primary" :loading="saving" :disabled="!loaded || loading" @click="submit">保存配置</el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.dialog-body {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.models-layout {
  display: grid;
  grid-template-columns: 260px 1fr;
  gap: 16px;
  min-height: 360px;
}

.model-sidebar {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  background: var(--el-fill-color-light);
  overflow: hidden;
}

.sidebar-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px;
  border-bottom: 1px solid var(--el-border-color-light);
  background: var(--el-bg-color);
}

.empty-sidebar,
.empty-editor {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  text-align: center;
  flex: 1;
}

.model-list {
  list-style: none;
  margin: 0;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  overflow-y: auto;
  max-height: 340px;
}

.model-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: var(--el-bg-color);
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;
}

.model-item:hover {
  border-color: var(--el-color-primary-light-7);
}

.model-item.active {
  border-color: var(--el-color-primary-light-7);
  box-shadow: inset 3px 0 var(--accent);
  background: var(--el-color-primary-light-9);
}

.model-item-main {
  min-width: 0;
  flex: 1;
}

.model-item-title {
  display: flex;
  align-items: center;
  gap: 6px;
}

.model-name {
  font-weight: 600;
  font-size: 13px;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.model-item-sub > span:first-child {
  overflow: hidden;
  text-overflow: ellipsis;
  font-family: Consolas, monospace;
}

.model-item-sub {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.key-badge {
  color: var(--el-color-success);
}

.model-item-actions {
  display: flex;
  align-items: center;
  flex-shrink: 0;
}

.model-editor {
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  padding: 16px;
  background: var(--el-bg-color);
}

.editor-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
}

.api-key-field {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
}

.cleared-hint {
  font-size: 12px;
  color: var(--el-color-danger);
  white-space: nowrap;
}

.field-hint {
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.4;
  color: var(--el-text-color-secondary);
}

.sub-collapse,
.global-collapse {
  border-radius: 6px;
}

.global-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  padding-top: 8px;
}

.global-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  color: var(--el-text-color-regular);
}

.dialog-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.footer-actions { flex-shrink: 0; }

.footer-tip {
  text-align: left;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.footer-tip.success { color: var(--el-color-success); }
.footer-tip.failure { color: var(--el-color-danger); }

.connection-test,
.footer-actions {
  align-items: center;
  display: flex;
  gap: 8px;
}
</style>
