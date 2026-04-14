/**
 * SPC – Sistema Profesional de Conexión
 * app-admin.js – Lógica Panel Administración
 */

// ============ ESTADO ============
const ADMIN = {
  firebaseUrl: '',
  cardsDB: {},
  currentCardIdx: null,
  pollInterval: null,
}

// ============ INIT ============
window.addEventListener('DOMContentLoaded', () => {
  loadStoredFirebase()
  populateCardSelect()
  startPoll()
})

function loadStoredFirebase() {
  const stored = localStorage.getItem('spc_firebase_url')
  if (stored) {
    ADMIN.firebaseUrl = stored
    document.getElementById('adm-firebase-url').value = stored
    updateAdminStatus(true, 'Firebase configurado')
    loadConfig()
    loadCards()
  } else {
    updateAdminStatus(false, 'Firebase no configurado')
  }
}

// ============ FIREBASE CONFIG ============
function saveFirebaseUrl() {
  const url = document.getElementById('adm-firebase-url').value.trim().replace(/\/$/, '')
  if (!url) {
    setStatus('firebase-status', 'Introduce una URL válida', 'error')
    return
  }
  ADMIN.firebaseUrl = url
  localStorage.setItem('spc_firebase_url', url)
  setStatus('firebase-status', '✓ URL guardada correctamente', 'ok')
  updateAdminStatus(true, 'Firebase configurado')
  loadConfig()
  loadCards()
}

async function initFirebase() {
  if (!ADMIN.firebaseUrl) {
    setStatus('firebase-status', 'Primero guarda la URL de Firebase', 'error')
    return
  }
  
  setStatus('firebase-status', '⏳ Inicializando...', '')
  
  try {
    const res = await fetch('/api/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ firebaseUrl: ADMIN.firebaseUrl })
    })
    
    // Si el endpoint API no está disponible, inicializar directamente
    if (!res.ok || res.status === 500) {
      await initFirebaseDirect()
      return
    }
    
    const data = await res.json()
    if (data.ok) {
      setStatus('firebase-status', '✓ Firebase inicializado con 52 cartas', 'ok')
      loadConfig()
      loadCards()
    }
  } catch {
    await initFirebaseDirect()
  }
}

async function initFirebaseDirect() {
  try {
    // Config
    await fetch(`${ADMIN.firebaseUrl}/magic/config.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '1234', mode: 'live' })
    })
    
    // Input idle
    await fetch(`${ADMIN.firebaseUrl}/magic/input.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'idle', t: Date.now() })
    })
    
    // Cargar cards del sistema
    const cardsRes = await fetch('/api/cards')
    let cards = {}
    if (cardsRes.ok) {
      const existing = await cardsRes.json()
      if (existing && Object.keys(existing).length > 0) {
        cards = existing
      }
    }
    
    if (Object.keys(cards).length === 0) {
      cards = getDefaultCards()
    }
    
    await fetch(`${ADMIN.firebaseUrl}/magic/cards.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cards)
    })
    
    setStatus('firebase-status', '✓ Firebase inicializado correctamente', 'ok')
    loadConfig()
    loadCards()
  } catch (e) {
    setStatus('firebase-status', '✗ Error: ' + e.message, 'error')
  }
}

// ============ CONFIG / SEGURIDAD ============
async function loadConfig() {
  if (!ADMIN.firebaseUrl) return
  try {
    const res = await fetch(`${ADMIN.firebaseUrl}/magic/config.json`)
    const cfg = await res.json()
    if (cfg) {
      document.getElementById('adm-pin').value = cfg.pin || ''
      const modeSelect = document.getElementById('adm-mode')
      if (cfg.mode) modeSelect.value = cfg.mode
    }
  } catch (e) {
    console.warn('[Admin] No se pudo cargar config')
  }
}

async function updatePin() {
  const newPin = document.getElementById('adm-new-pin').value.trim()
  if (newPin.length < 4) {
    setStatus('security-status', 'El PIN debe tener al menos 4 dígitos', 'error')
    return
  }
  
  try {
    const res = await fetch(`${ADMIN.firebaseUrl}/magic/config/pin.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newPin)
    })
    if (res.ok) {
      document.getElementById('adm-pin').value = newPin
      document.getElementById('adm-new-pin').value = ''
      setStatus('security-status', '✓ PIN actualizado', 'ok')
      // Limpiar PIN guardado en localStorage para forzar nueva autenticación
      localStorage.removeItem('spc_pin_validated')
    }
  } catch (e) {
    setStatus('security-status', '✗ Error al actualizar PIN', 'error')
  }
}

