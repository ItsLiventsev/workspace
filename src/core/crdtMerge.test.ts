import { describe, expect, it } from 'vitest';
import {
  CRDT_BASE_CLIENT_ID,
  CRDT_LOCAL_CLIENT_ID,
  CRDT_REMOTE_CLIENT_ID,
  crdtMergeText,
  hasConcurrentOverlap,
} from './crdtMerge';

describe('crdtMerge: clientID и базовые сценарии', () => {
  it('clientID зафиксированы и различны', () => {
    expect(new Set([CRDT_BASE_CLIENT_ID, CRDT_LOCAL_CLIENT_ID, CRDT_REMOTE_CLIENT_ID]).size).toBe(3);
    expect(CRDT_LOCAL_CLIENT_ID).not.toBe(CRDT_REMOTE_CLIENT_ID);
  });

  it('идентичные версии возвращают base без изменений', () => {
    const base = 'one\ntwo\nthree';
    const res = crdtMergeText(base, base, base);
    expect(res).toEqual({ text: base, changed: false, overlap: false });
  });

  it('изменён только local', () => {
    const res = crdtMergeText('a\nb\nc', 'A\nb\nc', 'a\nb\nc');
    expect(res.text).toBe('A\nb\nc');
    expect(res.changed).toBe(true);
    expect(res.overlap).toBe(false);
  });

  it('изменён только remote', () => {
    const res = crdtMergeText('a\nb\nc', 'a\nb\nc', 'a\nb\nC');
    expect(res.text).toBe('a\nb\nC');
    expect(res.changed).toBe(true);
    expect(res.overlap).toBe(false);
  });

  it('пустой base: правка только local', () => {
    const res = crdtMergeText('', 'hello', '');
    expect(res).toEqual({ text: 'hello', changed: true, overlap: false });
  });

  it('пустой base: одинаковая правка обеих сторон', () => {
    const res = crdtMergeText('', 'same', 'same');
    expect(res).toEqual({ text: 'same', changed: true, overlap: false });
  });

  it('пустой base: все пустые', () => {
    expect(crdtMergeText('', '', '')).toEqual({ text: '', changed: false, overlap: false });
  });

  it('пустой base: разные вставки обеих сторон — пересечение', () => {
    const res = crdtMergeText('', 'local', 'remote');
    expect(res.overlap).toBe(true);
    expect(res.changed).toBe(true);
    expect(res.text).not.toContain('<<<<<<<');
  });
});

describe('crdtMerge: непересекающиеся правки', () => {
  it('изменения разных строк объединяются', () => {
    const res = crdtMergeText('a\nb\nc', 'A\nb\nc', 'a\nb\nC');
    expect(res.text).toBe('A\nb\nC');
    expect(res.changed).toBe(true);
    expect(res.overlap).toBe(false);
  });

  it('вставка строки сверху и изменение строки снизу', () => {
    const res = crdtMergeText('a\nb\nc', 'new\na\nb\nc', 'a\nb\nC');
    expect(res.text).toBe('new\na\nb\nC');
    expect(res.overlap).toBe(false);
  });

  it('удаление строки local и изменение другой строки remote', () => {
    const res = crdtMergeText('a\nb\nc\nd', 'a\nc\nd', 'a\nb\nc\nD');
    expect(res.text).toBe('a\nc\nD');
    expect(res.overlap).toBe(false);
  });

  it('изменение первой строки local и вставка в конец remote', () => {
    const res = crdtMergeText('a\nb', 'A\nb', 'a\nb\nc');
    expect(res.text).toBe('A\nb\nc');
    expect(res.overlap).toBe(false);
  });

  it('удаление local и вставка строки remote в другую область', () => {
    const res = crdtMergeText('a\nb\nc\nd', 'a\nb\nd', 'x\na\nb\nc\nd');
    expect(res.text).toBe('x\na\nb\nd');
    expect(res.overlap).toBe(false);
  });

  it('несколько правок с каждой стороны в разных местах', () => {
    const base = 'l1\nl2\nl3\nl4\nl5\nl6';
    const local = 'L1\nl2\nl3\nl4\nL5\nl6';
    const remote = 'l1\nl2\nR3\nl4\nl5\nR6';
    const res = crdtMergeText(base, local, remote);
    expect(res.text).toBe('L1\nl2\nR3\nl4\nL5\nR6');
    expect(res.overlap).toBe(false);
    expect(res.changed).toBe(true);
  });

  it('изменение сотрудничающих document-подобных markdown-строк', () => {
    const base = '# Title\n\nFirst para\nSecond para\n\n## Section\nBody';
    const local = '# Title\n\nFirst para edited\nSecond para\n\n## Section\nBody';
    const remote = '# Title\n\nFirst para\nSecond para\n\n## Section\nBody edited remote';
    const res = crdtMergeText(base, local, remote);
    expect(res.text).toBe('# Title\n\nFirst para edited\nSecond para\n\n## Section\nBody edited remote');
    expect(res.overlap).toBe(false);
  });
});

