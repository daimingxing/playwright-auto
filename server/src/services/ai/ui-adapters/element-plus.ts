import type { UiFrameworkAdapter } from './types';

export const elementPlusAdapter: UiFrameworkAdapter = {
  id: 'element-plus',
  label: 'Element Plus / Element UI',
  matchSignals(signals) {
    // 仅当页面实际渲染了 Element 控件时才命中，避免仅全局引入样式变量导致误判
    return signals.elementWidgetCount > 0;
  },
  promptSection: `### 自动识别框架指引：Element Plus / Element UI

检测到当前页面基于 Element Plus / Element UI 构建，编写 \`case.spec.ts\` 时请遵循以下约定：
- **下拉弹层挂载在 body**：\`el-select\` 展开后的选项在独立的 \`.el-select-dropdown\` / \`.el-popper\` 浮层中，点击下拉触发器后应在可见弹层内定位 \`.el-select-dropdown__item\`。
- **弹窗关闭断言**：\`el-dialog\` / \`el-drawer\` 关闭后可能保留隐藏 DOM，优先使用 \`toBeHidden()\` 断言关闭。
- **全局提示（ElMessage）**：操作结果提示通常渲染在 \`.el-message\` 中且会自动消失，断言时及时等待其可见。`,
  dropdownOptionSelectors: [
    '.el-select-dropdown:visible .el-select-dropdown__item',
    '.el-popper:visible .el-select-dropdown__item'
  ]
};