async function updateMode() {
  const mode = document.getElementById('adm-mode').value
  try {
    const res = await fetch(`${ADMIN.firebaseUrl}/magic/config/mode.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(mode)
    })
    if (res.ok) {
      setStatus('security-status', `✓ Modo cambiado a: ${mode}`, 'ok')
    }
  } catch (e) {
    setStatus('security-status', '✗ Error al cambiar modo', 'error')
  }
}

// ============ CARDS DB ============
async function loadCards() {
  if (!ADMIN.firebaseUrl) return
  try {
    const res = await fetch(`${ADMIN.firebaseUrl}/magic/cards.json`)
    ADMIN.cardsDB = await res.json() || {}
    populateCardSelect()
    console.log('[Admin] Cartas cargadas:', Object.keys(ADMIN.cardsDB).length)
  } catch (e) {
    console.warn('[Admin] Error cargando cartas')
  }
}

function populateCardSelect() {
  const select = document.getElementById('adm-card-select')
  select.innerHTML = '<option value="">-- Selecciona --</option>'
  
  const suits = ['S', 'H', 'C', 'D']
  const suitNames = { S: '♠ Spades', H: '♥ Hearts', C: '♣ Clubs', D: '♦ Diamonds' }
  const values = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']
  const suitBase = { S: 0, H: 13, C: 26, D: 39 }
  const valueNum = { A: 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10, J: 11, Q: 12, K: 13 }
  
  suits.forEach(suit => {
    const group = document.createElement('optgroup')
    group.label = suitNames[suit]
    values.forEach(val => {
      const idx = suitBase[suit] + valueNum[val]
      const opt = document.createElement('option')
      opt.value = idx
      opt.textContent = `#${idx} – ${val}${suit === 'H' || suit === 'D' ? '♥♦'[suit === 'D' ? 1 : 0] : suit === 'S' ? '♠' : '♣'}`
      
      // Verificar si tiene datos
      if (ADMIN.cardsDB[idx.toString()]) {
        opt.textContent += ` ✓`
      }
      group.appendChild(opt)
    })
    select.appendChild(group)
  })
}

function loadCardData() {
  const idx = document.getElementById('adm-card-select').value
  if (!idx) {
    document.getElementById('card-editor').classList.add('hidden')
    return
  }
  
  ADMIN.currentCardIdx = idx
  const card = ADMIN.cardsDB[idx] || {}
  
  document.getElementById('ed-ciudad-nombre').value = card.ciudad?.nombre || ''
  document.getElementById('ed-ciudad-lat').value = card.ciudad?.lat || ''
  document.getElementById('ed-ciudad-lng').value = card.ciudad?.lng || ''
  document.getElementById('ed-pais-nombre').value = card.pais?.nombre || ''
  document.getElementById('ed-pais-monumento').value = card.pais?.monumento || ''
  document.getElementById('ed-pais-lat').value = card.pais?.lat || ''
  document.getElementById('ed-pais-lng').value = card.pais?.lng || ''
  document.getElementById('ed-provincia').value = card.provincia || ''
  document.getElementById('ed-pelicula').value = card.pelicula || ''
  document.getElementById('ed-actor').value = card.actor || ''
  
  document.getElementById('card-editor').classList.remove('hidden')
}

