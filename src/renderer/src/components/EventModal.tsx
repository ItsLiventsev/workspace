import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import type { CalendarInfo, EventPayload } from '@shared/types'
import {
  addDays,
  dateKey,
  errorMessage,
  parseDateInput,
  parseDateTimeInput,
  toDateTimeInput
} from '../lib/format'
import { Icon } from './Icon'

export interface EventModalInitial {
  mode: 'create' | 'edit'
  eventId?: string
  calendarId: string
  summary?: string
  description?: string
  location?: string
  start: string
  end: string
  allDay: boolean
  recurringEventId?: string | null
}

interface EventModalProps {
  initial: EventModalInitial
  calendars: CalendarInfo[]
  onClose: () => void
  onSubmit: (payload: EventPayload) => Promise<void>
  onDelete?: () => Promise<void>
}

function initialValues(initial: EventModalInitial): {
  summary: string
  description: string
  location: string
  calendarId: string
  allDay: boolean
  startVal: string
  endVal: string
} {
  const summary = initial.summary || ''
  const description = initial.description || ''
  const location = initial.location || ''
  if (initial.allDay) {
    const startDate = initial.start.slice(0, 10)
    const rawEnd = initial.end.slice(0, 10) || startDate
    const endDate = parseDateInput(rawEnd)
    const start = parseDateInput(startDate)
    const inclusiveEnd = addDays(endDate, -1)
    return {
      summary,
      description,
      location,
      calendarId: initial.calendarId,
      allDay: true,
      startVal: startDate,
      endVal: dateKey(inclusiveEnd >= start ? inclusiveEnd : start)
    }
  }
  const start = new Date(initial.start)
  const end = new Date(initial.end)
  const safeStart = Number.isNaN(start.getTime()) ? new Date() : start
  const safeEnd = Number.isNaN(end.getTime()) || end <= safeStart ? new Date(safeStart.getTime() + 3600000) : end
  return {
    summary,
    description,
    location,
    calendarId: initial.calendarId,
    allDay: false,
    startVal: toDateTimeInput(safeStart),
    endVal: toDateTimeInput(safeEnd)
  }
}

export function EventModal({
  initial,
  calendars,
  onClose,
  onSubmit,
  onDelete
}: EventModalProps): ReactNode {
  const [values] = useState(() => initialValues(initial))
  const [summary, setSummary] = useState(values.summary)
  const [description, setDescription] = useState(values.description)
  const [location, setLocation] = useState(values.location)
  const [calendarId, setCalendarId] = useState(values.calendarId)
  const [allDay, setAllDay] = useState(values.allDay)
  const [startVal, setStartVal] = useState(values.startVal)
  const [endVal, setEndVal] = useState(values.endVal)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const toggleAllDay = (checked: boolean): void => {
    setAllDay(checked)
    setError(null)
    if (checked) {
      const startDate = startVal.slice(0, 10) || dateKey(new Date())
      setStartVal(startDate)
      setEndVal(startDate)
    } else {
      const startDate = startVal.slice(0, 10) || dateKey(new Date())
      const endDate = endVal.slice(0, 10) || startDate
      const start = parseDateInput(startDate)
      setStartVal(`${startDate}T10:00`)
      setEndVal(`${endDate > startDate ? endDate : dateKey(addDays(start, 1))}T11:00`)
      if (endDate <= startDate) setEndVal(`${startDate}T11:00`)
    }
  }

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    setError(null)
    const title = summary.trim()
    if (!title) {
      setError('Введите название события')
      return
    }
    let payload: EventPayload
    if (allDay) {
      if (!startVal || !endVal) {
        setError('Укажите даты начала и окончания')
        return
      }
      if (endVal < startVal) {
        setError('Дата окончания не может быть раньше даты начала')
        return
      }
      payload = {
        calendarId,
        eventId: initial.eventId,
        summary: title,
        description,
        location,
        start: startVal.slice(0, 10),
        end: dateKey(addDays(parseDateInput(endVal.slice(0, 10)), 1)),
        allDay: true
      }
    } else {
      const start = parseDateTimeInput(startVal)
      const end = parseDateTimeInput(endVal)
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        setError('Укажите дату и время начала и окончания')
        return
      }
      if (end <= start) {
        setError('Время окончания должно быть позже времени начала')
        return
      }
      payload = {
        calendarId,
        eventId: initial.eventId,
        summary: title,
        description,
        location,
        start: start.toISOString(),
        end: end.toISOString(),
        allDay: false
      }
    }
    setBusy(true)
    try {
      await onSubmit(payload)
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  const handleDelete = async (): Promise<void> => {
    if (!onDelete) return
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    setError(null)
    setBusy(true)
    try {
      await onDelete()
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
      setConfirmDelete(false)
    }
  }

  const isEdit = initial.mode === 'edit'

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="event-modal-title">
        <div className="modal-head">
          <div>
            <div className="eyebrow">{isEdit ? 'Google Календарь' : 'Новое событие'}</div>
            <h2 id="event-modal-title">{isEdit ? 'Редактировать событие' : 'Добавить в календарь'}</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Закрыть" disabled={busy}>
            <Icon name="close" />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="event-summary">Название</label>
            <input
              id="event-summary"
              autoFocus
              value={summary}
              onChange={(event) => setSummary(event.target.value)}
              placeholder="Например, встреча с коллегами"
              maxLength={250}
            />
          </div>

          <div className="field-row">
            <div className="field">
              <label htmlFor="event-calendar">Календарь</label>
              <select
                id="event-calendar"
                value={calendarId}
                onChange={(event) => setCalendarId(event.target.value)}
              >
                {calendars.map((calendar) => (
                  <option key={calendar.id} value={calendar.id}>
                    {calendar.summary}
                  </option>
                ))}
              </select>
            </div>
            <label className="check">
              <input
                type="checkbox"
                checked={allDay}
                onChange={(event) => toggleAllDay(event.target.checked)}
              />
              Весь день
            </label>
          </div>

          <div className="field-row">
            <div className="field">
              <label htmlFor="event-start">Начало</label>
              <input
                id="event-start"
                type={allDay ? 'date' : 'datetime-local'}
                value={startVal}
                onChange={(event) => setStartVal(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="event-end">{allDay ? 'Конец (включительно)' : 'Конец'}</label>
              <input
                id="event-end"
                type={allDay ? 'date' : 'datetime-local'}
                value={endVal}
                onChange={(event) => setEndVal(event.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="event-location">Место</label>
            <input
              id="event-location"
              value={location}
              onChange={(event) => setLocation(event.target.value)}
              placeholder="Необязательно"
            />
          </div>

          <div className="field">
            <label htmlFor="event-description">Описание</label>
            <textarea
              id="event-description"
              rows={3}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Необязательно"
            />
          </div>

          {initial.recurringEventId && (
            <p className="hint">
              Это экземпляр повторяющегося события. Сохранение изменит выбранный экземпляр в Google
              Календаре; удаление затронет серию.
            </p>
          )}

          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}

          <div className="modal-actions">
            {isEdit && onDelete && (
              <button
                type="button"
                className="btn btn--danger"
                onClick={handleDelete}
                disabled={busy}
              >
                {confirmDelete ? 'Нажмите ещё раз, чтобы удалить' : 'Удалить'}
              </button>
            )}
            <div className="spacer" />
            <button type="button" className="btn btn--ghost" onClick={onClose} disabled={busy}>
              Отмена
            </button>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {busy ? 'Сохраняем…' : 'Сохранить'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
