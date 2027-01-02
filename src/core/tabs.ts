import { tr } from './i18n';
/**
 * Модель вкладок открытых страниц (P1-02) и истории переходов назад/вперёд (P1-03).
 *
 * Модуль без DOM-зависимостей: все операции — чистые функции над состоянием,
 * поэтому их легко покрывать тестами. Сохранение/загрузка работают с переданным
 * хранилищем (по умолчанию localStorage, если он доступен).
 */
import { keyOf } from './pages';
import type { Page } from './types';

export interface Tab {
  /** Ключ страницы (совпадает с keyOf(page): fileName ?? id). */
  key: string;
  /** Заголовок вкладки (обновляется при переименовании страницы). */
  title: string;
  /** Закреплена ли вкладка (закреплённые не закрываются обычным способом). */
  pinned?: boolean;
  /** Позиция прокрутки редактора (для восстановления при переключении). */
  scroll?: number;
  /** Есть ли несохранённые изменения. */
  dirty?: boolean;
}

export interface TabsState {
  tabs: Tab[];
  /** Ключ активной вкладки (null — вкладок нет, показан старт). */
  active: string | null;
  /** Ключ второй панели (split-просмотр), null — без разделения. */
  splitKey: string | null;
}

export interface TabInput {
  key: string;
  title?: string;
  pinned?: boolean;
}

/** Максимальное число одновременно открытых вкладок. */
export const MAX_TABS = 12;
/** Максимальная длина истории переходов. */
export const MAX_NAV_STACK = 50;
/** Ключ хранения вкладок в localStorage. */
export const TABS_STORAGE_KEY = 'itsnotes.tabs';

const DEFAULT_TITLE = tr("Без названия");

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function emptyTabsState(): TabsState {
  return { tabs: [], active: null, splitKey: null };
}

function cleanTitle(title: unknown): string {
  return typeof title === 'string' && title.trim() ? title.trim() : DEFAULT_TITLE;
}

function sameState(a: TabsState, b: TabsState): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Индекс вкладки по ключу или -1. */
export function tabIndex(state: TabsState, key: string | null | undefined): number {
  if (!key) return -1;
  return state.tabs.findIndex((t) => t.key === key);
}

/** Вкладка по ключу или null. */
export function getTab(state: TabsState, key: string | null | undefined): Tab | null {
  const i = tabIndex(state, key);
  return i >= 0 ? state.tabs[i] : null;
}

/** Активная вкладка или null. */
export function getActiveTab(state: TabsState): Tab | null {
  return getTab(state, state.active);
}

/** Открыта ли страница с данным ключом во вкладке. */
export function isTabOpen(state: TabsState, key: string): boolean {
  return tabIndex(state, key) >= 0;
}

/**
 * Приводит произвольные данные (из localStorage/импорта) к валидному состоянию:
 * отбрасывает битые элементы, дубликаты и лишние вкладки сверх лимита.
 */
export function normalizeTabsState(raw: unknown): TabsState {
  const obj =
    typeof raw === 'string'
      ? (() => {
          try {
            return JSON.parse(raw) as unknown;
          } catch {
            return null;
          }
        })()
      : raw;
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return emptyTabsState();
  const o = obj as Record<string, unknown>;
  const list = Array.isArray(o.tabs) ? o.tabs : [];
  const tabs: Tab[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Record<string, unknown>;
    if (typeof t.key !== 'string') continue;
    const key = t.key.trim();
    if (!key || seen.has(key)) continue;
    if (tabs.length >= MAX_TABS) break;
    seen.add(key);
    const tab: Tab = { key, title: cleanTitle(t.title) };
    if (t.pinned === true) tab.pinned = true;
    if (t.dirty === true) tab.dirty = true;
    if (typeof t.scroll === 'number' && Number.isFinite(t.scroll) && t.scroll >= 0) {
      tab.scroll = Math.round(t.scroll);
    }
    tabs.push(tab);
  }
  let active: string | null = null;
  if (typeof o.active === 'string' && seen.has(o.active)) active = o.active;
  else if (tabs.length) active = tabs[0].key;
  let splitKey: string | null = null;
  if (
    typeof o.splitKey === 'string' &&
    seen.has(o.splitKey) &&
    o.splitKey !== active
  ) {
    splitKey = o.splitKey;
  }
  return { tabs, active, splitKey };
}

