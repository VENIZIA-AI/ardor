import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { type DefaultTheme, defineConfig } from 'vitepress';
import { changelogPageData } from './theme/shared/changelog-entries.ts';
import { writeChangelogFeed } from './theme/shared/changelog-loader.ts';
import { venziaCodeTheme } from './theme/shared/code-theme.ts';
import { WikiTheme } from './theme/shared/wiki-theme.ts';

// The colours of the wiki are the project's resolved theme, as `vulcan project sync` wrote it to the manifest.
const THEME = WikiTheme.read({
  manifest: new URL('../../../../.agents/vulcan.manifest.json', import.meta.url).pathname,
});

const ACCENT_2 = '#0091ea';

// Every page under content/ must be reachable from a sidebar below - scripts/check-sidebar.mts fails
// the build on an orphan page or a dead link.

const guidesSidebar: DefaultTheme.SidebarItem[] = [
  { text: 'Guides', items: [{ text: 'Overview', link: '/guides/' }] },
  {
    text: 'Get started',
    collapsed: false,
    items: [
      { text: 'Create a project', link: '/guides/get-started/create-a-project' },
      { text: 'Setup', link: '/guides/get-started/setup' },
      { text: 'Vite setup', link: '/guides/get-started/vite-setup' },
      { text: 'Quickstart', link: '/guides/get-started/5-minute-quickstart' },
      { text: 'Philosophy', link: '/guides/get-started/philosophy' },
    ],
  },
  {
    text: 'Tutorials',
    collapsed: false,
    items: [
      { text: 'Build an admin', link: '/guides/tutorials/build-an-admin' },
      { text: 'Add sign-in', link: '/guides/tutorials/add-sign-in' },
      { text: 'Add a language', link: '/guides/tutorials/add-a-language' },
    ],
  },
  {
    text: 'Scenarios',
    collapsed: false,
    items: [
      { text: 'Overview', link: '/guides/scenarios/' },
      { text: 'Your own API', link: '/guides/scenarios/your-own-api' },
      { text: 'A list with filters', link: '/guides/scenarios/a-list-with-filters' },
      { text: 'A form with validation', link: '/guides/scenarios/a-form-with-validation' },
      { text: 'Call a custom endpoint', link: '/guides/scenarios/call-a-custom-endpoint' },
      { text: 'Theme the preset app', link: '/guides/scenarios/theme-the-app' },
      {
        text: 'Load an app written in any framework',
        link: '/guides/scenarios/load-an-app-from-any-framework',
      },
    ],
  },
  {
    text: 'Core concepts',
    collapsed: false,
    items: [
      { text: 'Application', link: '/guides/core-concepts/application' },
      { text: 'Configuration', link: '/guides/core-concepts/configuration' },
      { text: 'Providers', link: '/guides/core-concepts/providers' },
      { text: 'Resources and pages', link: '/guides/core-concepts/resources-and-pages' },
      { text: 'Dependency injection', link: '/guides/core-concepts/dependency-injection' },
      { text: 'Auto boot', link: '/guides/core-concepts/auto-boot' },
      { text: 'Auto boot errors', link: '/guides/core-concepts/auto-boot-errors' },
    ],
  },
  {
    text: 'Migrations',
    collapsed: false,
    items: [{ text: 'Upgrading ARDOR', link: '/guides/migrations/upgrading-ardor' }],
  },
];

