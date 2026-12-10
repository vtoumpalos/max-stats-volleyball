import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db/db'
import { publishLocalData, requireEditorAccess } from '../../db/cloud'
import {
  doesContactEndRally,
  logBlockedAttack,
  logContact,
  logTimeout,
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
  GenericErrorType,
  ID,
  Match,
  Player,
  Rally,
  SetLineup,
  SkillCode,
  Team,
} from '../../db/types'
import SetLineupModal, { type SetLineupDraft } from './SetLineupModal'

const SKILLS: SkillCode[] = ['S', 'R', 'E', 'A', 'B', 'D', 'F']
const CONTACT_SKILLS: SkillCode[] = SKILLS.filter((skillCode) => skillCode !== 'B')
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
const GENERIC_ERROR_TYPES: GenericErrorType[] = ['net_touch', 'violation', 'foot_fault']
const ERROR_TYPE_SHORT_LABELS: Record<ErrorType, string> = {
  serve_fault: 'SF',
  net_touch: 'NT',
  violation: 'V',
  bad_contact: 'BC',
  foot_fault: 'FF',
  attack_out: 'OUT',
  attack_into_net: 'NET',
}
type AttackErrorSelection = 'outcomes' | 'blockers' | 'touch' | null

type StatisticsSkill = SkillCode
type StatisticsTab = StatisticsSkill | 'generic-errors'

interface PlayerActionStats {
  teamId: ID
  playerId?: ID
  points: number
  errors: number
  attempts: number
}

function summarizeSkillContacts(
  contacts: Contact[],
  tab: StatisticsTab,
): PlayerActionStats[] {
  const summaries = new Map<string, PlayerActionStats>()
  for (const contact of contacts) {
    const isGenericError =
      !contact.skillCode &&
      (Boolean(contact.errorType) || contact.action === 'error')
    if (
      tab === 'generic-errors'
        ? !isGenericError
        : contact.skillCode !== tab ||
          !contact.evaluationCode ||
          (tab === 'B' && contact.evaluationCode !== '#')
    ) {
      continue
    }
    const key = `${contact.teamId}:${contact.playerId ?? 'unassigned'}`
    let stats = summaries.get(key)
    if (!stats) {
      stats = {
        teamId: contact.teamId,
        playerId: contact.playerId,
        points: 0,
        errors: 0,
        attempts: 0,
      }
      summaries.set(key, stats)
    }

    stats.attempts++
    if (tab === 'B') stats.points++
    else if (tab === 'generic-errors' || contact.evaluationCode === '/') stats.errors++
    else if (contact.evaluationCode === '#') stats.points++
  }

  return [...summaries.values()]
}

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
  readOnly?: boolean
}

