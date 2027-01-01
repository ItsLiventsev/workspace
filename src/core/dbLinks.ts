import { parseDatabase, type Database } from './db';
import { dbToUi, type Db2RelatedTable } from './db2ui';
import type { Page } from './types';

/** Все базы данных (`db`-блоки) со всех страниц в порядке обхода. */
export function collectDatabases(pages: Page[] | null | undefined): Database[] {
  const out: Database[] = [];
  for (const page of pages ?? []) {
    for (const b of page?.blocks ?? []) {
      if (!b || b.type !== 'db') continue;
      try {
        const db = parseDatabase(b.text ?? '');
        if (db) out.push(db);
      } catch {
        /* битый JSON блока — пропускаем */
      }
    }
  }
  return out;
}

/** Строит таблицы для cross-base lookup по имени/id каждой базы. */
export function relatedTablesFromDatabases(
  databases: Database[],
): Record<string, Db2RelatedTable> {
  const out: Record<string, Db2RelatedTable> = {};
  for (const db of databases ?? []) {
    const model = dbToUi(db);
    const table: Db2RelatedTable = { rows: model.rows, columns: model.columns };
    const keys = [model.name, model.id]
      .map((k) => (k ?? '').trim())
      .filter(Boolean);
    for (const key of keys) {
      if (!Object.prototype.hasOwnProperty.call(out, key)) out[key] = table;
    }
  }
  return out;
}

/** Таблицы всех баз vault для вычисления relation/lookup между базами. */
export function collectRelatedTables(
  pages: Page[] | null | undefined,
): Record<string, Db2RelatedTable> {
  return relatedTablesFromDatabases(collectDatabases(pages));
}
