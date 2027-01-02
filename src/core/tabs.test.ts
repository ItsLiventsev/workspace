import { describe, expect, it } from 'vitest';
import type { Page } from './types';
import {
  MAX_NAV_STACK,
  MAX_TABS,
  TABS_STORAGE_KEY,
  activateTab,
  canNavBack,
  canNavForward,
  clearSplit,
  closeActiveTab,
  closeTab,
  createNavHistory,
  emptyTabsState,
  getActiveTab,
  getTab,
  isTabOpen,
  loadTabsState,
  moveTab,
  navBack,
  navCurrent,
  navForward,
  navPush,
  navigateTab,
  normalizeTabsState,
  openTab,
  parseTabsState,
  reconcileTabs,
  renameTabKey,
  reorderTabs,
  saveTabsState,
  serializeTabsState,
  tabKeys,
  togglePinTab,
  toggleSplit,
  updateTab,
  type StorageLike,
  type TabsState,
} from './tabs';

function page(id: string, title: string, fileName?: string): Page {
  return { id, title, tags: [], blocks: [], fileName };
}

describe('tabs: открытие, уникальность и лимит вкладок', () => {
  it('openTab добавляет вкладку и делает её активной', () => {
    const s1 = openTab(emptyTabsState(), { key: 'a', title: 'Альфа' });
    expect(s1.tabs).toEqual([{ key: 'a', title: 'Альфа' }]);
    expect(s1.active).toBe('a');

    const s2 = openTab(s1, { key: 'b', title: 'Бета' });
    expect(tabKeys(s2)).toEqual(['a', 'b']);
    expect(s2.active).toBe('b');
  });

  it('повторное открытие ключа не дублирует вкладку, а активирует её и обновляет заголовок', () => {
    const s = openTab(openTab(emptyTabsState(), { key: 'a', title: 'А' }), {
      key: 'b',
      title: 'Б',
    });
    const s2 = openTab(s, { key: 'a', title: 'А (новое)' });
    expect(tabKeys(s2)).toEqual(['a', 'b']);
    expect(s2.active).toBe('a');
    expect(getTab(s2, 'a')?.title).toBe('А (новое)');
  });

  it('пустой ключ игнорируется', () => {
    const s = emptyTabsState();
    expect(openTab(s, { key: '  ', title: 'X' })).toBe(s);
  });

  it('заголовок по умолчанию — «Без названия»', () => {
    const s = openTab(emptyTabsState(), { key: 'a' });
    expect(getTab(s, 'a')?.title).toBe('Без названия');
  });

  it('при достижении лимита вытесняется самая старая незакреплённая неактивная вкладка', () => {
    let s = emptyTabsState();
    for (let i = 0; i < MAX_TABS; i++) s = openTab(s, { key: `k${i}`, title: `T${i}` });
    expect(s.tabs).toHaveLength(MAX_TABS);
    const pinned = togglePinTab(s, 'k0');
    const next = openTab(pinned, { key: 'extra', title: 'Extra' });
    expect(next.tabs).toHaveLength(MAX_TABS);
    // k0 закреплена и не вытесняется; k1 — самая старая незакреплённая.
    expect(isTabOpen(next, 'k0')).toBe(true);
    expect(isTabOpen(next, 'k1')).toBe(false);
    expect(isTabOpen(next, 'extra')).toBe(true);
    expect(next.active).toBe('extra');
  });

  it('если все вкладки закреплены/активны — сверх лимита не добавляет', () => {
    let s = emptyTabsState();
    for (let i = 0; i < MAX_TABS; i++) s = openTab(s, { key: `k${i}`, title: `T${i}` });
    for (let i = 0; i < MAX_TABS; i++) s = togglePinTab(s, `k${i}`);
    const next = openTab(s, { key: 'extra', title: 'Extra' });
    expect(next).toBe(s);
  });
});

