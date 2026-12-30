/// <reference types="vite/client" />
import type { ItsApi } from '@shared/types'

declare global {
  interface Window {
    its: ItsApi
  }
}

export {}
