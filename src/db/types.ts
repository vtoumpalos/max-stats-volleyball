export type ID = string // generated with crypto.randomUUID()

export type Position = 'S' | 'OHC' | 'OHF' | 'OPP' | 'MB' | 'L'

export interface Team {
  id: ID
  name: string
  isMine: boolean // true for your team, false for opponents
  createdAt: number
}

export interface Player {
  id: ID
  teamId: ID
  number: number
  name?: string // optional, so opponents can be tracked by jersey number only
  position?: Position
  active: boolean
}

export interface Match {
  id: ID
  date: number
  location?: string
  homeTeamId: ID
  awayTeamId: ID
  bestOf: 3 | 5
  status: 'in_progress' | 'completed'
  notes?: string
}

export interface GameSet {
  id: ID
  matchId: ID
  number: number // 1, 2, 3...
  pointsToWin: number // 25, or 15 for a deciding set
  status: 'in_progress' | 'completed'
}

export interface Rally {
  id: ID
  matchId: ID
  setId: ID
  seq: number // order within the set
  servingTeamId: ID
  winnerTeamId?: ID // set when the rally ends
  homeScoreAfter?: number
  awayScoreAfter?: number
}

export type ContactResultByAction = {
  serve: 'serve_in_play' | 'serve_missed' | 'serve_ace'
  receive: 'receive_excellent' | 'receive_good' | 'receive_moderate' | 'receive_bad'
  attack: 'attack_point' | 'attack_blocked' | 'attack_block_touch' | 'attack_easy' | 'attack_difficult'
  block: 'block_broken' | 'block_point' | 'block_out'
  dig: 'dig_excellent' | 'dig_good' | 'dig_moderate' | 'dig_bad'
  freeball: 'freeball_good' | 'freeball_bad'
  error: 'error_net_touch' | 'error_violation' | 'error_bad_contact' | 'error_foot_fault'
}

export type Action = keyof ContactResultByAction
export type ContactResult = ContactResultByAction[Action]
export type Outcome = 'point' | 'continue' | 'error'
export interface Contact {
  id: ID
  matchId: ID
  setId: ID
  rallyId: ID
  seq: number // order within the rally
  teamId: ID
  playerId?: ID
  action: Action | 'set'
  result?: ContactResult
  outcome?: Outcome
  rating?: 0 | 1 | 2 | 3
  fromZone?: number
  toZone?: number
}

export const ACTION_LABELS: Record<Action, string> = {
  serve: 'Serve',
  receive: 'Receive',
  attack: 'Attack',
  block: 'Block',
  dig: 'Dig',
  freeball: 'Free ball',
  error: 'Error',
}

export const CONTACT_RESULT_LABELS: Record<ContactResult, string> = {
  serve_in_play: 'In play',
  serve_missed: 'Missed serve',
  serve_ace: 'Ace',
  receive_excellent: 'Excellent',
  receive_good: 'Good',
  receive_moderate: 'Moderate',
  receive_bad: 'Bad',
  attack_point: 'Point',
  attack_blocked: 'Blocked for point',
  attack_block_touch: 'Block touch, rally continues',
  attack_easy: 'Easy attack, rally continues',
  attack_difficult: 'Difficult attack, rally continues',
  block_broken: 'Broken block, rally continues',
  block_point: 'Block point',
  block_out: 'Block-out',
  dig_excellent: 'Excellent',
  dig_good: 'Good',
  dig_moderate: 'Moderate',
  dig_bad: 'Bad',
  freeball_good: 'Good pass',
  freeball_bad: 'Bad pass',
  error_net_touch: 'Net touch',
  error_violation: 'Violation / overreach',
  error_bad_contact: 'Bad contact',
  error_foot_fault: 'Foot fault',
}

export const LEGACY_OUTCOME_LABELS: Record<Outcome, string> = {
  point: 'Point',
  continue: 'Continue',
  error: 'Error',
}

export interface ContactActionOption<A extends Action = Action> {
  value: A
  results: { value: ContactResultByAction[A]; label: string }[]
}
