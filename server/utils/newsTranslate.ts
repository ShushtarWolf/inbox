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

function aiConfig() {
  const apiKey = (process.env.NEWS_AI_API_KEY || process.env.OPENAI_API_KEY || '').trim()
  const baseUrl = (process.env.NEWS_AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '')
  const model = (process.env.NEWS_AI_MODEL || 'gpt-4o-mini').trim()
  return { apiKey, baseUrl, model }
}

export function newsAiConfigured(): boolean {
  return Boolean(aiConfig().apiKey)
}

/**
 * Ask an AI model for an original Farsi headline and short summary.
 * Google Translate is intentionally not used.
 */
export async function translateNewsToFa(input: TranslateInput): Promise<TranslatedNews | null> {
  const { apiKey, baseUrl, model } = aiConfig()
  if (!apiKey) return null

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12000)
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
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
      }),
    })

    if (!response.ok) return null
    const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> }
    const content = payload.choices?.[0]?.message?.content || ''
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
