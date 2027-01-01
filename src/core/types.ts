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
  | 'mermaid';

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
  /** Изображение / PDF: путь к файлу. */
  src?: string;
  caption?: string;
}

export interface Page {
  id: string;
  title: string;
  icon?: string;
  tags: string[];
  blocks: Block[];
  created?: string;
  edited?: string;
  parent?: string;
  pinned?: boolean;
  /** Имя .md-файла страницы в сторежке (заголовок.md). */
  fileName?: string;
}