/**
 * Открывает вкладку (или активирует уже открытую) и делает её активной.
 * Если достигнут лимит MAX_TABS — вытесняет самую старую незакреплённую
 * неактивную вкладку; если такой нет, состояние не меняется.
 */
export function openTab(state: TabsState, input: TabInput): TabsState {
  const key = (input.key ?? '').trim();
  if (!key) return state;
  const title = cleanTitle(input.title);
  const idx = tabIndex(state, key);
  if (idx >= 0) {
    const cur = state.tabs[idx];
    const nextTitle = input.title && input.title.trim() ? title : cur.title;
    const nextTab: Tab = { ...cur, title: nextTitle };
    if (state.active === key && nextTab.title === cur.title) {
      return state;
    }
    const tabs = [...state.tabs];
    tabs[idx] = nextTab;
    const next: TabsState = { ...state, tabs, active: key };
    if (next.splitKey === key) {
      // Вкладка и так станет активной — разделение с самой собой бессмысленно.
      next.splitKey = state.active && state.active !== key ? state.active : null;
    }
    return sameState(state, next) ? state : next;
  }
  let tabs = [...state.tabs];
  if (tabs.length >= MAX_TABS) {
    const evictIdx = tabs.findIndex(
      (t) => !t.pinned && t.key !== state.active && t.key !== state.splitKey,
    );
    if (evictIdx < 0) return state;
    tabs.splice(evictIdx, 1);
  }
  const tab: Tab = { key, title };
  if (input.pinned) tab.pinned = true;
  tabs.push(tab);
  return { tabs, active: key, splitKey: state.splitKey };
}

/**
 * Обычный переход по странице в активной вкладке: заменяет содержимое активной
 * вкладки на новую страницу (как переход в браузерной вкладке). Если вкладок нет
 * или активная закреплена и не совпадает — открывает новую вкладку.
 */
export function navigateTab(state: TabsState, input: TabInput): TabsState {
  const key = (input.key ?? '').trim();
  if (!key) return state;
  if (state.active === key) {
    return updateTab(state, key, { title: input.title });
  }
  if (tabIndex(state, key) >= 0) {
    const next = activateTab(state, key);
    return input.title ? updateTab(next, key, { title: input.title }) : next;
  }
  const activeIdx = tabIndex(state, state.active);
  if (activeIdx < 0) return openTab(state, input);
  const activeTab = state.tabs[activeIdx];
  if (activeTab.pinned && activeTab.key !== key) return openTab(state, input);
  const title = cleanTitle(input.title);
  const tabs = [...state.tabs];
  tabs[activeIdx] = { key, title };
  const next: TabsState = {
    tabs,
    active: key,
    splitKey: state.splitKey === activeTab.key ? null : state.splitKey,
  };
  return sameState(state, next) ? state : next;
}

/** Активирует вкладку. Если активируется вкладка второй панели — панели меняются местами. */
export function activateTab(state: TabsState, key: string): TabsState {
  if (tabIndex(state, key) < 0) return state;
  if (state.active === key) return state;
  const splitKey =
    state.splitKey === key ? (state.active && state.active !== key ? state.active : null) : state.splitKey;
  return { ...state, active: key, splitKey };
}

/**
 * Закрывает вкладку. Закреплённая вкладка закрывается только с force: true.
 * Если закрывается активная — активной становится соседняя (справа, иначе слева).
 */
export function closeTab(state: TabsState, key: string, opts?: { force?: boolean }): TabsState {
  const idx = tabIndex(state, key);
  if (idx < 0) return state;
  const tab = state.tabs[idx];
  if (tab.pinned && !opts?.force) return state;
  const tabs = state.tabs.filter((t) => t.key !== key);
  let active = state.active;
  if (active === key) {
    const neighbour = tabs[idx] ?? tabs[idx - 1] ?? null;
    active = neighbour ? neighbour.key : null;
  }
  let splitKey = state.splitKey;
  if (splitKey === key) splitKey = null;
  if (splitKey && splitKey === active) splitKey = null;
  return { tabs, active, splitKey };
}

/** Закрывает активную вкладку. */
export function closeActiveTab(state: TabsState, opts?: { force?: boolean }): TabsState {
  return state.active ? closeTab(state, state.active, opts) : state;
}

/** Перемещает вкладку на позицию toIndex (индекс в итоговом списке). */
export function moveTab(state: TabsState, fromKey: string, toIndex: number): TabsState {
  const from = tabIndex(state, fromKey);
  if (from < 0) return state;
  const tabs = [...state.tabs];
  const [moved] = tabs.splice(from, 1);
  const target = Math.max(0, Math.min(tabs.length, Math.round(toIndex)));
  if (target === from) return state;
  tabs.splice(target, 0, moved);
  return { ...state, tabs };
}

