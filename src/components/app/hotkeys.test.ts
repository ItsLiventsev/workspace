import { describe, expect, it, vi } from 'vitest';
import {
  createAppKeydownHandler,
  isTypingTarget,
  type AppKeyDeps,
  type AppKeyEvent,
} from './hotkeys';

function makeDeps(overrides: Partial<AppKeyDeps> = {}): AppKeyDeps {
  return {
    view: 'editor',
    paletteOpen: false,
    searchOpen: false,
    settingsOpen: false,
    helpOpen: false,
    dialogState: null,
    graphOpenRef: { current: false },
    moveTargetRef: { current: null },
    zenRef: { current: false },
    dockOpenRef: { current: false },
    tabsStateRef: { current: { tabs: [], active: 'a', splitKey: null } as never },
    tabActionsRef: { current: { closeActive: vi.fn(), nav: vi.fn() } },
    setGraphOpen: vi.fn(),
    setMoveTarget: vi.fn(),
    setZenMode: vi.fn(),
    setDockOpen: vi.fn(),
    setSearchTag: vi.fn(),
    setSearchOpen: vi.fn(),
    setPaletteOpen: vi.fn(),
    setToolsInitialTab: vi.fn(),
    setToolsOpen: vi.fn(),
    setSidebarOpen: vi.fn(),
    toggleTabsVisible: vi.fn(),
    undoOnce: vi.fn(),
    redoOnce: vi.fn(),
    ...overrides,
  };
}

function keyEvent(overrides: Partial<AppKeyEvent>): AppKeyEvent {
  return {
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    key: '',
    defaultPrevented: false,
    target: null,
    preventDefault: vi.fn(),
    ...overrides,
  };
}

describe('isTypingTarget', () => {
  it('распознаёт поля ввода и contenteditable', () => {
    expect(isTypingTarget({ tagName: 'INPUT' } as never)).toBe(true);
    expect(isTypingTarget({ tagName: 'TEXTAREA' } as never)).toBe(true);
    expect(isTypingTarget({ tagName: 'SELECT' } as never)).toBe(true);
    expect(isTypingTarget({ isContentEditable: true } as never)).toBe(true);
    expect(isTypingTarget({ tagName: 'DIV' } as never)).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe('createAppKeydownHandler', () => {
  it('открывает поиск по Ctrl+P и очищает тег', () => {
    const deps = makeDeps();
    const e = keyEvent({ ctrlKey: true, key: 'p' });
    createAppKeydownHandler(deps)(e);
    expect(e.preventDefault).toHaveBeenCalled();
    expect(deps.setSearchTag).toHaveBeenCalledWith(undefined);
    expect(deps.setSearchOpen).toHaveBeenCalledWith(true);
  });

  it('открывает палитру по Ctrl+K и быстрый захват по Ctrl+Shift+Space', () => {
    const deps = makeDeps();
    createAppKeydownHandler(deps)(keyEvent({ ctrlKey: true, key: 'k' }));
    expect(deps.setPaletteOpen).toHaveBeenCalledWith(true);
    createAppKeydownHandler(deps)(
      keyEvent({ ctrlKey: true, shiftKey: true, key: ' ' }),
    );
    expect(deps.setToolsInitialTab).toHaveBeenCalledWith('capture');
    expect(deps.setToolsOpen).toHaveBeenCalledWith(true);
  });

  it('закрывает граф по Escape и открывает окно перемещения', () => {
    const graph = makeDeps({ graphOpenRef: { current: true } });
    createAppKeydownHandler(graph)(keyEvent({ key: 'Escape' }));
    expect(graph.setGraphOpen).toHaveBeenCalledWith(false);

    const move = makeDeps({ moveTargetRef: { current: {} as never } });
    createAppKeydownHandler(move)(keyEvent({ key: 'Escape' }));
    expect(move.setMoveTarget).toHaveBeenCalledWith(null);
  });

  it('не обрабатывает Esc, если событие уже предотвращено', () => {
    const deps = makeDeps({ graphOpenRef: { current: true } });
    createAppKeydownHandler(deps)(keyEvent({ key: 'Escape', defaultPrevented: true }));
    expect(deps.setGraphOpen).not.toHaveBeenCalled();
  });

  it('переходит по истории по Alt+стрелкам вне полей ввода', () => {
    const deps = makeDeps();
    createAppKeydownHandler(deps)(keyEvent({ altKey: true, key: 'ArrowLeft' }));
    expect(deps.tabActionsRef.current.nav).toHaveBeenCalledWith('back');
    const input = keyEvent({ altKey: true, key: 'ArrowRight', target: { tagName: 'INPUT' } as never });
    createAppKeydownHandler(deps)(input);
    expect(input.preventDefault).not.toHaveBeenCalled();
  });

  it('закрывает активную вкладку по Ctrl+W в редакторе', () => {
    const deps = makeDeps();
    createAppKeydownHandler(deps)(keyEvent({ ctrlKey: true, key: 'w' }));
    expect(deps.tabActionsRef.current.closeActive).toHaveBeenCalled();
  });

  it('делает undo/redo по Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y только в редакторе', () => {
    const deps = makeDeps();
    const handler = createAppKeydownHandler(deps);
    handler(keyEvent({ ctrlKey: true, key: 'z' }));
    expect(deps.undoOnce).toHaveBeenCalledTimes(1);
    handler(keyEvent({ ctrlKey: true, shiftKey: true, key: 'z' }));
    expect(deps.redoOnce).toHaveBeenCalledTimes(1);
    handler(keyEvent({ ctrlKey: true, key: 'y' }));
    expect(deps.redoOnce).toHaveBeenCalledTimes(2);

    const startDeps = makeDeps({ view: 'start' });
    createAppKeydownHandler(startDeps)(keyEvent({ ctrlKey: true, key: 'z' }));
    expect(startDeps.undoOnce).not.toHaveBeenCalled();
  });
});
