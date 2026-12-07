import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db/db'
import LiveTracker from './LiveTracker'
import type { GameSet, ID, Rally } from '../../db/types'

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

  if (!match || !sets || !rallies || !home || !away) return null

  const currentSet = sets.find((s) => s.status === 'in_progress')

  let homeSetWins = 0
  let awaySetWins = 0
  for (const s of sets) {
    if (s.status !== 'completed') continue
    const score = finalScore(s, rallies)
    if (!score) continue
    if (score.home > score.away) homeSetWins++
    else awaySetWins++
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
      <p className="text-sm text-slate-400 mb-6">
        Best of {match.bestOf} · {new Date(match.date).toLocaleDateString()}
        {match.location ? ` · ${match.location}` : ''} ·{' '}
        {match.status === 'in_progress' ? 'In progress' : 'Completed'}
      </p>

      {match.status === 'completed' && (
        <div className="mb-6 rounded-lg bg-emerald-900/40 border border-emerald-700 px-4 py-3 font-semibold text-emerald-300">
          🏆 {homeSetWins > awaySetWins ? home.name : away.name} wins {Math.max(homeSetWins, awaySetWins)}–
          {Math.min(homeSetWins, awaySetWins)}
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
    </div>
  )
}
