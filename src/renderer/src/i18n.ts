import en from './locales/en.json'
import km from './locales/km.json'

export type Lang = 'en' | 'km'
export type Translations = typeof en

export const translations: Record<Lang, Translations> = { en, km }

export function formatVersionNotice(template: string, version: string): string {
  return template.replace('{version}', version)
}
