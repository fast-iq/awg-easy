<template>
  <main v-if="data">
    <FormElement @submit.prevent="submit">
      <FormGroup>
        <FormNumberField
          id="session"
          v-model="data.sessionTimeout"
          :label="$t('admin.general.sessionTimeout')"
          :description="$t('admin.general.sessionTimeoutDesc')"
        />
        <FormSwitchField
          id="autoDeleteExpiredClients"
          v-model="data.autoDeleteExpiredClients"
          :label="$t('admin.general.autoDeleteExpired')"
          :description="$t('admin.general.autoDeleteExpiredDesc')"
        />
      </FormGroup>
      <FormGroup>
        <FormHeading>{{ $t('admin.general.metrics') }}</FormHeading>
        <FormNullTextField
          id="password"
          v-model="data.metricsPassword"
          :label="$t('admin.general.metricsPassword')"
          :description="$t('admin.general.metricsPasswordDesc')"
        />
        <FormSwitchField
          id="prometheus"
          v-model="data.metricsPrometheus"
          :label="$t('admin.general.prometheus')"
          :description="$t('admin.general.prometheusDesc')"
        />
        <FormSwitchField
          id="json"
          v-model="data.metricsJson"
          :label="$t('admin.general.json')"
          :description="$t('admin.general.jsonDesc')"
        />
      </FormGroup>
      <FormGroup>
        <FormHeading>{{ $t('form.actions') }}</FormHeading>
        <FormPrimaryActionField type="submit" :label="$t('form.save')" />
        <FormSecondaryActionField :label="$t('form.revert')" @click="revert" />
      </FormGroup>
      <FormGroup>
        <FormHeading>{{ $t('admin.general.backup') }}</FormHeading>
        <a href="/api/admin/backup" download>
          <BaseSecondaryButton as="span">
            {{ $t('admin.general.downloadBackup') }}
          </BaseSecondaryButton>
        </a>
        <p class="text-sm text-gray-500 dark:text-gray-400">
          {{ $t('admin.general.backupDesc') }}
        </p>
      </FormGroup>
      <FormGroup>
        <FormHeading>{{ $t('admin.blockStatus.label') }}</FormHeading>
        <div class="flex flex-wrap items-center gap-3">
          <span
            class="rounded px-2 py-1 text-sm font-semibold"
            :class="levelClass"
          >
            {{ $t(`admin.blockStatus.levels.${status?.level ?? 'unknown'}`) }}
          </span>
          <BaseSecondaryButton
            type="button"
            :disabled="checking"
            @click="checkNow"
          >
            {{ $t('admin.blockStatus.checkNow') }}
          </BaseSecondaryButton>
        </div>
        <div class="text-sm text-gray-500 dark:text-gray-400">
          <p>
            <template v-if="status?.checkedAt">
              {{ new Date(status.checkedAt).toLocaleString() }} ·
              {{ status.ip || status.host }} ·
              {{
                $t('admin.blockStatus.in24', {
                  n: status.blockedInSlash24 ?? '—',
                })
              }}
            </template>
            <template v-else>{{ $t('admin.blockStatus.never') }}</template>
          </p>
          <p v-if="status?.error" class="text-red-500">
            {{ status.error }}
          </p>
        </div>
      </FormGroup>
    </FormElement>
    <FormElement class="mt-6" @submit.prevent="submitNotify">
      <FormGroup>
        <FormHeading>{{ $t('admin.notify.label') }}</FormHeading>
        <p class="col-span-2 text-sm text-gray-500 dark:text-gray-400">
          {{ $t('admin.notify.desc') }}
        </p>
        <FormSwitchField
          id="notifyEnabled"
          v-model="notify.enabled"
          :label="$t('admin.notify.enabled')"
        />
        <FormTextField
          id="notifyBotToken"
          v-model="notify.telegramBotToken"
          :label="$t('admin.notify.botToken')"
          :description="$t('admin.notify.botTokenDesc')"
        />
        <FormTextField
          id="notifyChatId"
          v-model="notify.telegramChatId"
          :label="$t('admin.notify.chatId')"
          :description="$t('admin.notify.chatIdDesc')"
        />
        <FormTextField
          id="notifyWebhookUrl"
          v-model="notify.webhookUrl"
          :label="$t('admin.notify.webhook')"
          :description="$t('admin.notify.webhookDesc')"
        />
        <div class="col-span-2">
          <p class="mb-2 text-sm font-medium">
            {{ $t('admin.notify.events') }}
          </p>
          <div class="flex flex-wrap gap-2">
            <label
              v-for="key in NOTIFY_EVENT_KEYS"
              :key="key"
              class="flex cursor-pointer items-center gap-1.5 rounded border border-gray-300 px-2 py-1 text-sm dark:border-gray-600"
              :class="
                notify.events.includes(key)
                  ? 'bg-blue-100 text-blue-900 dark:bg-blue-900 dark:text-blue-100'
                  : 'text-gray-500 dark:text-gray-400'
              "
            >
              <input v-model="notify.events" type="checkbox" :value="key" />
              {{ $t(`admin.notify.events.${key.replaceAll('.', '_')}`) }}
            </label>
          </div>
        </div>
        <p class="col-span-2 mt-2 text-sm text-gray-500 dark:text-gray-400">
          {{ $t('admin.notify.botCommands') }}
        </p>
      </FormGroup>
      <FormGroup>
        <FormHeading>{{ $t('form.actions') }}</FormHeading>
        <FormPrimaryActionField type="submit" :label="$t('form.save')" />
        <div class="col-span-2">
          <BaseSecondaryButton type="button" :disabled="testing" @click="test">
            {{ $t('admin.notify.test') }}
          </BaseSecondaryButton>
        </div>
        <p v-if="testResult" class="col-span-2 text-sm">
          <span v-if="testResult.ok" class="text-green-600">
            {{ $t('admin.notify.testOk') }}
          </span>
          <span v-else class="text-red-500">
            {{ $t('admin.notify.testFail') }}: {{ testResult.error }}
          </span>
        </p>
      </FormGroup>
      <FormGroup v-if="reportKey">
        <p class="text-primary-text col-span-2 font-semibold">
          {{ $t('admin.notify.report_key_title') }}
        </p>
        <input
          class="bg-panel-primary text-primary-text col-span-2 w-full rounded-lg border-0 px-3 py-1 font-mono"
          readonly
          :value="reportKey"
          @click="($event.target as HTMLInputElement).select()"
        />
        <p class="text-secondary-text col-span-2 text-sm">
          {{ $t('admin.notify.report_key_hint') }}
        </p>
      </FormGroup>
    </FormElement>
  </main>
