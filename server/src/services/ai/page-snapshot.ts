import type { Locator, Page } from '@playwright/test';

export const AI_REF_ATTRIBUTE = 'data-pw-ai-ref';

export interface SnapshotElementInfo {
  ref: string;
  tag: string;
  role: string;
  text: string;
  label?: string;
  placeholder?: string;
  name?: string;
  value?: string;
  checked?: boolean;
  disabled?: boolean;
  scope?: string;
  hint?: string;
}

export interface PageSnapshotResult {
  url: string;
  title: string;
  elements: SnapshotElementInfo[];
  dialogs: string[];
  notifications: string[];
  tables: string[];
  text: string;
  truncated: boolean;
}

export interface CaptureSnapshotOptions {
  filter?: string;
  maxNodes?: number;
  maxChars?: number;
  /** 由当前命中的 UI 框架适配包补充的交互元素选择器 */
  extraCandidateSelectors?: string[];
}

const DEFAULT_MAX_NODES = 220;
const DEFAULT_MAX_CHARS = 14000;

/**
 * 规范化工具入参中的元素编号（兼容 "e12"、"[e12]"、"E12"）。
 */
export function normalizeElementRef(rawRef: string): string {
  const cleaned = rawRef.trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (!/^e\d+$/.test(cleaned)) {
    throw new Error(`无效的元素编号：${rawRef}（应为类似 e12 的格式）`);
  }
  return cleaned;
}

/**
 * 根据元素 ref 获取对应的 Playwright Locator，并在不存在时抛出清晰重拍提示。
 */
export async function resolveRefLocator(page: Page, rawRef: string): Promise<{ ref: string; locator: Locator }> {
  const ref = normalizeElementRef(rawRef);
  const locator = page.locator(`[${AI_REF_ATTRIBUTE}="${ref}"]`).first();
  const count = await locator.count();

  if (count === 0) {
    throw new Error(`元素 [${ref}] 已不存在或页面已刷新，请重新调用 browser_snapshot 获取最新元素编号`);
  }

  return { ref, locator };
}

/**
 * 针对已定位的真实 DOM 元素，按稳定性优先级生成并经 count === 1 验证的 Playwright 脚本定位器表达式。
 * 返回可直接写入 case.spec.ts 的表达式（例如 page.locator('#ADD_ORDER')）。
 */
