import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db/db'
import { logContact, undoLastContact } from '../../db/live'
import type { Action, Contact, GameSet, ID, Match, Outcome, Player, Team } from '../../db/types'

const ACTIONS: { value: Action; label: string }[] = [
  { value: 'serve', label: 'Serve' },
  { value: 'receive', label: 'Receive' },
  { value: 'set', label: 'Set' },
  { value: 'attack', label: 'Attack' },
  { value: 'block', label: 'Block' },
  { value: 'dig', label: 'Dig' },
  { value: 'freeball', label: 'Free ball' },
]

// after these actions the ball is usually on the other side
const SWITCHING_ACTIONS: Action[] = ['serve', 'attack', 'freeball']

interface Props {
  match: Match
  set: GameSet
  home: Team
  away: Team
}

export default function LiveTracker({ match, set, home, away }: Props) {
  const rallies = useLiveQuery(
    () => db.rallies.where('setId').equals(set.id).sortBy('seq'),
    [set.id],
  )
  const homePlayers = useLiveQuery(
    () => db.players.where('teamId').equals(match.homeTeamId).sortBy('number'),
    [match.homeTeamId],
  )
  const awayPlayers = useLiveQuery(
    () => db.players.where('teamId').equals(match.awayTeamId).sortBy('number'),
    [match.awayTeamId],
  )

  const last = rallies?.[rallies.length - 1]
  const openRally = last && !last.winnerTeamId ? last : undefined
  const lastDone = rallies ? [...rallies].reverse().find((r) => r.winnerTeamId) : undefined

  const contacts = useLiveQuery(
    () =>
      openRally
        ? db.contacts.where('rallyId').equals(openRally.id).sortBy('seq')
        : Promise.resolve([] as Contact[]),
    [openRally?.id],
  )

  const [pendingServer, setPendingServer] = useState<{ setId: ID; teamId: ID } | null>(null)
  const [teamSide, setTeamSide] = useState<'home' | 'away'>('home')
  const [playerId, setPlayerId] = useState<ID | undefined>()
  const [action, setAction] = useState<Action | null>(null)
  const [rating, setRating] = useState<0 | 1 | 2 | 3 | undefined>()
  const [busy, setBusy] = useState(false)

  const servingTeamId =
    openRally?.servingTeamId ??
    lastDone?.winnerTeamId ??
    (pendingServer?.setId === set.id ? pendingServer.teamId : undefined)

  // when a rally ends, preselect the next server's serve (state adjustment during render)
  const rallyKey = `${set.id}:${openRally?.id ?? 'new'}`
  const [prevRallyKey, setPrevRallyKey] = useState(rallyKey)
  if (prevRallyKey !== rallyKey) {
    setPrevRallyKey(rallyKey)
    if (!openRally && servingTeamId) {
      setTeamSide(servingTeamId === match.homeTeamId ? 'home' : 'away')
      setAction('serve')
      setPlayerId(undefined)
      setRating(undefined)
    }
  }

  function chooseServer(teamId: ID) {
    setPendingServer({ setId: set.id, teamId })
    setTeamSide(teamId === match.homeTeamId ? 'home' : 'away')
    setAction('serve')
    setPlayerId(undefined)
    setRating(undefined)
  }

  if (!rallies || !homePlayers || !awayPlayers || !contacts) return null

  const homeScore = lastDone?.homeScoreAfter ?? 0
  const awayScore = lastDone?.awayScoreAfter ?? 0
  const players = (teamSide === 'home' ? homePlayers : awayPlayers).filter((p) => p.active)
  const selectedTeam = teamSide === 'home' ? home : away
  const playerById = new Map<ID, Player>(
    [...homePlayers, ...awayPlayers].map((p) => [p.id, p]),
  )
  const teamById = new Map<ID, Team>([
    [home.id, home],
    [away.id, away],
  ])

  async function commit(outcome: Outcome) {
    if (!action || !servingTeamId || busy) return
    setBusy(true)
    try {
      await logContact({
        match,
        set,
        servingTeamId,
        teamId: teamSide === 'home' ? match.homeTeamId : match.awayTeamId,
        playerId,
        action,
        outcome,
        rating,
      })
      setPlayerId(undefined)
      setRating(undefined)
      if (outcome === 'continue') {
        if (SWITCHING_ACTIONS.includes(action)) {
          setTeamSide((s) => (s === 'home' ? 'away' : 'home'))
        }
        setAction(null)
      }
    } finally {
      setBusy(false)
    }
  }

  const hasAnything = rallies.length > 0 || contacts.length > 0

  return (
    <section className="mb-8">
      {/* Scoreboard */}
      <div className="rounded-lg bg-slate-800 border border-slate-700 p-4 mb-4">
        <div className="flex items-center justify-center gap-4 text-center">
          <ScoreSide name={home.name} serving={servingTeamId === home.id} />
          <span className="text-4xl font-bold tabular-nums">
            {homeScore}
            <span className="text-slate-500 mx-1">:</span>
            {awayScore}
          </span>
          <ScoreSide name={away.name} serving={servingTeamId === away.id} right />
        </div>
        <p className="text-center text-xs text-slate-400 mt-1">
          Set {set.number} · to {set.pointsToWin}
        </p>
      </div>

      {!servingTeamId ? (
        <div className="rounded-lg bg-slate-800 border border-slate-700 p-4 text-center">
          <p className="mb-3 text-sm text-slate-300">Who serves first in set {set.number}?</p>
          <div className="flex justify-center gap-3">
            <button
              onClick={() => chooseServer(home.id)}
              className="rounded-lg bg-sky-600 px-4 py-2 font-semibold hover:bg-sky-500"
            >
              {home.name}
            </button>
            <button
              onClick={() => chooseServer(away.id)}
              className="rounded-lg bg-sky-600 px-4 py-2 font-semibold hover:bg-sky-500"
            >
              {away.name}
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-lg bg-slate-800 border border-slate-700 p-4 space-y-4">
          {/* Team toggle */}
          <div className="flex gap-1 rounded-lg bg-slate-900 p-1">
            {(['home', 'away'] as const).map((side) => (
              <button
                key={side}
                onClick={() => {
                  setTeamSide(side)
                  setPlayerId(undefined)
                }}
                className={`flex-1 rounded-md px-3 py-2 text-sm font-semibold ${
                  teamSide === side
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {side === 'home' ? home.name : away.name}
              </button>
            ))}
          </div>

          {/* Player grid */}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-1.5">
              Player — {selectedTeam.name}
            </p>
            <div className="flex flex-wrap gap-1.5">
              <PickButton active={playerId === undefined} onClick={() => setPlayerId(undefined)}>
                Team
              </PickButton>
              {players.map((p) => (
                <PickButton
                  key={p.id}
                  active={playerId === p.id}
                  onClick={() => setPlayerId(p.id)}
                >
                  #{p.number}
                  {p.name ? ` ${p.name}` : ''}
                </PickButton>
              ))}
            </div>
          </div>

          {/* Action grid */}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-1.5">
              Action
            </p>
            <div className="flex flex-wrap gap-1.5">
              {ACTIONS.map((a) => (
                <PickButton
                  key={a.value}
                  active={action === a.value}
                  onClick={() => setAction(a.value)}
                >
                  {a.label}
                </PickButton>
              ))}
            </div>
          </div>

          {/* Rating */}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-1.5">
              Quality (optional)
            </p>
            <div className="flex gap-1.5">
              {([0, 1, 2, 3] as const).map((r) => (
                <PickButton
                  key={r}
                  active={rating === r}
                  onClick={() => setRating(rating === r ? undefined : r)}
                >
                  {r}
                </PickButton>
              ))}
            </div>
          </div>

          {/* Outcome = commit */}
          <div className="grid grid-cols-3 gap-2">
            <button
              onClick={() => commit('point')}
              disabled={!action || busy}
              className="rounded-lg bg-emerald-600 py-3 font-bold hover:bg-emerald-500 disabled:opacity-40"
            >
              Point
            </button>
            <button
              onClick={() => commit('continue')}
              disabled={!action || busy}
              className="rounded-lg bg-slate-600 py-3 font-bold hover:bg-slate-500 disabled:opacity-40"
            >
              Continue
            </button>
            <button
              onClick={() => commit('error')}
              disabled={!action || busy}
              className="rounded-lg bg-red-600 py-3 font-bold hover:bg-red-500 disabled:opacity-40"
            >
              Error
            </button>
          </div>
        </div>
      )}

      {/* Current rally log + undo */}
      <div className="mt-4 flex items-start gap-2">
        <div className="flex-1">
          {contacts.length > 0 && (
            <>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-1.5">
                Current rally
              </p>
              <ol className="space-y-1">
                {contacts.map((c) => {
                  const player = c.playerId ? playerById.get(c.playerId) : undefined
                  const team = teamById.get(c.teamId)
                  return (
                    <li key={c.id} className="text-sm text-slate-300">
                      <span className="text-slate-500">{c.seq}.</span>{' '}
                      <span className="font-medium">{team?.name}</span>
                      {player ? ` #${player.number}` : ''} · {c.action}
                      {c.rating !== undefined ? ` (${c.rating})` : ''}
                    </li>
                  )
                })}
              </ol>
            </>
          )}
        </div>
        <button
          onClick={() => undoLastContact(match.id)}
          disabled={!hasAnything}
          className="rounded-lg border border-slate-600 px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800 disabled:opacity-40"
        >
          ↩ Undo
        </button>
      </div>
    </section>
  )
}

function ScoreSide({ name, serving, right }: { name: string; serving: boolean; right?: boolean }) {
  return (
    <span className={`flex-1 font-semibold ${right ? 'text-left' : 'text-right'}`}>
      {!right && serving && <span title="serving">🏐 </span>}
      {name}
      {right && serving && <span title="serving"> 🏐</span>}
    </span>
  )
}

function PickButton({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-lg px-3 py-2 text-sm font-medium border ${
        active
          ? 'bg-sky-600 border-sky-500 text-white'
          : 'bg-slate-900 border-slate-600 text-slate-300 hover:border-slate-400'
      }`}
    >
      {children}
    </button>
  )
}
