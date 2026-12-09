import type { DetectedUiFramework } from '../../../../../shared/types';

/**
 * 浏览器端采集的轻量 DOM 与全局特征信号，用于判定页面使用的 UI 组件库。
 */
export interface DomUiSignals {
  hasKendoGlobal: boolean;
  hasXrGlobal: boolean;
  kendoWidgetCount: number;
  xrRegionCount: number;
  elementWidgetCount: number;
  hasElementPlusCssVar: boolean;
  antdWidgetCount: number;
}

/**
 * 单个 UI 框架的适配包定义：包含指纹匹配、专属提示词与控件特殊处理配置。
 */
export interface UiFrameworkAdapter {
  id: string;
  label: string;
  /** 仅依赖纯 DOM 信号对象，便于无浏览器单测与多框架叠加识别 */
  matchSignals: (signals: DomUiSignals) => boolean;
  /** 命中后动态注入到 Agent 系统提示词的框架专属指引 */
  promptSection: string;
  /** 下拉选项弹层优先匹配选择器（供 browser_select 等工具按框架优先处理） */
  dropdownOptionSelectors?: string[];
  /** 页面快照补充采集的交互元素选择器（用于捕获框架私有的非标准按钮/树节点图标） */
  snapshotCandidateSelectors?: string[];
}

export function toDetectedUiFramework(adapter: UiFrameworkAdapter): DetectedUiFramework {
  return {
    id: adapter.id,
    label: adapter.label
  };
}
