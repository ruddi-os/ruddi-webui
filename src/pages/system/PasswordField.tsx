// SPDX-License-Identifier: AGPL-3.0-or-later
// Your own password, asked again before a step that gives full control or
// erases the device.
import { FormField } from '../../components/forms.tsx'
import { inputClass } from '../../components/inputClass.ts'
import { useI18n } from '../../i18n/context.ts'

export function PasswordField({
  value,
  onChange,
  error,
  hint,
}: {
  value: string
  onChange: (value: string) => void
  error: string | undefined
  hint?: string
}) {
  const { t } = useI18n()
  return (
    <FormField label={t.system.password} hint={hint} error={error}>
      {(props) => (
        <input
          {...props}
          type="password"
          className={inputClass}
          autoComplete="current-password"
          value={value}
          onChange={(event) => {
            onChange(event.target.value)
          }}
        />
      )}
    </FormField>
  )
}
