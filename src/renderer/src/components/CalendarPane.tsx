import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode
} from 'react'
import type { CalendarEvent, CalendarInfo, EventPayload, GoogleStatus } from '@shared/types'
import {
  addDays,
  dateKey,
  errorMessage,
  eventOccursOnDay,
  formatAgendaRange,
  formatDayTitle,
  formatEventWhen,
  formatMonthTitle,
  formatTime,
  formatTimeRange,
  formatWeekTitle,
  formatYearTitle,
  getRange,
  matchesQuery,
  MONTHS_GEN,
  MONTHS_NOM,
  pad2,
  sameDay,
  startOfDay,
  startOfWeek,
  WEEKDAYS_LONG,
  WEEKDAYS_SHORT,
  type CalendarView
} from '../lib/format'
import { EventModal, type EventModalInitial } from './EventModal'
import { Icon } from './Icon'

interface CalendarPaneProps {
  hidden?: boolean
  status: GoogleStatus | null
  connecting: boolean
  onOpenSettings: () => void
  onConnect: () => void
  onNotify: (message: string) => void
}

type ModalState =
  | { kind: 'create'; calendarId: string; day: Date; hour: number | null; minute: number }
  | { kind: 'edit'; event: CalendarEvent }

const HOURS = Array.from({ length: 24 }, (_, i) => i)
const HOUR_PX = 52
// Минимальная ширина колонки события при наложении: если не помещается —
// события складываются «стопкой» с горизонтальным сдвигом, чтобы текст читался.
const MIN_OVERLAP_COL = 86

const VIEW_LABELS: Array<{ id: CalendarView; label: string }> = [
  { id: 'day', label: 'День' },
  { id: 'week', label: 'Неделя' },
  { id: 'month', label: 'Месяц' },
  { id: 'year', label: 'Год' },
  { id: 'agenda', label: 'Список' }
]

interface DayEventItem {
  ev: CalendarEvent
  startMin: number
  endMin: number
}

interface DayCluster {
  startMin: number
  endMin: number
  items: DayEventItem[]
}

// Полная подсказка для любого блока события: название, время, место и начало описания.
function eventTooltip(ev: CalendarEvent): string {
  const parts = [ev.summary || 'Без названия', ev.allDay ? 'весь день' : formatTimeRange(ev)]
  if (ev.location) parts.push(ev.location)
  const description = (ev.description || '').replace(/\s+/g, ' ').trim()
  if (description) {
    parts.push(description.length > 160 ? `${description.slice(0, 157)}…` : description)
  }
  return parts.join(' · ')
}

function layoutDay(events: CalendarEvent[], day: Date): DayCluster[] {
  const dayStart = startOfDay(day)
  const dayEnd = addDays(dayStart, 1)
  const items: DayEventItem[] = events
    .filter((ev) => !ev.allDay && eventOccursOnDay(ev, day))
    .map((ev) => {
      const rawStart = new Date(ev.start).getTime()
      const rawEnd = new Date(ev.end).getTime()
      const startMs = Math.max(Number.isNaN(rawStart) ? dayStart.getTime() : rawStart, dayStart.getTime())
      let endMs = Number.isNaN(rawEnd) ? startMs + 3600000 : rawEnd
      if (endMs <= startMs) endMs = startMs + 3600000
      endMs = Math.min(endMs, dayEnd.getTime())
      const startMin = (startMs - dayStart.getTime()) / 60000
      const endMin = Math.max(startMin + 20, (endMs - dayStart.getTime()) / 60000)
      return { ev, startMin, endMin }
    })
    .sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin)

  // Группы пересекающихся событий: внутри группы либо колонки (если хватает
  // ширины), либо компактная стопка на всю ширину дня (если не хватает).
  const clusters: DayCluster[] = []
  for (const item of items) {
    const last = clusters[clusters.length - 1]
    if (last && item.startMin < last.endMin) {
      last.items.push(item)
      last.endMin = Math.max(last.endMin, item.endMin)
    } else {
      clusters.push({ startMin: item.startMin, endMin: item.endMin, items: [item] })
    }
  }
  return clusters
}

