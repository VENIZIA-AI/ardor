<script setup lang="ts">
import { type IForeignDoMountOptions, IPCChannelHandle } from '@venizia/ardor/remote';
import {
  type InventoryContract,
  ShellCommands,
  type ShellContract,
  ShellEvents,
  ShellThemes,
} from 'foreign-host/contract';
import { onBeforeUnmount, ref } from 'vue';

const props = defineProps<{ ipc?: IForeignDoMountOptions['ipc'] }>();

const channel = new IPCChannelHandle<typeof InventoryContract, typeof ShellContract>({
  channel: props.ipc,
});
const theme = ref<string>(ShellThemes.LIGHT);
const token = ref('');

const stop = channel.listen({
  event: ShellEvents.THEME_CHANGED,
  handler: ({ req }) => {
    theme.value = req.valid('data').mode;
  },
});

onBeforeUnmount(() => {
  stop();
});

const askToken = async (): Promise<void> => {
  try {
    const result = await channel.invoke({ command: ShellCommands.GET_AUTH_TOKEN });

    token.value = result.token;
  } catch (error) {
    token.value = error instanceof Error ? error.message : String(error);
  }
};
</script>

<template>
  <section :class="{ dark: theme === ShellThemes.DARK }">
    <div class="card">
      <h2>Stock (Vue remote)</h2>
      <p>Stock theme: {{ theme }}</p>
      <button type="button" @click="askToken">Ask the host for a stock token</button>
      <p>{{ token }}</p>
    </div>
  </section>
</template>

<style>
:root {
  font-size: 40px;
}

.card {
  border: 2px solid oklch(0.577 0.245 27.325);
  border-radius: 0.5rem;
  padding: 1rem;
  color: oklch(0.577 0.245 27.325);
}

.dark .card {
  background-color: #000;
  color: #fff;
}

h2 {
  font-size: inherit;
  font-weight: 700;
}

button {
  background: none;
  border: 0;
  color: inherit;
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}
</style>
