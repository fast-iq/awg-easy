<template>
  <BaseDialog>
    <template #trigger>
      <slot />
    </template>
    <template #description>
      <div
        v-if="amneziaQrCode"
        class="mb-3 flex items-center justify-center gap-2"
      >
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          class="rounded px-3 py-1 text-sm transition"
          :class="
            active === tab.key
              ? 'bg-red-800 text-white'
              : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-neutral-600 dark:text-neutral-300 dark:hover:bg-neutral-500'
          "
          @click="active = tab.key"
        >
          {{ tab.label }}
        </button>
      </div>
      <div class="bg-white">
        <img
          :src="active === 'amnezia' && amneziaQrCode ? amneziaQrCode : qrCode"
        />
      </div>
      <div
        v-if="active === 'amnezia' && amneziaLinkUrl"
        class="mt-3 flex justify-center"
      >
        <button
          type="button"
          class="rounded bg-gray-100 px-3 py-1 text-sm text-gray-600 transition hover:bg-gray-200 dark:bg-neutral-600 dark:text-neutral-300 dark:hover:bg-neutral-500"
          :disabled="copying"
          @click="copyAmneziaLink"
        >
          {{
            copied
              ? $t('client.amneziaLinkCopied')
              : $t('client.amneziaLinkCopy')
          }}
        </button>
      </div>
    </template>
    <template #actions>
      <DialogClose>
        <BaseSecondaryButton>{{ $t('dialog.cancel') }}</BaseSecondaryButton>
      </DialogClose>
    </template>
  </BaseDialog>
</template>

<script setup lang="ts">
const props = defineProps<{
  qrCode: string;
  amneziaQrCode?: string;
  amneziaLinkUrl?: string;
}>();

const { t } = useI18n();

const active = ref<'wg' | 'amnezia'>('wg');
const copying = ref(false);
const copied = ref(false);

async function copyAmneziaLink() {
  if (!props.amneziaLinkUrl) return;
  try {
    copying.value = true;
    const link = await $fetch<string>(props.amneziaLinkUrl);
    await navigator.clipboard.writeText(link);
    copied.value = true;
    setTimeout(() => (copied.value = false), 2000);
  } catch (e) {
    console.error('Failed to fetch Amnezia link', e);
  } finally {
    copying.value = false;
  }
}

const tabs = computed(() =>
  props.amneziaQrCode
    ? [
        { key: 'wg' as const, label: t('client.qrStandard') },
        { key: 'amnezia' as const, label: t('client.qrAmnezia') },
      ]
    : []
);
</script>
