import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { rovingIndexForKey } from '../core/a11y';
import { ConfirmDialog } from './ConfirmDialog';
import type { Database } from '../core/db';
import { DB2_VIEW_LABELS, buildFormFields, feedItems } from '../core/db2ui';
import {
  FILTER_OPS,
  STAT_OPTIONS,
  addColumn,
  addRow,
  addView,
  columnStatistics,
  currentView,
  dbToUi,
  deleteRow,
  effectiveCellValue,
  exportViewCsv,
  formatCellValue,
  groupModelRows,
  importCsvToModel,
  monthGrid,
  removeColumn,
  removeTemplate,
  removeViewFromModel,
  rowsByDateMap,
  rowsForView,
  saveRowValues,
  setActiveView,
  templateFromRow,
  updateCell,
  updateColumn,
  updateModelName,
  updateView,
  updateViewFilterQuery,
  uiToDb,
  visibleColumns,
} from '../core/db2ui';
import type {
  Db2CellValue,
  Db2Column,
  Db2FilterCond,
  Db2PropType,
  Db2RelatedTable,
  Db2Row,
  Db2UiModel,
  Db2ViewType,
  DbViewConfig,
} from '../core/db2ui';
import { DB_PROP_TYPES, DB2_VIEW_TYPES } from '../core/db2';
import type { FormField } from '../core/db2';

export interface DatabaseBlockProps {
  db: Database;
  /** Таблицы других баз vault для cross-base lookup (имя/id → строки и колонки). */
  related?: Record<string, Db2RelatedTable>;
  onChange: (next: Database) => void;
}

const MONTHS = [
  tr("Январь"), tr("Февраль"), tr("Март"), tr("Апрель"), tr("Май"), tr("Июнь"),
  tr("Июль"), tr("Август"), tr("Сентябрь"), tr("Октябрь"), tr("Ноябрь"), tr("Декабрь"),
];
const WEEKDAYS = [tr("Пн"), tr("Вт"), tr("Ср"), tr("Чт"), tr("Пт"), tr("Сб"), tr("Вс")];
/** Подпись строки, у которой не заполнено свойство-заголовок. */
const FALLBACK_TITLE = tr("Без названия");

/** Колонка-заголовок записи для представления. */
function titleColFor(model: Db2UiModel, view?: DbViewConfig | null): Db2Column | undefined {
  if (view?.titleProp) {
    const byId = model.columns.find((col) => col.id === view.titleProp);
    if (byId) return byId;
  }
  return model.columns.find((col) => col.type === 'text') ?? model.columns[0];
}

/** Заголовок строки: значение свойства-заголовка или «Без названия». */
function cellTitle(model: Db2UiModel, view: DbViewConfig | undefined, row: Db2Row): string {
  const col = titleColFor(model, view);
  if (!col) return FALLBACK_TITLE;
  const text = formatCellValue(col, effectiveCellValue(row, col)).trim();
  return text || FALLBACK_TITLE;
}

/** Непустые значения ячеек строки (кроме заголовка) для карточек и списков. */
function metaCells(
  model: Db2UiModel,
  view: DbViewConfig | undefined,
  row: Db2Row,
  onlySelectAndDate: boolean,
): Array<{ id: string; text: string }> {
  const titleId = titleColFor(model, view)?.id;
  const out: Array<{ id: string; text: string }> = [];
  for (const col of model.columns) {
    if (col.id === titleId) continue;
    if (onlySelectAndDate && col.type !== 'select' && col.type !== 'date') continue;
    const text = formatCellValue(col, effectiveCellValue(row, col)).trim();
    if (text) out.push({ id: col.id, text });
  }
  return out;
}

/** id первой колонки из списка допустимых типов. */
function firstColId(model: Db2UiModel, types: Db2PropType[]): string {
  return model.columns.find((col) => types.includes(col.type))?.id ?? '';
}

/** Разбирает строку «a, b, c» в массив непустых значений. */
function parseList(text: string): string[] {
  return text.split(',').map((part) => part.trim()).filter((part) => part !== '');
}

interface DbCardProps {
  model: Db2UiModel;
  view: DbViewConfig | undefined;
  row: Db2Row;
  /** true — только статус и дата (доска), false — все непустые свойства (галерея). */
  summaryOnly: boolean;
}

/** Карточка записи для представлений «Доска» и «Галерея». */
function DbCard({ model, view, row, summaryOnly }: DbCardProps): JSX.Element {
  const meta = metaCells(model, view, row, summaryOnly);
  return (
    <div class="db__card">
      <div class="db__card-title">{cellTitle(model, view, row)}</div>
      {meta.length > 0 && (
        <div class="db__card-meta">
          {meta.map((cell) => <span key={cell.id} class="db__chip">{cell.text}</span>)}
        </div>
      )}
    </div>
  );
}

interface MultiInputProps {
  value: Db2CellValue;
  label: string;
  placeholder: string;
  onCommit: (value: Db2CellValue) => void;
}

/**
 * Поле для списка/файлов: значения вводятся через запятую.
 * Черновик хранится локально, чтобы «, » не «съедались» немедленной нормализацией.
 */
function MultiInput({ value, label, placeholder, onCommit }: MultiInputProps): JSX.Element {
  const [draft, setDraft] = useState(() =>
    Array.isArray(value)
      ? value.join(', ')
      : value === null || value === undefined
        ? ''
        : String(value),
  );

  return (
    <input
      type="text"
      class="db__input"
      aria-label={label}
      placeholder={placeholder}
      value={draft}
      onInput={(e) => {
        const text = e.currentTarget.value;
        setDraft(text);
        onCommit(parseList(text));
      }}
      onBlur={() => {
        const parts = parseList(draft);
        setDraft(parts.join(', '));
      }}
    />
  );
}

interface ValueInputProps {
  col: Db2Column;
  value: Db2CellValue;
  label: string;
  onChange: (value: Db2CellValue) => void;
}

