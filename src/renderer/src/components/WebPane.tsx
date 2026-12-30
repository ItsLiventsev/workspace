import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { WebModuleId } from '@shared/types'
import bitrixIcon from '../assets/icons/bitrix24.png'
import gmailIcon from '../assets/icons/gmail.png'
import owaIcon from '../assets/icons/moscow-coat.svg'
import telemostIcon from '../assets/icons/telemost.png'
import yandexIcon from '../assets/icons/yandex-mail.png'
import { errorMessage } from '../lib/format'
import { Icon } from './Icon'

const META: Record<
  WebModuleId,
  { title: string; subtitle: string; defaultUrl: string; icon: string }
> = {
  yandex: {
    title: 'Яндекс Почта',
    subtitle: 'mail.yandex.ru · отдельный профиль',
    defaultUrl: 'https://mail.yandex.ru/',
    icon: yandexIcon
  },
  gmail: {
    title: 'Gmail',
    subtitle: 'mail.google.com · отдельный профиль',
    defaultUrl: 'https://mail.google.com/',
    icon: gmailIcon
  },
  owa: {
    title: 'Корпоративная почта',
    subtitle: 'owa.mos.ru/owa · отдельный профиль',
    defaultUrl: 'https://owa.mos.ru/owa',
    icon: owaIcon
  },
  bitrix: {
    title: 'Битрикс',
    subtitle: 'портал · отдельный профиль',
    defaultUrl: '',
    icon: bitrixIcon
  },
  telemost: {
    title: 'Яндекс Телемост',
    subtitle: 'telemost.yandex.ru · отдельный профиль',
    defaultUrl: 'https://telemost.yandex.ru/',
    icon: telemostIcon
  }
}

interface WebPaneProps {
  id: WebModuleId
  bitrixUrl: string
  suspended: boolean
  onOpenSettings: () => void
}

export function WebPane({ id, bitrixUrl, suspended, onOpenSettings }: WebPaneProps): ReactNode {
  const meta = META[id]
  const url = id === 'bitrix' ? bitrixUrl.trim() : meta.defaultUrl
  const hostRef = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    setError(null)
    setReady(false)
    const host = hostRef.current
    if (!host || !url) return

    if (suspended) {
      void window.its.web.hide(id)
      return
    }

    let cancelled = false
    const rect = (): { x: number; y: number; width: number; height: number } => {
      const box = host.getBoundingClientRect()
      return {
        x: Math.round(box.left),
        y: Math.round(box.top),
        width: Math.round(box.width),
        height: Math.round(box.height)
      }
    }

    void window.its.web
      .show(id, url, rect())
      .then(() => {
        if (!cancelled) setReady(true)
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err))
      })

    const observer = new ResizeObserver(() => {
      if (cancelled || !host) return
      void window.its.web.setBounds(id, rect()).catch(() => undefined)
    })
    observer.observe(host)
    const onResize = (): void => {
      if (cancelled || !host) return
      void window.its.web.setBounds(id, rect()).catch(() => undefined)
    }
    window.addEventListener('resize', onResize)

    return () => {
      cancelled = true
      observer.disconnect()
      window.removeEventListener('resize', onResize)
      void window.its.web.hide(id)
    }
  }, [id, url, suspended])

  return (
    <section className="pane web-pane" aria-label={meta.title}>
      <header className="web-head">
        <span className="web-icon" aria-hidden="true">
          <img src={meta.icon} alt="" draggable={false} />
        </span>
        <div className="web-title-wrap">
          <h1 className="web-title">{meta.title}</h1>
          <div className="web-url">{url || meta.subtitle}</div>
        </div>
        {url && (
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => void window.its.web.openExternal(url)}
          >
            <Icon name="external" size={15} />
            Открыть в браузере
          </button>
        )}
      </header>

      {!url ? (
        <div className="web-setup">
          <div className="onboarding">
            <div className="eyebrow">Битрикс</div>
            <h2>Укажите адрес портала</h2>
            <p>
              Вставьте ссылку на ваш портал Битрикс24 — он откроется здесь, во встроенном окне с
              отдельным профилем. Сессия сохранится, входить нужно будет один раз.
            </p>
            <div className="onboarding-actions">
              <button type="button" className="btn btn--primary" onClick={onOpenSettings}>
                Открыть настройки
              </button>
              <span className="hint">Например: https://company.bitrix24.ru</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="web-host" ref={hostRef}>
          {error ? (
            <div className="web-host-hint">
              Не удалось открыть встроенное окно: {error}. Попробуйте кнопку «Открыть в браузере».
            </div>
          ) : !ready ? (
            <div className="web-host-hint">Открываем {meta.title}…</div>
          ) : null}
        </div>
      )}
    </section>
  )
}
