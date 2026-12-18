declare module '*.svelte' {
  import type { IForeignDoMountOptions } from '@venizia/ardor/remote';
  import type { Component } from 'svelte';

  const component: Component<{ ipc?: IForeignDoMountOptions['ipc'] }>;

  export default component;
}