/** Контролируемое поле значения ячейки по расширенному типу свойства. */
function ValueInput({ col, value, label, onChange }: ValueInputProps): JSX.Element {
  switch (col.type) {
    case 'formula':
    case 'lookup':
    case 'created':
    case 'updated': {
      const text = formatCellValue(col, value);
      return (
        <span class="db__computed" title={col.type === 'formula' ? col.formula ?? '' : undefined}>
          {text || '—'}
        </span>
      );
    }
    case 'checkbox':
      return (
        <input
          type="checkbox"
          class="db__check"
          aria-label={label}
          checked={Boolean(value)}
          onChange={(e) => onChange(e.currentTarget.checked)}
        />
      );
    case 'select': {
      const current = typeof value === 'string' ? value : '';
      const options = col.options ?? [];
      return (
        <select
          class="db__input db__select"
          aria-label={label}
          value={current}
          onChange={(e) => onChange(e.currentTarget.value || null)}
        >
          <option value="">—</option>
          {options.map((option) => <option key={option} value={option}>{option}</option>)}
          {current !== '' && !options.includes(current) && (
            <option value={current}>{current}</option>
          )}
        </select>
      );
    }
    case 'multi':
      return (
        <MultiInput
          value={value}
          label={label}
          placeholder={tr("через запятую")}
          onCommit={onChange}
        />
      );
    case 'file':
      return (
        <MultiInput
          value={value}
          label={label}
          placeholder={tr("файлы через запятую")}
          onCommit={onChange}
        />
      );
    case 'date': {
      const iso = typeof value === 'string' ? value.trim().slice(0, 10) : '';
      return (
        <input
          type="date"
          class="db__input"
          aria-label={label}
          value={iso}
          onChange={(e) => onChange(e.currentTarget.value || null)}
        />
      );
    }
    case 'rating': {
      const text = value === null || value === undefined ? '' : String(value);
      return (
        <input
          type="number"
          class="db__input db__rating"
          aria-label={label}
          min={0}
          max={col.max ?? 5}
          step={col.step ?? 0.5}
          value={text}
          onInput={(e) => {
            const raw = e.currentTarget.value;
            if (raw.trim() === '') {
              onChange(0);
              return;
            }
            const num = Number(raw);
            if (!Number.isNaN(num)) onChange(num);
          }}
        />
      );
    }
    case 'progress': {
      const num = typeof value === 'number' ? value : Number(value) || 0;
      const max = col.max ?? 100;
      return (
        <span class="db__progress">
          <input
            type="range"
            class="db__progress-range"
            aria-label={label}
            min={0}
            max={max}
            step={col.step ?? 1}
            value={Math.max(0, Math.min(max, num))}
            onInput={(e) => onChange(Number(e.currentTarget.value))}
          />
          <span class="db__progress-val">{formatCellValue(col, num)}</span>
        </span>
      );
    }
    case 'relation': {
      const text = value === null || value === undefined ? '' : String(value);
      return (
        <input
          type="text"
          class="db__input"
          aria-label={label}
          placeholder={tr("id связанных записей")}
          value={text}
          onInput={(e) => onChange(e.currentTarget.value || null)}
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
              onChange(null);
              return;
            }
            const num = Number(raw);
            if (!Number.isNaN(num)) onChange(num);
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
          value={value === null || value === undefined ? '' : String(value)}
          onInput={(e) => onChange(e.currentTarget.value || null)}
        />
      );
    case 'text':
    default:
      return (
        <input
          type="text"
          class="db__input"
          aria-label={label}
          value={value === null || value === undefined ? '' : String(value)}
          onInput={(e) => onChange(e.currentTarget.value || null)}
        />
      );
  }
}

interface CellEditorProps {
  model: Db2UiModel;
  row: Db2Row;
  col: Db2Column;
  rowLabel: string;
  onChange: (next: Db2UiModel) => void;
}

/** Редактор одной ячейки таблицы. */
function CellEditor({ model, row, col, rowLabel, onChange }: CellEditorProps): JSX.Element {
  const value = effectiveCellValue(row, col);
  return (
    <ValueInput
      col={col}
      value={value}
      label={`${col.name}: ${rowLabel}`}
      onChange={(next) => onChange(updateCell(model, row.id, col.id, next))}
    />
  );
}

interface FormFieldProps {
  field: FormField;
  value: Db2CellValue;
  onChange: (value: Db2CellValue) => void;
}

/** Поле представления «Форма». */
function FormFieldInput({ field, value, onChange }: FormFieldProps): JSX.Element {
  const col: Db2Column = { id: field.id, name: field.name, type: field.type };
  if (field.options) col.options = field.options;
  if (field.max !== undefined) col.max = field.max;
  if (field.step !== undefined) col.step = field.step;
  return (
    <ValueInput
      col={col}
      value={value}
      label={field.name}
      onChange={(next) => onChange(next)}
    />
  );
}

