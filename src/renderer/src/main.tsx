import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles.css'

try {
  const saved = localStorage.getItem('fsr:theme')
  const isDark = saved === 'dark' || (saved === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  if (isDark) document.documentElement.dataset.theme = 'dark'
  if (localStorage.getItem('fsr:lang') === 'km') {
    document.documentElement.dataset.lang = 'km'
    document.documentElement.lang = 'km'
  }
} catch {}

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>)
