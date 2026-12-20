import React from 'react';

import { SelectorHook } from '#src/redux/use-app-selector';
import { configureStore, createSlice } from '@reduxjs/toolkit';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, test } from 'bun:test';
import { Provider } from 'react-redux';

interface ISelectorState {
  data: {
    title: string;
    nested: {
      tag: string;
    };
  };
  tick: number;
}

const initialSelectorState: ISelectorState = {
  data: {
    title: 'ARDOR',
    nested: {
      tag: 'v1',
    },
  },
  tick: 0,
};

const selectorSlice = createSlice({
  name: 'selectorSlice',
  initialState: initialSelectorState,
  reducers: {
    bumpTick: (state) => {
      state.tick += 1;
    },
    setTitle: (state, action: { payload: string }) => {
      state.data.title = action.payload;
    },
    setTag: (state, action: { payload: string }) => {
      state.data.nested.tag = action.payload;
    },
  },
});

const createSelectorStore = () => {
  return configureStore({
    reducer: {
      selectorSlice: selectorSlice.reducer,
    },
  });
};

type TSelectorStore = ReturnType<typeof createSelectorStore>;

type TRootSelectorState = ReturnType<TSelectorStore['getState']>;

const createSelectorWrapper = ({ store }: { store: TSelectorStore }) => {
  return ({ children }: { children?: React.ReactNode }) => {
    return React.createElement(Provider, { store, children });
  };
};

describe('SelectorHook.create', () => {
  const { useShallowEqualSelector, useDeepEqualSelector } =
    SelectorHook.create<TRootSelectorState>();

  test('useShallowEqualSelector returns a stable reference for a shallow-equal object across renders', () => {
    const store = createSelectorStore();

    const selectShallow = (state: TRootSelectorState) => {
      return {
        title: state.selectorSlice.data.title,
      };
    };

    const { result } = renderHook(
      () => {
        return useShallowEqualSelector(selectShallow);
      },
      {
        wrapper: createSelectorWrapper({ store }),
      },
    );

    const firstReference = result.current;
    expect(firstReference).toEqual({ title: 'ARDOR' });

    act(() => {
      store.dispatch(selectorSlice.actions.bumpTick());
    });

    const secondReference = result.current;
    expect(secondReference).toBe(firstReference);

    act(() => {
      store.dispatch(selectorSlice.actions.setTitle('IGNIS'));
    });

    const thirdReference = result.current;
    expect(thirdReference).not.toBe(firstReference);
    expect(thirdReference).toEqual({ title: 'IGNIS' });
  });

  test('useDeepEqualSelector returns a stable reference for a deep-equal object across renders', () => {
    const store = createSelectorStore();

    const selectDeep = (state: TRootSelectorState) => {
      return {
        nested: {
          tag: state.selectorSlice.data.nested.tag,
        },
      };
    };

    const { result } = renderHook(
      () => {
        return useDeepEqualSelector(selectDeep);
      },
      {
        wrapper: createSelectorWrapper({ store }),
      },
    );

    const firstReference = result.current;
    expect(firstReference).toEqual({ nested: { tag: 'v1' } });

    act(() => {
      store.dispatch(selectorSlice.actions.bumpTick());
    });

    const secondReference = result.current;
    expect(secondReference).toBe(firstReference);

    act(() => {
      store.dispatch(selectorSlice.actions.setTag('v2'));
    });

    const thirdReference = result.current;
    expect(thirdReference).not.toBe(firstReference);
    expect(thirdReference).toEqual({ nested: { tag: 'v2' } });
  });
});
