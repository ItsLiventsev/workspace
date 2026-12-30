import type { AppModuleId, WebModuleId } from '@shared/types'
import bitrixIcon from '../assets/icons/bitrix24.png'
import gmailIcon from '../assets/icons/gmail.png'
import calendarIcon from '../assets/icons/google-calendar.svg'
import owaIcon from '../assets/icons/moscow-coat.svg'
import samsungIcon from '../assets/icons/samsung-notes.png'
import telemostIcon from '../assets/icons/telemost.png'
import yandexIcon from '../assets/icons/yandex-mail.png'

export interface ModuleMeta {
  id: AppModuleId
  label: string
  group: 'top' | 'Почта' | 'Работа' | 'Заметки'
  icon: string
  hint: string
}

export const MODULES: ModuleMeta[] = [
  {
    id: 'calendar',
    label: 'Календарь',
    group: 'top',
    icon: calendarIcon,
    hint: 'Google Календарь: встречи, события, напоминания'
  },
  {
    id: 'yandex',
    label: 'Яндекс Почта',
    group: 'Почта',
    icon: yandexIcon,
    hint: 'Почта Яндекса во встроенном окне'
  },
  {
    id: 'gmail',
    label: 'Gmail',
    group: 'Почта',
    icon: gmailIcon,
    hint: 'Gmail во встроенном окне'
  },
  {
    id: 'owa',
    label: 'Корпоративная почта',
    group: 'Работа',
    icon: owaIcon,
    hint: 'OWA · owa.mos.ru — рабочая почта'
  },
  {
    id: 'bitrix',
    label: 'Битрикс',
    group: 'Работа',
    icon: bitrixIcon,
    hint: 'Портал Битрикс24 (адрес задаётся в настройках)'
  },
  {
    id: 'telemost',
    label: 'Яндекс Телемост',
    group: 'Работа',
    icon: telemostIcon,
    hint: 'Видеовстречи и созвоны в Яндекс Телемосте'
  },
  {
    id: 'notes',
    label: 'Samsung',
    group: 'Заметки',
    icon: samsungIcon,
    hint: 'Samsung Notes — чтение заметок (вторая волна)'
  }
]

export const MODULE_GROUPS: Array<{ title: string | null; ids: AppModuleId[] }> = [
  { title: null, ids: ['calendar'] },
  { title: 'Почта', ids: ['yandex', 'gmail'] },
  { title: 'Работа', ids: ['owa', 'bitrix', 'telemost'] },
  { title: 'Заметки', ids: ['notes'] }
]

export const MODULE_MAP = Object.fromEntries(MODULES.map((module) => [module.id, module])) as Record<
  AppModuleId,
  ModuleMeta
>

export const WEB_MODULE_IDS: WebModuleId[] = ['yandex', 'gmail', 'owa', 'bitrix', 'telemost']

export function isWebModule(id: AppModuleId | null): id is WebModuleId {
  return id === 'yandex' || id === 'gmail' || id === 'owa' || id === 'bitrix' || id === 'telemost'
}
