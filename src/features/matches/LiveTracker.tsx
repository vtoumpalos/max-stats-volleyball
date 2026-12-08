import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db/db'
import {
  doesContactEndRally,
  logContact,
  shouldSwitchTeamSide,
  undoLastContact,
} from '../../db/live'
import {
  EVALUATION_LABELS,
  ERROR_TYPE_LABELS,
  LEGACY_OUTCOME_LABELS,
  SKILL_LABELS,
} from '../../db/types'
import type {
  Contact,
  ErrorType,
  EvaluationCode,
  GameSet,
  ID,
  Match,
  Player,
  Rally,
  SkillCode,
  Team,
} from '../../db/types'

const SKILLS: SkillCode[] = ['S', 'R', 'E', 'A', 'B', 'D', 'F']
const ERROR_SKILLS: SkillCode[] = ['S', 'R', 'A', 'B', 'D', 'E', 'F']
const EVALUATIONS: Record<Exclude<SkillCode, 'E'>, EvaluationCode[]> = {
  S: ['/', '-', '+', '#', '!'],
  R: ['/', '-', '+', '#', '!'],
  A: ['/', '-', '!', '+', '#'],
  B: ['/', '-', '+', '#', '!'],
  D: ['/', '-', '#', '+', '!'],
  F: ['/', '!', '-', '+', '#'],
}
const SET_EVALUATIONS: EvaluationCode[] = ['/', '-', '+', '#', '!']
const QUALITY_LABELS: Record<EvaluationCode, string> = {
  '=': 'Error',
  '#': 'Perfect',
  '/': 'Poor',
  '!': 'Neutral',
  '+': 'Positive',
  '-': 'Negative',
}
const ERROR_TYPES: ErrorType[] = [
  'serve_fault',
  'net_touch',
  'violation',
  'bad_contact',
  'foot_fault',
]
interface CourtPoint {
  across: number
  depth: number
}

interface ReceiveFormation {
  setter: CourtPoint
  target: CourtPoint
  opposite: CourtPoint
  middle: CourtPoint
  outsideOne: CourtPoint
  libero: CourtPoint
  outsideTwo: CourtPoint
}

const ROTATION_SPOTS: CourtPoint[] = [
  { across: 0.92, depth: 0.84 },
  { across: 0.92, depth: 0.15 },
  { across: 0.5, depth: 0.15 },
  { across: 0.08, depth: 0.15 },
  { across: 0.08, depth: 0.84 },
  { across: 0.5, depth: 0.84 },
]