export function DatabaseBlock({ db, related, onChange }: DatabaseBlockProps): JSX.Element {
  const model = dbToUi(db, { related });
  const commit = (next: Db2UiModel): void => onChange(uiToDb(next));

  const [calendar, setCalendar] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [panel, setPanel] = useState<'none' | 'view' | 'props'>('none');
  /** Подтверждение деструктивных действий БД через общий ConfirmDialog. */
  const [dbConfirm, setDbConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel?: string;
    onConfirm: () => void;
  } | null>(null);
  const [newPropType, setNewPropType] = useState<Db2PropType>('text');
  const [newViewType, setNewViewType] = useState<Db2ViewType>('table');
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [formRowId, setFormRowId] = useState('__new');
  const [formDraft, setFormDraft] = useState<Record<string, Db2CellValue> | null>(null);
  const [formError, setFormError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const viewTabsRef = useRef<HTMLDivElement | null>(null);

  const view = currentView(model);
  const activeView: DbViewConfig = view ?? {
    id: '__table',
    name: DB2_VIEW_LABELS.table,
    type: 'table',
  };

  const rows = rowsForView(model, view ?? null);

  /** Группы по колонке с учётом фильтра; пустые колонки-группы остаются видны. */
  const groupsFor = (propId: string) => groupModelRows(rows, model.columns, propId);

  const shiftMonth = (delta: number): void =>
    setCalendar((prev) => {
      const next = prev.month + delta;
      return { year: prev.year + Math.floor(next / 12), month: ((next % 12) + 12) % 12 };
    });

  const downloadCsv = (): void => {
    const csv = exportViewCsv(model, view ?? null);
    if (typeof document === 'undefined') return;
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const base = (model.name || 'itsnotes-db').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'db';
    a.href = url;
    a.download = `${base}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const onCsvFile = (e: JSX.TargetedEvent<HTMLInputElement>): void => {
    const input = e.currentTarget;
    const file = input.files && input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      input.value = '';
      if (text) commit(importCsvText(text));
    };
    reader.onerror = () => {
      input.value = '';
    };
    reader.readAsText(file);
  };

  const importCsvText = (text: string): Db2UiModel =>
    importCsvToModel(model, text);

  const renderTable = (): JSX.Element => {
    const cols = visibleColumns(model, activeView);
    const stats = view?.statistics ?? {};
    const hasStats = Object.values(stats).some((value) => Boolean(value));
    const totalCols = Math.max(1, cols.length + 1);
    return (
      <table class="db__table">
        <thead>
          <tr>
            {cols.map((col) => (
              <th key={col.id} scope="col">
                <span class="db__th-name">{col.name || tr("Свойство")}</span>
                {model.columns.length > 1 && (
                  <button
                    type="button"
                    class="db__icon-btn db__th-del"
                    title={tr("Удалить свойство")}
                    aria-label={tr("Удалить свойство «{0}»", col.name)}
                    onClick={() =>
                      setDbConfirm({
                        title: tr("Удалить свойство"),
                        message: tr(
                          "Свойство «{0}» будет удалено вместе со значениями во всех записях. Продолжить?",
                          col.name || tr("Свойство"),
                        ),
                        confirmLabel: tr("Удалить"),
                        onConfirm: () => commit(removeColumn(model, col.id)),
                      })
                    }
                  >×</button>
                )}
              </th>
            ))}
            <th scope="col" class="db__th-actions" aria-label={tr("Действия")} />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const rowLabel = cellTitle(model, activeView, row);
            return (
              <tr key={row.id}>
                {cols.map((col) => (
                  <td key={col.id}>
                    <CellEditor
                      model={model}
                      row={row}
                      col={col}
                      rowLabel={rowLabel}
                      onChange={commit}
                    />
                  </td>
                ))}
                <td class="db__td-actions">
                  <button
                    type="button"
                    class="db__icon-btn"
                    title={tr("Сохранить как шаблон записи")}
                    aria-label={tr("Сохранить запись «{0}» как шаблон", rowLabel)}
                    onClick={() => commit(templateFromRow(model, row.id, rowLabel))}
                  >☆</button>
                  <button
                    type="button"
                    class="db__del"
                    title={tr("Удалить запись")}
                    aria-label={tr("Удалить запись «{0}»", rowLabel)}
                    onClick={() =>
                      setDbConfirm({
                        title: tr("Удалить запись"),
                        message: tr(
                          "Запись «{0}» будет удалена без возможности отмены. Продолжить?",
                          rowLabel,
                        ),
                        confirmLabel: tr("Удалить"),
                        onConfirm: () => commit(deleteRow(model, row.id)),
                      })
                    }
                  >×</button>
                </td>
              </tr>
            );
          })}
          {rows.length === 0 && (
            <tr>
              <td class="db__empty" colSpan={totalCols}>
                {view?.filter?.query?.trim() || (view?.filter?.conds?.length ?? 0) > 0
                  ? tr("Ничего не найдено")
                  : tr("Нет записей")}
              </td>
            </tr>
          )}
        </tbody>
        {hasStats && cols.length > 0 && (
          <tfoot>
            <tr class="db__stats-row">
              {cols.map((col) => {
                const stat = stats[col.id];
                return (
                  <td key={col.id} class="db__stat-cell">
                    {stat ? columnStatistics(rows, col, stat) : ''}
                  </td>
                );
              })}
              <td class="db__stat-cell" />
            </tr>
          </tfoot>
        )}
      </table>
    );
  };

  const renderBoard = (): JSX.Element => {
    const groupId = activeView.groupBy || firstColId(model, ['select', 'checkbox']);
    const groups = groupsFor(groupId);
    return (
      <div class="db__board">
        {groups.map((group) => (
          <div key={group.id} class="db__col">
            <div class="db__col-head">
              <span class="db__col-title">{group.label}</span>
              <span class="db__count">{group.rows.length}</span>
            </div>
            {group.rows.map((row) => (
              <DbCard key={row.id} model={model} view={activeView} row={row} summaryOnly />
            ))}
          </div>
        ))}
        {groups.length === 0 && <div class="db__empty">{tr("Нет записей")}</div>}
      </div>
    );
  };

  const renderList = (): JSX.Element => (
    <div class="db__list">
      {rows.map((row) => {
        const meta = metaCells(model, activeView, row, true);
        return (
          <div key={row.id} class="db__row">
            <span class="db__row-title">{cellTitle(model, activeView, row)}</span>
            {meta.length > 0 && (
              <span class="db__row-meta">{meta.map((cell) => cell.text).join(' · ')}</span>
            )}
          </div>
        );
      })}
      {rows.length === 0 && <div class="db__empty">{tr("Нет записей")}</div>}
    </div>
  );

  const renderGallery = (): JSX.Element => (
    <div class="db__grid">
      {rows.map((row) => (
        <DbCard key={row.id} model={model} view={activeView} row={row} summaryOnly={false} />
      ))}
      {rows.length === 0 && <div class="db__empty">{tr("Нет записей")}</div>}
    </div>
  );

  const renderCalendar = (): JSX.Element => {
    const datePropId =
      activeView.dateProp || firstColId(model, ['date', 'created', 'updated']);
    const dateCol = model.columns.find((col) => col.id === datePropId);
    const byDate = rowsByDateMap(rows, datePropId, model.columns);
    const days = monthGrid(calendar.year, calendar.month).reduce<Array<string | null>>(
      (acc, week) => acc.concat(week),
      [],
    );

    return (
      <div class="db__calendar">
        <div class="db__cal-head">
          <div class="db__cal-title">{MONTHS[calendar.month]} {calendar.year}</div>
          <div class="db__cal-nav">
            <button
              type="button"
              class="db__nav"
              aria-label={tr("Предыдущий месяц")}
              onClick={() => shiftMonth(-1)}
            >‹</button>
            <button
              type="button"
              class="db__nav"
              aria-label={tr("Следующий месяц")}
              onClick={() => shiftMonth(1)}
            >›</button>
          </div>
        </div>
        {!dateCol && <div class="db__hint">{tr("В базе нет свойства с датой")}</div>}
        <div class="db__cal-weekdays">
          {WEEKDAYS.map((day) => <div key={day} class="db__cal-wd">{day}</div>)}
        </div>
        <div class="db__cal-grid">
          {days.map((iso, index) => {
            if (!iso) return <div key={`empty-${index}`} class="db__day is-empty" />;
            const dayRows = byDate[iso] ?? [];
            return (
              <div key={iso} class="db__day">
                <div class="db__day-num">{Number(iso.slice(8, 10))}</div>
                {dayRows.map((row) => {
                  const title = cellTitle(model, activeView, row);
                  return <div key={row.id} class="db__day-row" title={title}>{title}</div>;
                })}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderChart = (): JSX.Element => {
    const groupId = activeView.groupBy || firstColId(model, ['select', 'checkbox']);
    const groups = groupsFor(groupId);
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
        <svg viewBox="0 0 320 160" class="db__chart" role="img" aria-label={tr("Диаграмма по группам")}>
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
                  <text
                    x={x + barWidth / 2}
                    y={y - 4}
                    text-anchor="middle"
                    class="db__chart-val"
                  >{count}</text>
                )}
                <text
                  x={x + barWidth / 2}
                  y={height - 8}
                  text-anchor="middle"
                  class="db__chart-label"
                >{label}</text>
              </g>
            );
          })}
          {groups.length === 0 && (
            <text x={160} y={80} text-anchor="middle" class="db__chart-label">{tr("Нет данных")}</text>
          )}
        </svg>
      </div>
    );
  };

  const renderFeed = (): JSX.Element => {
    const items = feedItems(rows, model.columns, {
      ...(activeView.titleProp ? { titleCol: activeView.titleProp } : {}),
      ...(activeView.dateProp ? { dateCol: activeView.dateProp } : {}),
    });
    const titleId = titleColFor(model, activeView)?.id;
    return (
      <div class="db__feed">
        {items.map((item) => (
          <article key={item.id} class="db__feed-item">
            {item.timestamp && (
              <div class="db__feed-time">{item.timestamp.replace('T', ' ').slice(0, 16)}</div>
            )}
            <div class="db__feed-title">{item.title}</div>
            {item.text && <div class="db__feed-text">{item.text}</div>}
            <div class="db__feed-props">
              {item.props
                .filter((prop) => prop.id !== titleId && prop.display !== '')
                .map((prop) => (
                  <span key={prop.id} class="db__chip">
                    {prop.name}: {prop.display}
                  </span>
                ))}
            </div>
          </article>
        ))}
        {items.length === 0 && <div class="db__empty">{tr("Нет записей")}</div>}
      </div>
    );
  };

  const selectedFormRow =
    formRowId === '__new' ? null : model.rows.find((row) => row.id === formRowId) ?? null;
  const formFields = buildFormFields(model.columns, selectedFormRow);

  const setFormValue = (colId: string, value: Db2CellValue): void => {
    setFormError('');
    setFormDraft((prev) => ({ ...(prev ?? {}), [colId]: value }));
  };

  const saveForm = (): void => {
    const values: Record<string, Db2CellValue> = {};
    const missing: string[] = [];
    for (const field of formFields) {
      const hasDraft =
        formDraft !== null && Object.prototype.hasOwnProperty.call(formDraft, field.id);
      const raw = hasDraft ? formDraft[field.id] : field.value;
      values[field.id] = raw;
      if (field.required) {
        const empty =
          raw === null ||
          raw === undefined ||
          raw === '' ||
          (Array.isArray(raw) && raw.length === 0);
        if (empty) missing.push(field.name);
      }
    }
    if (missing.length > 0) {
      setFormError(tr("Заполните обязательные поля: {0}", missing.join(', ')));
      return;
    }
    const saved = saveRowValues(
      model,
      selectedFormRow ? selectedFormRow.id : null,
      values,
    );
    commit(saved.model);
    setFormRowId(saved.rowId);
    setFormDraft(null);
    setFormError('');
  };

  const renderForm = (): JSX.Element => (
    <div class="db__form">
      <div class="db__field">
        <label class="db__field-label" for="db2ui-form-record">{tr("Запись")}</label>
        <select
          id="db2ui-form-record"
          class="db__input db__select"
          aria-label={tr("Запись для формы")}
          value={formRowId}
          onChange={(e) => {
            setFormRowId(e.currentTarget.value);
            setFormDraft(null);
            setFormError('');
          }}
        >
          <option value="__new">{tr("— новая запись —")}</option>
          {model.rows.map((row) => (
            <option key={row.id} value={row.id}>
              {cellTitle(model, activeView, row)}
            </option>
          ))}
        </select>
      </div>
      {formFields.map((field) => {
        const hasDraft =
          formDraft !== null && Object.prototype.hasOwnProperty.call(formDraft, field.id);
        const raw: Db2CellValue = hasDraft ? formDraft[field.id] : field.value;
        return (
          <div key={field.id} class="db__field">
            <label class="db__field-label">
              {field.name}
              {field.required ? ' *' : ''}
            </label>
            <FormFieldInput
              key={`${field.id}:${formRowId}`}
              field={field}
              value={raw}
              onChange={(next) => setFormValue(field.id, next)}
            />
            {field.description && <div class="db__hint">{field.description}</div>}
          </div>
        );
      })}
      {formFields.length === 0 && <div class="db__hint">{tr("В базе нет свойств")}</div>}
      {formError && <div class="db__form-error">{formError}</div>}
      <div class="db__form-actions">
        <button type="button" class="db__btn" onClick={saveForm}>
          {selectedFormRow ? tr("Сохранить запись") : tr("Создать запись")}
        </button>
      </div>
    </div>
  );

  const renderView = (): JSX.Element => {
    switch (activeView.type) {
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
      case 'form':
        return renderForm();
      case 'feed':
        return renderFeed();
      default:
        return renderList();
    }
  };

  const renderViewPanel = (): JSX.Element | null => {
    if (!view) return null;
    const v = view;
    const filter: DbViewConfig['filter'] = v.filter ?? {};
    const conds: Db2FilterCond[] = filter.conds ?? [];
    const sorts = v.sorts ?? [];
    const hidden = new Set(v.hidden ?? []);
    const statistics = v.statistics ?? {};

    const update = (patch: Partial<DbViewConfig>): void => {
      commit(updateView(model, v.id, patch));
    };

    const updateFilter = (next: DbViewConfig['filter']): void => {
      const has =
        next !== undefined &&
        (next.query !== undefined ||
          next.mode !== undefined ||
          (next.conds !== undefined && next.conds.length > 0));
      update({ filter: has ? next : undefined });
    };

    const setConds = (nextConds: Db2FilterCond[]): void => {
      const nextFilter = { ...filter };
      if (nextConds.length > 0) nextFilter.conds = nextConds;
      else delete nextFilter.conds;
      updateFilter(nextFilter);
    };

    const setSorts = (nextSorts: Array<{ col: string; dir: 'asc' | 'desc' }>): void => {
      update({ sorts: nextSorts.length > 0 ? nextSorts : undefined });
    };

    const setHidden = (nextHidden: string[]): void => {
      update({ hidden: nextHidden.length > 0 ? nextHidden : undefined });
    };

    const setStat = (colId: string, stat: string): void => {
      const next: Record<string, string> = { ...statistics };
      if (stat) next[colId] = stat;
      else delete next[colId];
      update({ statistics: Object.keys(next).length > 0 ? next : undefined });
    };

    const showGroup = v.type === 'board' || v.type === 'chart';
    const showDate = v.type === 'calendar' || v.type === 'feed';
    const showTitle =
      v.type === 'list' ||
      v.type === 'gallery' ||
      v.type === 'board' ||
      v.type === 'calendar' ||
      v.type === 'form' ||
      v.type === 'feed';

    return (
      <div class="db__panel db__view-panel">
        <div class="db__panel-title">{tr("Настройки представления")}</div>
        <div class="db__panel-row">
          <label class="db__field-label">{tr("Название")}</label>
          <input
            type="text"
            class="db__input"
            aria-label={tr("Название представления")}
            value={v.name}
            onInput={(e) => update({ name: e.currentTarget.value })}
          />
          {model.views.length > 1 && (
            <button
              type="button"
              class="db__btn"
              title={tr("Удалить представление")}
              onClick={() =>
                setDbConfirm({
                  title: tr("Удалить вид"),
                  message: tr(
                    "Представление «{0}» и его настройки будут удалены. Данные записей сохранятся. Продолжить?",
                    v.name || tr("Без названия"),
                  ),
                  confirmLabel: tr("Удалить"),
                  onConfirm: () => commit(removeViewFromModel(model, v.id)),
                })
              }
            >{tr("Удалить вид")}</button>
          )}
        </div>
        {showGroup && (
          <div class="db__panel-row">
            <label class="db__field-label">{tr("Группировка")}</label>
            <select
              class="db__input db__select"
              aria-label={tr("Группировка")}
              value={v.groupBy ?? ''}
              onChange={(e) => update({ groupBy: e.currentTarget.value || undefined })}
            >
              <option value="">—</option>
              {model.columns.map((col) => (
                <option key={col.id} value={col.id}>{col.name || col.id}</option>
              ))}
            </select>
          </div>
        )}
        {showDate && (
          <div class="db__panel-row">
            <label class="db__field-label">{tr("Свойство-дата")}</label>
            <select
              class="db__input db__select"
              aria-label={tr("Свойство-дата")}
              value={v.dateProp ?? ''}
              onChange={(e) => update({ dateProp: e.currentTarget.value || undefined })}
            >
              <option value="">—</option>
              {model.columns.map((col) => (
                <option key={col.id} value={col.id}>{col.name || col.id}</option>
              ))}
            </select>
          </div>
        )}
        {showTitle && (
          <div class="db__panel-row">
            <label class="db__field-label">{tr("Свойство-заголовок")}</label>
            <select
              class="db__input db__select"
              aria-label={tr("Свойство-заголовок")}
              value={v.titleProp ?? ''}
              onChange={(e) => update({ titleProp: e.currentTarget.value || undefined })}
            >
              <option value="">—</option>
              {model.columns.map((col) => (
                <option key={col.id} value={col.id}>{col.name || col.id}</option>
              ))}
            </select>
          </div>
        )}

        <div class="db__panel-title">{tr("Фильтр")}</div>
        {conds.length > 1 && (
          <div class="db__panel-row">
            <label class="db__field-label">{tr("Условия")}</label>
            <select
              class="db__input db__select"
              aria-label={tr("Режим условий")}
              value={filter.mode ?? 'and'}
              onChange={(e) => {
                const mode = e.currentTarget.value === 'or' ? 'or' : 'and';
                updateFilter({ ...filter, mode });
              }}
            >
              <option value="and">{tr("И (все)")}</option>
              <option value="or">{tr("ИЛИ (любое)")}</option>
            </select>
          </div>
        )}
        {conds.map((cond, index) => (
          <div key={`cond-${index}`} class="db__panel-row">
            <select
              class="db__input db__select"
              aria-label={tr("Колонка условия")}
              value={cond.col}
              onChange={(e) => {
                const next = conds.slice();
                next[index] = { ...cond, col: e.currentTarget.value };
                setConds(next);
              }}
            >
              {model.columns.map((col) => (
                <option key={col.id} value={col.id}>{col.name || col.id}</option>
              ))}
            </select>
            <select
              class="db__input db__select"
              aria-label={tr("Оператор условия")}
              value={cond.op}
              onChange={(e) => {
                const next = conds.slice();
                next[index] = { ...cond, op: e.currentTarget.value };
                setConds(next);
              }}
            >
              {FILTER_OPS.map((op) => (
                <option key={op.value} value={op.value}>{op.label}</option>
              ))}
            </select>
            {cond.op !== 'empty' && cond.op !== 'not_empty' && (
              <input
                type="text"
                class="db__input"
                aria-label={tr("Значение условия")}
                placeholder={tr("значение")}
                value={cond.value ?? ''}
                onInput={(e) => {
                  const next = conds.slice();
                  next[index] = { ...cond, value: e.currentTarget.value };
                  setConds(next);
                }}
              />
            )}
            <button
              type="button"
              class="db__del"
              title={tr("Удалить условие")}
              aria-label={tr("Удалить условие")}
              onClick={() => setConds(conds.filter((_, i) => i !== index))}
            >×</button>
          </div>
        ))}
        <div class="db__panel-row">
          <button
            type="button"
            class="db__btn db__btn-sm"
            disabled={model.columns.length === 0}
            onClick={() =>
              setConds([
                ...conds,
                { col: model.columns[0]?.id ?? '', op: 'contains', value: '' },
              ])
            }
          >{tr("+ Условие")}</button>
        </div>

        <div class="db__panel-title">{tr("Сортировка")}</div>
        {sorts.map((sort, index) => (
          <div key={`sort-${index}`} class="db__panel-row">
            <select
              class="db__input db__select"
              aria-label={tr("Колонка сортировки")}
              value={sort.col}
              onChange={(e) => {
                const next = sorts.slice();
                next[index] = { ...sort, col: e.currentTarget.value };
                setSorts(next);
              }}
            >
              {model.columns.map((col) => (
                <option key={col.id} value={col.id}>{col.name || col.id}</option>
              ))}
            </select>
            <select
              class="db__input db__select"
              aria-label={tr("Направление сортировки")}
              value={sort.dir}
              onChange={(e) => {
                const next = sorts.slice();
                next[index] = {
                  ...sort,
                  dir: e.currentTarget.value === 'desc' ? 'desc' : 'asc',
                };
                setSorts(next);
              }}
            >
              <option value="asc">{tr("По возрастанию")}</option>
              <option value="desc">{tr("По убыванию")}</option>
            </select>
            <button
              type="button"
              class="db__del"
              title={tr("Удалить сортировку")}
              aria-label={tr("Удалить сортировку")}
              onClick={() => setSorts(sorts.filter((_, i) => i !== index))}
            >×</button>
          </div>
        ))}
        <div class="db__panel-row">
          <button
            type="button"
            class="db__btn db__btn-sm"
            disabled={model.columns.length === 0}
            onClick={() =>
              setSorts([
                ...sorts,
                { col: model.columns[0]?.id ?? '', dir: 'asc' },
              ])
            }
          >{tr("+ Сортировка")}</button>
        </div>

        <div class="db__panel-title">{tr("Скрытые колонки")}</div>
        <div class="db__panel-row db__panel-wrap">
          {model.columns.map((col) => (
            <label key={col.id} class="db__check-inline">
              <input
                type="checkbox"
                checked={hidden.has(col.id)}
                onChange={(e) => {
                  const next = new Set(hidden);
                  if (e.currentTarget.checked) next.add(col.id);
                  else next.delete(col.id);
                  setHidden([...next]);
                }}
              />
              {col.name || col.id}
            </label>
          ))}
        </div>

        <div class="db__panel-title">{tr("Статистика по колонкам")}</div>
        {model.columns.map((col) => (
          <div key={`stat-${col.id}`} class="db__panel-row">
            <label class="db__field-label">{col.name || col.id}</label>
            <select
              class="db__input db__select"
              aria-label={tr("Статистика: {0}", col.name || col.id)}
              value={statistics[col.id] ?? ''}
              onChange={(e) => setStat(col.id, e.currentTarget.value)}
            >
              {STAT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
        ))}
      </div>
    );
  };

  const renderPropsPanel = (): JSX.Element => (
    <div class="db__panel db__props-panel">
      <div class="db__panel-title">{tr("Свойства базы")}</div>
      {model.columns.map((col) => (
        <div key={col.id} class="db__panel-row db__prop-row">
          <input
            type="text"
            class="db__input"
            aria-label={tr("Название свойства")}
            value={col.name}
            onInput={(e) => commit(updateColumn(model, col.id, { name: e.currentTarget.value }))}
          />
          <select
            class="db__input db__select"
            aria-label={tr("Тип свойства")}
            value={col.type}
            onChange={(e) =>
              commit(updateColumn(model, col.id, { type: e.currentTarget.value as Db2PropType }))
            }
          >
            {DB_PROP_TYPES.map((type) => (
              <option key={type.value} value={type.value}>{type.label}</option>
            ))}
          </select>
          <button
            type="button"
            class="db__del"
            title={tr("Удалить свойство")}
            aria-label={tr("Удалить свойство «{0}»", col.name)}
            onClick={() => commit(removeColumn(model, col.id))}
          >×</button>

          {(col.type === 'select' || col.type === 'multi') && (
            <input
              type="text"
              class="db__input"
              aria-label={tr("Варианты выбора")}
              placeholder={tr("Варианты через запятую")}
              value={(col.options ?? []).join(', ')}
              onInput={(e) =>
                commit(
                  updateColumn(model, col.id, {
                    options: parseList(e.currentTarget.value),
                  }),
                )
              }
            />
          )}
          {col.type === 'formula' && (
            <input
              type="text"
              class="db__input"
              aria-label={tr("Формула")}
              placeholder={tr("например: note.price * note.qty")}
              value={col.formula ?? ''}
              onInput={(e) =>
                commit(updateColumn(model, col.id, { formula: e.currentTarget.value }))
              }
            />
          )}
          {col.type === 'relation' && (
            <>
              <input
                type="text"
                class="db__input"
                aria-label={tr("Связанная база")}
                placeholder={tr("Связанная база")}
                value={col.relatedBase ?? ''}
                onInput={(e) =>
                  commit(
                    updateColumn(model, col.id, {
                      relatedBase: e.currentTarget.value || undefined,
                    }),
                  )
                }
              />
              <input
                type="text"
                class="db__input"
                aria-label={tr("Поле связанной записи")}
                placeholder={tr("Поле связи (по умолчанию id)")}
                value={col.relatedField ?? ''}
                onInput={(e) =>
                  commit(
                    updateColumn(model, col.id, {
                      relatedField: e.currentTarget.value || undefined,
                    }),
                  )
                }
              />
            </>
          )}
          {col.type === 'lookup' && (
            <>
              <select
                class="db__input db__select"
                aria-label={tr("Колонка-связь")}
                value={col.relationColumn ?? ''}
                onChange={(e) =>
                  commit(
                    updateColumn(model, col.id, {
                      relationColumn: e.currentTarget.value || undefined,
                    }),
                  )
                }
              >
                <option value="">{tr("— колонка-связь —")}</option>
                {model.columns
                  .filter((item) => item.id !== col.id)
                  .map((item) => (
                    <option key={item.id} value={item.id}>{item.name || item.id}</option>
                  ))}
              </select>
              <input
                type="text"
                class="db__input"
                aria-label={tr("Целевое поле")}
                placeholder={tr("Целевое поле (id или имя)")}
                value={col.targetField ?? ''}
                onInput={(e) =>
                  commit(
                    updateColumn(model, col.id, {
                      targetField: e.currentTarget.value || undefined,
                    }),
                  )
                }
              />
              <select
                class="db__input db__select"
                aria-label={tr("Агрегат")}
                value={col.aggregate ?? 'first'}
                onChange={(e) =>
                  commit(
                    updateColumn(model, col.id, {
                      aggregate: e.currentTarget.value as NonNullable<Db2Column['aggregate']>,
                    }),
                  )
                }
              >
                <option value="first">{tr("Первое")}</option>
                <option value="sum">{tr("Сумма")}</option>
                <option value="count">{tr("Количество")}</option>
                <option value="list">{tr("Список")}</option>
              </select>
            </>
          )}
          {(col.type === 'rating' || col.type === 'progress') && (
            <>
              <input
                type="number"
                class="db__input"
                aria-label={tr("Максимум шкалы")}
                placeholder={col.type === 'rating' ? tr("Максимум (5)") : tr("Максимум (100)")}
                value={col.max ?? ''}
                onInput={(e) => {
                  const raw = e.currentTarget.value;
                  const n = Number(raw);
                  commit(
                    updateColumn(model, col.id, {
                      max: raw.trim() !== '' && Number.isFinite(n) && n > 0 ? n : undefined,
                    }),
                  );
                }}
              />
              {col.type === 'rating' && (
                <input
                  type="number"
                  class="db__input"
                  aria-label={tr("Шаг рейтинга")}
                  placeholder={tr("Шаг (0.5)")}
                  min="0.1"
                  step="0.5"
                  value={col.step ?? ''}
                  onInput={(e) => {
                    const raw = e.currentTarget.value;
                    const n = Number(raw);
                    commit(
                      updateColumn(model, col.id, {
                        step: raw.trim() !== '' && Number.isFinite(n) && n > 0 ? n : undefined,
                      }),
                    );
                  }}
                />
              )}
            </>
          )}
          <label class="db__check-inline">
            <input
              type="checkbox"
              checked={Boolean(col.required)}
              onChange={(e) =>
                commit(
                  updateColumn(model, col.id, {
                    required: e.currentTarget.checked || undefined,
                  }),
                )
              }
            />
            {tr("обязательное")} </label>
          <input
            type="text"
            class="db__input"
            aria-label={tr("Описание свойства")}
            placeholder={tr("Описание (для формы)")}
            value={col.description ?? ''}
            onInput={(e) =>
              commit(
                updateColumn(model, col.id, {
                  description: e.currentTarget.value || undefined,
                }),
              )
            }
          />
        </div>
      ))}
      {model.columns.length === 0 && <div class="db__hint">{tr("В базе нет свойств")}</div>}
    </div>
  );

  const activeTemplateId = model.templates.some((tpl) => tpl.id === templateId)
    ? templateId
    : '';

  return (
    <div class="db">
      <div class="db__head">
        <input
          type="text"
          class="db__name"
          aria-label={tr("Название базы")}
          placeholder={tr("Название базы")}
          value={model.name}
          onInput={(e) => commit(updateModelName(model, e.currentTarget.value))}
        />
        <div
          ref={viewTabsRef}
          class="db__tabs"
          role="tablist"
          aria-label={tr("Представления")}
          onKeyDown={(e) => {
            const activeIdx = Math.max(
              0,
              model.views.findIndex((v) => v.id === view?.id),
            );
            const next = rovingIndexForKey(e.key, activeIdx, model.views.length, {
              orientation: 'horizontal',
              loop: true,
            });
            const target = next >= 0 ? model.views[next] : undefined;
            if (!target) return;
            e.preventDefault();
            commit(setActiveView(model, target.id));
            viewTabsRef.current
              ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
              [next]?.focus();
          }}
        >
          {model.views.map((item) => {
            const typeLabel = DB2_VIEW_LABELS[item.type] ?? item.type;
            const name = item.name.trim();
            const label = name && name !== typeLabel ? `${typeLabel} · ${name}` : typeLabel;
            const isActive = item.id === view?.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                class={isActive ? 'db__tab is-active' : 'db__tab'}
                onClick={() => commit(setActiveView(model, item.id))}
              >{label}</button>
            );
          })}
        </div>
        <div class="db__view-add">
          <select
            class="db__input db__select db__new-view-type"
            aria-label={tr("Тип нового представления")}
            value={newViewType}
            onChange={(e) => setNewViewType(e.currentTarget.value as Db2ViewType)}
          >
            {DB2_VIEW_TYPES.map((type) => (
              <option key={type.value} value={type.value}>{type.label}</option>
            ))}
          </select>
          <button
            type="button"
            class="db__btn db__btn-sm"
            title={tr("Добавить представление")}
            onClick={() => commit(addView(model, newViewType))}
          >{tr("+ Вид")}</button>
        </div>
      </div>

      <div class="db__toolbar">
        <input
          type="search"
          class="db__search"
          aria-label={tr("Фильтр записей")}
          placeholder={tr("Фильтр записей…")}
          value={view?.filter?.query ?? ''}
          onInput={(e) => {
            if (view) commit(updateViewFilterQuery(model, view.id, e.currentTarget.value));
          }}
        />
        <span class="db__toolbar-group">
          <select
            class="db__input db__select db__new-prop-type"
            aria-label={tr("Тип нового свойства")}
            value={newPropType}
            onChange={(e) => setNewPropType(e.currentTarget.value as Db2PropType)}
          >
            {DB_PROP_TYPES.map((type) => (
              <option key={type.value} value={type.value}>{type.label}</option>
            ))}
          </select>
          <button
            type="button"
            class="db__btn"
            onClick={() => commit(addColumn(model, newPropType))}
          >{tr("+ Свойство")}</button>
        </span>
        <span class="db__toolbar-group">
          <button
            type="button"
            class={panel === 'view' ? 'db__btn is-active' : 'db__btn'}
            aria-pressed={panel === 'view'}
            onClick={() => setPanel(panel === 'view' ? 'none' : 'view')}
          >{tr("⚙ Вид")}</button>
          <button
            type="button"
            class={panel === 'props' ? 'db__btn is-active' : 'db__btn'}
            aria-pressed={panel === 'props'}
            onClick={() => setPanel(panel === 'props' ? 'none' : 'props')}
          >{tr("⚙ Свойства")}</button>
          <button
            type="button"
            class="db__btn"
            title={tr("Экспорт текущего представления в CSV")}
            onClick={downloadCsv}
          >CSV ↓</button>
          <button
            type="button"
            class="db__btn"
            title={tr("Импорт CSV")}
            onClick={() => setCsvOpen(!csvOpen)}
          >CSV ↑</button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            class="db__file-input"
            aria-label={tr("Файл CSV")}
            onChange={onCsvFile}
          />
        </span>
      </div>

      {csvOpen && (
        <div class="db__panel db__csv-panel">
          <div class="db__panel-title">{tr("Импорт CSV")}</div>
          <textarea
            class="db__input db__csv-text"
            aria-label={tr("CSV-текст")}
            rows={4}
            placeholder={tr("Вставьте CSV-текст (первая строка — заголовки)…")}
            value={csvText}
            onInput={(e) => setCsvText(e.currentTarget.value)}
          />
          <div class="db__panel-row">
            <button
              type="button"
              class="db__btn"
              disabled={csvText.trim() === ''}
              onClick={() => {
                commit(importCsvText(csvText));
                setCsvText('');
                setCsvOpen(false);
              }}
            >{tr("Импортировать")}</button>
            <button
              type="button"
              class="db__btn"
              onClick={() => fileInputRef.current?.click()}
            >{tr("Файл…")}</button>
            <button type="button" class="db__btn" onClick={() => setCsvOpen(false)}>{tr("Закрыть")}</button>
          </div>
        </div>
      )}

      {panel === 'view' && renderViewPanel()}
      {panel === 'props' && renderPropsPanel()}

      <div class="db__body">{renderView()}</div>

      <div class="db__foot">
        <button
          type="button"
          class="db__btn db__add-row"
          onClick={() => commit(addRow(model))}
        >{tr("+ Запись")}</button>
        {model.templates.length > 0 && (
          <span class="db__templates">
            <select
              class="db__input db__select"
              aria-label={tr("Шаблон записи")}
              value={activeTemplateId}
              onChange={(e) => setTemplateId(e.currentTarget.value)}
            >
              <option value="">{tr("Шаблон…")}</option>
              {model.templates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>{tpl.name}</option>
              ))}
            </select>
            <button
              type="button"
              class="db__btn"
              disabled={activeTemplateId === ''}
              onClick={() => {
                const tpl = model.templates.find((item) => item.id === activeTemplateId);
                if (tpl) commit(addRow(model, tpl));
              }}
            >{tr("+ Из шаблона")}</button>
            {activeTemplateId !== '' && (
              <button
                type="button"
                class="db__del"
                title={tr("Удалить шаблон")}
                aria-label={tr("Удалить шаблон")}
                onClick={() => {
                  commit(removeTemplate(model, activeTemplateId));
                  setTemplateId('');
                }}
              >×</button>
            )}
          </span>
        )}
      </div>
      <ConfirmDialog
        open={dbConfirm !== null}
        title={dbConfirm?.title ?? ''}
        message={dbConfirm?.message}
        confirmLabel={dbConfirm?.confirmLabel}
        onConfirm={() => {
          const pending = dbConfirm;
          setDbConfirm(null);
          pending?.onConfirm();
        }}
        onCancel={() => setDbConfirm(null)}
      />
    </div>
  );
}
