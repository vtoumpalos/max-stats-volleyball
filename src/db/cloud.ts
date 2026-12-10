import { createClient } from '@supabase/supabase-js'
import { db } from './db'
import type {
  Contact,
  GameSet,
  Match,
  Player,
  Rally,
  SetLineup,
  Team,
  TimeoutEvent,
} from './types'

interface SharedState {
  teams: Team[]
  players: Player[]
  matches: Match[]
  sets: GameSet[]
  setLineups: SetLineup[]
  rallies: Rally[]
  contacts: Contact[]
  timeouts: TimeoutEvent[]
}

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

export const supabase =
  supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null

let editorUserId: string | null = null
let currentRevision: number | null = null

export function setEditorUser(userId: string | null): void {
  editorUserId = userId
}

export function requireEditorAccess(): void {
  if (supabase && !editorUserId) {
    throw new Error('Sign in with an editor account to change shared match data.')
  }
}

export async function hasLocalData(): Promise<boolean> {
  const counts = await Promise.all([
    db.teams.count(),
    db.players.count(),
    db.matches.count(),
    db.sets.count(),
    db.setLineups.count(),
    db.rallies.count(),
    db.contacts.count(),
    db.timeouts.count(),
  ])
  return counts.some((count) => count > 0)
}

export async function publishLocalData(): Promise<boolean> {
  if (!supabase) return true
  if (!editorUserId) throw new Error('Sign in with an editor account to publish data.')

  try {
    if (currentRevision === null) await refreshSharedData()
    if (currentRevision === null) throw new Error('Shared data has not loaded yet.')
    const state = await readLocalState()
    const { data, error } = await supabase.rpc('save_shared_app_state', {
      p_state: state,
      p_expected_revision: currentRevision,
    })
    if (error) throw error
    if (typeof data !== 'number') {
      throw new Error('Supabase did not return the saved data revision.')
    }

    currentRevision = data
    window.dispatchEvent(new CustomEvent('shared-data-published'))
    return true
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes('SHARED_STATE_CONFLICT')) {
      try {
        await refreshSharedData()
        notify(
          'Another editor saved changes first. The latest shared data has been loaded; please retry your action.',
          'error',
        )
      } catch (refreshError) {
        const refreshMessage =
          refreshError instanceof Error ? refreshError.message : String(refreshError)
        notify(`Could not refresh shared data: ${refreshMessage}`, 'error')
      }
      return false
    }

    notify(
      `Shared save failed: ${message}. Your changes are still on this device.`,
      'error',
      true,
    )
    return false
  }
}

export async function refreshSharedData(): Promise<boolean> {
  if (!supabase) return false
  const { data, error } = await supabase
    .from('shared_app_state')
    .select('state, revision')
    .eq('id', 1)
    .single()
  if (error) throw error
  if (!data || typeof data.revision !== 'number') {
    throw new Error('The shared match-data row is missing or invalid.')
  }

  currentRevision = data.revision
  const state = decodeSharedState(data.state)
  if (!isEmpty(state)) await replaceLocalState(state)
  return !isEmpty(state)
}

export function subscribeToSharedData(onUpdate: () => void): () => void {
  if (!supabase) return () => {}
  const channel = supabase
    .channel('shared-match-data')
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'shared_app_state',
        filter: 'id=eq.1',
      },
      onUpdate,
    )
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}

async function readLocalState(): Promise<SharedState> {
  const [teams, players, matches, sets, setLineups, rallies, contacts, timeouts] =
    await Promise.all([
      db.teams.toArray(),
      db.players.toArray(),
      db.matches.toArray(),
      db.sets.toArray(),
      db.setLineups.toArray(),
      db.rallies.toArray(),
      db.contacts.toArray(),
      db.timeouts.toArray(),
    ])
  return { teams, players, matches, sets, setLineups, rallies, contacts, timeouts }
}

async function replaceLocalState(state: SharedState): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.teams,
      db.players,
      db.matches,
      db.sets,
      db.setLineups,
      db.rallies,
      db.contacts,
      db.timeouts,
    ],
    async () => {
      await Promise.all([
        db.teams.clear(),
        db.players.clear(),
        db.matches.clear(),
        db.sets.clear(),
        db.setLineups.clear(),
        db.rallies.clear(),
        db.contacts.clear(),
        db.timeouts.clear(),
      ])
      await Promise.all([
        db.teams.bulkPut(state.teams),
        db.players.bulkPut(state.players),
        db.matches.bulkPut(state.matches),
        db.sets.bulkPut(state.sets),
        db.setLineups.bulkPut(state.setLineups),
        db.rallies.bulkPut(state.rallies),
        db.contacts.bulkPut(state.contacts),
        db.timeouts.bulkPut(state.timeouts),
      ])
    },
  )
}

function decodeSharedState(value: unknown): SharedState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Supabase returned an invalid shared-data snapshot.')
  }
  const source = value as Record<string, unknown>
  const rows = <T>(key: keyof SharedState): T[] => {
    const valueForKey = source[key]
    if (valueForKey === undefined) return []
    if (!Array.isArray(valueForKey)) {
      throw new Error(`Supabase returned invalid data for ${key}.`)
    }
    return valueForKey as T[]
  }
  return {
    teams: rows<Team>('teams'),
    players: rows<Player>('players'),
    matches: rows<Match>('matches'),
    sets: rows<GameSet>('sets'),
    setLineups: rows<SetLineup>('setLineups'),
    rallies: rows<Rally>('rallies'),
    contacts: rows<Contact>('contacts'),
    timeouts: rows<TimeoutEvent>('timeouts'),
  }
}

function isEmpty(state: SharedState): boolean {
  return Object.values(state).every((rows) => rows.length === 0)
}

function notify(message: string, type: 'error', retryable = false): void {
  window.dispatchEvent(
    new CustomEvent('shared-data-notice', { detail: { message, type, retryable } }),
  )
}
