#!/usr/bin/env node
/**
 * Проверка i18n: ищет кириллицу в строковых литералах, шаблонных строках и
 * JSX-тексте в src/app.tsx и src/components/*.tsx вне вызовов i18n и комментариев.
 *
 * Запуск:
 *   node scripts/check-i18n.mjs            # сводка по файлам + топ файлов
 *   node scripts/check-i18n.mjs --list     # все находки с позициями
 *   node scripts/check-i18n.mjs --top=10   # сколько файлов показывать в топе
 *   node scripts/check-i18n.mjs --max=0    # код возврата 1, если находок больше N
 *
 * Зависимостей не добавляет: используется уже установленный в проекте typescript
 * (devDependency) для разбора TSX в AST, поэтому комментарии и импорты не дают
 * ложных срабатываний, а аргументы вызовов t()/i18n.t()/pseudoLocalize() пропускаются.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, '..');
const CYRILLIC = /[\u0400-\u04FF]/;
const I18N_CALLEES = new Set(['t', 'tr', 'translate', 'tf', 'pseudoLocalize']);

const args = process.argv.slice(2);
const listAll = args.includes('--list');
const topArg = args.find((a) => a.startsWith('--top='));
const maxArg = args.find((a) => a.startsWith('--max='));
const topN = topArg ? Math.max(1, Number.parseInt(topArg.slice(6), 10) || 5) : 5;
const maxAllowed = maxArg ? Number.parseInt(maxArg.slice(6), 10) : null;

function collectFiles() {
  const files = [];
  const app = path.join(ROOT, 'src', 'app.tsx');
  if (fs.existsSync(app)) files.push(app);
  const components = path.join(ROOT, 'src', 'components');
  if (fs.existsSync(components)) {
    for (const name of fs.readdirSync(components).sort()) {
      if (name.endsWith('.tsx')) files.push(path.join(components, name));
    }
  }
  const core = path.join(ROOT, 'src', 'core');
  if (fs.existsSync(core)) {
    for (const name of fs.readdirSync(core).sort()) {
      if (
        name.endsWith('.ts') &&
        !name.endsWith('.test.ts') &&
        !name.endsWith('.bench.ts') &&
        name !== 'i18n.ts' &&
        name !== 'i18nAuto.ts'
      ) {
        files.push(path.join(core, name));
      }
    }
  }
  return files;
}

function calleeName(expr) {
  if (!expr) return '';
  if (ts.isIdentifier(expr)) return expr.text;
  if (ts.isPropertyAccessExpression(expr)) return expr.name.text;
  if (ts.isElementAccessExpression(expr) && ts.isStringLiteralLike(expr.argumentExpression)) {
    return expr.argumentExpression.text;
  }
  return '';
}

/** Узел находится внутри аргументов вызова i18n-функции (t, i18n.t, pseudoLocalize…). */
function isInsideI18n(node) {
  let cur = node.parent;
  while (cur) {
    if (ts.isTaggedTemplateExpression(cur) && I18N_CALLEES.has(calleeName(cur.tag))) {
      return true;
    }
    if (ts.isCallExpression(cur) && I18N_CALLEES.has(calleeName(cur.expression))) {
      const inArgs = cur.arguments.some((arg) => node.pos >= arg.pos && node.end <= arg.end);
      if (inArgs) return true;
    }
    cur = cur.parent;
  }
  return false;
}

function isModuleSpecifier(node) {
  const parent = node.parent;
  if (!parent) return false;
  if (
    (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) &&
    parent.moduleSpecifier === node
  ) {
    return true;
  }
  if (ts.isExternalModuleReference(parent) && parent.expression === node) return true;
  if (ts.isImportTypeNode(parent)) return true;
  return false;
}

function isTypeLiteral(node) {
  const parent = node.parent;
  return !!parent && ts.isLiteralTypeNode(parent);
}

function normalizeSnippet(text) {
  return text.replace(/\s+/g, ' ').trim().slice(0, 90);
}

/** Строка помечена как данные, а не UI-текст: `// i18n-keep` в той же строке
 *  или комментарий `i18n-keep` непосредственно перед объявлением/оператором. */
