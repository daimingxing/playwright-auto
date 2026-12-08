import { ref } from 'vue';

export const aiConfigDialogOpen = ref(false);
export const aiConfigVersion = ref(0);

/**
 * 在任意页面打开顶部 AI 模型配置弹窗。
 */
export function openAiConfigDialog() {
  aiConfigDialogOpen.value = true;
}

/**
 * 模型配置保存成功后递增版本号，通知依赖模型列表的页面自动刷新。
 */
export function notifyAiConfigSaved() {
  aiConfigVersion.value += 1;
}
