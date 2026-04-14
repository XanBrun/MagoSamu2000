import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { serveStatic } from 'hono/cloudflare-workers'

const app = new Hono()

// CORS para PWA
app.use('*', cors({
  origin: '*',
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization'],
}))

// Servir archivos estáticos
app.use('/static/*', serveStatic({ root: './public' }))
app.use('/icons/*', serveStatic({ root: './public' }))
app.use('/manifest.json', serveStatic({ root: './public' }))
app.use('/sw.js', serveStatic({ root: './public' }))

// ========================
// RUTAS PRINCIPALES
// ========================

// PWA Cómplice
app.get('/', (c) => {
  return c.html(getComplicePage())
})

// Panel Admin
app.get('/admin', (c) => {
  return c.html(getAdminPage())
})

// Vista Monitor (solo lectura - para monitorear desde PC)
app.get('/monitor', (c) => {
  return c.html(getMonitorPage())
})

// ========================
// API PROXY FIREBASE
// ========================

// Proxy: leer /input
app.get('/api/input', async (c) => {
  const fb = getFirebaseUrl(c)
  if (!fb) return c.json({ error: 'Firebase no configurado' }, 500)
  try {
    const res = await fetch(`${fb}/magic/input.json`)
    const data = await res.json()
    return c.json(data)
  } catch (e) {
    return c.json({ error: 'Error Firebase' }, 500)
  }
})

