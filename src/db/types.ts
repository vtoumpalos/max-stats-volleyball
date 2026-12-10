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

export interface TimeoutEvent {
  id: ID
  matchId: ID
  setId: ID
  teamId: ID
  homeScore: number
  awayScore: number
  recordedAt: number
}

export interface SetLineup {
  id: ID
  setId: ID
  teamId: ID
  playerIds: [ID, ID, ID, ID, ID, ID]
  liberoId?: ID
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

export type SkillCode = 'S' | 'R' | 'A' | 'B' | 'D' | 'E' | 'F'
export type EvaluationCode = '=' | '/' | '-' | '+' | '#' | '!'
export type ErrorType =
  | 'serve_fault'
  | 'net_touch'
  | 'violation'
  | 'bad_contact'
  | 'foot_fault'
  | 'attack_out'
  | 'attack_into_net'
export type GenericErrorType = 'net_touch' | 'violation' | 'foot_fault'
export type Outcome = 'point' | 'continue' | 'error'

export type LegacyAction = 'serve' | 'receive' | 'set' | 'attack' | 'block' | 'dig' | 'freeball' | 'error'
export type LegacyResult =
  | 'serve_in_play' | 'serve_missed' | 'serve_ace'
  | 'receive_excellent' | 'receive_good' | 'receive_moderate' | 'receive_bad'
  | 'attack_point' | 'attack_blocked' | 'attack_block_touch' | 'attack_easy' | 'attack_difficult'
  | 'block_broken' | 'block_point' | 'block_out'
  | 'dig_excellent' | 'dig_good' | 'dig_moderate' | 'dig_bad'
  | 'freeball_good' | 'freeball_bad'
  | 'error_net_touch' | 'error_violation' | 'error_bad_contact' | 'error_foot_fault'

export interface Contact {
  id: ID
  matchId: ID
  setId: ID
  rallyId: ID
  seq: number // order within the rally
  teamId: ID
  playerId?: ID
  skillCode?: SkillCode
  evaluationCode?: EvaluationCode
  errorType?: ErrorType
  action?: LegacyAction
  result?: LegacyResult
  outcome?: Outcome
  rating?: 0 | 1 | 2 | 3
  fromZone?: number
  toZone?: number
}

export const SKILL_LABELS: Record<SkillCode, string> = {
  S: 'Serve',
  R: 'Reception',
  A: 'Attack',
  B: 'Block',
  D: 'Dig',
  E: 'Set',
  F: 'Freeball',
}

export const EVALUATION_LABELS: Record<SkillCode, Partial<Record<EvaluationCode, string>>> = {
  S: {
    '=': 'Error',
    '/': 'Poor',
    '-': 'Negative, opponent free attack',
    '+': 'Positive, opponent some attack',
    '#': 'Ace',
    '!': 'OK, no first tempo possible',
  },
  R: {
    '=': 'Error',
    '/': 'Poor',
    '-': 'Negative, limited attack',
    '+': 'Positive, attack',
    '#': 'Perfect pass',
    '!': 'OK, no first tempo possible',
  },
  A: {
    '=': 'Error',
    '/': 'Poor',
    '-': 'Poor, easily dug',
    '!': 'Blocked for reattack',
    '+': 'Positive, good attack',
    '#': 'Winning attack',
  },
  B: {
    '=': 'Error',
    '/': 'Poor',
    '-': 'Poor, opposition to replay',
    '+': 'Positive, block touch',
    '#': 'Winning block',
    '!': 'Poor, opposition to replay',
  },
  D: {
    '=': 'Error',
    '/': 'Poor',
    '-': 'No structured attack possible',
    '#': 'Perfect dig',
    '+': 'Good dig',
    '!': 'OK, no first tempo possible',
  },
  E: {
    '=': 'Error',
    '/': 'Poor',
    '-': 'Poor',
    '+': 'Positive',
    '#': 'Perfect',
    '!': 'OK',
  },
  F: {
    '=': 'Error',
    '/': 'Poor',
    '!': 'OK, no first tempo possible',
    '-': 'OK, only high set possible',
    '+': 'Good',
    '#': 'Perfect',
  },
}

export const ERROR_TYPE_LABELS: Record<ErrorType, string> = {
  serve_fault: 'Missed serve',
  net_touch: 'Net touch',
  violation: 'Violation / overreach',
  bad_contact: 'Bad contact',
  foot_fault: 'Foot fault',
  attack_out: 'Attack out',
  attack_into_net: 'Attack into the net',
}

export const LEGACY_OUTCOME_LABELS: Record<Outcome, string> = {
  point: 'Point',
  continue: 'Continue',
  error: 'Error',
}
