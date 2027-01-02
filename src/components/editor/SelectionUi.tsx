import type { JSX } from 'preact';
import { tr } from '../../core/i18n';
import { Icon } from '../Icon';

export interface SelectionInfo {
  blockId: string;
  quote: string;
  x: number;
  y: number;
}

export interface SelectionToolbarProps {
  sel: SelectionInfo;
  linkOpen: boolean;
  linkUrl: string;
  onWrap: (open: string, close: string) => void;
  onToggleLink: () => void;
  onComment: () => void;
  onAi?: () => void;
  onLinkUrl: (value: string) => void;
  onApplyLink: () => void;
  onLinkKeyDown: (e: JSX.TargetedKeyboardEvent<HTMLInputElement>) => void;
}

export function SelectionToolbar({
  sel,
  linkOpen,
  linkUrl,
  onWrap,
  onToggleLink,
  onComment,
  onAi,
  onLinkUrl,
  onApplyLink,
  onLinkKeyDown,
}: SelectionToolbarProps) {
  return (
    <div
      class="sel-toolbar"
      role="toolbar"
      aria-label={tr("Форматирование выделения")}
      style={{ left: `${sel.x}px`, top: `${sel.y}px` }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <button
        type="button"
        class="sel-toolbar__btn sel-toolbar__btn--b"
        title={tr("Жирный (**…**)")}
        aria-label={tr("Жирный")}
        onClick={() => onWrap('**', '**')}
      >
        {tr("Ж")} </button>
      <button
        type="button"
        class="sel-toolbar__btn sel-toolbar__btn--i"
        title={tr("Курсив (*…*)")}
        aria-label={tr("Курсив")}
        onClick={() => onWrap('*', '*')}
      >
        {tr("К")} </button>
      <button
        type="button"
        class="sel-toolbar__btn sel-toolbar__btn--code"
        title={tr("Код (`…`)")}
        aria-label={tr("Код")}
        onClick={() => onWrap('`', '`')}
      >
        {'</>'}
      </button>
      <button
        type="button"
        class="sel-toolbar__btn"
        title={tr("Выделение (==…==)")}
        aria-label={tr("Выделение")}
        onClick={() => onWrap('==', '==')}
      >
        ◐
      </button>
      <button
        type="button"
        class="sel-toolbar__btn"
        title={tr("Зачёркнутый (~~…~~)")}
        aria-label={tr("Зачёркнутый")}
        onClick={() => onWrap('~~', '~~')}
      >
        ~
      </button>
      <button
        type="button"
        class={linkOpen ? 'sel-toolbar__btn is-active' : 'sel-toolbar__btn'}
        title={tr("Ссылка [текст](url)")}
        aria-label={tr("Ссылка")}
        onClick={onToggleLink}
      >
        🔗
      </button>
      <span class="sel-toolbar__sep" aria-hidden="true" />
      <button
        type="button"
        class="sel-toolbar__btn sel-toolbar__btn--wide"
        title={tr("Комментировать выделенное")}
        onClick={onComment}
      >
        <Icon name="comment" size={14} />
        <span>{tr("Комментарий")}</span>
      </button>
      {onAi && (
        <button
          type="button"
          class="sel-toolbar__btn sel-toolbar__btn--wide"
          title={tr("ИИ по выделенному фрагменту")}
          onClick={onAi}
        >
          <Icon name="sparkles" size={14} />
          <span>{tr("ИИ")}</span>
        </button>
      )}
      {linkOpen && (
        <div class="sel-toolbar__link" onMouseDown={(e) => e.stopPropagation()}>
          <input
            class="sel-toolbar__input"
            autoFocus
            placeholder="https://…"
            value={linkUrl}
            onInput={(e) => onLinkUrl(e.currentTarget.value)}
            onKeyDown={onLinkKeyDown}
          />
          <button type="button" class="btn btn--primary" onClick={onApplyLink}>
            {tr("ОК")} </button>
        </div>
      )}
    </div>
  );
}

export interface CommentComposerInfo {
  blockId: string;
  quote: string;
  x: number;
  y: number;
  text: string;
}

export interface CommentComposerProps {
  composer: CommentComposerInfo;
  onChangeText: (text: string) => void;
  onKeyDown: (e: JSX.TargetedKeyboardEvent<HTMLTextAreaElement>) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

export function CommentComposer({
  composer,
  onChangeText,
  onKeyDown,
  onSubmit,
  onCancel,
}: CommentComposerProps) {
  return (
    <div
      class="comment-pop"
      style={{ left: `${composer.x}px`, top: `${composer.y}px` }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div class="comment-pop__quote">{composer.quote}</div>
      <textarea
        class="comment-pop__input"
        autoFocus
        placeholder={tr("Комментарий…  (Ctrl+Enter — добавить)")}
        value={composer.text}
        onInput={(e) => onChangeText(e.currentTarget.value)}
        onKeyDown={onKeyDown}
      />
      <div class="comment-pop__actions">
        <button
          type="button"
          class="btn btn--primary"
          disabled={!composer.text.trim()}
          onClick={onSubmit}
        >
          {tr("Добавить")} </button>
        <button type="button" class="btn" onClick={onCancel}>
          {tr("Отмена")} </button>
      </div>
    </div>
  );
}
