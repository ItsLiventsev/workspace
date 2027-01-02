/**
 * Wave 4: AI Plugin Generator.
 * Deterministic offline generator of itsnotes plugin drafts (manifest + main.js +
 * test) plus optional AI-assisted generation with validation and fallback.
 * Pure TypeScript, no DOM and no network access in this module.
 */

import type { ChatMessage } from './ai';
import {
  PLUGIN_PERMISSIONS,
  loadPluginFromFiles,
  parseManifest,
} from './pluginHost';
import type { Plugin2Manifest, PluginPermission } from './pluginHost';
import { validatePluginId, validatePluginVersion } from './pluginManifest';

export type PluginTemplateKey = 'counter' | 'timer' | 'checklist' | 'quote' | 'calculator' | 'generic';

export interface PluginDraftFiles {
  'manifest.json': string;
  'main.js': string;
  'main.test.js': string;
  [key: string]: string;
}

export interface PluginDraft {
  id: string;
  name: string;
  description: string;
  manifest: Plugin2Manifest;
  files: PluginDraftFiles;
  previewHtml: string;
  warnings: string[];
  template: string;
}

export interface GeneratePluginOptions {
  id?: string;
  name?: string;
  version?: string;
  permissions?: PluginPermission[];
  /** Запускать main.js для проверки загрузки (по умолчанию true; false — только статические проверки). */
  runtimeCheck?: boolean;
}

export interface PluginValidationResult {
  ok: boolean;
  errors: string[];
}

export interface ValidatePluginOptions {
  /** Запускать main.js через new Function (false — пропустить runtime-проверку, например под CSP). */
  runtime?: boolean;
}

export interface ParsedAiPlugin {
  manifest: Record<string, unknown>;
  mainJs: string;
  testJs: string;
}

export type PluginChatFn = (messages: ChatMessage[]) => Promise<string> | string;

interface TemplateSpec {
  key: PluginTemplateKey;
  name: string;
  description: string;
  defaultId: string;
  permissions: PluginPermission[];
}

const TEMPLATE_SPECS: Record<PluginTemplateKey, TemplateSpec> = {
  counter: {
    key: 'counter',
    name: 'Counter Block',
    description: 'A counter block that increments, decrements and resets a value.',
    defaultId: 'word-counter-plugin',
    permissions: ['blockTypes', 'slash', 'commands'],
  },
  timer: {
    key: 'timer',
    name: 'Pomodoro Timer',
    description: 'A pomodoro timer block with start, pause and tick helpers.',
    defaultId: 'pomodoro-timer-plugin',
    permissions: ['blockTypes', 'slash', 'commands'],
  },
  checklist: {
    key: 'checklist',
    name: 'Checklist Block',
    description: 'A checklist block with add, toggle and remove operations.',
    defaultId: 'todo-checklist-plugin',
    permissions: ['blockTypes', 'slash', 'commands'],
  },
  quote: {
    key: 'quote',
    name: 'Quote Block',
    description: 'A quote block that formats quotes and cycles through samples.',
    defaultId: 'quote-block-plugin',
    permissions: ['blockTypes', 'slash', 'commands'],
  },
  calculator: {
    key: 'calculator',
    name: 'Calculator Block',
    description: 'A calculator block with a safe arithmetic expression parser.',
    defaultId: 'calculator-block-plugin',
    permissions: ['blockTypes', 'slash', 'commands'],
  },
  generic: {
    key: 'generic',
    name: 'Custom Block',
    description: 'A generic custom block with a slash item and a command.',
    defaultId: 'custom-block-plugin',
    permissions: ['blockTypes', 'slash', 'commands'],
  },
};

/** Keyword patterns (RU words are written as \u escapes to keep this source ASCII). */
const TEMPLATE_PATTERNS: ReadonlyArray<{ template: PluginTemplateKey; re: RegExp }> = [
  {
    template: 'counter',
    re: /(?:\u0441\u0447[\u0435\u0451]\u0442\u0447\u0438\u043a|\u0441\u0447[\u0435\u0451]\u0442\s+\u0441\u043b\u043e\u0432|\u043f\u043e\u0434\u0441\u0447[\u0438\u0451]\u0442|\u0441\u043b\u043e\u0432[\u043e\u0430]|word\s*count|count\s*words?|\bcount(?:er)?\b|\bwords?\b)/i,
  },
  {
    template: 'timer',
    re: /(?:\u0442\u0430\u0439\u043c\u0435\u0440|\u043f\u043e\u043c\u043e\u0434\u043e\u0440\u043e|\u0441\u0435\u043a\u0443\u043d\u0434|\u043c\u0438\u043d\u0443\u0442|timer|pomodoro)/i,
  },
  {
    template: 'checklist',
    re: /(?:\u0447\u0435\u043a-?\u043b\u0438\u0441\u0442|\u0441\u043f\u0438\u0441\u043e\u043a|\u0437\u0430\u0434\u0430\u0447|todo|to-do|checklist|task\s*list)/i,
  },
  {
    template: 'quote',
    re: /(?:\u0446\u0438\u0442\u0430\u0442|quote)/i,
  },
  {
    template: 'calculator',
    re: /(?:\u043a\u0430\u043b\u044c\u043a\u0443\u043b\u044f\u0442\u043e\u0440|\u0432\u044b\u0447\u0438\u0441\u043b|calculator|\bcalc\b)/i,
  },
];

