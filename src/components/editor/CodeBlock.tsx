import { tr } from '../../core/i18n';
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Block } from '../../core/types';
import { codeFileExtension, downloadCodeBlock } from '../../core/export';
import { SUPPORTED_LANGUAGES, detectLanguage, normalizeLang } from '../../core/highlight';
import { highlightCodeInWorker } from '../../core/highlightWorker';
import { escapeHtml } from '../../core/render';
import {
  CODE_COLLAPSE_LINES,
  copyCodeText,
  type CodeKeyResult,
} from './codeKeyEdit';
import { placeCaret } from './editorDom';

export interface CodeBlockProps {
  block: Block;
  wrap: boolean;
  numbers: boolean;
  onToggleWrap: () => void;
  onToggleNumbers: () => void;
  onPatch: (patch: Partial<Block>) => void;
  onToast?: (text: string, kind?: 'info' | 'success' | 'error') => void;
  onInput: (text: string, caret: number) => void;
  onKeyDown: (e: JSX.TargetedKeyboardEvent<HTMLDivElement>) => void;
  onPaste: (e: JSX.TargetedClipboardEvent<HTMLDivElement>) => void;
}

/**
 * Блок кода v2: панель (язык, «Авто», копировать, перенос строк, номера строк,
 * свернуть, скачать .ext), подсвеченный предпросмотр длинного свёрнутого кода
 * и contenteditable-редактор с удобным вводом (см. codeKeyEdit).
 */
