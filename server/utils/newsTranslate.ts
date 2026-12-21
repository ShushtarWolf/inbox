import { chunkMyMemoryText, myMemoryLang, readMyMemoryTranslation } from '#shared/newsMyMemory.ts'
import { prisma } from './prisma'

type TranslateInput = {
  title: string
  excerpt: string
  language: string
  sourceName: string
}

export type TranslatedNews = {
  titleFa: string
  summaryFa: string
}

async function storedNewsAiKey(): Promise<string> {
  const state = await prisma.newsSyncState.findUnique({
    where: { id: 'default' },
    select: { aiApiKey: true },
  })
  return (state?.aiApiKey || '').trim()
}

async function aiConfig() {
  const envKey = (process.env.NEWS_AI_API_KEY || '').trim()
  const storedKey = envKey ? '' : await storedNewsAiKey()
  const apiKey = envKey || storedKey || (process.env.OPENAI_API_KEY || '').trim()
  const groq = apiKey.startsWith('gsk_')
  const baseUrl = (process.env.NEWS_AI_BASE_URL || (groq ? 'https://api.groq.com/openai/v1' : 'https://api.openai.com/v1')).replace(/\/$/, '')
  const model = (process.env.NEWS_AI_MODEL || (groq ? 'openai/gpt-oss-20b' : 'gpt-4o-mini')).trim()
  return { apiKey, baseUrl, model }
}

export async function newsAiConfigured(): Promise<boolean> {
  const { apiKey } = await aiConfig()
  return Boolean(apiKey)
}

function myMemoryEnabled(): boolean {
  return (process.env.NEWS_MYMEMORY || '1').trim() !== '0'
}

/** Groq when a key exists, otherwise MyMemory. MyMemory needs no API key. */
export async function newsTranslationConfigured(): Promise<boolean> {
  return (await newsAiConfigured()) || myMemoryEnabled()
}

export async function newsAiKeyHint(): Promise<string> {
  const { apiKey } = await aiConfig()
  if (apiKey.length < 8) return ''
  return apiKey.slice(-4)
}

export async function saveNewsAiKey(apiKey: string): Promise<void> {
  const trimmed = apiKey.trim()
  await prisma.newsSyncState.upsert({
    where: { id: 'default' },
    create: { id: 'default', aiApiKey: trimmed || null },
    update: { aiApiKey: trimmed || null },
  })
}

async function translateWithMyMemory(text: string, language: string): Promise<string | null> {
  const chunks = chunkMyMemoryText(text)
  if (!chunks.length) return null
  const translated: string[] = []
  const email = (process.env.NEWS_MYMEMORY_EMAIL || 'support@inboxs.ir').trim()
  const key = (process.env.NEWS_MYMEMORY_KEY || '').trim()

  for (const chunk of chunks) {
    const params = new URLSearchParams({
      q: chunk,
      langpair: `${myMemoryLang(language)}|fa`,
      mt: '1',
    })
    if (email) params.set('de', email)
    if (key) params.set('key', key)

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 12000)
    try {
      const response = await fetch(`https://api.mymemory.translated.net/get?${params.toString()}`, {
        signal: controller.signal,
        headers: {
          accept: 'application/json',
          'user-agent': 'InboxNewsBot/1.0 (+https://inboxs.ir)',
        },
      })
      const payload = await response.json().catch(() => null)
      const piece = readMyMemoryTranslation(payload)
      if (!piece || !/[\u0600-\u06FF]/.test(piece)) return null
      translated.push(piece)
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  }

  return translated.join(' ').trim() || null
}

async function translateWithGroq(input: TranslateInput): Promise<TranslatedNews | null> {
  const { apiKey, baseUrl, model } = await aiConfig()
  if (!apiKey) return null

  const body = JSON.stringify({
    model,
    temperature: 0.2,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content: 'You write original Persian sports news. Return JSON only: {"titleFa":"...","summaryFa":"..."}. Use natural Farsi. Do not copy source sentences. Do not mention court-booking apps or websites. Keep the summary to 2 or 3 sentences. Do not invent results that are not in the source notes.',
      },
      {
        role: 'user',
        content: JSON.stringify({
          sourceName: input.sourceName,
          language: input.language,
          title: input.title,
          notes: input.excerpt,
        }),
      },
    ],
  })

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 20000)
    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
          'user-agent': 'InboxNewsBot/1.0 (+https://inboxs.ir)',
        },
        body,
      })
      if (response.status === 429 && myMemoryEnabled()) return null
      if (response.status === 429 && attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 2500 * (attempt + 1)))
        continue
      }
      if (!response.ok) return null
      const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> }
      const content = (payload.choices?.[0]?.message?.content || '').replace(/^```json\s*|\s*```$/g, '').trim()
      const parsed = JSON.parse(content) as { titleFa?: string; summaryFa?: string }
      const titleFa = String(parsed.titleFa || '').trim()
      const summaryFa = String(parsed.summaryFa || '').trim()
      if (titleFa.length < 8 || summaryFa.length < 24) return null
      if (!/[\u0600-\u06FF]/.test(titleFa) || !/[\u0600-\u06FF]/.test(summaryFa)) return null
      return { titleFa: titleFa.slice(0, 220), summaryFa: summaryFa.slice(0, 700) }
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  }
  return null
}

/**
 * Prefer Groq for an original Farsi headline and summary.
 * If Groq is missing or unavailable, fall back to MyMemory.
 * Google Translate is not used.
 */
export async function translateNewsToFa(input: TranslateInput): Promise<TranslatedNews | null> {
  const groq = await translateWithGroq(input)
  if (groq) return groq
  if (!myMemoryEnabled()) return null

  const titleFa = await translateWithMyMemory(input.title, input.language)
  const summarySource = input.excerpt && input.excerpt !== input.title ? input.excerpt : input.title
  const summaryFa = await translateWithMyMemory(summarySource, input.language)
  if (!titleFa || !summaryFa) return null
  if (titleFa.length < 8 || summaryFa.length < 24) return null
  return { titleFa: titleFa.slice(0, 220), summaryFa: summaryFa.slice(0, 700) }
}
