import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './App.css'
import { LoginPage } from './Account.jsx'
import App from './App.jsx'
import MyCars from './MyCars.jsx'

const path = window.location.pathname.replace(/\/$/, '')
const Page = path === '/login' ? LoginPage : path === '/my-cars' ? MyCars : App

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Page />
  </StrictMode>,
)
