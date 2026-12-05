import { randomUUID } from 'node:crypto'
import type { Browser, Page } from '@playwright/test'
import { closeAfterTest, track } from './fixtures'

export const API = 'http://localhost:8010'

export async function call<T = unknown>(path: string, opts: { token?: string; body?: unknown; method?: string } = {}): Promise<T> {
  const r = await fetch(API + path, {
    method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  const text = await r.text()
  if (!r.ok) throw new Error(`${opts.method ?? 'GET'} ${path}: ${r.status} ${text}`)
  return (text ? JSON.parse(text) : null) as T
}

export type User = { token: string; id: string; name: string }

/** Email login with the dev code (DEV_LOGIN=1). Every call makes a fresh account. */
export async function signUp(name: string): Promise<User> {
  const email = `e2e-${randomUUID().slice(0, 12)}@example.com`
  const { dev_code } = await call<{ dev_code: string }>('/auth/email/start', { body: { email } })
  const { token, user_id } = await call<{ token: string; user_id: string }>('/auth/email/verify', { body: { email, code: dev_code } })
  await call('/me', { method: 'PATCH', token, body: { name, locale: 'ru' } })
  return { token, id: user_id, name }
}

export type Group = { id: string; code: string }

/** By default the draw is in 3 days and the gift in 14; pass offsets in ms for a group that reaches gift day during the test. */
export async function createGroup(org: User, title = 'E2E группа', at = { draw: 3 * 864e5, gift: 14 * 864e5 }): Promise<Group> {
  const now = Date.now()
  const g = await call<{ id: string; invite: { code: string } }>('/groups', {
    token: org.token,
    body: {
      title,
      budget_min: 5000,
      budget_max: 10000,
      currency: 'KZT',
      draw_at: new Date(now + at.draw).toISOString(),
      gift_at: new Date(now + at.gift).toISOString(),
    },
  })
  return { id: g.id, code: g.invite.code }
}

export const join = (u: User, g: Group, sitOut = false) =>
  call(`/invites/${g.code}/join`, { method: 'POST', token: u.token, body: { sit_out: sitOut } })

export const draw = (org: User, g: Group) => call(`/groups/${g.id}/draw`, { method: 'POST', token: org.token })

export const recipientOf = async (u: User, g: Group) =>
  (await call<{ user_id: string; name: string }>(`/groups/${g.id}/my-recipient`, { token: u.token }))

/** A page signed in as this user: the token goes where the web app keeps it, before any script runs. */
export async function pageAs(browser: Browser, u: User): Promise<Page> {
  const ctx = await browser.newContext()
  closeAfterTest(ctx)
  await ctx.addInitScript((t) => {
    localStorage.setItem('sm_token', t)
    localStorage.setItem('sm_lang', 'ru')
  }, u.token)
  const page = await ctx.newPage()
  await track(page)
  page.on('dialog', (d) => d.accept()) // confirm() before draw, give-up, sit-out
  return page
}
