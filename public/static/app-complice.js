/**
 * SPC – Sistema Profesional de Conexión
 * app-complice.js – Lógica PWA del Cómplice
 */

// ============ ESTADO GLOBAL ============
const STATE = {
  pin: '',
  firebaseUrl: '',
  selectedSuit: null,
  selectedValue: null,
  selectedMode: 'ciudad',
  cardsDB: {},
  lastSent: null,
  pollInterval: null,
}

// Orden estándar baraja Bicycle (A=1, 2..10, J=11, Q=12, K=13)
const SUIT_ORDER = {
  'S': { name: 'Spades', symbol: '♠', emoji: '♠', base: 0 },
  'H': { name: 'Hearts', symbol: '♥', emoji: '♥', base: 13 },
  'C': { name: 'Clubs', symbol: '♣', emoji: '♣', base: 26 },
  'D': { name: 'Diamonds', symbol: '♦', emoji: '♦', base: 39 },
}

const VALUE_ORDER = {
  'A': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7,
  '8': 8, '9': 9, '10': 10, 'J': 11, 'Q': 12, 'K': 13
}

// ============ INIT ============
window.addEventListener('DOMContentLoaded', () => {
  loadStoredConfig()
  registerServiceWorker()
})

function loadStoredConfig() {
  const storedUrl = localStorage.getItem('spc_firebase_url')
  const storedPin = localStorage.getItem('spc_pin_validated')
  
  if (storedUrl) {
    STATE.firebaseUrl = storedUrl
    document.getElementById('fb-url-input').value = storedUrl
    // Si ya hay URL guardada, ocultamos el campo de URL
    document.getElementById('firebase-url-row').style.display = 'none'
    document.getElementById('firebase-url-row').insertAdjacentHTML('afterbegin',
      '<p style="font-size:11px;color:var(--accent);margin-bottom:8px;">✓ Firebase configurado</p>')
  }
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js')
      .then(() => console.log('[SPC] Service Worker registrado'))
      .catch(e => console.warn('[SPC] SW error:', e))
  }
}

// ============ PIN ============
function togglePin() {
  const input = document.getElementById('pin-input')
  input.type = input.type === 'password' ? 'text' : 'password'
}

async function validatePin() {
  const pin = document.getElementById('pin-input').value.trim()
  const fbUrl = document.getElementById('fb-url-input').value.trim()

  if (!pin) { showPinError('Introduce el PIN'); return }

  // Guardar/usar URL Firebase
  if (fbUrl) {
    STATE.firebaseUrl = fbUrl.replace(/\/$/, '')
    localStorage.setItem('spc_firebase_url', STATE.firebaseUrl)
  } else if (STATE.firebaseUrl) {
    // usar la guardada
  } else {
    showPinError('Introduce la URL de Firebase')
    document.getElementById('firebase-url-row').style.display = 'block'
    return
  }

  try {
    // Validar contra Firebase
    const res = await fetch(`${STATE.firebaseUrl}/magic/config/pin.json`)
    const storedPin = await res.json()
    
    if (pin === storedPin || storedPin === null) {
      // null = aún no inicializado, aceptamos cualquier PIN la primera vez
      STATE.pin = pin
      localStorage.setItem('spc_pin_validated', '1')
      enterApp()
    } else {
      showPinError('PIN incorrecto')
      document.getElementById('pin-input').value = ''
    }
  } catch (e) {
    // Si Firebase no responde, intentar con PIN local de fallback
    console.warn('[SPC] Firebase no disponible, usando modo offline')
    STATE.pin = pin
    enterApp()
    showToast('⚠️ Modo sin conexión', 'error')
  }
}

function showPinError(msg) {
  const el = document.getElementById('pin-error')
  el.textContent = msg
  el.classList.remove('hidden')
  setTimeout(() => el.classList.add('hidden'), 3000)
}

function enterApp() {
  document.getElementById('pin-screen').classList.remove('active')
  document.getElementById('pin-screen').classList.add('hidden')
  document.getElementById('main-screen').classList.remove('hidden')
  document.getElementById('main-screen').classList.add('active')
  
  // Cargar datos
  loadCardsDB()
  loadConfigMode()
  updateConnectionStatus()
  
  // Poll periódico cada 30s para mantener status
  STATE.pollInterval = setInterval(updateConnectionStatus, 30000)
}