const RECEIVE_FORMATIONS: ReceiveFormation[] = [
  {
    setter: { across: 0.92, depth: 0.8 },
    target: { across: 0.66, depth: 0.07 },
    opposite: { across: 0.1, depth: 0.13 },
    middle: { across: 0.42, depth: 0.23 },
    outsideOne: { across: 0.73, depth: 0.6 },
    libero: { across: 0.46, depth: 0.64 },
    outsideTwo: { across: 0.18, depth: 0.62 },
  },
  {
    setter: { across: 0.64, depth: 0.31 },
    target: { across: 0.65, depth: 0.07 },
    opposite: { across: 0.55, depth: 0.11 },
    middle: { across: 0.88, depth: 0.11 },
    outsideOne: { across: 0.8, depth: 0.63 },
    libero: { across: 0.45, depth: 0.63 },
    outsideTwo: { across: 0.2, depth: 0.56 },
  },
  {
    setter: { across: 0.13, depth: 0.25 },
    target: { across: 0.66, depth: 0.08 },
    opposite: { across: 0.9, depth: 0.26 },
    middle: { across: 0.09, depth: 0.09 },
    outsideOne: { across: 0.51, depth: 0.66 },
    libero: { across: 0.8, depth: 0.64 },
    outsideTwo: { across: 0.27, depth: 0.57 },
  },
  {
    setter: { across: 0.11, depth: 0.13 },
    target: { across: 0.65, depth: 0.12 },
    opposite: { across: 0.92, depth: 0.81 },
    middle: { across: 0.45, depth: 0.25 },
    outsideOne: { across: 0.2, depth: 0.61 },
    libero: { across: 0.5, depth: 0.67 },
    outsideTwo: { across: 0.79, depth: 0.61 },
  },
  {
    setter: { across: 0.55, depth: 0.13 },
    target: { across: 0.67, depth: 0.13 },
    opposite: { across: 0.62, depth: 0.87 },
    middle: { across: 0.88, depth: 0.16 },
    outsideOne: { across: 0.18, depth: 0.59 },
    libero: { across: 0.42, depth: 0.64 },
    outsideTwo: { across: 0.79, depth: 0.63 },
  },
  {
    setter: { across: 0.89, depth: 0.14 },
    target: { across: 0.66, depth: 0.13 },
    opposite: { across: 0.11, depth: 0.33 },
    middle: { across: 0.09, depth: 0.13 },
    outsideOne: { across: 0.24, depth: 0.6 },
    libero: { across: 0.81, depth: 0.64 },
    outsideTwo: { across: 0.5, depth: 0.7 },
  },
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
  const [selectedSkill, setSelectedSkill] = useState<SkillCode | 'error' | null>(null)
  const [errorSkillCode, setErrorSkillCode] = useState<SkillCode | null>(null)
  const [errorType, setErrorType] = useState<ErrorType | null>(null)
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
      setSelectedSkill('S')
      setErrorSkillCode(null)
      setErrorType(null)
      setPlayerId(undefined)
    }
  }

  function chooseServer(teamId: ID) {
    setPendingServer({ setId: set.id, teamId })
    setTeamSide(teamId === match.homeTeamId ? 'home' : 'away')
    setSelectedSkill('S')
    setPlayerId(undefined)
  }

  if (!rallies || !homePlayers || !awayPlayers || !contacts) return null

  const homeScore = lastDone?.homeScoreAfter ?? 0
  const awayScore = lastDone?.awayScoreAfter ?? 0
  const players = (teamSide === 'home' ? homePlayers : awayPlayers).filter((p) => p.active)
  const selectedTeam = teamSide === 'home' ? home : away
  const errorTypes =
    errorSkillCode === 'S'
      ? ERROR_TYPES
      : ERROR_TYPES.filter((type) => type !== 'serve_fault')
  const playerById = new Map<ID, Player>(
    [...homePlayers, ...awayPlayers].map((p) => [p.id, p]),
  )
  const teamById = new Map<ID, Team>([
    [home.id, home],
    [away.id, away],
  ])

  async function commit(
    skillCode: SkillCode,
    evaluationCode: EvaluationCode,
    selectedErrorType?: ErrorType,
  ) {
    if (!servingTeamId || busy) return
    setBusy(true)
    try {
      await logContact({
        match,
        set,
        servingTeamId,
        teamId: teamSide === 'home' ? match.homeTeamId : match.awayTeamId,
        playerId,
        skillCode,
        evaluationCode,
        errorType: selectedErrorType,
      })
      setPlayerId(undefined)
      if (!doesContactEndRally(skillCode, evaluationCode)) {
        if (shouldSwitchTeamSide(skillCode, evaluationCode)) {
          setTeamSide((s) => (s === 'home' ? 'away' : 'home'))
        }
        setSelectedSkill(null)
        setErrorSkillCode(null)
        setErrorType(null)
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

      <div className="grid items-stretch gap-4 lg:grid-cols-2">
        {!servingTeamId ? (
          <div className="rounded-lg border border-slate-700 bg-slate-800 p-4 text-center">
            <p className="mb-3 text-sm text-slate-300">
              Who serves first in set {set.number}?
            </p>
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
          <div className="space-y-4 rounded-lg border border-slate-700 bg-slate-800 p-4">
          {/* Team toggle */}
          <div className="flex gap-1 rounded-lg bg-slate-900 p-1">
            {(['home', 'away'] as const).map((side) => (
              <button
                key={side}
                onClick={() => {
                  setTeamSide(side)
                  setPlayerId(undefined)
                  setSelectedSkill(null)
                  setErrorSkillCode(null)
                  setErrorType(null)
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
              <PickButton
                active={playerId === undefined}
                onClick={() => {
                  setPlayerId(undefined)
                  setSelectedSkill(null)
                  setErrorSkillCode(null)
                  setErrorType(null)
                }}
              >
                Team
              </PickButton>
              {players.map((p) => (
                <PickButton
                  key={p.id}
                  active={playerId === p.id}
                  onClick={() => {
                    setPlayerId(p.id)
                    setSelectedSkill(null)
                    setErrorSkillCode(null)
                    setErrorType(null)
                  }}
                >
                  #{p.number}
                  {p.name ? ` ${p.name}` : ''}
                </PickButton>
              ))}
            </div>
          </div>

          {playerId ? (
            <section aria-label="Player action menu" className="rounded-lg bg-slate-900/60 py-3">
              <p className="text-center text-xs font-semibold uppercase tracking-wide text-slate-400">
                {selectedSkill && selectedSkill !== 'error'
                  ? 'Choose quality'
                  : selectedSkill === 'error'
                    ? 'Record an error'
                    : 'Choose action'}
              </p>
              {selectedSkill && selectedSkill !== 'error' ? (
                <RadialMenu
                  layout="circle"
                  center={
                    <span>
                      <span className="block text-lg font-bold">
                        #{playerById.get(playerId)?.number}
                      </span>
                      <span className="block max-w-28 truncate text-xs text-slate-300">
                        {playerById.get(playerId)?.name || 'Player'}
                      </span>
                      <span className="mt-1 block text-[10px] text-sky-300">
                        {selectedSkill} · {SKILL_LABELS[selectedSkill]}
                      </span>
                    </span>
                  }
                  onBack={() => setSelectedSkill(null)}
                  disabled={busy}
                  items={(selectedSkill === 'E'
                    ? SET_EVALUATIONS
                    : EVALUATIONS[selectedSkill]
                  ).map((evaluationCode) => ({
                    label: evaluationCode,
                    detail: QUALITY_LABELS[evaluationCode],
                    onClick: () => commit(selectedSkill, evaluationCode),
                  }))}
                />
              ) : selectedSkill === 'error' ? (
                <div className="space-y-3 px-3 pt-3">
                  <div>
                    <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
                      Skill with the fault
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {ERROR_SKILLS.map((code) => (
                        <PickButton
                          key={code}
                          active={errorSkillCode === code}
                          onClick={() => {
                            setErrorSkillCode(code)
                            setErrorType(null)
                          }}
                        >
                          {code} — {SKILL_LABELS[code]}
                        </PickButton>
                      ))}
                    </div>
                  </div>
                  {errorSkillCode && (
                    <div>
                      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
                        Error type
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {errorTypes.map((type) => (
                          <PickButton
                            key={type}
                            active={errorType === type}
                            onClick={() => setErrorType(type)}
                          >
                            {ERROR_TYPE_LABELS[type]}
                          </PickButton>
                        ))}
                      </div>
                    </div>
                  )}
                  {errorSkillCode && errorType && (
                    <button
                      onClick={() => commit(errorSkillCode, '=', errorType)}
                      disabled={busy}
                      className="w-full rounded-lg bg-red-700 py-3 font-bold hover:bg-red-600 disabled:opacity-40"
                    >
                      Record {errorSkillCode}= — {ERROR_TYPE_LABELS[errorType]}
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setSelectedSkill(null)
                      setErrorSkillCode(null)
                      setErrorType(null)
                    }}
                    className="text-sm text-slate-400 hover:text-slate-200"
                  >
                    ← Back to actions
                  </button>
                </div>
              ) : (
                <RadialMenu
                  layout="circle"
                  center={
                    <span>
                      <span className="block text-lg font-bold">
                        #{playerById.get(playerId)?.number}
                      </span>
                      <span className="block max-w-28 truncate text-xs text-slate-300">
                        {playerById.get(playerId)?.name || 'Player'}
                      </span>
                    </span>
                  }
                  items={[
                    ...SKILLS.map((code) => ({
                      label: code,
                      detail: SKILL_LABELS[code],
                      onClick: () => {
                        setSelectedSkill(code)
                        setErrorSkillCode(null)
                        setErrorType(null)
                      },
                    })),
                    {
                      label: 'Error',
                      detail: 'Fault',
                      onClick: () => {
                        setSelectedSkill('error')
                        setErrorSkillCode(null)
                        setErrorType(null)
                      },
                    },
                  ]}
                />
              )}
            </section>
          ) : (
          <>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-1.5">
              Skill code
            </p>
            <div className="flex flex-wrap gap-1.5">
              {SKILLS.map((code) => (
                <PickButton
                  key={code}
                  active={selectedSkill === code}
                  onClick={() => {
                    setSelectedSkill(code)
                    setErrorSkillCode(null)
                    setErrorType(null)
                  }}
                >
                  {code} — {SKILL_LABELS[code]}
                </PickButton>
              ))}
              <PickButton
                active={selectedSkill === 'error'}
                onClick={() => {
                  setSelectedSkill('error')
                  setErrorSkillCode(null)
                  setErrorType(null)
                }}
              >
                Error
              </PickButton>
            </div>
          </div>

          {selectedSkill && selectedSkill !== 'error' && selectedSkill !== 'E' && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-1.5">
                {selectedSkill} evaluation — {SKILL_LABELS[selectedSkill]}
              </p>
              <div className="grid grid-cols-2 gap-2">
                {EVALUATIONS[selectedSkill].map((evaluationCode) => (
                  <button
                    key={evaluationCode}
                    onClick={() => commit(selectedSkill, evaluationCode)}
                    disabled={busy}
                    className="rounded-lg bg-slate-600 py-3 px-2 font-semibold hover:bg-slate-500 disabled:opacity-40"
                  >
                    {selectedSkill}{evaluationCode} — {QUALITY_LABELS[evaluationCode]}
                  </button>
                ))}
              </div>
            </div>
          )}

          {selectedSkill === 'E' && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-1.5">
                Set evaluation
              </p>
              <div className="grid grid-cols-2 gap-2">
                {SET_EVALUATIONS.map((evaluationCode) => (
                  <button
                    key={evaluationCode}
                    onClick={() => commit('E', evaluationCode)}
                    disabled={busy}
                    className="rounded-lg bg-slate-600 py-3 px-2 font-semibold hover:bg-slate-500 disabled:opacity-40"
                  >
                    E{evaluationCode} — {QUALITY_LABELS[evaluationCode]}
                  </button>
                ))}
              </div>
            </div>
          )}

          {selectedSkill === 'error' && (
            <div className="space-y-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-1.5">
                  Skill with the fault
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {ERROR_SKILLS.map((code) => (
                    <PickButton
                      key={code}
                      active={errorSkillCode === code}
                      onClick={() => {
                        setErrorSkillCode(code)
                        setErrorType(null)
                      }}
                    >
                      {code} — {SKILL_LABELS[code]}
                    </PickButton>
                  ))}
                </div>
              </div>
              {errorSkillCode && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-1.5">
                    Error type
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {errorTypes.map((type) => (
                      <PickButton
                        key={type}
                        active={errorType === type}
                        onClick={() => setErrorType(type)}
                      >
                        {ERROR_TYPE_LABELS[type]}
                      </PickButton>
                    ))}
                  </div>
                </div>
              )}
              {errorSkillCode && errorType && (
                <button
                  onClick={() => commit(errorSkillCode, '=', errorType)}
                  disabled={busy}
                  className="w-full rounded-lg bg-red-700 py-3 font-bold hover:bg-red-600 disabled:opacity-40"
                >
                  Record {errorSkillCode}= — {ERROR_TYPE_LABELS[errorType]}
                </button>
              )}
            </div>
          )}
          </>
          )}
        </div>
      )}
        <CourtPanel
          home={home}
          away={away}
          homePlayers={homePlayers}
          awayPlayers={awayPlayers}
          rallies={rallies}
          servingTeamId={servingTeamId}
        />
      </div>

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
                      {c.skillCode && c.evaluationCode
                        ? `${c.skillCode}${c.evaluationCode} — ${EVALUATION_LABELS[c.skillCode][c.evaluationCode] ?? ''}${c.errorType ? ` (${ERROR_TYPE_LABELS[c.errorType]})` : ''}`
                        : `Legacy ${c.action ?? ''} ${c.result ?? ''} ${c.outcome ? LEGACY_OUTCOME_LABELS[c.outcome] : ''}${c.rating !== undefined ? ` (${c.rating})` : ''}`}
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

function CourtPanel({
  home,
  away,
  homePlayers,
  awayPlayers,
  rallies,
  servingTeamId,
}: {
  home: Team
  away: Team
  homePlayers: Player[]
  awayPlayers: Player[]
  rallies: Rally[]
  servingTeamId?: ID
}) {
  const homeRotations = rotationsForTeam(rallies, home.id)
  const awayRotations = rotationsForTeam(rallies, away.id)
  const homeLineup = rotateLineup(startingLineup(homePlayers), homeRotations)
  const awayLineup = rotateLineup(startingLineup(awayPlayers), awayRotations)
  const homeReceives = servingTeamId === away.id
  const awayReceives = servingTeamId === home.id
  const homeView = teamCourtView(
    home,
    homeLineup,
    homePlayers,
    'home',
    homeRotations % 6,
    homeReceives,
  )
  const awayView = teamCourtView(
    away,
    awayLineup,
    awayPlayers,
    'away',
    awayRotations % 6,
    awayReceives,
  )
  const markers = [...homeView.markers, ...awayView.markers]
  const setterPaths = [homeView.setterPath, awayView.setterPath].filter(
    (path): path is SetterPath => Boolean(path),
  )

  return (
    <section
      aria-label="Volleyball tactic board"
      className="rounded-lg border border-slate-700 bg-slate-800 p-4"
    >
      <h3 className="mb-1 text-center text-sm font-semibold text-slate-200">Court view</h3>
      <p className="mb-3 text-center text-xs text-slate-400">
        {home.name} R{(homeRotations % 6) + 1} · {away.name} R{(awayRotations % 6) + 1}
        {' · '}
        {servingTeamId
          ? 'Receiving side uses its serve-receive formation'
          : 'Choose the first server to show serve-receive formation'}
      </p>
      <div className="relative mx-auto w-full overflow-hidden">
        <img
          src="/vs_board.webp"
          alt="Horizontal volleyball tactic board"
          className="block h-auto w-full"
        />
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <defs>
            {setterPaths.map(({ side }) => (
              <marker
                key={side}
                id={`setter-arrow-${side}`}
                markerWidth="4"
                markerHeight="4"
                refX="3.5"
                refY="2"
                orient="auto"
              >
                <path d="M0,0 L4,2 L0,4 z" fill="#0f172a" />
              </marker>
            ))}
          </defs>
          {setterPaths.map(({ side, from, to }) => (
            <line
              key={side}
              x1={from.left}
              y1={from.top}
              x2={to.left}
              y2={to.top}
              stroke="#0f172a"
              strokeDasharray="1.2 1"
              strokeWidth="0.5"
              markerEnd={`url(#setter-arrow-${side})`}
            />
          ))}
        </svg>
        {markers.map(({ player, teamName, side, label, role, position, isPasser }) => (
          <span
            key={`${side}-${label}`}
            role="img"
            aria-label={
              player
                ? `${teamName}, ${role}, player #${player.number}`
                : `${teamName}, ${role} not assigned`
            }
            title={`${teamName} · ${role}${player ? ` · #${player.number}` : ''}`}
            style={{ left: `${position.left}%`, top: `${position.top}%` }}
            className={`absolute flex size-[clamp(2rem,4vw,3rem)] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center gap-0.5 rounded-full border-2 text-sm font-bold leading-none text-white shadow-md ${
              player
                ? `${side === 'home' ? 'bg-sky-600' : 'bg-rose-600'} ${
                    isPasser ? 'border-orange-400 ring-2 ring-orange-400' : 'border-white'
                  }`
                : 'border-white bg-slate-700'
            }`}
          >
            {player ? (
              <>
                <span>{player.number}</span>
                <span className="text-[9px] font-medium">{label}</span>
              </>
            ) : (
              label
            )}
          </span>
        ))}
      </div>
      <div className="mt-3 flex justify-center gap-4 text-xs text-slate-300">
        <span className="flex items-center gap-1.5">
          <span className="size-3 rounded-full bg-sky-600" />
          {home.name}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-3 rounded-full bg-rose-600" />
          {away.name}
        </span>
      </div>
    </section>
  )
}

interface CourtMarker {
  player?: Player
  teamName: string
  side: 'home' | 'away'
  label: string
  role: string
  position: { left: number; top: number }
  isPasser: boolean
}

interface SetterPath {
  side: 'home' | 'away'
  from: { left: number; top: number }
  to: { left: number; top: number }
}

function teamCourtView(
  team: Team,
  lineup: (Player | undefined)[],
  roster: Player[],
  side: 'home' | 'away',
  rotationIndex: number,
  receives: boolean,
): { markers: CourtMarker[]; setterPath?: SetterPath } {
  const active = roster
    .filter((player) => player.active)
    .sort((a, b) => a.number - b.number)
  const libero = active.find((player) => player.position === 'L')

  if (!receives) {
    return {
      markers: lineup.map((player, index) => {
        const rotationPosition = index + 1
        const isBackRowMiddle =
          player?.position === 'MB' && [1, 5, 6].includes(rotationPosition)
        const onCourtPlayer = isBackRowMiddle && libero ? libero : player
        return {
          player: onCourtPlayer,
          teamName: team.name,
          side,
          label: `P${rotationPosition}`,
          role: isBackRowMiddle && libero ? 'Libero' : player?.position ?? `Position ${rotationPosition}`,
          position: courtPointOnBoard(side, ROTATION_SPOTS[index]),
          isPasser: false,
        }
      }),
    }
  }

  const formation = RECEIVE_FORMATIONS[rotationIndex]
  const frontMiddle = lineup.find(
    (player, index) => player?.position === 'MB' && [1, 2, 3].includes(index + 1),
  )
  const backMiddle = lineup.find(
    (player, index) => player?.position === 'MB' && [1, 5, 6].includes(index + 1),
  )
  const middleBlockers = active.filter((player) => player.position === 'MB')
  const frontMiddleLabel = frontMiddle === middleBlockers[1] ? 'MB2' : 'MB1'
  const backMiddleLabel = backMiddle === middleBlockers[1] ? 'MB2' : 'MB1'
  const setter = lineup.find((player) => player?.position === 'S')
  const markers: CourtMarker[] = [
    {
      player: setter,
      teamName: team.name,
      side,
      label: 'S',
      role: 'Setter',
      position: courtPointOnBoard(side, formation.setter),
      isPasser: false,
    },
    {
      player: lineup.find((player) => player?.position === 'OPP'),
      teamName: team.name,
      side,
      label: 'OPP',
      role: 'Opposite',
      position: courtPointOnBoard(side, formation.opposite),
      isPasser: false,
    },
    {
      player: frontMiddle,
      teamName: team.name,
      side,
      label: frontMiddleLabel,
      role: 'Front-row middle',
      position: courtPointOnBoard(side, formation.middle),
      isPasser: false,
    },
    {
      player: lineup.find((player) => player?.position === 'OHF'),
      teamName: team.name,
      side,
      label: 'OH1',
      role: 'Outside hitter 1',
      position: courtPointOnBoard(side, formation.outsideOne),
      isPasser: true,
    },
    {
      player: libero ?? backMiddle,
      teamName: team.name,
      side,
      label: libero ? 'L' : backMiddleLabel,
      role: libero ? 'Libero' : 'Back-row middle',
      position: courtPointOnBoard(side, formation.libero),
      isPasser: true,
    },
    {
      player: lineup.find((player) => player?.position === 'OHC'),
      teamName: team.name,
      side,
      label: 'OH2',
      role: 'Outside hitter 2',
      position: courtPointOnBoard(side, formation.outsideTwo),
      isPasser: true,
    },
  ]

  return {
    markers,
    setterPath: setter
      ? {
          side,
          from: courtPointOnBoard(side, formation.setter),
          to: courtPointOnBoard(side, formation.target),
        }
      : undefined,
  }
}

function courtPointOnBoard(
  side: 'home' | 'away',
  point: CourtPoint,
): { left: number; top: number } {
  const court = { left: 13.1, right: 93.8, top: 23.2, bottom: 76.7, net: 53.4 }
  const left =
    side === 'home'
      ? court.net - point.depth * (court.net - court.left)
      : court.net + point.depth * (court.right - court.net)
  const top =
    side === 'home'
      ? court.top + point.across * (court.bottom - court.top)
      : court.bottom - point.across * (court.bottom - court.top)
  return { left, top }
}

function startingLineup(players: Player[]): (Player | undefined)[] {
  const active = players
    .filter((player) => player.active)
    .sort((a, b) => a.number - b.number)
  const middleBlockers = active.filter((player) => player.position === 'MB')
  return [
    active.find((player) => player.position === 'S'),
    active.find((player) => player.position === 'OHF'),
    middleBlockers[0],
    active.find((player) => player.position === 'OPP'),
    active.find((player) => player.position === 'OHC'),
    middleBlockers[1],
  ]
}

function rotationsForTeam(rallies: Rally[], teamId: ID): number {
  return rallies.filter(
    (rally) =>
      rally.winnerTeamId === teamId &&
      rally.winnerTeamId !== rally.servingTeamId,
  ).length
}

function rotateLineup(lineup: (Player | undefined)[], rotations: number): (Player | undefined)[] {
  const offset = rotations % lineup.length
  return [...lineup.slice(offset), ...lineup.slice(0, offset)]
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

function RadialMenu({
  items,
  center,
  layout,
  onBack,
  disabled,
}: {
  items: { label: string; detail: string; onClick: () => void }[]
  center: React.ReactNode
  layout: 'circle' | 'arc'
  onBack?: () => void
  disabled?: boolean
}) {
  return (
    <div
      className={`relative mx-auto w-full max-w-[360px] ${
        layout === 'circle' ? 'h-[280px]' : 'h-[270px]'
      }`}
    >
      {items.map((item, index) => {
        const angle =
          layout === 'circle'
            ? -Math.PI / 2 + (index * 2 * Math.PI) / items.length
            : (-160 + (index * 140) / Math.max(items.length - 1, 1)) * (Math.PI / 180)
        const centerY = layout === 'circle' ? 50 : 84
        const radiusX = layout === 'circle' ? 126 : 128
        const radiusY = layout === 'circle' ? 100 : 130
        const x = Math.cos(angle) * radiusX
        const y = Math.sin(angle) * radiusY

        return (
          <button
            key={item.label}
            onClick={item.onClick}
            disabled={disabled}
            style={{
              left: `calc(50% + ${x}px)`,
              top: `calc(${centerY}% + ${y}px)`,
            }}
            className="absolute z-10 flex h-[54px] w-[82px] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-xl border border-sky-500 bg-slate-800 px-1 text-sky-100 shadow-lg shadow-slate-950/40 hover:bg-sky-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300"
          >
            <span className="text-base font-bold leading-tight">{item.label}</span>
            <span className="max-w-full truncate text-[10px] leading-tight text-slate-300">
              {item.detail}
            </span>
          </button>
        )
      })}
      <div
        className={`absolute left-1/2 z-0 flex size-28 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-slate-600 bg-slate-800 text-center shadow-inner ${
          layout === 'circle' ? 'top-1/2' : 'top-[90%]'
        }`}
      >
        {center}
      </div>
      {onBack && (
        <button
          onClick={onBack}
          className="absolute right-2 top-1 text-xs text-slate-400 hover:text-slate-200"
        >
          ← Back to skills
        </button>
      )}
    </div>
  )
}
