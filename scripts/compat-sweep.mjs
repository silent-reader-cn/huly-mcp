#!/usr/bin/env node
//
// Deployment compatibility sweep.
//
// Runs a curated set of read-only Huly CLI commands against one deployment and
// reports which Huly modules answer, which answer with no data, and which fail.
// It never mutates workspace data, so it is safe to run against a shared test
// deployment before and after an upgrade.
//
// Usage:
//   HULY_URL=http://host:8087 HULY_WORKSPACE=ws HULY_EMAIL=you@example.com \
//   HULY_PASSWORD=secret node scripts/compat-sweep.mjs [--cli <path>] [--json <path>] [--md <path>] [--timeout <ms>]
//
// Defaults: --cli packages/huly-cli/dist/index.cjs, --timeout 60000.
import { spawn } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import process from "node:process"

const DEFAULT_CLI = "packages/huly-cli/dist/index.cjs"
const DEFAULT_TIMEOUT_MS = 60_000

const argv = process.argv.slice(2)
const optionValue = (name, fallback) => {
  const separator = argv.findIndex((token) => token === `--${name}` || token.startsWith(`--${name}=`))
  if (separator < 0) return fallback
  const token = argv[separator]
  if (token.includes("=")) return token.slice(token.indexOf("=") + 1)
  return argv[separator + 1] ?? fallback
}

const cliPath = resolve(optionValue("cli", DEFAULT_CLI))
const timeoutMs = Number(optionValue("timeout", DEFAULT_TIMEOUT_MS))
const jsonPath = optionValue("json", undefined)
const markdownPath = optionValue("md", undefined)

for (const name of ["HULY_URL", "HULY_WORKSPACE"]) {
  if (process.env[name] === undefined || process.env[name] === "") {
    console.error(`compat-sweep: ${name} is required.`)
    process.exit(2)
  }
}

/** Module probes. Everything listed here is read-only. */
const PROBES = [
  { module: "projects", command: ["projects", "list"] },
  { module: "issues", command: ["issues", "list", "--project", "@project"] },
  { module: "issues", command: ["issues", "get", "@project", "@issueNumber"] },
  { module: "issue statuses", command: ["workflow-statuses", "list"] },
  { module: "milestones", command: ["milestones", "list", "--project", "@project"] },
  { module: "components", command: ["components", "list", "--project", "@project"] },
  { module: "labels", command: ["labels", "list"] },
  { module: "spaces", command: ["spaces", "list"] },
  { module: "documents", command: ["documents", "list", "--teamspace", "@teamspace"] },
  { module: "documents", command: ["documents", "get", "--teamspace", "@teamspace", "--document", "@documentId"] },
  { module: "channels", command: ["channels", "list"] },
  { module: "channels", command: ["channels", "messages", "list", "@channelName"] },
  { module: "calendar", command: ["calendar", "events", "list"] },
  { module: "calendar", command: ["calendar", "calendars", "list"] },
  { module: "contacts", command: ["contacts", "persons", "list"] },
  { module: "contacts", command: ["contacts", "organizations", "list"] },
  { module: "hr", command: ["hr", "staff", "list"] },
  { module: "hr", command: ["hr", "departments", "list"] },
  { module: "hr", command: ["hr", "requests", "list"] },
  { module: "drive", command: ["drive", "list"] },
  { module: "drive", command: ["drive", "items", "list", "@drive"] },
  { module: "planner", command: ["planner", "todos", "list"] },
  { module: "notifications", command: ["notifications", "list"] },
  { module: "activity", command: ["activity", "list", "--project", "@project", "--issue-identifier", "@issueNumber"] },
  { module: "search", command: ["search", "@searchQuery"] },
  { module: "inventory", command: ["inventory", "products", "list"] },
  { module: "recruiting", command: ["recruiting", "vacancies", "list"] },
  { module: "time tracking", command: ["time", "reports", "list"] },
  { module: "virtual office", command: ["office", "rooms", "list"] },
  { module: "processes", command: ["processes", "list"] }
]

const run = (args) =>
  new Promise((resolvePromise) => {
    const startedAt = Date.now()
    const child = spawn(process.execPath, [cliPath, ...args, "--json"], {
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"]
    })
    let stdout = ""
    let stderr = ""
    let settled = false
    const finish = (result) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolvePromise({ ...result, durationMs: Date.now() - startedAt })
    }
    const timer = setTimeout(() => {
      child.kill("SIGKILL")
      finish({ state: "timeout", detail: `> ${timeoutMs}ms` })
    }, timeoutMs)
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString()
    })
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString()
    })
    child.on("error", (error) => finish({ state: "error", detail: error.message }))
    child.on("close", (code) => {
      const payload = parseJson(stdout)
      if (code === 0) {
        finish(classifySuccess(payload))
        return
      }
      const failure = payload ?? parseJson(stderr.trim().split("\n").at(-1) ?? "")
      finish({
        state: "fail",
        detail: failure?.code ?? `exit ${code}`,
        message: (failure?.message ?? stderr.trim().split("\n").at(-1) ?? "").slice(0, 200)
      })
    })
  })

