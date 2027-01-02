import { tr } from '../core/i18n';
import { useModal } from './Modal';
import {
  BLOCK_BG_PRESETS,
  BLOCK_TEXT_PRESETS,
  normalizeBlockColor,
} from '../core/blockColors';

export interface BlockColorPickerProps {
  x: number;
  y: number;
  bg?: string;
  color?: string;
  /** Сколько блоков выбрано (для заголовка). */
  count?: number;
  onPick: (bg: string | undefined, color: string | undefined) => void;
  onClose: () => void;
}

/** Поповер окраски блоков: фон и цвет текста (применяется сразу). */
export function BlockColorPicker({
  x,
  y,
  bg,
  color,
  count = 1,
  onPick,
  onClose,
}: BlockColorPickerProps) {
  const { panelRef, dialogProps } = useModal<HTMLDivElement>({
    open: true,
    onClose,
    label: tr("Цвет блока"),
    lockScroll: false,
  });
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1000;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const left = Math.max(8, Math.min(x, vw - 264));
  const top = Math.max(8, Math.min(y, vh - 300));
  const curBg = normalizeBlockColor(bg);
  const curColor = normalizeBlockColor(color);

  return (
    <>
      <div class="icon-picker__backdrop" onMouseDown={onClose} />
      <div
        ref={panelRef}
        class="block-color-picker"
        tabIndex={-1}
        {...dialogProps}
        style={{ left: `${left}px`, top: `${top}px` }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div class="block-color-picker__head">
          <span>{count > 1 ? tr("Цвет блоков ({0})", count) : tr("Цвет блока")}</span>
          <button
            type="button"
            class="block-color-picker__close"
            aria-label={tr("Закрыть")}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div class="block-color-picker__section">
          <div class="block-color-picker__title">{tr("Фон")}</div>
          <div class="block-color-picker__swatches">
            <button
              type="button"
              class={
                !curBg
                  ? 'block-color-picker__swatch block-color-picker__swatch--none is-active'
                  : 'block-color-picker__swatch block-color-picker__swatch--none'
              }
              title={tr("Без фона")}
              aria-label={tr("Без фона")}
              aria-pressed={!curBg}
              onClick={() => onPick(undefined, curColor)}
            >
              A
            </button>
            {BLOCK_BG_PRESETS.map((p) => (
              <button
                type="button"
                key={p.hex}
                class={
                  curBg === p.hex
                    ? 'block-color-picker__swatch is-active'
                    : 'block-color-picker__swatch'
                }
                style={{ background: p.hex }}
                title={p.label}
                aria-label={p.label}
                aria-pressed={curBg === p.hex}
                onClick={() => onPick(p.hex, curColor)}
              />
            ))}
          </div>
        </div>

        <div class="block-color-picker__section">
          <div class="block-color-picker__title">{tr("Текст")}</div>
          <div class="block-color-picker__swatches">
            <button
              type="button"
              class={
                !curColor
                  ? 'block-color-picker__swatch block-color-picker__swatch--none is-active'
                  : 'block-color-picker__swatch block-color-picker__swatch--none'
              }
              title={tr("Цвет по умолчанию")}
              aria-label={tr("Цвет по умолчанию")}
              aria-pressed={!curColor}
              onClick={() => onPick(curBg, undefined)}
            >
              A
            </button>
            {BLOCK_TEXT_PRESETS.map((p) => (
              <button
                type="button"
                key={p.hex}
                class={
                  curColor === p.hex
                    ? 'block-color-picker__swatch is-active'
                    : 'block-color-picker__swatch'
                }
                style={{ background: p.hex }}
                title={p.label}
                aria-label={p.label}
                aria-pressed={curColor === p.hex}
                onClick={() => onPick(curBg, p.hex)}
              />
            ))}
          </div>
        </div>

        <button
          type="button"
          class="icon-picker__remove"
          onClick={() => {
            onPick(undefined, undefined);
            onClose();
          }}
        >
          {tr("Убрать оформление")}
        </button>
      </div>
    </>
  );
}
