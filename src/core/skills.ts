import { tr } from './i18n';
/**
 * Библиотека ИИ-навыков itsnotes: разбор и сериализация SKILL.md
 * (простой frontmatter без внешних YAML-библиотек), встроенные навыки,
 * поиск/фильтр, подстановка плейсхолдеров и валидация.
 */

/** ИИ-навык: инструкция для модели с метаданными. */
export interface Skill {
  id: string;
  name: string;
  description: string;
  instructions: string;
  tags?: string[];
  allowedTools?: string[];
  model?: string;
  category?: string;
}

/** Поддерживаемые плейсхолдеры шаблона навыка. */
export const SKILL_PLACEHOLDERS = ['selection', 'page', 'query'] as const;
export type SkillPlaceholder = (typeof SKILL_PLACEHOLDERS)[number];
export type SkillVars = Partial<Record<SkillPlaceholder, string>>;

export interface SkillValidationResult {
  ok: boolean;
  errors: string[];
}

export interface SearchSkillsOptions {
  tag?: string;
  category?: string;
  limit?: number;
}

const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

/** Транслитерирует строку в id навыка: латиница, цифры и дефис. */
export function slugifySkillId(input: string): string {
  const src = typeof input === 'string' ? input : '';
  let out = '';
  for (const ch of src.toLowerCase()) {
    if (/[a-z0-9]/.test(ch)) out += ch;
    else if (ch in TRANSLIT) out += TRANSLIT[ch];
    else out += '-';
  }
  out = out.replace(/-+/g, '-').replace(/^-+|-+$/g, '');
  return out || 'skill';
}

/** Значение frontmatter: строка в кавычках или без них. */
function parseScalar(raw: string): string {
  const v = (raw ?? '').trim();
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    try {
      return String(JSON.parse(v));
    } catch {
      return v.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
  }
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) {
    return v.slice(1, -1).replace(/''/g, "'");
  }
  return v;
}

