import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { configureStore, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { act, cleanup, renderHook } from '@testing-library/react';
import { getError } from '@venizia/ignis-inversion';
import React from 'react';
import { Provider } from 'react-redux';

import { SelectorHooks } from '@/hooks/redux/use-app-selector';

interface IState {
  tick: number;
  items: Array<{ id: number; tags: Array<string> }>;
  shape: Array<number> | Record<string, number>;
  at: number;
  flags: Record<string, undefined>;
  zero: number;
}

const slice = createSlice({
  name: 'test',
  initialState: {
    tick: 0,
    items: [{ id: 1, tags: ['a'] }],
    shape: [],
    at: 0,
    flags: {},
    zero: 0,
  } as IState,
  reducers: {
    tick: (state) => {
      state.tick += 1;
    },
    setItems: (state, action: PayloadAction<IState['items']>) => {
      state.items = action.payload;
    },
    setShape: (state, action: PayloadAction<IState['shape']>) => {
      state.shape = action.payload;
    },
    setAt: (state, action: PayloadAction<number>) => {
      state.at = action.payload;
    },
    setFlags: (state, action: PayloadAction<IState['flags']>) => {
      state.flags = action.payload;
    },
    setZero: (state, action: PayloadAction<number>) => {
      state.zero = action.payload;
    },
  },
});

const createStore = () => {
  return configureStore({ reducer: slice.reducer });
};

type TStore = ReturnType<typeof createStore>;

const { useDeepEqualSelector, useShallowEqualSelector } = SelectorHooks.create<IState>();

const mount = <TSelected>(opts: { store: TStore; selector: (state: IState) => TSelected }) => {
  const renders = { count: 0 };

  const wrapper = ({ children }: { children: React.ReactNode }) => {
    return React.createElement(Provider, { store: opts.store, children });
  };

  const hook = renderHook(
    () => {
      renders.count += 1;

      return useDeepEqualSelector(opts.selector);
    },
    { wrapper },
  );

  return { ...hook, renders };
};

// react-redux warns in development about a selector that returns a new object each time; these selectors do, on purpose.
beforeEach(() => {
  spyOn(console, 'warn').mockImplementation(() => {
    return undefined;
  });
});

afterEach(() => {
  cleanup();
  mock.restore();
});

describe('SelectorHooks useDeepEqualSelector', () => {
  test('does not render again for a new object that is equal by value', () => {
    const store = createStore();
    const { renders } = mount({
      store,
      selector: (state) => {
        return {
          items: state.items.map((item) => {
            return { ...item, tags: [...item.tags] };
          }),
        };
      },
    });
    const before = renders.count;

    act(() => {
      store.dispatch(slice.actions.tick());
    });

    expect(renders.count).toBe(before);
  });

  test('renders again, with the new value, when a nested value changes', () => {
    const store = createStore();
    const { result, renders } = mount({
      store,
      selector: (state) => {
        return { items: state.items };
      },
    });
    const before = renders.count;

    act(() => {
      store.dispatch(slice.actions.setItems([{ id: 1, tags: ['a', 'b'] }]));
    });

    expect(renders.count).toBeGreaterThan(before);
    expect(result.current.items[0]?.tags).toEqual(['a', 'b']);
  });

  test('tells an empty array from an empty object', () => {
    const store = createStore();
    const { result } = mount({
      store,
      selector: (state) => {
        return state.shape;
      },
    });
    expect(Array.isArray(result.current)).toBe(true);

    act(() => {
      store.dispatch(slice.actions.setShape({}));
    });

    expect(Array.isArray(result.current)).toBe(false);
  });

  test('compares two dates by their time, not by identity', () => {
    const store = createStore();
    const { renders } = mount({
      store,
      selector: (state) => {
        return new Date(state.at);
      },
    });
    const before = renders.count;

    act(() => {
      store.dispatch(slice.actions.tick());
    });
    expect(renders.count).toBe(before);

    act(() => {
      store.dispatch(slice.actions.setAt(5));
    });
    expect(renders.count).toBeGreaterThan(before);
  });

  test('tells { a: undefined } from { b: undefined }: the same number of keys, not the same keys', () => {
    const store = createStore();
    store.dispatch(slice.actions.setFlags({ a: undefined }));
    const { result } = mount({
      store,
      selector: (state) => {
        return state.flags;
      },
    });
    expect(Object.keys(result.current)).toEqual(['a']);

    act(() => {
      store.dispatch(slice.actions.setFlags({ b: undefined }));
    });

    expect(Object.keys(result.current)).toEqual(['b']);
  });

  test('treats 0 and -0 as equal, and two invalid dates as equal', () => {
    const store = createStore();
    const zero = mount({
      store,
      selector: (state) => {
        return state.zero;
      },
    });
    const bad = mount({
      store,
      selector: () => {
        return new Date(Number.NaN);
      },
    });
    const before = { zero: zero.renders.count, bad: bad.renders.count };

    act(() => {
      store.dispatch(slice.actions.setZero(-0));
    });
    act(() => {
      store.dispatch(slice.actions.tick());
    });

    expect(zero.renders.count).toBe(before.zero);
    expect(bad.renders.count).toBe(before.bad);
  });

  // Only a new value that follows a plain one: on the earlier side, `instanceof Date` throws first.
  test('reads a new value whose prototype cannot be read as changed, without throwing', () => {
    const store = createStore();
    const unreadable = new Proxy(
      {},
      {
        getPrototypeOf: () => {
          throw getError({ message: 'no prototype' });
        },
      },
    );
    const { result } = mount({
      store,
      selector: (state) => {
        return state.tick === 0 ? {} : unreadable;
      },
    });

    act(() => {
      store.dispatch(slice.actions.tick());
    });

    expect(Object.is(result.current, unreadable)).toBe(true);
  });

  test('reads a revoked function Proxy as changed, without throwing', () => {
    const store = createStore();
    const { proxy: revoked, revoke } = Proxy.revocable(() => {
      return undefined;
    }, {});
    revoke();
    const { result } = mount({
      store,
      selector: (state) => {
        return state.tick === 0 ? { items: state.items } : revoked;
      },
    });

    act(() => {
      store.dispatch(slice.actions.tick());
    });

    expect(Object.is(result.current, revoked)).toBe(true);
  });

  test('differs from the shallow selector, which renders again for the same new object', () => {
    const store = createStore();
    const renders = { count: 0 };

    const wrapper = ({ children }: { children: React.ReactNode }) => {
      return React.createElement(Provider, { store, children });
    };

    renderHook(
      () => {
        renders.count += 1;

        return useShallowEqualSelector((state) => {
          return {
            items: state.items.map((item) => {
              return { ...item };
            }),
          };
        });
      },
      { wrapper },
    );
    const before = renders.count;

    act(() => {
      store.dispatch(slice.actions.tick());
    });

    expect(renders.count).toBeGreaterThan(before);
  });
});
