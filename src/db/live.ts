import { db } from './db'
import { publishLocalData, requireEditorAccess } from './cloud'
import type {
  ErrorType,
  EvaluationCode,
  GameSet,
  GenericErrorType,
  ID,
  Match,
  Rally,
  SkillCode,
  TimeoutEvent,
} from './types'

interface ContactInputBase {
  match: Match
  set: GameSet
  servingTeamId: ID
  teamId: ID
  playerId?: ID
}

export type LogContactInput = ContactInputBase &
  (
    | {
        skillCode: SkillCode
        evaluationCode: EvaluationCode
        errorType?: ErrorType
      }
    | {
        skillCode?: never
        evaluationCode?: never
        errorType: GenericErrorType
      }
  )

export interface LogBlockedAttackInput {
  match: Match
  set: GameSet
  servingTeamId: ID
  attackingTeamId: ID
  attackerId: ID
  blockingTeamId: ID
  blockerId: ID
}

export function shouldSwitchTeamSide(
  skillCode: SkillCode,
  evaluationCode: EvaluationCode,
): boolean {
  if (evaluationCode === '=') return false
  if (skillCode === 'S' || skillCode === 'F') return true
  if (skillCode === 'A') return evaluationCode === '-' || evaluationCode === '+'
  if (skillCode === 'B') return evaluationCode === '!'
  return skillCode === 'D' && evaluationCode === '/'
}

export function doesContactEndRally(
  skillCode: SkillCode,
  evaluationCode: EvaluationCode,
): boolean {
  return (
    evaluationCode === '=' ||
    evaluationCode === '/' ||
    (skillCode === 'S' && evaluationCode === '#') ||
    (skillCode === 'A' && evaluationCode === '#') ||
    (skillCode === 'B' &&
      (evaluationCode === '#' || evaluationCode === '-'))
  )
}

function neededSetWins(bestOf: 3 | 5): number {
  return Math.ceil(bestOf / 2)
}

function rallyWinner(input: LogContactInput): ID | undefined {
  const otherTeamId =
    input.teamId === input.match.homeTeamId
      ? input.match.awayTeamId
      : input.match.homeTeamId

  if (!input.skillCode || !input.evaluationCode) {
    return input.errorType ? otherTeamId : undefined
  }

  if (!doesContactEndRally(input.skillCode, input.evaluationCode)) {
    return undefined
  }
  if (input.evaluationCode === '=' || input.evaluationCode === '/') {
    return otherTeamId
  }

  switch (`${input.skillCode}${input.evaluationCode}`) {
    case 'S#':
    case 'A#':
    case 'B#':
      return input.teamId
    case 'B-':
      return otherTeamId
    default:
      return undefined
  }
}

function lastCompleted(rallies: Rally[]): Rally | undefined {
  for (let i = rallies.length - 1; i >= 0; i--) {
    if (rallies[i].winnerTeamId) return rallies[i]
  }
  return undefined
}

/**
 * Records one or more contacts. If the last result ends the rally, it also
 * updates the score, completes the set when won, opens the next set, and
 * completes the match once a team has the needed set wins.
 */