// Proxy: escribir /input
app.post('/api/input', async (c) => {
  const fb = getFirebaseUrl(c)
  if (!fb) return c.json({ error: 'Firebase no configurado' }, 500)
  try {
    const body = await c.req.json()
    const res = await fetch(`${fb}/magic/input.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
    const data = await res.json()
    return c.json({ ok: true, data })
  } catch (e) {
    return c.json({ error: 'Error Firebase' }, 500)
  }
})

// Proxy: leer config
app.get('/api/config', async (c) => {
  const fb = getFirebaseUrl(c)
  if (!fb) return c.json({ error: 'Firebase no configurado' }, 500)
  try {
    const res = await fetch(`${fb}/magic/config.json`)
    const data = await res.json()
    return c.json(data)
  } catch (e) {
    return c.json({ error: 'Error Firebase' }, 500)
  }
})

// Proxy: actualizar config
app.post('/api/config', async (c) => {
  const fb = getFirebaseUrl(c)
  if (!fb) return c.json({ error: 'Firebase no configurado' }, 500)
  try {
    const body = await c.req.json()
    const res = await fetch(`${fb}/magic/config.json`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
    const data = await res.json()
    return c.json({ ok: true, data })
  } catch (e) {
    return c.json({ error: 'Error Firebase' }, 500)
  }
})

// Proxy: leer cartas
app.get('/api/cards', async (c) => {
  const fb = getFirebaseUrl(c)
  if (!fb) return c.json({ error: 'Firebase no configurado' }, 500)
  try {
    const res = await fetch(`${fb}/magic/cards.json`)
    const data = await res.json()
    return c.json(data)
  } catch (e) {
    return c.json({ error: 'Error Firebase' }, 500)
  }
})

// Proxy: escribir cartas completo
app.post('/api/cards', async (c) => {
  const fb = getFirebaseUrl(c)
  if (!fb) return c.json({ error: 'Firebase no configurado' }, 500)
  try {
    const body = await c.req.json()
    const res = await fetch(`${fb}/magic/cards.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
    const data = await res.json()
    return c.json({ ok: true, data })
  } catch (e) {
    return c.json({ error: 'Error Firebase' }, 500)
  }
})

// Validar PIN
app.post('/api/validate-pin', async (c) => {
  const fb = getFirebaseUrl(c)
  if (!fb) return c.json({ error: 'Firebase no configurado' }, 500)
  try {
    const { pin } = await c.req.json()
    const res = await fetch(`${fb}/magic/config/pin.json`)
    const storedPin = await res.json()
    return c.json({ valid: pin === storedPin })
  } catch (e) {
    return c.json({ error: 'Error Firebase' }, 500)
  }
})

// Inicializar estructura Firebase
app.post('/api/init', async (c) => {
  const fb = getFirebaseUrl(c)
  if (!fb) return c.json({ error: 'Firebase no configurado' }, 500)
  try {
    const initialCards = getInitialCards()
    // Escribir estructura inicial
    await fetch(`${fb}/magic/config.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '1234', mode: 'live' })
    })
    await fetch(`${fb}/magic/cards.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(initialCards)
    })
    await fetch(`${fb}/magic/input.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'idle', t: Date.now() })
    })
    return c.json({ ok: true, message: 'Firebase inicializado correctamente' })
  } catch (e) {
    return c.json({ error: 'Error inicializando Firebase' }, 500)
  }
})

// Helper: obtener URL Firebase desde env o header
function getFirebaseUrl(c: any): string | null {
  // 1. Desde variables de entorno del worker (producción)
  const env = c.env?.FIREBASE_URL
  if (env) return env.replace(/\/$/, '')
  
  // 2. Desde header X-Firebase-URL (enviado por el cliente)
  const header = c.req.header('X-Firebase-URL')
  if (header) return header.replace(/\/$/, '')
  
  // 3. Desde query param ?fb=URL (fallback)
  const param = c.req.query('fb')
  if (param) return decodeURIComponent(param).replace(/\/$/, '')
  
  return null
}

// ========================
// DATOS INICIALES CARTAS (52 cartas Bicycle)
// ========================
function getInitialCards(): Record<string, any> {
  const cards: Record<string, any> = {}
  
  const cities = [
    { nombre: 'Tokio', lat: 35.68, lng: 139.69 },
    { nombre: 'Nueva York', lat: 40.71, lng: -74.01 },
    { nombre: 'Londres', lat: 51.51, lng: -0.13 },
    { nombre: 'París', lat: 48.85, lng: 2.35 },
    { nombre: 'Sídney', lat: -33.87, lng: 151.21 },
    { nombre: 'Dubái', lat: 25.20, lng: 55.27 },
    { nombre: 'Moscú', lat: 55.75, lng: 37.62 },
    { nombre: 'Ciudad de México', lat: 19.43, lng: -99.13 },
    { nombre: 'Mumbai', lat: 19.08, lng: 72.88 },
    { nombre: 'São Paulo', lat: -23.55, lng: -46.63 },
    { nombre: 'El Cairo', lat: 30.04, lng: 31.24 },
    { nombre: 'Roma', lat: 41.90, lng: 12.50 },
    { nombre: 'Berlín', lat: 52.52, lng: 13.40 },
    { nombre: 'Toronto', lat: 43.65, lng: -79.38 },
    { nombre: 'Buenos Aires', lat: -34.60, lng: -58.38 },
    { nombre: 'Ámsterdam', lat: 52.37, lng: 4.90 },
    { nombre: 'Seúl', lat: 37.57, lng: 126.98 },
    { nombre: 'Estambul', lat: 41.01, lng: 28.96 },
    { nombre: 'Bangkok', lat: 13.76, lng: 100.50 },
    { nombre: 'Lagos', lat: 6.45, lng: 3.40 },
    { nombre: 'Chicago', lat: 41.88, lng: -87.63 },
    { nombre: 'Shanghái', lat: 31.23, lng: 121.47 },
    { nombre: 'Los Ángeles', lat: 34.05, lng: -118.24 },
    { nombre: 'Madrid', lat: 40.42, lng: -3.70 },
    { nombre: 'Barcelona', lat: 41.39, lng: 2.15 },
    { nombre: 'Viena', lat: 48.21, lng: 16.37 },
    { nombre: 'Ámsterdam', lat: 52.37, lng: 4.90 },
    { nombre: 'Lisboa', lat: 38.72, lng: -9.14 },
    { nombre: 'Praga', lat: 50.08, lng: 14.44 },
    { nombre: 'Varsovia', lat: 52.23, lng: 21.01 },
    { nombre: 'Helsinki', lat: 60.17, lng: 24.94 },
    { nombre: 'Oslo', lat: 59.91, lng: 10.75 },
    { nombre: 'Copenhague', lat: 55.68, lng: 12.57 },
    { nombre: 'Estocolmo', lat: 59.33, lng: 18.07 },
    { nombre: 'Zúrich', lat: 47.38, lng: 8.54 },
    { nombre: 'Bruselas', lat: 50.85, lng: 4.35 },
    { nombre: 'Atenas', lat: 37.98, lng: 23.73 },
    { nombre: 'Budapest', lat: 47.50, lng: 19.04 },
    { nombre: 'Bucarest', lat: 44.43, lng: 26.10 },
    { nombre: 'Belgrado', lat: 44.80, lng: 20.47 },
    { nombre: 'Kiev', lat: 50.45, lng: 30.52 },
    { nombre: 'Bagdad', lat: 33.34, lng: 44.40 },
    { nombre: 'Karachi', lat: 24.86, lng: 67.01 },
    { nombre: 'Dhaka', lat: 23.78, lng: 90.40 },
    { nombre: 'Manila', lat: 14.60, lng: 120.98 },
    { nombre: 'Yakarta', lat: -6.21, lng: 106.85 },
    { nombre: 'Nairobi', lat: -1.29, lng: 36.82 },
    { nombre: 'Johannesburgo', lat: -26.20, lng: 28.04 },
    { nombre: 'Casablanca', lat: 33.59, lng: -7.62 },
    { nombre: 'Accra', lat: 5.56, lng: -0.20 },
    { nombre: 'Bogotá', lat: 4.71, lng: -74.07 },
    { nombre: 'Lima', lat: -12.05, lng: -77.04 },
  ]
  
  const countries = [
    { nombre: 'Japón', monumento: 'Monte Fuji', lat: 35.36, lng: 138.73 },
    { nombre: 'Estados Unidos', monumento: 'Estatua de la Libertad', lat: 40.69, lng: -74.04 },
    { nombre: 'Reino Unido', monumento: 'Big Ben', lat: 51.50, lng: -0.12 },
    { nombre: 'Francia', monumento: 'Torre Eiffel', lat: 48.86, lng: 2.29 },
    { nombre: 'Australia', monumento: 'Ópera de Sídney', lat: -33.86, lng: 151.22 },
    { nombre: 'Emiratos Árabes', monumento: 'Burj Khalifa', lat: 25.19, lng: 55.27 },
    { nombre: 'Rusia', monumento: 'Kremlin', lat: 55.75, lng: 37.62 },
    { nombre: 'México', monumento: 'Chichen Itzá', lat: 20.68, lng: -88.57 },
    { nombre: 'India', monumento: 'Taj Mahal', lat: 27.17, lng: 78.04 },
    { nombre: 'Brasil', monumento: 'Cristo Redentor', lat: -22.95, lng: -43.21 },
    { nombre: 'Egipto', monumento: 'Pirámides de Giza', lat: 29.98, lng: 31.13 },
    { nombre: 'Italia', monumento: 'Coliseo', lat: 41.89, lng: 12.49 },
    { nombre: 'Alemania', monumento: 'Puerta de Brandeburgo', lat: 52.52, lng: 13.38 },
    { nombre: 'Canadá', monumento: 'Cataratas del Niágara', lat: 43.09, lng: -79.07 },
    { nombre: 'Argentina', monumento: 'Cataratas del Iguazú', lat: -25.69, lng: -54.44 },
    { nombre: 'Países Bajos', monumento: 'Rijksmuseum', lat: 52.36, lng: 4.89 },
    { nombre: 'Corea del Sur', monumento: 'Gyeongbokgung', lat: 37.58, lng: 126.98 },
    { nombre: 'Turquía', monumento: 'Santa Sofía', lat: 41.01, lng: 28.98 },
    { nombre: 'Tailandia', monumento: 'Gran Palacio', lat: 13.75, lng: 100.49 },
    { nombre: 'Nigeria', monumento: 'Roca Zuma', lat: 8.97, lng: 7.06 },
    { nombre: 'Estados Unidos', monumento: 'Torre Willis', lat: 41.88, lng: -87.64 },
    { nombre: 'China', monumento: 'Gran Muralla', lat: 40.43, lng: 116.57 },
    { nombre: 'Estados Unidos', monumento: 'Cartel Hollywood', lat: 34.13, lng: -118.32 },
    { nombre: 'España', monumento: 'Sagrada Familia', lat: 41.40, lng: 2.17 },
    { nombre: 'España', monumento: 'Sagrada Familia', lat: 41.40, lng: 2.17 },
    { nombre: 'Austria', monumento: 'Palacio Belvedere', lat: 48.19, lng: 16.38 },
    { nombre: 'Países Bajos', monumento: 'Molinos de Kinderdijk', lat: 51.88, lng: 4.63 },
    { nombre: 'Portugal', monumento: 'Torre de Belém', lat: 38.69, lng: -9.22 },
    { nombre: 'República Checa', monumento: 'Puente Carlos', lat: 50.09, lng: 14.41 },
    { nombre: 'Polonia', monumento: 'Castillo de Wawel', lat: 50.05, lng: 19.94 },
    { nombre: 'Finlandia', monumento: 'Catedral de Helsinki', lat: 60.17, lng: 24.95 },
    { nombre: 'Noruega', monumento: 'Fiordo de Geiranger', lat: 62.10, lng: 7.20 },
    { nombre: 'Dinamarca', monumento: 'La Sirenita', lat: 55.69, lng: 12.60 },
    { nombre: 'Suecia', monumento: 'Palacio Real', lat: 59.33, lng: 18.07 },
    { nombre: 'Suiza', monumento: 'Cernícalo Grande', lat: 46.55, lng: 7.98 },
    { nombre: 'Bélgica', monumento: 'Manneken Pis', lat: 50.84, lng: 4.35 },
    { nombre: 'Grecia', monumento: 'Partenón', lat: 37.97, lng: 23.73 },
    { nombre: 'Hungría', monumento: 'Parlamento', lat: 47.51, lng: 19.05 },
    { nombre: 'Rumanía', monumento: 'Castillo de Bran', lat: 45.52, lng: 25.37 },
    { nombre: 'Serbia', monumento: 'Fortaleza de Kalemegdan', lat: 44.82, lng: 20.45 },
    { nombre: 'Ucrania', monumento: 'Monasterio de las Cuevas', lat: 50.43, lng: 30.56 },
    { nombre: 'Irak', monumento: 'Zigurat de Ur', lat: 30.96, lng: 46.10 },
    { nombre: 'Pakistán', monumento: 'Mezquita de Badshahi', lat: 31.59, lng: 74.31 },
    { nombre: 'Bangladés', monumento: 'Mezquita de Lalbagh', lat: 23.72, lng: 90.39 },
    { nombre: 'Filipinas', monumento: 'Palacio de Malacañan', lat: 14.65, lng: 120.99 },
    { nombre: 'Indonesia', monumento: 'Borobudur', lat: -7.61, lng: 110.20 },
    { nombre: 'Kenia', monumento: 'Parque Masai Mara', lat: -1.51, lng: 35.14 },
    { nombre: 'Sudáfrica', monumento: 'Table Mountain', lat: -33.96, lng: 18.40 },
    { nombre: 'Marruecos', monumento: 'Mezquita Hassan II', lat: 33.61, lng: -7.63 },
    { nombre: 'Ghana', monumento: 'Castillo de Elmina', lat: 5.08, lng: -1.35 },
    { nombre: 'Colombia', monumento: 'Ciudad Perdida', lat: 11.04, lng: -73.93 },
    { nombre: 'Perú', monumento: 'Machu Picchu', lat: -13.16, lng: -72.54 },
  ]
  
  const provinces = [
    'Álava','Albacete','Alicante','Almería','Asturias','Ávila','Badajoz',
    'Barcelona','Burgos','Cáceres','Cádiz','Cantabria','Castellón','Ciudad Real',
    'Córdoba','Cuenca','Gerona','Granada','Guadalajara','Guipúzcoa','Huelva',
    'Huesca','Jaén','La Rioja','Las Palmas','León','Lérida','Lugo','Madrid',
    'Málaga','Murcia','Navarra','Orense','Palencia','Pontevedra','Salamanca',
    'Santa Cruz de Tenerife','Segovia','Sevilla','Soria','Tarragona','Teruel',
    'Toledo','Valencia','Valladolid','Vizcaya','Zamora','Zaragoza','Ceuta','Melilla','Baleares','Palencia'
  ]
  
  const movies = [
    { pelicula: 'El Padrino', actor: 'Marlon Brando' },
    { pelicula: 'Titanic', actor: 'Leonardo DiCaprio' },
    { pelicula: 'Matrix', actor: 'Keanu Reeves' },
    { pelicula: 'El Rey León', actor: 'James Earl Jones' },
    { pelicula: 'Gladiator', actor: 'Russell Crowe' },
    { pelicula: 'Forrest Gump', actor: 'Tom Hanks' },
    { pelicula: 'Pulp Fiction', actor: 'John Travolta' },
    { pelicula: 'El Señor de los Anillos', actor: 'Elijah Wood' },
    { pelicula: 'Star Wars', actor: 'Harrison Ford' },
    { pelicula: 'Jurassic Park', actor: 'Sam Neill' },
    { pelicula: 'El Silencio de los Corderos', actor: 'Anthony Hopkins' },
    { pelicula: 'Braveheart', actor: 'Mel Gibson' },
    { pelicula: 'Terminator 2', actor: 'Arnold Schwarzenegger' },
    { pelicula: 'Indiana Jones', actor: 'Harrison Ford' },
    { pelicula: 'El Exorcista', actor: 'Linda Blair' },
    { pelicula: 'Schindler\'s List', actor: 'Liam Neeson' },
    { pelicula: 'Avatar', actor: 'Sam Worthington' },
    { pelicula: 'Los Vengadores', actor: 'Robert Downey Jr.' },
    { pelicula: 'Batman Begins', actor: 'Christian Bale' },
    { pelicula: 'El Caballero Oscuro', actor: 'Heath Ledger' },
    { pelicula: 'Interstellar', actor: 'Matthew McConaughey' },
    { pelicula: 'Inception', actor: 'Leonardo DiCaprio' },
    { pelicula: 'El Gran Gatsby', actor: 'Leonardo DiCaprio' },
    { pelicula: 'Casablanca', actor: 'Humphrey Bogart' },
    { pelicula: 'Lo que el viento se llevó', actor: 'Clark Gable' },
    { pelicula: 'Ben-Hur', actor: 'Charlton Heston' },
    { pelicula: 'Lawrence de Arabia', actor: 'Peter O\'Toole' },
    { pelicula: 'El Puente sobre el Río Kwai', actor: 'Alec Guinness' },
    { pelicula: '2001: Una Odisea del Espacio', actor: 'Keir Dullea' },
    { pelicula: 'Apocalypse Now', actor: 'Marlon Brando' },
    { pelicula: 'Alien', actor: 'Sigourney Weaver' },
    { pelicula: 'Blade Runner', actor: 'Harrison Ford' },
    { pelicula: 'E.T.', actor: 'Henry Thomas' },
    { pelicula: 'Volver al Futuro', actor: 'Michael J. Fox' },
    { pelicula: 'Top Gun', actor: 'Tom Cruise' },
    { pelicula: 'Rain Man', actor: 'Dustin Hoffman' },
    { pelicula: 'El Silencio de los Inocentes', actor: 'Jodie Foster' },
    { pelicula: 'Philadelphia', actor: 'Tom Hanks' },
    { pelicula: 'Seven', actor: 'Brad Pitt' },
    { pelicula: 'Fight Club', actor: 'Brad Pitt' },
    { pelicula: 'American Beauty', actor: 'Kevin Spacey' },
    { pelicula: 'Gladiator II', actor: 'Paul Mescal' },
    { pelicula: 'Oppenheimer', actor: 'Cillian Murphy' },
    { pelicula: 'Barbie', actor: 'Margot Robbie' },
    { pelicula: 'Dune', actor: 'Timothée Chalamet' },
    { pelicula: 'Top Gun: Maverick', actor: 'Tom Cruise' },
    { pelicula: 'Spider-Man: No Way Home', actor: 'Tom Holland' },
    { pelicula: 'Elvis', actor: 'Austin Butler' },
    { pelicula: 'El Mentalista', actor: 'Simon Baker' },
    { pelicula: 'Now You See Me', actor: 'Jesse Eisenberg' },
    { pelicula: 'El Prestidigitador', actor: 'Christian Bale' },
    { pelicula: 'Houdini', actor: 'Tony Curtis' },
  ]
  
  for (let i = 1; i <= 52; i++) {
    const idx = i - 1
    cards[i.toString()] = {
      ciudad: cities[idx] || cities[idx % cities.length],
      pais: countries[idx] || countries[idx % countries.length],
      provincia: provinces[idx] || provinces[idx % provinces.length],
      pelicula: movies[idx]?.pelicula || 'Desconocida',
      actor: movies[idx]?.actor || 'Desconocido',
    }
  }
  
  return cards
}

// ========================
// PÁGINAS HTML
// ========================

function getComplicePage(): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
<title>SPC – Cómplice</title>
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="SPC Cómplice">
<meta name="theme-color" content="#0a0a0f">
<link rel="manifest" href="/manifest.json">
<link rel="apple-touch-icon" href="/icons/icon-192.png">
<link rel="stylesheet" href="/static/style.css">
</head>
<body class="complice-body">

<!-- SPLASH / PIN -->
<div id="pin-screen" class="screen active">
  <div class="pin-container">
    <div class="logo-area">
      <div class="logo-icon">🎩</div>
      <h1 class="logo-title">SPC</h1>
      <p class="logo-sub">Sistema Profesional de Conexión</p>
    </div>
    <div class="pin-form">
      <label class="pin-label">CÓDIGO DE ACCESO</label>
      <div class="pin-input-wrap">
        <input type="password" id="pin-input" class="pin-input" maxlength="8" placeholder="••••" inputmode="numeric">
        <button class="pin-show-btn" onclick="togglePin()">👁</button>
      </div>
      <div id="firebase-url-row" class="firebase-url-row">
        <label class="pin-label" style="font-size:10px;margin-top:12px;">FIREBASE URL (solo primer uso)</label>
        <input type="text" id="fb-url-input" class="pin-input" style="font-size:11px;" placeholder="https://xxx-default-rtdb.firebaseio.com">
      </div>
      <button class="btn-primary" onclick="validatePin()">ENTRAR</button>
      <div id="pin-error" class="pin-error hidden">PIN incorrecto</div>
    </div>
  </div>
</div>

<!-- MAIN APP -->
<div id="main-screen" class="screen hidden">
  
  <!-- HEADER -->
  <header class="app-header">
    <div class="header-left">
      <div class="status-dot" id="status-dot"></div>
      <span class="header-title">SPC</span>
    </div>
    <div class="header-right">
      <span id="mode-badge" class="mode-badge">LIVE</span>
      <button class="header-btn" onclick="logout()">✕</button>
    </div>
  </header>

  <!-- TABS -->
  <nav class="tabs-nav">
    <button class="tab-btn active" onclick="showTab('cartas')" id="tab-cartas">🃏 Cartas</button>
    <button class="tab-btn" onclick="showTab('libro')" id="tab-libro">📚 Libro</button>
    <button class="tab-btn" onclick="showTab('ultimo')" id="tab-ultimo">⚡ Último</button>
  </nav>

  <!-- TAB CARTAS -->
  <section id="tab-content-cartas" class="tab-content active">
    
    <!-- SELECTOR PALO -->
    <div class="section-card">
      <h3 class="section-title">PALO</h3>
      <div class="suit-grid">
        <button class="suit-btn spades" onclick="selectSuit('S')" id="suit-S">♠</button>
        <button class="suit-btn hearts" onclick="selectSuit('H')" id="suit-H">♥</button>
        <button class="suit-btn clubs" onclick="selectSuit('C')" id="suit-C">♣</button>
        <button class="suit-btn diamonds" onclick="selectSuit('D')" id="suit-D">♦</button>
      </div>
    </div>

    <!-- SELECTOR VALOR -->
    <div class="section-card">
      <h3 class="section-title">VALOR</h3>
      <div class="value-grid">
        <button class="value-btn" onclick="selectValue('A')" id="val-A">A</button>
        <button class="value-btn" onclick="selectValue('2')" id="val-2">2</button>
        <button class="value-btn" onclick="selectValue('3')" id="val-3">3</button>
        <button class="value-btn" onclick="selectValue('4')" id="val-4">4</button>
        <button class="value-btn" onclick="selectValue('5')" id="val-5">5</button>
        <button class="value-btn" onclick="selectValue('6')" id="val-6">6</button>
        <button class="value-btn" onclick="selectValue('7')" id="val-7">7</button>
        <button class="value-btn" onclick="selectValue('8')" id="val-8">8</button>
        <button class="value-btn" onclick="selectValue('9')" id="val-9">9</button>
        <button class="value-btn" onclick="selectValue('10')" id="val-10">10</button>
        <button class="value-btn" onclick="selectValue('J')" id="val-J">J</button>
        <button class="value-btn" onclick="selectValue('Q')" id="val-Q">Q</button>
        <button class="value-btn" onclick="selectValue('K')" id="val-K">K</button>
      </div>
    </div>

    <!-- CARTA SELECCIONADA -->
    <div class="section-card" id="card-preview-area" style="display:none;">
      <h3 class="section-title">CARTA SELECCIONADA</h3>
      <div class="card-preview" id="card-preview">
        <span id="card-preview-text">--</span>
      </div>
    </div>

    <!-- MODO ENVÍO -->
    <div class="section-card">
      <h3 class="section-title">MODO DE ENVÍO</h3>
      <div class="mode-grid">
        <button class="mode-btn active" onclick="selectMode('ciudad')" id="mode-ciudad">🏙️ Ciudad</button>
        <button class="mode-btn" onclick="selectMode('pais')" id="mode-pais">🌍 País</button>
        <button class="mode-btn" onclick="selectMode('provincia')" id="mode-provincia">📍 Provincia</button>
        <button class="mode-btn" onclick="selectMode('pelicula')" id="mode-pelicula">🎬 Película</button>
      </div>
    </div>

    <!-- BOTÓN ENVIAR -->
    <div class="section-card">
      <button class="btn-send" id="btn-send" onclick="sendCard()" disabled>
        <span class="send-icon">⚡</span>
        <span class="send-text">ENVIAR AL MAGO</span>
      </button>
      <div id="send-status" class="send-status"></div>
    </div>

  </section>

  <!-- TAB LIBRO BLANCO -->
  <section id="tab-content-libro" class="tab-content hidden">
    <div class="section-card">
      <h3 class="section-title">LIBRO BLANCO</h3>
      <p class="section-desc">Envía texto o URL al mago directamente</p>
      
      <div class="libro-tabs">
        <button class="libro-tab active" onclick="showLibroMode('texto')" id="lt-texto">✏️ Texto</button>
        <button class="libro-tab" onclick="showLibroMode('url')" id="lt-url">🔗 URL</button>
      </div>

      <div id="libro-texto-area">
        <textarea id="libro-texto" class="libro-textarea" placeholder="Escribe el texto que leyó el espectador..."></textarea>
      </div>
      <div id="libro-url-area" class="hidden">
        <input type="url" id="libro-url" class="pin-input" placeholder="https://raw.githubusercontent.com/.../texto.txt">
        <p class="url-hint">💡 Usa GitHub raw o Pastebin para texto público</p>
      </div>

      <button class="btn-send" onclick="sendBook()">
        <span class="send-icon">📡</span>
        <span class="send-text">ENVIAR LIBRO</span>
      </button>
      <div id="libro-status" class="send-status"></div>
    </div>
  </section>

  <!-- TAB ÚLTIMO ENVIADO -->
  <section id="tab-content-ultimo" class="tab-content hidden">
    <div class="section-card">
      <h3 class="section-title">ÚLTIMO MENSAJE</h3>
      <div id="ultimo-data" class="ultimo-data">
        <p class="no-data">Sin datos recientes</p>
      </div>
      <button class="btn-secondary" onclick="loadLastInput()">🔄 Actualizar</button>
    </div>
    
    <div class="section-card">
      <h3 class="section-title">DATOS DE CARTA</h3>
      <div id="card-info-display" class="card-info-display">
        <p class="no-data">Selecciona una carta para ver sus datos</p>
      </div>
    </div>
  </section>

</div>

<!-- TOAST NOTIFICACIÓN -->
<div id="toast" class="toast hidden"></div>

<script src="/static/app-complice.js"></script>
</body>
</html>`
}

function getAdminPage(): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>SPC – Admin</title>
<meta name="theme-color" content="#0a0a0f">
<link rel="stylesheet" href="/static/style.css">
</head>
<body class="admin-body">

<header class="admin-header">
  <div class="admin-header-inner">
    <div class="logo-area-sm">
      <span class="logo-icon-sm">🎩</span>
      <h1 class="admin-title">SPC Admin</h1>
    </div>
    <div class="admin-status">
      <div class="status-dot" id="admin-status-dot"></div>
      <span id="admin-status-text">Conectando...</span>
    </div>
  </div>
</header>

<main class="admin-main">

  <!-- CONFIGURACIÓN FIREBASE -->
  <section class="admin-card" id="section-firebase">
    <h2 class="admin-section-title">🔥 Firebase</h2>
    <div class="admin-form">
      <label class="admin-label">Firebase Realtime Database URL</label>
      <input type="text" id="adm-firebase-url" class="admin-input" placeholder="https://xxx-default-rtdb.firebaseio.com">
      <button class="btn-admin-primary" onclick="saveFirebaseUrl()">Guardar URL</button>
    </div>
    <div class="admin-form" style="margin-top:16px;">
      <button class="btn-admin-secondary" onclick="initFirebase()">🚀 Inicializar Firebase</button>
      <p class="admin-hint">Crea estructura inicial con 52 cartas y config por defecto</p>
    </div>
    <div id="firebase-status" class="admin-status-msg"></div>
  </section>

  <!-- CONFIGURACIÓN PIN / MODO -->
  <section class="admin-card">
    <h2 class="admin-section-title">🔐 Seguridad</h2>
    <div class="admin-form">
      <label class="admin-label">PIN actual (desde Firebase)</label>
      <div class="pin-row">
        <input type="password" id="adm-pin" class="admin-input" placeholder="PIN actual">
        <button class="btn-admin-icon" onclick="loadConfig()">🔄</button>
      </div>
      <label class="admin-label" style="margin-top:12px;">Nuevo PIN</label>
      <input type="text" id="adm-new-pin" class="admin-input" maxlength="8" placeholder="Mínimo 4 dígitos" inputmode="numeric">
      <button class="btn-admin-primary" onclick="updatePin()">Cambiar PIN</button>
    </div>
    <div class="admin-form" style="margin-top:16px;">
      <label class="admin-label">Modo del sistema</label>
      <select id="adm-mode" class="admin-select">
        <option value="live">🟢 Live (producción)</option>
        <option value="test">🟡 Test (pruebas)</option>
        <option value="off">🔴 Off (desactivado)</option>
      </select>
      <button class="btn-admin-primary" onclick="updateMode()">Cambiar Modo</button>
    </div>
    <div id="security-status" class="admin-status-msg"></div>
  </section>

  <!-- EDITOR DE CARTAS -->
  <section class="admin-card">
    <h2 class="admin-section-title">🃏 Base de Datos de Cartas</h2>
    <div class="admin-form">
      <div class="card-editor-header">
        <label class="admin-label">Seleccionar carta</label>
        <button class="btn-admin-secondary" onclick="loadCards()">🔄 Cargar</button>
      </div>
      <select id="adm-card-select" class="admin-select" onchange="loadCardData()">
        <option value="">-- Selecciona --</option>
      </select>
    </div>
    
    <div id="card-editor" class="card-editor hidden">
      <div class="editor-grid">
        <div class="editor-group">
          <h4 class="editor-group-title">🏙️ Ciudad</h4>
          <input type="text" id="ed-ciudad-nombre" class="admin-input-sm" placeholder="Nombre ciudad">
          <input type="number" id="ed-ciudad-lat" class="admin-input-sm" placeholder="Latitud" step="0.01">
          <input type="number" id="ed-ciudad-lng" class="admin-input-sm" placeholder="Longitud" step="0.01">
        </div>
        <div class="editor-group">
          <h4 class="editor-group-title">🌍 País</h4>
          <input type="text" id="ed-pais-nombre" class="admin-input-sm" placeholder="País">
          <input type="text" id="ed-pais-monumento" class="admin-input-sm" placeholder="Monumento">
          <input type="number" id="ed-pais-lat" class="admin-input-sm" placeholder="Latitud" step="0.01">
          <input type="number" id="ed-pais-lng" class="admin-input-sm" placeholder="Longitud" step="0.01">
        </div>
        <div class="editor-group">
          <h4 class="editor-group-title">📍 Provincia</h4>
          <input type="text" id="ed-provincia" class="admin-input-sm" placeholder="Provincia española">
        </div>
        <div class="editor-group">
          <h4 class="editor-group-title">🎬 Película</h4>
          <input type="text" id="ed-pelicula" class="admin-input-sm" placeholder="Título de película">
          <input type="text" id="ed-actor" class="admin-input-sm" placeholder="Actor principal">
        </div>
      </div>
      <button class="btn-admin-primary" onclick="saveCardData()" style="margin-top:16px;">💾 Guardar Carta</button>
      <div id="card-save-status" class="admin-status-msg"></div>
    </div>
  </section>

  <!-- MONITOR EN TIEMPO REAL -->
  <section class="admin-card">
    <h2 class="admin-section-title">📡 Monitor en Tiempo Real</h2>
    <div class="monitor-box" id="admin-monitor">
      <p class="no-data">Esperando eventos...</p>
    </div>
    <button class="btn-admin-secondary" onclick="pollInput()">🔄 Actualizar</button>
  </section>

  <!-- EXPORT / IMPORT -->
  <section class="admin-card">
    <h2 class="admin-section-title">💾 Backup</h2>
    <div class="backup-btns">
      <button class="btn-admin-secondary" onclick="exportCards()">⬇️ Exportar Cartas (JSON)</button>
      <label class="btn-admin-secondary" style="cursor:pointer;">
        ⬆️ Importar Cartas (JSON)
        <input type="file" id="import-file" accept=".json" style="display:none" onchange="importCards(event)">
      </label>
    </div>
  </section>

</main>

<script src="/static/app-admin.js"></script>
</body>
</html>`
}

function getMonitorPage(): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>SPC – Monitor</title>
<meta name="theme-color" content="#0a0a0f">
<link rel="stylesheet" href="/static/style.css">
</head>
<body class="monitor-body">
<div class="monitor-container">
  <header class="monitor-header">
    <span class="monitor-logo">🎩 SPC Monitor</span>
    <div class="monitor-connection">
      <div class="status-dot pulse" id="mon-dot"></div>
      <span id="mon-status">Live</span>
    </div>
  </header>
  
  <div id="monitor-display" class="monitor-display">
    <div class="monitor-idle">
      <div class="idle-icon">🎴</div>
      <p>Esperando señal...</p>
    </div>
  </div>

  <div class="monitor-footer">
    <span id="mon-timestamp">--</span>
    <span id="mon-card-code">--</span>
  </div>
</div>

<script src="/static/app-monitor.js"></script>
</body>
</html>`
}

export default app
