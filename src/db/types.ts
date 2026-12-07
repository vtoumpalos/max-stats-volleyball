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

export type Action =
  | 'serve' | 'receive' | 'set' | 'attack' | 'block' | 'dig' | 'freeball'

// point = ace / kill / block point, error = fault, continue = play goes on
export type Outcome = 'point' | 'continue' | 'error'

export interface Contact {
  id: ID
  matchId: ID
  setId: ID
  rallyId: ID
  seq: number // order within the rally
  teamId: ID
  playerId?: ID
  action: Action
  outcome: Outcome
  rating?: 0 | 1 | 2 | 3 // quality, mainly for receive, dig, set
  fromZone?: number // 1-6, optional, for later charts
  toZone?: number
}