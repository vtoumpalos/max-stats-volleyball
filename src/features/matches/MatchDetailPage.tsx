import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db/db'
import { endMatchNow, endSetNow } from '../../db/live'
import LiveTracker from './LiveTracker'
import {
  EVALUATION_LABELS,
  ERROR_TYPE_LABELS,
  LEGACY_OUTCOME_LABELS,
  SKILL_LABELS,
} from '../../db/types'
import type { Contact, GameSet, ID, Player, Rally, Team } from '../../db/types'

interface PlayerSetStats {
  teamId: ID
  playerId?: ID
  total: number
  events: Map<string, number>
}

function contactDescription(contact: Contact): string {
  if (contact.errorType && !contact.skillCode && !contact.evaluationCode) {
    return `Generic error — ${ERROR_TYPE_LABELS[contact.errorType]}`
  }
  if (contact.skillCode && contact.evaluationCode) {
    return `${contact.skillCode}${contact.evaluationCode} — ${SKILL_LABELS[contact.skillCode]}: ${EVALUATION_LABELS[contact.skillCode][contact.evaluationCode] ?? ''}${contact.errorType ? ` (${ERROR_TYPE_LABELS[contact.errorType]})` : ''}`
  }
  return `Legacy ${contact.action ?? 'contact'}: ${
    contact.result?.replaceAll('_', ' ') ??
    (contact.outcome ? LEGACY_OUTCOME_LABELS[contact.outcome] : 'recorded')
  }${contact.rating !== undefined ? ` (${contact.rating})` : ''}`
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
        total: 0,
        events: new Map(),
      }
      summaries.set(key, stats)
    }

    stats.total++
    const label = contactDescription(contact)
    stats.events.set(label, (stats.events.get(label) ?? 0) + 1)
  }
  return [...summaries.values()]
}

interface Props {
  matchId: ID
  onBack: () => void
  readOnly?: boolean
}

function finalScore(set: GameSet, rallies: Rally[]): { home: number; away: number } | null {
  const done = rallies
    .filter((r) => r.setId === set.id && r.winnerTeamId)
    .sort((a, b) => a.seq - b.seq)
  const last = done[done.length - 1]
  if (!last) return null
  return { home: last.homeScoreAfter ?? 0, away: last.awayScoreAfter ?? 0 }
}

