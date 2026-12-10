import Dexie, { type Table } from 'dexie'
import type {
  Contact,
  EvaluationCode,
  GameSet,
  Match,
  Player,
  Rally,
  SetLineup,
  SkillCode,
  Team,
  TimeoutEvent,
} from './types'

const STORES = {
  teams: 'id, name, isMine',
  players: 'id, teamId',
  matches: 'id, date, status',
  sets: 'id, matchId',
  rallies: 'id, matchId, setId, [setId+seq]',
  contacts: 'id, matchId, rallyId, playerId, [rallyId+seq]',
}
const SET_LINEUP_STORE = 'id, setId, teamId, &[setId+teamId]'
const TIMEOUT_STORE = 'id, matchId, setId, teamId, recordedAt'

const LEGACY_RESULT_CODES: Record<
  string,
  { skillCode: SkillCode; evaluationCode: EvaluationCode }
> = {
  'serve:serve_missed': { skillCode: 'S', evaluationCode: '=' },
  'serve:serve_ace': { skillCode: 'S', evaluationCode: '#' },
  'receive:receive_excellent': { skillCode: 'R', evaluationCode: '#' },
  'receive:receive_good': { skillCode: 'R', evaluationCode: '+' },
  'receive:receive_moderate': { skillCode: 'R', evaluationCode: '-' },
  'receive:receive_bad': { skillCode: 'R', evaluationCode: '/' },
  'attack:attack_point': { skillCode: 'A', evaluationCode: '#' },
  'attack:attack_blocked': { skillCode: 'A', evaluationCode: '/' },
  'attack:attack_block_touch': { skillCode: 'A', evaluationCode: '!' },
  'attack:attack_easy': { skillCode: 'A', evaluationCode: '-' },
  'attack:attack_difficult': { skillCode: 'A', evaluationCode: '+' },
  'block:block_broken': { skillCode: 'B', evaluationCode: '+' },
  'block:block_point': { skillCode: 'B', evaluationCode: '#' },
  'block:block_out': { skillCode: 'B', evaluationCode: '-' },
  'dig:dig_excellent': { skillCode: 'D', evaluationCode: '#' },
  'dig:dig_good': { skillCode: 'D', evaluationCode: '+' },
  'dig:dig_moderate': { skillCode: 'D', evaluationCode: '!' },
  'dig:dig_bad': { skillCode: 'D', evaluationCode: '-' },
  'freeball:freeball_good': { skillCode: 'F', evaluationCode: '+' },
  'freeball:freeball_bad': { skillCode: 'F', evaluationCode: '/' },
}

class VolleyDB extends Dexie {
  teams!: Table<Team, string>
  players!: Table<Player, string>
  matches!: Table<Match, string>
  sets!: Table<GameSet, string>
  setLineups!: Table<SetLineup, string>
  rallies!: Table<Rally, string>
  contacts!: Table<Contact, string>
  timeouts!: Table<TimeoutEvent, string>

  constructor() {
    super('max-stats-volleyball')
    this.version(1).stores(STORES)
    this.version(2)
      .stores(STORES)
      .upgrade(async (transaction) => {
        await transaction.table('contacts').toCollection().modify((contact: Contact) => {
          if (!contact.action || !contact.result || contact.skillCode) return
          const codes = LEGACY_RESULT_CODES[`${contact.action}:${contact.result}`]
          if (!codes) return
          contact.skillCode = codes.skillCode
          contact.evaluationCode = codes.evaluationCode
        })
      })
    this.version(3).stores({ ...STORES, setLineups: SET_LINEUP_STORE })
    this.version(4).stores({
      ...STORES,
      setLineups: SET_LINEUP_STORE,
      timeouts: TIMEOUT_STORE,
    })
  }
}

export const db = new VolleyDB()