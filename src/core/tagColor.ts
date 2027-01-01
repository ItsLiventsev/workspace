/** Палитра цветов для тегов и инлайн-элементов (пастельные чипы, как на референсе). */
export const TAG_COLORS = [
  'green',
  'violet',
  'blue',
  'amber',
  'rose',
  'teal',
  'orange',
  'slate',
] as const;

export type TagColorName = (typeof TAG_COLORS)[number];

/** Детерминированный индекс цвета по тексту тега (регистр и пробелы не важны). */
export function tagColorIndex(tag: string): number {
  const s = (tag ?? '').trim().toLowerCase();
  let h = 7;
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % TAG_COLORS.length;
}

export function tagColorName(tag: string): TagColorName {
  return TAG_COLORS[tagColorIndex(tag)];
}

/** CSS-класс цвета тега: tag-color--green, tag-color--violet и т.д. */
export function tagColorClass(tag: string): string {
  return `tag-color--${tagColorName(tag)}`;
}
