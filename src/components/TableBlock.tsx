import { tr } from '../core/i18n';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  addColumn,
  addRow,
  alignLabel,
  activeConds,
  clearRange,
  copyRange,
  cycleAlign,
  FILTER_OPS,
  fillRange,
  inRange,
  normalizeRange,
  parseClipboardTable,
  pasteMatrix,
  removeColumn,
  removeRow,
  serializeTable,
  setAlign,
  setCell,
  setColType,
  setColWidth,
  setSummary,
  SUMMARY_OPTIONS,
  summaryValue,
  tableModel,
  TYPE_OPTIONS,
  visibleRows,
  WIDTH_MAX,
  WIDTH_MIN,
  type CellPos,
  type CellRange,
  type FilterCond,
  type FilterMode,
  type FilterOp,
} from '../core/table';
import type { TableAlign, TableColType, TableSummary } from '../core/render';
import { computeVirtualWindow } from '../core/virtual';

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

type SelState = { anchor: CellPos; focus: CellPos };

async function copyText(s: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(s);
      return true;
    }
  } catch {
    /* переходим к запасному способу */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = s;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Визуальный редактор markdown-таблицы v2: сетка, выделение диапазона и буфер
 * (TSV/Markdown), протяжка (drag-to-fill), ширины столбцов, типы колонок,
 * итоговая строка, фильтры с операторами и «И/ИЛИ», сортировка.
 */
export function TableBlock({ text, onChange }: TableBlockProps) {
  const model = tableModel(text);
  const [conds, setConds] = useState<Record<number, { op: FilterOp; value: string }>>({});
  const [mode, setMode] = useState<FilterMode>('and');
  const [sort, setSort] = useState<{ col: number; dir: 'asc' | 'desc' } | null>(null);
  const [active, setActive] = useState<{ row: number; col: number } | null>(null);
  const [sel, setSel] = useState<SelState | null>(null);
  const [dragSel, setDragSel] = useState(false);
  const [fill, setFill] = useState<{ source: CellRange; target: CellRange } | null>(null);
  const [fillDrag, setFillDrag] = useState(false);
  const [resizing, setResizing] = useState<{ col: number; startX: number; startWidth: number } | null>(
    null,
  );
  const [previewWidth, setPreviewWidth] = useState<{ col: number; px: number } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState<boolean>(
    () => (model.meta?.summary ?? []).some((s) => s !== ''),
  );
  const [striped, setStriped] = useState(true);
  const [dense, setDense] = useState(false);
  const [sticky, setSticky] = useState(true);
  const [maxHeight, setMaxHeight] = useState('420');
  const [flash, setFlash] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);

  const commit = (next: ReturnType<typeof tableModel>) => onChange(serializeTable(next));
  const activeCol = active ? active.col : -1;
  const activeRow = active ? active.row : -1;

  const condList: FilterCond[] = Object.entries(conds).map(([c, v]) => ({
    col: Number(c),
    op: v.op,
    value: v.value,
  }));
  const filtersActive = activeConds(condList).length > 0;
  const order = visibleRows(model, condList, mode, sort);
  const orderSet = new Set(order);
  const virtualize = maxHeight !== '0' && order.length > 80;
  const vw = computeVirtualWindow({
    count: order.length,
    rowHeight: dense ? 30 : 38,
    viewportHeight: maxHeight === '0' ? 0 : Number(maxHeight) || 420,
    scrollTop,
    overscan: 6,
  });
  const renderedOrder = virtualize ? order.slice(vw.start, vw.end) : order;

  // Диапазон выделения, ограниченный текущими размерами таблицы.
  const clampRange = (r: CellRange): CellRange | null => {
    const r1 = Math.max(0, r.r1);
    const c1 = Math.max(0, r.c1);
    const r2 = Math.min(model.rows.length - 1, r.r2);
    const c2 = Math.min(model.header.length - 1, r.c2);
    return r2 < r1 || c2 < c1 ? null : { r1, c1, r2, c2 };
  };
  const selRange = sel ? clampRange(normalizeRange(sel.anchor, sel.focus)) : null;
  const fillPreview = fill && fillDrag ? clampRange(fill.target) : null;

  const flashMsg = (msg: string) => {
    setFlash(msg);
    window.setTimeout(() => setFlash((f) => (f === msg ? null : f)), 1600);
  };

  // Завершение протяжки выделения и drag-to-fill.
  useEffect(() => {
    if (!dragSel && !fillDrag) return undefined;
    const onUp = () => {
      if (fillDrag && fill) {
        const s = fill.source;
        const t = clampRange(fill.target);
        if (t && (t.r1 !== s.r1 || t.r2 !== s.r2 || t.c1 !== s.c1 || t.c2 !== s.c2)) {
          commit(fillRange(model, s, t));
          setSel({ anchor: { row: t.r1, col: t.c1 }, focus: { row: Math.min(t.r2, 5000), col: t.c2 } });
        }
      }
      setDragSel(false);
      setFillDrag(false);
      setFill(null);
    };
    window.addEventListener('mouseup', onUp);
    return () => window.removeEventListener('mouseup', onUp);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragSel, fillDrag, fill, model]);

  // Изменение ширины столбца перетаскиванием.
  useEffect(() => {
    if (!resizing) return undefined;
    const onMove = (e: MouseEvent) => {
      const px = Math.max(
        WIDTH_MIN,
        Math.min(WIDTH_MAX, Math.round(resizing.startWidth + (e.clientX - resizing.startX))),
      );
      setPreviewWidth({ col: resizing.col, px });
    };
    const onUp = () => {
      if (previewWidth && previewWidth.col === resizing.col) {
        commit(setColWidth(model, resizing.col, previewWidth.px));
      }
      setResizing(null);
      setPreviewWidth(null);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resizing, previewWidth, model]);

  const colWidth = (ci: number): number => {
    if (previewWidth && previewWidth.col === ci) return previewWidth.px;
    return model.meta?.widths?.[ci] ?? 0;
  };

  const condFor = (ci: number) => conds[ci] ?? { op: 'contains' as FilterOp, value: '' };
  const setCond = (ci: number, patch: Partial<{ op: FilterOp; value: string }>) =>
    setConds((prev) => {
      const cur = prev[ci] ?? { op: 'contains' as FilterOp, value: '' };
      return { ...prev, [ci]: { ...cur, ...patch } };
    });

  const toggleSort = (col: number) => {
    setSort((s) =>
      s && s.col === col ? { col, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { col, dir: 'asc' },
    );
  };

  const cycleColAlign = (col: number) => commit(setAlign(model, col, cycleAlign(model.align[col] ?? '')));

  const clearFilters = () => {
    setConds({});
    setSort(null);
    setMode('and');
  };

  const doCopy = async (format: 'tsv' | 'markdown') => {
    if (!selRange) return;
    const ok = await copyText(copyRange(model, selRange, format));
    flashMsg(ok ? (format === 'tsv' ? tr("Скопировано (TSV)") : tr("Скопировано (Markdown)")) : tr("Не удалось скопировать"));
  };

  const onPaste = (e: ClipboardEvent) => {
    if (!active || active.row < 0) return;
    const raw = e.clipboardData?.getData('text/plain') ?? '';
    const looksStructured = raw.includes('\n') || raw.includes('\t') || raw.includes('|');
    if (!looksStructured) return;
    const matrix = parseClipboardTable(raw);
    if (!matrix.length || !matrix[0].length) return;
    e.preventDefault();
    const start: CellPos = { row: Math.max(0, active.row), col: Math.max(0, active.col) };
    const next = pasteMatrix(model, start, matrix);
    commit(next);
    setSel({
      anchor: start,
      focus: {
        row: Math.min(start.row + matrix.length - 1, next.rows.length - 1),
        col: Math.min(start.col + (matrix[0]?.length ?? 1) - 1, next.header.length - 1),
      },
    });
    flashMsg(tr("Вставлено из буфера"));
  };

  const renderCell = (ri: number, ci: number) => {
    const val = model.rows[ri]?.[ci] ?? '';
    const type: TableColType = model.meta?.types?.[ci] ?? 'text';
    const numCls = type === 'number' ? ' table-grid__cell--num' : '';
    if (type === 'checkbox') {
      const checked = val.trim().toLowerCase() === 'true' || val.trim() === '1';
      return (
        <button
          type="button"
          class={checked ? 'table-grid__check is-on' : 'table-grid__check'}
          role="checkbox"
          aria-checked={checked}
          aria-label={tr("Ячейка {0}, {1}", ri + 1, ci + 1)}
          onFocus={() => setActive({ row: ri, col: ci })}
          onClick={() => commit(setCell(model, ri, ci, checked ? '' : 'true'))}
        >
          {checked ? '✓' : ''}
        </button>
      );
    }
    if (type === 'date') {
      const iso = /^\d{4}-\d{2}-\d{2}$/.test(val.trim());
      if (val === '' || iso) {
        return (
          <input
            type="date"
            class={'table-grid__cell table-grid__cell--date' + numCls}
            value={val}
            aria-label={tr("Ячейка {0}, {1}", ri + 1, ci + 1)}
            onFocus={() => setActive({ row: ri, col: ci })}
            onInput={(e) => commit(setCell(model, ri, ci, e.currentTarget.value))}
          />
        );
      }
    }
    return (
      <input
        class={'table-grid__cell' + numCls}
        value={val}
        inputMode={type === 'number' ? 'decimal' : undefined}
        aria-label={tr("Ячейка {0}, {1}", ri + 1, ci + 1)}
        onFocus={() => setActive({ row: ri, col: ci })}
        onInput={(e) => commit(setCell(model, ri, ci, e.currentTarget.value))}
      />
    );
  };

  const selectedCount = selRange
    ? (selRange.r2 - selRange.r1 + 1) * (selRange.c2 - selRange.c1 + 1)
    : 0;

  return (
    <div class="table-block">
      <div class="table-block__bar" role="toolbar" aria-label={tr("Таблица")}>
        <button
          type="button"
          class="table-block__btn"
          title={tr("Добавить строку")}
          onClick={() => commit(addRow(model))}
        >
          {tr("+ строка")} </button>
        <button
          type="button"
          class="table-block__btn"
          title={tr("Добавить столбец")}
          onClick={() => commit(addColumn(model))}
        >
          {tr("+ столбец")} </button>
        <button
          type="button"
          class="table-block__btn"
          title={tr("Удалить столбец, где стоит курсор")}
          disabled={activeCol < 0}
          onClick={() => {
            if (activeCol < 0) return;
            commit(removeColumn(model, activeCol));
            setActive(null);
            setSel(null);
          }}
        >
          {tr("− столбец")} </button>
        <button
          type="button"
          class="table-block__btn"
          title={tr("Удалить строку, где стоит курсор")}
          disabled={activeRow < 0}
          onClick={() => {
            if (activeRow < 0) return;
            commit(removeRow(model, activeRow));
            setActive(null);
            setSel(null);
          }}
        >
          {tr("− строка")} </button>
        <button
          type="button"
          class="table-block__btn"
          title={tr("Выравнивание активного столбца")}
          disabled={activeCol < 0}
          onClick={() => cycleColAlign(activeCol)}
        >
          {tr("Выравн.:")} {activeCol >= 0 ? alignLabel((model.align[activeCol] ?? '') as TableAlign) : '·'}
        </button>
        {selRange && (
          <>
            <button
              type="button"
              class="table-block__btn"
              title={tr("Копировать выделенные ячейки (TSV)")}
              onClick={() => void doCopy('tsv')}
            >
              {tr("Копировать")}{selectedCount > 1 ? ` (${selectedCount})` : ''}
            </button>
            <button
              type="button"
              class="table-block__btn"
              title={tr("Копировать выделение как Markdown-таблицу")}
              onClick={() => void doCopy('markdown')}
            >
              MD
            </button>
            <button
              type="button"
              class="table-block__btn"
              title={tr("Очистить выделенные ячейки")}
              onClick={() => commit(clearRange(model, selRange))}
            >
              {tr("Очистить")} </button>
          </>
        )}
        {filtersActive && (
          <button
            type="button"
            class="table-block__btn"
            title={tr("Как объединять условия фильтра: все (И) или любое (ИЛИ)")}
            onClick={() => setMode((m) => (m === 'and' ? 'or' : 'and'))}
          >
            {tr("Условия:")} {mode === 'and' ? tr("И") : tr("ИЛИ")}
          </button>
        )}
        {(filtersActive || sort) && (
          <button type="button" class="table-block__btn" onClick={clearFilters}>
            {tr("Сбросить фильтры")} </button>
        )}
        <span class="table-block__spacer" />
        <button
          type="button"
          class={summaryOpen ? 'table-block__btn is-active' : 'table-block__btn'}
          title={tr("Итоговая строка: сумма, среднее, минимум, максимум, количество")}
          aria-pressed={summaryOpen}
          onClick={() => setSummaryOpen((v) => !v)}
        >
          {tr("Итоги")} </button>
        <button
          type="button"
          class={settingsOpen ? 'table-block__btn is-active' : 'table-block__btn'}
          aria-pressed={settingsOpen}
          onClick={() => setSettingsOpen((v) => !v)}
        >
          {tr("Настройки")} </button>
      </div>

      {settingsOpen && (
        <div class="table-block__settings">
          <label class="table-block__opt">
            <input
              type="checkbox"
              checked={striped}
              onChange={(e) => setStriped(e.currentTarget.checked)}
            />
            {tr("Чередование строк")} </label>
          <label class="table-block__opt">
            <input
              type="checkbox"
              checked={dense}
              onChange={(e) => setDense(e.currentTarget.checked)}
            />
            {tr("Компактная плотность")} </label>
          <label class="table-block__opt">
            <input
              type="checkbox"
              checked={sticky}
              onChange={(e) => setSticky(e.currentTarget.checked)}
            />
            {tr("Закрепить шапку")} </label>
          <label class="table-block__opt">
            {tr("Высота прокрутки")} <select
              value={maxHeight}
              onChange={(e) => setMaxHeight(e.currentTarget.value)}
            >
              <option value="240">{tr("Низкая")}</option>
              <option value="420">{tr("Средняя")}</option>
              <option value="640">{tr("Высокая")}</option>
              <option value="0">{tr("Без ограничения")}</option>
            </select>
          </label>
        </div>
      )}

      <div
        ref={scrollRef}
        class="table-scroll"
        style={maxHeight === '0' ? undefined : { maxHeight: `${maxHeight}px` }}
        onPaste={onPaste}
        onScroll={(e) => {
          if (virtualize) setScrollTop(e.currentTarget.scrollTop);
        }}
      >
        <table
          class={
            'table-grid' +
            (striped ? ' is-striped' : '') +
            (dense ? ' is-dense' : '') +
            (sticky ? ' is-sticky' : '')
          }
          onCopy={(e) => {
            if (!selRange) return;
            const multi = selRange.r1 !== selRange.r2 || selRange.c1 !== selRange.c2;
            if (!multi) return;
            e.clipboardData?.setData('text/plain', copyRange(model, selRange, 'tsv'));
            e.preventDefault();
            flashMsg(tr("Скопировано (TSV)"));
          }}
        >
          <thead>
            <tr>
              {model.header.map((h, ci) => {
                const w = colWidth(ci);
                const cond = condFor(ci);
                return (
                  <th
                    key={ci}
                    class={ALIGN_CLASS[(model.align[ci] ?? '') as TableAlign]}
                    style={w > 0 ? { width: `${w}px`, minWidth: `${w}px` } : undefined}
                  >
                    <div class="table-grid__head">
                      <input
                        class="table-grid__head-input"
                        value={h}
                        placeholder={tr("Столбец {0}", ci + 1)}
                        aria-label={tr("Заголовок столбца {0}", ci + 1)}
                        onInput={(e) => commit(setCell(model, -1, ci, e.currentTarget.value))}
                        onFocus={() => setActive({ row: -1, col: ci })}
                      />
                      <button
                        type="button"
                        class={sort && sort.col === ci ? 'table-grid__sort is-active' : 'table-grid__sort'}
                        title={tr("Сортировать по столбцу")}
                        onClick={() => toggleSort(ci)}
                      >
                        {sort && sort.col === ci ? (sort.dir === 'asc' ? '▲' : '▼') : '↕'}
                      </button>
                      <button
                        type="button"
                        class="table-grid__align"
                        title={tr("Переключить выравнивание столбца")}
                        onClick={() => cycleColAlign(ci)}
                      >
                        {alignLabel((model.align[ci] ?? '') as TableAlign)}
                      </button>
                    </div>
                    <div class="table-grid__tools">
                      <select
                        class="table-grid__type"
                        title={tr("Тип данных колонки")}
                        aria-label={tr("Тип столбца {0}", ci + 1)}
                        value={model.meta?.types?.[ci] ?? 'text'}
                        onChange={(e) =>
                          commit(setColType(model, ci, e.currentTarget.value as TableColType))
                        }
                      >
                        {TYPE_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div class="table-grid__filter-row">
                      <select
                        class="table-grid__filter-op"
                        aria-label={tr("Условие фильтра {0}", ci + 1)}
                        value={cond.op}
                        onChange={(e) => setCond(ci, { op: e.currentTarget.value as FilterOp })}
                      >
                        {FILTER_OPS.map((o) => (
                          <option key={o.op} value={o.op}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                      {cond.op !== 'empty' && cond.op !== 'notEmpty' && (
                        <input
                          class="table-grid__filter"
                          value={cond.value}
                          placeholder={tr("Фильтр…")}
                          aria-label={tr("Фильтр по столбцу {0}", ci + 1)}
                          onInput={(e) => setCond(ci, { value: e.currentTarget.value })}
                        />
                      )}
                    </div>
                    <span
                      class="table-grid__resize"
                      title={tr("Потяните, чтобы изменить ширину столбца")}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const th = (e.currentTarget as HTMLElement).closest('th') as HTMLElement | null;
                        const startWidth = w > 0 ? w : th?.getBoundingClientRect().width || 140;
                        setResizing({ col: ci, startX: e.clientX, startWidth });
                      }}
                    />
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {virtualize && vw.topPad > 0 && (
              <tr class="table-grid__spacer" aria-hidden="true">
                <td colSpan={model.header.length} style={{ height: `${vw.topPad}px` }} />
              </tr>
            )}
            {renderedOrder.map((ri) => {
              const row = model.rows[ri];
              return (
                <tr key={ri}>
                  {model.header.map((_, ci) => {
                    const selected = !!selRange && inRange(selRange, ri, ci);
                    const preview = !!fillPreview && inRange(fillPreview, ri, ci);
                    const isActive = !!active && active.row === ri && active.col === ci;
                    const isHandle =
                      !!selRange &&
                      ri === selRange.r2 &&
                      ci === selRange.c2 &&
                      model.rows.length > 0 &&
                      orderSet.has(ri);
                    const tdCls =
                      ALIGN_CLASS[(model.align[ci] ?? '') as TableAlign] +
                      (selected ? ' is-selected' : '') +
                      (preview ? ' is-fill-preview' : '') +
                      (isActive ? ' is-active-cell' : '');
                    return (
                      <td
                        key={ci}
                        class={tdCls}
                        onMouseDown={() => {
                          setSel({ anchor: { row: ri, col: ci }, focus: { row: ri, col: ci } });
                          setActive({ row: ri, col: ci });
                          setDragSel(true);
                        }}
                        onMouseEnter={() => {
                          if (dragSel) {
                            setSel((s) => (s ? { ...s, focus: { row: ri, col: ci } } : s));
                          }
                          if (fillDrag) {
                            setFill((f) =>
                              f
                                ? {
                                    ...f,
                                    target: normalizeRange(
                                      { row: f.source.r1, col: f.source.c1 },
                                      { row: ri, col: ci },
                                    ),
                                  }
                                : f,
                            );
                          }
                        }}
                      >
                        {renderCell(ri, ci)}
                        {isHandle && (
                          <span
                            class="table-grid__fill"
                            title={tr("Потяните, чтобы заполнить ячейки")}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setFill({ source: selRange, target: selRange });
                              setFillDrag(true);
                            }}
                          />
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {virtualize && vw.bottomPad > 0 && (
              <tr class="table-grid__spacer" aria-hidden="true">
                <td colSpan={model.header.length} style={{ height: `${vw.bottomPad}px` }} />
              </tr>
            )}
          </tbody>
          {summaryOpen && (
            <tfoot>
              <tr>
                {model.header.map((_, ci) => {
                  const fn = model.meta?.summary?.[ci] ?? '';
                  const val = fn ? summaryValue(model, ci, fn, order) : '';
                  return (
                    <td
                      key={ci}
                      class={
                        ALIGN_CLASS[(model.align[ci] ?? '') as TableAlign] + ' table-grid__summary-cell'
                      }
                    >
                      <div class="table-grid__summary">
                        <select
                          class="table-grid__summary-select"
                          title={tr("Итоговая функция колонки")}
                          aria-label={tr("Итог столбца {0}", ci + 1)}
                          value={fn}
                          onChange={(e) =>
                            commit(setSummary(model, ci, e.currentTarget.value as TableSummary))
                          }
                        >
                          {SUMMARY_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                        {val !== '' && <span class="table-grid__summary-val">{val}</span>}
                      </div>
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          )}
        </table>
        {order.length === 0 && (
          <div class="table-grid__empty">
            {model.rows.length === 0
              ? tr("Строк нет — нажмите «+ строка».")
              : tr("Нет строк, подходящих под фильтр.")}
          </div>
        )}
      </div>

      <div class="table-block__foot">
        <span>
          {model.rows.length} {plural(model.rows.length, tr("строка"), tr("строки"), tr("строк"))} ·{' '}
          {model.header.length} {plural(model.header.length, tr("столбец"), tr("столбца"), tr("столбцов"))}
        </span>
        {filtersActive && (
          <span>
            {' '}
            {tr("· показано")} {order.length} {tr("из")} {model.rows.length}
          </span>
        )}
        {selRange && selectedCount > 1 && (
          <span>
            {' '}
            {tr("· выделено")} {selRange.r2 - selRange.r1 + 1}×{selRange.c2 - selRange.c1 + 1}
          </span>
        )}
        {flash && <span class="table-block__flash"> · {flash}</span>}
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
