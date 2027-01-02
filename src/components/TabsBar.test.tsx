// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/preact';
import { TabsBar } from './TabsBar';
import type { Tab } from '../core/tabs';

afterEach(() => {
  cleanup();
});

const tabs: Tab[] = [
  { key: 'a', title: 'Tab A' },
  { key: 'b', title: 'Tab B' },
  { key: 'c', title: 'Tab C' },
];

function baseProps() {
  return {
    tabs,
    active: 'a',
    onActivate: vi.fn(),
    onClose: vi.fn(),
    onNew: vi.fn(),
  };
}

function tabEls(): HTMLElement[] {
  return Array.from(document.querySelectorAll('[role="tab"]')) as HTMLElement[];
}

describe('TabsBar', () => {
  it('renders a tablist with tabs, aria-selected and roving tabindex', () => {
    render(<TabsBar {...baseProps()} />);
    expect(document.querySelector('[role="tablist"]')).not.toBeNull();
    const els = tabEls();
    expect(els).toHaveLength(3);
    expect(els[0].getAttribute('aria-selected')).toBe('true');
    expect(els[1].getAttribute('aria-selected')).toBe('false');
    expect(els[0].getAttribute('aria-label')).toBe('Tab A');
    expect(els.map((el) => el.tabIndex)).toEqual([0, -1, -1]);
  });

  it('updates roving tabindex when the active tab changes', () => {
    const props = baseProps();
    const { rerender } = render(<TabsBar {...props} />);
    rerender(<TabsBar {...props} active="b" />);
    const els = tabEls();
    expect(els.map((el) => el.tabIndex)).toEqual([-1, 0, -1]);
    expect(els[1].getAttribute('aria-selected')).toBe('true');
    expect(els[0].getAttribute('aria-selected')).toBe('false');
  });

  it('calls onActivate on tab click without closing it', () => {
    const props = baseProps();
    render(<TabsBar {...props} />);
    fireEvent.click(tabEls()[1]);
    expect(props.onActivate).toHaveBeenCalledWith('b');
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('activates the focused tab with Enter and Space', () => {
    const props = baseProps();
    render(<TabsBar {...props} />);
    const els = tabEls();
    fireEvent.keyDown(els[1], { key: 'Enter' });
    expect(props.onActivate).toHaveBeenLastCalledWith('b');
    fireEvent.keyDown(els[2], { key: ' ' });
    expect(props.onActivate).toHaveBeenLastCalledWith('c');
  });

  it('moves focus and activates the next tab with ArrowRight and the last tab with ArrowLeft wrap', () => {
    const props = baseProps();
    render(<TabsBar {...props} />);
    const els = tabEls();
    els[0].focus();
    fireEvent.keyDown(els[0], { key: 'ArrowRight' });
    expect(props.onActivate).toHaveBeenLastCalledWith('b');
    expect(document.activeElement).toBe(els[1]);
    fireEvent.keyDown(els[0], { key: 'ArrowLeft' });
    expect(props.onActivate).toHaveBeenLastCalledWith('c');
    expect(document.activeElement).toBe(els[2]);
  });

  it('moves to first and last tabs with Home and End', () => {
    const props = baseProps();
    render(<TabsBar {...props} />);
    const els = tabEls();
    els[0].focus();
    fireEvent.keyDown(els[0], { key: 'End' });
    expect(props.onActivate).toHaveBeenLastCalledWith('c');
    expect(document.activeElement).toBe(els[2]);
    fireEvent.keyDown(els[2], { key: 'Home' });
    expect(props.onActivate).toHaveBeenLastCalledWith('a');
    expect(document.activeElement).toBe(els[0]);
  });

  it('closes a tab from its close button and calls onNew from the plus button', () => {
    const props = baseProps();
    const { container } = render(<TabsBar {...props} />);
    const closeBtn = tabEls()[1].querySelector('.tabsbar__close') as HTMLElement;
    fireEvent.click(closeBtn);
    expect(props.onClose).toHaveBeenCalledWith('b');
    expect(props.onActivate).not.toHaveBeenCalled();
    const plus = container.querySelector('.tabsbar__new') as HTMLElement;
    fireEvent.click(plus);
    expect(props.onNew).toHaveBeenCalledTimes(1);
  });

  it('hides the close button for pinned tabs and calls onTogglePin', () => {
    const props = {
      ...baseProps(),
      tabs: [{ key: 'a', title: 'Tab A', pinned: true }, ...tabs.slice(1)],
      onTogglePin: vi.fn(),
    };
    render(<TabsBar {...props} />);
    const first = tabEls()[0];
    expect(first.querySelector('.tabsbar__close')).toBeNull();
    const pinBtn = first.querySelector('.tabsbar__pin-btn') as HTMLElement;
    fireEvent.click(pinBtn);
    expect(props.onTogglePin).toHaveBeenCalledWith('a');
  });

  it('renders history buttons disabled according to canGoBack/canGoForward and calls handlers', () => {
    const props = {
      ...baseProps(),
      canGoBack: true,
      canGoForward: false,
      onBack: vi.fn(),
      onForward: vi.fn(),
    };
    render(<TabsBar {...props} />);
    const navButtons = Array.from(document.querySelectorAll('.tabsbar__nav')) as HTMLButtonElement[];
    expect(navButtons).toHaveLength(2);
    expect(navButtons[0].disabled).toBe(false);
    expect(navButtons[1].disabled).toBe(true);
    fireEvent.click(navButtons[0]);
    expect(props.onBack).toHaveBeenCalledTimes(1);
    expect(props.onForward).not.toHaveBeenCalled();
  });
});