</template>

<script setup lang="ts">
import { levelColor } from '#shared/utils/blockrisk';
import {
  NOTIFY_DEFAULT_CONFIG,
  NOTIFY_EVENT_KEYS,
  type NotifyConfigType,
} from '#shared/utils/notify';

const { data: _data, refresh } = await useFetch(`/api/admin/general`, {
  method: 'get',
});
const data = toRef(_data.value);

const { data: notifyData, refresh: refreshNotify } = await useFetch(
  `/api/admin/notify`,
  { method: 'get' }
);
const notify = ref<NotifyConfigType>({
  ...NOTIFY_DEFAULT_CONFIG,
  events: [...NOTIFY_DEFAULT_CONFIG.events],
});
watchEffect(() => {
  if (notifyData.value) {
    notify.value = {
      ...NOTIFY_DEFAULT_CONFIG,
      ...notifyData.value,
      events: [...notifyData.value.events],
    };
  }
});

const reportKey = ref('');

onMounted(async () => {
  try {
    const res = await $fetch('/api/admin/report-key');
    reportKey.value = res.key ?? '';
  } catch {
    /* telegram not configured */
  }
});

const testing = ref(false);
const testResult = ref<{ ok: boolean; error?: string } | null>(null);

async function test() {
  testing.value = true;
  testResult.value = null;
  try {
    testResult.value = await $fetch('/api/admin/notify-test', {
      method: 'post',
    });
  } catch (err) {
    testResult.value = {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    testing.value = false;
  }
}

const _submitNotify = useSubmit(
  `/api/admin/notify`,
  { method: 'post' },
  { revert: revertNotify }
);

function submitNotify() {
  return _submitNotify(notify.value);
}

async function revertNotify() {
  await refreshNotify();
  if (notifyData.value) {
    notify.value = {
      ...NOTIFY_DEFAULT_CONFIG,
      ...notifyData.value,
      events: [...notifyData.value.events],
    };
  }
}

const { data: status, refresh: refreshStatus } = await useFetch(
  `/api/admin/block-status`,
  { method: 'get' }
);
const checking = ref(false);
const levelClass = computed(
  () => levelColor(status.value?.level ?? 'unknown') as string
);

async function checkNow() {
  checking.value = true;
  try {
    await $fetch('/api/admin/block-status', { method: 'post' });
  } finally {
    await refreshStatus();
    checking.value = false;
  }
}

const _submit = useSubmit(
  `/api/admin/general`,
  {
    method: 'post',
  },
  { revert }
);

function submit() {
  return _submit(data.value);
}

async function revert() {
  await refresh();
  data.value = toRef(_data.value).value;
}
</script>