/** Переупорядочивает вкладки: перетаскиваемая fromKey встаёт на место toKey. */
export function reorderTabs(state: TabsState, fromKey: string, toKey: string): TabsState {
  const from = tabIndex(state, fromKey);
  const to = tabIndex(state, toKey);
  if (from < 0 || to < 0 || from === to) return state;
  return moveTab(state, fromKey, to);
}

export interface TabPatch {
  title?: string;
  scroll?: number;
  dirty?: boolean;
  pinned?: boolean;
}

/** Обновляет поля вкладки (заголовок, прокрутка, dirty, закрепление). */
export function updateTab(state: TabsState, key: string, patch: TabPatch): TabsState {
  const idx = tabIndex(state, key);
  if (idx < 0) return state;
  const cur = state.tabs[idx];
  const next: Tab = { ...cur };
  let changed = false;
  if (patch.title !== undefined) {
    const title = cleanTitle(patch.title);
    if (title !== cur.title) {
      next.title = title;
      changed = true;
    }
  }
  if (patch.scroll !== undefined && Number.isFinite(patch.scroll)) {
    const scroll = Math.max(0, Math.round(patch.scroll));
    if (scroll !== (cur.scroll ?? 0)) {
      next.scroll = scroll;
      changed = true;
    }
  }
  if (patch.dirty !== undefined && patch.dirty !== (cur.dirty ?? false)) {
    if (patch.dirty) next.dirty = true;
    else delete next.dirty;
    changed = true;
  }
  if (patch.pinned !== undefined && patch.pinned !== (cur.pinned ?? false)) {
    if (patch.pinned) next.pinned = true;
    else delete next.pinned;
    changed = true;
  }
  if (!changed) return state;
  const tabs = [...state.tabs];
  tabs[idx] = next;
  return { ...state, tabs };
}

/** Переключает закрепление вкладки. */
export function togglePinTab(state: TabsState, key: string): TabsState {
  const tab = getTab(state, key);
  if (!tab) return state;
  return updateTab(state, key, { pinned: !tab.pinned });
}

/** Меняет ключ вкладки (например, когда у новой страницы появился fileName). */
export function renameTabKey(state: TabsState, oldKey: string, newKey: string): TabsState {
  const from = tabIndex(state, oldKey);
  if (from < 0 || !newKey || oldKey === newKey) return state;
  const existing = tabIndex(state, newKey);
  const tabs = [...state.tabs];
  const old = tabs[from];
  if (existing >= 0) {
    tabs.splice(from, 1);
  } else {
    tabs[from] = { ...old, key: newKey };
  }
  const active = state.active === oldKey ? newKey : state.active;
  const splitKey = state.splitKey === oldKey ? newKey : state.splitKey;
  return {
    tabs,
    active,
    splitKey: splitKey && splitKey !== active ? splitKey : null,
  };
}

/** Включает/выключает split-просмотр для второй вкладки. */
export function toggleSplit(state: TabsState, key: string): TabsState {
  if (tabIndex(state, key) < 0 || key === state.active) return state;
  const splitKey = state.splitKey === key ? null : key;
  return { ...state, splitKey };
}

/** Сбрасывает split-просмотр. */
export function clearSplit(state: TabsState): TabsState {
  return state.splitKey === null ? state : { ...state, splitKey: null };
}

/** Список ключей открытых вкладок (для проверки/восстановления). */
export function tabKeys(state: TabsState): string[] {
  return state.tabs.map((t) => t.key);
}

/**
 * Синхронизирует вкладки со списком доступных страниц: убирает вкладки,
 * чьих страниц больше нет, и приводит ключи к keyOf(page) (fileName ?? id).
 */
