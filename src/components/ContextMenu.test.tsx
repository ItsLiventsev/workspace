// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact';
import { ContextMenu, type CtxItem } from './ContextMenu';

afterEach(() => {
  cleanup();
});

function makeItems(): CtxItem[] & { spies: ReturnType<typeof vi.fn>[] } {
  const spies = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
  const items: CtxItem[] = [
    { label: 'Copy', onClick: spies[0] },
    { label: 'Cut', disabled: true, onClick: spies[1] },
    { label: 'Delete', danger: true, onClick: spies[2] },
    { label: 'Paste', hint: 'Ctrl+V', onClick: spies[3] },
  ];
  return Object.assign(items, { spies });
}

function menuButtons(): HTMLButtonElement[] {
  return Array.from(document.querySelectorAll('button[role="menuitem"]')) as HTMLButtonElement[];
}

function keyOnActive(key: string, init?: KeyboardEventInit) {
  fireEvent.keyDown(document.activeElement ?? document.body, { key, bubbles: true, ...init });
}

describe('ContextMenu', () => {
  it('renders a menu with menuitem buttons and marks disabled items', () => {
    const items = makeItems();
    render(<ContextMenu x={50} y={60} items={items} onClose={vi.fn()} />);
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    const buttons = menuButtons();
    expect(buttons.map((b) => b.textContent?.includes('Cut'))).toContain(true);
    expect(buttons[1].disabled).toBe(true);
    expect(buttons[1].getAttribute('aria-disabled')).toBe('true');
    expect(buttons[0].disabled).toBe(false);
    expect(buttons[2].className).toContain('is-danger');
    expect(buttons[3].textContent).toContain('Ctrl+V');
  });

  it('focuses the first enabled item right after opening', async () => {
    const items = makeItems();
    render(<ContextMenu x={10} y={10} items={items} onClose={vi.fn()} />);
    await waitFor(() => expect(document.activeElement).toBe(menuButtons()[0]));
  });

  // Регрессия: раньше ContextMenu передавал в moveFocusIndex позицию в списке
  // enabled-индексов вместо абсолютного индекса активного пункта — после фокуса
  // на непервом enabled-пункте стрелки сбрасывали фокус на первый/последний.
  it('skips the disabled item with ArrowDown and wraps around', async () => {
    const items = makeItems();
    render(<ContextMenu x={10} y={10} items={items} onClose={vi.fn()} />);
    const buttons = menuButtons();
    await waitFor(() => expect(document.activeElement).toBe(buttons[0]));
    keyOnActive('ArrowDown');
    expect(document.activeElement).toBe(buttons[2]);
    keyOnActive('ArrowDown');
    expect(document.activeElement).toBe(buttons[3]);
    keyOnActive('ArrowDown');
    expect(document.activeElement).toBe(buttons[0]);
  });

  it('moves with ArrowUp and wraps from the first item to the last', async () => {
    const items = makeItems();
    render(<ContextMenu x={10} y={10} items={items} onClose={vi.fn()} />);
    const buttons = menuButtons();
    await waitFor(() => expect(document.activeElement).toBe(buttons[0]));
    keyOnActive('ArrowUp');
    expect(document.activeElement).toBe(buttons[3]);
    keyOnActive('ArrowUp');
    expect(document.activeElement).toBe(buttons[2]);
    keyOnActive('ArrowUp');
    expect(document.activeElement).toBe(buttons[0]);
  });

  it('jumps to first and last with Home and End', async () => {
    const items = makeItems();
    render(<ContextMenu x={10} y={10} items={items} onClose={vi.fn()} />);
    const buttons = menuButtons();
    await waitFor(() => expect(document.activeElement).toBe(buttons[0]));
    keyOnActive('End');
    expect(document.activeElement).toBe(buttons[3]);
    keyOnActive('Home');
    expect(document.activeElement).toBe(buttons[0]);
  });

  it('calls onClose on Escape and restores focus to the previous element', async () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'Trigger';
    document.body.appendChild(trigger);
    trigger.focus();
    const onClose = vi.fn();
    const items = makeItems();
    const view = render(<ContextMenu x={10} y={10} items={items} onClose={onClose} />);
    await waitFor(() => expect(document.activeElement).not.toBe(trigger));
    keyOnActive('Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it('runs the item action and closes on click', async () => {
    const items = makeItems();
    const onClose = vi.fn();
    render(<ContextMenu x={10} y={10} items={items} onClose={onClose} />);
    const buttons = menuButtons();
    fireEvent.click(buttons[2]);
    expect(items.spies[2]).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on backdrop mousedown, but not when the menu itself is pressed', () => {
    const items = makeItems();
    const onClose = vi.fn();
    const { container } = render(<ContextMenu x={10} y={10} items={items} onClose={onClose} />);
    const backdrop = container.querySelector('.ctx-backdrop') as HTMLElement;
    const menu = document.querySelector('[role="menu"]') as HTMLElement;
    fireEvent.mouseDown(menu);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