export default function MatchDetailPage({ matchId, onBack, readOnly = false }: Props) {
  const [endSetError, setEndSetError] = useState<string | null>(null)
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
  const timeouts = useLiveQuery(
    () => db.timeouts.where('matchId').equals(matchId).sortBy('recordedAt'),
    [matchId],
  )
  const players = useLiveQuery(
    () => (match
      ? db.players.where('teamId').anyOf([match.homeTeamId, match.awayTeamId]).toArray()
      : Promise.resolve([] as Player[])),
    [match?.homeTeamId, match?.awayTeamId],
  )

  if (!match || !sets || !rallies || !contacts || !timeouts || !players || !home || !away) {
    return null
  }

  const activeMatch = match
  const matchRallies = rallies
  const currentSet = sets.find((s) => s.status === 'in_progress')
  const currentSetRallies = currentSet
    ? rallies.filter((rally) => rally.setId === currentSet.id).sort((a, b) => a.seq - b.seq)
    : []
  const lastCurrentRally = currentSetRallies[currentSetRallies.length - 1]
  const hasOpenRally = Boolean(
    lastCurrentRally &&
      !lastCurrentRally.winnerTeamId &&
      contacts.some((contact) => contact.rallyId === lastCurrentRally.id),
  )
  const playerById = new Map(players.map((player) => [player.id, player]))
  const teamById = new Map<ID, Team>([
    [home.id, home],
    [away.id, away],
  ])
  const contactsByRally = new Map<ID, Contact[]>()
  for (const contact of contacts) {
    const rallyContacts = contactsByRally.get(contact.rallyId) ?? []
    rallyContacts.push(contact)
    contactsByRally.set(contact.rallyId, rallyContacts)
  }
  for (const rallyContacts of contactsByRally.values()) {
    rallyContacts.sort((a, b) => b.seq - a.seq)
  }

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

  async function handleEndSet() {
    if (!currentSet || hasOpenRally) return
    const score = finalScore(currentSet, matchRallies) ?? { home: 0, away: 0 }
    const nextSetNumber = currentSet.number + 1
    const nextAction =
      nextSetNumber <= activeMatch.bestOf
        ? `start set ${nextSetNumber}`
        : 'finish the match'
    if (
      !confirm(
        `End set ${currentSet.number} at ${score.home}–${score.away} and ${nextAction}?`,
      )
    ) {
      return
    }

    setEndSetError(null)
    try {
      await endSetNow(matchId, currentSet.id)
    } catch (error) {
      setEndSetError(error instanceof Error ? error.message : String(error))
    }
  }

  return (
    <div className="w-full px-4 py-6">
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
        {!readOnly && match.status === 'in_progress' && (
          <div className="flex shrink-0 flex-wrap gap-2">
            {currentSet && (
              <button
                onClick={handleEndSet}
                disabled={hasOpenRally}
                title={
                  hasOpenRally ? 'Finish or undo the current rally before ending the set.' : ''
                }
                className="rounded-lg border border-amber-700 px-3 py-1.5 text-sm font-medium text-amber-300 hover:bg-amber-950 disabled:cursor-not-allowed disabled:opacity-40"
              >
                End set
              </button>
            )}
            <button
              onClick={handleEndMatch}
              className="rounded-lg border border-red-700 px-3 py-1.5 text-sm font-medium text-red-400 hover:bg-red-950"
            >
              End match
            </button>
          </div>
        )}
      </div>
      {endSetError && (
        <p role="alert" className="mb-4 text-sm text-red-400">
          Could not end set: {endSetError}
        </p>
      )}
      {hasOpenRally && match.status === 'in_progress' && (
        <p className="mb-4 text-sm text-slate-400">
          Finish or undo the current rally before ending the set.
        </p>
      )}

      {match.status === 'completed' && (
        <div className="mb-6 rounded-lg bg-emerald-900/40 border border-emerald-700 px-4 py-3 font-semibold text-emerald-300">
          {homeSetWins === awaySetWins
            ? `🏁 Match ended ${homeSetWins}–${awaySetWins}`
            : `🏆 ${homeSetWins > awaySetWins ? home.name : away.name} wins ${Math.max(homeSetWins, awaySetWins)}–${Math.min(homeSetWins, awaySetWins)}`}
        </div>
      )}

      {currentSet && (
        <LiveTracker
          match={match}
          set={currentSet}
          home={home}
          away={away}
          readOnly={readOnly}
        />
      )}

      <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-400 mb-2">
        Sets
      </h3>
      <ul className="space-y-2">
        {sets.map((set) => {
          const score = finalScore(set, rallies)
          const completedRallies = matchRallies
            .filter((rally) => rally.setId === set.id && rally.winnerTeamId)
            .sort((a, b) => a.seq - b.seq)
          const setTimeouts = timeouts.filter((timeout) => timeout.setId === set.id)
          const setHistoryActions = [
            ...completedRallies.map((rally) => ({
              type: 'point' as const,
              rally,
              homeScore: rally.homeScoreAfter ?? 0,
              awayScore: rally.awayScoreAfter ?? 0,
            })),
            ...setTimeouts.map((timeout) => ({
              type: 'timeout' as const,
              timeout,
              homeScore: timeout.homeScore,
              awayScore: timeout.awayScore,
            })),
          ]
            .sort((a, b) => {
              const scoreDifference =
                a.homeScore + a.awayScore - (b.homeScore + b.awayScore)
              if (scoreDifference !== 0) return scoreDifference
              if (a.type === 'timeout' && b.type === 'timeout') {
                return a.timeout.recordedAt - b.timeout.recordedAt
              }
              if (a.type !== b.type) return a.type === 'point' ? -1 : 1
              return a.type === 'point' && b.type === 'point'
                ? a.rally.seq - b.rally.seq
                : 0
            })
            .reverse()
          return (
            <li
              key={set.id}
              className="rounded-lg bg-slate-800 border border-slate-700 px-3 py-2"
            >
              <div className="flex items-center gap-2">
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
              </div>
              <details className="mt-2 border-t border-slate-700 pt-2">
                <summary className="cursor-pointer text-sm text-sky-300">
                  Set history ({completedRallies.length} points · {setTimeouts.length} timeouts)
                </summary>
                {setHistoryActions.length === 0 ? (
                  <p className="mt-2 text-sm text-slate-500">
                    No set actions recorded yet.
                  </p>
                ) : (
                  <ol className="mt-2 space-y-3">
                    {setHistoryActions.map((action) => {
                      if (action.type === 'timeout') {
                        return (
                          <li
                            key={`timeout:${action.timeout.id}`}
                            className="rounded-md border border-amber-900/60 bg-amber-950/20 p-2 text-sm"
                          >
                            <span className="font-medium text-amber-200">Timeout</span>
                            {' · '}
                            {teamById.get(action.timeout.teamId)?.name ?? 'Unknown team'} at{' '}
                            <span className="font-mono tabular-nums">
                              {action.timeout.homeScore}–{action.timeout.awayScore}
                            </span>
                          </li>
                        )
                      }

                      const { rally } = action
                      const rallyContacts = contactsByRally.get(rally.id) ?? []
                      const winnerName = rally.winnerTeamId
                        ? teamById.get(rally.winnerTeamId)?.name ?? 'Unknown team'
                        : 'Unknown team'
                      return (
                        <li
                          key={rally.id}
                          className="rounded-md bg-slate-900/60 p-2 text-sm"
                        >
                          <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
                            <span className="font-medium">
                              Point {rally.seq} · {winnerName} won
                            </span>
                            <span className="font-mono tabular-nums text-slate-300">
                              {rally.homeScoreAfter ?? 0}–{rally.awayScoreAfter ?? 0}
                            </span>
                          </div>
                          {rallyContacts.length === 0 ? (
                            <p className="text-xs text-slate-500">No actions recorded.</p>
                          ) : (
                            <ol className="space-y-1">
                              {rallyContacts.map((contact) => {
                                const player = contact.playerId
                                  ? playerById.get(contact.playerId)
                                  : undefined
                                const teamName =
                                  teamById.get(contact.teamId)?.name ?? 'Unknown team'
                                const playerName = player
                                  ? `#${player.number}${player.name ? ` ${player.name}` : ''}`
                                  : contact.playerId
                                    ? 'Player unavailable'
                                    : 'Unassigned'
                                return (
                                  <li
                                    key={contact.id}
                                    className="text-slate-300"
                                  >
                                    <span className="text-slate-500">{contact.seq}.</span>{' '}
                                    <span className="text-slate-400">{teamName}</span> ·{' '}
                                    <span>{playerName}</span> · {contactDescription(contact)}
                                  </li>
                                )
                              })}
                            </ol>
                          )}
                        </li>
                      )
                    })}
                  </ol>
                )}
              </details>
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
                      <div className="divide-y divide-slate-700">
                        {stats.map((row) => {
                          const player = row.playerId
                            ? playerById.get(row.playerId)
                            : undefined
                          const teamName = row.teamId === home.id ? home.name : away.name
                          return (
                            <div
                              key={`${row.teamId}:${row.playerId ?? 'unassigned'}`}
                              className="py-3 first:pt-1 last:pb-1"
                            >
                              <div className="flex items-baseline justify-between gap-3">
                                <div>
                                  <span className="font-medium">
                                    {player
                                      ? `#${player.number}${player.name ? ` ${player.name}` : ''}`
                                      : row.playerId
                                        ? 'Player unavailable'
                                        : 'Unassigned'}
                                  </span>
                                  <span className="ml-2 text-xs text-slate-400">{teamName}</span>
                                </div>
                                <span className="shrink-0 text-xs text-slate-400">
                                  {row.total} contacts
                                </span>
                              </div>
                              <ul className="mt-2 space-y-1 text-sm">
                                {Array.from(row.events, ([label, count]) => (
                                  <li key={label}>
                                    {label} ×{count}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )
                        })}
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
