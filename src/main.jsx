import React from 'react'
import ReactDOM from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { DEMO } from './demo'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)

// The demo is hosted on Pages, which has no /sw.js; registering would only produce an error.
if (!DEMO && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js')
}
