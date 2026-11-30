import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ParallelismPlanner from '../../src/components/islands/ParallelismPlanner';

describe('ParallelismPlanner', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    act(() => root.render(createElement(ParallelismPlanner, { lang: 'en' })));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  function change(control: HTMLInputElement | HTMLSelectElement, value: string) {
    act(() => {
      control.value = value;
      Simulate.change(control);
    });
  }

  it('reports 96.25 GB of model state for the default ZeRO-1 setup', () => {
    expect(container.querySelector('.metrics')?.textContent).toContain('96.3 GB');
    expect(container.textContent).toContain('Over GPU memory!');
  });

  it('partitions model state only once along each axis for ZeRO-3', () => {
    change(container.querySelector('select')!, 'zero3');
    expect(container.querySelector('.metrics')?.textContent).toContain('35.0 GB');
  });

  it('rechecks fit when only the capacity slider changes', () => {
    const capacity = container.querySelector<HTMLInputElement>('input[min="16"]')!;
    change(capacity, '120');
    expect(container.textContent).not.toContain('Over GPU memory!');
    change(capacity, '16');
    expect(container.textContent).toContain('Over GPU memory!');
  });

  it('does not suggest that eight 80 GB GPUs can fit the 70B model state', () => {
    const gpuCount = container.querySelector<HTMLInputElement>('input[max="2048"]')!;
    change(gpuCount, '8');
    act(() => container.querySelector('button')!.click());
    expect(container.textContent).toContain('Over GPU memory!');
  });
});