export function CodeBlock({
  block,
  wrap,
  numbers,
  onToggleWrap,
  onToggleNumbers,
  onPatch,
  onToast,
  onInput,
  onKeyDown,
  onPaste,
}: CodeBlockProps) {
  const text = block.text ?? '';
  const lang = normalizeLang(block.language);
  const lines = text.split('\n');
  const lineCount = lines.length;
  const isLong = lineCount > CODE_COLLAPSE_LINES;
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const focusAfterExpand = useRef(false);
  const [highlighted, setHighlighted] = useState('');

  useEffect(
    () => () => {
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!expanded || !focusAfterExpand.current) return;
    focusAfterExpand.current = false;
    const el = rootRef.current?.querySelector<HTMLElement>('.block__text[data-block-id]');
    if (el) {
      el.focus();
      placeCaret(el, true);
    }
  }, [expanded]);

  const collapsed = isLong && !expanded;

  useEffect(() => {
    if (!collapsed) {
      setHighlighted('');
      return undefined;
    }
    let alive = true;
    const snippet = lines.slice(0, CODE_COLLAPSE_LINES).join('\n');
    setHighlighted('');
    highlightCodeInWorker(snippet, lang)
      .then((html) => {
        if (alive) setHighlighted(html);
      })
      .catch(() => {
        if (alive) setHighlighted(escapeHtml(snippet));
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collapsed, lang, text]);

  const doCopy = async () => {
    const ok = await copyCodeText(text);
    if (!ok) {
      onToast?.(tr("Не удалось скопировать"), 'error');
      return;
    }
    setCopied(true);
    if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => setCopied(false), 1600);
    onToast?.(tr("Скопировано"), 'success');
  };

  const pickLang = (value: string) => {
    const next = normalizeLang(value);
    onPatch({ language: next || undefined });
  };

  const guessLang = () => {
    const detected = detectLanguage(text);
    if (detected) onPatch({ language: detected });
    else onToast?.(tr("Язык не определён"), 'info');
  };

  const extraLang =
    lang && !(SUPPORTED_LANGUAGES as readonly string[]).includes(lang) ? lang : '';
  const ext = codeFileExtension(lang);

  return (
    <div
      ref={rootRef}
      class={[
        'code-block',
        `code-block--${lang || 'plain'}`,
        wrap ? 'code-block--wrap' : '',
        numbers && !wrap ? 'code-block--nums' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div class="code-block__bar" role="toolbar" aria-label={tr("Панель блока кода")}>
        <select
          class="code-block__lang"
          aria-label={tr("Язык блока кода")}
          title={tr("Язык блока кода (сохраняется в .md)")}
          value={lang}
          onChange={(e) => pickLang(e.currentTarget.value)}
        >
          <option value="">{tr("Без языка")}</option>
          {SUPPORTED_LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
          {extraLang && <option value={extraLang}>{extraLang}</option>}
        </select>
        <button
          type="button"
          class="code-block__btn"
          title={tr("Определить язык по содержимому")}
          onClick={guessLang}
        >
          {tr("Авто")} </button>
        <span class="code-block__spacer" />
        <button
          type="button"
          class={copied ? 'code-block__btn is-active' : 'code-block__btn'}
          title={tr("Скопировать чистый код")}
          onClick={() => void doCopy()}
        >
          {copied ? tr("Скопировано ✓") : tr("Копировать")}
        </button>
        <button
          type="button"
          class={wrap ? 'code-block__btn is-active' : 'code-block__btn'}
          title={tr("Перенос длинных строк")}
          aria-pressed={wrap}
          onClick={onToggleWrap}
        >
          {tr("Перенос")} </button>
        <button
          type="button"
          class={numbers ? 'code-block__btn is-active' : 'code-block__btn'}
          title={
            wrap
              ? tr("Номера строк (скрыты при переносе строк)")
              : tr("Номера строк")
          }
          aria-pressed={numbers}
          onClick={onToggleNumbers}
        >
          №
        </button>
        {isLong && expanded && (
          <button
            type="button"
            class="code-block__btn"
            title={tr("Свернуть длинный код")}
            onClick={() => setExpanded(false)}
          >
            {tr("Свернуть")} </button>
        )}
        <button
          type="button"
          class="code-block__btn"
          title={tr("Скачать код файлом .{0}", ext)}
          onClick={() => downloadCodeBlock(text, lang)}
        >
          {tr("Скачать .")}{ext}
        </button>
      </div>

      {collapsed ? (
        <div class="code-block__collapsed-wrap">
          <pre
            class={lang ? `md-code md-code--${lang} code-block__collapsed` : 'md-code code-block__collapsed'}
            title={tr("Нажмите, чтобы развернуть и редактировать")}
            onClick={() => {
              focusAfterExpand.current = true;
              setExpanded(true);
            }}
          >
            <code
              dangerouslySetInnerHTML={{
                __html:
                  highlighted ||
                  escapeHtml(lines.slice(0, CODE_COLLAPSE_LINES).join('\n')),
              }}
            />
          </pre>
          <button
            type="button"
            class="code-block__more"
            onClick={() => {
              focusAfterExpand.current = true;
              setExpanded(true);
            }}
          >
            {tr("Показать ещё · осталось")} {lineCount - CODE_COLLAPSE_LINES} {tr("строк")} </button>
        </div>
      ) : (
        <div class="code-block__body">
          {numbers && !wrap && (
            <div class="code-block__gutter" aria-hidden="true">
              {lines.map((_, i) => (
                <span key={i}>{i + 1}</span>
              ))}
            </div>
          )}
          <textarea
            class="block__text code-block__editor"
            data-block-id={block.id}
            value={text}
            rows={Math.max(1, lineCount)}
            wrap={wrap ? 'soft' : 'off'}
            spellcheck={false}
            autocomplete="off"
            autocapitalize="off"
            aria-label={tr("Редактор блока кода")}
            placeholder={tr("Код…  Tab — отступ, Enter — новая строка")}
            onInput={(e) => {
              const el = e.currentTarget;
              onInput(el.value, el.selectionStart ?? el.value.length);
            }}
            onKeyDown={(e) =>
              onKeyDown(e as unknown as JSX.TargetedKeyboardEvent<HTMLDivElement>)
            }
            onPaste={(e) =>
              onPaste(e as unknown as JSX.TargetedClipboardEvent<HTMLDivElement>)
            }
          />
        </div>
      )}
    </div>
  );
}

export type { CodeKeyResult };
