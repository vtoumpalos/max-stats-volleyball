import Dexie, { type Table } from 'dexie'
import type { Team, Player, Match, GameSet, Rally, Contact } from './types'

class VolleyDB extends Dexie {
  teams!: Table<Team, string>
  players!: Table<Player, string>
  matches!: Table<Match, string>
  sets!: Table<GameSet, string>
  rallies!: Table<Rally, string>
  contacts!: Table<Contact, string>

  constructor() {
    super('max-stats-volleyball')
    this.version(1).stores({
      teams: 'id, name, isMine',
      players: 'id, teamId',
      matches: 'id, date, status',
      sets: 'id, matchId',
      rallies: 'id, matchId, setId, [setId+seq]',
      contacts: 'id, matchId, rallyId, playerId, [rallyId+seq]',
    })
  }
}

export const db = new VolleyDB()