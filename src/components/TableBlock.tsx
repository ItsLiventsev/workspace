import { useState } from 'preact/hooks';
import {
  addColumn,
  addRow,
  alignLabel,
  cycleAlign,
  removeColumn,
  removeRow,
  serializeTable,
  setCell,
  tableModel,
  visibleRowIndices,
} from '../core/table';
import type { TableAlign } from '../core/render';

export interface TableBlockProps {
  text: string;
  onChange: (text: string) => void;
}

const ALIGN_CLASS: Record<TableAlign, string> = {
  '': 'table-grid__cell--left',
  left: 'table-grid__cell--left',
  center: 'table-grid__cell--center',
  right: 'table-grid__cell--right',
};

/** Визуальный редактор markdown-таблицы: сетка, столбцы/строки, выравнивание, фильтры, сортировка. */
export function TableBlock({ text, onChange }: TableBlockProps) {
  const model = tableModel(text);
  const [filters, setFilters] = useState<Record<number, string>>({});
  const [sort, setSort] = useState<{ col: number; dir: 'asc' | 'desc' } | null>(null);
  const [active, setActive] = useState<{ row: number; col: number } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [striped, setStriped] = useState(true);
  const [dense, setDense] = useState(false);
  const [sticky, setSticky] = useState(true);
  const [maxHeight, setMaxHeight] = useState('420');

  const commit = (next: ReturnType<typeof tableModel>) => onChange(serializeTable(next));
  const activeCol = active ? active.col : -1;
  const activeRow = active ? active.row : -1;
  const filtersActive = Object.values(filters).some((v) => v.trim() !== '');
  const order = visibleRowIndices(model, filters, sort);

  const toggleSort = (col: number) => {
    setSort((s) =>
      s && s.col === col ? { col, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { col, dir: 'asc' },
    );
  };

  const cycleColAlign = (col: number) => {
    commit(setAlignCol(model, col));
  };

  const setAlignCol = (m: typeof model, col: number) => {
    return { ...m, align: m.align.map((a, i) => (i === col ? cycleAlign(a) : a)) };
  };

  const clearFilters = () => {
    setFilters({});
    setSort(null);
  };

  return (
    <div class="table-block">
      <div class="table-block__bar" role="toolbar" aria-label="Таблица">
        <button
          type="button"
          class="table-block__btn"
          title="Добавить строку"
          onClick={() => commit(addRow(model))}
        >
          + строка
        </button>
        <button
          type="button"
          class="table-block__btn"
          title="Добавить столбец"
          onClick={() => commit(addColumn(model))}
        >
          + столбец
        </button>
        <button
          type="button"
          class="table-block__btn"
          title="Удалить столбец, где стоит курсор"
          disabled={activeCol < 0}
          onClick={() => {
            if (activeCol < 0) return;
            commit(removeColumn(model, activeCol));
            setActive(null);
          }}
        >
          − столбец
        </button>
        <button
          type="button"
          class="table-block__btn"
          title="Удалить строку, где стоит курсор"
          disabled={activeRow < 0}
          onClick={() => {
            if (activeRow < 0) return;
            commit(removeRow(model, activeRow));
            setActive(null);
          }}
        >
          − строка
        </button>
        <button
          type="button"
          class="table-block__btn"
          title="Выравнивание активного столбца"
          disabled={activeCol < 0}
          onClick={() => cycleColAlign(activeCol)}
        >
          Выравн.: {activeCol >= 0 ? alignLabel(model.align[activeCol] ?? '' as TableAlign) : '·'}
        </button>
        {filtersActive && (
          <button type="button" class="table-block__btn" onClick={clearFilters}>
            Сбросить фильтры
          </button>
        )}
        <span class="table-block__spacer" />
        <button
          type="button"
          class={settingsOpen ? 'table-block__btn is-active' : 'table-block__btn'}
          aria-pressed={settingsOpen}
          onClick={() => setSettingsOpen((v) => !v)}
        >
          Настройки
        </button>
      </div>

      {settingsOpen && (
        <div class="table-block__settings">
          <label class="table-block__opt">
            <input
              type="checkbox"
              checked={striped}
              onChange={(e) => setStriped(e.currentTarget.checked)}
            />
            Чередование строк
          </label>
          <label class="table-block__opt">
            <input
              type="checkbox"
              checked={dense}
              onChange={(e) => setDense(e.currentTarget.checked)}
            />
            Компактная плотность
          </label>
          <label class="table-block__opt">
            <input
              type="checkbox"
              checked={sticky}
              onChange={(e) => setSticky(e.currentTarget.checked)}
            />
            Закрепить шапку
          </label>
          <label class="table-block__opt">
            Высота прокрутки
            <select
              value={maxHeight}
              onChange={(e) => setMaxHeight(e.currentTarget.value)}
            >
              <option value="240">Низкая</option>
              <option value="420">Средняя</option>
              <option value="640">Высокая</option>
              <option value="0">Без ограничения</option>
            </select>
          </label>
        </div>
      )}

      <div
        class="table-scroll"
        style={maxHeight === '0' ? undefined : { maxHeight: `${maxHeight}px` }}
      >
        <table
          class={
            'table-grid' +
            (striped ? ' is-striped' : '') +
            (dense ? ' is-dense' : '') +
            (sticky ? ' is-sticky' : '')
          }
        >
          <thead>
            <tr>
              {model.header.map((h, ci) => (
                <th key={ci} class={ALIGN_CLASS[(model.align[ci] ?? '') as TableAlign]}>
                  <div class="table-grid__head">
                    <input
                      class="table-grid__head-input"
                      value={h}
                      placeholder={`Столбец ${ci + 1}`}
                      aria-label={`Заголовок столбца ${ci + 1}`}
                      onInput={(e) => commit(setCell(model, -1, ci, e.currentTarget.value))}
                      onFocus={() => setActive({ row: -1, col: ci })}
                    />
                    <button
                      type="button"
                      class={sort && sort.col === ci ? 'table-grid__sort is-active' : 'table-grid__sort'}
                      title="Сортировать по столбцу"
                      onClick={() => toggleSort(ci)}
                    >
                      {sort && sort.col === ci ? (sort.dir === 'asc' ? '▲' : '▼') : '↕'}
                    </button>
                    <button
                      type="button"
                      class="table-grid__align"
                      title="Переключить выравнивание столбца"
                      onClick={() => cycleColAlign(ci)}
                    >
                      {alignLabel((model.align[ci] ?? '') as TableAlign)}
                    </button>
                  </div>
                  <input
                    class="table-grid__filter"
                    value={filters[ci] ?? ''}
                    placeholder="Фильтр…"
                    aria-label={`Фильтр по столбцу ${ci + 1}`}
                    onInput={(e) =>
                      setFilters((f) => ({ ...f, [ci]: e.currentTarget.value }))
                    }
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {order.map((ri) => {
              const row = model.rows[ri];
              return (
                <tr key={ri}>
                  {model.header.map((_, ci) => (
                    <td key={ci} class={ALIGN_CLASS[(model.align[ci] ?? '') as TableAlign]}>
                      <input
                        class="table-grid__cell"
                        value={row[ci] ?? ''}
                        aria-label={`Ячейка ${ri + 1}, ${ci + 1}`}
                        onInput={(e) => commit(setCell(model, ri, ci, e.currentTarget.value))}
                        onFocus={() => setActive({ row: ri, col: ci })}
                      />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        {order.length === 0 && (
          <div class="table-grid__empty">
            {model.rows.length === 0
              ? 'Строк нет — нажмите «+ строка».'
              : 'Нет строк, подходящих под фильтр.'}
          </div>
        )}
      </div>

      <div class="table-block__foot">
        <span>
          {model.rows.length} {plural(model.rows.length, 'строка', 'строки', 'строк')} ·{' '}
          {model.header.length} {plural(model.header.length, 'столбец', 'столбца', 'столбцов')}
        </span>
        {filtersActive && (
          <span>
            {' '}
            · показано {order.length} из {model.rows.length}
          </span>
        )}
      </div>
    </div>
  );
}

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}