const parseJson = (text) => {
  const trimmed = text.trim()
  if (trimmed === "") return undefined
  try {
    return JSON.parse(trimmed)
  } catch {
    const start = trimmed.search(/[[{]/)
    if (start < 0) return undefined
    try {
      return JSON.parse(trimmed.slice(start))
    } catch {
      return undefined
    }
  }
}

const itemCount = (payload) => {
  if (payload === undefined) return undefined
  if (Array.isArray(payload)) return payload.length
  for (const value of Object.values(payload)) {
    if (Array.isArray(value)) return value.length
    if (value !== null && typeof value === "object") {
      const nested = itemCount(value)
      if (nested !== undefined) return nested
    }
  }
  return undefined
}

const classifySuccess = (payload) => {
  const count = itemCount(payload)
  if (count === undefined) return { state: "ok", detail: "answered" }
  return count === 0 ? { state: "empty", detail: "0 rows" } : { state: "ok", detail: `${count} rows` }
}

const discover = async () => {
  const context = {}
  const projects = parseJson(await collect(["projects", "list"]))
  context.project = projects?.projects?.[0]?.identifier
  const issues =
    context.project === undefined ? undefined : parseJson(await collect(["issues", "list", "--project", context.project]))
  const firstIssue = Array.isArray(issues?.result) ? issues.result[0] : undefined
  context.issueNumber = firstIssue?.identifier?.split("-").pop()
  const spaces = parseJson(await collect(["spaces", "list"]))
  const teamspace = (spaces?.spaces ?? []).find((space) => space.class === "document:class:Teamspace")
  context.teamspace = teamspace?.id
  const documents =
    context.teamspace === undefined
      ? undefined
      : parseJson(await collect(["documents", "list", "--teamspace", context.teamspace]))
  context.documentId = documents?.documents?.[0]?.id
  const channels = parseJson(await collect(["channels", "list"]))
  context.channelName = (Array.isArray(channels) ? channels[0] : undefined)?.name
  const drives = parseJson(await collect(["drive", "list"]))
  context.drive = (drives?.drives ?? [])[0]?.id
  context.searchQuery = context.project ?? "test"
  return context
}

const collect = (args) =>
  new Promise((resolvePromise) => {
    const child = spawn(process.execPath, [cliPath, ...args, "--json"], {
      env: process.env,
      stdio: ["ignore", "pipe", "ignore"]
    })
    let stdout = ""
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString()
    })
    child.on("close", () => resolvePromise(stdout))
    child.on("error", () => resolvePromise(""))
  })

const substitute = (args, context) => {
  const resolved = []
  const missing = []
  for (const token of args) {
    if (!token.startsWith("@")) {
      resolved.push(token)
      continue
    }
    const value = context[token.slice(1)]
    if (value === undefined) missing.push(token)
    else resolved.push(String(value))
  }
  return { args: resolved, missing }
}

const context = await discover()
const results = []
for (const probe of PROBES) {
  const { args, missing } = substitute(probe.command, context)
  const label = `huly ${probe.command.join(" ")}`
  if (missing.length > 0) {
    results.push({ ...probe, label, state: "skipped", detail: `no ${missing.join(", ")} in workspace` })
    continue
  }
  const outcome = await run(args)
  results.push({ ...probe, label, ...outcome })
  const suffix = outcome.message === undefined ? "" : ` — ${outcome.message}`
  console.log(`${outcome.state.padEnd(7)} ${label} (${outcome.detail})${suffix}`)
}

const summary = results.reduce((totals, result) => ({ ...totals, [result.state]: (totals[result.state] ?? 0) + 1 }), {})
console.log(
  `\n${results.length} probes: ${Object.entries(summary)
    .map(([state, count]) => `${count} ${state}`)
    .join(", ")}`
)

const report = {
  generatedAt: new Date().toISOString(),
  deployment: { url: process.env.HULY_URL, workspace: process.env.HULY_WORKSPACE },
  cli: cliPath,
  context: {
    project: context.project ?? null,
    teamspace: context.teamspace ?? null,
    channel: context.channelName ?? null,
    drive: context.drive ?? null
  },
  summary,
  results: results.map((result) => ({
    module: result.module,
    command: result.label,
    state: result.state,
    detail: result.detail,
    durationMs: result.durationMs ?? null,
    message: result.message ?? null
  }))
}

if (jsonPath !== undefined) {
  await mkdir(dirname(resolve(jsonPath)), { recursive: true })
  await writeFile(resolve(jsonPath), `${JSON.stringify(report, null, 2)}\n`)
  console.log(`wrote ${jsonPath}`)
}

if (markdownPath !== undefined) {
  const rows = report.results.map(
    (result) =>
      `| ${result.module} | \`${result.command.replace(/^huly /, "huly ")}\` | ${result.state} | ${result.detail}${
        result.message === null ? "" : ` (${result.message.replaceAll("|", "\\|")})`
      } |`
  )
  const markdown = [
    `# Huly deployment compatibility sweep`,
    "",
    `- Deployment: \`${report.deployment.url}\`, workspace \`${report.deployment.workspace}\``,
    `- Generated: ${report.generatedAt}`,
    `- Probes: ${results.length} (${Object.entries(summary)
      .map(([state, count]) => `${count} ${state}`)
      .join(", ")})`,
    "",
    "| Module | Command | Result | Detail |",
    "| --- | --- | --- | --- |",
    ...rows,
    ""
  ].join("\n")
  await mkdir(dirname(resolve(markdownPath)), { recursive: true })
  await writeFile(resolve(markdownPath), markdown)
  console.log(`wrote ${markdownPath}`)
}
