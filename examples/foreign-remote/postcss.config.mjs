// A project PostCSS step: it still runs when foreignScope scopes the CSS, and its rule lands inside @scope.
const marker = {
  postcssPlugin: 'postcss-marker',
  Once(root, { Rule, Declaration }) {
    root.append(
      new Rule({
        selector: '.postcss-marker',
        nodes: [new Declaration({ prop: 'text-decoration', value: 'underline dotted' })],
      }),
    );
  },
};

export default { plugins: [marker] };
