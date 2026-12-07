import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db/db'
import { endMatchNow } from '../../db/live'
import LiveTracker from './LiveTracker'
import type { Action, Contact, GameSet, ID, Player, Rally } from '../../db/types'

const STAT_ACTIONS: { value: Action; label: string }[] = [
  { value: 'serve', label: 'Serve' },
  { value: 'receive', label: 'Receive' },
  { value: 'set', label: 'Set' },
  { value: 'attack', label: 'Attack' },
  { value: 'block', label: 'Block' },
  { value: 'dig', label: 'Dig' },
  { value: 'freeball', label: 'Free ball' },
]

interface PlayerSetStats {
  teamId: ID
  playerId?: ID
  actions: Record<Action, number>
  points: number
  errors: number
  ratingTotal: number
  ratedContacts: number
  total: number
}

function summarizeSet(contacts: Contact[], setId: ID): PlayerSetStats[] {
  const summaries = new Map<string, PlayerSetStats>()
  for (const contact of contacts) {
    if (contact.setId !== setId) continue
    const key = `${contact.teamId}:${contact.playerId ?? 'unassigned'}`
    let stats = summaries.get(key)
    if (!stats) {
      stats = {
        teamId: contact.teamId,
        playerId: contact.playerId,
        actions: {
          serve: 0,
          receive: 0,
          set: 0,
          attack: 0,
          block: 0,
          dig: 0,
          freeball: 0,
        },
        points: 0,
        errors: 0,
        ratingTotal: 0,
        ratedContacts: 0,
        total: 0,
      }
      summaries.set(key, stats)
    }

    stats.actions[contact.action]++
    stats.total++
    if (contact.outcome === 'point') stats.points++
    if (contact.outcome === 'error') stats.errors++
    if (contact.rating !== undefined) {
      stats.ratingTotal += contact.rating
      stats.ratedContacts++
    }
  }
  return [...summaries.values()]
}

interface Props {
  matchId: ID
  onBack: () => void
}

function finalScore(set: GameSet, rallies: Rally[]): { home: number; away: number } | null {
  const done = rallies
    .filter((r) => r.setId === set.id && r.winnerTeamId)
    .sort((a, b) => a.seq - b.seq)
  const last = done[done.length - 1]
  if (!last) return null
  return { home: last.homeScoreAfter ?? 0, away: last.awayScoreAfter ?? 0 }
}

