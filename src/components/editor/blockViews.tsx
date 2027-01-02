import { tr } from '../../core/i18n';
import { useState } from 'preact/hooks';
import type { Block, Page } from '../../core/types';
import { keyOf } from '../../core/pages';
import { Icon } from '../Icon';
import { PageIconView } from '../PageIcon';
import { renderMathBlock } from '../../core/math';
import {
  parseLogLines,
  parseMetricSpec,
  renderLineChartSvg,
  renderSparklineSvg,
  substituteVars,
} from '../../core/live';
import {
  addColumn as addColumnCol,
  parseColumns,
  removeColumn as removeColumnCol,
  serializeColumns,
  setColumnText,
} from '../../core/columns';
import { tagColorClass } from '../../core/tagColor';
import { collectTagIndex } from '../../core/tagSync';

/** Блок «Вложенные документы»: список дочерних страниц текущей страницы. */
export function ChildrenBlock({
  page,
  pages,
  onOpenPage,
}: {
  page: Page;
  pages?: Page[];
  onOpenPage?: (p: Page) => void;
}) {
  const key = keyOf(page);
  const kids = (pages ?? []).filter((p) => p.parent === key);
  return (
    <div class="block__children">
      <div class="block__children-head">
        <Icon name="tree" size={14} />
        <span>{tr("Вложенные документы")}</span>
        <span class="block__children-count">{kids.length}</span>
      </div>
      {kids.length === 0 ? (
        <div class="block__hint">
          {tr("Вложенных страниц нет — создайте подстраницу через меню страницы в сайдбаре (правая кнопка → «Новая подстраница»).")} </div>
      ) : (
        <ul class="block__children-list">
          {kids.map((k) => (
            <li key={keyOf(k)}>
              <button
                type="button"
                class="block__child-link"
                onClick={() => onOpenPage?.(k)}
              >
                {k.icon ? (
                  <PageIconView icon={k.icon} color={k.iconColor} size={15} />
                ) : (
                  <Icon name="file" size={14} />
                )}
                <span>{k.title || tr("Без названия")}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Блоки «Аудио», «Видео», «Ссылка»: URL + плеер/карточка. */
export function MediaBlock({
  block,
  onPatch,
}: {
  block: Block;
  onPatch: (patch: Partial<Block>) => void;
}) {
  const src = (block.src ?? '').trim();
  const url = /^https?:\/\//i.test(src) ? src : '';
  const kind = block.type;
  return (
    <div class={`block__media block__media--${kind}`}>
      <input
        class="block__media-url"
        type="url"
        placeholder={
          kind === 'audio'
            ? tr("Ссылка на аудио (https://…mp3)")
            : kind === 'video'
              ? tr("Ссылка на видео (https://…mp4)")
              : tr("Ссылка (https://…)")
        }
        aria-label={tr("Ссылка")}
        value={block.src ?? ''}
        onInput={(e) => onPatch({ src: e.currentTarget.value })}
      />
      {src && kind === 'audio' && url && <audio class="block__audio" controls src={url} />}
      {src && kind === 'video' && url && <video class="block__video" controls src={url} />}
      {src && kind === 'link' && (
        <a
          class="block__link-card"
          href={/^(https?:\/\/|mailto:)/i.test(src) ? src : `https://${src}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          <Icon name="link" size={14} />
          <span>{src}</span>
        </a>
      )}
      {src && (kind === 'audio' || kind === 'video') && !url && (
        <div class="block__hint">{tr("Укажите ссылку http(s):// для воспроизведения.")}</div>
      )}
    </div>
  );
}

/** Сворачиваемый блок (details): заголовок + содержимое. */
export function ToggleBlock({
  block,
  onPatch,
}: {
  block: Block;
  onPatch: (patch: Partial<Block>) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <div class="block__toggle">
      <div class="block__toggle-head">
        <button
          type="button"
          class="block__toggle-btn"
          aria-expanded={open}
          title={open ? tr("Свернуть") : tr("Развернуть")}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? '▾' : '▸'}
        </button>
        <input
          class="block__toggle-summary"
          value={block.caption ?? ''}
          placeholder={tr("Заголовок сворачиваемого блока")}
          aria-label={tr("Заголовок сворачиваемого блока")}
          onInput={(e) => onPatch({ caption: e.currentTarget.value })}
        />
      </div>
      {open && (
        <textarea
          class="block__toggle-body"
          rows={Math.max(2, (block.text ?? '').split('\n').length)}
          value={block.text ?? ''}
          placeholder={tr("Содержимое…")}
          aria-label={tr("Содержимое сворачиваемого блока")}
          onInput={(e) => onPatch({ text: e.currentTarget.value })}
        />
      )}
    </div>
  );
}

/** Блок «Колонки» (2–4): текстовые колонки в общей сетке. */
export function ColumnsBlock({
  block,
  onPatch,
}: {
  block: Block;
  onPatch: (patch: Partial<Block>) => void;
}) {
  const model = parseColumns(block.text ?? '');
  const commit = (next: typeof model) => onPatch({ text: serializeColumns(next) });
  return (
    <div class="block__columns">
      <div class="block__columns-bar">
        <span class="block__columns-count">{tr("Колонки:")} {model.cells.length}</span>
        <button
          type="button"
          class="block__columns-btn"
          disabled={model.cells.length >= 4}
          onClick={() => commit(addColumnCol(model))}
        >
          {tr("+ колонка")} </button>
        <button
          type="button"
          class="block__columns-btn"
          disabled={model.cells.length <= 2}
          onClick={() => commit(removeColumnCol(model))}
        >
          {tr("− колонка")} </button>
      </div>
      <div
        class="block__columns-grid"
        style={{ gridTemplateColumns: `repeat(${model.cells.length}, minmax(0, 1fr))` }}
      >
        {model.cells.map((c, i) => (
          <textarea
            key={i}
            class="block__columns-cell"
            rows={Math.max(3, c.split('\n').length)}
            value={c}
            placeholder={tr("Колонка {0}…", i + 1)}
            aria-label={tr("Колонка {0}", i + 1)}
            onInput={(e) => commit(setColumnText(model, i, e.currentTarget.value))}
          />
        ))}
      </div>
    </div>
  );
}

/** Блок формул LaTeX с живым предпросмотром. */
export function MathBlock({
  block,
  onPatch,
}: {
  block: Block;
  onPatch: (patch: Partial<Block>) => void;
}) {
  const html = renderMathBlock(block.text ?? '');
  return (
    <div class="block__math">
      <textarea
        class="block__math-input"
        rows={Math.max(1, (block.text ?? '').split('\n').length)}
        spellcheck={false}
        value={block.text ?? ''}
        placeholder="LaTeX: \frac{a}{b}, x^2, \sqrt{x}"
        aria-label={tr("Формула LaTeX")}
        onInput={(e) => onPatch({ text: e.currentTarget.value })}
      />
      {html ? (
        <div class="block__math-preview" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <div class="block__hint">{tr("Предпросмотр формулы появится здесь.")}</div>
      )}
    </div>
  );
}

/** Блок тегов: кликабельные чипы всех тегов страниц со счётчиком; клик открывает страницы с тегом. */
export function TagsBlock({
  page,
  pages,
  onTagClick,
}: {
  page: Page;
  pages?: Page[];
  onTagClick?: (tag: string) => void;
}) {
  const list = pages ?? [];
  const hasSelf = list.some((p) => p.id === page.id || keyOf(p) === keyOf(page));
  const src = hasSelf ? list : [page, ...list];
  const tags = collectTagIndex(src);
  return (
    <div class="block__tags">
      <div class="block__tags-head">
        <span aria-hidden="true">🏷</span>
        <span>{tr("Теги")}</span>
        <span class="block__tags-count">{tags.length}</span>
      </div>
      {tags.length === 0 ? (
        <div class="block__hint">
          {tr("Тегов пока нет — добавьте тег к любой странице (поле под заголовком или #тег в тексте), и он появится здесь.")} </div>
      ) : (
        <div class="block__tags-list" role="group" aria-label={tr("Теги страниц")}>
          {tags.map((t) => (
            <button
              type="button"
              key={t.tag}
              class={`block__tag ${tagColorClass(t.tag)}`}
              title={tr("Показать страницы с тегом #{0} ({1})", t.tag, t.count)}
              onClick={() => onTagClick?.(t.tag)}
            >
              <span class="block__tag-name">#{t.tag}</span>
              <span class="block__tag-count">{t.count}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Живой блок-показатель: JSON со значением/историей и inline SVG-график. */
export function MetricBlock({
  block,
  vars,
  onPatch,
}: {
  block: Block;
  vars: Record<string, string>;
  onPatch: (patch: Partial<Block>) => void;
}) {
  const text = block.text ?? '';
  const rendered = substituteVars(text, vars);
  const spec = parseMetricSpec(rendered);
  let chart = '';
  let title = '';
  let valueText = '';
  if (spec) {
    title = spec.title || tr("Показатель");
    valueText = `${spec.value}${spec.unit ? ' ' + spec.unit : ''}`;
    chart =
      spec.series.length >= 2
        ? renderLineChartSvg(spec.series, { unit: spec.unit })
        : spec.history.length >= 2
          ? renderSparklineSvg(spec.history)
          : '';
  } else {
    const series = parseLogLines(rendered);
    if (series.length >= 2) {
      chart = renderLineChartSvg(series);
      title = tr("Лог");
    }
  }
  return (
    <div class="block__metric">
      <textarea
        class="block__metric-input"
        rows={Math.min(6, Math.max(2, text.split('\n').length))}
        spellcheck={false}
        value={text}
        placeholder={tr("{\"title\":\"Загрузка\",\"value\":42,\"unit\":\"%\",\"history\":[1,2,3]}")}
        aria-label={tr("Живой показатель (JSON)")}
        onInput={(e) => onPatch({ text: e.currentTarget.value })}
      />
      {chart ? (
        <div class="block__metric-preview">
          <div class="block__metric-head">
            <span class="block__metric-title">{title}</span>
            {valueText && <span class="block__metric-value">{valueText}</span>}
          </div>
          <div class="block__metric-chart" dangerouslySetInnerHTML={{ __html: chart }} />
        </div>
      ) : (
        <div class="block__hint">
          {tr("JSON вида")} {'{"title":"…","value":42,"unit":"%","history":[1,2,3]}'} {tr("или строки лога «t v» — появится график.")} </div>
      )}
    </div>
  );
}
