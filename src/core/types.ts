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
  | 'pdf';

export interface Block {
  id: string;
  type: BlockType;
  text: string;
  checked?: boolean;
  indent?: number;
}

export interface Page {
  id: string;
  title: string;
  icon?: string;
  tags: string[];
  blocks: Block[];
}
