<script setup lang="ts">
import { ElMessage } from "element-plus";
import { computed, reactive, ref, watch } from "vue";
import type {
  AiConfigView,
  AiImportBatchDetail,
  EnvMeta,
} from "../../../shared/types";
import { createSingleAiImport } from "../api/ai-imports";
import { getAiConfig } from "../api/config";
import { getErrorMessage } from "../utils/error";

const props = defineProps<{
  modelValue: boolean;
  projectKey: string;
  envs: EnvMeta[];
  defaultEnvKey: string;
  hasAuth: boolean;
}>();

const emit = defineEmits<{
  (event: "update:modelValue", value: boolean): void;
  (event: "created", detail: AiImportBatchDetail): void;
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit("update:modelValue", value),
});

const aiConfig = ref<AiConfigView | null>(null);
const loadingModels = ref(false);
const submitting = ref(false);
const extraOpen = ref<string[]>([]);

const form = reactive({
  name: "",
  entry: "/",
  stepsText: "",
  expected: "",
  envKey: "",
  modelId: "",
  headed: false,
  externalId: "",
  module: "",
  precondition: "",
  testData: "",
  note: "",
});

const availableModels = computed(() =>
  (aiConfig.value?.models ?? []).filter((item) => item.hasApiKey),
);

const canSubmit = computed(
  () =>
    !submitting.value &&
    Boolean(
      form.name.trim() &&
        form.entry.trim() &&
        form.stepsText.trim() &&
        form.expected.trim() &&
        availableModels.value.length > 0,
    ),
);

/**
 * 打开弹窗时同步当前项目环境并刷新可用 AI 模型列表。
 */
watch(
  () => props.modelValue,
  async (open) => {
    if (!open) {
      return;
    }

    form.envKey = props.defaultEnvKey || props.envs[0]?.key || "";
    await loadAiModels();
  },
);

async function loadAiModels() {
  loadingModels.value = true;
  try {
    const config = await getAiConfig();
    aiConfig.value = config;
    const validIds = new Set(
      config.models.filter((item) => item.hasApiKey).map((item) => item.id),
    );
    if (!form.modelId || !validIds.has(form.modelId)) {
      form.modelId =
        (config.defaultModelId && validIds.has(config.defaultModelId)
          ? config.defaultModelId
          : config.models.find((item) => item.hasApiKey)?.id) ?? "";
    }
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  } finally {
    loadingModels.value = false;
  }
}

function resetForm() {
  form.name = "";
  form.entry = "/";
  form.stepsText = "";
  form.expected = "";
  form.headed = false;
  form.externalId = "";
  form.module = "";
  form.precondition = "";
  form.testData = "";
  form.note = "";
  extraOpen.value = [];
}

