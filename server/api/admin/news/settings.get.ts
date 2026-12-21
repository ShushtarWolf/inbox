import { newsAiConfigured, newsAiKeyHint, newsTranslationConfigured } from '../../../utils/newsTranslate'

export default defineEventHandler(async (event) => {
  requireAdminSecret(event)
  return {
    configured: await newsAiConfigured(),
    translationReady: await newsTranslationConfigured(),
    myMemory: (process.env.NEWS_MYMEMORY || '1').trim() !== '0',
    keyHint: await newsAiKeyHint(),
    provider: 'groq',
    keyUrl: 'https://console.groq.com/keys',
    myMemoryUrl: 'https://mymemory.translated.net/doc/spec.php',
  }
})