/** Detect the template key from a block description (RU and EN keywords). */
export function detectTemplate(description: string): PluginTemplateKey {
  const text = typeof description === 'string' ? description : '';
  for (const entry of TEMPLATE_PATTERNS) {
    if (entry.re.test(text)) return entry.template;
  }
  return 'generic';
}

function counterMain(id: string): string {
  const blockType = `${id}-counter`;
  return String.raw`function createCounter(initial) {
  var value = typeof initial === "number" && isFinite(initial) ? Math.floor(initial) : 0;
  function notify() {
    api.emit("counter:changed", { value: value });
  }
  return {
    increment: function (step) {
      var delta = typeof step === "number" && isFinite(step) ? Math.floor(step) : 1;
      value += delta;
      notify();
      return value;
    },
    decrement: function (step) {
      var delta = typeof step === "number" && isFinite(step) ? Math.floor(step) : 1;
      value -= delta;
      notify();
      return value;
    },
    reset: function () {
      value = 0;
      notify();
      return value;
    },
    value: function () {
      return value;
    }
  };
}
var counter = createCounter(0);
api.blockTypes.add({ type: "${blockType}", title: "Word Counter", icon: "#" });
api.slashItems.add({ id: "${id}.slash", title: "Word Counter", hint: "Insert a counter block", blockType: "${blockType}", icon: "#" });
api.commands.add({
  id: "${id}.increment",
  title: "Increment counter",
  hint: "Add one to the counter value",
  run: function () {
    counter.increment(1);
  }
});
exports.createCounter = createCounter;
exports.counter = counter;`;
}

function timerMain(id: string): string {
  const blockType = `${id}-timer`;
  return String.raw`function formatSeconds(total) {
  var s = typeof total === "number" && isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  var m = Math.floor(s / 60);
  var r = s % 60;
  return (m < 10 ? "0" : "") + m + ":" + (r < 10 ? "0" : "") + r;
}
function createTimer(minutes) {
  var initial = typeof minutes === "number" && isFinite(minutes) && minutes > 0 ? Math.floor(minutes) : 25;
  var remaining = initial * 60;
  var running = false;
  return {
    start: function () {
      running = true;
      api.emit("timer:started", { remaining: remaining });
      return remaining;
    },
    pause: function () {
      running = false;
      api.emit("timer:paused", { remaining: remaining });
      return remaining;
    },
    tick: function (seconds) {
      if (!running) return remaining;
      var step = typeof seconds === "number" && isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 1;
      remaining = Math.max(0, remaining - step);
      if (remaining === 0) {
        running = false;
        api.emit("timer:finished", { remaining: 0 });
      }
      return remaining;
    },
    label: function () {
      return formatSeconds(remaining);
    },
    isRunning: function () {
      return running;
    }
  };
}
var timer = createTimer(25);
api.blockTypes.add({ type: "${blockType}", title: "Pomodoro Timer", icon: "T" });
api.slashItems.add({ id: "${id}.slash", title: "Pomodoro Timer", hint: "Insert a pomodoro timer block", blockType: "${blockType}", icon: "T" });
api.commands.add({
  id: "${id}.start",
  title: "Start pomodoro timer",
  hint: "Start or resume the generated timer",
  run: function () {
    timer.start();
  }
});
exports.formatSeconds = formatSeconds;
exports.createTimer = createTimer;
exports.timer = timer;`;
}

function checklistMain(id: string): string {
  const blockType = `${id}-checklist`;
  return String.raw`function createChecklist(items) {
  var list = [];
  if (Array.isArray(items)) {
    for (var i = 0; i < items.length; i++) {
      var raw = items[i];
      if (typeof raw === "string" && raw.trim()) {
        list.push({ text: raw.trim(), done: false });
      } else if (raw && typeof raw === "object" && typeof raw.text === "string" && raw.text.trim()) {
        list.push({ text: raw.text.trim(), done: !!raw.done });
      }
    }
  }
  return {
    add: function (text) {
      var clean = typeof text === "string" ? text.trim() : "";
      if (!clean) return null;
      var item = { text: clean, done: false };
      list.push(item);
      api.emit("checklist:changed", { count: list.length });
      return item;
    },
    toggle: function (index) {
      if (index >= 0 && index < list.length) {
        list[index].done = !list[index].done;
        api.emit("checklist:changed", { count: list.length });
        return list[index];
      }
      return null;
    },
    remove: function (index) {
      if (index >= 0 && index < list.length) {
        var removed = list.splice(index, 1)[0];
        api.emit("checklist:changed", { count: list.length });
        return removed;
      }
      return null;
    },
    items: function () {
      return list.slice();
    },
    remaining: function () {
      var count = 0;
      for (var j = 0; j < list.length; j++) {
        if (!list[j].done) count += 1;
      }
      return count;
    }
  };
}
var checklist = createChecklist(["Draft the note", "Review the checklist"]);
api.blockTypes.add({ type: "${blockType}", title: "Checklist", icon: "C" });
api.slashItems.add({ id: "${id}.slash", title: "Checklist", hint: "Insert a checklist block", blockType: "${blockType}", icon: "C" });
api.commands.add({
  id: "${id}.add",
  title: "Add checklist item",
  hint: "Append a sample item to the checklist",
  run: function () {
    checklist.add("New item");
  }
});
exports.createChecklist = createChecklist;
exports.checklist = checklist;`;
}

