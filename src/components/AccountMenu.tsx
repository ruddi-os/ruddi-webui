// SPDX-License-Identifier: AGPL-3.0-or-later
import { useId, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import type { Session } from '../api/types.ts'
import { useLogout } from '../api/queries.ts'
import { useI18n } from '../i18n/context.ts'
import { LOCALES, type Locale } from '../i18n/types.ts'
import { applyTheme, readTheme, type ThemeChoice } from '../lib/theme.ts'
import { Icon } from './Icon.tsx'
import { Popover } from './Popover.tsx'
import { inputClass } from './inputClass.ts'
import { Button } from './ui.tsx'
import styles from './AccountMenu.module.css'

const THEMES: readonly ThemeChoice[] = ['system', 'light', 'dark']

export function AccountMenu({ session }: { session: Session }) {
  const { t, locale, setLocale } = useI18n()
  const [theme, setTheme] = useState<ThemeChoice>(readTheme)
  const logout = useLogout()
  const navigate = useNavigate()
  const languageId = useId()
  const themeName = useId()

  return (
    <Popover
      variant="plain"
      panelLabel={t.account.menu}
      buttonLabel={t.account.menu}
      button={
        <>
          <span className={styles.avatar} aria-hidden="true">
            {session.user.name.slice(0, 1).toUpperCase()}
          </span>
          <Icon name="chevronDown" size={16} />
        </>
      }
    >
      {() => (
        <div className={styles.panel}>
          <div className={styles.who}>
            <strong>{t.account.signedInAs(session.user.name)}</strong>
            <span>{t.account.role[session.user.role]}</span>
          </div>
          <fieldset className={styles.group}>
            <legend>{t.account.theme}</legend>
            <div className={styles.segmented}>
              {THEMES.map((choice) => (
                <label key={choice} className={styles.segment}>
                  <input
                    type="radio"
                    name={themeName}
                    value={choice}
                    checked={theme === choice}
                    onChange={() => {
                      setTheme(choice)
                      applyTheme(choice)
                    }}
                  />
                  <span>{t.account.themes[choice]}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className={styles.group}>
            <label htmlFor={languageId}>{t.account.language}</label>
            <select
              id={languageId}
              className={inputClass}
              value={locale}
              onChange={(event) => {
                setLocale(event.target.value as Locale)
              }}
            >
              {LOCALES.map((option) => (
                <option key={option.id} value={option.id} lang={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </div>
          <Button
            className={styles.signOut}
            onClick={() => {
              logout.mutate(undefined, {
                onSettled: () => void navigate({ to: '/login', search: {} }),
              })
            }}
          >
            <Icon name="logout" size={16} />
            {t.account.signOut}
          </Button>
        </div>
      )}
    </Popover>
  )
}
