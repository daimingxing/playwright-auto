<script setup lang="ts">
defineProps<{ src: string }>();
</script>

<template>
  <!-- 和底图共用坐标系，裁切时光纹跟随盘面。 -->
  <svg viewBox="1250 160 1750 500" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <image :href="src" width="4320" height="820" />
    <g class="streams" transform="translate(2160 410) skewY(-6.73)" fill="none" stroke-linecap="round">
      <g class="halo">
        <circle r="290" stroke-width="16" stroke-dasharray="210 530 64 1018" />
        <circle r="222" stroke-width="9" stroke-dasharray="84 558 162 591" />
      </g>
      <g class="rim">
        <circle r="195" stroke-width="5" stroke-dasharray="150 1075" />
        <circle r="267" stroke-width="6" stroke-dasharray="120 317 32 660 98 451" />
      </g>
      <g class="disk" stroke-width="8">
        <path d="M-875 8 Q0 32 875 8" stroke-dasharray="158 246 58 338" />
        <path d="M-875 -9 Q0 25 875 -9" stroke-dasharray="40 260 118 382" />
      </g>
    </g>
  </svg>
</template>

<style scoped>
.streams {
  stroke: #ffe2a1;
  opacity: .8;
  pointer-events: none;
}

.halo {
  filter: blur(7px);
  animation: orbit 12s linear infinite;
}

.rim {
  stroke: #fffcdf;
  filter: blur(2px);
  animation: orbit 7s linear infinite;
}

.disk {
  filter: blur(4px);
  animation: flow 4s linear infinite;
}

@keyframes orbit {
  to { transform: rotate(360deg); }
}

/* 每条光纹的虚线周期都是 800 个底图单位。 */
@keyframes flow {
  to { stroke-dashoffset: 800; }
}

@media (prefers-reduced-motion: reduce) {
  .streams { display: none; }
  .streams > g { animation: none; }
}
</style>