describe('crdtMerge: одинаковые правки и дедупликация', () => {
  it('одинаковые правки обеих сторон не дублируются', () => {
    const res = crdtMergeText('a\nb', 'a\nsame', 'a\nsame');
    expect(res.text).toBe('a\nsame');
    expect(res.changed).toBe(true);
    expect(res.overlap).toBe(false);
  });

  it('одинаковая правка одной строки + уникальная правка другой не дублируется', () => {
    const base = 'a\nb\nc';
    const local = 'A\nB\nc';
    const remote = 'A\nb\nc';
    const res = crdtMergeText(base, local, remote);
    expect(res.text).toBe('A\nB\nc');
    expect(res.overlap).toBe(false);
  });

  it('одинаковая вставка обеих сторон в одно место не удваивается', () => {
    const base = 'a\nb';
    const res = crdtMergeText(base, 'a\nX\nb', 'a\nX\nb');
    expect(res.text).toBe('a\nX\nb');
    expect(res.overlap).toBe(false);
  });
});

describe('crdtMerge: пересекающиеся правки', () => {
  it('разные правки одной строки: overlap=true, без маркеров', () => {
    const res = crdtMergeText('a\nb', 'a\nlocal', 'a\nremote');
    expect(res.overlap).toBe(true);
    expect(res.changed).toBe(true);
    expect(res.text).not.toContain('<<<<<<<');
    expect(res.text).not.toContain('=======');
    expect(res.text).toContain('local');
    expect(res.text).toContain('remote');
  });

  it('вставка и изменение на границе одной области — пересечение', () => {
    const base = 'a\nb\nc';
    const res = crdtMergeText(base, 'a\nb\nc\nextra', 'a\nb\nc');
    expect(res.overlap).toBe(false);
    // local дописал строку в конец, remote изменил последнюю строку.
    const conflict = crdtMergeText(base, 'a\nb\nc\nextra', 'a\nb\nC');
    expect(conflict.overlap).toBe(true);
  });

  it('результат детерминирован при пересечении', () => {
    const a = crdtMergeText('a\nb', 'a\nlocal', 'a\nremote');
    const b = crdtMergeText('a\nb', 'a\nlocal', 'a\nremote');
    expect(a.text).toBe(b.text);
  });

  it('результат детерминирован для непересекающихся правок', () => {
    const a = crdtMergeText('a\nb\nc', 'A\nb\nc', 'a\nb\nC');
    const b = crdtMergeText('a\nb\nc', 'A\nb\nc', 'a\nb\nC');
    expect(a).toEqual(b);
  });

  it('конкурентные вставки в одну позицию упорядочены по clientID (local перед remote)', () => {
    const base = 'a\nb';
    const forward = crdtMergeText(base, 'a\nL\nb', 'a\nR\nb');
    const reversed = crdtMergeText(base, 'a\nR\nb', 'a\nL\nb');
    expect(forward.overlap).toBe(true);
    // Меньший clientID (local = 1) идёт раньше remote (2); при перестановке
    // сторон порядок зеркально меняется — слияние асимметрично, но детерминировано.
    expect(forward.text).toBe('a\nL\nR\nb');
    expect(reversed.text).toBe('a\nR\nL\nb');
  });
});

describe('crdtMerge: переводы строк и пустые строки', () => {
  it('LF сохраняется', () => {
    const res = crdtMergeText('a\nb', 'A\nb', 'a\nb\nc');
    expect(res.text).toBe('A\nb\nc');
    expect(res.text).not.toContain('\r');
  });

  it('CRLF не ломается: все входы CRLF → результат CRLF', () => {
    const base = 'a\r\nb\r\nc';
    const res = crdtMergeText(base, 'A\r\nb\r\nc', 'a\r\nb\r\nC');
    expect(res.text).toBe('A\r\nb\r\nC');
    expect(res.text.replace(/\r\n/g, '')).not.toContain('\n');
    expect(res.changed).toBe(true);
  });

  it('CRLF без изменений остаётся CRLF', () => {
    const base = 'a\r\nb';
    const res = crdtMergeText(base, base, base);
    expect(res.text).toBe(base);
    expect(res.changed).toBe(false);
  });

  it('смешанные переводы строк нормализуются в LF', () => {
    const res = crdtMergeText('a\r\nb', 'A\nb', 'a\nb\r\nc');
    expect(res.text).toBe('A\nb\nc');
    expect(res.text).not.toContain('\r');
  });

  it('пустые строки внутри текста сохраняются', () => {
    const base = 'a\n\n\nb';
    const res = crdtMergeText(base, 'A\n\n\nb', 'a\n\n\nB');
    expect(res.text).toBe('A\n\n\nB');
    expect(res.overlap).toBe(false);
  });

  it('вставка пустой строки работает', () => {
    const res = crdtMergeText('a\nb', 'a\n\nb', 'a\nb');
    expect(res.text).toBe('a\n\nb');
    expect(res.changed).toBe(true);
  });

  it('удаление пустой строки работает', () => {
    const res = crdtMergeText('a\n\nb', 'a\nb', 'a\n\nb');
    expect(res.text).toBe('a\nb');
  });

  it('завершающий перевод строки сохраняется', () => {
    const base = 'a\nb\n';
    const res = crdtMergeText(base, 'A\nb\n', 'a\nb\nc\n');
    expect(res.text.endsWith('\n')).toBe(true);
    expect(res.overlap).toBe(false);
  });

  it('текст, оканчивающийся переводом строки, при вставке в конец', () => {
    const res = crdtMergeText('a\n', 'a\n', 'a\nb\n');
    expect(res.text).toBe('a\nb\n');
  });

  it('однострочный текст без завершающего перевода строки', () => {
    expect(crdtMergeText('a', 'A', 'a').text).toBe('A');
    expect(crdtMergeText('a', 'a', 'ab').text).toBe('ab');
    expect(crdtMergeText('a', '', 'a').text).toBe('');
  });
});

