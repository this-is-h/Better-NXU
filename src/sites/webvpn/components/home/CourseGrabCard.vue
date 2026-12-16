<script setup>
import { onMounted } from 'vue';
import CourseGrabMenu from './CourseGrabMenu.vue';
import { useCourseGrab } from './use-course-grab.js';

defineProps({
  heading: { type: Object, required: true },
  menuTarget: { type: Object, default: null },
});

const { selectedIp, status, checking, ipStatuses, cards, detect, selectIp } = useCourseGrab();
const statusLabels = {
  checking: '正在检测连通性，暂用',
  available: '已自动选择',
  manual: '已手动选择',
  failed: '检测失败，继续使用',
};

onMounted(detect);
</script>

<template>
  <Teleport :to="menuTarget || heading">
    <CourseGrabMenu
      :selected-ip="selectedIp"
      :checking="checking"
      :ip-statuses="ipStatuses"
      :class="{ 'wrdvpn-navbar__user': menuTarget }"
      @select="selectIp"
      @detect="detect({ notify: true })"
    />
  </Teleport>
  <Teleport :to="heading">
    <span role="status" class="course-status" :data-status="status">
      {{ statusLabels[status] }} {{ selectedIp }}
    </span>
  </Teleport>
  <div v-for="(card, index) in cards" :key="index" class="block-group__item__wrap">
    <a target="_blank" :href="card.href" class="block-group__item is-active">
      <div class="block-group__item__logo__wrap">
        <div class="block-group__item__logo" style="background-color: rgb(80, 135, 229)">抢</div>
      </div>
      <div class="block-group__item__content">
        <h2 :title="`备用${index + 1}`" class="block-group__item__name">备用{{ index + 1 }}</h2>
        <div :title="card.content" class="block-group__item__desc">{{ card.content }}</div>
      </div>
    </a>
  </div>
</template>

<style scoped>
.course-status {
  display: inline-block;
  margin-left: 12px;
  font-size: 13px;
  font-weight: normal;
  color: #526478;
  font-variant-numeric: tabular-nums;
}
.course-status[data-status='failed'] {
  color: #a34e0b;
}
@media (max-width: 480px) {
  .course-status {
    display: block;
    margin: 4px 0 0;
    line-height: 1.5;
  }
}
</style>