function logout() {
  if (STATE.pollInterval) clearInterval(STATE.pollInterval)
  localStorage.removeItem('spc_pin_validated')
  document.getElementById('main-screen').classList.add('hidden')
  document.getElementById('pin-screen').classList.remove('hidden')
  document.getElementById('pin-screen').classList.add('active')
  document.getElementById('pin-input').value = ''
  STATE.pin = ''
}

// ============ CONEXIÓN ============
async function updateConnectionStatus() {
  const dot = document.getElementById('status-dot')
  try {
    const res = await fetch(`${STATE.firebaseUrl}/magic/config/mode.json`, { signal: AbortSignal.timeout(5000) })
    if (res.ok) {
      dot.className = 'status-dot connected'
    } else {
      dot.className = 'status-dot error'
    }
  } catch {
    dot.className = 'status-dot error'
  }
}

async function loadConfigMode() {
  try {
    const res = await fetch(`${STATE.firebaseUrl}/magic/config.json`)
    const cfg = await res.json()
    if (cfg?.mode) {
      const badge = document.getElementById('mode-badge')
      badge.textContent = cfg.mode.toUpperCase()
      badge.style.background = cfg.mode === 'live' 
        ? 'rgba(82,200,120,0.15)' 
        : cfg.mode === 'test' 
          ? 'rgba(201,162,39,0.15)' 
          : 'rgba(224,82,82,0.15)'
      badge.style.color = cfg.mode === 'live' ? 'var(--green)' : cfg.mode === 'test' ? 'var(--accent)' : 'var(--red)'
    }
  } catch (e) {
    console.warn('[SPC] Config no disponible')
  }
}

// ============ CARTAS DB ============
async function loadCardsDB() {
  try {
    const res = await fetch(`${STATE.firebaseUrl}/magic/cards.json`)
    STATE.cardsDB = await res.json() || {}
    console.log('[SPC] Cartas cargadas:', Object.keys(STATE.cardsDB).length)
  } catch (e) {
    console.warn('[SPC] Cards DB no disponible, usando local')
    // Intentar localStorage
    const local = localStorage.getItem('spc_cards_cache')
    if (local) STATE.cardsDB = JSON.parse(local)
  }
  
  // Guardar en cache
  if (Object.keys(STATE.cardsDB).length > 0) {
    localStorage.setItem('spc_cards_cache', JSON.stringify(STATE.cardsDB))
  }
}

// ============ SELECCIÓN CARTA ============
function selectSuit(suit) {
  STATE.selectedSuit = suit
  
  // UI
  document.querySelectorAll('.suit-btn').forEach(b => b.classList.remove('selected'))
  document.getElementById(`suit-${suit}`).classList.add('selected')
  
  updateCardPreview()
  updateSendButton()
  updateCardInfo()
}

function selectValue(val) {
  STATE.selectedValue = val
  
  // UI
  document.querySelectorAll('.value-btn').forEach(b => b.classList.remove('selected'))
  document.getElementById(`val-${val}`).classList.add('selected')
  
  updateCardPreview()
  updateSendButton()
  updateCardInfo()
}

function updateCardPreview() {
  if (!STATE.selectedSuit || !STATE.selectedValue) return
  
  const suit = SUIT_ORDER[STATE.selectedSuit]
  const text = `${STATE.selectedValue}${suit.symbol}`
  const isRed = STATE.selectedSuit === 'H' || STATE.selectedSuit === 'D'
  
  document.getElementById('card-preview-text').textContent = text
  document.getElementById('card-preview-text').style.color = isRed ? 'var(--suit-red)' : 'var(--accent)'
  document.getElementById('card-preview-area').style.display = 'block'
}

