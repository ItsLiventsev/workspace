import { tr } from '../../core/i18n';
import type { Page } from '../../core/types';
import { downloadPageMd } from '../../core/export';
import type { CtxItem } from '../ContextMenu';

export interface PageContextMenuDeps {
  ctx: { x: number; y: number; page: Page } | null;
  openPage: (p: Page) => void;
  setPageIconPicker: (next: {
    x: number;
    y: number;
    page: Page;
    section: 'emoji' | 'glyph';
  }) => void;
  setCtx: (next: null) => void;
  createChild: (parent: Page) => Promise<void>;
  renamePage: (p: Page) => Promise<void>;
  togglePinPage: (p: Page) => Promise<void>;
  setMoveTarget: (p: Page) => void;
  duplicatePage: (p: Page) => Promise<void>;
  deletePage: (p: Page) => Promise<void>;
}

export function buildPageContextItems(deps: PageContextMenuDeps): CtxItem[] {
  const { ctx } = deps;
  return ctx
    ? [
        { label: tr("Открыть"), onClick: () => deps.openPage(ctx.page) },
        {
          label: tr("Эмодзи…"),
          onClick: () => {
            deps.setPageIconPicker({ x: ctx.x, y: ctx.y, page: ctx.page, section: 'emoji' });
            deps.setCtx(null);
          },
        },
        {
          label: tr("Иконка…"),
          onClick: () => {
            deps.setPageIconPicker({ x: ctx.x, y: ctx.y, page: ctx.page, section: 'glyph' });
            deps.setCtx(null);
          },
        },
        { label: tr("Новая подстраница"), onClick: () => void deps.createChild(ctx.page) },
        {
          label: tr("Переименовать…"),
          onClick: () => void deps.renamePage(ctx.page),
        },
        {
          label: ctx.page.pinned ? tr("Убрать из избранного") : tr("В избранное"),
          onClick: () => void deps.togglePinPage(ctx.page),
        },
        { label: tr("Переместить в…"), onClick: () => deps.setMoveTarget(ctx.page) },
        { label: tr("Дублировать"), onClick: () => void deps.duplicatePage(ctx.page) },
        { label: tr("Скачать .md"), onClick: () => downloadPageMd(ctx.page) },
        { label: tr("Удалить"), danger: true, onClick: () => void deps.deletePage(ctx.page) },
      ]
    : [];
}
