import type { CalendarEvent } from '@shared/types'

export type CalendarView = 'day' | 'week' | 'month' | 'year' | 'agenda'

export const WEEKDAYS_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
export const WEEKDAYS_LONG = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье']
export const MONTHS_NOM = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь'
]
export const MONTHS_GEN = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря'
]

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

export function addDays(date: Date, amount: number): Date {
  const next = new Date(date)
  next.setDate(next.getDate() + amount)
  return next
}

export function startOfWeek(date: Date): Date {
  const day = startOfDay(date)
  const offset = (day.getDay() + 6) % 7
  return addDays(day, -offset)
}

export function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

export function dateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

export function toDateTimeInput(date: Date): string {
  return `${dateKey(date)}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

export function parseDateTimeInput(value: string): Date {
  const [datePart, timePart = '00:00'] = value.split('T')
  const [year, month, day] = datePart.split('-').map(Number)
  const [hours, minutes] = timePart.split(':').map(Number)
  return new Date(year, month - 1, day, hours || 0, minutes || 0)
}

export function parseDateInput(value: string): Date {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day)
}

export function eventStart(date: CalendarEvent): Date {
  if (date.allDay) return parseDateInput(date.start.slice(0, 10))
  const parsed = new Date(date.start)
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed
}

export function eventEnd(event: CalendarEvent): Date {
  const start = eventStart(event)
  if (event.allDay) {
    const end = parseDateInput(event.end.slice(0, 10))
    return end > start ? end : addDays(start, 1)
  }
  const parsed = new Date(event.end)
  if (Number.isNaN(parsed.getTime()) || parsed <= start) {
    return new Date(start.getTime() + 60 * 60 * 1000)
  }
  return parsed
}

export function eventOccursOnDay(event: CalendarEvent, day: Date): boolean {
  const dayStart = startOfDay(day)
  if (event.allDay) {
    const key = dateKey(day)
    const startKey = event.start.slice(0, 10)
    const endKey = (event.end || '').slice(0, 10)
    const exclusiveEnd = endKey > startKey ? endKey : dateKey(addDays(parseDateInput(startKey), 1))
    return key >= startKey && key < exclusiveEnd
  }
  const start = eventStart(event).getTime()
  const end = eventEnd(event).getTime()
  const from = dayStart.getTime()
  const to = addDays(dayStart, 1).getTime()
  return start < to && end > from
}

export function formatTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

export function formatTimeRange(event: CalendarEvent): string {
  if (event.allDay) return 'весь день'
  const start = formatTime(event.start)
  const end = formatTime(event.end)
  return start === end ? start : `${start}–${end}`
}

export function formatMonthTitle(date: Date): string {
  return `${MONTHS_NOM[date.getMonth()]} ${date.getFullYear()}`
}

export function formatDayTitle(date: Date): string {
  const weekday = WEEKDAYS_LONG[(date.getDay() + 6) % 7]
  return `${date.getDate()} ${MONTHS_GEN[date.getMonth()]} ${date.getFullYear()}, ${weekday}`
}

export function formatWeekTitle(weekStart: Date): string {
  const end = addDays(weekStart, 6)
  if (weekStart.getFullYear() !== end.getFullYear()) {
    return `${weekStart.getDate()} ${MONTHS_GEN[weekStart.getMonth()]} ${weekStart.getFullYear()} – ${end.getDate()} ${MONTHS_GEN[end.getMonth()]} ${end.getFullYear()}`
  }
  if (weekStart.getMonth() !== end.getMonth()) {
    return `${weekStart.getDate()} ${MONTHS_GEN[weekStart.getMonth()]} – ${end.getDate()} ${MONTHS_GEN[end.getMonth()]} ${end.getFullYear()}`
  }
  return `${weekStart.getDate()} – ${end.getDate()} ${MONTHS_GEN[end.getMonth()]} ${end.getFullYear()}`
}

export function formatYearTitle(date: Date): string {
  return String(date.getFullYear())
}

export function getRange(view: CalendarView, cursor: Date): { start: Date; end: Date } {
  if (view === 'day') {
    const start = startOfDay(cursor)
    return { start, end: addDays(start, 1) }
  }
  if (view === 'week') {
    const start = startOfWeek(cursor)
    return { start, end: addDays(start, 7) }
  }
  if (view === 'agenda') {
    const start = startOfDay(cursor)
    return { start, end: addDays(start, 30) }
  }
  if (view === 'year') {
    const year = cursor.getFullYear()
    return { start: new Date(year, 0, 1), end: new Date(year + 1, 0, 1) }
  }
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1)
  const start = startOfWeek(first)
  return { start, end: addDays(start, 42) }
}

export function formatAgendaRange(start: Date): string {
  const from = startOfDay(start)
  const to = addDays(from, 29)
  if (from.getFullYear() !== to.getFullYear()) {
    return `${from.getDate()} ${MONTHS_GEN[from.getMonth()]} ${from.getFullYear()} – ${to.getDate()} ${MONTHS_GEN[to.getMonth()]} ${to.getFullYear()}`
  }
  if (from.getMonth() !== to.getMonth()) {
    return `${from.getDate()} ${MONTHS_GEN[from.getMonth()]} – ${to.getDate()} ${MONTHS_GEN[to.getMonth()]} ${to.getFullYear()}`
  }
  return `${from.getDate()} – ${to.getDate()} ${MONTHS_GEN[to.getMonth()]} ${to.getFullYear()}`
}

export function formatEventWhen(event: CalendarEvent): string {
  if (event.allDay) {
    const start = parseDateInput(event.start.slice(0, 10))
    const endExclusive = parseDateInput((event.end || event.start).slice(0, 10))
    const rawEnd = addDays(endExclusive, -1)
    const end = rawEnd >= start ? rawEnd : start
    if (sameDay(start, end)) {
      return `${start.getDate()} ${MONTHS_GEN[start.getMonth()]} ${start.getFullYear()}`
    }
    if (start.getFullYear() === end.getFullYear() && start.getMonth() === end.getMonth()) {
      return `${start.getDate()} – ${end.getDate()} ${MONTHS_GEN[end.getMonth()]} ${end.getFullYear()}`
    }
    return `${start.getDate()} ${MONTHS_GEN[start.getMonth()]} ${start.getFullYear()} – ${end.getDate()} ${MONTHS_GEN[end.getMonth()]} ${end.getFullYear()}`
  }
  const start = eventStart(event)
  const end = eventEnd(event)
  const year = start.getFullYear() !== new Date().getFullYear() ? ` ${start.getFullYear()}` : ''
  const dayLabel = `${start.getDate()} ${MONTHS_GEN[start.getMonth()]}${year}`
  if (sameDay(start, end)) return `${dayLabel}, ${formatTimeRange(event)}`
  return `${dayLabel} – ${end.getDate()} ${MONTHS_GEN[end.getMonth()]}, ${formatTimeRange(event)}`
}

export function matchesQuery(event: CalendarEvent, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return [event.summary, event.description, event.location]
    .join(' ')
    .toLowerCase()
    .includes(needle)
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function formatNotificationTime(timestamp: number): string {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return ''
  const time = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
  const now = new Date()
  if (sameDay(date, now)) return `сегодня, ${time}`
  if (sameDay(date, addDays(now, -1))) return `вчера, ${time}`
  return `${date.getDate()} ${MONTHS_GEN[date.getMonth()]}, ${time}`
}
