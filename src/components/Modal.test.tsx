// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { useState } from 'preact/hooks';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { Modal } from './Modal';

// jsdom не вычисляет раскладку: offsetParent всегда null, а useModal фильтрует
// фокусируемые элементы по этому свойству. Фиксируем один раз для всего файла.
let offsetParentDescriptor: PropertyDescriptor | undefined;

beforeAll(() => {
  offsetParentDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
  Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
    configurable: true,
    get(this: HTMLElement) {
      return this.parentElement;
    },
  });
});

afterAll(() => {
  if (offsetParentDescriptor) {
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', offsetParentDescriptor);
  } else {
    delete (HTMLElement.prototype as any).offsetParent;
  }
});

afterEach(() => {
  cleanup();
  document.body.style.overflow = '';
});

function keyDownOn(target: EventTarget, key: string, init?: KeyboardEventInit) {
  fireEvent.keyDown(target as Element, { key, bubbles: true, ...init });
}

describe('Modal', () => {
  it('does not render anything when closed', () => {
    render(
      <Modal open={false} label="Test dialog">
        <button>Inside</button>
      </Modal>,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('renders a modal dialog with role and label', () => {
    render(
      <Modal open label="Test dialog">
        <button>One</button>
      </Modal>,
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-label')).toBe('Test dialog');
  });

  it('auto-focuses the first focusable element on open', () => {
    render(
      <Modal open label="Test dialog">
        <button>First</button>
        <button>Second</button>
      </Modal>,
    );
    expect(document.activeElement).toBe(screen.getByText('First'));
  });

  it('closes on Escape and only through onClose', () => {
    const onClose = vi.fn();
    render(
      <Modal open label="Test dialog" onClose={onClose}>
        <button>One</button>
      </Modal>,
    );
    keyDownOn(document.body, 'Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
    keyDownOn(document.body, 'Enter');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closeOnEscape=false ignores Escape', () => {
    const onClose = vi.fn();
    render(
      <Modal open label="Test dialog" onClose={onClose} closeOnEscape={false}>
        <button>One</button>
      </Modal>,
    );
    keyDownOn(document.body, 'Escape');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('traps focus inside the panel and wraps around', () => {
    render(
      <Modal open label="Test dialog">
        <button>First</button>
        <button>Second</button>
      </Modal>,
    );
    const first = screen.getByText('First');
    const second = screen.getByText('Second');
    expect(document.activeElement).toBe(first);
    keyDownOn(first, 'Tab');
    expect(document.activeElement).toBe(second);
    keyDownOn(second, 'Tab');
    expect(document.activeElement).toBe(first);
    keyDownOn(first, 'Tab', { shiftKey: true });
    expect(document.activeElement).toBe(second);
  });

  it('closes on backdrop mousedown but not on panel mousedown', () => {
    const onClose = vi.fn();
    const { container } = render(
      <Modal open label="Test dialog" onClose={onClose}>
        <button>One</button>
      </Modal>,
    );
    const backdrop = container.querySelector('.search-backdrop') as HTMLElement;
    const dialog = screen.getByRole('dialog');
    fireEvent.mouseDown(dialog);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('locks body scroll while open and restores it on close', () => {
    const { rerender } = render(
      <Modal open label="Test dialog">
        <button>One</button>
      </Modal>,
    );
    expect(document.body.style.overflow).toBe('hidden');
    rerender(
      <Modal open={false} label="Test dialog">
        <button>One</button>
      </Modal>,
    );
    expect(document.body.style.overflow).toBe('');
  });

  it('returns focus to the trigger element after close', async () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Trigger
          </button>
          <Modal open={open} onClose={() => setOpen(false)} label="Test dialog">
            <button type="button">First</button>
            <button type="button">Second</button>
          </Modal>
        </>
      );
    }
    render(<Harness />);
    const trigger = screen.getByText('Trigger') as HTMLElement;
    trigger.focus();
    fireEvent.click(trigger);
    await waitFor(() => expect(document.querySelector('.search-backdrop')).not.toBeNull());
    keyDownOn(document.body, 'Escape');
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
