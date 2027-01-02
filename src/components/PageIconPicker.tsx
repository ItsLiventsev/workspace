import { tr } from '../core/i18n';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useModal } from './Modal';
import { Icon } from './Icon';
import {
  PAGE_EMOJIS,
  PAGE_GLYPHS,
  PAGE_ICON_COLORS,
  makeGlyphIcon,
  isPageGlyphIcon,
} from '../core/pageIcons';

export interface PageIconPickerProps {
  x: number;
  y: number;
  icon?: string;
  color?: string;
  /** С какого раздела начать: эмодзи или встроенные иконки. */
  section?: 'emoji' | 'glyph';
  onPick: (icon: string | undefined, color?: string) => void;
  onClose: () => void;
}

/** Пикер иконки страницы: эмодзи, базовые SVG-иконки, цвет и свой эмодзи. */
export function PageIconPicker({ x, y, icon, color, section, onPick, onClose }: PageIconPickerProps) {
  const [custom, setCustom] = useState('');
  const emojiFirstRef = useRef<HTMLButtonElement | null>(null);
  const glyphFirstRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const el = section === 'glyph' ? glyphFirstRef.current : emojiFirstRef.current;
    if (el && typeof el.focus === 'function') {
      window.setTimeout(() => el.focus(), 30);
    }
  }, [section]);
  const { panelRef, dialogProps } = useModal<HTMLDivElement>({
    open: true,
    onClose,
    label: tr("Иконка страницы"),
    lockScroll: false,
  });
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1000;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const left = Math.max(8, Math.min(x, vw - 328));
  const top = Math.max(8, Math.min(y, vh - 420));
  const glyph = isPageGlyphIcon(icon);

  return (
    <>
      <div class="icon-picker__backdrop" onMouseDown={onClose} />
      <div
        ref={panelRef}
        class="icon-picker"
        tabIndex={-1}
        {...dialogProps}
        style={{ left: `${left}px`, top: `${top}px` }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div class="icon-picker__section">
          <div class="icon-picker__title">{tr("Эмодзи")}</div>
          <div class="icon-picker__grid icon-picker__grid--emoji">
            {PAGE_EMOJIS.map((em, emIndex) => (
              <button
                type="button"
                key={em}
                ref={emIndex === 0 ? emojiFirstRef : undefined}
                class={icon === em ? 'icon-picker__emoji is-active' : 'icon-picker__emoji'}
                title={em}
                onClick={() => {
                  onPick(em, '');
                  onClose();
                }}
              >
                {em}
              </button>
            ))}
          </div>
          <form
            class="icon-picker__custom"
            onSubmit={(e) => {
              e.preventDefault();
              const v = custom.trim();
              if (!v) return;
              onPick(v, '');
              onClose();
            }}
          >
            <input
              class="icon-picker__custom-input"
              placeholder={tr("Свой эмодзи или символ…")}
              maxLength={8}
              value={custom}
              onInput={(e) => setCustom(e.currentTarget.value)}
            />
            <button type="submit" class="btn" disabled={!custom.trim()}>
              {tr("ОК")} </button>
          </form>
        </div>

        <div class="icon-picker__section">
          <div class="icon-picker__title">{tr("Иконки")}</div>
          <div class="icon-picker__grid">
            {PAGE_GLYPHS.map((g, glyphIndex) => (
              <button
                type="button"
                key={g.name}
                ref={glyphIndex === 0 ? glyphFirstRef : undefined}
                class={icon === makeGlyphIcon(g.name) ? 'icon-picker__glyph is-active' : 'icon-picker__glyph'}
                title={g.label}
                aria-label={g.label}
                onClick={() => {
                  onPick(makeGlyphIcon(g.name), color || undefined);
                  onClose();
                }}
              >
                <Icon name={g.name} size={18} />
              </button>
            ))}
          </div>
        </div>

        <div class="icon-picker__section">
          <div class="icon-picker__title">{tr("Цвет")}{glyph ? '' : tr(" (для иконок)")}</div>
          <div class="icon-picker__colors">
            <button
              type="button"
              class={!color ? 'icon-picker__swatch icon-picker__swatch--none is-active' : 'icon-picker__swatch icon-picker__swatch--none'}
              title={tr("Без цвета")}
              onClick={() => {
                onPick(icon, '');
                onClose();
              }}
            >
              A
            </button>
            {PAGE_ICON_COLORS.map((c) => (
              <button
                type="button"
                key={c}
                class={color === c ? 'icon-picker__swatch is-active' : 'icon-picker__swatch'}
                style={{ background: c }}
                title={c}
                aria-label={tr("Цвет {0}", c)}
                onClick={() => {
                  onPick(icon, c);
                  onClose();
                }}
              />
            ))}
          </div>
        </div>

        {icon && (
          <button
            type="button"
            class="icon-picker__remove"
            onClick={() => {
              onPick(undefined, '');
              onClose();
            }}
          >
            {tr("Убрать иконку")} </button>
        )}
      </div>
    </>
  );
}
