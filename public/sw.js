/**
 * SPC – Service Worker
 * Permite uso offline básico de la PWA
 */

const CACHE_NAME = 'spc-v1'
const STATIC_ASSETS = [
  '/',
  '/static/style.css',
  '/static/app-complice.js',
  '/manifest.json',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS)
    })
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
      )
    })
  )
  self.clients.claim()
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  
  // No cachear Firebase ni API
  if (url.hostname.includes('firebaseio.com') || url.pathname.startsWith('/api/')) {
    return
  }
  
  // Para assets estáticos: cache-first
  if (event.request.method === 'GET') {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached
        return fetch(event.request).then((response) => {
          // Solo cachear respuestas válidas
          if (response.ok) {
            const cloned = response.clone()
            caches.open(CACHE_NAME).then(cache => cache.put(event.request, cloned))
          }
          return response
        }).catch(() => {
          // Si falla, devolver cache o error
          if (url.pathname === '/' || url.pathname.endsWith('.html')) {
            return caches.match('/')
          }
        })
      })
    )
  }
})
