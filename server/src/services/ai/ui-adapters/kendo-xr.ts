import type { UiFrameworkAdapter } from './types';

export const kendoXrAdapter: UiFrameworkAdapter = {
  id: 'kendo-xr',
  label: '@xr/ui + Kendo UI',
  matchSignals(signals) {
    return (
      signals.hasXrGlobal ||
      signals.hasKendoGlobal ||
      signals.kendoWidgetCount > 0 ||
      signals.xrRegionCount > 0
    );
  },
  promptSection: `### 自动识别框架指引：@xr/ui + Kendo UI

检测到当前页面基于 \`@xr/ui\` / Kendo UI 构建，编写探索操作与 \`case.spec.ts\` 时请遵循以下约定：
- **页面初始化等待**：导航后使用 \`waitUntil: 'networkidle'\`，点击按钮前先等待主表格行（\`.k-grid-content tbody tr\`）或关键按钮可见。
- **EFWindow 弹窗关闭断言**：关闭弹窗时框架仅隐藏 DOM（\`display: none\`）而不移除节点，断言弹窗关闭必须使用 \`toBeHidden()\`，禁止使用 \`toHaveCount(0)\`。
- **EFGrid 锁定列结构**：表格行复选框位于 \`.k-grid-content-locked tbody tr\`，业务数据列位于 \`.k-grid-content tbody tr\`，两者按 0 起始行下标一一对应；勾选某行时需先在数据列找到目标行下标，再到锁定列点击对应行的 \`input[type="checkbox"]\`。
- **EFSelect 下拉框**：原生 \`<select>/<option>\` 隐藏在 \`.k-dropdown\` 内部，探索时优先直接使用 \`browser_select\`；脚本中先点击可见的 \`[role="combobox"]\` / \`.k-dropdown\`（建议按 \`[role="combobox"]:has(input[name="..."])\` 精确定位），再从可见的 \`.k-animation-container:visible li\` 中点击目标选项。
- **日期控件（EFDatePicker）**：优先直接向可见日期 \`input\` 填入 \`YYYY-MM-DD\` 格式字符串并触发 \`Tab\` / 失焦。
- **弹窗/树选择控件（MSPopupInput / MSTreeInput / EFPopupInput）**：右侧带 \`popup-trigger\` 提示的按钮（通常对应 \`.k-select\` 或搜索/树图标）才是打开选择弹窗的入口，请直接点击该 \`popup-trigger\` 元素，不要点击只读输入框或旁边的「清除」叉号；弹窗打开后先等待数据项就绪（如树节点 \`.k-treeview .k-item\`、弹窗表格行可见或 \`.k-loading-mask\` 消失），再使用过滤输入或展开点击目标节点。`,
  dropdownOptionSelectors: [
    '.k-animation-container:visible li[role="option"]',
    '.k-animation-container:visible .k-list .k-item'
  ],
  snapshotCandidateSelectors: [
    '.k-select .rocIcon',
    '[data-for^="popup_"]',
    '.k-treeview .k-in',
    '.k-treeview .k-icon'
  ]
};
