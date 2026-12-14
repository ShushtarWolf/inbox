<script setup lang="ts">
import { hourFromTime, isEndAfterStart, timeToMinutes } from '#shared/recurringSessions.ts'

const startTime = defineModel<string>('startTime', { required: true })
const endTime = defineModel<string>('endTime', { required: true })

const props = withDefaults(defineProps<{
  options?: string[]
  endOptions?: string[]
}>(), {
  options: () => ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00', '22:00'],
})

const { t } = useI18n()

const startOptions = computed(() =>
  props.options.filter((time) => hourFromTime(time) < 24),
)

const availableEndTimes = computed(() => props.endOptions || [...new Set([...props.options, '23:00'])])

const filteredEndOptions = computed(() => {
  const startMin = timeToMinutes(startTime.value)
  return availableEndTimes.value.filter((time) => timeToMinutes(time) > startMin)
})

function onStartChange(start: string) {
  startTime.value = start
  if (!isEndAfterStart(start, endTime.value)) {
    endTime.value = filteredEndOptions.value[0] || start
  }
}

function onEndChange(end: string) {
  endTime.value = end
}
</script>

<template>
  <div class="grid grid-cols-2 gap-3">
    <AppFormField :label="t('owner.seasonPage.startTime')">
      <AppTimeSelect
        :model-value="startTime"
        :options="startOptions"
        @update:model-value="onStartChange"
      />
    </AppFormField>
    <AppFormField :label="t('owner.seasonPage.endTime')">
      <AppTimeSelect
        :model-value="endTime"
        :options="filteredEndOptions"
        @update:model-value="onEndChange"
      />
    </AppFormField>
  </div>
</template>
