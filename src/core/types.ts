import type { Sketch } from './sketch';

export type BlockType =
  | 'p'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bullets'
  | 'ordered'
  | 'todo'
  | 'quote'
  | 'code'
  | 'callout'
  | 'divider'
  | 'image'
  | 'canvas'
  | 'pdf'
  | 'table'
  | 'db'
  | 'mermaid'
  | 'children'
  | 'tags'
  | 'pagebreak'
  | 'audio'
  | 'video'
  | 'link'
  | 'toggle'
  | 'math'
  | 'metric'
  | 'columns';

export interface Block {
  id: string;
  type: BlockType;
  text: string;
  checked?: boolean;
  indent?: number;
  /** Канвас: скетч в памяти. */
  sketch?: Sketch;
  /** Канвас: путь к JSON-файлу скетча в сторежке. */
  sketchFile?: string;
  /** Изображение / PDF / медиа: путь к файлу или data URL для отображения. */
  src?: string;
  /** Ассет в vault (`assets/<hash>.<ext>`); в `.md` пишется он, а `src` хранит data URL для показа. */
  srcAsset?: string;
  caption?: string;
  /** Блок кода: язык (нормализованный id: js, ts, python, json, …); нет — без языка. */
  language?: string;
  /** Фон блока (hex, например `#fef08a66`); нет — без фона. */
  bg?: string;
  /** Цвет текста блока (hex); нет — цвет по умолчанию. */
  color?: string;
}

/** Ответ на комментарий (ветка обсуждения). */
export interface CommentReply {
  id: string;
  text: string;
  createdAt: string;
  author?: string;
}

/** Комментарий к фрагменту текста блока (как в Word: цитата + заметка). */
export interface PageComment {
  id: string;
  /** Блок, к тексту которого относится комментарий. */
  blockId: string;
  /** Выделенный текст (якорь комментария). */
  quote: string;
  /** Текст комментария. */
  text: string;
  createdAt: string;
  author?: string;
  /** Комментарий решён и скрывается из активных. */
  resolved?: boolean;
  replies?: CommentReply[];
}

export interface Page {
  id: string;
  title: string;
  /** Тип страницы: `'board'` — доска (только канвас на всю страницу). */
  kind?: 'board';
  /** Иконка страницы: эмодзи или `ico:<имя>` (встроенная SVG-иконка). */
  icon?: string;
  /** Цвет иконки страницы (hex), пусто — без цвета. */
  iconColor?: string;
  tags: string[];
  blocks: Block[];
  created?: string;
  edited?: string;
  parent?: string;
  pinned?: boolean;
  /** Имя .md-файла страницы в сторежке (заголовок.md). */
  fileName?: string;
  /** Дополнительные свойства страницы из frontmatter (ключ → строковое значение). */
  properties?: Record<string, string>;
  /** Комментарии к фрагментам текста. */
  comments?: PageComment[];
}