function MiniCalendar({
  month,
  selected,
  onPick,
  onMonthChange
}: {
  month: Date
  selected: Date
  onPick: (day: Date) => void
  onMonthChange: (next: Date) => void
}): ReactNode {
  const start = startOfWeek(new Date(month.getFullYear(), month.getMonth(), 1))
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i))
  const today = new Date()

  return (
    <div className="mini-cal">
      <div className="mini-head">
        <button
          type="button"
          className="mini-nav"
          onClick={() => onMonthChange(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
          aria-label="Предыдущий месяц"
        >
          <Icon name="chevron-left" size={14} />
        </button>
        <span className="mini-title">
          {MONTHS_NOM[month.getMonth()]} {month.getFullYear()}
        </span>
        <button
          type="button"
          className="mini-nav"
          onClick={() => onMonthChange(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
          aria-label="Следующий месяц"
        >
          <Icon name="chevron-right" size={14} />
        </button>
      </div>
      <div className="mini-grid mini-weekdays">
        {WEEKDAYS_SHORT.map((weekday) => (
          <span className="mini-weekday" key={weekday}>
            {weekday}
          </span>
        ))}
      </div>
      <div className="mini-grid">
        {days.map((day) => {
          const classes = [
            'mini-day',
            day.getMonth() === month.getMonth() ? '' : 'is-out',
            sameDay(day, selected) ? 'is-selected' : '',
            sameDay(day, today) ? 'is-today' : ''
          ]
            .filter(Boolean)
            .join(' ')
          return (
            <button type="button" key={dateKey(day)} className={classes} onClick={() => onPick(day)}>
              {day.getDate()}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function CalendarList({
  calendars,
  hidden,
  onToggle
}: {
  calendars: CalendarInfo[]
  hidden: Set<string>
  onToggle: (id: string) => void
}): ReactNode {
  return (
    <div className="cal-list">
      <div className="cal-side-caption">Мои календари</div>
      {calendars.length === 0 ? (
        <p className="cal-list-empty">Календари не найдены.</p>
      ) : (
        calendars.map((calendar) => {
          const off = hidden.has(calendar.id)
          return (
            <button
              type="button"
              key={calendar.id}
              className={`cal-list-item ${off ? 'is-off' : ''}`}
              onClick={() => onToggle(calendar.id)}
              aria-pressed={!off}
              title={off ? 'Показать календарь' : 'Скрыть календарь'}
            >
              <span
                className="cal-check"
                style={{
                  borderColor: calendar.color,
                  background: off ? 'transparent' : calendar.color
                }}
              >
                {!off && <Icon name="check" size={11} />}
              </span>
              <span className="cal-list-name">{calendar.summary}</span>
            </button>
          )
        })
      )}
    </div>
  )
}

function MonthGrid({
  cursor,
  selected,
  events,
  onSelectDay,
  onCreate,
  onOpen
}: {
  cursor: Date
  selected: Date
  events: CalendarEvent[]
  onSelectDay: (day: Date) => void
  onCreate: (day: Date) => void
  onOpen: (event: CalendarEvent) => void
}): ReactNode {
  const gridStart = startOfWeek(new Date(cursor.getFullYear(), cursor.getMonth(), 1))
  const today = new Date()
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i))

  return (
    <div className="month view-fade">
      <div className="month-head">
        {WEEKDAYS_SHORT.map((weekday) => (
          <div className="month-weekday" key={weekday}>
            {weekday}
          </div>
        ))}
      </div>
      <div className="month-grid">
        {days.map((day) => {
          const dayEvents = events
            .filter((ev) => eventOccursOnDay(ev, day))
            .sort(
              (a, b) =>
                Number(b.allDay) - Number(a.allDay) || Date.parse(a.start) - Date.parse(b.start)
            )
          const inMonth = day.getMonth() === cursor.getMonth()
          const classes = [
            'month-cell',
            inMonth ? '' : 'is-out',
            sameDay(day, today) ? 'is-today' : '',
            sameDay(day, selected) ? 'is-selected' : ''
          ]
            .filter(Boolean)
            .join(' ')
          return (
            <div
              key={dateKey(day)}
              className={classes}
              onClick={() => onSelectDay(day)}
              onDoubleClick={(event) => {
                if ((event.target as HTMLElement).closest('.event-chip, .cell-add')) return
                onCreate(day)
              }}
            >
              <div className="month-cell-head">
                <span className="month-daynum">{day.getDate()}</span>
                <button
                  type="button"
                  className="cell-add"
                  title="Создать событие"
                  aria-label={`Создать событие ${dateKey(day)}`}
                  onClick={(event) => {
                    event.stopPropagation()
                    onCreate(day)
                  }}
                >
                  <Icon name="plus" size={13} />
                </button>
              </div>
              <div className="month-events">
                {dayEvents.slice(0, 2).map((ev) => (
                  <button
                    type="button"
                    key={`${ev.calendarId}:${ev.id}`}
                    className={`event-chip ${ev.allDay ? 'is-allday' : ''}`}
                    style={{ '--ev-color': ev.color } as CSSProperties}
                    onClick={(clickEvent) => {
                      clickEvent.stopPropagation()
                      onOpen(ev)
                    }}
                    title={eventTooltip(ev)}
                  >
                    {!ev.allDay && <span className="event-chip-time">{formatTime(ev.start)}</span>}
                    <span className="event-chip-title">{ev.summary}</span>
                  </button>
                ))}
                {dayEvents.length > 2 && (
                  <span className="month-more">ещё {dayEvents.length - 2}</span>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function TimeGrid({
  days,
  events,
  now,
  selected,
  onCreate,
  onOpen,
  onOpenDay
}: {
  days: Date[]
  events: CalendarEvent[]
  now: Date
  selected: Date
  onCreate: (day: Date, hour: number | null, minute?: number) => void
  onOpen: (event: CalendarEvent) => void
  onOpenDay?: (day: Date) => void
}): ReactNode {
  const scrollRef = useRef<HTMLDivElement>(null)
  const colsRef = useRef<HTMLDivElement>(null)
  const [colsWidth, setColsWidth] = useState(0)
  const firstDayKey = dateKey(days[0])

  useEffect(() => {
    const element = colsRef.current
    if (!element) return
    const update = (): void => setColsWidth(element.getBoundingClientRect().width)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const element = scrollRef.current
    if (!element) return
    const reference = new Date()
    const hasToday = days.some((day) => sameDay(day, reference))
    const targetHour = hasToday
      ? reference.getHours() < 7
        ? 8
        : Math.max(0, reference.getHours() - 2)
      : 8
    element.scrollTop = Math.max(0, targetHour * HOUR_PX - 8)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstDayKey])

  return (
    <div className="timegrid view-fade">
      <div className="timegrid-head">
        <div className="tg-gutter" />
        {days.map((day) => (
          <button
            type="button"
            key={dateKey(day)}
            className={`tg-dayhead ${sameDay(day, now) ? 'is-today' : ''} ${sameDay(day, selected) ? 'is-selected' : ''}`}
            onClick={() => onOpenDay?.(day)}
            disabled={!onOpenDay}
            title={onOpenDay ? 'Открыть день' : undefined}
          >
            <span className="tg-weekday">{WEEKDAYS_SHORT[(day.getDay() + 6) % 7]}</span>
            <span className="tg-daynum">{day.getDate()}</span>
          </button>
        ))}
      </div>
      <div className="tg-allday">
        <div className="tg-gutter tg-allday-label">весь день</div>
        {days.map((day) => (
          <div
            key={dateKey(day)}
            className="tg-allday-cell"
            onClick={() => onCreate(day, null, 0)}
            title="Создать событие на весь день"
          >
            {events
              .filter((ev) => ev.allDay && eventOccursOnDay(ev, day))
              .sort((a, b) => a.start.localeCompare(b.start))
              .map((ev) => (
                <button
                  type="button"
                  key={`${ev.calendarId}:${ev.id}`}
                  className="event-chip is-allday"
                  style={{ '--ev-color': ev.color } as CSSProperties}
                  onClick={(clickEvent) => {
                    clickEvent.stopPropagation()
                    onOpen(ev)
                  }}
                  title={eventTooltip(ev)}
                >
                  <span className="event-chip-title">{ev.summary}</span>
                </button>
              ))}
          </div>
        ))}
      </div>
      <div className="tg-scroll" ref={scrollRef}>
        <div className="tg-body">
          <div className="tg-times">
            {HOURS.map((hour) => (
              <div className="tg-time" key={hour}>
                {`${String(hour).padStart(2, '0')}:00`}
              </div>
            ))}
          </div>
          <div className="tg-cols" ref={colsRef}>
            {days.map((day) => {
              const isToday = sameDay(day, now)
              const isWeekend = day.getDay() === 0 || day.getDay() === 6
              const nowTop = ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR_PX
              return (
                <div className={`tg-col ${isWeekend ? 'is-weekend' : ''}`} key={dateKey(day)}>
                  {HOURS.map((hour) => (
                    <div
                      key={hour}
                      className="tg-slot"
                      onClick={(clickEvent) => {
                        const rect = clickEvent.currentTarget.getBoundingClientRect()
                        const y = clickEvent.clientY - rect.top
                        const minutes = Math.max(
                          0,
                          Math.min(45, Math.round(((y / rect.height) * 60) / 15) * 15)
                        )
                        onCreate(day, hour, minutes)
                      }}
                    />
                  ))}
                  {layoutDay(events, day).map((cluster) => {
                    const dayWidth = days.length ? colsWidth / days.length : 0
                    const sideBySide =
                      cluster.items.length === 1 ||
                      (dayWidth > 0 && dayWidth / cluster.items.length >= MIN_OVERLAP_COL)

                    if (!sideBySide) {
                      return (
                        <div
                          className="tg-event-group"
                          key={`group-${cluster.items[0].ev.calendarId}-${cluster.items[0].ev.id}`}
                          style={{
                            top: `${cluster.startMin * (HOUR_PX / 60)}px`,
                            left: '2px',
                            width:
                              dayWidth > 0
                                ? `${Math.max(60, dayWidth - 4)}px`
                                : 'calc(100% - 4px)'
                          }}
                        >
                          {cluster.items.map((item) => {
                            const eventStartMs = Date.parse(item.ev.start)
                            const eventEndMs = Date.parse(item.ev.end)
                            const eventEndSafe = Number.isNaN(eventEndMs)
                              ? eventStartMs + 3600000
                              : eventEndMs
                            const isNow =
                              !Number.isNaN(eventStartMs) &&
                              now.getTime() >= eventStartMs &&
                              now.getTime() < eventEndSafe
                            return (
                              <button
                                type="button"
                                key={`${item.ev.calendarId}:${item.ev.id}`}
                                className={`tg-event is-compact ${isNow ? 'is-now' : ''}`}
                                style={{ '--ev-color': item.ev.color } as CSSProperties}
                                onClick={(clickEvent) => {
                                  clickEvent.stopPropagation()
                                  onOpen(item.ev)
                                }}
                                title={eventTooltip(item.ev)}
                              >
                                <span className="tg-event-time">{formatTimeRange(item.ev)}</span>
                                <span className="tg-event-title">{item.ev.summary}</span>
                              </button>
                            )
                          })}
                        </div>
                      )
                    }

                    return cluster.items.map((item, index) => {
                      const top = item.startMin * (HOUR_PX / 60)
                      const height = Math.max(24, (item.endMin - item.startMin) * (HOUR_PX / 60) - 2)
                      const eventStartMs = Date.parse(item.ev.start)
                      const eventEndMs = Date.parse(item.ev.end)
                      const eventEndSafe = Number.isNaN(eventEndMs)
                        ? eventStartMs + 3600000
                        : eventEndMs
                      const isNow =
                        !Number.isNaN(eventStartMs) &&
                        now.getTime() >= eventStartMs &&
                        now.getTime() < eventEndSafe
                      const cols = cluster.items.length
                      // Высота блока не фиксируется: minHeight задаёт длительность,
                      // а если текст не помещается, блок растягивается вниз под него.
                      return (
                        <button
                          type="button"
                          key={`${item.ev.calendarId}:${item.ev.id}`}
                          className={`tg-event ${height < 40 ? 'is-short' : ''} ${isNow ? 'is-now' : ''} ${cols > 1 ? 'is-overlap' : ''}`}
                          style={
                            {
                              top: `${top}px`,
                              minHeight: `${height}px`,
                              left: cols > 1 ? `calc(${(index / cols) * 100}% + 1px)` : '2px',
                              width: cols > 1 ? `calc(${(1 / cols) * 100}% - 2px)` : 'calc(100% - 4px)',
                              '--ev-color': item.ev.color
                            } as CSSProperties
                          }
                          onClick={(clickEvent) => {
                            clickEvent.stopPropagation()
                            onOpen(item.ev)
                          }}
                          title={eventTooltip(item.ev)}
                        >
                          <span className="tg-event-time">{formatTimeRange(item.ev)}</span>
                          <span className="tg-event-title">{item.ev.summary}</span>
                          {height >= 64 && item.ev.location && (
                            <span className="tg-event-location">{item.ev.location}</span>
                          )}
                        </button>
                      )
                    })
                  })}
                  {isToday && (
                    <div className="tg-now" style={{ top: `${nowTop}px` }} aria-hidden="true">
                      <span className="tg-now-dot" />
                      <span className="tg-now-label">{`${pad2(now.getHours())}:${pad2(now.getMinutes())}`}</span>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}

function YearGrid({
  cursor,
  events,
  now,
  onOpenMonth,
  onOpenDay
}: {
  cursor: Date
  events: CalendarEvent[]
  now: Date
  onOpenMonth: (monthIndex: number) => void
  onOpenDay: (day: Date) => void
}): ReactNode {
  const year = cursor.getFullYear()
  return (
    <div className="year-grid view-fade">
      {Array.from({ length: 12 }, (_, monthIndex) => monthIndex).map((monthIndex) => {
        const first = new Date(year, monthIndex, 1)
        const start = startOfWeek(first)
        const days = Array.from({ length: 42 }, (_, i) => addDays(start, i))
        return (
          <section className="year-month" key={monthIndex}>
            <button
              type="button"
              className="year-month-title"
              onClick={() => onOpenMonth(monthIndex)}
            >
              {MONTHS_NOM[monthIndex]}
            </button>
            <div className="year-weekdays">
              {WEEKDAYS_SHORT.map((weekday) => (
                <span key={weekday}>{weekday.slice(0, 1)}</span>
              ))}
            </div>
            <div className="year-days">
              {days.map((day) => {
                const inMonth = day.getMonth() === monthIndex
                const dayEvents = inMonth
                  ? events.filter((ev) => eventOccursOnDay(ev, day))
                  : []
                const firstColor = dayEvents[0]?.color
                const classes = [
                  'year-day',
                  inMonth ? '' : 'is-out',
                  sameDay(day, now) ? 'is-today' : '',
                  dayEvents.length ? 'has-events' : ''
                ]
                  .filter(Boolean)
                  .join(' ')
                return (
                  <button
                    type="button"
                    key={dateKey(day)}
                    className={classes}
                    style={firstColor ? ({ '--ev-color': firstColor } as CSSProperties) : undefined}
                    onClick={() => onOpenDay(day)}
                    disabled={!inMonth}
                    tabIndex={inMonth ? 0 : -1}
                  >
                    {day.getDate()}
                  </button>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}

function SelectedDayList({
  day,
  events,
  now,
  onOpen,
  onCreate
}: {
  day: Date
  events: CalendarEvent[]
  now: Date
  onOpen: (event: CalendarEvent) => void
  onCreate: (day: Date) => void
}): ReactNode {
  const dayEvents = events
    .filter((ev) => eventOccursOnDay(ev, day))
    .sort(
      (a, b) => Number(b.allDay) - Number(a.allDay) || Date.parse(a.start) - Date.parse(b.start)
    )
  const isToday = sameDay(day, now)
  const weekday = WEEKDAYS_LONG[(day.getDay() + 6) % 7]

  return (
    <div className="day-peek">
      <div className="day-peek-head">
        <div>
          <div className="cal-side-caption day-peek-caption">
            {isToday ? 'Сегодня' : 'Выбранный день'}
          </div>
          <div className="day-peek-date">
            {day.getDate()} {MONTHS_GEN[day.getMonth()]}, {weekday}
          </div>
        </div>
        <button
          type="button"
          className="mini-nav"
          title="Создать событие"
          aria-label="Создать событие в выбранный день"
          onClick={() => onCreate(day)}
        >
          <Icon name="plus" size={14} />
        </button>
      </div>
      {dayEvents.length === 0 ? (
        <p className="day-peek-empty">Событий нет — день свободен.</p>
      ) : (
        <div className="day-peek-list">
          {dayEvents.map((ev) => (
            <button
              type="button"
              key={`${ev.calendarId}:${ev.id}`}
              className={`day-peek-item ${ev.allDay ? 'is-allday' : ''}`}
              style={{ '--ev-color': ev.color } as CSSProperties}
              onClick={() => onOpen(ev)}
              title={eventTooltip(ev)}
            >
              <span className="day-peek-time">{ev.allDay ? 'весь день' : formatTime(ev.start)}</span>
              <span className="day-peek-title">{ev.summary}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function AgendaView({
  start,
  days,
  events,
  now,
  onOpen,
  onCreate
}: {
  start: Date
  days: number
  events: CalendarEvent[]
  now: Date
  onOpen: (event: CalendarEvent) => void
  onCreate: (day: Date) => void
}): ReactNode {
  const base = startOfDay(start)
  const groups = Array.from({ length: days }, (_, i) => addDays(base, i))
    .map((day) => ({
      day,
      items: events
        .filter((ev) => eventOccursOnDay(ev, day))
        .sort(
          (a, b) => Number(b.allDay) - Number(a.allDay) || Date.parse(a.start) - Date.parse(b.start)
        )
    }))
    .filter((group) => group.items.length > 0)
  const tomorrow = addDays(startOfDay(now), 1)

  return (
    <div className="agenda view-fade">
      {groups.length === 0 ? (
        <div className="agenda-empty">
          <div className="eyebrow">Список</div>
          <h3>На ближайшие {days} дней событий нет</h3>
          <p>Создайте событие на выбранный день — оно появится здесь и в сетке календаря.</p>
          <button type="button" className="btn btn--primary" onClick={() => onCreate(base)}>
            <Icon name="plus" size={16} />
            Создать событие
          </button>
        </div>
      ) : (
        groups.map(({ day, items }) => {
          const relative = sameDay(day, now) ? 'Сегодня' : sameDay(day, tomorrow) ? 'Завтра' : null
          const weekend = day.getDay() === 0 || day.getDay() === 6
          const isToday = sameDay(day, now)
          return (
            <section className="agenda-day" key={dateKey(day)}>
              <header className="agenda-day-head">
                <div
                  className={`agenda-date ${isToday ? 'is-today' : ''} ${weekend ? 'is-weekend' : ''}`}
                >
                  {day.getDate()}
                </div>
                <div className="agenda-day-label">
                  <div className="agenda-weekday">{WEEKDAYS_LONG[(day.getDay() + 6) % 7]}</div>
                  <div className="agenda-date-sub">
                    {MONTHS_GEN[day.getMonth()]} {day.getFullYear()}
                    {relative ? ` · ${relative}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  className="mini-nav"
                  title="Создать событие"
                  aria-label="Создать событие в этот день"
                  onClick={() => onCreate(day)}
                >
                  <Icon name="plus" size={14} />
                </button>
              </header>
              <div className="agenda-items">
                {items.map((ev) => (
                  <button
                    type="button"
                    key={`${ev.calendarId}:${ev.id}`}
                    className={`agenda-card ${ev.allDay ? 'is-allday' : ''}`}
                    style={{ '--ev-color': ev.color } as CSSProperties}
                    onClick={() => onOpen(ev)}
                    title={eventTooltip(ev)}
                  >
                    <span className="agenda-color" aria-hidden="true" />
                    <span className="agenda-time">
                      {ev.allDay ? 'весь день' : formatTimeRange(ev)}
                    </span>
                    <span className="agenda-card-body">
                      <span className="agenda-title">{ev.summary}</span>
                      {ev.location && <span className="agenda-location">{ev.location}</span>}
                      {ev.description && <span className="agenda-desc">{ev.description}</span>}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )
        })
      )}
    </div>
  )
}

function EventCard({
  event,
  calendar,
  onClose,
  onEdit,
  onDelete,
  onOpenExternal
}: {
  event: CalendarEvent
  calendar: CalendarInfo | null
  onClose: () => void
  onEdit: () => void
  onDelete: () => Promise<void>
  onOpenExternal: (url: string) => void
}): ReactNode {
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleDelete = async (): Promise<void> => {
    if (!confirm) {
      setConfirm(true)
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onDelete()
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
      setConfirm(false)
    }
  }

  return (
    <aside
      className="event-card view-fade"
      aria-label="Карточка события"
      style={{ '--ev-color': event.color } as CSSProperties}
    >
      <div className="event-card-top">
        <span className="event-card-cal">
          <span className="dot" style={{ background: event.color }} />
          {calendar?.summary || 'Календарь'}
        </span>
        <button
          type="button"
          className="mini-nav"
          onClick={onClose}
          aria-label="Закрыть карточку"
        >
          <Icon name="close" size={15} />
        </button>
      </div>
      <h3 className="event-card-title">{event.summary}</h3>
      <div className="event-card-meta">
        <div className="event-card-row">
          <span className="event-card-icon">
            <Icon name="calendar" size={14} />
          </span>
          <span>{formatEventWhen(event)}</span>
        </div>
        {event.location && (
          <div className="event-card-row">
            <span className="event-card-icon">
              <Icon name="pin" size={14} />
            </span>
            <span>{event.location}</span>
          </div>
        )}
        {event.description && <p className="event-card-desc">{event.description}</p>}
        {event.recurringEventId && (
          <p className="hint">Экземпляр повторяющегося события</p>
        )}
      </div>
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      <div className="event-card-actions">
        <button type="button" className="btn btn--primary btn--sm" onClick={onEdit}>
          Редактировать
        </button>
        <button
          type="button"
          className="btn btn--danger btn--sm"
          onClick={handleDelete}
          disabled={busy}
        >
          {confirm ? 'Точно удалить?' : 'Удалить'}
        </button>
        <div className="spacer" />
        {event.htmlLink && (
          <button
            type="button"
            className="icon-btn"
            title="Открыть в Google Календаре"
            aria-label="Открыть в Google Календаре"
            onClick={() => onOpenExternal(event.htmlLink)}
          >
            <Icon name="external" size={16} />
          </button>
        )}
      </div>
    </aside>
  )
}

function initialView(): CalendarView {
  const raw = new URLSearchParams(window.location.search).get('view')
  return raw === 'day' || raw === 'week' || raw === 'month' || raw === 'year' || raw === 'agenda'
    ? raw
    : 'week'
}

export function CalendarPane({
  hidden = false,
  status,
  connecting,
  onOpenSettings,
  onConnect,
  onNotify
}: CalendarPaneProps): ReactNode {
  const [view, setView] = useState<CalendarView>(initialView)
  const [cursor, setCursor] = useState(() => new Date())
  const [miniCursor, setMiniCursor] = useState(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), 1)
  })
  const [query, setQuery] = useState('')
  const [now, setNow] = useState(() => new Date())
  const [calendars, setCalendars] = useState<CalendarInfo[]>([])
  const [loadingCalendars, setLoadingCalendars] = useState(false)
  const [hiddenCalendars, setHiddenCalendars] = useState<Set<string>>(new Set())
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [loading, setLoading] = useState(false)
  const [fromCache, setFromCache] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)
  const [modal, setModal] = useState<ModalState | null>(null)
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null)

  const connected = Boolean(status?.connected)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    setMiniCursor(new Date(cursor.getFullYear(), cursor.getMonth(), 1))
  }, [cursor.getFullYear(), cursor.getMonth()])

  useEffect(() => {
    if (!connected) {
      setCalendars([])
      setEvents([])
      setNotice(null)
      return
    }
    let alive = true
    setLoadingCalendars(true)
    window.its.google
      .listCalendars()
      .then((list) => {
        if (!alive) return
        setCalendars(list)
        setHiddenCalendars((prev) => new Set([...prev].filter((id) => list.some((c) => c.id === id))))
      })
      .catch((err) => {
        if (!alive) return
        const message = errorMessage(err)
        setNotice(`Не удалось получить список календарей: ${message}`)
        void window.its.notifications
          .push({
            kind: 'system',
            level: 'warning',
            title: 'Google Календарь',
            body: `Не удалось получить список календарей: ${message}`,
            dedupeKey: 'google-calendars-error'
          })
          .catch(() => undefined)
      })
      .finally(() => {
        if (alive) setLoadingCalendars(false)
      })
    return () => {
      alive = false
    }
  }, [connected])

  const range = useMemo(() => getRange(view, cursor), [view, cursor])
  const visibleCalIds = useMemo(
    () => calendars.filter((c) => !hiddenCalendars.has(c.id)).map((c) => c.id),
    [calendars, hiddenCalendars]
  )
  const visibleKey = visibleCalIds.join('|')

  useEffect(() => {
    if (!connected || !visibleCalIds.length) {
      setEvents([])
      setLoading(false)
      return
    }
    let alive = true
    setLoading(true)
    window.its.google
      .listEvents(visibleCalIds, range.start.toISOString(), range.end.toISOString())
      .then((result) => {
        if (!alive) return
        setEvents(result.events)
        setFromCache(result.fromCache)
        if (result.error) {
          setNotice('Часть календарей не загрузилась — показаны сохранённые события.')
          void window.its.notifications
            .push({
              kind: 'system',
              level: 'warning',
              title: 'Google Календарь',
              body: 'Часть календарей не загрузилась — показаны сохранённые события.',
              dedupeKey: 'google-events-error'
            })
            .catch(() => undefined)
        } else {
          setNotice(null)
        }
      })
      .catch((err) => {
        if (!alive) return
        const message = errorMessage(err)
        setNotice(`Не удалось загрузить события: ${message}`)
        void window.its.notifications
          .push({
            kind: 'system',
            level: 'warning',
            title: 'Google Календарь',
            body: `Не удалось загрузить события: ${message}`,
            dedupeKey: 'google-events-error'
          })
          .catch(() => undefined)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, visibleKey, range.start.getTime(), range.end.getTime(), reloadTick])

  const filteredEvents = useMemo(
    () => (query.trim() ? events.filter((ev) => matchesQuery(ev, query)) : events),
    [events, query]
  )

  const defaultCalendarId =
    calendars.find((c) => c.primary && !hiddenCalendars.has(c.id))?.id ||
    visibleCalIds[0] ||
    calendars[0]?.id ||
    ''

  const toggleCalendar = (id: string): void => {
    setHiddenCalendars((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const goToday = (): void => {
    setSelectedEvent(null)
    setCursor(new Date())
  }

  const step = (direction: number): void => {
    setSelectedEvent(null)
    if (view === 'month') {
      setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + direction, 1))
    } else if (view === 'year') {
      setCursor(new Date(cursor.getFullYear() + direction, 0, 1))
    } else if (view === 'week') {
      setCursor(addDays(cursor, 7 * direction))
    } else {
      setCursor(addDays(cursor, direction))
    }
  }

  const pickMiniDay = (day: Date): void => {
    setSelectedEvent(null)
    setCursor(day)
    setMiniCursor(new Date(day.getFullYear(), day.getMonth(), 1))
    if (view === 'year') setView('month')
  }

  const openCreate = useCallback(
    (day: Date, hour?: number | null, minute = 0): void => {
      const calendarId = defaultCalendarId
      if (!calendarId) {
        onNotify('Сначала включите хотя бы один календарь')
        return
      }
      if (hour === null) {
        setModal({ kind: 'create', calendarId, day: startOfDay(day), hour: null, minute: 0 })
        return
      }
      let targetHour = hour
      if (targetHour === undefined) {
        if (sameDay(day, new Date())) {
          const nextHour = new Date(Date.now() + 60 * 60 * 1000)
          targetHour = Math.min(23, Math.max(8, nextHour.getHours()))
        } else {
          targetHour = 10
        }
      }
      setModal({ kind: 'create', calendarId, day: startOfDay(day), hour: targetHour, minute })
    },
    [defaultCalendarId, onNotify]
  )

  const openEdit = useCallback((event: CalendarEvent): void => {
    setModal({ kind: 'edit', event })
  }, [])

  const openEvent = useCallback((event: CalendarEvent): void => {
    setSelectedEvent(event)
  }, [])

  useEffect(() => {
    if (hidden || !connected || modal) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      const key = event.key.toLowerCase()
      if (key === 't') setCursor(new Date())
      else if (key === 'd') setView('day')
      else if (key === 'w') setView('week')
      else if (key === 'm') setView('month')
      else if (key === 'y') setView('year')
      else if (key === 'a') setView('agenda')
      else if (key === 'n') openCreate(cursor)
      else if (key === 'arrowleft') {
        event.preventDefault()
        step(-1)
      } else if (key === 'arrowright') {
        event.preventDefault()
        step(1)
      } else if (key === 'escape') setQuery('')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hidden, connected, modal, cursor, view, openCreate])

  const handleSubmit = async (payload: EventPayload): Promise<void> => {
    if (modal?.kind === 'edit') {
      await window.its.google.updateEvent({ ...payload, eventId: modal.event.id })
      onNotify('Событие сохранено')
    } else {
      await window.its.google.createEvent(payload)
      onNotify('Событие создано')
    }
    setModal(null)
    setSelectedEvent(null)
    setReloadTick((tick) => tick + 1)
  }

  const handleDelete = async (): Promise<void> => {
    if (modal?.kind !== 'edit') return
    await window.its.google.deleteEvent(modal.event.calendarId, modal.event.id)
    setModal(null)
    setSelectedEvent(null)
    setReloadTick((tick) => tick + 1)
    onNotify('Событие удалено')
  }

  const title =
    view === 'agenda'
      ? 'Список событий'
      : view === 'month'
        ? formatMonthTitle(cursor)
        : view === 'year'
          ? formatYearTitle(cursor)
          : view === 'week'
            ? formatWeekTitle(startOfWeek(cursor))
            : formatDayTitle(cursor)
  const subText = query.trim()
    ? `Найдено событий: ${filteredEvents.length}`
    : view === 'agenda'
      ? formatAgendaRange(cursor)
      : null

  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(cursor), i))
  const dayDays = [startOfDay(cursor)]

  let modalElement: ReactNode = null
  if (modal?.kind === 'create') {
    const allDay = modal.hour === null
    const start = allDay
      ? startOfDay(modal.day)
      : new Date(
          modal.day.getFullYear(),
          modal.day.getMonth(),
          modal.day.getDate(),
          modal.hour!,
          modal.minute
        )
    const end = allDay ? addDays(start, 1) : new Date(start.getTime() + 60 * 60 * 1000)
    const initial: EventModalInitial = {
      mode: 'create',
      calendarId: modal.calendarId,
      start: allDay ? dateKey(start) : start.toISOString(),
      end: allDay ? dateKey(end) : end.toISOString(),
      allDay
    }
    modalElement = (
      <EventModal
        initial={initial}
        calendars={calendars}
        onClose={() => setModal(null)}
        onSubmit={handleSubmit}
      />
    )
  } else if (modal?.kind === 'edit') {
    const ev = modal.event
    const initial: EventModalInitial = {
      mode: 'edit',
      eventId: ev.id,
      calendarId: ev.calendarId,
      summary: ev.summary,
      description: ev.description,
      location: ev.location,
      start: ev.start,
      end: ev.end,
      allDay: ev.allDay,
      recurringEventId: ev.recurringEventId
    }
    modalElement = (
      <EventModal
        initial={initial}
        calendars={calendars}
        onClose={() => setModal(null)}
        onSubmit={handleSubmit}
        onDelete={handleDelete}
      />
    )
  }

  return (
    <section
      className={`pane calendar-pane ${hidden ? 'is-hidden' : ''}`}
      aria-label="Google Календарь"
    >
      {!status ? (
        <div className="calendar-empty">Загрузка…</div>
      ) : !connected ? (
        <div className="onboarding">
          <div className="eyebrow">Подключение</div>
          <h2>{status.bundledClient ? 'Войдите через Google' : 'Подключите Google Календарь'}</h2>
          <p>
            {!status.configured
              ? 'Чтобы войти в Google, укажите OAuth-клиент типа «Десктопное приложение» в настройках приложения или вшейте его в resources/oauth.json. Инструкция — в README.'
              : 'Нажмите «Войти через Google» — откроется системный браузер. После подтверждения доступа вернитесь в itsworkspace: события загрузятся автоматически.'}
          </p>
          <div className="onboarding-actions">
            {!status.configured ? (
              <button type="button" className="btn btn--primary" onClick={onOpenSettings}>
                Открыть настройки
              </button>
            ) : (
              <button
                type="button"
                className="btn btn--primary"
                onClick={onConnect}
                disabled={connecting}
              >
                {connecting ? 'Ожидаем вход в браузере…' : 'Войти через Google'}
              </button>
            )}
            <span className="hint">Токен хранится локально и зашифрован средствами Windows.</span>
          </div>
        </div>
      ) : (
        <div className="cal-layout">
          <aside className="cal-side">
            <MiniCalendar
              month={miniCursor}
              selected={cursor}
              onPick={pickMiniDay}
              onMonthChange={setMiniCursor}
            />
            <CalendarList calendars={calendars} hidden={hiddenCalendars} onToggle={toggleCalendar} />
            <SelectedDayList
              day={cursor}
              events={events}
              now={now}
              onOpen={openEvent}
              onCreate={(day) => openCreate(day)}
            />
            <div className="cal-shortcuts">
              T — сегодня
              <br />
              D/W/M/Y/A — вид
              <br />
              N — новое событие
              <br />
              ← → — период
            </div>
          </aside>

          <div className="cal-main">
            <div className="cal-head">
              <div className="cal-head-title">
                <h1 className="cal-period">{title}</h1>
                {subText && <div className="cal-sub">{subText}</div>}
              </div>
              <div className="cal-tools">
                <label className="cal-search">
                  <Icon name="search" size={15} />
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Поиск событий"
                    aria-label="Поиск событий"
                  />
                </label>
                <div className="nav-group">
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => step(-1)}
                    aria-label="Предыдущий период"
                  >
                    <Icon name="chevron-left" />
                  </button>
                  <button type="button" className="btn btn--sm" onClick={goToday}>
                    Сегодня
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => step(1)}
                    aria-label="Следующий период"
                  >
                    <Icon name="chevron-right" />
                  </button>
                </div>
                <div className="segmented" role="group" aria-label="Вид календаря">
                  {VIEW_LABELS.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      className={view === item.id ? 'is-active' : ''}
                      onClick={() => {
                        setView(item.id)
                        setSelectedEvent(null)
                      }}
                      aria-pressed={view === item.id}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn btn--primary cal-new"
                  onClick={() => openCreate(cursor)}
                >
                  <Icon name="plus" size={16} />
                  Событие
                </button>
              </div>
            </div>

            {notice && <div className="notice is-warn">{notice}</div>}
            {!notice && fromCache && (
              <div className="notice">
                Показаны сохранённые события — Google Календарь сейчас недоступен.
              </div>
            )}

            <div className="calendar-area">
              {loadingCalendars && calendars.length === 0 ? (
                <div className="calendar-empty">Загружаем календари…</div>
              ) : calendars.length === 0 ? (
                <div className="calendar-empty">В аккаунте Google нет доступных календарей.</div>
              ) : visibleCalIds.length === 0 ? (
                <div className="calendar-empty">
                  Все календари скрыты — включите хотя бы один в панели слева.
                </div>
              ) : view === 'month' ? (
                <MonthGrid
                  cursor={cursor}
                  selected={cursor}
                  events={filteredEvents}
                  onSelectDay={(day) => {
                    setCursor(day)
                    setSelectedEvent(null)
                  }}
                  onCreate={(day) => openCreate(day)}
                  onOpen={openEvent}
                />
              ) : view === 'year' ? (
                <YearGrid
                  cursor={cursor}
                  events={filteredEvents}
                  now={now}
                  onOpenMonth={(monthIndex) => {
                    setCursor(new Date(cursor.getFullYear(), monthIndex, 1))
                    setView('month')
                    setSelectedEvent(null)
                  }}
                  onOpenDay={(day) => {
                    setCursor(day)
                    setView('day')
                    setSelectedEvent(null)
                  }}
                />
              ) : view === 'agenda' ? (
                <AgendaView
                  start={cursor}
                  days={30}
                  events={filteredEvents}
                  now={now}
                  onOpen={openEvent}
                  onCreate={(day) => openCreate(day)}
                />
              ) : (
                <TimeGrid
                  key={view}
                  selected={cursor}
                  days={view === 'week' ? weekDays : dayDays}
                  events={filteredEvents}
                  now={now}
                  onCreate={openCreate}
                  onOpen={openEvent}
                  onOpenDay={
                    view === 'week'
                      ? (day) => {
                          setCursor(day)
                          setView('day')
                          setSelectedEvent(null)
                        }
                      : undefined
                  }
                />
              )}
              {loading && <div className="cal-loading-pill">Обновляем…</div>}
              {selectedEvent && (
                <EventCard
                  event={selectedEvent}
                  calendar={calendars.find((c) => c.id === selectedEvent.calendarId) || null}
                  onClose={() => setSelectedEvent(null)}
                  onEdit={() => {
                    const event = selectedEvent
                    setSelectedEvent(null)
                    setModal({ kind: 'edit', event })
                  }}
                  onDelete={async () => {
                    await window.its.google.deleteEvent(
                      selectedEvent.calendarId,
                      selectedEvent.id
                    )
                    setSelectedEvent(null)
                    setReloadTick((tick) => tick + 1)
                    onNotify('Событие удалено')
                  }}
                  onOpenExternal={(url) => void window.its.web.openExternal(url)}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {modalElement}
    </section>
  )
}
