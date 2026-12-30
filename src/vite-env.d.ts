/// <reference types="vite/client" />

declare const __APP_VERSION__: string
declare const __SOURCE_URL__: string

declare module '*.module.css' {
  const classes: Readonly<Record<string, string>>
  export default classes
}
