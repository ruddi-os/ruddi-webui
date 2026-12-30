// SPDX-License-Identifier: AGPL-3.0-or-later
/** Saves text as a file through the browser's download. */
export function downloadText(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => {
    URL.revokeObjectURL(url)
  }, 0)
}
