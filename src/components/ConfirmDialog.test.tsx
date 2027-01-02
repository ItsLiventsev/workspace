// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact';
import { ConfirmDialog } from './ConfirmDialog';

afterEach(() => {
  cleanup();
  document.body.style.overflow = '';
});

function getButtons(container: Element) {
  const buttons = Array.from(container.querySelectorAll('.dialog__actions .btn')) as HTMLButtonElement[];
  return { confirm: buttons[0], cancel: buttons[1] };
}

function harness(overrides: Partial<Parameters<typeof ConfirmDialog>[0]> = {}) {
  const onConfirm = overrides.onConfirm ?? vi.fn();
  const onCancel = overrides.onCancel ?? vi.fn();
  const props = {
    open: true,
    title: 'Delete page',
    message: 'This cannot be undone',
    confirmLabel: 'Delete',
    cancelLabel: 'Keep',
    onConfirm,
    onCancel,
    ...overrides,
  };
  return { onConfirm, onCancel, ...render(<ConfirmDialog {...props} />) };
}

describe('ConfirmDialog', () => {
  it('does not render when closed', () => {
    const { container } = render(
      <ConfirmDialog open={false} title="Delete page" onConfirm={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('renders a labelled dialog with title and message', () => {
    harness();
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-label')).toBe('Delete page');
    expect(document.body.textContent).toContain('This cannot be undone');
  });

  it('calls onConfirm from the danger button and keeps danger styling by default', () => {
    const { onConfirm, container } = harness();
    const { confirm } = getButtons(container);
    expect(confirm.className).toContain('dialog__btn--danger');
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('uses primary styling and calls onConfirm when danger is false', () => {
    const { onConfirm, container } = harness({ danger: false });
    const { confirm } = getButtons(container);
    expect(confirm.className).toContain('btn--primary');
    expect(confirm.className).not.toContain('dialog__btn--danger');
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('calls onCancel from the cancel button', () => {
    const { onCancel, container } = harness();
    const { cancel } = getButtons(container);
    fireEvent.click(cancel);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('calls onCancel from the close (x) button', () => {
    const { onCancel, container } = harness();
    const x = container.querySelector('.editor__link') as HTMLElement;
    fireEvent.click(x);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('calls onCancel on Escape and backdrop mousedown, but not from inside the panel', () => {
    const { onCancel, container } = harness();
    const backdrop = container.querySelector('.search-backdrop') as HTMLElement;
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    fireEvent.keyDown(document.body, { key: 'Escape', bubbles: true });
    expect(onCancel).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(dialog);
    expect(onCancel).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(backdrop);
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it('moves focus into the dialog after mounting (auto focus)', async () => {
    harness();
    await waitFor(() => {
      const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
      expect(dialog.contains(document.activeElement as Node)).toBe(true);
    });
  });
});
