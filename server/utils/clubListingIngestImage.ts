import { createError } from 'h3'
import type { H3Event } from 'h3'
import type { ClubImageRole } from '#shared/clubPublishImages.ts'
import { parseClubImageInput } from '#shared/clubImageUrl.ts'
import {
  inferImageUploadContentType,
  isAllowedImageUploadType,
  sniffImageUploadContentType,
} from '#shared/imageUpload.ts'
import { IMAGE_UPLOAD_MAX_BYTES } from '#shared/imageUpload.ts'

const REMOTE_FETCH_TIMEOUT_MS = 20_000

function parseRole(raw: string | undefined): ClubImageRole {
  if (raw === 'photo' || raw === 'cover') return raw
  throw createError({ statusCode: 400, statusMessage: 'role must be photo or cover' })
}

async function bufferFromSourceUrl(sourceUrl: string): Promise<{ buffer: Buffer; contentType: string }> {
  const trimmed = sourceUrl.trim()
  if (!/^https?:\/\//i.test(trimmed)) {
    throw createError({ statusCode: 400, statusMessage: 'sourceUrl must be http(s)' })
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REMOTE_FETCH_TIMEOUT_MS)
  let response: Response
  try {
    response = await fetch(trimmed, { signal: controller.signal, redirect: 'follow' })
  } catch {
    throw createError({ statusCode: 502, statusMessage: 'Failed to download sourceUrl' })
  } finally {
    clearTimeout(timer)
  }
  if (!response.ok) {
    throw createError({ statusCode: 502, statusMessage: `sourceUrl download failed (${response.status})` })
  }
  const length = Number(response.headers.get('content-length') || 0)
  if (length > IMAGE_UPLOAD_MAX_BYTES) {
    throw createError({ statusCode: 400, statusMessage: 'Remote image too large' })
  }
  const arrayBuffer = await response.arrayBuffer()
  if (arrayBuffer.byteLength > IMAGE_UPLOAD_MAX_BYTES) {
    throw createError({ statusCode: 400, statusMessage: 'Remote image too large' })
  }
  const buffer = Buffer.from(arrayBuffer)
  const headerType = (response.headers.get('content-type') || '').split(';')[0]?.trim().toLowerCase()
  const sniffed = sniffImageUploadContentType(buffer)
  const contentType = sniffed || (headerType && isAllowedImageUploadType(headerType) ? headerType : '')
  if (!contentType) {
    throw createError({ statusCode: 400, statusMessage: 'Remote file is not a supported image' })
  }
  return { buffer, contentType }
}

async function persistClubImageRole(
  clubId: string,
  role: ClubImageRole,
  storedUrl: string,
) {
  if (role === 'photo') {
    await prisma.club.update({
      where: { id: clubId },
      data: { image: storedUrl },
    })
    return { role, url: storedUrl }
  }
  const existing = await prisma.clubMedia.findMany({
    where: { clubId },
    orderBy: { sortOrder: 'asc' },
    select: { id: true, sortOrder: true },
  })
  const primary = existing[0]
  if (primary) {
    await prisma.clubMedia.update({
      where: { id: primary.id },
      data: { url: storedUrl },
    })
  } else {
    await prisma.clubMedia.create({
      data: { clubId, url: storedUrl, sortOrder: 0 },
    })
  }
  return { role, url: storedUrl }
}

export type IngestClubListingImageInput = {
  clubId: string
  role: ClubImageRole
  file?: { data: Uint8Array | Buffer; type?: string; filename?: string }
  sourceUrl?: string | null
  storedUrl?: string | null
}

/** Download or accept bytes, store via `uploadImage`, assign to Club.image or primary ClubMedia. */
export async function ingestClubListingImage(input: IngestClubListingImageInput) {
  const club = await prisma.club.findUnique({
    where: { id: input.clubId },
    select: { id: true, credentialsJson: true },
  })
  if (!club) throw createError({ statusCode: 404, statusMessage: 'Club not found' })

  let storedUrl: string
  if (input.storedUrl?.trim()) {
    const parsed = parseClubImageInput(input.storedUrl)
    if (!parsed.ok || !parsed.value) {
      throw createError({ statusCode: 400, statusMessage: 'storedUrl must be a valid image URL' })
    }
    storedUrl = parsed.value
  } else if (input.file?.data?.length) {
    const contentType = inferImageUploadContentType(input.file)
    if (!contentType) {
      throw createError({ statusCode: 400, statusMessage: 'No file uploaded' })
    }
    storedUrl = await uploadImage(Buffer.from(input.file.data), {
      folder: `admin/listings/${club.id}`,
      contentType,
    })
  } else if (input.sourceUrl?.trim()) {
    const { buffer, contentType } = await bufferFromSourceUrl(input.sourceUrl)
    storedUrl = await uploadImage(buffer, {
      folder: `admin/listings/${club.id}`,
      contentType,
    })
  } else {
    throw createError({ statusCode: 400, statusMessage: 'file, sourceUrl, or storedUrl required' })
  }

  return persistClubImageRole(club.id, input.role, storedUrl)
}

export async function readIngestClubListingImageFromEvent(event: H3Event) {
  const contentType = (getRequestHeader(event, 'content-type') || '').toLowerCase()
  if (contentType.includes('multipart/form-data')) {
    const form = await readMultipartFormData(event)
    if (!form?.length) throw createError({ statusCode: 400, statusMessage: 'Empty multipart body' })
    const clubId = form.find((p) => p.name === 'clubId')?.data?.toString('utf8')?.trim() || ''
    if (!clubId) throw createError({ statusCode: 400, statusMessage: 'clubId required' })
    const role = parseRole(form.find((p) => p.name === 'role')?.data?.toString('utf8'))
    const sourceUrl = form.find((p) => p.name === 'sourceUrl')?.data?.toString('utf8')?.trim() || null
    const filePart = form.find((p) => p.name === 'file' && p.data?.length)
    return ingestClubListingImage({
      clubId: clubId || '',
      role,
      sourceUrl,
      file: filePart
        ? { data: filePart.data!, type: filePart.type, filename: filePart.filename }
        : undefined,
    })
  }

  const body = await readBody<{
    clubId?: string
    role?: ClubImageRole
    sourceUrl?: string
    storedUrl?: string
  }>(event)
  if (!body.clubId?.trim()) throw createError({ statusCode: 400, statusMessage: 'clubId required' })
  const role = parseRole(body.role)
  return ingestClubListingImage({
    clubId: body.clubId.trim(),
    role,
    sourceUrl: body.sourceUrl,
    storedUrl: body.storedUrl,
  })
}