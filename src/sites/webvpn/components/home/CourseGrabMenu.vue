<script setup>
import { onMounted, onBeforeUnmount, useTemplateRef } from 'vue';
import { JWGL_BACKUP_IPS } from '../../../../utils/webvpn-url.js';

const { checking } = defineProps({
  selectedIp: { type: String, required: true },
  ipStatuses: { type: Object, required: true },
  checking: Boolean,
});
const emit = defineEmits(['select', 'detect']);

const statusLabels = {
  checking: '检测中…',
  available: '可用',
  unavailable: '不可用',
};

const menu = useTemplateRef('menu');
const trigger = useTemplateRef('trigger');

function closeMenu() {
  menu.value.open = false;
  trigger.value.focus();
}

function closeOutside(event) {
  if (menu.value.open && !menu.value.contains(event.target)) menu.value.open = false;
}

function selectIp(ip) {
  emit('select', ip);
  closeMenu();
}

function detect() {
  if (!checking) emit('detect');
}

onMounted(() => {
  document.addEventListener('pointerdown', closeOutside);
  document.addEventListener('focusin', closeOutside);
});
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', closeOutside);
  document.removeEventListener('focusin', closeOutside);
});
</script>

<template>
  <details ref="menu" class="course-menu" @keydown.esc="closeMenu">
    <summary ref="trigger" class="course-trigger" :title="`当前使用 ${selectedIp}`">抢课 IP</summary>
    <div class="course-options">
      <!-- <div class="course-detection-label">WebVPN · 8080</div> -->
      <button
        v-for="ip in JWGL_BACKUP_IPS"
        :key="ip"
        type="button"
        class="course-option"
        :aria-pressed="selectedIp === ip"
        @click="selectIp(ip)"
      >
        <span>{{ ip }} <span v-if="selectedIp === ip" aria-hidden="true">✓</span></span>
        <span class="course-ip-status" :data-status="ipStatuses[ip]">
          {{ statusLabels[ipStatuses[ip]] ?? '未检测' }}
        </span>
      </button>
      <button type="button" class="course-option retry" :aria-disabled="checking" @click="detect">
        {{ checking ? '正在检测…' : '重新检测' }}
      </button>
    </div>
  </details>
</template>

<style scoped>
.course-menu {
  position: relative;
  display: inline-block;
  margin-left: 14px;
  font-size: 14px;
  font-weight: normal;
  white-space: nowrap;
}
.course-trigger {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  list-style: none;
}
.course-trigger::after {
  content: '';
  width: 6px;
  height: 6px;
  border: solid currentColor;
  border-width: 0 1.5px 1.5px 0;
  transform: translateY(-2px) rotate(45deg);
}
.course-menu[open] .course-trigger::after {
  transform: translateY(2px) rotate(225deg);
}
.course-options {
  position: absolute;
  z-index: 2000;
  right: 0;
  top: 60px;
  width: max-content;
  min-width: 220px;
  padding: 5px;
  border-radius: 8px;
  background: white;
  box-shadow: 0 0 10px 0 rgba(87, 87, 87, 0.5);
}
.course-menu:not(.wrdvpn-navbar__user) .course-options {
  right: auto;
  left: 0;
}
.course-detection-label {
  padding: 4px 12px;
  color: #526478;
  font-size: 12px;
  line-height: 18px;
  text-align: right;
}
.course-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  box-sizing: border-box;
  padding: 9px 12px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: #314258;
  font: inherit;
  font-variant-numeric: tabular-nums;
  line-height: 20px;
  cursor: pointer;
}
.course-option[aria-pressed='true'],
.course-option:hover:not([aria-disabled='true']) {
  color: #1563bd;
  background: #edf5ff;
}
.course-option:focus-visible {
  outline: 2px solid #1563bd;
  outline-offset: -2px;
}
.course-ip-status {
  color: #526478;
  font-size: 12px;
}
.course-ip-status[data-status='available'] {
  color: #166534;
}
.course-ip-status[data-status='unavailable'] {
  color: #a32828;
}
.retry {
  justify-content: center;
  color: #1563bd;
}
.retry[aria-disabled='true'] {
  color: #637488;
  cursor: default;
}
@media (max-width: 480px) {
  :global(.block-group__title:has(> .course-menu)) {
    position: relative;
  }
  .course-menu:not(.wrdvpn-navbar__user) {
    position: static;
  }
}
</style>