const referencesSidebar: DefaultTheme.SidebarItem[] = [
  { text: 'References', items: [{ text: 'Overview', link: '/references/' }] },
  {
    text: 'Core',
    collapsed: false,
    items: [
      { text: 'Application', link: '/references/application' },
      { text: 'Binding keys', link: '/references/binding-keys' },
      { text: 'Types and constants', link: '/references/types' },
    ],
  },
  {
    text: 'Providers',
    collapsed: false,
    items: [
      { text: 'REST data provider', link: '/references/data-provider' },
      { text: 'Auth provider', link: '/references/auth-provider' },
      { text: 'Internationalization', link: '/references/i18n' },
      { text: 'Network layer', link: '/references/network' },
      { text: 'Permission provider', link: '/references/permission' },
      { text: 'Features', link: '/references/features' },
    ],
  },
  {
    text: 'Data and React',
    collapsed: false,
    items: [
      { text: 'Repositories', link: '/references/repository' },
      {
        text: 'Hooks',
        link: '/references/hooks',
        collapsed: true,
        items: [
          { text: 'Container and Redux', link: '/references/hooks/container' },
          { text: 'Admin', link: '/references/hooks/admin' },
          { text: 'Editing and UI', link: '/references/hooks/editing' },
          { text: 'Element size, viewport and network', link: '/references/hooks/browser' },
          { text: 'useStoredState', link: '/references/hooks/stored-state' },
        ],
      },
      { text: 'Runtime config', link: '/references/runtime-config' },
      { text: 'Browser storage and clipboard', link: '/references/browser-helpers' },
      { text: 'Testing', link: '/references/testing' },
    ],
  },
];

const extensionsSidebar: DefaultTheme.SidebarItem[] = [
  { text: 'Extensions', items: [{ text: 'Overview', link: '/extensions/' }] },
  {
    text: 'Packages and patterns',
    collapsed: false,
    items: [
      { text: 'Socket.IO client', link: '/extensions/socket-client' },
      { text: 'CountRestDataProvider', link: '/extensions/count-provider' },
      { text: 'Non-HTTP transport', link: '/extensions/custom-transport' },
    ],
  },
  {
    text: 'Foreign applications',
    collapsed: false,
    items: [
      { text: 'Overview', link: '/extensions/foreign-applications/' },
      { text: 'Host', link: '/extensions/foreign-applications/host' },
      { text: 'Remote', link: '/extensions/foreign-applications/remote' },
      { text: 'Channel', link: '/extensions/foreign-applications/ipc' },
      { text: 'Tunnels', link: '/extensions/foreign-applications/tunnels' },
      { text: 'Routes', link: '/extensions/foreign-applications/routes' },
      { text: 'Leave check', link: '/extensions/foreign-applications/leave-check' },
      { text: 'Frames', link: '/extensions/foreign-applications/frames' },
      { text: 'Frame options', link: '/extensions/foreign-applications/frame-options' },
      { text: 'Testing', link: '/extensions/foreign-applications/testing' },
      { text: 'Reference', link: '/extensions/foreign-applications/reference' },
    ],
  },
];

const bestPracticesSidebar: DefaultTheme.SidebarItem[] = [
  { text: 'Best practices', items: [{ text: 'Overview', link: '/best-practices/' }] },
  {
    text: 'Conventions',
    collapsed: false,
    items: [
      { text: 'Module augmentation', link: '/best-practices/module-augmentation' },
      { text: 'Writing services and repositories', link: '/best-practices/services' },
      { text: 'No-auth paths and recovery', link: '/best-practices/auth-recovery' },
    ],
  },
];

/** Removed pages, by the file their old address served, to the page that holds the content now. */
const REDIRECTS: Record<string, string> = {
  '/best-practices/binding-keys.html': '/references/binding-keys',
};

/** Writes a page at each removed address that sends the reader on; GitHub Pages has no server redirects. */
const writeRedirects = (opts: { outDir: string }) => {
  const redirects = Object.entries(REDIRECTS);

  for (const [from, to] of redirects) {
    const file = join(opts.outDir, from);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      `<!doctype html><meta charset="utf-8"><title>Page moved</title><meta http-equiv="refresh" content="0; url=${to}"><link rel="canonical" href="${to}"><a href="${to}">This page moved</a>\n`,
    );
  }
};

