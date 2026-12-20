import React from 'react';

import { DispatchHook } from '#src/redux/use-app-dispatch';
import { configureStore, createSlice, type Dispatch, type UnknownAction } from '@reduxjs/toolkit';
import { act, renderHook } from '@testing-library/react';
import { type TNullable } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';
import { Provider } from 'react-redux';

interface ICounterState {
  count: number;
  recordedActions: string[];
}

const initialCounterState: ICounterState = {
  count: 0,
  recordedActions: [],
};

const counterSlice = createSlice({
  name: 'counter',
  initialState: initialCounterState,
  reducers: {
    increment: (state) => {
      state.count += 1;
      state.recordedActions.push('increment');
    },
    decrement: (state) => {
      state.count -= 1;
      state.recordedActions.push('decrement');
    },
  },
});

const createCounterStore = () => {
  return configureStore({
    reducer: {
      counter: counterSlice.reducer,
    },
  });
};

type TCounterStore = ReturnType<typeof createCounterStore>;

type TFalsyAction = TNullable<UnknownAction | false>;

type TTestDispatch = Dispatch<UnknownAction> & ((action: TFalsyAction) => UnknownAction);

const createCounterWrapper = ({ store }: { store: TCounterStore }) => {
  return ({ children }: { children?: React.ReactNode }) => {
    return React.createElement(Provider, { store, children });
  };
};

describe('DispatchHook.create', () => {
  const { useAppDispatch, useMultipleAppDispatch } = DispatchHook.create<TTestDispatch>();

  test('useAppDispatch dispatches single action to the store', () => {
    const store = createCounterStore();

    const { result } = renderHook(
      () => {
        return useAppDispatch();
      },
      {
        wrapper: createCounterWrapper({ store }),
      },
    );

    act(() => {
      result.current(counterSlice.actions.increment());
    });

    expect(store.getState().counter.count).toBe(1);
    expect(store.getState().counter.recordedActions).toEqual(['increment']);
  });

  test('useMultipleAppDispatch dispatches every given action in order and skips falsy entries', () => {
    const store = createCounterStore();

    const { result } = renderHook(
      () => {
        return useMultipleAppDispatch();
      },
      {
        wrapper: createCounterWrapper({ store }),
      },
    );

    act(() => {
      result.current(
        counterSlice.actions.increment(),
        undefined,
        counterSlice.actions.increment(),
        null,
        counterSlice.actions.decrement(),
        false,
      );
    });

    expect(store.getState().counter.count).toBe(1);
    expect(store.getState().counter.recordedActions).toEqual([
      'increment',
      'increment',
      'decrement',
    ]);
  });
});