function quoteMain(id: string): string {
  const blockType = `${id}-quote`;
  return String.raw`function formatQuote(text, author) {
  var body = typeof text === "string" ? text.trim() : "";
  var who = typeof author === "string" ? author.trim() : "";
  if (!body) return "";
  if (!who) return "\u201C" + body + "\u201D";
  return "\u201C" + body + "\u201D \u2014 " + who;
}
var quotes = [
  { text: "Simplicity is the soul of efficiency", author: "Austin Freeman" },
  { text: "Well begun is half done", author: "Aristotle" }
];
var quoteIndex = 0;
function nextQuote() {
  var current = quotes[quoteIndex % quotes.length];
  quoteIndex = (quoteIndex + 1) % quotes.length;
  return current;
}
api.blockTypes.add({ type: "${blockType}", title: "Quote", icon: "Q" });
api.slashItems.add({ id: "${id}.slash", title: "Quote", hint: "Insert a quote block", blockType: "${blockType}", icon: "Q" });
api.commands.add({
  id: "${id}.next",
  title: "Next quote",
  hint: "Cycle to the next quote",
  run: function () {
    var q = nextQuote();
    api.emit("quote:changed", q);
  }
});
exports.formatQuote = formatQuote;
exports.nextQuote = nextQuote;`;
}

function calculatorMain(id: string): string {
  const blockType = `${id}-calculator`;
  return String.raw`function calculate(expression) {
  var src = typeof expression === "string" ? expression.replace(/\s+/g, "") : "";
  if (!src) return 0;
  var pos = 0;
  function peek() {
    return src.charAt(pos);
  }
  function parseNumber() {
    var start = pos;
    while (pos < src.length && /[0-9.]/.test(src.charAt(pos))) pos += 1;
    if (start === pos) throw new Error("Expected number at position " + start);
    var value = Number(src.slice(start, pos));
    if (!isFinite(value)) throw new Error("Invalid number");
    return value;
  }
  function parseFactor() {
    var ch = peek();
    if (ch === "+") {
      pos += 1;
      return parseFactor();
    }
    if (ch === "-") {
      pos += 1;
      return -parseFactor();
    }
    if (ch === "(") {
      pos += 1;
      var inner = parseExpr();
      if (peek() !== ")") throw new Error("Missing closing parenthesis");
      pos += 1;
      return inner;
    }
    return parseNumber();
  }
  function parseTerm() {
    var value = parseFactor();
    while (peek() === "*" || peek() === "/") {
      var op = peek();
      pos += 1;
      var rhs = parseFactor();
      if (op === "*") {
        value *= rhs;
      } else {
        if (rhs === 0) throw new Error("Division by zero");
        value /= rhs;
      }
    }
    return value;
  }
  function parseExpr() {
    var value = parseTerm();
    while (peek() === "+" || peek() === "-") {
      var op = peek();
      pos += 1;
      var rhs = parseTerm();
      value = op === "+" ? value + rhs : value - rhs;
    }
    return value;
  }
  var result = parseExpr();
  if (pos !== src.length) throw new Error("Unexpected token at position " + pos);
  return result;
}
api.blockTypes.add({ type: "${blockType}", title: "Calculator", icon: "=" });
api.slashItems.add({ id: "${id}.slash", title: "Calculator", hint: "Insert a calculator block", blockType: "${blockType}", icon: "=" });
api.commands.add({
  id: "${id}.evaluate",
  title: "Evaluate expression",
  hint: "Calculate a sample arithmetic expression",
  run: function () {
    var result = calculate("2 + 3 * 4");
    api.emit("calculator:result", { expression: "2 + 3 * 4", value: result });
  }
});
exports.calculate = calculate;`;
}

function genericMain(id: string): string {
  const blockType = `${id}-block`;
  return String.raw`api.blockTypes.add({ type: "${blockType}", title: "Custom Block", icon: "*" });
api.slashItems.add({ id: "${id}.slash", title: "Custom Block", hint: "Insert the generated custom block", blockType: "${blockType}", icon: "*" });
api.commands.add({
  id: "${id}.run",
  title: "Run custom block action",
  hint: "Emit the custom block event",
  run: function () {
    api.emit("${id}:run", { blockType: "${blockType}" });
  }
});
exports.describe = function () {
  return { id: "${id}", blockType: "${blockType}" };
};`;
}

