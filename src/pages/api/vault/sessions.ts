import { VercelRequest, VercelResponse } from '@vercel/node'

import fetch from 'node-fetch'
import { randomBytes } from 'crypto'

const COOKIE_NAME = 'demo_consumer_id'
const PREFIX = 'demo-file-picker-'
const PATTERN = new RegExp(`^${PREFIX}[0-9a-f]{32}$`)

// The session settings are fixed here. Do not pass the request body through.
const settings = {
  sandbox_mode: true,
  isolation_mode: true,
  show_suggestions: false,
  auto_redirect: true,
  unified_apis: ['file-storage'],
  session_length: '30m'
}

/**
 * Every visitor gets a random consumer ID, kept in an httpOnly cookie so that
 * connections survive an expired session. Create it per request: a module-level
 * value is shared by all visitors of the same server instance.
 *
 * In production, take the consumer ID from your own authenticated user instead.
 */
const getConsumerId = (req: VercelRequest): string => {
  const known = req.cookies?.[COOKIE_NAME]
  return known && PATTERN.test(known) ? known : `${PREFIX}${randomBytes(16).toString('hex')}`
}

/** Vault may only send the visitor back to this app. */
const getRedirectUri = (req: VercelRequest): string | undefined => {
  try {
    const { redirect_uri } = typeof req.body === 'string' ? JSON.parse(req.body) : req.body ?? {}
    const url = new URL(redirect_uri)
    const isHttp = url.protocol === 'https:' || url.protocol === 'http:'
    return isHttp && url.host === req.headers.host ? url.href : undefined
  } catch {
    return undefined
  }
}

export default async (req: VercelRequest, res: VercelResponse) => {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed', message: 'Use POST' })
    return
  }
  if (!process.env.APIDECK_API_KEY || !process.env.NEXT_PUBLIC_APP_ID) {
    res.status(500).json({
      error: 'Missing configuration',
      message: 'Set APIDECK_API_KEY and NEXT_PUBLIC_APP_ID in your environment variables'
    })
    return
  }

  const consumerId = getConsumerId(req)
  const raw = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/vault/sessions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.APIDECK_API_KEY}`,
      'X-APIDECK-CONSUMER-ID': consumerId,
      'X-APIDECK-APP-ID': process.env.NEXT_PUBLIC_APP_ID
    },
    body: JSON.stringify({ redirect_uri: getRedirectUri(req), settings })
  })
  const response = await raw.json()

  if (raw.ok) {
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=${consumerId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${secure}`
    )
  }
  res.status(raw.status).json(response)
}
