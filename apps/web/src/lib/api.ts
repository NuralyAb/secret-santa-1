export const API_URL: string = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'
const TOKEN_KEY = 'sm_token'

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
}

export class ApiError extends Error {
  status: number
  data: unknown
  constructor(status: number, message: string, data: unknown) {
    super(message)
    this.status = status
    this.data = data
  }
}

function messageFrom(data: unknown, status: number): string {
  const d = (data as { detail?: unknown })?.detail
  if (typeof d === 'string') return d
  if (d && typeof d === 'object' && 'message' in d) return String((d as { message: string }).message)
  if (Array.isArray(d) && d.length) {
    return d
      .map((e: { msg?: string }) => (e.msg ?? '').replace(/^Value error, /, ''))
      .filter(Boolean)
      .join('. ')
  }
  if (status >= 500) return 'Сервер временно недоступен. Попробуйте еще раз.'
  return 'Что-то пошло не так'
}

type Options = { method?: string; body?: unknown; form?: FormData }

export async function api<T>(path: string, opts: Options = {}): Promise<T> {
  const headers: Record<string, string> = {}
  const token = tokenStore.get()
  if (token) headers.Authorization = `Bearer ${token}`
  let body: BodyInit | undefined
  if (opts.form) body = opts.form
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(opts.body)
  }
  let res: Response
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: opts.method ?? (body ? 'POST' : 'GET'),
      headers,
      body,
      credentials: 'include',
    })
  } catch {
    throw new ApiError(0, 'Нет соединения с сервером', null)
  }
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, messageFrom(data, res.status), data)
  return data as T
}

// ---------- types (mirror contracts/openapi.json) ----------

export type Me = {
  id: string
  name: string
  avatar_url: string | null
  locale: string
  has_email: boolean
  has_telegram: boolean
  has_gift_profile: boolean
  has_password: boolean
}

export type TokenOut = { token: string; user_id: string; is_new: boolean }

export type GroupSummary = {
  id: string
  title: string
  budget_min: number
  budget_max: number
  currency: string
  draw_at: string
  gift_at: string
  status: 'open' | 'drawn' | 'revealed'
  is_organizer: boolean
  members_count: number
}

export type Member = { user_id: string; name: string; avatar_url: string | null; role: string }

export type GroupDetail = GroupSummary & {
  members: Member[]
  invite: { code: string; web: string; telegram: string | null }
  my_status: { bought: boolean | null; received: boolean | null }
  draw_error: string | null
  reveal_vote_open: boolean
  template: string | null
  repeat_relaxed: boolean
  previous_group_id: string | null
  my_sitting_out: boolean
  my_backup_ready: boolean
  sitting_out_count: number | null
}

export type InvitePreview = {
  title: string
  budget_min: number
  budget_max: number
  currency: string
  draw_at: string
  gift_at: string
  members_count: number
  status: string
  organizer_name: string
}

export type Exclusions = {
  pairs: [string, string][]
  families: Record<string, string | null>
  feasible: boolean
  reason: string | null
  problem_user_ids: string[]
}

export type WishItem = {
  id: string
  title: string
  comment: string | null
  url: string | null
  price: number | null
  image_url: string | null
  over_budget: boolean
}

export type Wishlist = { items: WishItem[]; do_not_give: string | null; sizes: string | null }

export type ProfileCard = {
  archetype: string
  archetype_label: string
  axes: Record<string, number>
  interests: string[]
  taboo: string[]
  allergies?: string | null
}

export type Recipient = {
  user_id: string
  name: string
  avatar_url: string | null
  wishlist: Wishlist
  gift_profile: ProfileCard | null
  budget_min: number
  budget_max: number
  currency: string
  bought: boolean
  pooled_budget_max: number
  wrapped: boolean
  abandoned: boolean
}

export type Idea = { title: string; why: string; price: number }

export type QOption = { key: string; label: string }
export type ChatMessage = {
  id: number
  body: string
  mine: boolean
  created_at: string
  kind: 'text' | 'question' | 'answer'
  payload: { key?: string; text?: string; options?: QOption[]; answer?: string | null; question_id?: number } | null
}
export type QuickQuestion = { key: string; text: string; options: QOption[] }
export type SpoilerCheck = { risk: 'none' | 'low' | 'high'; reasons: string[]; suggestion: string | null }

export type Criterion = { key: string; weight: number; points: number; explanation: string }

export type GiftScore = {
  id: string
  score: number
  level: 'bullseye' | 'good' | 'risky' | 'replace'
  level_label: string
  detected_item: string
  price_used: number | null
  price_source: 'santa' | 'estimate' | 'unknown'
  criteria: Criterion[]
  warnings: string[]
  risks: string[]
  tips: string[]
  created_at: string
}

export type Progress = { total: number; bought: number; received: number }

export type GiftProfile = ProfileCard & { answers: Record<string, unknown>; visible_to_santa: boolean }

export type Question = {
  key: string
  type: 'single' | 'multi' | 'text'
  options?: string[]
  max?: number
  optional?: boolean
  extra_text?: string
}

export type RevealPair = {
  giver: { user_id: string; name: string; avatar_url: string | null }
  receiver: { user_id: string; name: string; avatar_url: string | null }
  photo_url: string | null
  backup: boolean
}

export type Checklist = { days_left: number; steps: { key: string; done: boolean; current: boolean }[] }

export type Insights = {
  no_wishlist: { user_id: string; name: string }[]
  no_profile: { user_id: string; name: string }[]
  not_bought: number | null
  not_received: number | null
  hints: { kind: string; text: string; count: number; action: string | null }[]
  at_risk: number | null
  backup_ready: number
  reassigned: number
  sitting_out: number
}

export type GroupTemplate = {
  key: 'office' | 'family' | 'friends'
  title: string
  hint: string
  draw_in_days: number
  gift_in_days: number
  budget: Record<string, [number, number]>
}

export type FeedItem = {
  key: string
  backup: boolean
  giver: { user_id: string; name: string; avatar_url: string | null }
  receiver: { user_id: string; name: string; avatar_url: string | null }
  photo_url: string | null
  detected_item: string | null
  score: number | null
  reactions: Record<string, number>
  my_reactions: string[]
  best_votes: number
}
export type Feed = { items: FeedItem[]; my_best: string | null; winner: string | null }

export type Collab = {
  id: string
  title: string
  note: string | null
  target: number
  collected: number
  pledged: number
  recipient_name: string
  contributors: { name: string; amount: number }[]
  my_pledge: number | null
  mine: boolean
  currency: string
}

export type DeliveryView = { status: 'created' | 'courier' | 'delivered'; tracking: string }
export type DeliveryState = {
  outgoing: DeliveryView | null
  address_ready: boolean | null
  incoming: DeliveryView | null
  my_address: boolean
}
export type Address = { city: string; address: string; phone: string; note: string | null }

export type LinkPreview = { title: string | null; price: number | null; currency: string | null; image_url: string | null; site: string | null }

// N14 backup Santa, N15 leave after the draw
export type RescueCard = {
  rescue_id: string
  name: string
  avatar_url: string | null
  wishlist: Wishlist
  gift_profile: ProfileCard | null
  budget_min: number
  budget_max: number
  currency: string
  bought: boolean
  wrapped: boolean
}
export type LeavePreview = { allowed: boolean; reason: string | null; may_be_guessed: boolean }
