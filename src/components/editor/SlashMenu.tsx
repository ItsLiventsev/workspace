import { tr } from '../../core/i18n';
import { filterMenu, type MenuItem } from './editorMenu';

export interface SlashMenuProps {
  query: string;
  active: number;
  extraItems?: MenuItem[];
  onHover: (i: number) => void;
  onPick: (item: MenuItem) => void;
}

export function SlashMenu({ query, active, extraItems, onHover, onPick }: SlashMenuProps) {
  const items = filterMenu(query, extraItems);
  const current = items.length ? items[Math.min(active, items.length - 1)] : null;
  let lastGroup = '';
  return (
    <div class="slash-panel" role="menu">
      <div class="slash-menu">
        <div class="slash-menu__search">{query ? `/${query}` : tr("/ Введите для поиска")}</div>
        {items.length === 0 && <div class="slash-menu__empty">{tr("Ничего не найдено")}</div>}
        {items.map((item, i) => {
          const showGroup = item.group !== lastGroup;
          if (showGroup) lastGroup = item.group;
          return (
            <div key={item.id}>
              {showGroup && <div class="slash-menu__group">{item.group}</div>}
              <button
                type="button"
                class={i === active ? 'slash-menu__item is-active' : 'slash-menu__item'}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => onHover(i)}
                onClick={() => onPick(item)}
              >
                <span class="slash-menu__icon" aria-hidden="true">
                  {item.icon}
                </span>
                <span class="slash-menu__label">{item.label}</span>
                {item.shortcut && <span class="slash-menu__hint">{item.shortcut}</span>}
              </button>
            </div>
          );
        })}
      </div>
      {current && (
        <div class="slash-preview" aria-hidden="true">
          <div class="slash-preview__sample">
            <span class="slash-preview__title">{current.previewTitle ?? current.label}</span>
            <span class="slash-preview__bar" />
          </div>
          <div class="slash-preview__desc">{current.description}</div>
        </div>
      )}
    </div>
  );
}
