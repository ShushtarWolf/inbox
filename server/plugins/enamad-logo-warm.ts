import { fetchEnamadLogo } from '../utils/enamadLogo.ts'

/** Prefetch the official badge into disk/memory cache so first page view is not cold. */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('listen', () => {
    const config = useRuntimeConfig()
    const id = String(config.public.enamadId || '').trim()
    const code = String(config.public.enamadCode || '').trim()
    if (!id || !code) return
    fetchEnamadLogo(id, code).catch(() => {
      // upstream may be unreachable during build/CI boot — stale cache or proxy retry applies later
    })
  })
})