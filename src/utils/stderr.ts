export const writeStderrLine = (message: string): void => {
  process.stderr.write(message.replace(/\n?$/, "\n"))
}

const MAX_UNEXPECTED_FAILURE_LENGTH = 200
const REDACTED = "<redacted>"

/**
 * Credential-shaped fragments. Unexpected failures come from library and SDK code we do not
 * control, so anything resembling a token, password, or bearer header is stripped before the
 * summary reaches a user, a log, or an MCP client.
 */
const REDACTIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/(Bearer\s+)([A-Za-z0-9._~+/=-]+)/gi, `$1${REDACTED}`],
  [/((?:token|password|secret|authorization|api[-_]?key)\s*[=:]\s*)([^\s,;"']+)/gi, `$1${REDACTED}`]
]

export const sanitizeFailureCause = (text: string): string =>
  REDACTIONS.reduce((current, [pattern, replacement]) => current.replace(pattern, replacement), text)

/**
 * Summarize an unexpected (thrown or defective) value for diagnostics: the error name and
 * message only, no stack, no request payloads, credential-shaped values redacted. Turns an
 * opaque `An unexpected error occurred` into something an operator can act on.
 */
export const summarizeUnexpectedFailure = (error: unknown): string => {
  const name = error instanceof Error ? error.name : typeof error
  const message = error instanceof Error ? error.message : String(error)
  const causeSummary = causeMessage(error)
  const summary = `${name}: ${message}${causeSummary === undefined ? "" : ` (${causeSummary})`}`
  return sanitizeFailureCause(summary).trim().slice(0, MAX_UNEXPECTED_FAILURE_LENGTH)
}

/**
 * One level of `error.cause`, which is where Effect schema-throw decoders, `fetch` failures, and
 * most SDK wrappers put the actionable detail. Deeper chains stay out to keep the summary short.
 */
const causeMessage = (error: unknown): string | undefined => {
  if (!(error instanceof Error) || error.cause === undefined || error.cause === null) return undefined
  const cause: unknown = error.cause
  if (cause instanceof Error) return `${cause.name}: ${cause.message}`
  if (typeof cause === "string") return cause
  if (typeof cause === "number" || typeof cause === "boolean" || typeof cause === "bigint") return String(cause)
  if (typeof cause === "object") {
    const record: Record<string, unknown> = { ...cause }
    if (typeof record.message === "string") return record.message
    if (typeof record._tag === "string") return record._tag
  }
  return undefined
}