export function reconcileTabs(state: TabsState, pages: Page[]): TabsState {
  if (!state.tabs.length) return state;
  const byKey = new Map<string, Page>();
  const byId = new Map<string, Page>();
  for (const p of pages) {
    byKey.set(keyOf(p), p);
    byId.set(p.id, p);
  }
  const tabs: Tab[] = [];
  const keyMap = new Map<string, string>();
  const seen = new Set<string>();
  for (const t of state.tabs) {
    const page = byKey.get(t.key) ?? byId.get(t.key);
    if (!page) continue;
    const realKey = keyOf(page);
    if (seen.has(realKey)) {
      const prev = keyMap.get(t.key);
      if (prev) keyMap.set(t.key, realKey);
      continue;
    }
    seen.add(realKey);
    if (t.key !== realKey) keyMap.set(t.key, realKey);
    const title = page.title && page.title.trim() ? page.title.trim() : t.title;
    tabs.push({ ...t, key: realKey, title });
  }
  const mapKey = (k: string | null): string | null => {
    if (!k) return null;
    return keyMap.get(k) ?? (seen.has(k) ? k : null);
  };
  let active = mapKey(state.active);
  if (!active) active = tabs.length ? tabs[0].key : null;
  let splitKey = mapKey(state.splitKey);
  if (splitKey === active) splitKey = null;
  return { tabs, active, splitKey };
}

/** Сериализует состояние вкладок для localStorage. */
export function serializeTabsState(state: TabsState): string {
  return JSON.stringify({
    tabs: state.tabs,
    active: state.active,
    splitKey: state.splitKey,
  });
}

/** Разбирает JSON состояния вкладок; при ошибке — пустое состояние. */
export function parseTabsState(raw: string | null): TabsState {
  if (!raw) return emptyTabsState();
  try {
    return normalizeTabsState(JSON.parse(raw) as unknown);
  } catch {
    return emptyTabsState();
  }
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return null;
    return localStorage;
  } catch {
    return null;
  }
}

/** Загружает состояние вкладок из хранилища. */
export function loadTabsState(storage?: StorageLike | null): TabsState {
  const s = storage === undefined ? defaultStorage() : storage;
  if (!s) return emptyTabsState();
  try {
    return parseTabsState(s.getItem(TABS_STORAGE_KEY));
  } catch {
    return emptyTabsState();
  }
}

/** Сохраняет состояние вкладок в хранилище. */
export function saveTabsState(state: TabsState, storage?: StorageLike | null): void {
  const s = storage === undefined ? defaultStorage() : storage;
  if (!s) return;
  try {
    s.setItem(TABS_STORAGE_KEY, serializeTabsState(state));
  } catch {
    /* переполнение/недоступность хранилища — игнорируем */
  }
}

// ——— История переходов назад/вперёд (P1-03) ———

export interface NavHistoryState {
  /** Стек ключей страниц (старые → новые). */
  stack: string[];
  /** Индекс текущей позиции в стеке (-1 — пусто). */
  index: number;
}

export interface NavMove {
  state: NavHistoryState;
  key: string;
}

/** Создаёт историю переходов (с необязательной начальной страницей). */
export function createNavHistory(initial?: string): NavHistoryState {
  if (initial) return { stack: [initial], index: 0 };
  return { stack: [], index: -1 };
}

/** Текущий ключ истории или null. */
export function navCurrent(state: NavHistoryState): string | null {
  if (state.index < 0 || state.index >= state.stack.length) return null;
  return state.stack[state.index];
}

/** Можно ли перейти назад. */
export function canNavBack(state: NavHistoryState): boolean {
  return state.index > 0;
}

/** Можно ли перейти вперёд. */
export function canNavForward(state: NavHistoryState): boolean {
  return state.index >= 0 && state.index < state.stack.length - 1;
}

/**
 * Добавляет переход в историю. Повтор текущей страницы игнорируется;
 * «будущие» записи после отката назад отбрасываются; стек ограничен MAX_NAV_STACK.
 */
export function navPush(state: NavHistoryState, key: string): NavHistoryState {
  const k = (key ?? '').trim();
  if (!k) return state;
  if (navCurrent(state) === k) return state;
  const base = state.index >= 0 ? state.stack.slice(0, state.index + 1) : [];
  base.push(k);
  let stack = base;
  if (stack.length > MAX_NAV_STACK) {
    stack = stack.slice(stack.length - MAX_NAV_STACK);
  }
  return { stack, index: stack.length - 1 };
}

/** Шаг назад по истории; null, если назад идти некуда. */
export function navBack(state: NavHistoryState): NavMove | null {
  if (!canNavBack(state)) return null;
  const index = state.index - 1;
  return { state: { stack: state.stack, index }, key: state.stack[index] };
}

/** Шаг вперёд по истории; null, если вперёд идти некуда. */
export function navForward(state: NavHistoryState): NavMove | null {
  if (!canNavForward(state)) return null;
  const index = state.index + 1;
  return { state: { stack: state.stack, index }, key: state.stack[index] };
}