const MAIN_BUILDERS: Record<PluginTemplateKey, (id: string) => string> = {
  counter: counterMain,
  timer: timerMain,
  checklist: checklistMain,
  quote: quoteMain,
  calculator: calculatorMain,
  generic: genericMain,
};

function blockSuffixOf(template: PluginTemplateKey): string {
  switch (template) {
    case 'counter':
      return 'counter';
    case 'timer':
      return 'timer';
    case 'checklist':
      return 'checklist';
    case 'quote':
      return 'quote';
    case 'calculator':
      return 'calculator';
    default:
      return 'block';
  }
}

function sanitizeComment(value: string): string {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').replace(/\*\//g, '* /');
}

function buildTestJs(template: PluginTemplateKey, id: string, name: string): string {
  const blockType = `${id}-${blockSuffixOf(template)}`;
  const safeName = sanitizeComment(name);
  const lines: string[] = [
    `// Generated test for plugin "${id}" (${safeName}).`,
    '// Load these files with loadPluginFromFiles(files) and verify the expectations below.',
    `// - manifest.json passes parseManifest with id "${id}".`,
    `// - host.api.blockTypes contains type "${blockType}".`,
    `// - host.api.slashItems contains item "${id}.slash".`,
  ];
  switch (template) {
    case 'counter':
      lines.push(
        `// - host.api.commands contains command "${id}.increment".`,
        '// - exports.createCounter(0).increment() === 1.',
        '// - exports.createCounter(2).decrement() === 1.',
        '// - exports.createCounter(5).reset() === 0.',
      );
      break;
    case 'timer':
      lines.push(
        `// - host.api.commands contains command "${id}.start".`,
        '// - exports.formatSeconds(65) === "01:05".',
        '// - var t = exports.createTimer(1); t.start(); t.tick(60); t.label() === "00:00".',
      );
      break;
    case 'checklist':
      lines.push(
        `// - host.api.commands contains command "${id}.add".`,
        '// - var c = exports.createChecklist(["a"]); c.add("b") !== null; c.items().length === 2.',
        '// - c.toggle(0); c.remaining() === 1; c.remove(0); c.items().length === 1.',
      );
      break;
    case 'quote':
      lines.push(
        `// - host.api.commands contains command "${id}.next".`,
        '// - exports.formatQuote("Hello", "Author") includes "Hello" and "Author".',
        '// - exports.formatQuote("", "Author") === "".',
        '// - exports.nextQuote() returns an object with text and author strings.',
      );
      break;
    case 'calculator':
      lines.push(
        `// - host.api.commands contains command "${id}.evaluate".`,
        '// - exports.calculate("2 + 3 * 4") === 14.',
        '// - exports.calculate("(2 + 3) * 4") === 20.',
        '// - exports.calculate("1 / 0") throws "Division by zero".',
      );
      break;
    default:
      lines.push(
        `// - host.api.commands contains command "${id}.run".`,
        `// - exports.describe().blockType === "${blockType}".`,
      );
      break;
  }
  lines.push(
    '',
    '// Reference test body:',
    '//   const result = loadPluginFromFiles(files);',
    '//   assert.ok(!("error" in result));',
    '//   assert.ok(result.host.api.blockTypes.length >= 1);',
    '//   assert.ok(result.host.api.slashItems.length >= 1);',
    '//   assert.ok(result.host.api.commands.length >= 1);',
    '',
    `// Plugin id under test: ${id}`,
  );
  return `${lines.join('\n')}\n`;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function previewBlockMarkup(template: string): string {
  switch (template) {
    case 'counter':
      return [
        '<div class="block">',
        '  <span class="badge">Counter block</span>',
        '  <div class="counter">',
        '    <button type="button" data-counter-step="-1">-</button>',
        '    <output data-counter-value>0</output>',
        '    <button type="button" data-counter-step="1">+</button>',
        '  </div>',
        '  <p class="hint">Click the buttons to test the generated counter preview.</p>',
        '</div>',
      ].join('\n');
    case 'timer':
      return [
        '<div class="block">',
        '  <span class="badge">Pomodoro timer</span>',
        '  <div class="timer">25:00</div>',
        '  <div class="actions">',
        '    <button type="button" disabled>Start</button>',
        '    <button type="button" disabled>Pause</button>',
        '  </div>',
        '  <p class="hint">Static preview of the generated timer block.</p>',
        '</div>',
      ].join('\n');
    case 'checklist':
      return [
        '<div class="block">',
        '  <span class="badge">Checklist</span>',
        '  <ul class="checklist">',
        '    <li data-check class="done">Draft the note</li>',
        '    <li data-check>Review the checklist</li>',
        '  </ul>',
        '  <p class="hint">Click an item to toggle its completed state.</p>',
        '</div>',
      ].join('\n');
    case 'quote':
      return [
        '<div class="block">',
        '  <span class="badge">Quote</span>',
        '  <blockquote>&ldquo;Simplicity is the soul of efficiency&rdquo;</blockquote>',
        '  <cite>Austin Freeman</cite>',
        '</div>',
      ].join('\n');
    case 'calculator':
      return [
        '<div class="block">',
        '  <span class="badge">Calculator</span>',
        '  <div class="calc-row"><code>2 + 3 * 4</code><span class="calc-result">= 14</span></div>',
        '  <p class="hint">Safe expression parser preview without dynamic evaluation.</p>',
        '</div>',
      ].join('\n');
    default:
      return [
        '<div class="block">',
        '  <span class="badge">Custom block</span>',
        '  <p>This preview shows the structure of the generated block.</p>',
        '  <p class="hint">The block registers a slash item and a command.</p>',
        '</div>',
      ].join('\n');
  }
}

/**
 * Build a self-contained HTML preview for a generated plugin draft.
 * All metadata is HTML-escaped; no external URLs are used.
 */
export function buildPluginPreviewHtml(draft: PluginDraft): string {
  const name = escapeHtml(draft?.name || draft?.id || 'Plugin');
  const desc = escapeHtml(draft?.description || '');
  const id = escapeHtml(draft?.id || '');
  const template = typeof draft?.template === 'string' ? draft.template : 'generic';
  const body = previewBlockMarkup(template);
  const css = [
    ':root { color-scheme: light dark; --bg: #f6f7f9; --fg: #1c2230; --card: #ffffff; --muted: #5a6477; --accent: #2f5b74; --line: #d9dee7; }',
    '@media (prefers-color-scheme: dark) { :root { --bg: #12161d; --fg: #e8ecf2; --card: #1a202a; --muted: #98a3b3; --accent: #7fb4d4; --line: #2a3340; } }',
    '* { box-sizing: border-box; }',
    'body { margin: 0; padding: 24px; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; background: var(--bg); color: var(--fg); }',
    '.preview { max-width: 640px; margin: 0 auto; }',
    '.meta { margin-bottom: 16px; }',
    '.badge { display: inline-block; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--line); color: var(--muted); font-size: 12px; }',
    'h1 { margin: 8px 0 4px; font-size: 22px; }',
    '.desc { margin: 0 0 8px; color: var(--muted); }',
    '.meta code { font-size: 12px; color: var(--accent); }',
    '.block { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 16px; }',
    '.hint { color: var(--muted); font-size: 13px; margin: 12px 0 0; }',
    '.counter { display: flex; align-items: center; gap: 12px; margin-top: 12px; }',
    '.counter button { width: 36px; height: 36px; font-size: 18px; border-radius: 8px; border: 1px solid var(--line); background: transparent; color: inherit; cursor: pointer; }',
    '.counter output { min-width: 48px; text-align: center; font-size: 24px; font-weight: 600; }',
    '.timer { font-size: 36px; font-weight: 600; margin-top: 12px; letter-spacing: 1px; }',
    '.actions { display: flex; gap: 8px; margin-top: 10px; }',
    '.actions button { padding: 6px 12px; border-radius: 8px; border: 1px solid var(--line); background: transparent; color: inherit; }',
    '.checklist { list-style: none; padding: 0; margin: 12px 0 0; }',
    '.checklist li { padding: 6px 0; cursor: pointer; }',
    '.checklist li.done { text-decoration: line-through; color: var(--muted); }',
    'blockquote { margin: 12px 0 6px; font-size: 18px; font-style: italic; }',
    'cite { color: var(--muted); }',
    '.calc-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 12px; font-size: 18px; }',
    '.calc-result { font-weight: 600; color: var(--accent); }',
  ].join('\n');

  const script = [
    '<script>',
    '(function () {',
    '  var root = document.querySelector("[data-preview]");',
    '  if (!root) return;',
    '  var out = root.querySelector("[data-counter-value]");',
    '  if (out) {',
    '    var value = 0;',
    '    var buttons = root.querySelectorAll("[data-counter-step]");',
    '    for (var i = 0; i < buttons.length; i++) {',
    '      buttons[i].addEventListener("click", function (event) {',
    '        var step = Number(event.currentTarget.getAttribute("data-counter-step")) || 0;',
    '        value += step;',
    '        out.textContent = String(value);',
    '      });',
    '    }',
    '  }',
    '  var checks = root.querySelectorAll("[data-check]");',
    '  for (var j = 0; j < checks.length; j++) {',
    '    checks[j].addEventListener("click", function (event) {',
    '      event.currentTarget.classList.toggle("done");',
    '    });',
    '  }',
    '})();',
    '</script>',
  ].join('\n');

  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${name} - plugin preview</title>`,
    `<style>\n${css}\n</style>`,
    '</head>',
    '<body>',
    '<main class="preview" data-preview>',
    '  <header class="meta">',
    '    <span class="badge">Plugin preview</span>',
    `    <h1>${name}</h1>`,
    `    <p class="desc">${desc}</p>`,
    `    <code>${id}</code>`,
    '  </header>',
    '  <section class="stage">',
    body,
    '  </section>',
    '</main>',
    script,
    '</body>',
    '</html>',
  ].join('\n');
}

function toPluginDraft(
  manifest: Plugin2Manifest,
  mainJs: string,
  testJs: string,
  template: PluginTemplateKey,
  warnings: string[],
): PluginDraft {
  const files: PluginDraftFiles = {
    'manifest.json': JSON.stringify(manifest, null, 2),
    'main.js': mainJs,
    'main.test.js': testJs,
  };
  const draft: PluginDraft = {
    id: manifest.id,
    name: manifest.name,
    description: manifest.description ?? TEMPLATE_SPECS[template].description,
    manifest,
    files,
    previewHtml: '',
    warnings: warnings.slice(),
    template,
  };
  draft.previewHtml = buildPluginPreviewHtml(draft);
  return draft;
}

/**
 * Deterministically generate a plugin draft from a block description using
 * RU/EN keyword matching. The produced main.js uses only the real plugin host
 * API (api.commands.add, api.slashItems.add, api.blockTypes.add, api.emit).
 */
export function generatePluginDraft(description: string, opts?: GeneratePluginOptions): PluginDraft {
  const text = typeof description === 'string' ? description.trim() : '';
  const template = detectTemplate(text);
  const spec = TEMPLATE_SPECS[template];
  const warnings: string[] = [];

  let id = typeof opts?.id === 'string' && opts.id.trim() ? opts.id.trim() : spec.defaultId;
  if (validatePluginId(id)) {
    warnings.push(`Invalid plugin id "${id}" replaced with "${spec.defaultId}".`);
    id = spec.defaultId;
  }

  let version = typeof opts?.version === 'string' && opts.version.trim() ? opts.version.trim() : '1.0.0';
  if (validatePluginVersion(version)) {
    warnings.push(`Invalid plugin version "${version}" replaced with "1.0.0".`);
    version = '1.0.0';
  }

  const name = typeof opts?.name === 'string' && opts.name.trim() ? opts.name.trim() : spec.name;
  const descriptionText = text || spec.description;

  const permissions: PluginPermission[] = spec.permissions.slice();
  if (Array.isArray(opts?.permissions) && opts.permissions.length > 0) {
    const known = new Set<string>(PLUGIN_PERMISSIONS);
    const requested = opts.permissions.filter((p): p is PluginPermission => typeof p === 'string' && known.has(p));
    if (requested.length === 0) {
      warnings.push('Requested permissions are unknown; template permissions used.');
    } else {
      const missing = spec.permissions.filter((p) => !requested.includes(p));
      if (missing.length > 0) warnings.push('Required template permissions were added to the requested permissions.');
      for (const p of requested) {
        if (!permissions.includes(p)) permissions.push(p);
      }
    }
  }

  const rawManifest: Record<string, unknown> = {
    id,
    name,
    version,
    description: descriptionText,
    main: 'main.js',
    permissions,
  };
  const parsed = parseManifest(rawManifest);
  let manifest: Plugin2Manifest;
  if (parsed.manifest) {
    manifest = parsed.manifest;
  } else {
    warnings.push(`Manifest normalization failed: ${parsed.errors.join(' ')}`);
    manifest = { id: spec.defaultId, name: spec.name, version: '1.0.0', description: spec.description, main: 'main.js', permissions: spec.permissions.slice() };
  }

  const mainJs = MAIN_BUILDERS[template](manifest.id);
  const testJs = buildTestJs(template, manifest.id, manifest.name);
  return toPluginDraft(manifest, mainJs, testJs, template, warnings);
}

const DANGEROUS_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: 'eval(', re: /\beval\s*\(/ },
  { label: 'new Function', re: /\bnew\s+Function\b/ },
  { label: 'Function(', re: /\bFunction\s*\(/ },
  { label: 'fetch(', re: /\bfetch\s*\(/ },
  { label: 'XMLHttpRequest', re: /\bXMLHttpRequest\b/ },
  { label: 'dynamic import(', re: /\bimport\s*\(/ },
  { label: 'document.cookie', re: /document\s*\.\s*cookie/ },
  { label: 'process.env', re: /process\s*\.\s*env/ },
  { label: 'require(', re: /\brequire\s*\(/ },
  { label: 'WebSocket', re: /\bWebSocket\b/ },
  { label: 'child_process', re: /child_process/ },
  { label: 'window.location', re: /\bwindow\s*\.\s*location\b/ },
  { label: 'document.write', re: /document\s*\.\s*write\s*\(/ },
];

function findDangerousConstructs(code: string): string[] {
  const found: string[] = [];
  for (const entry of DANGEROUS_PATTERNS) {
    if (entry.re.test(code)) found.push(entry.label);
  }
  return found;
}

/**
 * Validate a draft: manifest parses, required files exist, main.js contains no
 * dangerous constructs, and the plugin actually loads through loadPluginFromFiles
 * with at least one registered contribution.
 */
export function validateGeneratedPlugin(
  draft: PluginDraft,
  opts?: ValidatePluginOptions,
): PluginValidationResult {
  const errors: string[] = [];
  const runtime = opts?.runtime !== false;
  if (!draft || typeof draft !== 'object') {
    return { ok: false, errors: ['Plugin draft is required.'] };
  }
  if (typeof draft.id !== 'string' || !draft.id.trim()) errors.push('Draft id is required.');
  if (typeof draft.name !== 'string' || !draft.name.trim()) errors.push('Draft name is required.');

  const rawFiles: unknown = draft.files;
  if (!rawFiles || typeof rawFiles !== 'object') {
    errors.push('Draft files are required.');
    return { ok: false, errors };
  }
  const files = rawFiles as Record<string, unknown>;
  const manifestText = files['manifest.json'];
  const mainJs = files['main.js'];
  const testJs = files['main.test.js'];

  if (typeof manifestText !== 'string' || !manifestText.trim()) {
    errors.push('manifest.json is required and must be non-empty.');
  }
  if (typeof mainJs !== 'string' || !mainJs.trim()) {
    errors.push('main.js is required and must be non-empty.');
  }
  if (typeof testJs !== 'string' || !testJs.trim()) {
    errors.push('main.test.js is required and must be non-empty.');
  }

  if (typeof manifestText === 'string' && manifestText.trim()) {
    const parsed = parseManifest(manifestText);
    if (!parsed.manifest) {
      for (const err of parsed.errors) errors.push(err);
    }
  }

  if (typeof mainJs === 'string' && mainJs.trim()) {
    for (const hit of findDangerousConstructs(mainJs)) {
      errors.push(`Forbidden code in main.js: ${hit}.`);
    }
  }

  if (
    runtime &&
    typeof manifestText === 'string' &&
    manifestText.trim() &&
    typeof mainJs === 'string' &&
    mainJs.trim()
  ) {
    const loaded = loadPluginFromFiles({ 'manifest.json': manifestText, 'main.js': mainJs });
    if ('error' in loaded) {
      errors.push(`Plugin failed to load: ${loaded.error}`);
    } else {
      const api = loaded.host.api;
      const total = api.blockTypes.length + api.slashItems.length + api.commands.length + api.themes.length;
      if (total < 1) {
        errors.push('Plugin registers no contributions (blockTypes, slashItems, commands or themes).');
      }
      loaded.host.dispose();
    }
  }

  return { ok: errors.length === 0, errors };
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(text) as unknown;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function extractBalancedObjects(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === '}') {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && start >= 0) {
          out.push(text.slice(start, i + 1));
          start = -1;
        }
      }
    }
  }
  return out;
}

function pickString(obj: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return '';
}

function normalizeAiPayload(obj: Record<string, unknown>): ParsedAiPlugin | null {
  let manifestValue: unknown = obj.manifest;
  if (typeof manifestValue === 'string') {
    manifestValue = parseJsonObject(manifestValue);
  }
  if (!manifestValue || typeof manifestValue !== 'object' || Array.isArray(manifestValue)) return null;

  const mainJs = pickString(obj, ['mainJs', 'main_js', 'main.js', 'main', 'code']);
  const testJs = pickString(obj, ['testJs', 'test_js', 'test.js', 'test', 'tests']);
  if (!mainJs.trim() || !testJs.trim()) return null;

  return {
    manifest: manifestValue as Record<string, unknown>,
    mainJs: mainJs.trim(),
    testJs: testJs.trim(),
  };
}

/**
 * Extract { manifest, mainJs, testJs } from an AI response. Accepts raw JSON,
 * JSON inside ``` fences, or a JSON object embedded in surrounding prose.
 */
export function parseAiGeneratedPlugin(text: string): ParsedAiPlugin | null {
  if (typeof text !== 'string') return null;
  const trimmed = text.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return null;

  const candidates: string[] = [];
  const seen = new Set<string>();
  const addCandidate = (value: string): void => {
    const clean = value.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    candidates.push(clean);
  };

  addCandidate(trimmed);
  const fenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fenceRe.exec(trimmed)) !== null) {
    if (match[1]) addCandidate(match[1]);
  }
  for (const objText of extractBalancedObjects(trimmed)) addCandidate(objText);

  for (const candidate of candidates) {
    const parsed = parseJsonObject(candidate);
    if (!parsed) continue;
    const normalized = normalizeAiPayload(parsed);
    if (normalized) return normalized;
  }
  return null;
}