describe('crdtMerge: Unicode и спецсимволы', () => {
  it('кириллица и Unicode-символы в непересекающихся правках', () => {
    const base = 'Привет, мир\nВторая строка\nТретья строка';
    const res = crdtMergeText(base, 'Привет, вселенная\nВторая строка\nТретья строка', 'Привет, мир\nВторая строка\nТретья строка ✨');
    expect(res.text).toBe('Привет, вселенная\nВторая строка\nТретья строка ✨');
    expect(res.overlap).toBe(false);
  });

  it('эмодзи (суррогатные пары) при вставке и замене', () => {
    const base = 'a\n😀 b\nc';
    const res = crdtMergeText(base, 'A\n😀 b\nc', 'a\n😀 b\nc 🚀');
    expect(res.text).toBe('A\n😀 b\nc 🚀');
    expect(res.overlap).toBe(false);
  });

  it('спецсимволы regex/JS не ломают слияние', () => {
    const base = 'x = 1\ny = [a-z]+(?:q)\nz = "$&$1\\n"';
    const res = crdtMergeText(
      base,
      'x = 2\ny = [a-z]+(?:q)\nz = "$&$1\\n"',
      'x = 1\ny = [a-z]+(?:q)\nz = "ok$0"',
    );
    expect(res.text).toBe('x = 2\ny = [a-z]+(?:q)\nz = "ok$0"');
    expect(res.overlap).toBe(false);
  });

  it('строки с пробелами и табуляцией сохраняются как есть', () => {
    const base = '  indented\n\tTabbed line';
    const res = crdtMergeText(base, '  indented!\n\tTabbed line', '  indented\n\tTabbed line!');
    expect(res.text).toBe('  indented!\n\tTabbed line!');
  });
});

describe('crdtMerge: hasConcurrentOverlap', () => {
  it('false, если одна сторона не менялась', () => {
    expect(hasConcurrentOverlap('a\nb', 'a\nb', 'a\nX')).toBe(false);
    expect(hasConcurrentOverlap('a\nb', 'a\nX', 'a\nb')).toBe(false);
    expect(hasConcurrentOverlap('a\nb', 'a\nb', 'a\nb')).toBe(false);
  });

  it('false для непересекающихся правок разных строк', () => {
    expect(hasConcurrentOverlap('a\nb\nc', 'A\nb\nc', 'a\nb\nC')).toBe(false);
  });

  it('true для разных правок одной строки', () => {
    expect(hasConcurrentOverlap('a\nb', 'a\nlocal', 'a\nremote')).toBe(true);
  });

  it('false для одинаковых правок обеих сторон', () => {
    expect(hasConcurrentOverlap('a\nb', 'a\nsame', 'a\nsame')).toBe(false);
  });

  it('true для вставок в одну и ту же позицию', () => {
    expect(hasConcurrentOverlap('a\nb', 'a\nL\nb', 'a\nR\nb')).toBe(true);
  });

  it('true для вставки на границе изменённой строки', () => {
    expect(hasConcurrentOverlap('a\nb', 'a\nb\nX', 'a\nB')).toBe(true);
  });

  it('false для правок соседних строк без пересечения', () => {
    expect(hasConcurrentOverlap('a\nb\nc', 'A\nb\nc', 'a\nB\nc')).toBe(false);
  });

  it('учитывает CRLF так же, как LF', () => {
    expect(hasConcurrentOverlap('a\r\nb', 'A\r\nb', 'a\r\nb\r\nc')).toBe(false);
    expect(hasConcurrentOverlap('a\r\nb', 'a\r\nlocal', 'a\r\nremote')).toBe(true);
  });
});
