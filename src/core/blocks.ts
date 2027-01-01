import { newId } from './ids';
import { createSketch } from './sketch';
import type { Block, BlockType, Page } from './types';

export function createBlock(type: BlockType = 'p', text = ''): Block {
  return { id: newId(), type, text };
}

export function createPage(title = 'Без названия'): Page {
  return { id: newId('p'), title, tags: [], blocks: [createBlock('p')] };
}

export interface ShortcutResult {
  type: BlockType;
  text: string;
}

/** Распознаёт markdown-сокращения в начале блока (как в Obsidian/offidia). */
export function matchMarkdownShortcut(raw: string): ShortcutResult | null {
  const m1 = /^(#{1,3})\s+(.*)$/.exec(raw);
  if (m1) return { type: (`h${m1[1].length}`) as BlockType, text: m1[2] };

  const m2 = /^[-*]\s+(.*)$/.exec(raw);
  if (m2) return { type: 'bullets', text: m2[1] };

  const m3 = /^\d+[.)]\s+(.*)$/.exec(raw);
  if (m3) return { type: 'ordered', text: m3[1] };

  const m4 = /^\[[ xX]?\]\s+(.*)$/.exec(raw);
  if (m4) return { type: 'todo', text: m4[1] };

  const m5 = /^>\s?(.*)$/.exec(raw);
  if (m5) return { type: 'quote', text: m5[1] };

  if (raw === '```') return { type: 'code', text: '' };
  if (raw === '---') return { type: 'divider', text: '' };

  return null;
}

/** Разрезает блок по позиции курсора. */
export function splitBlock(block: Block, offset: number): { left: Block; right: Block } {
  const text = block.text ?? '';
  const cut = Math.max(0, Math.min(offset, text.length));
  const left: Block = { ...block, text: text.slice(0, cut) };
  const right = createBlock(block.type, text.slice(cut));
  if (block.type === 'todo') {
    right.checked = false;
  }
  return { left, right };
}

/** Склеивает текущий блок с предыдущим (Backspace в начале). */
export function mergeBlocks(prev: Block, cur: Block): Block {
  return { ...prev, text: (prev.text ?? '') + (cur.text ?? '') };
}

export function demoPage(): Page {
  return {
    id: newId('p'),
    title: 'Добро пожаловать в itsnotes',
    tags: [],
    blocks: [
      createBlock('h1', 'itsnotes'),
      createBlock(
        'p',
        'Печатайте / — откроется меню блоков. Работают Markdown-сокращения: # заголовок, - список, 1. нумерация, [] задача, > цитата, ``` код, --- разделитель.',
      ),
      createBlock('h2', 'Что уже умеет редактор'),
      createBlock('bullets', 'Заголовки h1–h3, списки, задачи, цитаты'),
      createBlock('bullets', 'Код, callout, разделитель'),
      createBlock('todo', 'Попробовать меню блоков через /'),
      createBlock('quote', 'Ctrl+Z и Ctrl+Shift+Z — отмена и повтор'),
      createBlock('code', 'node build.mjs\nnpm test'),
      createBlock('callout', 'Канвас для рисования — ниже. Попробуйте перо, фигуры и слои.'),
      { ...createBlock('canvas', ''), sketch: createSketch() },
      createBlock('divider', ''),
    ],
  };
}
