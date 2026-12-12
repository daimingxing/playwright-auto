import { shallowRef } from 'vue';
import PrecisionStamp from './precision/Stamp.vue';
import InkStamp from './ink/Stamp.vue';
import ObsidianStamp from './obsidian/Stamp.vue';
import LunaStamp from './luna/Stamp.vue';
import GravityStamp from './gravity/Stamp.vue';
import StrataStamp from './strata/Stamp.vue';
import TerminalStamp from './terminal/Stamp.vue';
import './dark.css';
import './terminal/theme.css';
import './precision/theme.css';
import './ink/theme.css';
import './obsidian/theme.css';
import './luna/theme.css';
import './gravity/theme.css';
import './strata/theme.css';

export const themes = [
  {
    id: 'precision',
    plainEntry: true,
    name: '智造',
    dark: false,
    logo: new URL('./precision/mark.svg', import.meta.url).href,
    banner: new URL('./precision/workspace.webp', import.meta.url).href,
    stamp: PrecisionStamp
  },
  {
    id: 'ink',
    plainEntry: false,
    name: '山墨',
    dark: false,
    logo: new URL('./ink/mark.svg', import.meta.url).href,
    banner: new URL('./ink/workspace.svg', import.meta.url).href,
    stamp: InkStamp
  },
  {
    id: 'obsidian',
    plainEntry: false,
    name: '曜石',
    dark: true,
    logo: new URL('./obsidian/mark.svg', import.meta.url).href,
    banner: new URL('./obsidian/workspace.webp', import.meta.url).href,
    stamp: ObsidianStamp
  },
  {
    id: 'luna',
    plainEntry: true,
    name: '月境',
    dark: true,
    logo: new URL('./luna/mark.svg', import.meta.url).href,
    banner: new URL('./luna/workspace.png', import.meta.url).href,
    stamp: LunaStamp
  },
  {
    id: 'gravity',
    plainEntry: true,
    name: '引力',
    dark: true,
    logo: new URL('./gravity/mark.svg', import.meta.url).href,
    banner: new URL('./gravity/workspace.webp', import.meta.url).href,
    stamp: GravityStamp
  },
  {
    id: 'strata',
    plainEntry: false,
    name: '岩构',
    dark: false,
    logo: new URL('./strata/mark.svg', import.meta.url).href,
    banner: new URL('./strata/workspace.svg', import.meta.url).href,
    stamp: StrataStamp
  },
  {
    id: 'terminal',
    plainEntry: true,
    name: '绿屏',
    dark: true,
    logo: new URL('./terminal/mark.svg', import.meta.url).href,
    banner: new URL('./terminal/workspace.svg', import.meta.url).href,
    stamp: TerminalStamp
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
  document.documentElement.classList.toggle('dark', theme.dark);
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
  // 已选择星轨的用户沿用冷色深色外观，其他用户保留原选择。
  if (saved === 'orbit') selectTheme('luna');
  else applyTheme(saved);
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