export async function suggestVerifiedLocator(page: Page, targetLocator: Locator): Promise<string | null> {
  try {
    const candidates = await targetLocator.evaluate(
      new Function(
        'el',
        `
        if (!(el instanceof Element)) return [];

        function isStableId(id) {
          if (!id || id.length > 64) return false;
          if (/\\s/.test(id)) return false;
          if (/^\\d+$/.test(id)) return false;
          if (/^(el-id-|kendo_|uid-|guid-|__)/i.test(id)) return false;
          if (/[0-9a-f]{8}-[0-9a-f]{4}-/i.test(id)) return false;
          return /^[a-zA-Z_][a-zA-Z0-9_:-]*$/.test(id);
        }

        function escAttr(val) {
          return String(val).replace(/\\\\/g, '\\\\\\\\').replace(/"/g, '\\\\"');
        }

        function compactText(val, limit) {
          return String(val || '').replace(/\\s+/g, ' ').trim().slice(0, limit || 50);
        }

        function isVisible(node) {
          if (!(node instanceof HTMLElement || node instanceof SVGElement)) return false;
          const style = window.getComputedStyle(node);
          if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
          const rect = node.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        }

        const list = [];
        const seen = new Set();
        function add(sel, nth) {
          if (!sel) return;
          const key = sel + '::' + (nth === undefined ? '' : nth);
          if (seen.has(key)) return;
          seen.add(key);
          list.push(nth === undefined ? { selector: sel } : { selector: sel, nth });
        }

        const tag = el.tagName.toLowerCase();
        const role = el.getAttribute('role') || '';
        const testId = el.getAttribute('data-testid');
        const id = el.getAttribute('id');
        const name = el.getAttribute('name');
        const placeholder = el.getAttribute('placeholder');
        const ariaLabel = el.getAttribute('aria-label');
        const text = tag !== 'input' && tag !== 'textarea' && tag !== 'select' ? compactText(el.textContent, 40) : '';

        // 查找最近的稳定容器（弹窗/表单区域）
        let scopePrefix = '';
        let ancestor = el.parentElement;
        while (ancestor && ancestor !== document.body) {
          const aid = ancestor.getAttribute('id');
          if (isStableId(aid) && isVisible(ancestor)) {
            scopePrefix = '#' + aid + ' ';
            break;
          }
          ancestor = ancestor.parentElement;
        }

        // 1. data-testid / 稳定 id
        if (testId) add('[data-testid="' + escAttr(testId) + '"]');
        if (isStableId(id)) add('#' + id);

        // 2. 表单控件 name / placeholder
        if (name) {
          if (scopePrefix) add(scopePrefix + tag + '[name="' + escAttr(name) + '"]');
          add(tag + '[name="' + escAttr(name) + '"]');
        }

        // 3. 复合控件内部包含带 name 或稳定 id 的原生控件（如 Kendo EFSelect / EFDatePicker / MSPopupInput）
        const innerNamed = el.querySelector('select[name], input[name], textarea[name]');
        if (innerNamed) {
          const innerTag = innerNamed.tagName.toLowerCase();
          const innerName = innerNamed.getAttribute('name');
          if (innerName) {
            const baseClass = el.classList.contains('k-dropdown')
              ? '.k-dropdown'
              : role
                ? '[role="' + escAttr(role) + '"]'
                : tag;
            const innerExpr = ':has(' + innerTag + '[name="' + escAttr(innerName) + '"])';
            if (scopePrefix) add(scopePrefix + baseClass + innerExpr);
            add(baseClass + innerExpr);
          }
        }

        // 若元素是紧邻带 name/id 输入框的触发按钮（如弹窗搜索图标、下拉箭头）
        const fieldWrapper = el.closest('.k-picker-wrap, .k-dropdown-wrap, .input-group, .ef-popup-input, .col-xs-8, .col-md-8, .form-group, .ef-form-item, .el-form-item');
        if (fieldWrapper && !innerNamed) {
          const siblingInput = fieldWrapper.querySelector('input[name], select[name], input[id]');
          if (siblingInput && siblingInput !== el) {
            const sName = siblingInput.getAttribute('name');
            const sId = siblingInput.getAttribute('id');
            const targetHint = el.classList.contains('k-select')
              ? '.k-select'
              : el.classList.contains('k-i-search')
                ? '.k-i-search'
                : role
                  ? '[role="' + escAttr(role) + '"]'
                  : tag;
            if (sName) {
              const parentCls = fieldWrapper.classList.contains('k-dropdown-wrap')
                ? '.k-dropdown-wrap'
                : fieldWrapper.classList.contains('k-picker-wrap')
                  ? '.k-picker-wrap'
                  : '';
              if (parentCls) {
                if (scopePrefix) add(scopePrefix + parentCls + ':has([name="' + escAttr(sName) + '"]) ' + targetHint);
                add(parentCls + ':has([name="' + escAttr(sName) + '"]) ' + targetHint);
              }
            } else if (isStableId(sId)) {
              add('#' + sId + ' ~ ' + targetHint);
            }
          }
        }

        if (placeholder) {
          if (scopePrefix) add(scopePrefix + tag + '[placeholder="' + escAttr(placeholder) + '"]');
          add(tag + '[placeholder="' + escAttr(placeholder) + '"]');
        }

        if (ariaLabel) {
          if (scopePrefix) add(scopePrefix + tag + '[aria-label="' + escAttr(ariaLabel) + '"]');
          add(tag + '[aria-label="' + escAttr(ariaLabel) + '"]');
        }

        // 4. 按钮 / Tab / 链接精确文本
        if (text && text.length <= 24) {
          if (tag === 'button' || role === 'button') {
            const btnBase = tag === 'button' ? 'button' : '[role="button"]';
            if (scopePrefix) add(scopePrefix + btnBase + ':has-text("' + escAttr(text) + '")');
            add(btnBase + ':has-text("' + escAttr(text) + '")');
          } else if (role === 'tab') {
            if (scopePrefix) add(scopePrefix + '[role="tab"]:has-text("' + escAttr(text) + '")');
            add('[role="tab"]:has-text("' + escAttr(text) + '")');
          } else if (role === 'option' || (el.classList.contains('k-item') && el.closest('.k-list-container'))) {
            add('.k-animation-container:visible .k-item:has-text("' + escAttr(text) + '")');
            add('[role="option"]:has-text("' + escAttr(text) + '")');
          } else if (tag === 'a') {
            if (scopePrefix) add(scopePrefix + 'a:has-text("' + escAttr(text) + '")');
            add('a:has-text("' + escAttr(text) + '")');
          }
        }

        // 5. 表格左侧锁定列复选框
        if (tag === 'input' && el.getAttribute('type') === 'checkbox' && el.closest('.k-grid-content-locked tbody')) {
          const allBoxes = Array.from(document.querySelectorAll('.k-grid-content-locked tbody input[type="checkbox"]')).filter(isVisible);
          const idx = allBoxes.indexOf(el);
          if (allBoxes.length === 1) {
            add('.k-grid-content-locked tbody input[type="checkbox"]');
          } else if (idx >= 0) {
            add('.k-grid-content-locked tbody input[type="checkbox"]', idx);
          }
        }

        // 6. 兜底：在最近稳定容器内按同类可见控件下标定位
        if (scopePrefix) {
          const base = el.classList.contains('k-dropdown')
            ? '.k-dropdown'
            : role
              ? '[role="' + escAttr(role) + '"]'
              : tag === 'input' && el.getAttribute('type')
                ? 'input[type="' + escAttr(el.getAttribute('type')) + '"]'
                : tag;
          const scopedSelector = scopePrefix + base;
          const scopeNode = document.querySelector(scopePrefix.trim());
          if (scopeNode) {
            const matches = Array.from(scopeNode.querySelectorAll(base)).filter(isVisible);
            const idx = matches.indexOf(el);
            if (matches.length === 1) {
              add(scopedSelector);
            } else if (idx >= 0) {
              add(scopedSelector + ':visible', idx);
            }
          }
        }

        return list;
        `
      ) as (el: Element) => Array<{ selector: string; nth?: number }>
    );

    const targetHandle = await targetLocator.elementHandle({ timeout: 2000 }).catch(() => null);
    if (!targetHandle) {
      return null;
    }

    try {
      for (const candidate of candidates) {
        const loc = page.locator(candidate.selector);
        const count = await loc.count().catch(() => 0);

        if (candidate.nth === undefined) {
          if (count !== 1) continue;
          const matchedHandle = await loc.first().elementHandle({ timeout: 1000 }).catch(() => null);
          if (!matchedHandle) continue;
          const isSame = await page
            .evaluate(([a, b]) => a === b, [targetHandle, matchedHandle] as const)
            .catch(() => false);
          await matchedHandle.dispose().catch(() => {});
          if (isSame) {
            return `page.locator('${escapeSingleQuote(candidate.selector)}')`;
          }
        } else if (count > candidate.nth) {
          const nthLoc = loc.nth(candidate.nth);
          const matchedHandle = await nthLoc.elementHandle({ timeout: 1000 }).catch(() => null);
          if (!matchedHandle) continue;
          const isSame = await page
            .evaluate(([a, b]) => a === b, [targetHandle, matchedHandle] as const)
            .catch(() => false);
          await matchedHandle.dispose().catch(() => {});
          if (isSame) {
            const suffix = candidate.nth === 0 ? '.first()' : `.nth(${candidate.nth})`;
            return `page.locator('${escapeSingleQuote(candidate.selector)}')${suffix}`;
          }
        }
      }
    } finally {
      await targetHandle.dispose().catch(() => {});
    }

    return null;
  } catch {
    return null;
  }
}

