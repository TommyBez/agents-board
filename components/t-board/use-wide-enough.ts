import { useCallback, useState } from 'react'

export const useWideEnough = (width: number) => {
  const [wide, setWide] = useState(false)
  const ref = useCallback(
    (element: HTMLElement | null) => {
      if (!element) {
        return
      }
      const measure = () => {
        setWide(element.offsetWidth >= width)
      }
      const observer = new ResizeObserver(measure)
      measure()
      observer.observe(element)
      return () => {
        observer.disconnect()
      }
    },
    [width]
  )
  return [ref, wide] as const
}