/** Build the chat messages that ask the model for a plugin JSON payload. */
export function buildPluginGeneratorMessages(description: string, opts?: GeneratePluginOptions): ChatMessage[] {
  const text = typeof description === 'string' ? description.trim() : '';
  const system = [
    'You generate itsnotes plugins as strict JSON.',
    'Return only one JSON object with keys: manifest, mainJs, testJs.',
    'manifest must be an object with: id matching ^[a-z0-9][a-z0-9._-]*$, non-empty name, version like 1.0.0, optional description, permissions array.',
    `Allowed permissions: ${PLUGIN_PERMISSIONS.join(', ')}.`,
    'mainJs is plain JavaScript executed as new Function("api", "exports", code). Available API: api.commands.add, api.slashItems.add, api.themes.add, api.blockTypes.add, api.on, api.emit, api.can, api.pluginId, exports.',
    'Register at least one contribution allowed by permissions (blockTypes, slashItems, commands or themes).',
    'Forbidden in mainJs: eval(, new Function, Function(, fetch(, XMLHttpRequest, import(, document.cookie, process.env, require(, WebSocket.',
    'testJs is a non-empty JavaScript test description with assertions for the generated plugin.',
    'Do not wrap the JSON in prose. Do not use markdown outside the JSON.',
  ].join('\n');

  const userLines: string[] = [];
  userLines.push(`Create an itsnotes plugin for this block description: ${text || '(no description provided)'}`);
  if (opts?.id && opts.id.trim()) userLines.push(`Preferred plugin id: ${opts.id.trim()}`);
  if (opts?.name && opts.name.trim()) userLines.push(`Preferred plugin name: ${opts.name.trim()}`);
  if (opts?.version && opts.version.trim()) userLines.push(`Preferred version: ${opts.version.trim()}`);
  userLines.push('Return JSON with manifest, mainJs and testJs. Do not add any other text.');

  return [
    { role: 'system', content: system },
    { role: 'user', content: userLines.join('\n') },
  ];
}

