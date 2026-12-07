import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db/db'
import type { ID } from '../../db/types'

interface Props {
  matchId: ID
  onBack: () => void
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

  if (!match || !sets) return null

  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <button onClick={onBack} className="mb-4 text-sm text-sky-400 hover:text-sky-300">
        ← Matches
      </button>

      <h2 className="text-2xl font-bold mb-1">
        {home?.name ?? '…'} vs {away?.name ?? '…'}
      </h2>
      <p className="text-sm text-slate-400 mb-6">
        Best of {match.bestOf} · {new Date(match.date).toLocaleDateString()}
        {match.location ? ` · ${match.location}` : ''} ·{' '}
        {match.status === 'in_progress' ? 'In progress' : 'Completed'}
      </p>

      <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-400 mb-2">
        Sets
      </h3>
      <ul className="space-y-2 mb-8">
        {sets.map((set) => (
          <li
            key={set.id}
            className="flex items-center gap-2 rounded-lg bg-slate-800 border border-slate-700 px-3 py-2"
          >
            <span className="flex-1 font-medium">Set {set.number}</span>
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
        ))}
      </ul>

      <p className="rounded-lg border border-dashed border-slate-700 p-4 text-sm text-slate-500">
        Live stat tracking will live here — rally-by-rally contact logging and the scoreboard
        are the next step.
      </p>
    </div>
  )
}
