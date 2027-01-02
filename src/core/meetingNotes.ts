import { tr } from './i18n';
/**
 * Импорт транскриптов встреч (plain text, SRT, WebVTT) → сегменты и заметки.
 *
 * Чистые детерминированные функции без DOM и сети: время не берётся из системы,
 * все эвристики — обычные регулярные выражения. Результат пригоден для
 * markdown-страницы с frontmatter и чек-листом задач.
 */

export type TranscriptFormat = 'plain' | 'srt' | 'vtt';

export interface TranscriptSegment {
  /** Начало сегмента в секундах. */
  start?: number;
  /** Конец сегмента в секундах. */
  end?: number;
  /** Имя говорящего, если его удалось выделить. */
  speaker?: string;
  /** Текст сегмента без меток времени, тегов и префикса говорящего. */
  text: string;
}

export interface ParsedTranscript {
  format: TranscriptFormat;
  segments: TranscriptSegment[];
  /** Уникальные говорящие в порядке первого появления. */
  speakers: string[];
  /** Все тексты сегментов, склеенные через перевод строки. */
  text: string;
}

export interface ActionItem {
  text: string;
  assignee?: string;
  /** Срок в исходном виде: «до 2027-03-20», «до пятницы», «by Friday». */
  due?: string;
}

export interface MeetingNotes {
  title?: string;
  date?: string;
  participants: string[];
  topics: string[];
  decisions: string[];
  actionItems: ActionItem[];
}

export interface MeetingNotesOptions {
  title?: string;
  date?: string;
}

/* ------------------------------------------------------------------ */
/* Общие помощники                                                     */
/* ------------------------------------------------------------------ */

function nameKey(name: string): string {
  return name.toLowerCase().replace(/ё/g, 'е' /* i18n-keep */).replace(/\s+/g, ' ').trim();
}

function normalizeName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().replace(/^[,.;:—–-]+|[,.;:—–-]+$/g, '').trim();
}

/** Метки, которые не являются именами говорящих, а служебными заголовками. */
const NON_SPEAKER_LABELS = new Set([
  tr("тема"),
  tr("темы"),
  tr("вопрос"),
  tr("вопросы"),
  tr("решение"),
  tr("решения"),
  tr("задача"),
  tr("задачи"),
  tr("итог"),
  tr("итоги"),
  tr("вывод"),
  tr("выводы"),
  tr("участники"),
  tr("присутствовали"),
  tr("дата"),
  tr("дата встречи"),
  tr("время"),
  tr("повестка"),
  tr("повестка дня"),
  tr("заметка"),
  tr("примечание"),
  tr("важно"),
  tr("план"),
  tr("план действий"),
  tr("следующий шаг"),
  tr("следующие шаги"),
  'todo',
  'to-do',
  'to do',
  'action',
  'action item',
  'action items',
  'topic',
  'topics',
  'decision',
  'decisions',
  'agenda',
  'participants',
  'attendees',
  'present',
  'note',
  'notes',
  'summary',
  'date',
  'time',
  'next step',
  'next steps',
  tr("решили"),
  tr("договорились"),
  tr("постановили"),
  tr("принято"),
  tr("поручено"),
]);

function isNonSpeakerLabel(label: string): boolean {
  const key = label.toLowerCase().replace(/ё/g, 'е' /* i18n-keep */).replace(/\s+/g, ' ').trim();
  if (NON_SPEAKER_LABELS.has(key)) return true;
  if (/^(?:тема|вопрос|задача|решение|итог|пункт|шаг|topic|item|task|decision|action item|next step|следующий шаг)\s*\d*$/i.test(key)) {
    return true;
  }
  if (/^(?:спикер|говорящий|speaker|участник|participant)\s*\d*$/i.test(key)) return true;
  return false;
}

