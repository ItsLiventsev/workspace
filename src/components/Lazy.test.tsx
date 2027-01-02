// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/preact';
import { lazyWhen, lazyNamedWhenOpen } from './Lazy';

afterEach(() => {
  cleanup();
});

type FakeProps = { visible?: boolean; label?: string };

const Fake = ({ label }: { label?: string }) => <span>{label ?? 'Fake component'}</span>;

function loaderWith(calls: { count: number }, shouldFail = false) {
  return async () => {
    calls.count += 1;
    if (shouldFail) throw new Error('load failed');
    return { Fake } as Record<string, unknown>;
  };
}

describe('lazyWhen', () => {
  it('renders nothing and skips the loader while the predicate is false', async () => {
    const calls = { count: 0 };
    const Lazy = lazyWhen<FakeProps>(loaderWith(calls), 'Fake', (props) => Boolean(props.visible));
    const { container } = render(<Lazy visible={false} />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls.count).toBe(0);
    expect(container.textContent).toBe('');
  });

  it('renders the component after it becomes visible', async () => {
    const calls = { count: 0 };
    const Lazy = lazyWhen<FakeProps>(loaderWith(calls), 'Fake', (props) => Boolean(props.visible));
    const { container, rerender } = render(<Lazy visible={false} />);
    expect(container.textContent).toBe('');
    rerender(<Lazy visible={true} label="Hello" />);
    await waitFor(() => expect(container.textContent).toContain('Hello'));
    expect(calls.count).toBe(1);
  });

  it('dedupes concurrent renders through one shared loader', async () => {
    const calls = { count: 0 };
    const Lazy = lazyWhen<FakeProps>(loaderWith(calls), 'Fake', (props) => Boolean(props.visible));
    render(
      <>
        <Lazy visible label="First" />
        <Lazy visible label="Second" />
      </>,
    );
    await waitFor(() => {
      expect(document.body.textContent).toContain('First');
      expect(document.body.textContent).toContain('Second');
    });
    expect(calls.count).toBe(1);
  });

  it('renders nothing on load error without crashing', async () => {
    const calls = { count: 0 };
    const Lazy = lazyWhen<FakeProps>(loaderWith(calls, true), 'Fake', (props) => Boolean(props.visible));
    render(<Lazy visible label="Broken" />);
    await waitFor(() => expect(calls.count).toBe(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(document.body.textContent).not.toContain('Broken');
  });
});

describe('lazyNamedWhenOpen', () => {
  it('stays empty and does not load while open is false, then renders when opened', async () => {
    const calls = { count: 0 };
    const Lazy = lazyNamedWhenOpen<FakeProps>(loaderWith(calls), 'Fake', 'visible');
    const { container, rerender } = render(<Lazy visible={false} label="Hidden" />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls.count).toBe(0);
    expect(container.textContent).toBe('');
    rerender(<Lazy visible={true} label="Shown" />);
    await waitFor(() => expect(container.textContent).toContain('Shown'));
    expect(calls.count).toBe(1);
  });
});