function fallbackDraft(
  description: string,
  opts: GeneratePluginOptions | undefined,
  warnings: string[],
): PluginDraft {
  const draft = generatePluginDraft(description, opts);
  draft.warnings = [...warnings, ...draft.warnings];
  return draft;
}

/**
 * Generate a plugin draft with an injected chat function (AI), validate it,
 * and fall back to the deterministic generator on any error or invalid result.
 */
export async function generatePluginDraftWithAi(
  description: string,
  chatFn: PluginChatFn,
  opts?: GeneratePluginOptions,
): Promise<PluginDraft> {
  const text = typeof description === 'string' ? description.trim() : '';
  const warnings: string[] = [];
  const messages = buildPluginGeneratorMessages(text, opts);

  let raw = '';
  try {
    const res: unknown = await chatFn(messages);
    if (typeof res === 'string') {
      raw = res;
    } else if (res && typeof res === 'object') {
      const record = res as { content?: unknown; ok?: unknown; error?: unknown };
      if (record.ok === false) {
        const reason = typeof record.error === 'string' && record.error ? record.error : 'chat function reported failure';
        warnings.push(`AI generation failed: ${reason}; deterministic fallback used.`);
        return fallbackDraft(text, opts, warnings);
      }
      if (typeof record.content === 'string') raw = record.content;
    }
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    warnings.push(`AI generation failed: ${reason}; deterministic fallback used.`);
    return fallbackDraft(text, opts, warnings);
  }

  const parsed = parseAiGeneratedPlugin(raw);
  if (!parsed) {
    warnings.push('AI response could not be parsed as plugin JSON; deterministic fallback used.');
    return fallbackDraft(text, opts, warnings);
  }

  const manifestInput: Record<string, unknown> = { ...parsed.manifest };
  manifestInput.main = 'main.js';
  if (!manifestInput.description && text) manifestInput.description = text;
  if (!manifestInput.name || typeof manifestInput.name !== 'string' || !manifestInput.name.trim()) {
    manifestInput.name = opts?.name?.trim() || TEMPLATE_SPECS[detectTemplate(text)].name;
  }
  if (!manifestInput.version || typeof manifestInput.version !== 'string' || !manifestInput.version.trim()) {
    manifestInput.version = '1.0.0';
  }
  if (opts?.name && opts.name.trim()) manifestInput.name = opts.name.trim();
  if (opts?.version && opts.version.trim()) manifestInput.version = opts.version.trim();
  if (opts?.id && opts.id.trim()) {
    if (validatePluginId(opts.id.trim())) {
      warnings.push(`Preferred plugin id "${opts.id.trim()}" is invalid and was ignored.`);
    } else {
      manifestInput.id = opts.id.trim();
    }
  }

  const parsedManifest = parseManifest(manifestInput);
  if (!parsedManifest.manifest) {
    warnings.push(`AI manifest is invalid (${parsedManifest.errors.join(' ')}); deterministic fallback used.`);
    return fallbackDraft(text, opts, warnings);
  }

  const template = detectTemplate(text);
  const draft = toPluginDraft(
    parsedManifest.manifest,
    parsed.mainJs,
    parsed.testJs,
    template,
    warnings,
  );
  const validation = validateGeneratedPlugin(draft, { runtime: opts?.runtimeCheck !== false });
  if (!validation.ok) {
    warnings.push(`AI draft rejected (${validation.errors.join(' ')}); deterministic fallback used.`);
    return fallbackDraft(text, opts, warnings);
  }
  return draft;
}
