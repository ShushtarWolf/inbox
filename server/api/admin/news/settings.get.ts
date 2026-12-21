import { newsAiConfigured, newsAiKeyHint } from '../../../utils/newsTranslate'

export default defineEventHandler(async (event) => {
  requireAdminSecret(event)
  return {
    configured: await newsAiConfigured(),
    keyHint: await newsAiKeyHint(),
    provider: 'groq',
    keyUrl: 'https://console.groq.com/keys',
  }
})
