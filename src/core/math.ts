/**
 * Лёгкий рендерер формул LaTeX (подмножество) в безопасный HTML без внешних зависимостей.
 * Поддерживает: степени/индексы ^ _, \\frac{}{}, \\sqrt{}, \\text{}, греческие буквы,
 * операторы/символы (\\times, \\le, \\sum, \\to …), группы в фигурных скобках и перенос \\\\.
 */

const GREEK: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ',
  eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν',
  xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ',
  chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ',
  Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
};

const SYMBOLS: Record<string, string> = {
  times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓', le: '≤', leq: '≤', ge: '≥', geq: '≥',
  ne: '≠', neq: '≠', approx: '≈', equiv: '≡', sim: '∼', propto: '∝', infty: '∞', sum: '∑',
  prod: '∏', int: '∫', to: '→', rightarrow: '→', leftarrow: '←', leftrightarrow: '↔',
  Rightarrow: '⇒', Leftarrow: '⇐', in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆',
  supset: '⊃', cup: '∪', cap: '∩', forall: '∀', exists: '∃', partial: '∂', nabla: '∇',
  ldots: '…', cdots: '⋯', dots: '…', perp: '⊥', angle: '∠', degree: '°', prime: '′',
  quad: ' ', qquad: '  ', ',': ' ', ';': ' ', ':': ' ', '!': '', '%': '%', '$': '$', '#': '#',
};

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function unesc(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
}

/** Читает аргумент команды: группу в {…} или один токен. */
function readArg(src: string, i: number): [string, number] {
  while (src[i] === ' ') i += 1;
  if (src[i] === '{') {
    let depth = 0;
    let j = i;
    for (; j < src.length; j += 1) {
      if (src[j] === '\\') {
        j += 1;
        continue;
      }
      if (src[j] === '{') depth += 1;
      else if (src[j] === '}') {
        depth -= 1;
        if (depth === 0) return [src.slice(i + 1, j), j + 1];
      }
    }
    return [src.slice(i + 1), src.length];
  }
  if (src[i] === '\\') {
    const m = /^\\([A-Za-z]+)/.exec(src.slice(i));
    if (m) return [m[0], i + m[0].length];
  }
  return [src[i] ?? '', i + 1];
}

function convert(src: string): string {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\') {
      const nm = /^\\([A-Za-z]+)/.exec(src.slice(i));
      if (nm) {
        const name = nm[1];
        i += nm[0].length;
        if (name === 'frac') {
          const [a, i1] = readArg(src, i);
          const [b, i2] = readArg(src, i1);
          i = i2;
          out += `<span class="math-frac"><span class="math-frac__num">${convert(a)}</span><span class="math-frac__den">${convert(b)}</span></span>`;
          continue;
        }
        if (name === 'sqrt') {
          const [a, i1] = readArg(src, i);
          i = i1;
          out += `<span class="math-sqrt">√<span class="math-sqrt__body">${convert(a)}</span></span>`;
          continue;
        }
        if (name === 'text' || name === 'mathrm') {
          const [a, i1] = readArg(src, i);
          i = i1;
          out += `<span class="math-text">${esc(a)}</span>`;
          continue;
        }
        if (GREEK[name]) {
          out += GREEK[name];
          continue;
        }
        if (name in SYMBOLS) {
          out += esc(SYMBOLS[name]);
          continue;
        }
        // Неизвестная команда: выводим имя без слеша.
        out += esc(name);
        continue;
      }
      const sym = src[i + 1] ?? '';
      i += 2;
      if (sym === '\\') out += '<br>';
      else if (sym in SYMBOLS) out += esc(SYMBOLS[sym]);
      else if (sym === '{' || sym === '}' || sym === '%' || sym === '$' || sym === '#') out += esc(sym);
      else out += esc(sym);
      continue;
    }
    if (ch === '^' || ch === '_') {
      const [arg, i1] = readArg(src, i + 1);
      i = i1;
      const tag = ch === '^' ? 'sup' : 'sub';
      out += `<${tag}>${convert(arg)}</${tag}>`;
      continue;
    }
    if (ch === '{') {
      const [arg, i1] = readArg(src, i);
      i = i1;
      out += convert(arg);
      continue;
    }
    if (ch === '}') {
      i += 1;
      continue;
    }
    if (ch === ' ') {
      i += 1;
      continue;
    }
    // Обычный символ (включая HTML-сущности, пришедшие из renderInline).
    const ent = /^&(?:amp|lt|gt|quot);/.exec(src.slice(i));
    if (ent) {
      const raw = unesc(ent[0]);
      out += esc(raw);
      i += ent[0].length;
      continue;
    }
    out += esc(ch);
    i += 1;
  }
  return out;
}

/** Инлайн-формула → HTML (пустая строка, если пусто). */
export function renderMath(tex: string): string {
  const t = (tex ?? '').trim();
  if (!t) return '';
  return `<span class="math">${convert(t)}</span>`;
}

/** Блочная формула → HTML (пустая строка, если пусто). */
export function renderMathBlock(tex: string): string {
  const t = (tex ?? '').trim();
  if (!t) return '';
  return `<div class="math math--block">${convert(t)}</div>`;
}
