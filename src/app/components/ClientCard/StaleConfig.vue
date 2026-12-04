<template>
  <div
    v-if="client.configStale"
    class="flex items-center gap-1 text-amber-500"
    :title="$t('client.configStaleDesc')"
  >
    <IconsInfo class="w-3.5 shrink-0" />
    <span class="text-xs">{{ $t('client.configStale') }}</span>
  </div>
</template>

<script setup lang="ts">
defineProps<{
  client: LocalClient;
}>();
</script>
