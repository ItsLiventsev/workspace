import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import {
  addProperty,
  addRow,
  DB_VIEW_LABELS,
  deleteRow,
  filterRows,
  formatCell,
  groupRows,
  monthMatrix,
  rowsByDate,
  sortRows,
  titlePropOf,
  updateCell,
} from '../core/db';
import type { Database, DbCellValue, DbGroup, DbProperty, DbRow, DbView } from '../core/db';

export interface DatabaseBlockProps {
  db: Database;
  onChange: (next: Database) => void;
}

const MONTHS = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь',
];

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

/** Подпись строки, у которой не заполнено свойство-заголовок. */
const FALLBACK_TITLE = 'Без названия';

/** id первого свойства указанного типа ('' — если такого свойства нет). */
function firstPropId(db: Database, type: DbProperty['type']): string {
  return db.properties.find((prop) => prop.type === type)?.id ?? '';
}

/** Текстовое представление значения ячейки (null/undefined → пустая строка). */
function toText(value: DbCellValue): string {
  return value === null || value === undefined ? '' : String(value);
}

/** Заголовок строки: значение свойства-заголовка представления или «Без названия». */
function cellTitle(db: Database, view: DbView, row: DbRow): string {
  const prop = titlePropOf(db, view);
  const text = formatCell(prop, row.cells[prop.id]).trim();
  return text || FALLBACK_TITLE;
}

/** Непустые значения ячеек строки (кроме свойства-заголовка) для карточек и списков. */
function metaCells(
  db: Database,
  view: DbView,
  row: DbRow,
  onlySelectAndDate: boolean,
): Array<{ id: string; text: string }> {
  const titleId = titlePropOf(db, view).id;
  const out: Array<{ id: string; text: string }> = [];
  for (const prop of db.properties) {
    if (prop.id === titleId) continue;
    if (onlySelectAndDate && prop.type !== 'select' && prop.type !== 'date') continue;
    const text = formatCell(prop, row.cells[prop.id]).trim();
    if (text) out.push({ id: prop.id, text });
  }
  return out;
}

interface DbCardProps {
  db: Database;
  view: DbView;
  row: DbRow;
  /** true — только статус и дата (доска), false — все непустые свойства (галерея). */
  summaryOnly: boolean;
}