async function logContacts(inputs: LogContactInput[]): Promise<void> {
  requireEditorAccess()
  const firstInput = inputs[0]
  const lastInput = inputs[inputs.length - 1]
  if (!firstInput || !lastInput) return
  const { match, set } = firstInput
  await db.transaction('rw', db.matches, db.sets, db.rallies, db.contacts, async () => {
    const rallies = await db.rallies.where('setId').equals(set.id).sortBy('seq')
    const last = rallies[rallies.length - 1]
    let rally = last && !last.winnerTeamId ? last : undefined
    if (!rally) {
      rally = {
        id: crypto.randomUUID(),
        matchId: match.id,
        setId: set.id,
        seq: (last?.seq ?? 0) + 1,
        servingTeamId: firstInput.servingTeamId,
      }
      await db.rallies.add(rally)
    }

    const contactCount = await db.contacts.where('rallyId').equals(rally.id).count()
    for (const [index, input] of inputs.entries()) {
      await db.contacts.add({
        id: crypto.randomUUID(),
        matchId: match.id,
        setId: set.id,
        rallyId: rally.id,
        seq: contactCount + index + 1,
        teamId: input.teamId,
        playerId: input.playerId,
        skillCode: input.skillCode,
        evaluationCode: input.evaluationCode,
        errorType: input.errorType,
      })
      await publishLocalData()
    }

    const winnerTeamId = rallyWinner(lastInput)
    if (!winnerTeamId) return

    const prev = lastCompleted(rallies.filter((r) => r.id !== rally.id))
    let home = prev?.homeScoreAfter ?? 0
    let away = prev?.awayScoreAfter ?? 0
    if (winnerTeamId === match.homeTeamId) home++
    else away++
    await db.rallies.update(rally.id, {
      winnerTeamId,
      homeScoreAfter: home,
      awayScoreAfter: away,
    })

    const setOver =
      (home >= set.pointsToWin || away >= set.pointsToWin) && Math.abs(home - away) >= 2
    if (!setOver) return
    await db.sets.update(set.id, { status: 'completed' })

    let homeWins = 0
    let awayWins = 0
    const allSets = await db.sets.where('matchId').equals(match.id).sortBy('number')
    for (const s of allSets) {
      if (s.status !== 'completed') continue
      const sr = await db.rallies.where('setId').equals(s.id).sortBy('seq')
      const final = lastCompleted(sr)
      if (!final) continue
      if ((final.homeScoreAfter ?? 0) > (final.awayScoreAfter ?? 0)) homeWins++
      else awayWins++
    }

    const needed = neededSetWins(match.bestOf)
    if (homeWins >= needed || awayWins >= needed) {
      await db.matches.update(match.id, { status: 'completed' })
    } else {
      const nextNumber = set.number + 1
      await db.sets.add({
        id: crypto.randomUUID(),
        matchId: match.id,
        number: nextNumber,
        pointsToWin: nextNumber === match.bestOf ? 15 : 25,
        status: 'in_progress',
      })
    }
  })
}

export async function logContact(input: LogContactInput): Promise<void> {
  await logContacts([input])
}

export async function logBlockedAttack(input: LogBlockedAttackInput): Promise<void> {
  await logContacts([
    {
      match: input.match,
      set: input.set,
      servingTeamId: input.servingTeamId,
      teamId: input.attackingTeamId,
      playerId: input.attackerId,
      skillCode: 'A',
      evaluationCode: '!',
    },
    {
      match: input.match,
      set: input.set,
      servingTeamId: input.servingTeamId,
      teamId: input.blockingTeamId,
      playerId: input.blockerId,
      skillCode: 'B',
      evaluationCode: '#',
    },
  ])
}

/**
 * Removes the most recent contact of the match. If that contact had ended a
 * rally, the rally (and set/match completion derived from it) is reopened and
 * any newer empty set is removed.
 */
export async function undoLastContact(matchId: ID): Promise<void> {
  requireEditorAccess()
  await db.transaction(
    'rw',
    db.matches,
    db.sets,
    db.setLineups,
    db.rallies,
    db.contacts,
    async () => {
      const sets = (await db.sets.where('matchId').equals(matchId).toArray()).sort(
        (a, b) => b.number - a.number,
      )
      for (const set of sets) {
        const rallies = (await db.rallies.where('setId').equals(set.id).sortBy('seq')).reverse()
        for (const rally of rallies) {
          const contacts = await db.contacts.where('rallyId').equals(rally.id).sortBy('seq')
          if (contacts.length === 0) {
            // stray empty rally — clean it up and keep looking
            await db.rallies.delete(rally.id)
            continue
          }

          await db.contacts.delete(contacts[contacts.length - 1].id)

          if (rally.winnerTeamId) {
            await db.rallies.update(rally.id, {
              winnerTeamId: undefined,
              homeScoreAfter: undefined,
              awayScoreAfter: undefined,
            })
            // newer sets can only exist empty; remove them and reopen this one
            for (const s of sets.filter((s) => s.number > set.number)) {
              await db.rallies.where('setId').equals(s.id).delete()
              await db.setLineups.where('setId').equals(s.id).delete()
              await db.sets.delete(s.id)
            }
            await db.sets.update(set.id, { status: 'in_progress' })
            await db.matches.update(matchId, { status: 'in_progress' })
          }
          if (contacts.length === 1) {
            await db.rallies.delete(rally.id)
          }
          return
        }
      }
    },
  )
  await publishLocalData()
}

