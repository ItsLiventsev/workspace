import { tr } from './i18n';
import { parseDatabase, type Database } from './db';
import { parseBaseEmbed, parseBaseFile, type BaseEmbed, type BaseFileData } from './db2';
import {
  currentView,
  dbToUi,
  effectiveCellValue,
  formatCellValue,
  rowsForView,
  visibleColumns,
  type Db2UiModel,
  type Db2RelatedTable,
} from './db2ui';
import type { DbViewConfig } from './db2';
import { collectRelatedTables } from './dbLinks';
import type { Page } from './types';

/** Контекст разрешения встраивания `![[Имя.base#View]]`. */
export interface BaseEmbedContext {
  pages?: Page[];
  /** Содержимое sidecar-файлов `.base` (ключ — путь или имя файла). */
  baseFiles?: Record<string, string>;
  /** id блока для `data-block-id` в HTML. */
  blockId?: string;
  /** Максимум строк в превью (по умолчанию 100). */
  maxRows?: number;
}

export interface ResolvedBaseEmbed {
  ref: BaseEmbed;
  model: Db2UiModel;
  view?: DbViewConfig;
  /** Запрошенное в ссылке представление не найдено. */
  missingView?: boolean;
  baseFile?: BaseFileData;
}

/** Нормализованное имя базы: без `.base`, пробелов по краям и в нижнем регистре. */
export function normalizeBaseName(name: string | null | undefined): string {
  return String(name ?? '')
    .trim()
    .replace(/\.base$/i, '')
    .trim()
    .toLowerCase();
}

/** Достаёт из дампа vault только sidecar-файлы `.base`. */
export function baseFilesFromDump(files: Record<string, string> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [path, content] of Object.entries(files ?? {})) {
    if (typeof content !== 'string') continue;
    const normalized = path.replace(/\\/g, '/');
    const file = normalized.split('/').pop() ?? normalized;
    if (/\.base$/i.test(file)) out[normalized] = content;
  }
  return out;
}

/** Ищет содержимое `.base`-файла по имени (без учёта пути/регистра). */
export function findBaseFileContent(
  baseFiles: Record<string, string> | null | undefined,
  name: string,
): string | undefined {
  const needle = normalizeBaseName(name);
  if (!needle) return undefined;
  for (const [path, content] of Object.entries(baseFiles ?? {})) {
    if (typeof content !== 'string') continue;
    const normalized = path.replace(/\\/g, '/');
    const file = normalized.split('/').pop() ?? normalized;
    if (/\.base$/i.test(file) && normalizeBaseName(file) === needle) return content;
  }
  return undefined;
}

/** Находит database-блок по имени базы (с запасным совпадением по заголовку страницы). */
export function findDatabaseByName(pages: Page[] | null | undefined, name: string): Database | null {
  const needle = normalizeBaseName(name);
  if (!needle) return null;
  const list = pages ?? [];
  for (const page of list) {
    for (const b of page?.blocks ?? []) {
      if (!b || b.type !== 'db') continue;
      let db: Database | null = null;
      try {
        db = parseDatabase(b.text ?? '');
      } catch {
        db = null;
      }
      if (db && normalizeBaseName(db.name) === needle) return db;
    }
  }
  for (const page of list) {
    if (normalizeBaseName(page?.title) !== needle) continue;
    for (const b of page?.blocks ?? []) {
      if (!b || b.type !== 'db') continue;
      try {
        const db = parseDatabase(b.text ?? '');
        if (db) return db;
      } catch {
        /* skip */
      }
    }
  }
  return null;
}

/**
 * Разрешает `.base`-встраивание в модель базы и выбранное представление.
 * Данные берутся из `db`-блока с тем же именем, представления — из `.base`-файла
 * (если он есть) или из самой базы.
 */
