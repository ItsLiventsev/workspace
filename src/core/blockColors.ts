import { tr } from './i18n';

/** Пресет цвета блока (фон или текст). */
export interface BlockColorPreset {
  hex: string;
  label: string;
}

/**
 * Палитра фона блока: полупрозрачные hex (8 цифр), чтобы оттенок читался
 * и на светлой, и на тёмной теме.
 */
export const BLOCK_BG_PRESETS: readonly BlockColorPreset[] = [
  { hex: '#fef08a66', label: tr("Жёлтый") },
  { hex: '#bbf7d066', label: tr("Зелёный") },
  { hex: '#bae6fd66', label: tr("Голубой") },
  { hex: '#ddd6fe66', label: tr("Фиолетовый") },
  { hex: '#fecdd366', label: tr("Розовый") },
  { hex: '#e2e8f066', label: tr("Серый") },
];

/** Палитра цвета текста блока. */
export const BLOCK_TEXT_PRESETS: readonly BlockColorPreset[] = [
  { hex: '#b45309', label: tr("Янтарный") },
  { hex: '#15803d', label: tr("Травяной") },
  { hex: '#1d4ed8', label: tr("Синий") },
  { hex: '#6d28d9', label: tr("Сиреневый") },
  { hex: '#be123c', label: tr("Красный") },
  { hex: '#475569', label: tr("Графитовый") },
];

const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** Проверяет и нормализует hex-цвет; некорректное значение отбрасывается. */
export function normalizeBlockColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const v = value.trim();
  return HEX_COLOR_RE.test(v) ? v.toLowerCase() : undefined;
}

/** Стили обёртки блока по его полям bg/color (для инлайн-стиля редактора). */
export function blockColorStyle(block: { bg?: string; color?: string }): {
  background?: string;
  color?: string;
} {
  const out: { background?: string; color?: string } = {};
  const bg = normalizeBlockColor(block.bg);
  const color = normalizeBlockColor(block.color);
  if (bg) out.background = bg;
  if (color) out.color = color;
  return out;
}

/** Возвращает копию блока с новыми bg/color; пустые значения удаляют поля. */
export function withBlockColors<T extends { bg?: string; color?: string }>(
  block: T,
  bg: string | undefined,
  color: string | undefined,
): T {
  const next: T = { ...block };
  const nb = normalizeBlockColor(bg);
  const nc = normalizeBlockColor(color);
  if (nb) next.bg = nb;
  else delete next.bg;
  if (nc) next.color = nc;
  else delete next.color;
  return next;
}
