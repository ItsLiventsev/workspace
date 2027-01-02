import { useEffect, useRef } from 'preact/hooks';
import type { JSX } from 'preact';
import type { Block } from '../../core/types';
import { renderInline } from '../../core/render';
import { caretOffset } from './editorDom';

export interface EditableProps {
  block: Block;
  placeholder?: string;
  className?: string;
  /** WYSIWYG-light: показывать отформатированный rich-слой поверх (блок не в фокусе). */
  rich?: boolean;
  onInput: (text: string, caret: number) => void;
  onKeyDown: (e: JSX.TargetedKeyboardEvent<HTMLDivElement>) => void;
  onPaste?: (e: JSX.TargetedClipboardEvent<HTMLDivElement>) => void;
}

export function EditableBlock({
  block,
  placeholder,
  className,
  rich,
  onInput,
  onKeyDown,
  onPaste,
}: EditableProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const current = (el.innerText ?? '').replace(/\n$/, '');
    const wanted = block.text ?? '';
    if (current !== wanted) el.textContent = wanted;
  }, [block.text]);

  const richHtml = rich ? renderInline(block.text ?? '') : '';

  return (
    <div class={rich ? 'block__text-wrap block__text-wrap--rich' : 'block__text-wrap'}>
      <div
        ref={ref}
        class={className ? `block__text ${className}` : 'block__text'}
        contentEditable
        spellcheck={false}
        data-block-id={block.id}
        data-placeholder={placeholder ?? ''}
        onInput={(e) => {
          const el = e.currentTarget as HTMLDivElement;
          const text = (el.innerText ?? '').replace(/\n$/, '');
          onInput(text, caretOffset(el));
        }}
        onKeyDown={(e) => onKeyDown(e)}
        onPaste={(e) => onPaste?.(e)}
      />
      {rich && (
        <div
          class="block__rich"
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: richHtml }}
        />
      )}
    </div>
  );
}
