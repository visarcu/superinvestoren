// Das Projekt hat keine Typen für react-dom. Die Aktienseite braucht daraus nur
// createPortal (schwebende Hinweise hängen am body).
declare module 'react-dom' {
  import type { ReactNode, ReactPortal } from 'react'
  export function createPortal(children: ReactNode, container: Element | DocumentFragment, key?: string | null): ReactPortal
}