function escapeSingleQuote(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/**
 * 采集当前页面的精简交互元素快照、弹窗/提示摘要和表格行摘要，并给可见元素标注临时 ref。
 */
export async function capturePageSnapshot(
  page: Page,
  options: CaptureSnapshotOptions = {}
): Promise<PageSnapshotResult> {
  const maxNodes = Math.max(20, Math.min(options.maxNodes ?? DEFAULT_MAX_NODES, 400));
  const maxChars = Math.max(2000, Math.min(options.maxChars ?? DEFAULT_MAX_CHARS, 32000));
  const filter = options.filter?.trim().toLowerCase() ?? '';

  const [url, title] = [page.url(), await page.title().catch(() => '')];

  const raw = await page.evaluate(
    new Function(
      'args',
      `
      const { attrName, maxCount, filterText, extraSelectors } = args;
      document.querySelectorAll('[' + attrName + ']').forEach((el) => el.removeAttribute(attrName));

      function isVisible(el) {
        if (!(el instanceof HTMLElement || el instanceof SVGElement)) {
          return false;
        }
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
          return false;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          return false;
        }
        if (rect.bottom < -500 || rect.right < -500) {
          return false;
        }
        return true;
      }

      function compactText(value, limit) {
        if (!value) return '';
        return String(value).replace(/\\s+/g, ' ').trim().slice(0, limit || 80);
      }

      function findScope(el) {
        const dialog = el.closest('.k-window, [role="dialog"], .el-dialog, .ant-modal');
        if (dialog && isVisible(dialog)) {
          const titleEl = dialog.querySelector(
            '.k-window-title, .el-dialog__title, .ant-modal-title, h1, h2, h3, [role="heading"]'
          );
          const dialogTitle = compactText(titleEl && titleEl.textContent, 40);
          return dialogTitle ? '弹窗:' + dialogTitle : '弹窗';
        }

        const popup = el.closest('.k-animation-container, .k-list-container, .el-select-dropdown, [role="listbox"]');
        if (popup && isVisible(popup)) {
          return '下拉弹层';
        }

        const row = el.closest('tr');
        if (row && row.closest('tbody')) {
          const rowText = compactText(row.textContent, 60);
          if (rowText) {
            return '行:' + rowText;
          }
        }

        return '';
      }

      function findLabel(el) {
        const ariaLabel = compactText(el.getAttribute('aria-label'), 40);
        if (ariaLabel) return ariaLabel;

        const id = el.getAttribute('id');
        if (id) {
          const escapedId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id;
          const labelEl = document.querySelector('label[for="' + escapedId + '"]');
          const labelText = compactText(labelEl && labelEl.textContent, 40);
          if (labelText) return labelText;
        }

        const wrappingLabel = el.closest('label');
        if (wrappingLabel) {
          const text = compactText(wrappingLabel.textContent, 40);
          if (text) return text;
        }

        const formItem = el.closest('.form-group, .el-form-item, .ef-form-item, .i-form-item, .col-md-4, .col-md-6, .col-md-12, [class*="col-"]');
        if (formItem) {
          const labelCandidate = formItem.querySelector('label, .control-label, .el-form-item__label, .col-form-label, .col-xs-4');
          const labelText = compactText(labelCandidate && labelCandidate.textContent, 40);
          if (labelText && (!labelCandidate || !labelCandidate.contains(el))) {
            return labelText.replace(/^\\*+/, '').trim();
          }
        }

        return '';
      }

      function isPopupTriggerIcon(el) {
        const cls = typeof el.className === 'string' ? el.className : '';
        const action = el.getAttribute('data-action') || '';
        if (action === 'clear' || cls.includes('k-i-close') || cls.includes('rocClose')) {
          return false;
        }
        const dataFor = el.getAttribute('data-for') || '';
        if (
          dataFor.startsWith('popup_') ||
          cls.includes('rocTree') ||
          cls.includes('rocTable') ||
          cls.includes('k-i-search') ||
          cls.includes('i-btn-search') ||
          (cls.includes('rocIcon') && Boolean(el.closest('.k-select')))
        ) {
          return true;
        }
        // @xr/ui 的树/弹窗图标常通过 ::before 伪元素绘制（自身 height=0），需通过外层可见的 .k-select 容器暴露为 popup-trigger
        if (cls.includes('k-select')) {
          return Boolean(
            el.querySelector('[data-for^="popup_"], .rocTree, .rocTable, .k-i-search, .i-btn-search')
          );
        }
        return false;
      }

      function findHint(el) {
        const hints = [];
        const testId = el.getAttribute('data-testid');
        if (testId) hints.push('testid=' + testId);
        const id = el.getAttribute('id');
        if (id && id.length <= 40 && !/^[\\d_-]+$/.test(id)) hints.push('id=' + id);
        const cls = typeof el.className === 'string' ? el.className : '';
        if (cls.includes('k-dropdown') || cls.includes('k-combobox')) hints.push('k-dropdown');
        else if (cls.includes('k-datepicker') || el.closest('.k-datepicker')) hints.push('k-datepicker');
        else if (isPopupTriggerIcon(el) || cls.includes('popup')) hints.push('popup-trigger');
        else if (cls.includes('k-icon') && el.closest('.k-treeview')) hints.push('tree-toggle');
        else if (cls.includes('k-window-action')) hints.push('window-action');
        return hints.join(',');
      }

      const baseCandidateSelectors = [
        'button',
        'a[href]',
        'input:not([type="hidden"])',
        'textarea',
        'select',
        '[role="button"]',
        '[role="link"]',
        '[role="tab"]',
        '[role="textbox"]',
        '[role="combobox"]',
        '[role="option"]',
        '[role="checkbox"]',
        '[role="radio"]',
        '[role="menuitem"]',
        '.k-dropdown',
        '.k-multiselect',
        '.k-window-action',
        '.k-item',
        '.k-tabstrip-items .k-item',
        '.k-select',
        '.k-input-button',
        '.k-i-search',
        '.k-i-more-horizontal',
        '.fa-search',
        '.i-btn-search',
        '.el-select',
        '.el-tabs__item',
        '[data-testid]'
      ];
      const mergedSelectors = Array.from(
        new Set(baseCandidateSelectors.concat(Array.isArray(extraSelectors) ? extraSelectors : []))
      );
      const candidateSelector = mergedSelectors.join(',');

      function rankNode(node) {
        if (node.closest('.k-animation-container, .k-list-container, .el-select-dropdown, [role="listbox"]')) return 0;
        if (node.closest('.k-window, [role="dialog"], .el-dialog, .ant-modal')) return 1;
        return 2;
      }

      const rawCandidates = Array.from(document.querySelectorAll(candidateSelector));
      const prioritized = rawCandidates.sort((a, b) => rankNode(a) - rankNode(b));
      const seen = new Set();
      const elements = [];
      let truncated = false;
      let refCounter = 0;

      for (const el of prioritized) {
        if (seen.has(el)) continue;
        seen.add(el);
        if (!isVisible(el)) continue;
        if (el.tagName === 'SPAN' && el.closest('button, a') && !el.classList.contains('k-select')) {
          continue;
        }

        const tag = el.tagName.toLowerCase();
        const inputType = el instanceof HTMLInputElement ? el.type || 'text' : '';
        const roleAttr = el.getAttribute('role') || '';
        const role =
          roleAttr ||
          (tag === 'input'
            ? inputType
            : tag === 'a'
              ? 'link'
              : el.classList.contains('k-dropdown')
                ? 'combobox'
                : el.classList.contains('k-item') && el.closest('.k-list-container')
                  ? 'option'
                  : el.classList.contains('k-in') && el.closest('.k-treeview')
                    ? 'treeitem'
                    : isPopupTriggerIcon(el) || (el.classList.contains('k-icon') && Boolean(el.closest('.k-treeview')))
                      ? 'button'
                      : tag);

        const label = findLabel(el);
        const placeholder = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? compactText(el.placeholder, 40) : '';
        const name = el.getAttribute('name') || '';
        const titleAttr = compactText(el.getAttribute('title'), 40);

        let value = '';
        let checked = undefined;
        let disabled = false;

        if (el instanceof HTMLInputElement) {
          disabled = el.disabled;
          if (el.type === 'checkbox' || el.type === 'radio') {
            checked = el.checked;
          } else if (el.type !== 'password') {
            value = compactText(el.value, 60);
          } else if (el.value) {
            value = '***';
          }
        } else if (el instanceof HTMLTextAreaElement) {
          disabled = el.disabled;
          value = compactText(el.value, 60);
        } else if (el instanceof HTMLSelectElement) {
          disabled = el.disabled;
          value = compactText((el.selectedOptions[0] && el.selectedOptions[0].textContent) || el.value, 60);
        } else if (el instanceof HTMLButtonElement) {
          disabled = el.disabled;
        } else {
          disabled = el.getAttribute('aria-disabled') === 'true' || el.classList.contains('k-state-disabled');
        }

        let text = '';
        if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') {
          text = compactText(el.textContent, 60);
        }
        if (!text && titleAttr) {
          text = titleAttr;
        }

        const scope = findScope(el);
        const hint = findHint(el);
        const isNativeFormControl = tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'button';
        if (!isNativeFormControl && !text && !label && !hint && !roleAttr) {
          continue;
        }

        if (filterText) {
          const haystack = (tag + ' ' + role + ' ' + text + ' ' + label + ' ' + placeholder + ' ' + name + ' ' + value + ' ' + scope + ' ' + hint).toLowerCase();
          if (!haystack.includes(filterText)) {
            continue;
          }
        }

        if (elements.length >= maxCount) {
          truncated = true;
          break;
        }

        refCounter += 1;
        const ref = 'e' + refCounter;
        el.setAttribute(attrName, ref);

        const item = { ref, tag, role, text };
        if (label) item.label = label;
        if (placeholder) item.placeholder = placeholder;
        if (name) item.name = name;
        if (value) item.value = value;
        if (checked !== undefined) item.checked = checked;
        if (disabled) item.disabled = disabled;
        if (scope) item.scope = scope;
        if (hint) item.hint = hint;
        elements.push(item);
      }

      const dialogs = [];
      document.querySelectorAll('.k-window, [role="dialog"], .el-dialog, .ant-modal').forEach((dialog) => {
        if (!isVisible(dialog)) return;
        const titleEl = dialog.querySelector('.k-window-title, .el-dialog__title, .ant-modal-title, h1, h2, h3');
        const heading = compactText(titleEl && titleEl.textContent, 50) || '未命名弹窗';
        const body = compactText(dialog.textContent, 180);
        dialogs.push(heading + ' | ' + body);
      });

      const notifications = [];
      const seenNotices = new Set();
      document
        .querySelectorAll(
          '.k-notification-wrap, .k-notification, [role="alert"], [role="status"], .el-message, .el-notification, .alert, .i-status-text, [class*="status-bar"], [class*="feedback"], [class*="notice"]'
        )
        .forEach((node) => {
          if (!isVisible(node)) return;
          const msg = compactText(node.textContent, 140);
          if (msg && !seenNotices.has(msg)) {
            seenNotices.add(msg);
            notifications.push(msg);
          }
        });

      const tables = [];
      const tableEls = Array.from(document.querySelectorAll('.k-grid, table')).filter((el) => {
        if (!isVisible(el)) return false;
        if (el.tagName === 'TABLE' && el.closest('.k-grid')) return false;
        return true;
      });

      for (const tableRoot of tableEls.slice(0, 3)) {
        const headers = Array.from(tableRoot.querySelectorAll('thead th'))
          .filter((th) => isVisible(th))
          .map((th) => compactText(th.textContent, 24))
          .filter(Boolean);
        const lockedPane = tableRoot.querySelector('.k-grid-content-locked');
        const mainPane = tableRoot.querySelector('.k-grid-content');
        let bodyRows = Array.from(tableRoot.querySelectorAll('tbody tr')).filter((tr) => isVisible(tr));
        let lockedNote = '';
        if (lockedPane && mainPane && isVisible(lockedPane)) {
          bodyRows = Array.from(mainPane.querySelectorAll('tbody tr')).filter((tr) => isVisible(tr));
          lockedNote = '\\n  [注: 该表格含左侧锁定列，行复选框位于 .k-grid-content-locked tbody tr，数据列位于 .k-grid-content tbody tr，按行序号一一对应]';
        }
        const rowSummaries = bodyRows.slice(0, 15).map((tr, index) => {
          const cells = Array.from(tr.querySelectorAll('td'))
            .filter((td) => isVisible(td))
            .map((td) => compactText(td.textContent, 36))
            .filter(Boolean);
          return '  #' + (index + 1) + ': ' + cells.join(' | ');
        });

        const headerLine = headers.length ? '列: ' + headers.join(' | ') : '表格';
        const extra = bodyRows.length > 15 ? '\\n  ...（共 ' + bodyRows.length + ' 行，已截断）' : '';
        const bodyText = rowSummaries.length ? rowSummaries.join('\\n') : '  （无数据行）';
        tables.push(headerLine + '（当前显示 ' + bodyRows.length + ' 行）' + lockedNote + '\\n' + bodyText + extra);
      }

      return { elements, dialogs, notifications, tables, truncated };
      `
    ) as (args: { attrName: string; maxCount: number; filterText: string; extraSelectors: string[] }) => {
      elements: SnapshotElementInfo[];
      dialogs: string[];
      notifications: string[];
      tables: string[];
      truncated: boolean;
    },
    {
      attrName: AI_REF_ATTRIBUTE,
      maxCount: maxNodes,
      filterText: filter,
      extraSelectors: options.extraCandidateSelectors ?? []
    }
  );

  const lines: string[] = [
    `页面地址: ${url}`,
    `页面标题: ${title || '（无标题）'}`
  ];

  if (raw.notifications.length > 0) {
    lines.push('', '### 页面提示 / 状态消息');
    for (const notice of raw.notifications.slice(0, 8)) {
      lines.push(`- ${notice}`);
    }
  }

  if (raw.dialogs.length > 0) {
    lines.push('', '### 当前可见弹窗');
    for (const dialog of raw.dialogs.slice(0, 5)) {
      lines.push(`- ${dialog}`);
    }
  }

  if (raw.tables.length > 0) {
    lines.push('', '### 可见表格摘要');
    for (const table of raw.tables) {
      lines.push(table);
    }
  }

  lines.push('', `### 交互元素列表（共 ${raw.elements.length} 项${raw.truncated ? '，已达上限截断，可传 filter 关键词缩小范围' : ''}）`);

  let truncatedByChars = raw.truncated;
  for (const item of raw.elements) {
    const parts: string[] = [`[${item.ref}]`, item.role === item.tag ? item.tag : `${item.tag}(${item.role})`];
    if (item.text) parts.push(`"${item.text}"`);
    if (item.label && item.label !== item.text) parts.push(`label="${item.label}"`);
    if (item.placeholder) parts.push(`placeholder="${item.placeholder}"`);
    if (item.name) parts.push(`name="${item.name}"`);
    if (item.value !== undefined && item.value !== '') parts.push(`val="${item.value}"`);
    if (item.checked !== undefined) parts.push(`checked=${item.checked}`);
    if (item.disabled) parts.push('disabled');
    if (item.scope) parts.push(`[${item.scope}]`);
    if (item.hint) parts.push(`(${item.hint})`);

    const line = parts.join(' ');
    const nextLength = lines.join('\n').length + line.length + 1;
    if (nextLength > maxChars) {
      truncatedByChars = true;
      lines.push('...（快照文本已达长度上限，请使用 filter 关键词过滤）');
      break;
    }
    lines.push(line);
  }

  return {
    url,
    title,
    elements: raw.elements,
    dialogs: raw.dialogs,
    notifications: raw.notifications,
    tables: raw.tables,
    text: lines.join('\n'),
    truncated: truncatedByChars
  };
}
