// Multisite stage 6: route /api/v1/s/<slug>, /agent/s/<slug> and /s/<slug> pages before h3 reads the request path
// (h3 fixes the path for every middleware and the router before its own onRequest hook runs). A no-op until a site
// exists and the pool is set.
import { eventHandler, getCookie } from 'h3'
import { defineNitroPlugin } from 'nitropack/runtime'
import { routeSiteRequest } from '../services/multisite/route'
import { SESSION_COOKIE } from '../utils/api'

export default defineNitroPlugin((nitroApp) => {
  const inner = nitroApp.h3App.handler
  nitroApp.h3App.handler = eventHandler((event) => {
    routeSiteRequest(event, getCookie(event, SESSION_COOKIE) ?? null)
    return inner(event)
  })
})