const config = defineConfig({
  base: '/',
  appearance: 'dark',
  markdown: {
    // The code windows are dark in both themes (theme/shared/tokens.css), so one dark theme serves both: the
    // shared theme built from the accent on dark of the manifest theme (the value of --accent-on-dark).
    theme: venziaCodeTheme({ accent: THEME.dark.accent ?? '' }),
  },
  srcDir: '../content',
  // A version folder keeps its page as changelogs/<X.Y.Z>/log.md; the site serves it at /changelogs/<X.Y.Z>.
  rewrites: {
    'changelogs/:version/log.md': 'changelogs/:version.md',
    'changelogs/upgrade/:version.md': 'changelogs/:version/upgrade.md',
  },
  transformPageData: (pageData) => {
    return changelogPageData({ pageData });
  },
  outDir: './.vitepress/dist',
  title: 'ARDOR',
  description:
    'Admin consoles on react-admin, with the same dependency injection and filter language as IGNIS, plus sign-in and i18n.',
  // The changelog feed (RSS 2.0) is written next to the pages; the changelog has no sidebar, its index is the way in.
  buildEnd: async (siteConfig) => {
    writeRedirects({ outDir: siteConfig.outDir });

    await writeChangelogFeed({
      outDir: siteConfig.outDir,
      site: {
        title: 'ARDOR changelog',
        description: 'What changed in ARDOR, who is affected and what to do about it.',
        siteUrl: 'https://ardor.venizia.ai',
      },
    });
  },
  head: [
    WikiTheme.head({ theme: THEME, accent2: ACCENT_2 }),
    [
      'link',
      {
        rel: 'alternate',
        type: 'application/rss+xml',
        title: 'ARDOR changelog',
        href: '/changelog.xml',
      },
    ],
    // Favicon + PWA
    ['link', { rel: 'icon', type: 'image/svg+xml', href: '/logo.svg' }],
    ['link', { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' }],
    ['link', { rel: 'manifest', href: '/site.webmanifest' }],
    // The home page and its terminal hide their reveal states only under this class, set before first paint.
    ['script', {}, "document.documentElement.classList.add('js');"],
    // Open Graph
    ['meta', { property: 'og:type', content: 'website' }],
    [
      'meta',
      {
        property: 'og:title',
        content: 'ARDOR - Shape your admin panels. ARDOR tempers the surface.',
      },
    ],
    [
      'meta',
      {
        property: 'og:description',
        content:
          'Admin consoles on react-admin, with the same dependency injection and filter language as IGNIS, plus sign-in and i18n.',
      },
    ],
    ['meta', { property: 'og:url', content: 'https://ardor.venizia.ai/' }],
    // Twitter / X card
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
    [
      'meta',
      {
        name: 'twitter:title',
        content: 'ARDOR - Shape your admin panels. ARDOR tempers the surface.',
      },
    ],
    [
      'meta',
      {
        name: 'twitter:description',
        content:
          'Admin consoles on react-admin, with the same dependency injection and filter language as IGNIS, plus sign-in and i18n.',
      },
    ],
  ],
  vite: {
    build: {
      target: 'es2022',
      rollupOptions: {
        output: {
          manualChunks: (id) => {
            if (id.includes('node_modules')) {
              // Split Vue core
              if (id.includes('@vue/')) {
                return 'vue-vendor';
              }
            }
          },
        },
      },
    },
  },
  themeConfig: {
    logo: '/logo.svg',
    nav: [
      { text: 'Guides', link: '/guides/' },
      { text: 'References', link: '/references/' },
      { text: 'Extensions', link: '/extensions/' },
      { text: 'Best Practices', link: '/best-practices/' },
      { text: 'Changelogs', link: '/changelogs/' },
    ],
    sidebar: {
      '/guides/': guidesSidebar,
      '/references/': referencesSidebar,
      '/extensions/': extensionsSidebar,
      '/best-practices/': bestPracticesSidebar,
    },
    // The Venizia wordmark and the venizia.ai link are in the top bar (theme/shared/SiteBrand.vue, VeniziaLink.vue).
    socialLinks: [{ icon: 'github', link: 'https://github.com/VENIZIA-AI/ardor' }],
    outline: { level: [2, 3] },
  },
});

export default config;