function isKeptData(node, sourceFile, lines) {
  const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
  if (/i18n-keep/.test(lines[line] ?? '')) return true;
  let cur = node;
  while (cur) {
    const start = cur.getStart(sourceFile);
    const before = sourceFile.text.slice(Math.max(0, start - 400), start);
    if (/\/\*[\s\S]*?i18n-keep[\s\S]*?\*\/\s*$/.test(before)) return true;
    cur = cur.parent;
  }
  return false;
}

function scanFile(absPath) {
  const source = fs.readFileSync(absPath, 'utf8');
  const rel = path.relative(ROOT, absPath).split(path.sep).join('/');
  const sourceFile = ts.createSourceFile(
    absPath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const findings = [];
  const lines = source.split(/\r?\n/);

  const record = (node, kind, text) => {
    const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    findings.push({
      file: rel,
      line: line + 1,
      column: character + 1,
      kind,
      text: normalizeSnippet(text),
    });
  };

  const visit = (node) => {
    if (ts.isJsxText(node)) {
      const raw = node.getText(sourceFile);
      if (CYRILLIC.test(raw)) record(node, 'JSX-текст', raw);
      return;
    }

    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (
        CYRILLIC.test(node.text) &&
        !isModuleSpecifier(node) &&
        !isTypeLiteral(node) &&
        !isInsideI18n(node) &&
        !isKeptData(node, sourceFile, lines)
      ) {
        record(node, 'строка', node.text);
      }
      return;
    }

    if (ts.isTemplateExpression(node)) {
      const parts = [node.head.text, ...node.templateSpans.map((span) => span.literal.text)];
      const joined = parts.join(' ');
      if (CYRILLIC.test(joined) && !isInsideI18n(node) && !isKeptData(node, sourceFile, lines)) {
        record(node, 'шаблон', joined);
      }
      // Выражения внутри ${…} всё равно обходим, литеральные части уже учтены.
      for (const span of node.templateSpans) visit(span.expression);
      return;
    }

    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return { rel, findings };
}

function main() {
  const files = collectFiles();
  if (files.length === 0) {
    console.error('Не найдены src/app.tsx и src/components/*.tsx — запускайте из корня проекта.');
    process.exitCode = 1;
    return;
  }

  const results = files.map(scanFile);
  const total = results.reduce((sum, r) => sum + r.findings.length, 0);
  const withFindings = results
    .filter((r) => r.findings.length > 0)
    .sort((a, b) => b.findings.length - a.findings.length || a.rel.localeCompare(b.rel));

  console.log('Проверка i18n: кириллица вне вызовов i18n и комментариев');
  console.log(`Просканировано файлов: ${results.length}`);
  console.log(`Файлов с находками: ${withFindings.length}`);
  console.log(`Осталось строк/вхождений с кириллицей: ${total}`);
  console.log('');

  if (withFindings.length === 0) {
    console.log('Находок нет — все строки вынесены в словарь i18n.');
  } else {
    console.log('По файлам:');
    for (const r of withFindings) {
      console.log(`  ${r.findings.length.toString().padStart(4)}  ${r.rel}`);
    }

    console.log('');
    console.log(`Топ-${Math.min(topN, withFindings.length)} файлов:`);
    withFindings.slice(0, topN).forEach((r, i) => {
      const lines = new Set(r.findings.map((f) => f.line)).size;
      const share = total > 0 ? Math.round((r.findings.length / total) * 100) : 0;
      console.log(
        `  ${i + 1}. ${r.rel} — ${r.findings.length} (${share}%), строк с находками: ${lines}`,
      );
    });

    if (listAll) {
      console.log('');
      console.log('Находки:');
      for (const r of withFindings) {
        for (const f of r.findings) {
          console.log(`  ${f.file}:${f.line}:${f.column} [${f.kind}] ${f.text}`);
        }
      }
    }
  }

  console.log('');
  console.log('Не проверяются (вне зоны сканера): src/components/*.ts (без .tsx), а также литералы с пометкой i18n-keep (языковые данные, не UI-текст).');

  if (maxAllowed !== null && Number.isFinite(maxAllowed) && total > maxAllowed) {
    console.error(`Превышен лимит --max=${maxAllowed}: находок ${total}.`);
    process.exitCode = 1;
  }
}

main();