function updateCardInfo() {
  if (!STATE.selectedSuit || !STATE.selectedValue) return
  
  const idx = getCardIndex(STATE.selectedSuit, STATE.selectedValue)
  const card = STATE.cardsDB[idx.toString()]
  const el = document.getElementById('card-info-display')
  
  if (!card) {
    el.innerHTML = `<p class="no-data">Carta #${idx} – Sin datos en DB</p>`
    return
  }
  
  el.innerHTML = `
    <div class="data-item"><span class="data-key">🏙️ Ciudad</span><span class="data-val">${card.ciudad?.nombre || '--'}</span></div>
    <div class="data-item"><span class="data-key">🌍 País</span><span class="data-val">${card.pais?.nombre || '--'}</span></div>
    <div class="data-item"><span class="data-key">🏛️ Monumento</span><span class="data-val">${card.pais?.monumento || '--'}</span></div>
    <div class="data-item"><span class="data-key">📍 Provincia</span><span class="data-val">${card.provincia || '--'}</span></div>
    <div class="data-item"><span class="data-key">🎬 Película</span><span class="data-val">${card.pelicula || '--'}</span></div>
    <div class="data-item"><span class="data-key">🎭 Actor</span><span class="data-val">${card.actor || '--'}</span></div>
  `
}

function getCardIndex(suit, value) {
  const suitBase = SUIT_ORDER[suit].base
  const valNum = VALUE_ORDER[value]
  return suitBase + valNum
}

function selectMode(mode) {
  STATE.selectedMode = mode
  document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'))
  document.getElementById(`mode-${mode}`).classList.add('active')
}

function updateSendButton() {
  const btn = document.getElementById('btn-send')
  btn.disabled = !(STATE.selectedSuit && STATE.selectedValue)
}

// ============ ENVIAR CARTA ============
async function sendCard() {
  if (!STATE.selectedSuit || !STATE.selectedValue) return
  
  const idx = getCardIndex(STATE.selectedSuit, STATE.selectedValue)
  const card = STATE.cardsDB[idx.toString()] || {}
  const suit = SUIT_ORDER[STATE.selectedSuit]
  const cardCode = `${STATE.selectedValue}${STATE.selectedSuit}`
  
  // Construir payload según modo
  let payload = {
    type: 'card',
    c: cardCode,
    i: idx,
    m: STATE.selectedMode,
    pin: STATE.pin,
    t: Date.now(),
  }
  
  switch (STATE.selectedMode) {
    case 'ciudad':
      payload.data = card.ciudad || { nombre: `Carta ${idx}`, lat: 0, lng: 0 }
      break
    case 'pais':
      payload.data = card.pais || { nombre: 'Desconocido', monumento: '--', lat: 0, lng: 0 }
      break
    case 'provincia':
      payload.data = { provincia: card.provincia || 'Desconocida' }
      break
    case 'pelicula':
      payload.data = { pelicula: card.pelicula || 'Desconocida', actor: card.actor || '--' }
      break
  }
  
  await sendToFirebase(payload, 'send-status', 'card')
}

// ============ ENVIAR LIBRO ============
function showLibroMode(mode) {
  document.querySelectorAll('.libro-tab').forEach(t => t.classList.remove('active'))
  document.getElementById(`lt-${mode}`).classList.add('active')
  
  if (mode === 'texto') {
    document.getElementById('libro-texto-area').classList.remove('hidden')
    document.getElementById('libro-url-area').classList.add('hidden')
  } else {
    document.getElementById('libro-texto-area').classList.add('hidden')
    document.getElementById('libro-url-area').classList.remove('hidden')
  }
}

async function sendBook() {
  const isUrl = !document.getElementById('libro-url-area').classList.contains('hidden')
  
  let payload = {
    type: 'book',
    pin: STATE.pin,
    t: Date.now(),
  }
  
  if (isUrl) {
    const url = document.getElementById('libro-url').value.trim()
    if (!url) { showToast('Introduce una URL', 'error'); return }
    payload.url = url
  } else {
    const texto = document.getElementById('libro-texto').value.trim()
    if (!texto) { showToast('Escribe el texto', 'error'); return }
    payload.text = texto
  }
  
  await sendToFirebase(payload, 'libro-status', 'book')
}

