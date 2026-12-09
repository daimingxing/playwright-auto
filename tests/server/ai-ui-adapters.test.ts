import { describe, expect, it } from 'vitest';
import { buildAiTestSystemPrompt } from '../../server/src/prompts/ai-test-agent';
import {
  detectPageUiAdapters,
  kendoXrAdapter,
  matchUiAdapters,
  toDetectedUiFrameworks,
  type DomUiSignals
} from '../../server/src/services/ai/ui-adapters';

function createEmptySignals(overrides: Partial<DomUiSignals> = {}): DomUiSignals {
  return {
    hasKendoGlobal: false,
    hasXrGlobal: false,
    kendoWidgetCount: 0,
    xrRegionCount: 0,
    elementWidgetCount: 0,
    hasElementPlusCssVar: false,
    antdWidgetCount: 0,
    ...overrides
  };
}

describe('UI 框架自动识别与适配包', () => {
  it('可准确识别 @xr/ui + Kendo UI、Element Plus 与 Ant Design，并支持多框架叠加', () => {
    const kendoMatched = matchUiAdapters(createEmptySignals({ hasXrGlobal: true, kendoWidgetCount: 5 }));
    expect(toDetectedUiFrameworks(kendoMatched)).toEqual([
      { id: 'kendo-xr', label: '@xr/ui + Kendo UI' }
    ]);

    const elMatched = matchUiAdapters(createEmptySignals({ elementWidgetCount: 3 }));
    expect(toDetectedUiFrameworks(elMatched)).toEqual([
      { id: 'element-plus', label: 'Element Plus / Element UI' }
    ]);

    const mixedMatched = matchUiAdapters(
      createEmptySignals({ hasKendoGlobal: true, antdWidgetCount: 2 })
    );
    expect(mixedMatched.map((item) => item.id)).toEqual(['kendo-xr', 'antd']);

    const genericMatched = matchUiAdapters(createEmptySignals());
    expect(genericMatched).toEqual([]);
  });

  it('三层系统提示词按通用规范 -> 自动识别框架指引 -> 项目级业务指引拼装，且通用层不再写死 Kendo 规则', () => {
    const basePrompt = buildAiTestSystemPrompt();
    expect(basePrompt).not.toContain('.k-grid-content-locked');

    const layeredPrompt = buildAiTestSystemPrompt('业务规则：工单页即 BETE03', [
      kendoXrAdapter.promptSection
    ]);
    const uiIndex = layeredPrompt.indexOf('自动识别的 UI 框架适配指引');
    const projectIndex = layeredPrompt.indexOf('项目级补充指引');
    expect(uiIndex).toBeGreaterThan(0);
    expect(projectIndex).toBeGreaterThan(uiIndex);
    expect(layeredPrompt).toContain('.k-grid-content-locked');
    expect(layeredPrompt).toContain('业务规则：工单页即 BETE03');
  });

  it('页面探测异常时安全降级为空列表而不中断执行', async () => {
    const brokenPage = {
      evaluate: async () => {
        throw new Error('Execution context was destroyed');
      }
    } as any;

    expect(await detectPageUiAdapters(brokenPage)).toEqual([]);
  });

  it('kendo-xr 适配包提供弹窗/树选择触发图标与组织树节点的补充快照选择器', () => {
    expect(kendoXrAdapter.snapshotCandidateSelectors).toEqual(
      expect.arrayContaining(['.k-select .rocIcon', '[data-for^="popup_"]', '.k-treeview .k-in'])
    );
    expect(kendoXrAdapter.promptSection).toContain('popup-trigger');
  });
});
