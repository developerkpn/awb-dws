import { createContext, useContext, useLayoutEffect } from 'react'
import type { PageCanvas } from '@/types/layout'

/** Set by the layout; a page uses it to switch the content panel's background. */
export const PageCanvasContext = createContext<(canvas: PageCanvas) => void>(() => {})

export function usePageCanvas(canvas: PageCanvas) {
  const setCanvas = useContext(PageCanvasContext)

  useLayoutEffect(() => {
    setCanvas(canvas)

    return () => setCanvas('plain')
  }, [canvas, setCanvas])
}
