import React from 'react';

import { useMediaQuery } from '#src/viewport/use-media-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { FakeMatchMedia } from '@venizia/ardor-kernel/testing';
import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { renderToString } from 'react-dom/server';

let restoreMatchMedia: (() => void) | undefined;

beforeEach(() => {
  restoreMatchMedia = FakeMatchMedia.install();
});

afterEach(() => {
  cleanup();
  mock.restore();

  restoreMatchMedia?.();
});

describe('useMediaQuery', () => {
  test('reads whether the query matches, and follows each change', () => {
    FakeMatchMedia.set({ query: '(min-width: 600px)', matches: true });

    const { result } = renderHook(() => {
      return useMediaQuery({ query: '(min-width: 600px)' });
    });
    expect(result.current).toBe(true);

    act(() => {
      FakeMatchMedia.set({ query: '(min-width: 600px)', matches: false });
    });
    expect(result.current).toBe(false);
  });

  test('follows a changed query, and stops listening to the old one', () => {
    FakeMatchMedia.set({ query: '(a)', matches: true });
    FakeMatchMedia.set({ query: '(b)', matches: false });

    const { result, rerender } = renderHook(
      (props: { query: string }) => {
        return useMediaQuery(props);
      },
      {
        initialProps: { query: '(a)' },
      },
    );
    expect(result.current).toBe(true);

    rerender({ query: '(b)' });
    expect(result.current).toBe(false);

    act(() => {
      FakeMatchMedia.set({ query: '(a)', matches: false });
      FakeMatchMedia.set({ query: '(b)', matches: true });
    });
    expect(result.current).toBe(true);
  });

  test('stops listening on unmount', () => {
    const removed = spyOn(FakeMatchMedia.of('(a)'), 'removeEventListener');

    const { unmount } = renderHook(() => {
      return useMediaQuery({ query: '(a)' });
    });
    unmount();

    expect(removed).toHaveBeenCalledTimes(1);
    expect(removed.mock.calls[0]?.[0]).toBe('change');
  });

  test('a server render gives false and does not touch matchMedia', () => {
    const Probe = () => {
      return React.createElement('p', null, String(useMediaQuery({ query: '(a)' })));
    };

    expect(renderToString(React.createElement(Probe))).toContain('false');
    expect(FakeMatchMedia.queries.size).toBe(0);
  });
});
