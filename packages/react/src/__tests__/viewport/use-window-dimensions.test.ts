import { useWindowDimensions } from '#src/viewport/use-window-dimensions';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, test } from 'bun:test';

describe('useWindowDimensions', () => {
  test('reflects window dimensions and updates on a resize event', () => {
    Object.defineProperty(window, 'innerWidth', {
      value: 1024,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(window, 'innerHeight', {
      value: 768,
      configurable: true,
      writable: true,
    });

    const { result } = renderHook(() => {
      return useWindowDimensions();
    });

    expect(result.current).toEqual({ width: 1024, height: 768 });

    act(() => {
      Object.defineProperty(window, 'innerWidth', {
        value: 1440,
        configurable: true,
        writable: true,
      });
      Object.defineProperty(window, 'innerHeight', {
        value: 900,
        configurable: true,
        writable: true,
      });
      window.dispatchEvent(new Event('resize'));
    });

    expect(result.current).toEqual({ width: 1440, height: 900 });
  });

  test('answers 0 x 0 in a render that has no window, then measures the browser', () => {
    const renders: Array<{ width: number; height: number }> = [];

    const { result } = renderHook(() => {
      // Only the render sees no window, the way a server render does.
      const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
      Reflect.deleteProperty(globalThis, 'window');

      try {
        const dimensions = useWindowDimensions();
        renders.push(dimensions);

        return dimensions;
      } finally {
        if (descriptor) {
          Object.defineProperty(globalThis, 'window', descriptor);
        }
      }
    });

    expect(renders[0]).toEqual({ width: 0, height: 0 });
    expect(result.current).toEqual({ width: window.innerWidth, height: window.innerHeight });
  });
});
