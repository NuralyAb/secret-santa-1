// API response types (mirror contracts/openapi.json)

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

/** N20 living tree: counts only, for every member. */
export type TreeState = { status: 'open' | 'drawn' | 'revealed'; total: number; bought: number; wrapped: number; received: number }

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
  stars: number | null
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

/** N17 */
export type BadgeKey =
  | 'quiz' | 'early_wishlist' | 'curious' | 'on_time' | 'backup_ready' | 'rescuer'
  | 'bullseye' | 'best_gift' | 'thankful' | 'organizer' | 'veteran'
export type Badge = { key: BadgeKey; points: number; per_group: boolean; count: number; last_at: string | null }
export type MyAchievements = { badges: Badge[]; points: number; level: string; to_next: number | null; new: BadgeKey[] }
export type MemberBadges = { user_id: string; keys: BadgeKey[] }

/** N18 */
export type HelpTag = 'wishlist' | 'profile' | 'answers' | 'hard'
export type GiftRating = { stars: number; text: string | null; show_in_feed: boolean }
export type HelpRating = { stars: number; tags: HelpTag[] }
export type RatingView = {
  as_receiver: { can_rate: boolean; mine: GiftRating | null; about_me: HelpRating | null } | null
  as_santa: { can_rate: boolean; receiver_name: string; mine: HelpRating | null; about_me: GiftRating | null } | null
  open_until: string
}
export type MyRatings = { as_santa: { count: number; average: number | null }; as_receiver: { count: number; average: number | null } }

/** Year summary after the reveal: counts and the best gift, no stars or averages. */
export type YearSummary = {
  title: string
  year: number
  players: number
  gifts: number
  received: number
  rescued: number
  reactions: number
  badges: number
  best: { giver: RevealPair['giver']; receiver: RevealPair['receiver']; item: string | null } | null
}

export type RosterResult = {
  invited: number
  joined: number
  already: number
  duplicates: number
  invalid: string[]
  invalid_count: number
}

export type RosterInvite = { id: string; email: string; name: string | null; department: string | null; joined: boolean }