// ============ FIREBASE SEND ============
async function sendToFirebase(payload, statusId, type) {
  const btn = type === 'card' ? document.getElementById('btn-send') : null
  const statusEl = document.getElementById(statusId)
  
  if (btn) btn.disabled = true
  statusEl.textContent = '⏳ Enviando...'
  statusEl.className = 'send-status'
  
  try {
    const res = await fetch(`${STATE.firebaseUrl}/magic/input.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
    
    if (res.ok) {
      STATE.lastSent = payload
      statusEl.textContent = '✓ Enviado correctamente'
      statusEl.className = 'send-status ok'
      showToast('⚡ Enviado al mago', 'ok')
      
      // Vibración haptica
      if (navigator.vibrate) navigator.vibrate([100, 50, 100])
      
      // Actualizar último tab
      updateLastTab()
    } else {
      throw new Error(`HTTP ${res.status}`)
    }
  } catch (e) {
    statusEl.textContent = '✗ Error al enviar'
    statusEl.className = 'send-status error'
    showToast('Error de conexión', 'error')
    console.error('[SPC] Error send:', e)
  }
  
  if (btn) {
    setTimeout(() => { btn.disabled = !(STATE.selectedSuit && STATE.selectedValue) }, 1000)
  }
  
  setTimeout(() => { statusEl.textContent = ''; statusEl.className = 'send-status' }, 4000)
}

// ============ TABS ============
function showTab(tab) {
  document.querySelectorAll('.tab-content').forEach(t => {
    t.classList.remove('active')
    t.classList.add('hidden')
  })
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'))
  
  document.getElementById(`tab-content-${tab}`).classList.remove('hidden')
  document.getElementById(`tab-content-${tab}`).classList.add('active')
  document.getElementById(`tab-${tab}`).classList.add('active')
  
  if (tab === 'ultimo') {
    loadLastInput()
    updateCardInfo()
  }
}

// ============ ÚLTIMO ENVIADO ============
async function loadLastInput() {
  try {
    const res = await fetch(`${STATE.firebaseUrl}/magic/input.json`)
    const data = await res.json()
    
    if (!data) {
      document.getElementById('ultimo-data').innerHTML = '<p class="no-data">Sin datos recientes</p>'
      return
    }
    
    let html = ''
    const ts = data.t ? new Date(data.t).toLocaleTimeString('es-ES') : '--'
    html += `<div class="data-item"><span class="data-key">⏰ Hora</span><span class="data-val">${ts}</span></div>`
    html += `<div class="data-item"><span class="data-key">📦 Tipo</span><span class="data-val">${data.type || '--'}</span></div>`
    
    if (data.type === 'card') {
      html += `<div class="data-item"><span class="data-key">🃏 Carta</span><span class="data-val">${data.c || '--'}</span></div>`
      html += `<div class="data-item"><span class="data-key">📍 Modo</span><span class="data-val">${data.m || '--'}</span></div>`
      if (data.data) {
        const d = data.data
        if (d.nombre) html += `<div class="data-item"><span class="data-key">📌</span><span class="data-val">${d.nombre}</span></div>`
        if (d.monumento) html += `<div class="data-item"><span class="data-key">🏛️</span><span class="data-val">${d.monumento}</span></div>`
        if (d.pelicula) html += `<div class="data-item"><span class="data-key">🎬</span><span class="data-val">${d.pelicula}</span></div>`
        if (d.actor) html += `<div class="data-item"><span class="data-key">🎭</span><span class="data-val">${d.actor}</span></div>`
        if (d.provincia) html += `<div class="data-item"><span class="data-key">📍</span><span class="data-val">${d.provincia}</span></div>`
        if (d.lat != null) html += `<div class="data-item"><span class="data-key">🌐</span><span class="data-val">${d.lat} / ${d.lng}</span></div>`
      }
    } else if (data.type === 'book') {
      if (data.url) html += `<div class="data-item"><span class="data-key">🔗 URL</span><span class="data-val" style="word-break:break-all;font-size:11px;">${data.url}</span></div>`
      if (data.text) html += `<div class="data-item"><span class="data-key">📝 Texto</span><span class="data-val" style="font-size:11px;">${data.text.substring(0, 100)}...</span></div>`
    }
    
    document.getElementById('ultimo-data').innerHTML = html
  } catch (e) {
    document.getElementById('ultimo-data').innerHTML = '<p class="no-data">Error al cargar</p>'
  }
}

function updateLastTab() {
  if (STATE.lastSent) {
    loadLastInput()
  }
}

// ============ TOAST ============
let toastTimeout = null

function showToast(msg, type = '') {
  const toast = document.getElementById('toast')
  toast.textContent = msg
  toast.className = `toast ${type}`
  
  if (toastTimeout) clearTimeout(toastTimeout)
  toastTimeout = setTimeout(() => {
    toast.classList.add('hidden')
  }, 3000)
}
