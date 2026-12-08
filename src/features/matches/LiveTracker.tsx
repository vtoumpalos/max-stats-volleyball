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
        <CourtPanel />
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

function CourtPanel() {
  return (
    <section
      aria-label="Volleyball court image placeholder"
      className="rounded-lg border border-slate-700 bg-slate-800 p-4"
    >
      <h3 className="mb-1 text-center text-sm font-semibold text-slate-200">Court view</h3>
      <p className="mb-3 text-center text-xs text-slate-400">
        Ball-path editing can be added here
      </p>
      <svg
        viewBox="0 0 600 360"
        role="img"
        aria-label="Empty horizontal top-down volleyball court"
        className="mx-auto max-h-[480px] w-full"
      >
        <rect x="12" y="22" width="576" height="316" rx="12" fill="#0f172a" />
        <rect x="28" y="46" width="544" height="268" fill="#14532d" />
        <rect x="28" y="46" width="272" height="268" fill="#166534" />
        <rect x="300" y="46" width="272" height="268" fill="#15803d" />
        <g fill="none" stroke="#e2e8f0" strokeWidth="3">
          <rect x="28" y="46" width="544" height="268" />
          <line x1="210" y1="46" x2="210" y2="314" />
          <line x1="300" y1="46" x2="300" y2="314" />
          <line x1="390" y1="46" x2="390" y2="314" />
        </g>
        <line
          x1="300"
          y1="46"
          x2="300"
          y2="314"
          stroke="#94a3b8"
          strokeDasharray="8 6"
          strokeWidth="7"
        />
      </svg>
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