describe('tabs: переключение и навигация в активной вкладке', () => {
  it('activateTab переключает активную вкладку и игнорирует неизвестный ключ', () => {
    const s = openTab(openTab(emptyTabsState(), { key: 'a' }), { key: 'b' });
    expect(activateTab(s, 'a').active).toBe('a');
    expect(activateTab(s, 'nope')).toBe(s);
    expect(activateTab(s, 'b')).toBe(s);
  });

  it('navigateTab заменяет содержимое активной вкладки (обычный переход)', () => {
    const s = openTab(openTab(emptyTabsState(), { key: 'a', title: 'A' }), {
      key: 'b',
      title: 'B',
    });
    const next = navigateTab(s, { key: 'c', title: 'C' });
    expect(tabKeys(next)).toEqual(['a', 'c']);
    expect(next.active).toBe('c');
    expect(getTab(next, 'c')?.title).toBe('C');
  });

  it('navigateTab по уже открытой странице переключает на неё без дубликата', () => {
    const s = openTab(openTab(emptyTabsState(), { key: 'a', title: 'A' }), {
      key: 'b',
      title: 'B',
    });
    const next = navigateTab(s, { key: 'a', title: 'A' });
    expect(tabKeys(next)).toEqual(['a', 'b']);
    expect(next.active).toBe('a');
  });

  it('navigateTab не перезаписывает закреплённую активную вкладку другой страницей', () => {
    let s = openTab(emptyTabsState(), { key: 'a', title: 'A' });
    s = togglePinTab(s, 'a');
    const next = navigateTab(s, { key: 'b', title: 'B' });
    expect(tabKeys(next)).toEqual(['a', 'b']);
    expect(next.active).toBe('b');
  });

  it('navigateTab из пустого состояния открывает вкладку', () => {
    const next = navigateTab(emptyTabsState(), { key: 'a', title: 'A' });
    expect(tabKeys(next)).toEqual(['a']);
    expect(next.active).toBe('a');
  });
});

describe('tabs: закрытие', () => {
  it('закрытие активной вкладки активирует соседнюю справа, затем слева', () => {
    let s = openTab(emptyTabsState(), { key: 'a', title: 'A' });
    s = openTab(s, { key: 'b', title: 'B' });
    s = openTab(s, { key: 'c', title: 'C' });
    s = activateTab(s, 'b');
    const s1 = closeTab(s, 'b');
    expect(tabKeys(s1)).toEqual(['a', 'c']);
    expect(s1.active).toBe('c');

    const s2 = closeTab(s1, 'c');
    expect(tabKeys(s2)).toEqual(['a']);
    expect(s2.active).toBe('a');
  });

  it('закрытие последней вкладки даёт пустое состояние с active = null', () => {
    const s = openTab(emptyTabsState(), { key: 'a' });
    const next = closeTab(s, 'a');
    expect(next.tabs).toEqual([]);
    expect(next.active).toBeNull();
    expect(next.splitKey).toBeNull();
  });

  it('закреплённая вкладка закрывается только с force', () => {
    let s = openTab(emptyTabsState(), { key: 'a' });
    s = togglePinTab(s, 'a');
    expect(closeTab(s, 'a')).toBe(s);
    expect(closeTab(s, 'a', { force: true }).tabs).toEqual([]);
  });

  it('закрытие вкладки второй панели сбрасывает splitKey', () => {
    let s = openTab(emptyTabsState(), { key: 'a' });
    s = openTab(s, { key: 'b' });
    s = toggleSplit(s, 'a');
    expect(s.splitKey).toBe('a');
    const next = closeTab(s, 'a');
    expect(next.splitKey).toBeNull();
    expect(next.active).toBe('b');
  });

  it('closeActiveTab закрывает активную вкладку', () => {
    let s = openTab(emptyTabsState(), { key: 'a' });
    s = openTab(s, { key: 'b' });
    const next = closeActiveTab(s);
    expect(tabKeys(next)).toEqual(['a']);
    expect(next.active).toBe('a');
    expect(closeActiveTab(emptyTabsState())).toEqual(emptyTabsState());
  });

  it('closeTab с неизвестным ключом возвращает то же состояние', () => {
    const s = openTab(emptyTabsState(), { key: 'a' });
    expect(closeTab(s, 'zzz')).toBe(s);
  });
});

