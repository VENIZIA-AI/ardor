import type { TFullPaths } from '@venizia/ardor';

export const catalogEnglish = {
  catalog: {
    menu: { products: 'Products' },
    list: { title: 'Products', count: 'Products in the catalog' },
    share: {
      title: 'Our catalog',
      message: 'This page is public: it opens without signing in and outside the layout.',
    },
  },
};

declare module '@venizia/ardor' {
  interface IUseTranslateKeysOverrides extends Record<TFullPaths<typeof catalogEnglish>, true> {}
}
