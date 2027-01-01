import { Icon } from './Icon';
import { parsePageIcon } from '../core/pageIcons';

export interface PageIconViewProps {
  icon?: string;
  color?: string;
  size?: number;
}

/** Отображение иконки страницы: эмодзи или встроенная SVG-иконка с цветом. */
export function PageIconView({ icon, color, size = 16 }: PageIconViewProps) {
  const parsed = parsePageIcon(icon);
  if (parsed.type === 'none') return null;
  const isHex = /^#[0-9a-f]{3,8}$/i.test(color ?? '');
  if (parsed.type === 'glyph') {
    return (
      <span
        class="page-icon page-icon--glyph"
        style={isHex ? { color } : undefined}
        aria-hidden="true"
      >
        <Icon name={parsed.name} size={size} />
      </span>
    );
  }
  return (
    <span
      class="page-icon page-icon--emoji"
      style={{
        fontSize: `${size + 2}px`,
        ...(isHex ? { background: `${color}22`, borderRadius: '6px', padding: '0 2px' } : {}),
      }}
      aria-hidden="true"
    >
      {parsed.emoji}
    </span>
  );
}