describe('tabs: переупорядочивание', () => {
  const base = (): TabsState =>
    ['a', 'b', 'c']
      .map((k) => ({ key: k, title: k.toUpperCase() }))
      .reduce((acc, t) => openTab(acc, t), emptyTabsState());

  it('moveTab перемещает вкладку на заданный индекс', () => {
    expect(tabKeys(moveTab(base(), 'a', 2))).toEqual(['b', 'c', 'a']);
    expect(tabKeys(moveTab(base(), 'c', 0))).toEqual(['c', 'a', 'b']);
    expect(tabKeys(moveTab(base(), 'b', 1))).toEqual(['a', 'b', 'c']);
    expect(tabKeys(moveTab(base(), 'a', 99))).toEqual(['b', 'c', 'a']);
  });

  it('reorderTabs ставит перетаскиваемую вкладку на место целевой', () => {
    expect(tabKeys(reorderTabs(base(), 'a', 'c'))).toEqual(['b', 'c', 'a']);
    expect(tabKeys(reorderTabs(base(), 'c', 'a'))).toEqual(['c', 'a', 'b']);
    expect(reorderTabs(base(), 'a', 'a')).toEqual(base());
    expect(reorderTabs(base(), 'a', 'nope')).toEqual(base());
  });

  it('переупорядочивание сохраняет активную вкладку', () => {
    const s = activateTab(base(), 'b');
    const next = reorderTabs(s, 'a', 'c');
    expect(next.active).toBe('b');
    expect(getActiveTab(next)?.key).toBe('b');
  });
});

describe('tabs: состояние вкладки (заголовок, прокрутка, dirty, закрепление)', () => {
  it('updateTab меняет поля и не создаёт лишних копий', () => {
    const s = openTab(emptyTabsState(), { key: 'a', title: 'A' });
    const s1 = updateTab(s, 'a', { scroll: 120.6, dirty: true });
    expect(getTab(s1, 'a')).toMatchObject({ title: 'A', scroll: 121, dirty: true });
    expect(updateTab(s1, 'a', { scroll: 121, dirty: true })).toBe(s1);
    const s2 = updateTab(s1, 'a', { dirty: false });
    expect(getTab(s2, 'a')?.dirty).toBeUndefined();
    expect(updateTab(s, 'nope', { dirty: true })).toBe(s);
  });

  it('togglePinTab переключает pinned', () => {
    let s = openTab(emptyTabsState(), { key: 'a' });
    s = togglePinTab(s, 'a');
    expect(getTab(s, 'a')?.pinned).toBe(true);
    s = togglePinTab(s, 'a');
    expect(getTab(s, 'a')?.pinned).toBeUndefined();
    expect(togglePinTab(s, 'nope')).toBe(s);
  });

  it('renameTabKey обновляет ключ вкладки и ссылки active/splitKey', () => {
    let s = openTab(emptyTabsState(), { key: 'id1', title: 'A' });
    s = openTab(s, { key: 'b', title: 'B' });
    s = toggleSplit(s, 'id1');
    const next = renameTabKey(s, 'id1', 'a.md');
    expect(tabKeys(next)).toEqual(['a.md', 'b']);
    expect(next.splitKey).toBe('a.md');
    expect(renameTabKey(s, 'nope', 'x')).toBe(s);
  });

  it('renameTabKey сливает вкладку, если новый ключ уже открыт', () => {
    let s = openTab(emptyTabsState(), { key: 'a', title: 'A' });
    s = openTab(s, { key: 'b', title: 'B' });
    s = activateTab(s, 'a');
    const next = renameTabKey(s, 'a', 'b');
    expect(tabKeys(next)).toEqual(['b']);
    expect(next.active).toBe('b');
  });
});

describe('tabs: split-просмотр', () => {
  it('toggleSplit включает и выключает вторую панель для неактивной вкладки', () => {
    let s = openTab(emptyTabsState(), { key: 'a' });
    s = openTab(s, { key: 'b' });
    expect(s.active).toBe('b');
    const s1 = toggleSplit(s, 'a');
    expect(s1.splitKey).toBe('a');
    const s2 = toggleSplit(s1, 'a');
    expect(s2.splitKey).toBeNull();
  });

  it('нельзя разделить экран с активной или несуществующей вкладкой', () => {
    const s = openTab(openTab(emptyTabsState(), { key: 'a' }), { key: 'b' });
    expect(toggleSplit(s, 'b')).toBe(s);
    expect(toggleSplit(s, 'nope')).toBe(s);
  });

  it('активация вкладки второй панели меняет панели местами', () => {
    let s = openTab(emptyTabsState(), { key: 'a' });
    s = openTab(s, { key: 'b' });
    s = toggleSplit(s, 'a');
    const next = activateTab(s, 'a');
    expect(next.active).toBe('a');
    expect(next.splitKey).toBe('b');
  });

  it('clearSplit убирает разделение', () => {
    let s = openTab(emptyTabsState(), { key: 'a' });
    s = openTab(s, { key: 'b' });
    const split = toggleSplit(s, 'a');
    expect(clearSplit(split).splitKey).toBeNull();
    expect(clearSplit(s)).toBe(s);
  });
});

