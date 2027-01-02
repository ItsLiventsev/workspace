import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { renderMermaidSvg } from '../core/mermaid';

/** Свойства блока диаграммы Mermaid. */
export interface MermaidBlockProps {
  /** Исходный текст диаграммы. */
  text: string;
  /** Колбэк изменения исходника. */
  onChange: (text: string) => void;
}

/** Подсказка о поддерживаемом синтаксисе, когда диаграмму не удалось построить. */
const HINT =
  tr("Поддержка: graph/flowchart TD, LR, RL, BT; узлы A[текст], A(текст), A{текст}; связи -->, ---, -.->, подписи -->|да|.");

/** Блок заметки: редактор исходника Mermaid и предпросмотр диаграммы. */
export function MermaidBlock({ text, onChange }: MermaidBlockProps): JSX.Element {
  const src = text || '';
  const svg = renderMermaidSvg(src);
  const rows = Math.max(3, src.split('\n').length);
  return (
    <div class="mermaid">
      <textarea
        class="mermaid__src"
        spellcheck={false}
        rows={rows}
        value={src}
        placeholder={tr("graph TD\n  A[Начало] --> B[Конец]")}
        onInput={(e) => onChange(e.currentTarget.value)}
        aria-label={tr("Исходник диаграммы Mermaid")}
      />
      {svg ? (
        <div class="mermaid__preview" dangerouslySetInnerHTML={{ __html: svg }} />
      ) : (
        <div class="mermaid__hint">{HINT}</div>
      )}
    </div>
  );
}
