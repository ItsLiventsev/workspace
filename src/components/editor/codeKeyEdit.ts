/** Копирование текста в буфер с резервным путём для офлайн-окружений без Clipboard API. */
export async function copyCodeText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* переходим к резервному способу */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '0';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Блок кода: настройки отображения и клавиши редактирования
// ---------------------------------------------------------------------------

/** Сколько строк показывать в свёрнутом длинном блоке кода. */
export const CODE_COLLAPSE_LINES = 20;
export const CODE_INDENT = '  ';
export const CODE_WRAP_KEY = 'itsnotes.code.wrap';
export const CODE_NUMS_KEY = 'itsnotes.code.numbers';

/** Автопары: открывающий символ → закрывающий. */
export const CODE_PAIRS: Record<string, string> = {
  '(': ')',
  '[': ']',
  '{': '}',
  '"': '"',
  "'": "'",
  '`': '`',
};

export function readBoolPref(key: string, fallback: boolean): boolean {
  try {
    const v = window.localStorage.getItem(key);
    if (v === '1') return true;
    if (v === '0') return false;
  } catch {
    /* localStorage недоступен */
  }
  return fallback;
}

export function writeBoolPref(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, value ? '1' : '0');
  } catch {
    /* игнорируем */
  }
}

export type CodeKeyResult =
  | { kind: 'edit'; text: string; caret: number }
  | { kind: 'move'; caret: number }
  | { kind: 'none' }
  | null;

export interface CodeKeyInput {
  key: string;
  text: string;
  start: number;
  end: number;
  shift: boolean;
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  composing?: boolean;
}

/**
 * Чистая логика клавиш в блоке кода: Tab/Shift+Tab (2 пробела), Enter с сохранением
 * отступа и продолжением `//`, автопары `() [] {} "" '' `` ` `` и пропуск закрывающей.
 * `null` — клавишу обрабатывает браузер как обычно.
 */
export function codeKeyEdit(input: CodeKeyInput): CodeKeyResult {
  const { key, text, shift, ctrl, meta, alt, composing } = input;
  if (ctrl || meta || alt || composing) return null;
  const start = Math.max(0, Math.min(input.start, text.length));
  const end = Math.max(start, Math.min(input.end, text.length));

  if (key === 'Tab') {
    if (shift) {
      // Убираем до двух пробелов в начале каждой затронутой строки.
      const lineStart = text.lastIndexOf('\n', start - 1) + 1;
      let lineEnd = text.indexOf('\n', end);
      if (lineEnd < 0) lineEnd = text.length;
      const chunk = text.slice(lineStart, lineEnd);
      let removed = 0;
      let firstRemoved = 0;
      const outdented = chunk
        .split('\n')
        .map((ln, i) => {
          const m = /^ {1,2}/.exec(ln);
          const n = m ? m[0].length : 0;
          if (i === 0) firstRemoved = n;
          removed += n;
          return ln.slice(n);
        })
        .join('\n');
      if (!removed) return { kind: 'none' };
      return {
        kind: 'edit',
        text: text.slice(0, lineStart) + outdented + text.slice(lineEnd),
        caret: Math.max(lineStart, start - firstRemoved),
      };
    }
    return {
      kind: 'edit',
      text: text.slice(0, start) + CODE_INDENT + text.slice(end),
      caret: start + CODE_INDENT.length,
    };
  }

  if (key === 'Enter') {
    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    const lineBefore = text.slice(lineStart, start);
    const lead = /^[ \t]*/.exec(lineBefore)?.[0] ?? '';
    let nextIndent = lead;
    // Продолжение строчного комментария //.
    if (/^[ \t]*\/\//.test(lineBefore)) {
      nextIndent = `${lead}// `;
    } else if (/[{\[(]\s*$/.test(lineBefore)) {
      nextIndent = lead + CODE_INDENT;
    }
    const ins = `\n${nextIndent}`;
    return {
      kind: 'edit',
      text: text.slice(0, start) + ins + text.slice(end),
      caret: start + ins.length,
    };
  }

  if (key === 'Backspace' && start === end && start > 0) {
    const prev = text[start - 1] ?? '';
    const next = text[start] ?? '';
    if (CODE_PAIRS[prev] && CODE_PAIRS[prev] === next) {
      return {
        kind: 'edit',
        text: text.slice(0, start - 1) + text.slice(start + 1),
        caret: start - 1,
      };
    }
    return null;
  }

  // Автопары и пропуск уже стоящей закрывающей скобки/кавычки.
  if (Object.prototype.hasOwnProperty.call(CODE_PAIRS, key)) {
    const close = CODE_PAIRS[key];
    const nextChar = text[end] ?? '';
    const prevChar = text[start - 1] ?? '';
    if (start === end && nextChar === close && key !== '(' && key !== '[' && key !== '{') {
      // Курсор перед уже закрытой кавычкой — перешагиваем её.
      return { kind: 'move', caret: start + 1 };
    }
    const pairAllowed = nextChar === '' || /[\s)\]},.;:]/.test(nextChar);
    if (start !== end) {
      const selected = text.slice(start, end);
      const ins = key + selected + close;
      return {
        kind: 'edit',
        text: text.slice(0, start) + ins + text.slice(end),
        caret: start + ins.length,
      };
    }
    const isQuote = key === '"' || key === "'" || key === '`';
    if (isQuote && /\w/.test(prevChar)) return null;
    if (!pairAllowed) return null;
    return {
      kind: 'edit',
      text: text.slice(0, start) + key + close + text.slice(end),
      caret: start + key.length,
    };
  }

  if (key === ')' || key === ']' || key === '}' || key === '"' || key === "'" || key === '`') {
    if (start === end && (text[start] ?? '') === key) {
      return { kind: 'move', caret: start + 1 };
    }
  }

  return null;
}
