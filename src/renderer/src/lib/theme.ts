import type { AccentName, ThemeSetting } from '@shared/types'

export interface AccentDef {
  label: string
  light: [string, string]
  dark: [string, string]
}

export const ACCENTS: Record<AccentName, AccentDef> = {
  steel: { label: 'Синий', light: ['#2f5b74', '#e1ecf1'], dark: ['#96c2da', '#1d2c36'] },
  olive: { label: 'Оливковый', light: ['#5a6a12', '#eef0d2'], dark: ['#cfd47a', '#2b2f1a'] },
  plum: { label: 'Сливовый', light: ['#8b3a62', '#f3e0ea'], dark: ['#eba1c0', '#34212d'] },
  ochre: { label: 'Охристый', light: ['#8a5a00', '#f5e8c6'], dark: ['#e8c26a', '#332e1b'] },
  violet: { label: 'Фиолетовый', light: ['#55447a', '#eae5f1'], dark: ['#bfaee0', '#282338'] },
  green: { label: 'Зелёный', light: ['#2c7450', '#e4efe7'], dark: ['#8bd3ae', '#1a3229'] },
  clay: { label: 'Терракотовый', light: ['#a8421c', '#f7e3d7'], dark: ['#f0a17f', '#33231c'] }
}

export const ACCENT_LIST = (Object.keys(ACCENTS) as AccentName[]).map((id) => ({
  id,
  label: ACCENTS[id].label,
  sample: ACCENTS[id].light[0]
}))

export const THEME_OPTIONS: Array<{ id: ThemeSetting; label: string }> = [
  { id: 'light', label: 'Светлая' },
  { id: 'dark', label: 'Тёмная' },
  { id: 'system', label: 'Как в системе' }
]

export function systemPrefersDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function resolveTheme(theme: ThemeSetting): 'light' | 'dark' {
  if (theme === 'system') return systemPrefersDark() ? 'dark' : 'light'
  return theme
}

/**
 * Применяет тему и акцент к документу. Возвращает фактическую тему
 * (светлая или тёмная) — она нужна, чтобы перекрасить системные кнопки окна.
 */
export function applyAppearance(theme: ThemeSetting, accent: AccentName): 'light' | 'dark' {
  const effective = resolveTheme(theme)
  const root = document.documentElement
  root.dataset.theme = effective
  const palette = ACCENTS[accent] || ACCENTS.steel
  const [solid, soft] = effective === 'dark' ? palette.dark : palette.light
  root.style.setProperty('--ws-accent', solid)
  root.style.setProperty('--ws-accent-soft', soft)
  return effective
}
