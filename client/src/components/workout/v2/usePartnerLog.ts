import { useEffect, useState } from 'react'
import { sendProxyLog } from '../../../store/persistence'
import { useTestMode } from '../../../store/testMode'
import type { Session, SetEntry } from '@letsgetbuff/shared'

interface UsePartnerLogOpts {
  exerciseId: string | undefined
  dateStr: string
  sessionId?: number | null
  workoutType?: string
  partnerName?: string | null
  partnerState?: { sessions: Record<string, Session> } | null
  refreshPartner?: () => void
  readOnly?: boolean
}

/**
 * Logging for your partner. Their blob lives on the server, so a proxy write is
 * shown optimistically until the refetch lands, and a failed one says why —
 * silently dropping it is what made the partner card look broken.
 */
export function usePartnerLog(opts: UsePartnerLogOpts) {
  const { exerciseId, dateStr, sessionId, workoutType, partnerName, partnerState, refreshPartner, readOnly } = opts
  const { testMode } = useTestMode()
  const [pendingSets, setPendingSets] = useState<SetEntry[] | null>(null)
  const [pendingEasy, setPendingEasy] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { setPendingSets(null); setPendingEasy(null); setError(null) }, [exerciseId])
  // The refetch has landed — the server copy is now the truth.
  useEffect(() => { setPendingSets(null); setPendingEasy(null) }, [partnerState])

  const entry = exerciseId ? partnerState?.sessions[dateStr]?.entries[exerciseId] : undefined
  const sets = pendingSets ?? entry?.sets ?? []
  const feltEasy = pendingEasy ?? entry?.feltEasy ?? false

  const send = (next: { sets: SetEntry[]; feltEasy: boolean }, optimistic: () => void, rollback: () => void) => {
    if (readOnly || !exerciseId) return
    if (testMode) { setError('Test mode — nothing is written for your partner.'); return }
    if (!partnerName || sessionId == null || !workoutType) {
      setError('No active shared session — start one with your partner to log for them.')
      return
    }
    optimistic()
    setError(null)
    sendProxyLog({ sessionId, date: dateStr, exerciseId, workout: workoutType, entry: next }).then(ok => {
      if (ok) { refreshPartner?.(); return }
      rollback()
      setError(`Could not save for ${partnerName} — not logged. Check the connection and try again.`)
    })
  }

  return {
    sets,
    feltEasy,
    saving: pendingSets !== null,
    error,
    saveSets: (next: SetEntry[]) =>
      send({ sets: next, feltEasy }, () => setPendingSets(next), () => setPendingSets(null)),
    toggleFeltEasy: () =>
      send({ sets, feltEasy: !feltEasy }, () => setPendingEasy(!feltEasy), () => setPendingEasy(null)),
  }
}
