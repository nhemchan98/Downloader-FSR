import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles.css'

try {
  if (localStorage.getItem('fsr:theme') === 'dark') {
    document.documentElement.dataset.theme = 'dark'
  }
} catch {}

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>)