export async function logTimeout(
  input: Pick<TimeoutEvent, 'matchId' | 'setId' | 'teamId'>,
): Promise<void> {
  requireEditorAccess()
  await db.transaction('rw', db.matches, db.sets, db.rallies, db.timeouts, async () => {
    const match = await db.matches.get(input.matchId)
    const set = await db.sets.get(input.setId)
    if (!match || match.status !== 'in_progress') {
      throw new Error('This match is not in progress.')
    }
    if (!set || set.matchId !== match.id || set.status !== 'in_progress') {
      throw new Error('This set is not in progress.')
    }
    if (input.teamId !== match.homeTeamId && input.teamId !== match.awayTeamId) {
      throw new Error('The timeout team does not belong to this match.')
    }

    const rallies = await db.rallies.where('setId').equals(set.id).sortBy('seq')
    const score = lastCompleted(rallies)
    await db.timeouts.add({
      id: crypto.randomUUID(),
      matchId: match.id,
      setId: set.id,
      teamId: input.teamId,
      homeScore: score?.homeScoreAfter ?? 0,
      awayScore: score?.awayScoreAfter ?? 0,
      recordedAt: Date.now(),
    })
  })
  await publishLocalData()
}

export async function endSetNow(matchId: ID, setId: ID): Promise<void> {
  requireEditorAccess()
  await db.transaction(
    'rw',
    db.matches,
    db.sets,
    db.rallies,
    db.contacts,
    async () => {
      const match = await db.matches.get(matchId)
      const set = await db.sets.get(setId)
      if (!match || match.status !== 'in_progress') {
        throw new Error('This match is not in progress.')
      }
      if (!set || set.matchId !== matchId || set.status !== 'in_progress') {
        throw new Error('This set is not in progress.')
      }

      const rallies = await db.rallies.where('setId').equals(setId).sortBy('seq')
      const openRally = rallies[rallies.length - 1]
      if (openRally && !openRally.winnerTeamId) {
        const contactCount = await db.contacts.where('rallyId').equals(openRally.id).count()
        if (contactCount > 0) {
          throw new Error('Finish or undo the current rally before ending the set.')
        }
        await db.rallies.delete(openRally.id)
      }

      await db.sets.update(setId, { status: 'completed' })
      const allSets = await db.sets.where('matchId').equals(matchId).sortBy('number')
      let homeWins = 0
      let awayWins = 0
      for (const completedSet of allSets) {
        if (completedSet.status !== 'completed') continue
        const setRallies = await db.rallies
          .where('setId')
          .equals(completedSet.id)
          .sortBy('seq')
        const final = lastCompleted(setRallies)
        if (!final || final.homeScoreAfter === final.awayScoreAfter) continue
        if ((final.homeScoreAfter ?? 0) > (final.awayScoreAfter ?? 0)) homeWins++
        else awayWins++
      }

      const nextNumber = set.number + 1
      const shouldCompleteMatch =
        homeWins >= neededSetWins(match.bestOf) ||
        awayWins >= neededSetWins(match.bestOf) ||
        nextNumber > match.bestOf
      if (shouldCompleteMatch) {
        await db.matches.update(matchId, { status: 'completed' })
        return
      }

      if (allSets.some((existingSet) => existingSet.number === nextNumber)) {
        throw new Error(`Set ${nextNumber} already exists.`)
      }
      await db.sets.add({
        id: crypto.randomUUID(),
        matchId,
        number: nextNumber,
        pointsToWin: nextNumber === match.bestOf ? 15 : 25,
        status: 'in_progress',
      })
    },
  )
  await publishLocalData()
}

/**
 * Ends the match immediately regardless of score. All recorded stats are
 * kept: sets with recorded rallies are marked completed with their current
 * score, and only a completely empty in-progress set is removed.
 */
export async function endMatchNow(matchId: ID): Promise<void> {
  requireEditorAccess()
  await db.transaction(
    'rw',
    db.matches,
    db.sets,
    db.setLineups,
    db.rallies,
    db.timeouts,
    async () => {
      const sets = await db.sets.where('matchId').equals(matchId).toArray()
      for (const s of sets) {
        if (s.status !== 'in_progress') continue
        const rallyCount = await db.rallies.where('setId').equals(s.id).count()
        const timeoutCount = await db.timeouts.where('setId').equals(s.id).count()
        if (rallyCount === 0 && timeoutCount === 0) {
          await db.setLineups.where('setId').equals(s.id).delete()
          await db.sets.delete(s.id)
        } else {
          await db.sets.update(s.id, { status: 'completed' })
        }
      }
      await db.matches.update(matchId, { status: 'completed' })
    },
  )
  await publishLocalData()
}