async function submit() {
  if (!form.name.trim()) {
    ElMessage.warning("请填写用例名称");
    return;
  }
  if (!form.entry.trim()) {
    ElMessage.warning("请填写入口页面");
    return;
  }
  if (!form.stepsText.trim()) {
    ElMessage.warning("请填写测试步骤");
    return;
  }
  if (!form.expected.trim()) {
    ElMessage.warning("请填写预期结果");
    return;
  }
  if (availableModels.value.length === 0) {
    ElMessage.warning("请先在页面右上角「模型配置」中添加并配置好 AI 模型");
    return;
  }

  submitting.value = true;
  try {
    const detail = await createSingleAiImport(props.projectKey, {
      name: form.name.trim(),
      entry: form.entry.trim(),
      stepsText: form.stepsText.trim(),
      expected: form.expected.trim(),
      envKey: form.envKey || undefined,
      modelId: form.modelId || undefined,
      mode: form.headed ? "headed" : "headless",
      externalId: form.externalId.trim() || undefined,
      module: form.module.trim() || undefined,
      precondition: form.precondition.trim() || undefined,
      testData: form.testData.trim() || undefined,
      note: form.note.trim() || undefined,
    });
    ElMessage.success("已提交 AI 生成任务，正在跳转到实时诊断页");
    resetForm();
    visible.value = false;
    emit("created", detail);
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    title="AI 自然语言生成测试用例"
    width="680px"
    :close-on-click-modal="false"
  >
    <div class="dialog-body">
      <el-alert
        v-if="!loadingModels && availableModels.length === 0"
        type="warning"
        :closable="false"
        show-icon
        title="尚未配置可用 AI 模型，请先点击页面右上角「模型配置」补充模型与 API Key。"
      />
      <el-alert
        v-else-if="!hasAuth"
        type="info"
        :closable="false"
        show-icon
        title="当前环境尚未保存登录态；若目标页面需要登录，建议先在上方点击「手工登录」保存登录态后再生成。"
      />

      <el-form label-width="88px" class="generate-form">
        <div class="two-col">
          <el-form-item label="用例名称" required>
            <el-input
              v-model="form.name"
              placeholder="例如：按车间筛选排班规则并重置"
            />
          </el-form-item>
          <el-form-item label="入口页面" required>
            <el-input
              v-model="form.entry"
              placeholder="例如：/web/IMBP19 或完整 URL"
            />
          </el-form-item>
        </div>

        <el-form-item label="测试步骤" required>
          <el-input
            v-model="form.stepsText"
            type="textarea"
            :rows="4"
            placeholder="用测试人员日常语言描述操作步骤，例如：&#10;1. 在查询区打开「车间」选择弹窗，选择「选矿车间」&#10;2. 点击「查询」查看筛选结果&#10;3. 点击「重置」后再次点击「查询」"
          />
        </el-form-item>

        <el-form-item label="预期结果" required>
          <el-input
            v-model="form.expected"
            type="textarea"
            :rows="3"
            placeholder="写清需要校验的页面表现或提示文案，例如：&#10;1. 按车间筛选后列表仅显示「选矿车间」记录&#10;2. 重置并重新查询后车间条件清空，恢复全部车间记录"
          />
        </el-form-item>

        <div class="two-col">
          <el-form-item label="运行环境">
            <el-select v-model="form.envKey" class="full-width">
              <el-option
                v-for="env in envs"
                :key="env.key"
                :label="`${env.name}（${env.key}）`"
                :value="env.key"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="执行模型">
            <el-select
              v-model="form.modelId"
              class="full-width"
              :loading="loadingModels"
              placeholder="请先配置模型"
            >
              <el-option
                v-for="item in availableModels"
                :key="item.id"
                :label="`${item.name}（${item.model}）`"
                :value="item.id"
              />
            </el-select>
          </el-form-item>
        </div>

        <el-form-item label="运行模式">
          <el-checkbox v-model="form.headed">
            使用有头浏览器（显示浏览器窗口，便于现场观察 AI 操作）
          </el-checkbox>
        </el-form-item>

        <el-collapse v-model="extraOpen" class="extra-collapse">
          <el-collapse-item name="extra" title="补充信息（选填：模块、编号、前置条件、测试数据）">
            <div class="two-col">
              <el-form-item label="所属模块">
                <el-input v-model="form.module" placeholder="例如：排班管理" />
              </el-form-item>
              <el-form-item label="用例编号">
                <el-input
                  v-model="form.externalId"
                  placeholder="留空自动生成，如 AI-2026..."
                />
              </el-form-item>
            </div>
            <el-form-item label="前置条件">
              <el-input
                v-model="form.precondition"
                placeholder="例如：系统中已存在选矿车间的初始状态记录"
              />
            </el-form-item>
            <el-form-item label="测试数据">
              <el-input
                v-model="form.testData"
                type="textarea"
                :rows="2"
                placeholder="例如：车间=选矿车间；如需新增记录建议让 AI 自动生成不重复编号"
              />
            </el-form-item>
            <el-form-item label="备注">
              <el-input
                v-model="form.note"
                placeholder="其他需要提醒 AI 注意的业务约束"
              />
            </el-form-item>
          </el-collapse-item>
        </el-collapse>
      </el-form>
    </div>

    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button
        type="primary"
        :loading="submitting"
        :disabled="!canSubmit"
        @click="submit"
      >
        开始 AI 生成
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.dialog-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.generate-form {
  margin-top: 2px;
}

.two-col {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 14px;
}

.full-width {
  width: 100%;
}

.extra-collapse {
  border-radius: 8px;
  overflow: hidden;
}

.extra-collapse :deep(.el-collapse-item__header) {
  font-size: 13px;
  color: var(--el-text-color-regular);
  padding: 0 12px;
  background: var(--el-fill-color-light);
}

.extra-collapse :deep(.el-collapse-item__content) {
  padding: 14px 12px 2px;
}
</style>
