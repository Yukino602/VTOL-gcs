import { useEffect, useState } from 'react'

/** Night suits indoors and dusk. Day is the high-contrast look for direct sun. */
export type Theme = 'night' | 'day'
const KEY = 'gcs-theme'

export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem(KEY) === 'day' ? 'day' : 'night'))
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem(KEY, theme)
  }, [theme])
  return [theme, () => setTheme((t) => (t === 'night' ? 'day' : 'night'))]
}