describe('tabs: нормализация и восстановление из хранилища', () => {
  it('normalizeTabsState отбрасывает битые элементы и дубликаты', () => {
    const s = normalizeTabsState({
      tabs: [
        { key: 'a', title: 'A' },
        { key: 'a', title: 'Дубль' },
        { key: '' },
        { title: 'без ключа' },
        null,
        { key: 'b', title: '  ', pinned: true, scroll: -5, dirty: 'yes' },
        { key: 'c', title: 'C', scroll: 42.4, dirty: true },
      ],
      active: 'c',
      splitKey: 'a',
    });
    expect(tabKeys(s)).toEqual(['a', 'b', 'c']);
    expect(getTab(s, 'b')).toEqual({ key: 'b', title: 'Без названия', pinned: true });
    expect(getTab(s, 'c')).toMatchObject({ scroll: 42, dirty: true });
    expect(s.active).toBe('c');
    expect(s.splitKey).toBe('a');
  });

  it('normalizeTabsState убирает split с активной вкладки и чинит active', () => {
    const s = normalizeTabsState({
      tabs: [{ key: 'a', title: 'A' }],
      active: 'missing',
      splitKey: 'a',
    });
    expect(s.active).toBe('a');
    expect(s.splitKey).toBeNull();
  });

  it('normalizeTabsState терпит мусор и строку JSON', () => {
    expect(normalizeTabsState(null)).toEqual(emptyTabsState());
    expect(normalizeTabsState('не json')).toEqual(emptyTabsState());
    expect(normalizeTabsState({ tabs: 'nope' })).toEqual(emptyTabsState());
    const parsed = normalizeTabsState(JSON.stringify({ tabs: [{ key: 'x', title: 'X' }] }));
    expect(parsed.active).toBe('x');
  });

  it('лимит вкладок соблюдается при нормализации', () => {
    const many = Array.from({ length: MAX_TABS + 5 }, (_, i) => ({ key: `k${i}`, title: `T${i}` }));
    expect(normalizeTabsState({ tabs: many }).tabs).toHaveLength(MAX_TABS);
  });

  it('saveTabsState/loadTabsState работают через хранилище', () => {
    const map = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (k) => (map.has(k) ? (map.get(k) as string) : null),
      setItem: (k, v) => {
        map.set(k, v);
      },
    };
    let s = openTab(emptyTabsState(), { key: 'a', title: 'A' });
    s = openTab(s, { key: 'b', title: 'B' });
    s = toggleSplit(s, 'a');
    saveTabsState(s, storage);
    expect(map.has(TABS_STORAGE_KEY)).toBe(true);
    const loaded = loadTabsState(storage);
    expect(loaded).toEqual({ tabs: s.tabs, active: 'b', splitKey: 'a' });
  });

  it('loadTabsState терпит отсутствие и поломку данных', () => {
    const empty: StorageLike = { getItem: () => null, setItem: () => {} };
    expect(loadTabsState(empty)).toEqual(emptyTabsState());
    const broken: StorageLike = { getItem: () => '{oops', setItem: () => {} };
    expect(loadTabsState(broken)).toEqual(emptyTabsState());
    expect(loadTabsState(null)).toEqual(emptyTabsState());

    const throwing: StorageLike = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(loadTabsState(throwing)).toEqual(emptyTabsState());
    expect(() => saveTabsState(emptyTabsState(), throwing)).not.toThrow();
  });

  it('parseTabsState и serializeTabsState взаимно обратимы', () => {
    let s = openTab(emptyTabsState(), { key: 'a', title: 'A' });
    s = updateTab(s, 'a', { scroll: 10, dirty: true });
    expect(parseTabsState(serializeTabsState(s))).toEqual(s);
    expect(parseTabsState(null)).toEqual(emptyTabsState());
  });
});

