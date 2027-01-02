import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as facade from './dbUi';

/**
 * Тест-страж фасада слоя БД (P0-1).
 *
 * 1) Никакой файл в src/ (кроме самого db/dbModel/dbUi и db-тестов) не импортирует
 *    напрямую из ./db или ./dbModel — только из фасада ./dbUi.
 * 2) Фасад реэкспортирует функции, которые потребители реально используют
 *    (по факту импортов в src/).
 */

const srcDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Файлы, которым разрешено импортировать напрямую db/dbModel: внутренний слой
// и собственные тесты слоя БД.
const ALLOWED_IMPORTERS = new Set([
  'core/db.ts',
  'core/dbModel.ts',
  'core/dbUi.ts',
  'core/db.test.ts',
  'core/dbModel.test.ts',
  'core/dbUi.test.ts',
  'core/dbFacade.test.ts',
]);

const DB_CORE = join(srcDir, 'core', 'db');
const DB_MODEL_CORE = join(srcDir, 'core', 'dbModel');

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = resolve(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx|js|mjs|cjs)$/i.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

function importSpecifiers(text: string): string[] {
  const re = /(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.push(m[1]);
  return out;
}

describe('Faсad слоя БД (dbFacade)', () => {
  it('файлы вне слоя БД не импортируют напрямую ./db и ./dbModel', () => {
    const offenders: string[] = [];
    for (const file of collectSourceFiles(srcDir)) {
      const rel = relative(srcDir, file).replace(/\\/g, '/');
      if (ALLOWED_IMPORTERS.has(rel)) continue;
      const text = readFileSync(file, 'utf8');
      for (const spec of importSpecifiers(text)) {
        if (!spec.startsWith('.')) continue; // только относительные импорты
        const target = resolve(dirname(file), spec);
        if (target === DB_CORE || target === DB_MODEL_CORE) {
          offenders.push(`${rel} → ${spec}`);
        }
      }
    }
    expect(
      offenders,
      `прямой импорт слоя БД вне фасада:\n${offenders.join('\n')}`,
    ).toEqual([]);
  });

  it('фасад реэкспортирует функции, которые потребители используют', () => {
    const required = [
      // legacy db (BlockEditor, render, dbLinks, baseEmbed, export/baseEmbed-тесты)
      'createDatabase',
      'parseDatabase',
      'serializeDatabase',
      // dbModel (render, BlockEditor, baseEmbed, baseEmbed.test)
      'parseBaseEmbed',
      'parseBaseFile',
      'serializeBaseFile',
      // dbModel (DatabaseBlock)
      'DB_PROP_TYPES',
      'DB2_VIEW_TYPES',
      // dbUi-обёртки и реэкспорты dbModel (DatabaseBlock, baseEmbed, export, render, dbLinks, baseEmbed.test)
      'addColumn',
      'addRow',
      'updateCell',
      'addView',
      'currentView',
      'columnStatistics',
      'dbToUi',
      'deleteRow',
      'effectiveCellValue',
      'exportViewCsv',
      'formatCellValue',
      'groupModelRows',
      'importCsvToModel',
      'monthGrid',
      'removeColumn',
      'removeTemplate',
      'removeViewFromModel',
      'rowsByDateMap',
      'rowsForView',
      'saveRowValues',
      'setActiveView',
      'templateFromRow',
      'updateColumn',
      'updateModelName',
      'updateView',
      'updateViewFilterQuery',
      'uiToDb',
      'visibleColumns',
      'parseDbUi',
      'serializeDbUi',
      'DB2_VIEW_LABELS',
      'buildFormFields',
      'feedItems',
      'FILTER_OPS',
      'STAT_OPTIONS',
    ];
    const missing: string[] = [];
    for (const name of required) {
      if (typeof (facade as unknown as Record<string, unknown>)[name] === 'undefined') {
        missing.push(name);
      }
    }
    expect(missing, `фасад не экспортирует: ${missing.join(', ')}`).toEqual([]);
  });

  it('обёртки модели (addRow/updateCell) из фасада — семантика dbUi, а не legacy db', () => {
    const model = facade.dbToUi(facade.createDatabase());
    const withRow = facade.addRow(model);
    expect(withRow.rows).toHaveLength(model.rows.length + 1);
    expect(withRow.rows[0]).toBeDefined();
    expect(typeof withRow.rows[0].id).toBe('string');
  });
});
