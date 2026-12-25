/** Runs before the first paint; follows the device until the user chooses. */
export const THEME_SCRIPT = `document.documentElement.classList.toggle('dark',
  (localStorage.getItem('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark')`
