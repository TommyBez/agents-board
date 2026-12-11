import { defineHook } from 'eve/hooks'
import { adminFacts } from '../lib/facts'
import { attribute, authorizedThread, isAdminCaller } from '../lib/identity'
import { LEASE_SECONDS, renewClaim, settle } from '../lib/claims'
import { stopThinking } from '../lib/thinking'

// While a tool call runs (a long install or build), the claim is renewed from this process too.
const renewing = new Map<string, ReturnType<typeof setInterval>>()

function threadOf(ctx: { session: { auth: { current: Parameters<typeof authorizedThread>[0] } } }): string | null {
  return authorizedThread(ctx.session.auth.current)
}

function stopRenewing(callId: string): void {
  const timer = renewing.get(callId)
  if (timer) clearInterval(timer)
  renewing.delete(callId)
}

// A turn that ends while Dev still holds its task: the task must never be left claimed. A turn that
// finished without settling it waits for the administrator; one that failed or was cancelled fails
// the task, in Italian, with an ID the logs share. eve's Board channel posts the failure in the thread;
// the hand-off also fails the task of a session that failed before any hook ran (lib/handoff.ts).
async function settleLeftover(threadId: string, dispatch: string | undefined, outcome: string): Promise<void> {
  // The same ID the hand-off logs (lib/handoff.ts diagnosticId).
  const diagnostic = `dev-${(dispatch ?? 'unknown').slice(0, 8)}`
  try {
    if (outcome === 'completed') {
      await settle(threadId, { action: 'block', kind: 'needs_input', text: 'Dev si è fermato senza chiudere il task: rispondi nel thread per farlo continuare.' })
      return
    }
    if (await settle(threadId, { action: 'fail', text: `Dev non è riuscito a finire il lavoro. Codice diagnostico: ${diagnostic}.` })) {
      console.error(`[dev-agent] ${diagnostic} turn ${outcome} in thread ${threadId}: task failed`)
    }
  } catch (error) {
    console.error(`[dev-agent] ${diagnostic} could not settle the task:`, error instanceof Error ? error.message : error)
  }
}

export default defineHook({
  events: {
    // The code-enforced gate: a turn whose caller isn't the administrator never reaches the model.
    async 'turn.started'(_event, ctx) {
      const caller = ctx.session.auth.current
      if (!isAdminCaller(caller, await adminFacts())) {
        console.warn('[dev-agent] cancelled a turn from a non-admin caller', { authenticator: caller?.authenticator ?? null, sessionId: ctx.session.id })
        ctx.cancel("Solo l'amministratore può far agire l'agente.")
        return
      }
      const thread = threadOf(ctx)
      if (thread) await renewClaim(thread)
    },

    async 'call.started'(event, ctx) {
      const thread = threadOf(ctx)
      if (!thread) return
      await renewClaim(thread)
      stopRenewing(event.data.callId)
      renewing.set(event.data.callId, setInterval(() => void renewClaim(thread), (LEASE_SECONDS * 1000) / 3))
    },

    async 'call.settled'(event, ctx) {
      stopRenewing(event.data.callId)
      const thread = threadOf(ctx)
      if (thread) await renewClaim(thread)
    },

    // Waiting on the administrator (an approval): hold the task for them instead of letting the lease
    // lapse. Their reply in the thread takes it up again (lib/handoff.ts).
    async 'turn.paused'(_event, ctx) {
      const thread = threadOf(ctx)
      if (!thread) return
      await stopThinking(thread)
      try {
        await settle(thread, { action: 'block', kind: 'awaiting_approval', text: "In attesa dell'approvazione dell'amministratore nel thread." })
      } catch (error) {
        console.error('[dev-agent] could not hold the task for approval:', error instanceof Error ? error.message : error)
      }
    },

    async 'turn.settled'(event, ctx) {
      const thread = threadOf(ctx)
      if (!thread) return
      await stopThinking(thread)
      await settleLeftover(thread, attribute(ctx.session.auth.current, 'dispatch'), event.data.outcome)
    },
  },
})
