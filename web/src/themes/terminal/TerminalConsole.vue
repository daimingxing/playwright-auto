<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ projects: number; environments: number }>();

// 仅模拟终端输出，不执行命令或请求服务。
const lines = computed(() => [
  '> workspace --summary',
  '  projects ..... ' + props.projects,
  '  environments . ' + props.environments,
  '> tree ./workspace',
  '  ├─ projects/',
  '  ├─ cases/',
  '  ├─ fixtures/',
  '  └─ reports/',
  '> inspect case.schema',
  '  01  name       string',
  '  02  startPath  string',
  '  03  steps      array',
  '  04  status     enum',
  ...['navigation', 'menu', 'search', 'filter', 'sort', 'pagination', 'details', 'preview'].flatMap(
    (name, index) => [
      '> trace demo/' + name,
      '  CASE   T-00' + (index + 1),
      '  OPEN   /demo/' + name,
      '  FIND   role=button',
      '  CLICK  ' + name,
      '  WAIT   view.render',
      '  CHECK  visible',
      '  WRITE  ' + name + '.log'
    ]
  ),
  '> report --format text',
  '  TRACE   08 files',
  '  MODE    simulation',
  '  END OF TRACE'
]);
</script>

<template>
  <div class="terminal-console" aria-hidden="true">
    <div class="console-head">WORKSPACE <span>● DEMO</span></div>
    <div class="log-window">
      <!-- 双份输出首尾衔接，每步替换一行。 -->
      <div class="log-track" :style="{ '--rows': lines.length }">
        <template v-for="copy in 2" :key="copy">
          <div v-for="(line, index) in lines" :key="index" :class="{ command: line.startsWith('>') }">
            <b>{{ String(index + 1).padStart(2, '0') }}</b>{{ line }}
          </div>
        </template>
      </div>
    </div>
    <div class="prompt">C:\AUTO\WORKSPACE&gt; <i /></div>
  </div>
</template>

<style scoped>
.terminal-console {
  position: absolute;
  right: 3%;
  top: 50%;
  transform: translateY(-50%);
  width: min(44%, 510px);
  padding: 10px 14px;
  box-sizing: border-box;
  border: 1px solid #4b7952;
  background: #061009;
  box-shadow: inset 0 0 22px #000b;
  color: #8bd79b;
  font: clamp(11px, 1vw, 14px)/20px Consolas, monospace;
}
.console-head {
  display: flex;
  justify-content: space-between;
  border-bottom: 1px solid #31553a;
  letter-spacing: .1em;
}
.log-window {
  height: 5lh;
  overflow: hidden;
  margin-block: 5px;
}
.log-track {
  animation: feed calc(var(--rows) * 280ms) steps(var(--rows), end) infinite;
}
.log-track div {
  white-space: pre;
  overflow: hidden;
  text-overflow: ellipsis;
}
.log-track b { color: #639b71; margin-right: 1em; }
.command, .prompt { color: #b6efc1; }
.prompt { border-top: 1px solid #31553a; }
.prompt i {
  display: inline-block;
  width: .65em;
  height: 1em;
  background: #9cf1aa;
  animation: blink .48s step-end infinite;
}
@keyframes blink { 50% { visibility: hidden; } }
@keyframes feed { to { transform: translateY(-50%); } }
@media (max-width: 760px) {
  .terminal-console { padding: 6px 8px; line-height: 17px; }
}
@media (max-width: 560px) {
  .terminal-console { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .log-track, .prompt i { animation: none; }
}
</style>
