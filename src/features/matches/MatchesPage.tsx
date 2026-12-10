import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db/db'
import { createMatch, deleteMatch } from '../../db/repo'
import { endMatchNow } from '../../db/live'
import type { ID, Match, Team } from '../../db/types'

interface Props {
  onOpenMatch: (matchId: ID) => void
  readOnly?: boolean
}

export default function MatchesPage({ onOpenMatch, readOnly = false }: Props) {
  const teams = useLiveQuery(() => db.teams.orderBy('name').toArray())
  const matches = useLiveQuery(() => db.matches.orderBy('date').reverse().toArray())

  const [homeTeamId, setHomeTeamId] = useState<ID | ''>('')
  const [awayTeamId, setAwayTeamId] = useState<ID | ''>('')
  const [bestOf, setBestOf] = useState<3 | 5>(5)
  const [location, setLocation] = useState('')

  if (!teams || !matches) return null

  const teamById = new Map(teams.map((t) => [t.id, t]))
  const sameTeam = homeTeamId !== '' && homeTeamId === awayTeamId
  const canCreate = homeTeamId !== '' && awayTeamId !== '' && !sameTeam

  async function handleCreate(e: FormEvent) {
    e.preventDefault()
    if (!canCreate) return
    const match = await createMatch(homeTeamId, awayTeamId, bestOf, location)
    setHomeTeamId('')
    setAwayTeamId('')
    setBestOf(5)
    setLocation('')
    onOpenMatch(match.id)
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <h2 className="text-2xl font-bold mb-4">Matches</h2>

      {readOnly ? null : teams.length < 2 ? (
        <p className="text-sm text-slate-500 mb-8">
          You need at least two teams (yours and an opponent) before starting a match. Add them
          on the Teams tab.
        </p>
      ) : (
        <form
          onSubmit={handleCreate}
          className="mb-8 rounded-lg bg-slate-800 border border-slate-700 p-4 space-y-3"
        >
          <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-400">
            New match
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <TeamSelect
              label="Home team"
              value={homeTeamId}
              onChange={setHomeTeamId}
              teams={teams}
            />
            <span className="text-slate-500 text-sm">vs</span>
            <TeamSelect
              label="Away team"
              value={awayTeamId}
              onChange={setAwayTeamId}
              teams={teams}
            />
          </div>
          {sameTeam && (
            <p className="text-sm text-amber-400">Home and away must be different teams.</p>
          )}
          <div className="flex flex-wrap items-center gap-4">
            <fieldset className="flex items-center gap-3">
              <legend className="sr-only">Format</legend>
              {([3, 5] as const).map((n) => (
                <label key={n} className="flex items-center gap-1.5 text-sm select-none">
                  <input
                    type="radio"
                    name="bestOf"
                    checked={bestOf === n}
                    onChange={() => setBestOf(n)}
                    className="size-4 accent-sky-500"
                  />
                  Best of {n}
                </label>
              ))}
            </fieldset>
            <input
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Location (optional)"
              className="flex-1 min-w-40 rounded-lg bg-slate-900 border border-slate-600 px-3 py-2 placeholder-slate-500 focus:outline-none focus:border-sky-500"
            />
          </div>
          <button
            type="submit"
            disabled={!canCreate}
            className="rounded-lg bg-sky-600 px-4 py-2 font-semibold hover:bg-sky-500 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Start match
          </button>
        </form>
      )}

      {matches.length === 0 ? (
        <p className="text-sm text-slate-500">No matches yet.</p>
      ) : (
        <ul className="space-y-2">
          {matches.map((match) => (
            <MatchRow
              key={match.id}
              match={match}
              home={teamById.get(match.homeTeamId)}
              away={teamById.get(match.awayTeamId)}
              onOpen={() => onOpenMatch(match.id)}
              readOnly={readOnly}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

function TeamSelect({
  label,
  value,
  onChange,
  teams,
}: {
  label: string
  value: ID | ''
  onChange: (id: ID | '') => void
  teams: Team[]
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="flex-1 min-w-36 rounded-lg bg-slate-900 border border-slate-600 px-2 py-2 text-slate-200 focus:outline-none focus:border-sky-500"
    >
      <option value="">{label}…</option>
      {teams.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}
          {t.isMine ? ' ★' : ''}
        </option>
      ))}
    </select>
  )
}

function MatchRow({
  match,
  home,
  away,
  onOpen,
  readOnly,
}: {
  match: Match
  home?: Team
  away?: Team
  onOpen: () => void
  readOnly: boolean
}) {
  async function handleDelete() {
    if (confirm('Delete this match and all of its recorded stats?')) {
      await deleteMatch(match.id)
    }
  }

  async function handleEnd() {
    if (confirm('End this match now? The score and all recorded stats are kept.')) {
      await endMatchNow(match.id)
    }
  }

  return (
    <li className="flex items-center gap-2 rounded-lg bg-slate-800 border border-slate-700 px-3 py-2">
      <button onClick={onOpen} className="flex-1 text-left hover:text-sky-400">
        <span className="font-medium">
          {home?.name ?? '?'} vs {away?.name ?? '?'}
        </span>
        <span className="ml-2 text-xs text-slate-400">
          {new Date(match.date).toLocaleDateString()}
          {match.location ? ` · ${match.location}` : ''}
        </span>
      </button>
      <span
        className={`rounded px-1.5 py-0.5 text-xs ${
          match.status === 'in_progress'
            ? 'bg-emerald-900 text-emerald-300'
            : 'bg-slate-700 text-slate-300'
        }`}
      >
        {match.status === 'in_progress' ? 'Live' : 'Final'}
      </span>
      {!readOnly && match.status === 'in_progress' && (
        <button onClick={handleEnd} className="text-sm text-amber-400 hover:text-amber-300">
          End
        </button>
      )}
      {!readOnly && (
        <button onClick={handleDelete} className="text-sm text-red-400 hover:text-red-300">
          Delete
        </button>
      )}
    </li>
  )
}