/** Карточка записи для представлений «Доска» и «Галерея». */
function DbCard({ db, view, row, summaryOnly }: DbCardProps): JSX.Element {
  const meta = metaCells(db, view, row, summaryOnly);
  return (
    <div class="db__card">
      <div class="db__card-title">{cellTitle(db, view, row)}</div>
      {meta.length > 0 && (
        <div class="db__card-meta">
          {meta.map((cell) => (
            <span key={cell.id} class="db__chip">
              {cell.text}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Разбирает строку «a, b, c» в массив непустых значений (пустой ввод → null). */
function parseMulti(text: string): string[] | null {
  const parts = text
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');
  return parts.length > 0 ? parts : null;
}

interface MultiEditorProps {
  value: DbCellValue;
  label: string;
  onCommit: (value: DbCellValue) => void;
}

/**
 * Поле свойства типа 'multi': значения вводятся через запятую.
 * Черновик хранится локально, чтобы «, » не «съедались» немедленной нормализацией,
 * а в базу при каждом вводе уходит массив строк (или null для пустого значения).
 */
function MultiEditor({ value, label, onCommit }: MultiEditorProps): JSX.Element {
  const [draft, setDraft] = useState(() =>
    Array.isArray(value) ? value.join(', ') : toText(value),
  );

  return (
    <input
      type="text"
      class="db__input"
      aria-label={label}
      placeholder="через запятую"
      value={draft}
      onInput={(e) => {
        const text = e.currentTarget.value;
        setDraft(text);
        onCommit(parseMulti(text));
      }}
      onBlur={() => {
        const parts = parseMulti(draft);
        setDraft(parts ? parts.join(', ') : '');
      }}
    />
  );
}

interface CellEditorProps {
  db: Database;
  row: DbRow;
  prop: DbProperty;
  /** Заголовок строки для aria-label. */
  rowLabel: string;
  onChange: (next: Database) => void;
}

/** Редактор одной ячейки таблицы: контролируемый элемент по типу свойства. */
function CellEditor({ db, row, prop, rowLabel, onChange }: CellEditorProps): JSX.Element {
  const value = row.cells[prop.id];
  const label = `${prop.name}: ${rowLabel}`;
  const commit = (next: DbCellValue) => onChange(updateCell(db, row.id, prop.id, next));

  switch (prop.type) {
    case 'checkbox':
      return (
        <input
          type="checkbox"
          class="db__check"
          aria-label={label}
          checked={Boolean(value)}
          onChange={(e) => commit(e.currentTarget.checked)}
        />
      );

    case 'select': {
      const current = typeof value === 'string' ? value : '';
      const options = prop.options ?? [];
      return (
        <select
          class="db__input db__select"
          aria-label={label}
          value={current}
          onChange={(e) => commit(e.currentTarget.value || null)}
        >
          <option value="">—</option>
          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
          {current !== '' && !options.includes(current) && (
            <option value={current}>{current}</option>
          )}
        </select>
      );
    }

    case 'multi':
      return <MultiEditor value={value} label={label} onCommit={commit} />;

    case 'date': {
      const iso = typeof value === 'string' ? value.trim().slice(0, 10) : '';
      return (
        <input
          type="date"
          class="db__input"
          aria-label={label}
          value={iso}
          onChange={(e) => commit(e.currentTarget.value || null)}
        />
      );
    }

    case 'number': {
      const text = value === null || value === undefined ? '' : String(value);
      return (
        <input
          type="number"
          class="db__input"
          aria-label={label}
          value={text}
          onInput={(e) => {
            const raw = e.currentTarget.value;
            if (raw.trim() === '') {
              commit(null);
              return;
            }
            const num = Number(raw);
            if (!Number.isNaN(num)) commit(num);
          }}
        />
      );
    }

    case 'url':
      return (
        <input
          type="text"
          class="db__input"
          inputMode="url"
          aria-label={label}
          placeholder="https://…"
          value={toText(value)}
          onInput={(e) => commit(e.currentTarget.value || null)}
        />
      );

    case 'text':
    default:
      return (
        <input
          type="text"
          class="db__input"
          aria-label={label}
          value={toText(value)}
          onInput={(e) => commit(e.currentTarget.value || null)}
        />
      );
  }
}

export function DatabaseBlock({ db, onChange }: DatabaseBlockProps): JSX.Element {
  const [query, setQuery] = useState('');
  const [calendar, setCalendar] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  const activeView = db.views.find((item) => item.id === db.activeView) ?? db.views[0];
  const view: DbView = activeView ?? {
    id: '__table',
    name: DB_VIEW_LABELS.table,
    type: 'table',
  };

  // Фильтр и сортировка общие для всех представлений.
  const filtered = query.trim() ? filterRows(db, query) : db.rows;
  const sortProp = view.sortProp ? db.properties.find((prop) => prop.id === view.sortProp) : undefined;
  const rows = sortProp ? sortRows(filtered, sortProp, view.sortDir ?? 'asc') : filtered;
  const shownIds = new Set(rows.map((row) => row.id));

  /** Группы по свойству с учётом фильтра; пустые колонки-группы остаются видны. */
  const groupsFor = (propId: string): DbGroup[] =>
    groupRows(db, propId).map((group) => ({
      ...group,
      rows: group.rows.filter((row) => shownIds.has(row.id)),
    }));

  const renderTable = (): JSX.Element => (
    <table class="db__table">
      <thead>
        <tr>
          {db.properties.map((prop) => (
            <th key={prop.id} scope="col">
              {prop.name || 'Свойство'}
            </th>
          ))}
          <th scope="col" class="db__th-actions" aria-label="Действия" />
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const rowLabel = cellTitle(db, view, row);
          return (
            <tr key={row.id}>
              {db.properties.map((prop) => (
                <td key={prop.id}>
                  <CellEditor
                    db={db}
                    row={row}
                    prop={prop}
                    rowLabel={rowLabel}
                    onChange={onChange}
                  />
                </td>
              ))}
              <td class="db__td-actions">
                <button
                  type="button"
                  class="db__del"
                  aria-label={`Удалить запись «${rowLabel}»`}
                  title="Удалить запись"
                  onClick={() => onChange(deleteRow(db, row.id))}
                >
                  ×
                </button>
              </td>
            </tr>
          );
        })}
        {rows.length === 0 && (
          <tr>
            <td class="db__empty" colSpan={Math.max(1, db.properties.length + 1)}>
              {query.trim() ? 'Ничего не найдено' : 'Нет записей'}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );

  const renderBoard = (): JSX.Element => {
    const groups = groupsFor(view.groupBy || firstPropId(db, 'select'));
    return (
      <div class="db__board">
        {groups.map((group) => (
          <div key={group.id} class="db__col">
            <div class="db__col-head">
              <span class="db__col-title">{group.label}</span>
              <span class="db__count">{group.rows.length}</span>
            </div>
            {group.rows.map((row) => (
              <DbCard key={row.id} db={db} view={view} row={row} summaryOnly />
            ))}
          </div>
        ))}
        {groups.length === 0 && <div class="db__empty">Нет записей</div>}
      </div>
    );
  };

  const renderList = (): JSX.Element => (
    <div class="db__list">
      {rows.map((row) => {
        const meta = metaCells(db, view, row, true);
        return (
          <div key={row.id} class="db__row">
            <span class="db__row-title">{cellTitle(db, view, row)}</span>
            {meta.length > 0 && (
              <span class="db__row-meta">{meta.map((cell) => cell.text).join(' · ')}</span>
            )}
          </div>
        );
      })}
      {rows.length === 0 && <div class="db__empty">Нет записей</div>}
    </div>
  );

  const renderGallery = (): JSX.Element => (
    <div class="db__grid">
      {rows.map((row) => (
        <DbCard key={row.id} db={db} view={view} row={row} summaryOnly={false} />
      ))}
      {rows.length === 0 && <div class="db__empty">Нет записей</div>}
    </div>
  );

  const shiftMonth = (delta: number): void =>
    setCalendar((prev) => {
      const next = prev.month + delta;
      return {
        year: prev.year + Math.floor(next / 12),
        month: ((next % 12) + 12) % 12,
      };
    });

  const renderCalendar = (): JSX.Element => {
    const datePropId = view.dateProp || firstPropId(db, 'date');
    const dateProp = db.properties.find((prop) => prop.id === datePropId);
    const byDate = rowsByDate(
      db,
      rows.map((row) => row.id),
      datePropId,
    );
    const days = monthMatrix(calendar.year, calendar.month).reduce<Array<string | null>>(
      (acc, week) => acc.concat(week),
      [],
    );

    return (
      <div class="db__calendar">
        <div class="db__cal-head">
          <div class="db__cal-title">
            {MONTHS[calendar.month]} {calendar.year}
          </div>
          <div class="db__cal-nav">
            <button
              type="button"
              class="db__nav"
              aria-label="Предыдущий месяц"
              onClick={() => shiftMonth(-1)}
            >
              ‹
            </button>
            <button
              type="button"
              class="db__nav"
              aria-label="Следующий месяц"
              onClick={() => shiftMonth(1)}
            >
              ›
            </button>
          </div>
        </div>
        {!dateProp && <div class="db__hint">В базе нет свойства с датой</div>}
        <div class="db__cal-weekdays">
          {WEEKDAYS.map((day) => (
            <div key={day} class="db__cal-wd">
              {day}
            </div>
          ))}
        </div>
        <div class="db__cal-grid">
          {days.map((iso, index) => {
            if (!iso) {
              return <div key={`empty-${index}`} class="db__day is-empty" />;
            }
            const dayRows = byDate[iso] ?? [];
            return (
              <div key={iso} class="db__day">
                <div class="db__day-num">{Number(iso.slice(8, 10))}</div>
                {dayRows.map((row) => {
                  const title = cellTitle(db, view, row);
                  return (
                    <div key={row.id} class="db__day-row" title={title}>
                      {title}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderChart = (): JSX.Element => {
    const groups = groupsFor(view.groupBy || firstPropId(db, 'select'));
    const width = 320;
    const height = 160;
    const padX = 10;
    const padTop = 18;
    const padBottom = 28;
    const plotHeight = height - padTop - padBottom;
    const maxCount = groups.reduce((max, group) => Math.max(max, group.rows.length), 1);
    const slot = groups.length > 0 ? (width - padX * 2) / groups.length : 0;
    const barWidth = Math.min(44, Math.max(6, slot * 0.6));

    return (
      <div class="db__chart-wrap">
        <svg viewBox="0 0 320 160" class="db__chart" role="img" aria-label="Диаграмма по группам">
          <line
            x1={padX}
            y1={height - padBottom}
            x2={width - padX}
            y2={height - padBottom}
            class="db__chart-axis"
          />
          {groups.map((group, index) => {
            const count = group.rows.length;
            const barHeight = (count / maxCount) * plotHeight;
            const x = padX + index * slot + (slot - barWidth) / 2;
            const y = height - padBottom - barHeight;
            const label = group.label.length > 8 ? `${group.label.slice(0, 8)}…` : group.label;
            return (
              <g key={group.id}>
                <rect
                  x={x}
                  y={y}
                  width={barWidth}
                  height={Math.max(0, barHeight)}
                  rx={2}
                  class="db__chart-bar"
                />
                {count > 0 && (
                  <text x={x + barWidth / 2} y={y - 4} text-anchor="middle" class="db__chart-val">
                    {count}
                  </text>
                )}
                <text
                  x={x + barWidth / 2}
                  y={height - 8}
                  text-anchor="middle"
                  class="db__chart-label"
                >
                  {label}
                </text>
              </g>
            );
          })}
          {groups.length === 0 && (
            <text x={160} y={80} text-anchor="middle" class="db__chart-label">
              Нет данных
            </text>
          )}
        </svg>
      </div>
    );
  };

  const renderView = (): JSX.Element => {
    switch (view.type) {
      case 'table':
        return renderTable();
      case 'board':
        return renderBoard();
      case 'list':
        return renderList();
      case 'gallery':
        return renderGallery();
      case 'calendar':
        return renderCalendar();
      case 'chart':
        return renderChart();
      default:
        return renderList();
    }
  };

  return (
    <div class="db">
      <div class="db__head">
        <input
          type="text"
          class="db__name"
          aria-label="Название базы"
          placeholder="Название базы"
          value={db.name}
          onInput={(e) => onChange({ ...db, name: e.currentTarget.value })}
        />
        <div class="db__tabs" role="tablist" aria-label="Представления">
          {db.views.map((item) => {
            const typeLabel = DB_VIEW_LABELS[item.type] ?? item.type;
            const name = item.name.trim();
            const label = name && name !== typeLabel ? `${typeLabel} · ${name}` : typeLabel;
            const isActive = item.id === activeView?.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                class={isActive ? 'db__tab is-active' : 'db__tab'}
                onClick={() => onChange({ ...db, activeView: item.id })}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div class="db__toolbar">
        <input
          type="search"
          class="db__search"
          aria-label="Фильтр записей"
          placeholder="Фильтр записей…"
          value={query}
          onInput={(e) => setQuery(e.currentTarget.value)}
        />
        <button
          type="button"
          class="db__btn"
          onClick={() => onChange(addProperty(db, 'Свойство', 'text'))}
        >
          + Свойство
        </button>
      </div>

      <div class="db__body">{renderView()}</div>

      <div class="db__foot">
        <button type="button" class="db__btn db__add-row" onClick={() => onChange(addRow(db))}>
          + Запись
        </button>
      </div>
    </div>
  );
}
