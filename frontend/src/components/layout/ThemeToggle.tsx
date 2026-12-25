'use client'

import { useEffect, useState } from 'react'

export default function ThemeToggle({ locale }: { locale: string }) {
  const [dark, setDark] = useState<boolean | null>(null)

  useEffect(() => setDark(document.documentElement.classList.contains('dark')), [])

  const toggle = () => {
    const next = !dark
    document.documentElement.classList.toggle('dark', next)
    localStorage.setItem('theme', next ? 'dark' : 'light')
    setDark(next)
  }

  return (
    <button onClick={toggle} className="text-sm text-gray-500 hover:text-gray-900 transition-colors min-w-12">
      {dark === null ? '' : dark
        ? (locale === 'de' ? 'Hell' : 'Light')
        : (locale === 'de' ? 'Dunkel' : 'Dark')}
    </button>
  )
}
