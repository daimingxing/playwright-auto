import { shallowRef } from 'vue';
import PrecisionStamp from './precision/Stamp.vue';
import InkStamp from './ink/Stamp.vue';
import './precision/theme.css';
import './ink/theme.css';

export const themes = [
  {
    id: 'precision',
    name: '智造',
    logo: new URL('./precision/mark.svg', import.meta.url).href,
    banner: new URL('./precision/workspace.svg', import.meta.url).href,
    stamp: PrecisionStamp
  },
  {
    id: 'ink',
    name: '山墨',
    logo: new URL('./ink/mark.svg', import.meta.url).href,
    banner: new URL('./ink/workspace.svg', import.meta.url).href,
    stamp: InkStamp
  }
] as const;

type ThemeId = typeof themes[number]['id'];
const storageKey = 'playwright-auto.theme';
export const activeTheme = shallowRef<typeof themes[number]>(themes[0]);

function applyTheme(id: string | null) {
  const theme = themes.find(item => item.id === id) ?? themes[0];
  activeTheme.value = theme;
  // 弹窗和下拉菜单可能挂在 body 下，主题需要覆盖整个文档。
  document.documentElement.dataset.theme = theme.id;
  const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (favicon) favicon.href = theme.logo;
}

export function initTheme() {
  let saved = null;
  try {
    saved = localStorage.getItem(storageKey);
  } catch {
    // 浏览器禁用本地存储时仍可在当前页面切换。
  }
  applyTheme(saved);
  window.addEventListener('storage', event => {
    if (event.key === storageKey) applyTheme(event.newValue);
  });
}

export function selectTheme(id: ThemeId) {
  applyTheme(id);
  try {
    localStorage.setItem(storageKey, id);
  } catch {
    // 存储不可用时保留本次选择。
  }
}