export default function LiveTracker({
  match,
  set,
  home,
  away,
  readOnly = false,
}: Props) {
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
  const setContacts = useLiveQuery(async () => {
    const setRallies = await db.rallies.where('setId').equals(set.id).sortBy('seq')
    const allContacts: Contact[] = []
    for (const rally of setRallies) {
      allContacts.push(
        ...(await db.contacts.where('rallyId').equals(rally.id).sortBy('seq')),
      )
    }
    return allContacts
  }, [set.id, rallies?.length])
  const setLineups = useLiveQuery(
    () => db.setLineups.where('setId').equals(set.id).toArray(),
    [set.id],
  )

  const [pendingServer, setPendingServer] = useState<{ setId: ID; teamId: ID } | null>(null)
  const [teamSide, setTeamSide] = useState<'home' | 'away'>('home')
  const [statisticsTab, setStatisticsTab] = useState<StatisticsTab>('A')
  const [substitutingTeamId, setSubstitutingTeamId] = useState<ID | undefined>()
  const [playerId, setPlayerId] = useState<ID | undefined>()
  const [selectedSkill, setSelectedSkill] = useState<SkillCode | null>(null)
  const [errorSkillCode, setErrorSkillCode] = useState<SkillCode | null>(null)
  const [attackErrorSelection, setAttackErrorSelection] =
    useState<AttackErrorSelection>(null)
  const [genericErrorSelection, setGenericErrorSelection] = useState(false)
  const [timeoutSelection, setTimeoutSelection] = useState(false)
  const [timeoutBusy, setTimeoutBusy] = useState(false)
  const [timeoutError, setTimeoutError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const handledPointRef = useRef<string | null>(null)

  const servingTeamId =
    openRally?.servingTeamId ??
    lastDone?.winnerTeamId ??
    (pendingServer?.setId === set.id ? pendingServer.teamId : undefined)

  useEffect(() => {
    if (
      openRally?.id ||
      !lastDone?.winnerTeamId ||
      !rallies ||
      !homePlayers ||
      !awayPlayers ||
      !setContacts ||
      !setLineups ||
      !setLineups.some((lineup) => lineup.teamId === home.id) ||
      !setLineups.some((lineup) => lineup.teamId === away.id)
    ) {
      return
    }

    const pointKey = `${set.id}:${lastDone.id}`
    if (handledPointRef.current === pointKey) return
    handledPointRef.current = pointKey

    const nextServingTeamId = lastDone.winnerTeamId
    setTeamSide(nextServingTeamId === match.homeTeamId ? 'home' : 'away')
    setPlayerId(
      playerAtPositionOne(
        nextServingTeamId,
        match.homeTeamId,
        homePlayers,
        awayPlayers,
        rallies,
        setContacts,
        setLineups,
      )?.id,
    )
    setSelectedSkill(null)
    setErrorSkillCode(null)
    setAttackErrorSelection(null)
    setGenericErrorSelection(false)
  }, [
    awayPlayers,
    homePlayers,
    lastDone?.id,
    lastDone?.winnerTeamId,
    home.id,
    match.homeTeamId,
    openRally?.id,
    rallies,
    set.id,
    setContacts,
    setLineups,
    away.id,
  ])

  function chooseServer(teamId: ID) {
    setPendingServer({ setId: set.id, teamId })
    setTeamSide(teamId === match.homeTeamId ? 'home' : 'away')
    setSelectedSkill(null)
    setErrorSkillCode(null)
    setAttackErrorSelection(null)
    setGenericErrorSelection(false)
    setPlayerId(
      playerAtPositionOne(
        teamId,
        match.homeTeamId,
        homePlayers,
        awayPlayers,
        rallies,
        setContacts,
        setLineups,
      )?.id,
    )
  }

  if (!rallies || !homePlayers || !awayPlayers || !contacts || !setContacts || !setLineups) {
    return null
  }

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
  const homeSetLineup = setLineups.find((lineup) => lineup.teamId === home.id)
  const awaySetLineup = setLineups.find((lineup) => lineup.teamId === away.id)
  const teamById = new Map<ID, Team>([
    [home.id, home],
    [away.id, away],
  ])
  const recordedMiddleBlockerServe = contacts.find(
    (contact) =>
      contact.teamId === servingTeamId &&
      contact.skillCode === 'S' &&
      playerById.get(contact.playerId ?? '')?.position === 'MB',
  )
  const selectedMiddleBlockerServe =
    selectedSkill === 'S' &&
    playerId &&
    playerById.get(playerId)?.position === 'MB' &&
    (teamSide === 'home' ? match.homeTeamId : match.awayTeamId) === servingTeamId
  const middleBlockerServingTeamId =
    recordedMiddleBlockerServe?.teamId ??
    (selectedMiddleBlockerServe ? servingTeamId : undefined)

  async function commit(
    skillCode: SkillCode,
    evaluationCode: EvaluationCode,
    selectedErrorType?: ErrorType,
    nextTeamSide?: 'home' | 'away',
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
      if (!doesContactEndRally(skillCode, evaluationCode)) {
        setPlayerId(undefined)
        if (nextTeamSide) {
          setTeamSide(nextTeamSide)
        } else if (shouldSwitchTeamSide(skillCode, evaluationCode)) {
          setTeamSide((s) => (s === 'home' ? 'away' : 'home'))
        }
        setSelectedSkill(null)
        setErrorSkillCode(null)
        setAttackErrorSelection(null)
      }
    } finally {
      setBusy(false)
    }
  }

  function chooseEvaluation(skillCode: SkillCode, evaluationCode: EvaluationCode) {
    if (skillCode === 'A' && evaluationCode === '!') {
      setAttackErrorSelection('touch')
      return
    }
    if (evaluationCode === '/') {
      setErrorSkillCode(skillCode)
      if (skillCode === 'A') setAttackErrorSelection('outcomes')
      return
    }
    void commit(skillCode, evaluationCode)
  }

  function chooseErrorType(type: ErrorType) {
    if (!errorSkillCode) return
    void commit(errorSkillCode, '/', type)
  }

  function chooseAttackError(type: ErrorType | 'blocked') {
    if (type === 'blocked') {
      setAttackErrorSelection('blockers')
      return
    }
    void commit('A', '/', type)
  }

  function chooseBlockTouch(ballOnOppositeCourt: boolean) {
    const nextTeamSide = ballOnOppositeCourt
      ? teamSide === 'home'
        ? 'away'
        : 'home'
      : teamSide
    void commit('A', '!', undefined, nextTeamSide)
  }

  async function commitBlockedAttack(blockerId: ID) {
    if (!servingTeamId || !playerId || busy) return
    const attackingTeamId = teamSide === 'home' ? home.id : away.id
    const blockingTeamId = teamSide === 'home' ? away.id : home.id
    setBusy(true)
    try {
      await logBlockedAttack({
        match,
        set,
        servingTeamId,
        attackingTeamId,
        attackerId: playerId,
        blockingTeamId,
        blockerId,
      })
    } finally {
      setBusy(false)
    }
  }

  async function commitGenericError(type: GenericErrorType) {
    if (!servingTeamId || busy) return
    setBusy(true)
    try {
      await logContact({
        match,
        set,
        servingTeamId,
        teamId: teamSide === 'home' ? match.homeTeamId : match.awayTeamId,
        playerId,
        errorType: type,
      })
      setGenericErrorSelection(false)
    } finally {
      setBusy(false)
    }
  }

  async function recordTimeout(teamId: ID) {
    setTimeoutBusy(true)
    setTimeoutError(null)
    try {
      await logTimeout({ matchId: match.id, setId: set.id, teamId })
      setTimeoutSelection(false)
    } catch (error) {
      setTimeoutError(error instanceof Error ? error.message : String(error))
    } finally {
      setTimeoutBusy(false)
    }
  }

  async function saveSetLineups(lineups: [SetLineupDraft, SetLineupDraft]) {
    requireEditorAccess()
    await db.transaction('rw', db.setLineups, async () => {
      for (const lineup of lineups) {
        const existing = await db.setLineups
          .where('[setId+teamId]')
          .equals([set.id, lineup.teamId])
          .first()
        const record: SetLineup = {
          ...lineup,
          id: existing?.id ?? crypto.randomUUID(),
          setId: set.id,
        }
        await db.setLineups.put(record)
      }
    })
    await publishLocalData()
  }

  async function saveSubstitutions(lineups: [SetLineupDraft, SetLineupDraft]) {
    requireEditorAccess()
    if (!substitutingTeamId) throw new Error('Choose a team before saving substitutions.')
    if (!rallies || !setContacts || !setLineups || !homePlayers || !awayPlayers) {
      throw new Error('Match data is still loading.')
    }

    const editedLineup = lineups[substitutingTeamId === home.id ? 0 : 1]
    const roster = substitutingTeamId === home.id ? homePlayers : awayPlayers
    const existing = setLineups.find((lineup) => lineup.teamId === substitutingTeamId)
    if (!existing) throw new Error('The saved lineup for this team could not be found.')

    const rotations = rotationsForTeam(rallies, substitutingTeamId)
    const startingPlayerIds = rotateLineup(
      editedLineup.playerIds,
      (6 - (rotations % 6)) % 6,
    )
    const initialMiddleBlockers = roster
      .filter((player) => player.active && player.position === 'MB')
      .sort((a, b) => a.number - b.number)
    const currentMiddleBlockers = activeMiddleBlockerPair(
      roster,
      setContacts,
      substitutingTeamId,
    )
    if (
      initialMiddleBlockers.length >= 2 &&
      currentMiddleBlockers[0]?.id === initialMiddleBlockers[1].id
    ) {
      const firstIndex = startingPlayerIds.indexOf(initialMiddleBlockers[0].id)
      const secondIndex = startingPlayerIds.indexOf(initialMiddleBlockers[1].id)
      if (firstIndex >= 0 && secondIndex >= 0) {
        const firstPlayerId = startingPlayerIds[firstIndex]
        const secondPlayerId = startingPlayerIds[secondIndex]
        if (firstPlayerId && secondPlayerId) {
          startingPlayerIds[firstIndex] = secondPlayerId
          startingPlayerIds[secondIndex] = firstPlayerId
        }
      }
    }

    const playerIds = toSixPlayerIds(startingPlayerIds)
    if (!playerIds) throw new Error('A substitution must leave six players on court.')

    await db.transaction('rw', db.setLineups, async () => {
      const updated = await db.setLineups.update(existing.id, {
        playerIds,
        liberoId: editedLineup.liberoId,
      })
      if (updated === 0) {
        throw new Error('The saved lineup was removed before substitutions could be saved.')
      }
    })
    await publishLocalData()
    setSubstitutingTeamId(undefined)
  }

  function currentRotationPlayerIds(teamId: ID): (ID | undefined)[] {
    if (!rallies || !setContacts || !setLineups || !homePlayers || !awayPlayers) {
      throw new Error('Match data is still loading.')
    }
    const roster = teamId === home.id ? homePlayers : awayPlayers
    const lineup = setLineups.find((entry) => entry.teamId === teamId)
    if (!lineup) {
      throw new Error(
        `The saved lineup for ${teamById.get(teamId)?.name ?? teamId} could not be found.`,
      )
    }
    const middleBlockers = activeMiddleBlockerPair(roster, setContacts, teamId)
    const rotatedPlayers = rotateLineup(
      lineupFromSetLineup(roster, lineup, middleBlockers),
      rotationsForTeam(rallies, teamId),
    )
    const usedPlayerIds = new Set<ID>()
    return rotatedPlayers.map((player) => {
      if (
        !player ||
        player.id === lineup.liberoId ||
        player.position === 'L' ||
        usedPlayerIds.has(player.id)
      ) {
        return undefined
      }
      usedPlayerIds.add(player.id)
      return player.id
    })
  }

  if (!homeSetLineup || !awaySetLineup) {
    if (readOnly) {
      return (
        <p className="mb-4 rounded-lg border border-slate-700 bg-slate-800 p-4 text-sm text-slate-400">
          The lineup for this set has not been recorded yet.
        </p>
      )
    }
    return (
      <SetLineupModal
        key={set.id}
        setNumber={set.number}
        home={home}
        away={away}
        homePlayers={homePlayers}
        awayPlayers={awayPlayers}
        existingLineups={setLineups}
        onSave={saveSetLineups}
      />
    )
  }

  const blockingTeamId = teamSide === 'home' ? away.id : home.id
  const blockingRoster = teamSide === 'home' ? awayPlayers : homePlayers
  const frontRowBlockers = currentRotationPlayerIds(blockingTeamId)
    .slice(1, 4)
    .flatMap((id) => {
      const player = id ? blockingRoster.find((entry) => entry.id === id) : undefined
      return player ? [player] : []
    })

  const hasAnything = rallies.length > 0 || contacts.length > 0
  const setActionStats = summarizeSkillContacts(
    setContacts,
    statisticsTab,
  )
  const substitutionPlayerIds = substitutingTeamId
    ? currentRotationPlayerIds(substitutingTeamId)
    : undefined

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
        {!readOnly && <div className="mt-3 text-center">
          {!timeoutSelection ? (
            <button
              type="button"
              onClick={() => {
                setTimeoutError(null)
                setTimeoutSelection(true)
              }}
              className="rounded-lg border border-amber-700 px-3 py-1.5 text-sm font-semibold text-amber-200 hover:bg-amber-950/50"
            >
              Timeout
            </button>
          ) : (
            <div className="space-y-2">
              <p className="text-sm text-slate-300">
                Which team called timeout at {homeScore}–{awayScore}?
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {[home, away].map((team) => (
                  <button
                    key={team.id}
                    type="button"
                    disabled={timeoutBusy}
                    onClick={() => void recordTimeout(team.id)}
                    className="rounded-lg bg-amber-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-amber-600 disabled:opacity-50"
                  >
                    {team.name}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={timeoutBusy}
                  onClick={() => setTimeoutSelection(false)}
                  className="rounded-lg border border-slate-600 px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-700 disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
              {timeoutError && (
                <p role="alert" className="text-sm text-rose-300">
                  {timeoutError}
                </p>
              )}
            </div>
          )}
        </div>}
      </div>

      <div className="grid items-stretch gap-4 lg:grid-cols-2">
        {readOnly ? (
          <div className="rounded-lg border border-slate-700 bg-slate-800 p-4 text-center text-sm text-slate-400">
            Read-only match view
          </div>
        ) : !servingTeamId ? (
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
                  setAttackErrorSelection(null)
                  setGenericErrorSelection(false)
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
                  setAttackErrorSelection(null)
                  setGenericErrorSelection(false)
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
                    setAttackErrorSelection(null)
                    setGenericErrorSelection(false)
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
                {genericErrorSelection
                  ? 'Choose generic error'
                  : selectedSkill
                  ? attackErrorSelection === 'blockers'
                    ? 'Choose blocker'
                    : attackErrorSelection === 'outcomes'
                    ? 'Choose attack outcome'
                    : attackErrorSelection === 'touch'
                    ? 'Choose block-touch result'
                    : errorSkillCode
                    ? 'Choose error type'
                    : 'Choose quality'
                  : 'Choose action'}
              </p>
              {genericErrorSelection ? (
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
                        Generic error
                      </span>
                    </span>
                  }
                  onBack={() => setGenericErrorSelection(false)}
                  backLabel="Back to actions"
                  disabled={busy}
                  items={GENERIC_ERROR_TYPES.map((type) => ({
                    label: ERROR_TYPE_SHORT_LABELS[type],
                    detail: ERROR_TYPE_LABELS[type],
                    onClick: () => void commitGenericError(type),
                  }))}
                />
              ) : selectedSkill ? (
                <RadialMenu
                  layout="circle"
                  center={
                    <span>
                      {attackErrorSelection === 'blockers' ? (
                        <>
                          <span className="block text-lg font-bold">Blocked</span>
                          <span className="mt-1 block text-[10px] text-sky-300">
                            Opposing front row
                          </span>
                        </>
                      ) : attackErrorSelection === 'touch' ? (
                        <>
                          <span className="block text-lg font-bold">Block touch</span>
                          <span className="mt-1 block text-[10px] text-sky-300">
                            Where did the ball go?
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="block text-lg font-bold">
                            #{playerById.get(playerId)?.number}
                          </span>
                          <span className="block max-w-28 truncate text-xs text-slate-300">
                            {playerById.get(playerId)?.name || 'Player'}
                          </span>
                          <span className="mt-1 block text-[10px] text-sky-300">
                            {attackErrorSelection
                              ? 'Attack error'
                              : errorSkillCode
                              ? `${selectedSkill} · Choose error`
                              : `${selectedSkill} · ${SKILL_LABELS[selectedSkill]}`}
                          </span>
                        </>
                      )}
                    </span>
                  }
                  onBack={() => {
                    if (attackErrorSelection === 'blockers') {
                      setAttackErrorSelection('outcomes')
                    } else if (attackErrorSelection === 'outcomes') {
                      setAttackErrorSelection(null)
                      setErrorSkillCode(null)
                    } else if (attackErrorSelection === 'touch') {
                      setAttackErrorSelection(null)
                    } else if (errorSkillCode) setErrorSkillCode(null)
                    else setSelectedSkill(null)
                  }}
                  backLabel={
                    attackErrorSelection === 'blockers'
                      ? 'Back to outcomes'
                      : attackErrorSelection === 'outcomes'
                      ? 'Back to quality'
                      : attackErrorSelection === 'touch'
                      ? 'Back to quality'
                      : errorSkillCode
                      ? 'Back to quality'
                      : 'Back to skills'
                  }
                  disabled={busy}
                  items={
                    attackErrorSelection === 'blockers'
                      ? frontRowBlockers.map((blocker) => ({
                          label: `#${blocker.number}`,
                          detail: blocker.name || blocker.position || 'Blocker',
                          onClick: () => void commitBlockedAttack(blocker.id),
                        }))
                      : attackErrorSelection === 'touch'
                      ? [
                          {
                            label: 'RET',
                            detail: 'Ball retrieved',
                            onClick: () => chooseBlockTouch(false),
                          },
                          {
                            label: 'OPP',
                            detail: 'Ball on opposite court',
                            onClick: () => chooseBlockTouch(true),
                          },
                        ]
                      : attackErrorSelection === 'outcomes'
                      ? [
                          {
                            label: 'BLK',
                            detail: 'Blocked',
                            onClick: () => chooseAttackError('blocked'),
                          },
                          {
                            label: 'OUT',
                            detail: 'Out',
                            onClick: () => chooseAttackError('attack_out'),
                          },
                          {
                            label: 'NET',
                            detail: 'Into the net',
                            onClick: () => chooseAttackError('attack_into_net'),
                          },
                          {
                            label: 'NET V',
                            detail: 'Net violation',
                            onClick: () => chooseAttackError('net_touch'),
                          },
                          {
                            label: 'PLY V',
                            detail: 'Player violation',
                            onClick: () => chooseAttackError('violation'),
                          },
                        ]
                      : errorSkillCode
                      ? errorTypes.map((type) => ({
                          label: ERROR_TYPE_SHORT_LABELS[type],
                          detail: ERROR_TYPE_LABELS[type],
                          onClick: () => chooseErrorType(type),
                        }))
                      : (selectedSkill === 'E'
                          ? SET_EVALUATIONS
                          : EVALUATIONS[selectedSkill]
                        ).map((evaluationCode) => ({
                          label: evaluationCode,
                          detail: QUALITY_LABELS[evaluationCode],
                          onClick: () => chooseEvaluation(selectedSkill, evaluationCode),
                        }))
                  }
                />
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
                    ...CONTACT_SKILLS.map((code) => ({
                      label: code,
                      detail: SKILL_LABELS[code],
                      onClick: () => {
                        setSelectedSkill(code)
                        setErrorSkillCode(null)
                        setAttackErrorSelection(null)
                        setGenericErrorSelection(false)
                      },
                    })),
                    {
                      label: 'ERR',
                      detail: 'Generic error',
                      onClick: () => {
                        setSelectedSkill(null)
                        setErrorSkillCode(null)
                        setAttackErrorSelection(null)
                        setGenericErrorSelection(true)
                      },
                    },
                  ]}
                />
              )}
            </section>
          ) : (
          <>
          <div className="rounded-lg border border-sky-900 bg-sky-950/30 p-3">
            <p className="text-sm font-semibold text-sky-200">Team reference only</p>
            <p className="mt-1 text-xs text-slate-400">
              Browse potential outcomes. This view does not record contacts or change the score.
            </p>
          </div>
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
                    setAttackErrorSelection(null)
                  }}
                >
                  {code} — {SKILL_LABELS[code]}
                </PickButton>
              ))}
            </div>
          </div>

          {selectedSkill && selectedSkill !== 'E' && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-1.5">
                Potential {selectedSkill} outcomes — {SKILL_LABELS[selectedSkill]}
              </p>
              <div className="grid grid-cols-2 gap-2" aria-label="Potential outcomes">
                {EVALUATIONS[selectedSkill].map((evaluationCode) => (
                  <div
                    key={evaluationCode}
                    className="rounded-lg bg-slate-700 px-2 py-3 text-center font-semibold text-slate-200"
                  >
                    {selectedSkill}{evaluationCode} — {QUALITY_LABELS[evaluationCode]}
                  </div>
                ))}
              </div>
            </div>
          )}

          {selectedSkill === 'E' && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-1.5">
                Potential set outcomes
              </p>
              <div className="grid grid-cols-2 gap-2">
                {SET_EVALUATIONS.map((evaluationCode) => (
                  <div
                    key={evaluationCode}
                    className="rounded-lg bg-slate-700 px-2 py-3 text-center font-semibold text-slate-200"
                  >
                    E{evaluationCode} — {QUALITY_LABELS[evaluationCode]}
                  </div>
                ))}
              </div>
            </div>
          )}
          </>
          )}
        </div>
      )}
        <div className="space-y-2">
          <CourtPanel
            home={home}
            away={away}
            homePlayers={homePlayers}
            awayPlayers={awayPlayers}
            rallies={rallies}
            setContacts={setContacts}
            homeSetLineup={homeSetLineup}
            awaySetLineup={awaySetLineup}
            middleBlockerServingTeamId={middleBlockerServingTeamId}
            servingTeamId={servingTeamId}
          />
          {!readOnly && <div className="flex flex-wrap justify-end gap-2">
            {[home, away].map((team) => (
              <button
                key={team.id}
                className="rounded-lg border border-slate-600 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800 disabled:opacity-40"
                disabled={busy}
                onClick={() => setSubstitutingTeamId(team.id)}
                type="button"
              >
                Substitute {team.name}
              </button>
            ))}
          </div>}
        </div>
      </div>

      <section
        aria-label={`Set ${set.number} statistics`}
        className="mt-4 rounded-lg border border-slate-700 bg-slate-800 p-4"
      >
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-300">
          Set {set.number} statistics
        </h3>
        <div
          className="mb-3 grid grid-cols-2 gap-1 rounded-lg bg-slate-900 p-1 sm:grid-cols-4 lg:grid-cols-8"
          role="tablist"
        >
          {[
            ...SKILLS.map((skillCode) => ({
              code: skillCode,
              label: SKILL_LABELS[skillCode],
            })),
            { code: 'generic-errors' as const, label: 'Generic errors' },
          ].map(({ code, label }) => (
            <button
              key={code}
              id={`statistics-tab-${code}`}
              aria-controls="set-statistics-panel"
              aria-selected={statisticsTab === code}
              className={`rounded-md px-3 py-2 text-sm font-semibold ${
                statisticsTab === code
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              onClick={() => setStatisticsTab(code)}
              role="tab"
              type="button"
            >
              {label}
            </button>
          ))}
        </div>
        <div
          id="set-statistics-panel"
          aria-labelledby={`statistics-tab-${statisticsTab}`}
          role="tabpanel"
        >
          <div className="overflow-x-auto">
            <div className="space-y-4">
              {[home, away].map((team) => {
                const teamStats = setActionStats.filter((stats) => stats.teamId === team.id)
                return (
                  <section key={team.id} aria-label={`${team.name} statistics`}>
                    <h4 className="mb-1 font-semibold text-slate-200">{team.name}</h4>
                    {teamStats.length === 0 ? (
                      <p className="py-2 text-sm text-slate-500">
                        No contacts for this action yet.
                      </p>
                    ) : (
                      <table className="w-full min-w-[32rem] text-left text-sm">
                        <thead className="text-xs uppercase text-slate-400">
                          <tr>
                            <th className="py-2 pr-3 font-medium">Player</th>
                            {statisticsTab === 'B' ? (
                              <th className="px-3 py-2 text-right font-medium">
                                Kill blocks
                              </th>
                            ) : (
                              <>
                                <th className="px-3 py-2 text-right font-medium">
                                  Points (#)
                                </th>
                                <th className="px-3 py-2 text-right font-medium">
                                  Errors (/)
                                </th>
                                <th className="py-2 pl-3 text-right font-medium">Attempts</th>
                              </>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-700">
                          {teamStats.map((stats) => {
                            const player = stats.playerId
                              ? playerById.get(stats.playerId)
                              : undefined
                            const playerName = player
                              ? `#${player.number}${player.name ? ` ${player.name}` : ''}`
                              : stats.playerId
                                ? 'Player unavailable'
                                : 'Unassigned'
                            return (
                              <tr key={`${stats.teamId}:${stats.playerId ?? 'unassigned'}`}>
                                <td className="py-2 pr-3 font-medium">{playerName}</td>
                                {statisticsTab === 'B' ? (
                                  <td className="px-3 py-2 text-right tabular-nums">
                                    {stats.points}
                                  </td>
                                ) : (
                                  <>
                                    <td className="px-3 py-2 text-right tabular-nums">
                                      {stats.points}
                                    </td>
                                    <td className="px-3 py-2 text-right tabular-nums">
                                      {stats.errors}
                                    </td>
                                    <td className="py-2 pl-3 text-right tabular-nums">
                                      {stats.attempts}
                                    </td>
                                  </>
                                )}
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    )}
                  </section>
                )
              })}
            </div>
          </div>
        </div>
      </section>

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
                      {c.errorType && !c.skillCode && !c.evaluationCode
                        ? `Generic error — ${ERROR_TYPE_LABELS[c.errorType]}`
                        : c.skillCode && c.evaluationCode
                        ? `${c.skillCode}${c.evaluationCode} — ${EVALUATION_LABELS[c.skillCode][c.evaluationCode] ?? ''}${c.errorType ? ` (${ERROR_TYPE_LABELS[c.errorType]})` : ''}`
                        : `Legacy ${c.action ?? ''} ${c.result ?? ''} ${c.outcome ? LEGACY_OUTCOME_LABELS[c.outcome] : ''}${c.rating !== undefined ? ` (${c.rating})` : ''}`}
                    </li>
                  )
                })}
              </ol>
            </>
          )}
        </div>
        {!readOnly && (
          <button
            onClick={() => undoLastContact(match.id)}
            disabled={!hasAnything}
            className="rounded-lg border border-slate-600 px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800 disabled:opacity-40"
          >
            ↩ Undo
          </button>
        )}
      </div>
      {!readOnly && substitutingTeamId && (
        <SetLineupModal
          key={`${set.id}-${substitutingTeamId}-substitution`}
          mode="substitution"
          setNumber={set.number}
          home={home}
          away={away}
          homePlayers={homePlayers}
          awayPlayers={awayPlayers}
          existingLineups={setLineups}
          substitutionTeamId={substitutingTeamId}
          substitutionPlayerIds={substitutionPlayerIds}
          onCancel={() => setSubstitutingTeamId(undefined)}
          onSave={saveSubstitutions}
        />
      )}
    </section>
  )
}