/** Разделяет «Имя: текст» на говорящего и реплику (служебные метки не трогает). */
function splitSpeaker(raw: string): { speaker?: string; text: string } {
  const trimmed = raw.trim();
  const m = /^([\p{L}][\p{L}\p{N} .'\-]{0,40})\s*:\s*(.+)$/u.exec(trimmed);
  if (!m) return { text: trimmed };
  const label = m[1].replace(/\s+/g, ' ').trim();
  const rest = m[2].trim();
  if (!rest || isNonSpeakerLabel(label) || label.split(' ').length > 4) {
    return { text: trimmed };
  }
  return { speaker: normalizeName(label), text: rest };
}

function stripListMarker(line: string): string {
  return line.replace(/^(?:[-*•]\s+|\d+[.)]\s+)/, '').trim();
}

function splitSentences(line: string): string[] {
  return line
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function collectSpeakers(segments: readonly TranscriptSegment[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const s of segments) {
    const name = s.speaker ? normalizeName(s.speaker) : '';
    if (!name) continue;
    const key = nameKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

function allLines(parsed: ParsedTranscript): string[] {
  const out: string[] = [];
  for (const s of parsed.segments) {
    for (const line of s.text.split('\n')) {
      const t = line.trim();
      if (t) out.push(t);
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Разбор форматов                                                     */
/* ------------------------------------------------------------------ */

function parseCueTime(raw: string): number | undefined {
  const m = /^(?:(\d{1,3}):)?(\d{1,3}):(\d{2})[.,](\d{1,3})$/.exec(raw.trim());
  if (!m) return undefined;
  const h = m[1] !== undefined ? Number(m[1]) : 0;
  const min = Number(m[2]);
  const sec = Number(m[3]);
  const ms = Number(m[4].padEnd(3, '0').slice(0, 3));
  if (![h, min, sec, ms].every((n) => Number.isFinite(n))) return undefined;
  const total = h * 3600 + min * 60 + sec + ms / 1000;
  return Math.round(total * 1000) / 1000;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function stripTags(text: string): string {
  return text.replace(/<[^>]+>/g, '');
}

function parseCueBlocks(source: string, format: 'srt' | 'vtt'): TranscriptSegment[] {
  const lines = source.split('\n');
  const blocks: string[][] = [];
  let cur: string[] = [];
  for (const line of lines) {
    if (line.trim() === '') {
      if (cur.length) {
        blocks.push(cur);
        cur = [];
      }
    } else {
      cur.push(line);
    }
  }
  if (cur.length) blocks.push(cur);

  const segments: TranscriptSegment[] = [];
  for (const block of blocks) {
    const first = (block[0] ?? '').trim();
    if (format === 'vtt') {
      if (/^WEBVTT\b/i.test(first)) continue;
      if (/^(?:NOTE|STYLE|REGION)(?:\s|$)/i.test(first)) continue;
    }
    const tcIdx = block.findIndex((l) => l.includes('-->'));
    if (tcIdx < 0) continue;
    const tc = /^(.+?)\s*-->\s*(\S+)/.exec(block[tcIdx].trim());
    if (!tc) continue;
    const start = parseCueTime(tc[1]);
    const end = parseCueTime(tc[2]);
    if (start === undefined || end === undefined) continue;

    const textLines = block
      .slice(tcIdx + 1)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!textLines.length) continue;

    let raw = textLines.join(' ');
    let speaker: string | undefined;
    const voice = /^<v(?:\.[^\s>]+)?\s+([^>]+)>([\s\S]*)$/i.exec(raw.trim());
    if (voice) {
      const name = normalizeName(voice[1]);
      if (name && !isNonSpeakerLabel(name)) speaker = name;
      raw = voice[2];
    }
    raw = decodeEntities(stripTags(raw)).replace(/\s+/g, ' ').trim();
    if (!raw) continue;
    if (!speaker) {
      const split = splitSpeaker(raw);
      speaker = split.speaker;
      raw = split.text;
    }
    if (!raw) continue;
    segments.push({ start, end, ...(speaker ? { speaker } : {}), text: raw });
  }
  return segments;
}

const PLAIN_TS_RE = /^\[?(\d{1,3}:\d{2}(?::\d{2})?)\]?\s+(.*)$/;

function parsePlainTime(raw: string): number | undefined {
  const parts = raw.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return undefined;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return undefined;
}

const STRUCTURED_LINE_RE =
  /^(?:#{1,6}\s+|(?:тема(?:\s+\d+)?|вопрос(?:\s+\d+)?|повестка(?:\s+дня)?|участники|присутствовали|дата(?:\s+встречи)?|решение|решили|договорились|постановили|итог(?:и)?|задача(?:\s+\d+)?|action item(?:\s+\d+)?|todo|decision|topic|agenda|participants|attendees|date)\s*[:\-—])/i;

function parsePlainLines(source: string): TranscriptSegment[] {
  const segments: TranscriptSegment[] = [];
  let current: TranscriptSegment | null = null;
  for (const rawLine of source.split('\n')) {
    const line = rawLine.trim();
    if (!line) {
      current = null;
      continue;
    }
    let time: number | undefined;
    let rest = line;
    const tm = PLAIN_TS_RE.exec(line);
    if (tm) {
      const t = parsePlainTime(tm[1]);
      if (t !== undefined) {
        time = t;
        rest = tm[2].trim();
      }
    }
    const split = splitSpeaker(rest);
    const text = split.text.trim();
    if (!text) continue;

    const startsBlock =
      time !== undefined || Boolean(split.speaker) || STRUCTURED_LINE_RE.test(rest) || /^#{1,6}\s/.test(rest);

    if (startsBlock) {
      current = {
        ...(time !== undefined ? { start: time } : {}),
        ...(split.speaker ? { speaker: split.speaker } : {}),
        text,
      };
      segments.push(current);
    } else if (current && /^[\p{Ll}\p{N}]/u.test(text)) {
      // Продолжение реплики: строка начинается со строчной буквы/цифры.
      current.text = `${current.text} ${text}`.trim();
    } else {
      current = { text };
      segments.push(current);
    }
  }
  return segments;
}

/**
 * Разбирает транскрипт: plain text, SRT или WebVTT.
 * Формат определяется по заголовку WEBVTT и строкам таймкодов `-->`.
 */
export function parseTranscript(text: string): ParsedTranscript {
  const source = typeof text === 'string' ? text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') : '';
  if (!source.trim()) {
    return { format: 'plain', segments: [], speakers: [], text: '' };
  }
  const firstLine = (source.split('\n').find((l) => l.trim() !== '') ?? '').trim();
  const hasArrow = /^\s*(?:\d{1,3}:)?\d{1,3}:\d{2}[.,]\d{1,3}\s*-->\s*\S+/m.test(source);

  let format: TranscriptFormat;
  if (/^WEBVTT\b/.test(firstLine)) format = 'vtt';
  else if (hasArrow) format = 'srt';
  else format = 'plain';

  const segments = format === 'plain' ? parsePlainLines(source) : parseCueBlocks(source, format);
  const speakers = collectSpeakers(segments);
  return {
    format,
    segments,
    speakers,
    text: segments.map((s) => s.text).join('\n'),
  };
}

/* ------------------------------------------------------------------ */
/* Участники                                                           */
/* ------------------------------------------------------------------ */

const PARTICIPANTS_RE =
  /^(?:участники|присутствовали|состав(?:\s+участников)?|participants|attendees|present)\s*[:\-—]\s*(.+)$/i;

function cleanParticipantName(raw: string): string {
  let s = raw.trim().replace(/^(?:[-*•]\s+|\d+[.)]\s+)/, '');
  s = s.replace(/^[«"']+|[»"']+$/g, '').trim();
  // Убираем роль в скобках: «Анна (модератор)» → «Анна».
  s = s.replace(/\s*\([^)]*\)\s*$/, '').trim();
  s = s.replace(/[.;:,]+$/, '').trim();
  if (!s || s.length > 60) return '';
  if (!/\p{L}/u.test(s)) return '';
  if (/^(?:все|all|команда|team|никто|none)$/i.test(s)) return '';
  if (isNonSpeakerLabel(s)) return '';
  return s.replace(/\s+/g, ' ');
}

function splitPeopleList(value: string): string[] {
  const out: string[] = [];
  for (const part of value.split(/\s*[,;]\s*/)) {
    for (const piece of part.split(/\s+(?:и|and)\s+/i)) {
      if (piece.trim()) out.push(piece);
    }
  }
  return out;
}

/** Участники: говорящие из сегментов + список «Участники: …» из текста. */
export function extractParticipants(parsed: ParsedTranscript): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string) => {
    const name = cleanParticipantName(raw);
    if (!name) return;
    const key = nameKey(name);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(name);
  };
  for (const s of parsed.speakers) add(s);
  for (const line of allLines(parsed)) {
    const m = PARTICIPANTS_RE.exec(stripListMarker(line));
    if (!m) continue;
    for (const part of splitPeopleList(m[1])) add(part);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Темы                                                                */
/* ------------------------------------------------------------------ */

const HEADING_RE = /^#{1,6}\s+(.+?)\s*#*\s*$/;
const TOPIC_LABEL_RE =
  /^(?:тема(?:\s+\d+)?|вопрос(?:\s+\d+)?|пункт(?:\s+повестки)?(?:\s+\d+)?|повестка(?:\s+дня)?|обсуждали|обсудили|рассмотрели|topic(?:\s+\d+)?|agenda|discussed|we discussed)\s*[:\-—]\s*(.+)$/i;
const TOPIC_NUMBERED_RE = /^(?:тема|вопрос|topic)\s+\d+\s*[.)]\s*(.+)$/i;
const TOPIC_PLAIN_RE = /^(?:обсуждали|обсудили|рассмотрели|we discussed|discussed)\s+(.+)$/i;

function cleanTopic(raw: string): string {
  let s = raw.trim().replace(/^[«"']+|[»"']+$/g, '');
  s = s.replace(/^(?:[-*•]\s+|\d+[.)]\s+)/, '').trim();
  s = s.replace(/[.;,]+$/, '').trim();
  s = s.replace(/\s+/g, ' ');
  if (s.length < 2) return '';
  return s.slice(0, 160).trim();
}

/** Темы: markdown-заголовки и строки-маркеры «Тема:», «Вопрос:», «Topic:» и т.п. */
export function extractTopics(parsed: ParsedTranscript): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string) => {
    const topic = cleanTopic(raw);
    if (!topic) return;
    const key = nameKey(topic);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(topic);
  };
  for (const rawLine of allLines(parsed)) {
    const line = stripListMarker(rawLine);
    if (!line) continue;
    const heading = HEADING_RE.exec(line);
    if (heading) {
      add(heading[1]);
      continue;
    }
    const m = TOPIC_LABEL_RE.exec(line) ?? TOPIC_NUMBERED_RE.exec(line) ?? TOPIC_PLAIN_RE.exec(line);
    if (m) add(m[1]);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Решения                                                             */
/* ------------------------------------------------------------------ */

const DECISION_LABEL_RE =
  /^(?:(?:мы\s+)?(?:решили|договорились|постановили|приняли решение)|решение|принято(?:\s+решение)?|итог(?:и)?|вывод|decision|we decided|we agreed|decided|agreed|resolved)\s*[:\-—]\s*(.+)$/i;
const DECISION_VERB_RE =
  /^(?:(?:мы\s+)?(?:решили|договорились|постановили|приняли решение)|принято|we decided|we agreed|decided|agreed)(?:,?\s+(?:что|to|that)\s+|\s+)(.+)$/i;

function cleanSentenceText(raw: string): string {
  return raw
    .trim()
    .replace(/^[«"']+|[»"']+$/g, '')
    .replace(/[.;,]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Решения: маркеры «Решили:», «Решение:», «Договорились, что…», «Decision:», «We agreed…». */
export function extractDecisions(parsed: ParsedTranscript): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string) => {
    const text = cleanSentenceText(raw);
    if (text.length < 2) return;
    const key = nameKey(text);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(text);
  };
  for (const rawLine of allLines(parsed)) {
    const line = stripListMarker(rawLine);
    if (!line) continue;
    for (const sentence of splitSentences(line)) {
      const s = stripListMarker(sentence);
      if (!s) continue;
      const m = DECISION_LABEL_RE.exec(s) ?? DECISION_VERB_RE.exec(s);
      if (m) add(m[1]);
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Задачи                                                              */
/* ------------------------------------------------------------------ */

const ACTION_LABEL_RE =
  /^(?:задача(?:\s+\d+)?|action item(?:\s+\d+)?|action|todo|to-do|to do|сделать|нужно сделать|необходимо сделать)\s*[:\-—]\s*(.+)$/i;

const ACTION_NEED_RE =
  /^(?:нужно|надо|необходимо|следует|требуется)\s+(?:сделать\s+|подготовить|отправить|проверить|написать|позвонить|собрать|обсудить|согласовать|назначить|заказать|исправить|обновить|добавить|удалить|уточнить|подтвердить|забронировать|оплатить|выгрузить|загрузить|сформировать|составить|провести|организовать|запросить|передать|напомнить|связаться)(?![\p{L}\p{N}])(.*)$/iu;

const ACTION_NEED_EN_RE = /^(?:need to|we need to|must|should|please)\s+(.+)$/i;

const ACTION_ASSIGNED_RE = /^поручено\s*[:\-—]?\s*([\p{L}][\p{L}-]+)\s*(?:[:\-—]\s*|\s+)(.+)$/iu;

const ACTION_NAME_VERB_RE =
  /^([\p{L}][\p{L}.'\-]+(?:\s+[\p{L}][\p{L}.'\-]+)?)\s+(сделает|подготовит|отправит|проверит|напишет|позвонит|соберёт|соберет|договорится|займётся|займется|согласует|обновит|исправит|создаст|назначит|вышлет|пришлёт|пришлет|проведёт|проведет)(?![\p{L}\p{N}])(.*)$/iu;

const ACTION_NAME_EN_RE = /^([\p{L}][\p{L}.'\-]+(?:\s+[\p{L}][\p{L}.'\-]+)?)\s+will\s+(.+)$/iu;

const ACTION_NAME_IMPERATIVE_RE = /^([\p{L}][\p{L}.'\-]+(?:\s+[\p{L}][\p{L}.'\-]+)?)\s*,\s*(сделай|подготовь|отправь|проверь|напиши|позвони|собери|обсуди|согласуй|исправь|обнови|уточни|подтверди)(?![\p{L}\p{N}])(.*)$/iu;

const AT_ASSIGNEE_RE = /(^|\s)@([\p{L}][\p{L}\p{N}_.-]{1,39})/u;
const ROLE_ASSIGNEE_RE =
  /(?:[,(]\s*(?:ответственн(?:ый|ая|ые)?|исполнитель|assignee|owner)\s*[:\-—]?\s*([\p{L}][\p{L} .'\-]{0,40}?)\s*[,)]|\s[—–-]\s*(?:ответственн(?:ый|ая)?|assignee|owner)\s*[:\-—]\s*([\p{L}][\p{L} .'\-]{0,40}?)(?=$|[.,;]))/iu;

const DUE_ISO_RE = /\b(20\d{2}-\d{2}-\d{2})\b/;
const DUE_PREP_RE =
  /(?<![\p{L}\p{N}])(до|к|не позднее|by|before|due|on)\s+(\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?|monday|tuesday|wednesday|thursday|friday|saturday|sunday|[\p{L}]+)(?![\p{L}\p{N}])/iu;

function extractDue(text: string): { due?: string; rest: string } {
  const prep = DUE_PREP_RE.exec(text);
  if (prep) {
    const due = `${prep[1]} ${prep[2]}`;
    const rest = (text.slice(0, prep.index) + ' ' + text.slice(prep.index + prep[0].length))
      .replace(/\s+/g, ' ')
      .trim();
    return { due, rest };
  }
  const iso = DUE_ISO_RE.exec(text);
  if (iso) {
    const rest = (text.slice(0, iso.index) + ' ' + text.slice(iso.index + iso[0].length))
      .replace(/\s+/g, ' ')
      .trim();
    return { due: iso[1], rest };
  }
  return { rest: text };
}

function extractAssignee(text: string, knownNames: readonly string[]): { assignee?: string; rest: string } {
  let assignee: string | undefined;
  let rest = text;

  const at = AT_ASSIGNEE_RE.exec(rest);
  if (at) {
    assignee = at[2];
    rest = (rest.slice(0, at.index) + ' ' + rest.slice(at.index + at[0].length)).replace(/\s+/g, ' ').trim();
  }

  const role = ROLE_ASSIGNEE_RE.exec(rest);
  if (role) {
    const name = normalizeName(role[1] ?? role[2] ?? '');
    if (name && !assignee) assignee = name;
    rest = (rest.slice(0, role.index) + ' ' + rest.slice(role.index + role[0].length))
      .replace(/\s+/g, ' ')
      .trim();
  }

  if (!assignee && knownNames.length) {
    const lowerRest = rest.toLowerCase();
    const sorted = [...knownNames].sort((a, b) => b.length - a.length);
    for (const name of sorted) {
      const next = lowerRest.charAt(name.length);
      if (
        lowerRest.startsWith(name.toLowerCase()) &&
        (next === ' ' || next === ',' || next === ':' || next === '—' || next === '-')
      ) {
        const tail = rest
          .slice(name.length)
          .replace(/^\s*[,:—–-]\s*/, '')
          .replace(/^will\s+/i, '')
          .trim();
        if (tail) {
          assignee = name;
          rest = tail;
        }
        break;
      }
    }
  }

  return { ...(assignee ? { assignee: normalizeName(assignee) } : {}), rest };
}

function cleanActionText(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/^[,;:—–\-\s]+/, '')
    .replace(/[,;:—–\-\s]+$/, '')
    .replace(/\s+(?:и|and)\s*$/i, '')
    .trim();
}

function makeAction(
  rawText: string,
  knownNames: readonly string[],
  presetAssignee?: string,
): ActionItem | null {
  let text = rawText.trim();
  if (!text) return null;

  let assignee = presetAssignee ? normalizeName(presetAssignee) : undefined;

  // «Имя will …» / «Имя сделает …» в начале фразы — исполнитель даже без списка участников.
  if (!assignee) {
    const en = ACTION_NAME_EN_RE.exec(text);
    if (en) {
      assignee = normalizeName(en[1]);
      text = en[2];
    } else {
      const ru = ACTION_NAME_VERB_RE.exec(text);
      if (ru) {
        assignee = normalizeName(ru[1]);
        text = `${ru[2]}${ru[3]}`;
      }
    }
  }

  if (!assignee) {
    const found = extractAssignee(text, knownNames);
    assignee = found.assignee;
    text = found.rest;
  } else {
    // Имя уже известно — убираем возможный префикс «Имя,» и @упоминание из текста.
    const found = extractAssignee(text, [assignee]);
    text = found.rest;
  }

  const dueResult = extractDue(text);
  text = cleanActionText(dueResult.rest);

  if (!text || !/\p{L}/u.test(text)) return null;
  return {
    text,
    ...(assignee ? { assignee } : {}),
    ...(dueResult.due ? { due: dueResult.due } : {}),
  };
}

/** Задачи: явные маркеры, «нужно/надо + действие», «Имя сделает…», «Name will…». */
export function extractActionItems(parsed: ParsedTranscript): ActionItem[] {
  const participants = extractParticipants(parsed);
  const knownNames = [...new Set([...participants, ...parsed.speakers])];

  const out: ActionItem[] = [];
  const seen = new Set<string>();
  const add = (item: ActionItem | null) => {
    if (!item) return;
    const key = `${nameKey(item.text)}|${item.assignee ? nameKey(item.assignee) : ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(item);
  };

  for (const rawLine of allLines(parsed)) {
    const line = stripListMarker(rawLine);
    if (!line) continue;
    for (const rawSentence of splitSentences(line)) {
      const sentence = stripListMarker(rawSentence);
      if (!sentence) continue;

      const label = ACTION_LABEL_RE.exec(sentence);
      if (label) {
        add(makeAction(label[1], knownNames));
        continue;
      }

      const assigned = ACTION_ASSIGNED_RE.exec(sentence);
      if (assigned) {
        const item = makeAction(assigned[2], knownNames, assigned[1]);
        if (item) add(item);
        continue;
      }

      const need = ACTION_NEED_RE.exec(sentence);
      if (need) {
        // Оставляем глагол действия и остаток: «Нужно подготовить отчёт» → «подготовить отчёт».
        const verb = sentence.replace(
          /^(?:нужно|надо|необходимо|следует|требуется)\s+(?:сделать\s+)?/i,
          '',
        );
        add(makeAction(verb || need[1], knownNames));
        continue;
      }

      const needEn = ACTION_NEED_EN_RE.exec(sentence);
      if (needEn) {
        add(makeAction(needEn[1], knownNames));
        continue;
      }

      const imperative = ACTION_NAME_IMPERATIVE_RE.exec(sentence);
      if (imperative) {
        add(makeAction(`${imperative[2]}${imperative[3]}`, knownNames, imperative[1]));
        continue;
      }

      const nameVerb = ACTION_NAME_VERB_RE.exec(sentence);
      if (nameVerb) {
        const verb = `${nameVerb[2]}${nameVerb[3]}`;
        add(makeAction(verb, knownNames, nameVerb[1]));
        continue;
      }

      const nameEn = ACTION_NAME_EN_RE.exec(sentence);
      if (nameEn) {
        add(makeAction(nameEn[2], knownNames, nameEn[1]));
        continue;
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Сборка заметок и markdown                                           */
/* ------------------------------------------------------------------ */

const DATE_LINE_RE = /^(?:дата(?:\s+встречи)?|date)\s*[:\-—]\s*(.+)$/i;

function normalizeMeetingDate(raw: string): string | undefined {
  const value = raw.trim();
  if (!value) return undefined;
  const iso = /\b(\d{4}-\d{2}-\d{2})\b/.exec(value);
  if (iso) return iso[1];
  const ru = /\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/.exec(value);
  if (ru) {
    const d = ru[1].padStart(2, '0');
    const m = ru[2].padStart(2, '0');
    return `${ru[3]}-${m}-${d}`;
  }
  return undefined;
}

function extractTitleFromTranscript(parsed: ParsedTranscript): string | undefined {
  for (const line of allLines(parsed)) {
    const m = HEADING_RE.exec(line);
    if (m) {
      const t = cleanTopic(m[1]);
      if (t) return t;
    }
  }
  return undefined;
}

function extractDateFromTranscript(parsed: ParsedTranscript): string | undefined {
  for (const rawLine of allLines(parsed)) {
    const m = DATE_LINE_RE.exec(stripListMarker(rawLine));
    if (!m) continue;
    const d = normalizeMeetingDate(m[1]);
    if (d) return d;
  }
  return undefined;
}

/** Собирает заметки встречи из текста транскрипта или уже разобранного транскрипта. */
export function buildMeetingNotes(
  input: string | ParsedTranscript,
  opts: MeetingNotesOptions = {},
): MeetingNotes {
  const parsed = typeof input === 'string' ? parseTranscript(input) : input;
  const title = (opts.title ?? '').trim() || extractTitleFromTranscript(parsed);
  const date = (opts.date ?? '').trim() || extractDateFromTranscript(parsed);

  return {
    ...(title ? { title } : {}),
    ...(date ? { date } : {}),
    participants: extractParticipants(parsed),
    topics: extractTopics(parsed),
    decisions: extractDecisions(parsed),
    actionItems: extractActionItems(parsed),
  };
}

function yamlString(value: string): string {
  return JSON.stringify(value);
}

function oneLine(value: string): string {
  return value.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
}

const EMPTY_SECTION = tr("_данных нет_");

/**
 * Markdown-страница встречи: frontmatter (title, date, tags, participants)
 * и разделы «Участники», «Темы», «Решения», «Задачи» с чек-листом.
 */
export function toMeetingPageMarkdown(notes: MeetingNotes): string {
  const title = oneLine(notes.title || tr("Заметки встречи"));
  const date = oneLine(notes.date || '');
  const participants = (notes.participants ?? []).map(oneLine).filter(Boolean);
  const topics = (notes.topics ?? []).map(oneLine).filter(Boolean);
  const decisions = (notes.decisions ?? []).map(oneLine).filter(Boolean);
  const actionItems = notes.actionItems ?? [];

  const lines: string[] = [
    '---',
    `title: ${yamlString(title)}`,
    `date: ${yamlString(date)}`,
    tr("tags: [\"встреча\", \"конспект\"]"),
    `participants: [${participants.map(yamlString).join(', ')}]`,
    'source: "meeting-notes"',
    '---',
    '',
    `# ${title}`,
    '',
  ];

  if (date) {
    lines.push(tr("**Дата:** {0}", date), '');
  }

  lines.push(tr("## Участники"), '');
  if (participants.length) for (const p of participants) lines.push(`- ${p}`);
  else lines.push(EMPTY_SECTION);
  lines.push('');

  lines.push(tr("## Темы"), '');
  if (topics.length) for (const t of topics) lines.push(`- ${t}`);
  else lines.push(EMPTY_SECTION);
  lines.push('');

  lines.push(tr("## Решения"), '');
  if (decisions.length) for (const d of decisions) lines.push(`- ${d}`);
  else lines.push(EMPTY_SECTION);
  lines.push('');

  lines.push(tr("## Задачи"), '');
  if (actionItems.length) {
    for (const item of actionItems) {
      const text = oneLine(item.text);
      if (!text) continue;
      const parts = [text];
      if (item.assignee) parts.push(`@${oneLine(item.assignee)}`);
      if (item.due) parts.push(oneLine(item.due));
      lines.push(`- [ ] ${parts.join(' — ')}`);
    }
  } else {
    lines.push(EMPTY_SECTION);
  }
  lines.push('');

  return lines.join('\n');
}
