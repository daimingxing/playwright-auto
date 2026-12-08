import type { Page } from '@playwright/test';
import type { DetectedUiFramework } from '../../../../../shared/types';
import { antdAdapter } from './antd';
import { elementPlusAdapter } from './element-plus';
import { kendoXrAdapter } from './kendo-xr';
import { toDetectedUiFramework, type DomUiSignals, type UiFrameworkAdapter } from './types';

export type { DomUiSignals, UiFrameworkAdapter } from './types';
export { antdAdapter, elementPlusAdapter, kendoXrAdapter };

/**
 * 内置 UI 框架适配包注册表；后续扩展新框架只需新增适配模块并注册于此。
 */
export const BUILTIN_UI_ADAPTERS: UiFrameworkAdapter[] = [
  kendoXrAdapter,
  elementPlusAdapter,
  antdAdapter
];

const COLLECT_DOM_UI_SIGNALS_SCRIPT = `
  const rootStyle = window.getComputedStyle ? window.getComputedStyle(document.documentElement) : null;
  const elPrimaryVar = rootStyle ? String(rootStyle.getPropertyValue('--el-color-primary') || '').trim() : '';
  return {
    hasKendoGlobal: typeof window.kendo !== 'undefined',
    hasXrGlobal: typeof window.XR !== 'undefined',
    kendoWidgetCount: document.querySelectorAll('.k-grid, .k-dropdown, .k-window, .k-widget, [data-role]').length,
    xrRegionCount: document.querySelectorAll('.i-region, .ef-region').length,
    elementWidgetCount: document.querySelectorAll('.el-table, .el-select, .el-dialog, .el-form-item, .el-button').length,
    hasElementPlusCssVar: Boolean(elPrimaryVar),
    antdWidgetCount: document.querySelectorAll('.ant-table, .ant-select, .ant-modal, .ant-form-item, .ant-btn').length
  };
`;

/**
 * 根据采集到的 DOM 指纹匹配所有命中的 UI 框架适配包（支持单页多框架叠加）。
 */
export function matchUiAdapters(
  signals: DomUiSignals,
  adapters: UiFrameworkAdapter[] = BUILTIN_UI_ADAPTERS
): UiFrameworkAdapter[] {
  return adapters.filter((adapter) => adapter.matchSignals(signals));
}

/**
 * 在真实浏览器页面中执行轻量 DOM 指纹探测，返回命中的 UI 框架适配包列表。
 */
export async function detectPageUiAdapters(
  page: Page,
  adapters: UiFrameworkAdapter[] = BUILTIN_UI_ADAPTERS
): Promise<UiFrameworkAdapter[]> {
  try {
    const signals = await page.evaluate((script) => {
      const fn = new Function(script);
      return fn();
    }, COLLECT_DOM_UI_SIGNALS_SCRIPT);
    return matchUiAdapters(signals as DomUiSignals, adapters);
  } catch {
    return [];
  }
}

/**
 * 将适配包列表转换为可持久化、可展示的轻量框架标识列表。
 */
export function toDetectedUiFrameworks(adapters: UiFrameworkAdapter[]): DetectedUiFramework[] {
  return adapters.map(toDetectedUiFramework);
}
