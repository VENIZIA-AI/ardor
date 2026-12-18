<script lang="ts">
  import type { IForeignDoMountOptions } from '@venizia/ardor/remote';
  import { ShellCommands, ShellEvents, ShellThemes } from 'foreign-host/contract';
  import { onDestroy } from 'svelte';

  const { ipc }: { ipc?: IForeignDoMountOptions['ipc'] } = $props();

  let theme = $state<string>(ShellThemes.LIGHT);
  let token = $state('');

  const stop = ipc?.listen({
    event: ShellEvents.THEME_CHANGED,
    handler: ({ data }) => {
      const mode = Reflect.get(Object(data), 'mode');

      if (ShellThemes.isValid(mode)) {
        theme = mode;
      }
    },
  });

  onDestroy(() => {
    stop?.();
  });

  const askToken = async (): Promise<void> => {
    try {
      const result = await ipc?.invoke({ command: ShellCommands.GET_AUTH_TOKEN });

      token = String(Reflect.get(Object(result), 'token') ?? 'No channel is open');
    } catch (error) {
      token = error instanceof Error ? error.message : String(error);
    }
  };
</script>

<section class:dark={theme === ShellThemes.DARK}>
  <div class="card">
    <h2>Tally (Svelte remote)</h2>
    <p>Tally theme: {theme}</p>
    <button type="button" onclick={askToken}>Ask the host for a tally token</button>
    <p>{token}</p>
  </div>
</section>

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