/** Сериализует скаляр frontmatter; при необходимости заключает в кавычки. */
function formatScalar(value: string): string {
  const v = typeof value === 'string' ? value : '';
  if (v === '') return '""';
  const needsQuote =
    /^\s|\s$/.test(v) ||
    /[:#\n\r\t"']/.test(v) ||
    /^[-?[\]{}&*!|>%@`]/.test(v);
  return needsQuote ? JSON.stringify(v) : v;
}

/** Список значений во frontmatter: `a, b` или `[a, b]`, с кавычками. */
function parseList(raw: string): string[] {
  let s = (raw ?? '').trim();
  if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1);
  if (!s.trim()) return [];
  const parts: string[] = [];
  let cur = '';
  let quote: string | null = null;
  let esc = false;
  for (const ch of s) {
    if (esc) {
      cur += ch;
      esc = false;
      continue;
    }
    if (ch === '\\' && quote === '"') {
      cur += ch;
      esc = true;
      continue;
    }
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === ',') {
      parts.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  parts.push(cur);
  return parts.map((p) => parseScalar(p).trim()).filter((p) => p.length > 0);
}

/** Один элемент списка для frontmatter. */
function formatListItem(item: string): string {
  const v = String(item ?? '').trim();
  if (v === '' || /[,[\]"':\n\r]/.test(v) || /^\s|\s$/.test(v)) return JSON.stringify(v);
  return v;
}

/** Разбирает SKILL.md: frontmatter (--- … ---) + тело-инструкции. */
export function parseSkillMarkdown(markdown: string): Skill {
  const src = (typeof markdown === 'string' ? markdown : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = src.split('\n');
  if (lines.length === 0 || lines[0].trim() !== '---') {
    throw new Error(tr("Не найден frontmatter навыка (ожидается строка ---)"));
  }
  let end = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === '---') {
      end = i;
      break;
    }
  }
  if (end === -1) throw new Error(tr("Не закрыт frontmatter навыка (нет завершающей строки ---)"));

  const fields = new Map<string, string>();
  for (let i = 1; i < end; i += 1) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase().replace(/[-_]/g, '');
    fields.set(key, line.slice(idx + 1).trim());
  }

  const name = parseScalar(fields.get('name') ?? '');
  if (!name.trim()) throw new Error(tr("Во frontmatter навыка не указано поле name"));
  const description = parseScalar(fields.get('description') ?? '');
  const explicitId = parseScalar(fields.get('id') ?? '').trim();
  const tags = fields.has('tags') ? parseList(fields.get('tags') ?? '') : [];
  const allowedTools = fields.has('allowedtools') ? parseList(fields.get('allowedtools') ?? '') : [];
  const model = parseScalar(fields.get('model') ?? '').trim();
  const category = parseScalar(fields.get('category') ?? '').trim();
  const instructions = lines.slice(end + 1).join('\n').trim();

  const skill: Skill = {
    id: explicitId || slugifySkillId(name),
    name,
    description,
    instructions,
  };
  if (tags.length > 0) skill.tags = tags;
  if (allowedTools.length > 0) skill.allowedTools = allowedTools;
  if (model) skill.model = model;
  if (category) skill.category = category;
  return skill;
}

/** Сериализует навык в SKILL.md (frontmatter + тело-инструкции). */
export function serializeSkillMarkdown(skill: Skill): string {
  const fm: string[] = ['---'];
  fm.push(`name: ${formatScalar(skill.name ?? '')}`);
  fm.push(`description: ${formatScalar(skill.description ?? '')}`);
  const id = (skill.id ?? '').trim();
  if (id && id !== slugifySkillId(skill.name ?? '')) fm.push(`id: ${formatScalar(id)}`);
  if (skill.category && skill.category.trim()) fm.push(`category: ${formatScalar(skill.category)}`);
  const tags = (skill.tags ?? []).map((t) => t.trim()).filter(Boolean);
  if (tags.length > 0) fm.push(`tags: ${tags.map(formatListItem).join(', ')}`);
  const tools = (skill.allowedTools ?? []).map((t) => t.trim()).filter(Boolean);
  if (tools.length > 0) fm.push(`allowedTools: ${tools.map(formatListItem).join(', ')}`);
  if (skill.model && skill.model.trim()) fm.push(`model: ${formatScalar(skill.model)}`);
  fm.push('---');
  const body = (skill.instructions ?? '').trim();
  return body ? `${fm.join('\n')}\n\n${body}\n` : `${fm.join('\n')}\n`;
}

/** Встроенные навыки библиотеки. */
export const BUILTIN_SKILLS: Skill[] = [
  {
    id: 'review',
    name: tr("Рецензия"),
    description: tr("Подробная рецензия фрагмента: структура, ясность, аргументация и правки."),
    instructions:
      tr("Ты — внимательный редактор. Дай рецензию на фрагмент ниже: оцени структуру, ясность и аргументацию, ") +
      tr("перечисли сильные и слабые места, предложи конкретные правки. Пиши по-русски, без лишних вступлений.\n\n") +
      tr("Фрагмент:\n{{selection}}"),
    tags: [tr("редактура"), tr("анализ")],
    category: tr("Редактура"),
  },
  {
    id: 'simplify',
    name: tr("Переписать проще"),
    description: tr("Переписать текст проще и короче, сохранив смысл и факты."),
    instructions:
      tr("Перепиши текст ниже проще и короче: убери канцеляризмы и повторы, разбей длинные предложения, ") +
      tr("сохрани смысл и факты. Верни только исправленный текст на русском языке.\n\n") +
      tr("Текст:\n{{selection}}"),
    tags: [tr("редактура"), tr("стиль")],
    category: tr("Редактура"),
  },
  {
    id: 'meeting-notes',
    name: tr("Конспект встречи"),
    description: tr("Собрать конспект встречи: решения, задачи, ответственные и сроки."),
    instructions:
      tr("Составь конспект встречи по тексту заметки: краткое резюме, принятые решения, ") +
      tr("задачи с ответственными и сроками (если указаны), открытые вопросы. Пиши по-русски.\n\n") +
      tr("Заметка:\n{{page}}"),
    tags: [tr("встречи"), tr("конспект")],
    model: 'gpt-4o',
    category: tr("Встречи"),
  },
  {
    id: 'checklist',
    name: tr("Чек-лист"),
    description: tr("Превратить задачу или текст в практичный пошаговый чек-лист."),
    instructions:
      tr("Составь пошаговый чек-лист по теме запроса с учётом контекста. Пункты короткие, действия в повелительном ") +
      tr("наклонении, без воды. Верни маркированный список на русском языке.\n\n") +
      tr("Запрос: {{query}}\n\nКонтекст:\n{{selection}}"),
    tags: [tr("планирование"), tr("чек-лист")],
    model: 'gpt-4o-mini',
    category: tr("Планирование"),
  },
  {
    id: 'compare-pages',
    name: tr("Сравнение страниц"),
    description: tr("Сравнить две страницы или заметки: общее, различия, выводы."),
    instructions:
      tr("Сравни материалы из контекста: выдели общее, ключевые различия и сделай вывод. ") +
      tr("Оформи сравнительную таблицу и короткое резюме на русском языке.\n\n") +
      tr("Фокус сравнения: {{query}}\n\nМатериалы:\n{{page}}"),
    tags: [tr("анализ"), tr("сравнение"), tr("страницы")],
    allowedTools: ['read_pages', 'search_notes'],
    model: 'gpt-4o',
    category: tr("Анализ"),
  },
];

/** Нормализация строки для поиска: регистр и ё → е. */
function normText(s: string): string {
  return (typeof s === 'string' ? s : '').toLowerCase().replace(/ё/g, 'е' /* i18n-keep */);
}

/** Фильтр навыков по тегу и категории (без учёта регистра). */
export function filterSkills(skills: Skill[], opts: { tag?: string; category?: string } = {}): Skill[] {
  const list = Array.isArray(skills) ? skills.filter((s): s is Skill => Boolean(s)) : [];
  const tag = opts.tag ? normText(opts.tag) : '';
  const category = opts.category ? normText(opts.category) : '';
  return list.filter((s) => {
    if (tag && !(s.tags ?? []).some((t) => normText(t) === tag)) return false;
    if (category && normText(s.category ?? '') !== category) return false;
    return true;
  });
}

/** Поиск навыков по запросу (имя, описание, теги, категория, инструкции) с ранжированием. */
export function searchSkills(
  skills: Skill[],
  query: string,
  opts: SearchSkillsOptions = {},
): Skill[] {
  const filtered = filterSkills(skills, opts);
  const terms = normText(query).split(/\s+/).filter(Boolean);
  let ranked: Array<{ skill: Skill; score: number }>;
  if (terms.length === 0) {
    ranked = filtered.map((skill) => ({ skill, score: 0 }));
  } else {
    ranked = [];
    for (const skill of filtered) {
      const name = normText(skill.name);
      const desc = normText(skill.description);
      const instr = normText(skill.instructions);
      const category = normText(skill.category ?? '');
      const tags = (skill.tags ?? []).map(normText);
      let total = 0;
      let allMatched = true;
      for (const term of terms) {
        let s = 0;
        if (name === term) s += 100;
        else if (name.startsWith(term)) s += 60;
        else if (name.includes(term)) s += 40;
        if (desc.includes(term)) s += 20;
        for (const tag of tags) {
          if (tag === term) s += 24;
          else if (tag.includes(term)) s += 12;
        }
        if (category.includes(term)) s += 10;
        if (instr.includes(term)) s += 3;
        if (s === 0) {
          allMatched = false;
          break;
        }
        total += s;
      }
      if (allMatched) ranked.push({ skill, score: total });
    }
  }
  ranked.sort(
    (a, b) =>
      b.score - a.score ||
      a.skill.name.localeCompare(b.skill.name, 'ru') ||
      a.skill.id.localeCompare(b.skill.id),
  );
  let out = ranked.map((r) => r.skill);
  if (typeof opts.limit === 'number' && Number.isFinite(opts.limit)) {
    out = out.slice(0, Math.max(0, Math.floor(opts.limit)));
  }
  return out;
}

/** Подставляет значения в плейсхолдеры {{selection}}, {{page}}, {{query}}. */
export function fillPlaceholders(template: string, vars: SkillVars = {}): string {
  if (typeof template !== 'string') return '';
  return template.replace(/\{\{\s*(selection|page|query)\s*\}\}/gi, (_m, rawKey: string) => {
    const key = rawKey.toLowerCase() as SkillPlaceholder;
    const value = vars[key];
    return value === undefined || value === null ? '' : String(value);
  });
}

/** Инструкции навыка с подставленными плейсхолдерами. */
export function renderSkill(skill: Skill, vars: SkillVars = {}): string {
  return fillPlaceholders(skill.instructions ?? '', vars);
}

/** Проверка навыка: обязательные поля, id, теги, инструменты, уникальность id. */
export function validateSkill(skill: Skill, existingIds: Iterable<string> = []): SkillValidationResult {
  const errors: string[] = [];
  const s = skill as Partial<Skill> | null | undefined;
  if (!s || typeof s !== 'object') return { ok: false, errors: [tr("Навык не передан")] };
  const id = typeof s.id === 'string' ? s.id.trim() : '';
  if (!id) errors.push(tr("Не указан id навыка"));
  else if (!/^[a-z0-9][a-z0-9-]*$/.test(id) || id.length > 64) {
    errors.push(tr("Некорректный id навыка: допустимы латинские буквы в нижнем регистре, цифры и дефис"));
  } else {
    const taken = new Set<string>();
    for (const ex of existingIds ?? []) {
      if (typeof ex === 'string') taken.add(ex.trim().toLowerCase());
    }
    if (taken.has(id.toLowerCase())) errors.push(tr("Идентификатор навыка уже занят: {0}", id));
  }
  if (typeof s.name !== 'string' || !s.name.trim()) errors.push(tr("Не указано название навыка (name)"));
  if (typeof s.description !== 'string' || !s.description.trim()) {
    errors.push(tr("Не указано описание навыка (description)"));
  }
  if (typeof s.instructions !== 'string' || !s.instructions.trim()) {
    errors.push(tr("Не заданы инструкции навыка (instructions)"));
  }
  if (s.tags !== undefined) {
    if (!Array.isArray(s.tags)) errors.push(tr("Поле tags должно быть массивом строк"));
    else if (s.tags.some((t) => typeof t !== 'string' || !t.trim())) errors.push(tr("Пустой тег в tags"));
  }
  if (s.allowedTools !== undefined) {
    if (!Array.isArray(s.allowedTools)) errors.push(tr("Поле allowedTools должно быть массивом строк"));
    else if (s.allowedTools.some((t) => typeof t !== 'string' || !t.trim())) {
      errors.push(tr("Пустой инструмент в allowedTools"));
    }
  }
  if (s.model !== undefined && (typeof s.model !== 'string' || !s.model.trim())) {
    errors.push(tr("Пустое значение model"));
  }
  if (s.category !== undefined && (typeof s.category !== 'string' || !s.category.trim())) {
    errors.push(tr("Пустое значение category"));
  }
  return { ok: errors.length === 0, errors };
}

/** Возвращает свободный id: base, base-2, base-3, … */
export function uniqueSkillId(baseId: string, existingIds: Iterable<string> = []): string {
  const base = slugifySkillId(baseId);
  const taken = new Set<string>();
  for (const ex of existingIds ?? []) {
    if (typeof ex === 'string') taken.add(ex.trim().toLowerCase());
  }
  if (!taken.has(base)) return base;
  for (let n = 2; n < 100000; n += 1) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base}-${Date.now()}`;
}