export default function MatchDetailPage({ matchId, onBack }: Props) {
  const match = useLiveQuery(() => db.matches.get(matchId), [matchId])
  const home = useLiveQuery(
    () => (match ? db.teams.get(match.homeTeamId) : undefined),
    [match?.homeTeamId],
  )
  const away = useLiveQuery(
    () => (match ? db.teams.get(match.awayTeamId) : undefined),
    [match?.awayTeamId],
  )
  const sets = useLiveQuery(
    () => db.sets.where('matchId').equals(matchId).sortBy('number'),
    [matchId],
  )
  const rallies = useLiveQuery(
    () => db.rallies.where('matchId').equals(matchId).toArray(),
    [matchId],
  )
  const contacts = useLiveQuery(
    () => db.contacts.where('matchId').equals(matchId).toArray(),
    [matchId],
  )
  const players = useLiveQuery(
    () => (match
      ? db.players.where('teamId').anyOf([match.homeTeamId, match.awayTeamId]).toArray()
      : Promise.resolve([] as Player[])),
    [match?.homeTeamId, match?.awayTeamId],
  )

  if (!match || !sets || !rallies || !contacts || !players || !home || !away) return null

  const currentSet = sets.find((s) => s.status === 'in_progress')
  const playerById = new Map(players.map((player) => [player.id, player]))

  let homeSetWins = 0
  let awaySetWins = 0
  for (const s of sets) {
    if (s.status !== 'completed') continue
    const score = finalScore(s, rallies)
    if (!score || score.home === score.away) continue
    if (score.home > score.away) homeSetWins++
    else awaySetWins++
  }

  async function handleEndMatch() {
    if (confirm('End this match now? The score and all recorded stats are kept.')) {
      await endMatchNow(matchId)
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <button onClick={onBack} className="mb-4 text-sm text-sky-400 hover:text-sky-300">
        ← Matches
      </button>

      <h2 className="text-2xl font-bold mb-1">
        {home.name} <span className="text-slate-400">{homeSetWins}</span>
        <span className="text-slate-500"> – </span>
        <span className="text-slate-400">{awaySetWins}</span> {away.name}
      </h2>
      <div className="mb-6 flex items-center justify-between gap-3">
        <p className="text-sm text-slate-400">
          Best of {match.bestOf} · {new Date(match.date).toLocaleDateString()}
          {match.location ? ` · ${match.location}` : ''} ·{' '}
          {match.status === 'in_progress' ? 'In progress' : 'Completed'}
        </p>
        {match.status === 'in_progress' && (
          <button
            onClick={handleEndMatch}
            className="shrink-0 rounded-lg border border-red-700 px-3 py-1.5 text-sm font-medium text-red-400 hover:bg-red-950"
          >
            End match
          </button>
        )}
      </div>

      {match.status === 'completed' && (
        <div className="mb-6 rounded-lg bg-emerald-900/40 border border-emerald-700 px-4 py-3 font-semibold text-emerald-300">
          {homeSetWins === awaySetWins
            ? `🏁 Match ended ${homeSetWins}–${awaySetWins}`
            : `🏆 ${homeSetWins > awaySetWins ? home.name : away.name} wins ${Math.max(homeSetWins, awaySetWins)}–${Math.min(homeSetWins, awaySetWins)}`}
        </div>
      )}

      {currentSet && <LiveTracker match={match} set={currentSet} home={home} away={away} />}

      <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-400 mb-2">
        Sets
      </h3>
      <ul className="space-y-2">
        {sets.map((set) => {
          const score = finalScore(set, rallies)
          return (
            <li
              key={set.id}
              className="flex items-center gap-2 rounded-lg bg-slate-800 border border-slate-700 px-3 py-2"
            >
              <span className="flex-1 font-medium">Set {set.number}</span>
              {score && (
                <span className="font-mono tabular-nums text-slate-200">
                  {score.home}–{score.away}
                </span>
              )}
              <span className="text-xs text-slate-400">to {set.pointsToWin}</span>
              <span
                className={`rounded px-1.5 py-0.5 text-xs ${
                  set.status === 'in_progress'
                    ? 'bg-emerald-900 text-emerald-300'
                    : 'bg-slate-700 text-slate-300'
                }`}
              >
                {set.status === 'in_progress' ? 'Live' : 'Done'}
              </span>
            </li>
          )
        })}
      </ul>

      {match.status === 'completed' && (
        <section className="mt-8">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-400 mb-3">
            Player stats by set
          </h3>
          {contacts.length === 0 ? (
            <p className="text-sm text-slate-500">No contacts were recorded for this match.</p>
          ) : (
            <div className="space-y-4">
              {sets.map((set) => {
                const stats = summarizeSet(contacts, set.id).sort((a, b) => {
                  const teamOrder =
                    (a.teamId === match.homeTeamId ? 0 : 1) -
                    (b.teamId === match.homeTeamId ? 0 : 1)
                  if (teamOrder !== 0) return teamOrder
                  if (!a.playerId) return 1
                  if (!b.playerId) return -1
                  return (
                    (playerById.get(a.playerId)?.number ?? Number.MAX_SAFE_INTEGER) -
                    (playerById.get(b.playerId)?.number ?? Number.MAX_SAFE_INTEGER)
                  )
                })
                return (
                  <div
                    key={set.id}
                    className="rounded-lg bg-slate-800 border border-slate-700 p-3"
                  >
                    <h4 className="font-semibold mb-2">Set {set.number}</h4>
                    {stats.length === 0 ? (
                      <p className="text-sm text-slate-500">No contacts recorded.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[760px] text-sm">
                          <thead>
                            <tr className="text-left text-xs text-slate-400">
                              <th className="py-2 pr-3">Player / team</th>
                              <th className="px-2 py-2 text-right">Contacts</th>
                              {STAT_ACTIONS.map((action) => (
                                <th key={action.value} className="px-2 py-2 text-right">
                                  {action.label}
                                </th>
                              ))}
                              <th className="px-2 py-2 text-right">Points</th>
                              <th className="px-2 py-2 text-right">Errors</th>
                              <th className="pl-2 py-2 text-right">Avg quality</th>
                            </tr>
                          </thead>
                          <tbody>
                            {stats.map((row) => {
                              const player = row.playerId
                                ? playerById.get(row.playerId)
                                : undefined
                              const teamName =
                                row.teamId === home.id ? home.name : away.name
                              return (
                                <tr
                                  key={`${row.teamId}:${row.playerId ?? 'unassigned'}`}
                                  className="border-t border-slate-700"
                                >
                                  <td className="py-2 pr-3">
                                    <div className="font-medium">
                                      {player
                                        ? `#${player.number}${player.name ? ` ${player.name}` : ''}`
                                        : row.playerId
                                          ? 'Player unavailable'
                                          : 'Unassigned'}
                                    </div>
                                    <div className="text-xs text-slate-400">{teamName}</div>
                                  </td>
                                  <td className="px-2 py-2 text-right tabular-nums">
                                    {row.total}
                                  </td>
                                  {STAT_ACTIONS.map((action) => (
                                    <td
                                      key={action.value}
                                      className="px-2 py-2 text-right tabular-nums"
                                    >
                                      {row.actions[action.value]}
                                    </td>
                                  ))}
                                  <td className="px-2 py-2 text-right tabular-nums">
                                    {row.points}
                                  </td>
                                  <td className="px-2 py-2 text-right tabular-nums">
                                    {row.errors}
                                  </td>
                                  <td className="pl-2 py-2 text-right tabular-nums">
                                    {row.ratedContacts
                                      ? (row.ratingTotal / row.ratedContacts).toFixed(1)
                                      : '—'}
                                  </td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