function CourtPanel({
  home,
  away,
  homePlayers,
  awayPlayers,
  rallies,
  setContacts,
  homeSetLineup,
  awaySetLineup,
  middleBlockerServingTeamId,
  servingTeamId,
}: {
  home: Team
  away: Team
  homePlayers: Player[]
  awayPlayers: Player[]
  rallies: Rally[]
  setContacts: Contact[]
  homeSetLineup: SetLineup
  awaySetLineup: SetLineup
  middleBlockerServingTeamId?: ID
  servingTeamId?: ID
}) {
  const homeRotations = rotationsForTeam(rallies, home.id)
  const awayRotations = rotationsForTeam(rallies, away.id)
  const homeMiddleBlockers = activeMiddleBlockerPair(homePlayers, setContacts, home.id)
  const awayMiddleBlockers = activeMiddleBlockerPair(awayPlayers, setContacts, away.id)
  const homeLineup = rotateLineup(
    lineupFromSetLineup(homePlayers, homeSetLineup, homeMiddleBlockers),
    homeRotations,
  )
  const awayLineup = rotateLineup(
    lineupFromSetLineup(awayPlayers, awaySetLineup, awayMiddleBlockers),
    awayRotations,
  )
  const homeReceives = servingTeamId === away.id
  const awayReceives = servingTeamId === home.id
  const homeView = teamCourtView(
    home,
    homeLineup,
    homePlayers,
    homeSetLineup.liberoId,
    'home',
    homeRotations % 6,
    homeReceives,
    middleBlockerLabels(homePlayers),
    servingTeamId === home.id &&
      (middleBlockerServingTeamId === home.id || homeLineup[0]?.position === 'MB'),
    servingTeamId === home.id,
  )
  const awayView = teamCourtView(
    away,
    awayLineup,
    awayPlayers,
    awaySetLineup.liberoId,
    'away',
    awayRotations % 6,
    awayReceives,
    middleBlockerLabels(awayPlayers),
    servingTeamId === away.id &&
      (middleBlockerServingTeamId === away.id || awayLineup[0]?.position === 'MB'),
    servingTeamId === away.id,
  )
  const markers = [...homeView.markers, ...awayView.markers]
  const offCourtMarkers = [homeView.offCourtMarker, awayView.offCourtMarker].filter(
    (marker): marker is CourtMarker => Boolean(marker),
  )
  const setterPaths = [homeView.setterPath, awayView.setterPath].filter(
    (path): path is SetterPath => Boolean(path),
  )

  function renderMarker({
    player,
    teamName,
    side,
    label,
    role,
    position,
    isPasser,
    isOffCourt,
    isServer,
  }: CourtMarker) {
    return (
      <span
        key={`${side}-${label}`}
        role="img"
        aria-label={
          player
            ? `${teamName}, ${role}${isServer ? ', serving player' : ''}, player #${player.number}`
            : `${teamName}, ${role} not assigned`
        }
        title={`${teamName} · ${role}${isServer ? ' · Serving' : ''}${player ? ` · #${player.number}` : ''}`}
        style={
          isOffCourt
            ? undefined
            : { left: `${position.left}%`, top: `${position.top}%` }
        }
        className={`${isOffCourt ? 'relative' : 'absolute -translate-x-1/2 -translate-y-1/2'} flex size-[clamp(2rem,4vw,3rem)] flex-col items-center justify-center gap-0.5 rounded-full border-2 text-sm font-bold leading-none text-white shadow-md ${
          player
            ? `${side === 'home' ? 'bg-sky-600' : 'bg-rose-600'} ${
                isServer
                  ? 'z-10 border-amber-300 ring-4 ring-amber-300/90'
                  : isPasser
                    ? 'border-orange-400 ring-2 ring-orange-400'
                    : 'border-white'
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
    )
  }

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
      <p className="mb-3 text-center text-[11px] text-slate-400">
        Two middle blockers alternate as MB1/MB2; a missed serve by either MB swaps their roles for the rest of the set.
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
        {markers.map(renderMarker)}
      </div>
      {offCourtMarkers.length > 0 && (
        <div className="mt-2 flex justify-center gap-2" aria-label="Players off court">
          {offCourtMarkers.map(renderMarker)}
        </div>
      )}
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
  isOffCourt?: boolean
  isServer?: boolean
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
  liberoId: ID | undefined,
  side: 'home' | 'away',
  rotationIndex: number,
  receives: boolean,
  middleLabels: Map<ID, 'MB1' | 'MB2'>,
  middleBlockerServing: boolean,
  servingTeam: boolean,
): { markers: CourtMarker[]; offCourtMarker?: CourtMarker; setterPath?: SetterPath } {
  const active = roster
    .filter((player) => player.active)
    .sort((a, b) => a.number - b.number)
  const libero = active.find((player) => player.id === liberoId && player.position === 'L')
  const usedPlayerIds = new Set<ID>()
  const courtLineup = lineup.slice(0, 6).map((player) => {
    if (
      !player ||
      player.id === liberoId ||
      player.position === 'L' ||
      usedPlayerIds.has(player.id)
    ) {
      return undefined
    }
    usedPlayerIds.add(player.id)
    return player
  })

  if (!receives) {
    let liberoOnCourt = false
    const markers = courtLineup.map((player, index) => {
      const rotationPosition = index + 1
      const isBackRowMiddle =
        player?.position === 'MB' && [1, 5, 6].includes(rotationPosition)
      const replaceWithLibero =
        isBackRowMiddle && libero && !middleBlockerServing && !liberoOnCourt
      if (replaceWithLibero) liberoOnCourt = true
      return {
        player: replaceWithLibero ? libero : player,
        teamName: team.name,
        side,
        label: replaceWithLibero
          ? 'L'
          : player?.position === 'MB'
            ? middleLabels.get(player.id) ?? 'MB'
            : player
              ? courtRoleLabel(player)
              : `P${rotationPosition}`,
        role: replaceWithLibero
          ? 'Libero'
          : player?.position === 'MB'
            ? `Middle blocker · P${rotationPosition}`
            : player?.position ?? `Position ${rotationPosition}`,
        position: courtPointOnBoard(side, ROTATION_SPOTS[index]),
        isPasser: false,
        isServer: servingTeam && rotationPosition === 1,
      }
    })
    const middleBlockerCount = active.filter((player) => player.position === 'MB').length
    const offCourtMarker =
      middleBlockerServing && libero && middleBlockerCount >= 2
        ? {
            player: libero,
            teamName: team.name,
            side,
            label: 'L OUT',
            role: 'Libero · off court while team serves',
            position: {
              left: 50,
              top: 0,
            },
            isPasser: false,
            isOffCourt: true,
          }
        : undefined

    return {
      markers,
      offCourtMarker,
    }
  }

  const formation = RECEIVE_FORMATIONS[rotationIndex]
  const frontMiddle = courtLineup.find(
    (player, index) => player?.position === 'MB' && [1, 2, 3].includes(index + 1),
  )
  const backMiddle = courtLineup.find(
    (player, index) => player?.position === 'MB' && [1, 5, 6].includes(index + 1),
  )
  const frontMiddleLabel = frontMiddle ? middleLabels.get(frontMiddle.id) ?? 'MB' : 'MB'
  const backMiddleLabel = backMiddle ? middleLabels.get(backMiddle.id) ?? 'MB' : 'MB'
  const setter = courtLineup.find((player) => player?.position === 'S')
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
      player: courtLineup.find((player) => player?.position === 'OPP'),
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
      player: courtLineup.find((player) => player?.position === 'OHF'),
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
      player: courtLineup.find((player) => player?.position === 'OHC'),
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

function activeMiddleBlockerPair(
  players: Player[],
  setContacts: Contact[],
  teamId: ID,
): [Player | undefined, Player | undefined] {
  const middleBlockers = players
    .filter((player) => player.active && player.position === 'MB')
    .sort((a, b) => a.number - b.number)
  if (middleBlockers.length < 2) {
    return [middleBlockers[0], middleBlockers[1]]
  }

  const [initialMb1, initialMb2] = middleBlockers
  const missedServeCount = setContacts.filter((contact) =>
    contact.teamId === teamId &&
    contact.skillCode === 'S' &&
    (contact.playerId === initialMb1.id || contact.playerId === initialMb2.id) &&
    (contact.evaluationCode === '=' ||
      contact.errorType === 'serve_fault'),
  ).length

  return missedServeCount % 2 === 1
    ? [initialMb2, initialMb1]
    : [initialMb1, initialMb2]
}

function middleBlockerLabels(
  players: Player[],
): Map<ID, 'MB1' | 'MB2'> {
  const labels = new Map<ID, 'MB1' | 'MB2'>()
  const middleBlockers = players
    .filter((player) => player.active && player.position === 'MB')
    .sort((a, b) => a.number - b.number)
  if (middleBlockers[0]) labels.set(middleBlockers[0].id, 'MB1')
  if (middleBlockers[1]) labels.set(middleBlockers[1].id, 'MB2')
  return labels
}

function courtRoleLabel(player: Player): string {
  switch (player.position) {
    case 'S':
      return 'S'
    case 'OHF':
      return 'OH1'
    case 'OHC':
      return 'OH2'
    case 'OPP':
      return 'OPP'
    case 'L':
      return 'L'
    default:
      return player.position ?? 'Player'
  }
}

function startingLineup(
  players: Player[],
  middleBlockers: [Player | undefined, Player | undefined],
): (Player | undefined)[] {
  const active = players
    .filter((player) => player.active)
    .sort((a, b) => a.number - b.number)
  return [
    active.find((player) => player.position === 'S'),
    active.find((player) => player.position === 'OHF'),
    middleBlockers[0],
    active.find((player) => player.position === 'OPP'),
    active.find((player) => player.position === 'OHC'),
    middleBlockers[1],
  ]
}

function lineupFromSetLineup(
  players: Player[],
  setLineup: SetLineup,
  activeMiddleBlockers: [Player | undefined, Player | undefined],
): (Player | undefined)[] {
  const lineup = setLineup.playerIds.map((playerId) =>
    players.find((player) => player.id === playerId),
  )
  const initialMiddleBlockers = players
    .filter((player) => player.active && player.position === 'MB')
    .sort((a, b) => a.number - b.number)
  if (
    initialMiddleBlockers.length >= 2 &&
    activeMiddleBlockers[0]?.id === initialMiddleBlockers[1].id
  ) {
    const firstIndex = lineup.findIndex(
      (player) => player?.id === initialMiddleBlockers[0].id,
    )
    const secondIndex = lineup.findIndex(
      (player) => player?.id === initialMiddleBlockers[1].id,
    )
    if (firstIndex >= 0 && secondIndex >= 0) {
      const firstMiddleBlocker = lineup[firstIndex]
      lineup[firstIndex] = lineup[secondIndex]
      lineup[secondIndex] = firstMiddleBlocker
    }
  }
  return lineup
}

function rotationsForTeam(rallies: Rally[], teamId: ID): number {
  return rallies.filter(
    (rally) =>
      rally.winnerTeamId === teamId &&
      rally.winnerTeamId !== rally.servingTeamId,
  ).length
}

function rotateLineup<T>(lineup: T[], rotations: number): T[] {
  const offset = rotations % lineup.length
  return [...lineup.slice(offset), ...lineup.slice(0, offset)]
}

function toSixPlayerIds(ids: ID[]): [ID, ID, ID, ID, ID, ID] | undefined {
  const [p1, p2, p3, p4, p5, p6] = ids
  if (!p1 || !p2 || !p3 || !p4 || !p5 || !p6 || ids.length !== 6) return undefined
  return [p1, p2, p3, p4, p5, p6]
}

function playerAtPositionOne(
  teamId: ID,
  homeTeamId: ID,
  homePlayers: Player[] | undefined,
  awayPlayers: Player[] | undefined,
  rallies: Rally[] | undefined,
  setContacts: Contact[] | undefined,
  setLineups: SetLineup[] | undefined,
): Player | undefined {
  const players = teamId === homeTeamId ? homePlayers : awayPlayers
  if (!players || !rallies || !setContacts) return undefined
  const middleBlockers = activeMiddleBlockerPair(players, setContacts, teamId)
  const setLineup = setLineups?.find((lineup) => lineup.teamId === teamId)
  const lineup = rotateLineup(
    setLineup
      ? lineupFromSetLineup(players, setLineup, middleBlockers)
      : startingLineup(players, middleBlockers),
    rotationsForTeam(rallies, teamId),
  )
  return lineup[0]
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
  backLabel = 'Back to skills',
  disabled,
}: {
  items: { label: string; detail: string; onClick: () => void }[]
  center: React.ReactNode
  layout: 'circle' | 'arc'
  onBack?: () => void
  backLabel?: string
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
          ← {backLabel}
        </button>
      )}
    </div>
  )
}
