import { newsAiConfigured, newsAiKeyHint, saveNewsAiKey } from '../../../utils/newsTranslate'

export default defineEventHandler(async (event) => {
  requireAdminSecret(event)
  const body = await readBody<{ apiKey?: string }>(event)
  const apiKey = String(body?.apiKey || '').trim()
  if (apiKey && apiKey.length < 20) {
    throw createError({ statusCode: 400, statusMessage: 'API key is too short' })
  }
  await saveNewsAiKey(apiKey)
  return {
    ok: true,
    configured: await newsAiConfigured(),
    keyHint: await newsAiKeyHint(),
  }
})