describe('tabs: сверка с доступными страницами', () => {
  it('reconcileTabs убирает исчезнувшие вкладки и переводит id → fileName', () => {
    let s = openTab(emptyTabsState(), { key: 'id1', title: 'Старое имя' });
    s = openTab(s, { key: 'gone', title: 'Удалённая' });
    const pages = [page('id1', 'Новое имя', 'novoe-imya.md')];
    const next = reconcileTabs(s, pages);
    expect(tabKeys(next)).toEqual(['novoe-imya.md']);
    expect(next.active).toBe('novoe-imya.md');
    expect(getTab(next, 'novoe-imya.md')?.title).toBe('Новое имя');
  });

  it('reconcileTabs сохраняет splitKey и сбрасывает его при совпадении с active', () => {
    let s = openTab(emptyTabsState(), { key: 'a', title: 'A' });
    s = openTab(s, { key: 'b', title: 'B' });
    s = toggleSplit(s, 'a');
    const next = reconcileTabs(s, [page('a', 'A'), page('b', 'B')]);
    expect(next.active).toBe('b');
    expect(next.splitKey).toBe('a');
  });

  it('reconcileTabs на пустом состоянии ничего не меняет', () => {
    const s = emptyTabsState();
    expect(reconcileTabs(s, [page('a', 'A')])).toBe(s);
  });
});

describe('tabs: история переходов назад/вперёд', () => {
  it('createNavHistory и navCurrent', () => {
    expect(navCurrent(createNavHistory())).toBeNull();
    expect(navCurrent(createNavHistory('a'))).toBe('a');
    expect(canNavBack(createNavHistory('a'))).toBe(false);
    expect(canNavForward(createNavHistory('a'))).toBe(false);
  });

  it('navPush добавляет переходы и игнорирует повтор текущей страницы', () => {
    let h = createNavHistory();
    h = navPush(h, 'a');
    h = navPush(h, 'b');
    h = navPush(h, 'b');
    h = navPush(h, 'c');
    expect(h.stack).toEqual(['a', 'b', 'c']);
    expect(h.index).toBe(2);
    expect(navCurrent(h)).toBe('c');
    expect(navPush(h, '')).toBe(h);
    expect(navPush(h, 'c')).toBe(h);
  });

  it('navBack/navForward ходят по стеку и не выходят за границы', () => {
    let h = createNavHistory();
    h = navPush(navPush(navPush(h, 'a'), 'b'), 'c');
    const b1 = navBack(h);
    expect(b1?.key).toBe('b');
    expect(canNavBack(b1!.state)).toBe(true);
    expect(canNavForward(b1!.state)).toBe(true);
    const b2 = navBack(b1!.state);
    expect(b2?.key).toBe('a');
    expect(navBack(b2!.state)).toBeNull();

    const f1 = navForward(b2!.state);
    expect(f1?.key).toBe('b');
    const f2 = navForward(f1!.state);
    expect(f2?.key).toBe('c');
    expect(navForward(f2!.state)).toBeNull();
  });

  it('новый переход после отката назад отбрасывает будущие записи', () => {
    let h = navPush(navPush(navPush(createNavHistory(), 'a'), 'b'), 'c');
    const back = navBack(h)!;
    expect(navCurrent(back.state)).toBe('b');
    h = navPush(back.state, 'd');
    expect(h.stack).toEqual(['a', 'b', 'd']);
    expect(h.index).toBe(2);
    expect(canNavForward(h)).toBe(false);
  });

  it('стек ограничен MAX_NAV_STACK записями (до 50)', () => {
    let h = createNavHistory();
    for (let i = 0; i < MAX_NAV_STACK + 20; i++) h = navPush(h, `p${i}`);
    expect(h.stack).toHaveLength(MAX_NAV_STACK);
    expect(h.stack[0]).toBe('p20');
    expect(navCurrent(h)).toBe(`p${MAX_NAV_STACK + 19}`);
    expect(h.index).toBe(MAX_NAV_STACK - 1);
    let steps = 0;
    let cur = h;
    for (let m = navBack(cur); m; m = navBack(cur)) {
      cur = m.state;
      steps++;
    }
    expect(steps).toBe(MAX_NAV_STACK - 1);
  });
});
