import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useModal } from './Modal';

export interface PaletteCommand {
  id: string;
  title: string;
  hint?: string;
  group?: string;
  keywords?: string;
  /** Путь по разделам меню, например «Вид → Тема». */
  path?: string;
  /** Клавиши быстрого вызова, например «Ctrl+Shift+B». */
  keys?: string;
  run: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  commands: PaletteCommand[];
  onClose: () => void;
}

const DEFAULT_GROUP = tr("Действия");

interface PaletteGroup {
  label: string;
  items: { cmd: PaletteCommand; idx: number }[];
}

function matches(cmd: PaletteCommand, q: string): boolean {
  if (q === '') return true;
  const hay = [
    cmd.title,
    cmd.hint ?? '',
    cmd.keywords ?? '',
    cmd.group ?? '',
    cmd.path ?? '',
    cmd.keys ?? '',
  ]
    .join('\n')
    .toLowerCase();
  return hay.includes(q);
}

export function CommandPalette({ open, commands, onClose }: CommandPaletteProps): JSX.Element | null {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    setQuery('');
    setActive(0);
    return undefined;
  }, [open]);

  const { panelRef, dialogProps } = useModal<HTMLDivElement>({
    open,
    onClose,
    label: tr("Палитра команд"),
    initialFocusRef: inputRef,
    focusDelay: 20,
  });

  const q = query.trim().toLowerCase();
  const filtered = commands.filter((cmd) => matches(cmd, q));

  // Группы в порядке первого появления совпадающей команды.
  const groups: PaletteGroup[] = [];
  const byLabel = new Map<string, PaletteGroup>();
  filtered.forEach((cmd, idx) => {
    const label = cmd.group ?? DEFAULT_GROUP;
    let group = byLabel.get(label);
    if (!group) {
      group = { label, items: [] };
      byLabel.set(label, group);
      groups.push(group);
    }
    group.items.push({ cmd, idx });
  });

  const activeIdx = filtered.length === 0 ? 0 : Math.min(active, filtered.length - 1);

  const pick = (i: number) => {
    const cmd = filtered[i];
    if (!cmd) return;
    setActive(i);
    cmd.run();
    onClose();
  };

  // Прокрутка активного пункта в видимую область списка.
  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-palette-idx="${activeIdx}"]`);
    try {
      el?.scrollIntoView?.({ block: 'nearest' });
    } catch {
      // Метод может отсутствовать в тестовом окружении — не критично.
    }
  }, [activeIdx, open, q]);

  if (!open) return null;

  const optId = (idx: number) => `palette-opt-${idx}`;
  const activeDesc = filtered.length > 0 ? optId(activeIdx) : undefined;
  const onKeyDown = (e: JSX.TargetedKeyboardEvent<HTMLInputElement>) => {
    const len = filtered.length;
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (len > 0) setActive((activeIdx + 1) % len);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (len > 0) setActive((activeIdx - 1 + len) % len);
    } else if (e.key === 'Home') {
      e.preventDefault();
      if (len > 0) setActive(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      if (len > 0) setActive(len - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(activeIdx);
    }
  };

  return (
    <div class="search-backdrop" onMouseDown={onClose}>
      <div
        ref={panelRef}
        class="search palette"
        tabIndex={-1}
        {...dialogProps}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          class="palette__input"
          type="text"
          role="combobox"
          aria-expanded={filtered.length > 0}
          aria-controls="palette-listbox"
          aria-autocomplete="list"
          aria-activedescendant={activeDesc}
          placeholder={tr("Команда или действие…")}
          aria-label={tr("Команда или действие")}
          value={query}
          onInput={(e) => {
            setQuery(e.currentTarget.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />

        <div
          class="palette__list"
          id="palette-listbox"
          role="listbox"
          aria-label={tr("Команды")}
          ref={listRef}
        >
          {filtered.length === 0 && <div class="palette__empty">{tr("Ничего не найдено")}</div>}

          {groups.map((group) => (
            <div key={group.label} class="palette__section" role="group" aria-label={group.label}>
              <div class="palette__group">{group.label}</div>
              {group.items.map(({ cmd, idx }) => (
                <button
                  type="button"
                  key={cmd.id}
                  id={optId(idx)}
                  role="option"
                  aria-selected={idx === activeIdx}
                  data-palette-idx={idx}
                  class={idx === activeIdx ? 'palette__item is-active' : 'palette__item'}
                  tabIndex={-1}
                  onMouseEnter={() => setActive(idx)}
                  onClick={() => pick(idx)}
                >
                  <span class="palette__item-main">
                    <span class="palette__item-title">{cmd.title}</span>
                    {cmd.path && <span class="palette__item-path">{cmd.path}</span>}
                  </span>
                  {cmd.keys ? (
                    <kbd class="palette__item-keys">{cmd.keys}</kbd>
                  ) : (
                    cmd.hint && <span class="palette__item-hint">{cmd.hint}</span>
                  )}
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
