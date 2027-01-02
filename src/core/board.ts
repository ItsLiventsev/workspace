import { tr } from './i18n';
import { newId } from './ids';
import { createSketch, type Sketch } from './sketch';
import type { Block, Page } from './types';

/** Размер полотна доски по умолчанию (px); просматривается с масштабом/панорамой. */
export const BOARD_WIDTH = 2400;
export const BOARD_HEIGHT = 1600;

/** Пустой скетч для доски. */
export function createBoardSketch(): Sketch {
  return createSketch(BOARD_WIDTH, BOARD_HEIGHT);
}

/** Доска — страница, целиком состоящая из канваса (один блок canvas). */
export function isBoard(page: Page): boolean {
  return page.kind === 'board';
}

/** Создаёт новую страницу-доску с пустым холстом. */
export function createBoardPage(title = tr("Новая доска")): Page {
  return {
    id: newId('p'),
    title,
    kind: 'board',
    tags: [],
    blocks: [
      {
        id: newId('b'),
        type: 'canvas',
        text: '',
        sketch: createBoardSketch(),
      },
    ],
  };
}

/** Блок-канвас доски (первый блок типа canvas). */
export function boardBlock(page: Page): Block | undefined {
  return (page.blocks ?? []).find((b) => b.type === 'canvas');
}

/** Скетч доски (из блока canvas, иначе — новый пустой). */
export function boardSketch(page: Page): Sketch {
  const block = boardBlock(page);
  return block?.sketch ?? createBoardSketch();
}

/** Записывает скетч обратно в страницу-доску (создаёт блок canvas, если его не было). */
export function withBoardSketch(page: Page, sketch: Sketch): Page {
  const blocks = [...(page.blocks ?? [])];
  const idx = blocks.findIndex((b) => b.type === 'canvas');
  if (idx >= 0) {
    blocks[idx] = { ...blocks[idx], sketch };
  } else {
    blocks.unshift({ id: newId('b'), type: 'canvas', text: '', sketch });
  }
  return { ...page, kind: 'board', blocks };
}