export function resolveBaseEmbed(
  refOrText: string | BaseEmbed,
  ctx: BaseEmbedContext = {},
): ResolvedBaseEmbed | null {
  const ref = typeof refOrText === 'string' ? parseBaseEmbed(refOrText) : refOrText;
  if (!ref) return null;
  const pages = ctx.pages ?? [];
  const db = findDatabaseByName(pages, ref.name);
  if (!db) return null;

  const related: Record<string, Db2RelatedTable> = collectRelatedTables(pages);
  let model = dbToUi(db, { related });

  let baseFile: BaseFileData | undefined;
  const rawBase = findBaseFileContent(ctx.baseFiles, ref.name);
  if (rawBase) {
    const parsed = parseBaseFile(rawBase);
    if (parsed) {
      baseFile = parsed;
      if (parsed.views.length > 0) {
        model = { ...model, views: parsed.views };
      }
    }
  }

  let view: DbViewConfig | undefined;
  let missingView = false;
  const wanted = (ref.view ?? '').trim();
  if (wanted) {
    const needle = wanted.toLowerCase();
    view = model.views.find(
      (v) => (v.name ?? '').trim().toLowerCase() === needle || v.id === wanted,
    );
    if (!view) missingView = true;
  } else {
    view = currentView(model);
  }

  return {
    ref,
    model,
    view,
    ...(missingView ? { missingView: true } : {}),
    ...(baseFile ? { baseFile } : {}),
  };
}

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** HTML-превью `.base`-встраивания (используется в «Просмотре», экспорте и редакторе). */
export function renderBaseEmbedHtml(refOrText: string | BaseEmbed, ctx: BaseEmbedContext = {}): string {
  const ref = typeof refOrText === 'string' ? parseBaseEmbed(refOrText) : refOrText;
  if (!ref) return '';
  const idAttr = ctx.blockId ? ` data-block-id="${esc(ctx.blockId)}"` : '';
  const resolved = resolveBaseEmbed(ref, ctx);
  if (!resolved) {
    return tr("<p{0} class=\"md-placeholder\">🗂 .base: «{1}» — база не найдена</p>", idAttr, esc(ref.name));
  }
  if (resolved.missingView) {
    return tr("<p{0} class=\"md-placeholder\">🗂 {1}.base: представление «{2}» не найдено</p>", idAttr, esc(ref.name), esc(ref.view ?? ''));
  }
  const { model, view } = resolved;
  const cols = visibleColumns(model, view ?? null);
  const rows = rowsForView(model, view ?? null);
  const limit =
    typeof ctx.maxRows === 'number' && Number.isFinite(ctx.maxRows) && ctx.maxRows > 0
      ? Math.floor(ctx.maxRows)
      : 100;
  const shown = rows.slice(0, limit);
  const head = cols.map((c) => `<th>${esc(c.name)}</th>`).join('');
  const body = shown
    .map(
      (row) =>
        `<tr>${cols
          .map((c) => {
            let text = '';
            try {
              text = formatCellValue(c, effectiveCellValue(row, c));
            } catch {
              text = String(effectiveCellValue(row, c) ?? '');
            }
            return `<td>${esc(text)}</td>`;
          })
          .join('')}</tr>`,
    )
    .join('');
  const table = shown.length
    ? `<div class="md-base-embed__table"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`
    : tr("<p class=\"md-placeholder\">Записей нет</p>");
  const more =
    rows.length > shown.length
      ? tr("<div class=\"md-base-embed__more\">Показано {0} из {1}</div>", shown.length, rows.length)
      : '';
  const viewLabel = view?.name ? ` · ${esc(view.name)}` : '';
  const viewAttr = view?.name ? ` data-view="${esc(view.name)}"` : '';
  return (
    `<section${idAttr} class="md-base-embed" data-base="${esc(ref.name)}"${viewAttr}>` +
    `<div class="md-base-embed__head">🗂 ${esc(model.name || ref.name)}.base${viewLabel}</div>` +
    table +
    more +
    '</section>'
  );
}
