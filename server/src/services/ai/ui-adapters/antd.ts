import type { UiFrameworkAdapter } from './types';

export const antdAdapter: UiFrameworkAdapter = {
  id: 'antd',
  label: 'Ant Design',
  matchSignals(signals) {
    return signals.antdWidgetCount > 0;
  },
  promptSection: `### 自动识别框架指引：Ant Design

检测到当前页面基于 Ant Design 构建，编写 \`case.spec.ts\` 时请遵循以下约定：
- **下拉弹层挂载在 Portal**：\`ant-select\` 展开后的选项位于 \`.ant-select-dropdown\` 浮层内，需在可见浮层中点击 \`.ant-select-item-option\`。
- **弹窗与抽屉**：\`ant-modal\` / \`ant-drawer\` 存在遮罩动画，关闭断言优先使用 \`toBeHidden()\`。
- **全局提示**：结果提示通常位于 \`.ant-message\` 或 \`.ant-notification\` 中。`,
  dropdownOptionSelectors: ['.ant-select-dropdown:visible .ant-select-item-option']
};