async function saveCardData() {
  const idx = ADMIN.currentCardIdx
  if (!idx) return
  
  const cardData = {
    ciudad: {
      nombre: document.getElementById('ed-ciudad-nombre').value.trim(),
      lat: parseFloat(document.getElementById('ed-ciudad-lat').value) || 0,
      lng: parseFloat(document.getElementById('ed-ciudad-lng').value) || 0,
    },
    pais: {
      nombre: document.getElementById('ed-pais-nombre').value.trim(),
      monumento: document.getElementById('ed-pais-monumento').value.trim(),
      lat: parseFloat(document.getElementById('ed-pais-lat').value) || 0,
      lng: parseFloat(document.getElementById('ed-pais-lng').value) || 0,
    },
    provincia: document.getElementById('ed-provincia').value.trim(),
    pelicula: document.getElementById('ed-pelicula').value.trim(),
    actor: document.getElementById('ed-actor').value.trim(),
  }
  
  try {
    const res = await fetch(`${ADMIN.firebaseUrl}/magic/cards/${idx}.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cardData)
    })
    
    if (res.ok) {
      ADMIN.cardsDB[idx] = cardData
      setStatus('card-save-status', '✓ Carta guardada en Firebase', 'ok')
      populateCardSelect()
    }
  } catch (e) {
    setStatus('card-save-status', '✗ Error al guardar', 'error')
  }
}

// ============ MONITOR ============
async function pollInput() {
  if (!ADMIN.firebaseUrl) return
  try {
    const res = await fetch(`${ADMIN.firebaseUrl}/magic/input.json`)
    const data = await res.json()
    
    if (!data || data.type === 'idle') {
      document.getElementById('admin-monitor').innerHTML = '<p class="no-data">Sistema en espera...</p>'
      return
    }
    
    const ts = data.t ? new Date(data.t).toLocaleTimeString('es-ES') : '--'
    const existing = document.getElementById('admin-monitor')
    
    const newEvent = document.createElement('div')
    newEvent.className = 'monitor-event'
    newEvent.innerHTML = `
      <span class="event-time">${ts}</span>
      <span class="event-type">${data.type?.toUpperCase() || '?'}</span>
      <span class="event-data">${formatEventData(data)}</span>
    `
    
    // Insertar al principio
    if (existing.querySelector('.no-data')) {
      existing.innerHTML = ''
    }
    existing.insertBefore(newEvent, existing.firstChild)
    
    // Mantener máximo 20 eventos
    while (existing.children.length > 20) {
      existing.removeChild(existing.lastChild)
    }
    
  } catch (e) {
    console.warn('[Admin] Poll error')
  }
}

function formatEventData(data) {
  if (data.type === 'card') {
    return `${data.c || '--'} · ${data.m || '--'} · ${JSON.stringify(data.data || {}).substring(0, 60)}`
  } else if (data.type === 'book') {
    return data.url ? `URL: ${data.url.substring(0, 60)}` : `Texto: ${(data.text || '').substring(0, 60)}`
  }
  return JSON.stringify(data).substring(0, 80)
}

function startPoll() {
  ADMIN.pollInterval = setInterval(pollInput, 5000)
}

// ============ EXPORT / IMPORT ============
async function exportCards() {
  const cards = ADMIN.cardsDB
  if (Object.keys(cards).length === 0) {
    await loadCards()
  }
  
  const json = JSON.stringify(cards, null, 2)
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `spc-cards-${new Date().toISOString().split('T')[0]}.json`
  a.click()
  URL.revokeObjectURL(url)
}

function importCards(event) {
  const file = event.target.files[0]
  if (!file) return
  
  const reader = new FileReader()
  reader.onload = async (e) => {
    try {
      const cards = JSON.parse(e.target.result)
      
      if (typeof cards !== 'object' || Object.keys(cards).length === 0) {
        alert('Formato inválido')
        return
      }
      
      if (!confirm(`Importar ${Object.keys(cards).length} cartas? Esto sobreescribirá los datos actuales.`)) return
      
      const res = await fetch(`${ADMIN.firebaseUrl}/magic/cards.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cards)
      })
      
      if (res.ok) {
        ADMIN.cardsDB = cards
        populateCardSelect()
        alert('✓ Cartas importadas correctamente')
      }
    } catch (err) {
      alert('Error al importar: ' + err.message)
    }
  }
  reader.readAsText(file)
}

// ============ UTILS ============
function setStatus(id, msg, type) {
  const el = document.getElementById(id)
  if (!el) return
  el.textContent = msg
  el.className = `admin-status-msg ${type}`
  if (type !== '') setTimeout(() => { el.textContent = ''; el.className = 'admin-status-msg' }, 4000)
}

function updateAdminStatus(connected, msg) {
  const dot = document.getElementById('admin-status-dot')
  const text = document.getElementById('admin-status-text')
  if (dot) dot.className = `status-dot ${connected ? 'connected' : 'error'}`
  if (text) text.textContent = msg
}

// ============ CARDS DEFAULT (fallback) ============
function getDefaultCards() {
  // Datos mínimos por si la API no está disponible
  const data = {}
  for (let i = 1; i <= 52; i++) {
    data[i] = {
      ciudad: { nombre: `Ciudad ${i}`, lat: 0, lng: 0 },
      pais: { nombre: `País ${i}`, monumento: `Monumento ${i}`, lat: 0, lng: 0 },
      provincia: `Provincia ${i}`,
      pelicula: `Película ${i}`,
      actor: `Actor ${i}`
    }
  }
  return data
}
