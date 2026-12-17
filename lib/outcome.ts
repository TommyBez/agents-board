export type Outcome<Failure extends string> = { ok: true } | { ok: false; reason: Failure }
