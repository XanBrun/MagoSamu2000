/**
 * SPC – Sistema Profesional de Conexión
 * app-monitor.js – Monitor en tiempo real (lectura)
 */

const MON = {
  firebaseUrl: '',
  lastTimestamp: 0,
  pollInterval: null,
}

const SUIT_SYMBOLS = { S: '♠', H: '♥', C: '♣', D: '♦' }
const RED_SUITS = ['H', 'D']

window.addEventListener('DOMContentLoaded', () => {
  MON.firebaseUrl = localStorage.getItem('spc_firebase_url') || ''
  
  if (!MON.firebaseUrl) {
    const url = prompt('Introduce la URL de Firebase:')
    if (url) {
      MON.firebaseUrl = url.trim().replace(/\/$/, '')
      localStorage.setItem('spc_firebase_url', MON.firebaseUrl)
    }
  }
  
  startMonitor()
})

function startMonitor() {
  // Poll cada 2 segundos para respuesta rápida
  MON.pollInterval = setInterval(pollFirebase, 2000)
  pollFirebase()
  
  // Status pulsante
  setInterval(() => {
    const dot = document.getElementById('mon-dot')
    dot.style.opacity = dot.style.opacity === '0.3' ? '1' : '0.3'
  }, 800)
}

async function pollFirebase() {
  if (!MON.firebaseUrl) return
  
  try {
    const res = await fetch(`${MON.firebaseUrl}/magic/input.json`, {
      signal: AbortSignal.timeout(5000)
    })
    
    if (!res.ok) throw new Error('HTTP ' + res.status)
    
    const data = await res.json()
    
    document.getElementById('mon-dot').style.background = 'var(--green)'
    document.getElementById('mon-status').textContent = 'Live'
    
    if (!data || data.type === 'idle') {
      showIdle()
      return
    }
    
    // Solo actualizar si es nuevo
    if (data.t === MON.lastTimestamp) return
    MON.lastTimestamp = data.t
    
    renderData(data)
    
  } catch (e) {
    document.getElementById('mon-dot').style.background = 'var(--red)'
    document.getElementById('mon-status').textContent = 'Sin conexión'
  }
}

function showIdle() {
  document.getElementById('monitor-display').innerHTML = `
    <div class="monitor-idle">
      <div class="idle-icon">🎴</div>
      <p>Esperando señal...</p>
    </div>
  `
  document.getElementById('mon-timestamp').textContent = '--'
  document.getElementById('mon-card-code').textContent = '--'
}

function renderData(data) {
  const ts = data.t ? new Date(data.t).toLocaleTimeString('es-ES') : '--'
  document.getElementById('mon-timestamp').textContent = ts
  
  if (data.type === 'card') {
    renderCard(data)
  } else if (data.type === 'book') {
    renderBook(data)
  }
}

function renderCard(data) {
  const cardCode = data.c || '--'
  const mode = data.m || 'ciudad'
  const d = data.d || data.data || {}
  
  // Detectar palo para color
  const suitChar = cardCode.slice(-1)
  const isRed = RED_SUITS.includes(suitChar)
  const suitSymbol = SUIT_SYMBOLS[suitChar] || suitChar
  const value = cardCode.slice(0, -1)
  const displayCode = `${value}${suitSymbol}`
  
  document.getElementById('mon-card-code').textContent = displayCode
  
  let html = `
    <div class="monitor-data">
      <div class="monitor-card-code ${isRed ? 'red' : ''}">${displayCode}</div>
      <div class="monitor-type-badge">${getModeLabel(mode)}</div>
  `
  
  switch (mode) {
    case 'ciudad':
      html += `
        <div class="monitor-main-info">${d.nombre || '--'}</div>
        ${d.lat != null ? `<div class="monitor-coords">${formatCoord(d.lat)} / ${formatCoord(d.lng)}</div>` : ''}
      `
      break
    case 'pais':
      html += `
        <div class="monitor-main-info">${d.nombre || '--'}</div>
        <div class="monitor-sub-info">${d.monumento || '--'}</div>
        ${d.lat != null ? `<div class="monitor-coords">${formatCoord(d.lat)} / ${formatCoord(d.lng)}</div>` : ''}
      `
      break
    case 'provincia':
      html += `
        <div class="monitor-main-info">${d.provincia || '--'}</div>
      `
      break
    case 'pelicula':
      html += `
        <div class="monitor-main-info">${d.pelicula || '--'}</div>
        <div class="monitor-sub-info">${d.actor || '--'}</div>
      `
      break
    default:
      html += `<div class="monitor-main-info">${JSON.stringify(d)}</div>`
  }
  
  html += `</div>`
  document.getElementById('monitor-display').innerHTML = html
}

function renderBook(data) {
  document.getElementById('mon-card-code').textContent = '📚'
  
  const content = data.text || data.url || '--'
  const isUrl = !!data.url
  
  document.getElementById('monitor-display').innerHTML = `
    <div class="monitor-data">
      <div class="monitor-type-badge">LIBRO BLANCO</div>
      <div class="monitor-main-info" style="font-size:24px;">📚</div>
      <div class="monitor-sub-info" style="font-size:14px;word-break:break-all;padding:0 20px;">
        ${isUrl ? `<a href="${data.url}" target="_blank" style="color:var(--accent);">${data.url}</a>` : content}
      </div>
    </div>
  `
}

function getModeLabel(mode) {
  const labels = {
    ciudad: '🏙️ CIUDAD',
    pais: '🌍 PAÍS',
    provincia: '📍 PROVINCIA',
    pelicula: '🎬 PELÍCULA',
    book: '📚 LIBRO',
  }
  return labels[mode] || mode.toUpperCase()
}

function formatCoord(val) {
  if (val == null) return '--'
  return parseFloat(val).toFixed(2)
}
