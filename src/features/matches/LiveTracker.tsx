import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db/db'
import { logContact, undoLastContact } from '../../db/live'
import {
  ACTION_LABELS,
  CONTACT_RESULT_LABELS,
  LEGACY_OUTCOME_LABELS,
} from '../../db/types'
import type { Action, Contact, ContactActionOption, ContactResult, GameSet, ID, Match, Player, Team } from '../../db/types'

const ACTIONS: (ContactActionOption & { label: string })[] = [
  {
    value: 'serve',
    label: ACTION_LABELS.serve,
    results: [
      { value: 'serve_in_play', label: CONTACT_RESULT_LABELS.serve_in_play },
      { value: 'serve_missed', label: CONTACT_RESULT_LABELS.serve_missed },
      { value: 'serve_ace', label: CONTACT_RESULT_LABELS.serve_ace },
    ],
  },
  {
    value: 'receive',
    label: ACTION_LABELS.receive,
    results: [
      { value: 'receive_excellent', label: CONTACT_RESULT_LABELS.receive_excellent },
      { value: 'receive_good', label: CONTACT_RESULT_LABELS.receive_good },
      { value: 'receive_moderate', label: CONTACT_RESULT_LABELS.receive_moderate },
      { value: 'receive_bad', label: CONTACT_RESULT_LABELS.receive_bad },
    ],
  },
  {
    value: 'attack',
    label: ACTION_LABELS.attack,
    results: [
      { value: 'attack_point', label: CONTACT_RESULT_LABELS.attack_point },
      { value: 'attack_blocked', label: CONTACT_RESULT_LABELS.attack_blocked },
      { value: 'attack_block_touch', label: CONTACT_RESULT_LABELS.attack_block_touch },
      { value: 'attack_easy', label: CONTACT_RESULT_LABELS.attack_easy },
      { value: 'attack_difficult', label: CONTACT_RESULT_LABELS.attack_difficult },
    ],
  },
  {
    value: 'block',
    label: ACTION_LABELS.block,
    results: [
      { value: 'block_broken', label: CONTACT_RESULT_LABELS.block_broken },
      { value: 'block_point', label: CONTACT_RESULT_LABELS.block_point },
      { value: 'block_out', label: CONTACT_RESULT_LABELS.block_out },
    ],
  },
  {
    value: 'dig',
    label: ACTION_LABELS.dig,
    results: [
      { value: 'dig_excellent', label: CONTACT_RESULT_LABELS.dig_excellent },
      { value: 'dig_good', label: CONTACT_RESULT_LABELS.dig_good },
      { value: 'dig_moderate', label: CONTACT_RESULT_LABELS.dig_moderate },
      { value: 'dig_bad', label: CONTACT_RESULT_LABELS.dig_bad },
    ],
  },
  {
    value: 'freeball',
    label: ACTION_LABELS.freeball,
    results: [
      { value: 'freeball_good', label: CONTACT_RESULT_LABELS.freeball_good },
      { value: 'freeball_bad', label: CONTACT_RESULT_LABELS.freeball_bad },
    ],
  },
  {
    value: 'error',
    label: ACTION_LABELS.error,
    results: [
      { value: 'error_net_touch', label: CONTACT_RESULT_LABELS.error_net_touch },
      { value: 'error_violation', label: CONTACT_RESULT_LABELS.error_violation },
      { value: 'error_bad_contact', label: CONTACT_RESULT_LABELS.error_bad_contact },
      { value: 'error_foot_fault', label: CONTACT_RESULT_LABELS.error_foot_fault },
    ],
  },
]

const RALLY_ENDING_RESULTS: ContactResult[] = [
  'serve_missed',
  'serve_ace',
  'attack_point',
  'attack_blocked',
  'block_point',
  'block_out',
  'error_net_touch',
  'error_violation',
  'error_bad_contact',
  'error_foot_fault',
]
const SWITCHING_RESULTS: ContactResult[] = [
  'serve_in_play',
  'attack_easy',
  'attack_difficult',
  'freeball_good',
  'freeball_bad',
]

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
    }
  }

  function chooseServer(teamId: ID) {
    setPendingServer({ setId: set.id, teamId })
    setTeamSide(teamId === match.homeTeamId ? 'home' : 'away')
    setAction('serve')
    setPlayerId(undefined)
  }

  if (!rallies || !homePlayers || !awayPlayers || !contacts) return null

  const homeScore = lastDone?.homeScoreAfter ?? 0
  const awayScore = lastDone?.awayScoreAfter ?? 0
  const players = (teamSide === 'home' ? homePlayers : awayPlayers).filter((p) => p.active)
  const selectedTeam = teamSide === 'home' ? home : away
  const selectedAction = ACTIONS.find((option) => option.value === action)
  const playerById = new Map<ID, Player>(
    [...homePlayers, ...awayPlayers].map((p) => [p.id, p]),
  )
  const teamById = new Map<ID, Team>([
    [home.id, home],
    [away.id, away],
  ])

  async function commit(result: ContactResult) {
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
        result,
      })
      setPlayerId(undefined)
      if (!RALLY_ENDING_RESULTS.includes(result)) {
        if (SWITCHING_RESULTS.includes(result)) {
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

          {selectedAction && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-1.5">
                {selectedAction.label} result
              </p>
              <div className="grid grid-cols-2 gap-2">
                {selectedAction.results.map((result) => (
                  <button
                    key={result.value}
                    onClick={() => commit(result.value)}
                    disabled={busy}
                    className="rounded-lg bg-slate-600 py-3 px-2 font-semibold hover:bg-slate-500 disabled:opacity-40"
                  >
                    {result.label}
                  </button>
                ))}
              </div>
            </div>
          )}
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
                      {player ? ` #${player.number}` : ''} ·{' '}
                      {c.action === 'set' ? 'Set (old)' : ACTION_LABELS[c.action]}
                      {c.result
                        ? ` · ${CONTACT_RESULT_LABELS[c.result]}`
                        : c.outcome
                          ? ` · ${LEGACY_OUTCOME_LABELS[c.outcome]}${c.rating !== undefined ? ` (${c.rating})` : ''}`
                          : ''}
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
