import { NodeServices } from "@effect/platform-node"
import { Effect } from "effect"
import { describe, expect, it } from "vitest"

import { cliCommandCatalog, type CliToolName } from "../../packages/huly-cli/src/catalog.js"
import { CliOptionParseError, parseCliCommandLine } from "../../packages/huly-cli/src/cli-options.js"
import { buildCliInvocation } from "../../packages/huly-cli/src/input.js"
import { type McpToolName, toolRegistry } from "../../src/mcp/tools/index.js"

const getTool = (name: McpToolName) => {
  const tool = toolRegistry.tools.get(name)
  if (tool === undefined) throw new Error(`Missing tool ${name}`)
  return tool
}

const runCliEffect = <A, E>(effect: Effect.Effect<A, E, NodeServices.NodeServices>): Promise<A> =>
  Effect.runPromise(effect.pipe(Effect.provide(NodeServices.layer)))

const invoke = (name: CliToolName, raw: ReadonlyArray<string>) =>
  runCliEffect(
    Effect.gen(function* () {
      const tool = getTool(name)
      const parsed = yield* parseCliCommandLine(tool, cliCommandCatalog[name], raw)
      return yield* buildCliInvocation(tool, cliCommandCatalog[name], parsed)
    })
  )

const rejected = async (promise: Promise<unknown>): Promise<unknown> => {
  try {
    await promise
    throw new Error("Expected promise to reject.")
  } catch (error) {
    return error
  }
}

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error))

describe("positional arguments as named flags", () => {
  it("accepts named flags for fields the command documents positionally", async () => {
    expect(cliCommandCatalog.update_issue.positional).toEqual(["project", "identifier"])

    const invocation = await invoke("update_issue", ["--project", "GEEK", "--identifier", "42", "--priority", "high"])

    expect(invocation.input).toStrictEqual({ project: "GEEK", identifier: "42", priority: "high" })
  })

  it("accepts named flags for every positional field of a delete command", async () => {
    const invocation = await invoke("delete_comment", [
      "--project",
      "GEEK",
      "--issue-identifier",
      "7",
      "--comment-id",
      "comment-1"
    ])

    expect(invocation.input).toStrictEqual({ project: "GEEK", issueIdentifier: "7", commentId: "comment-1" })
  })

  it("keeps the positional form working and lets an explicit flag override it", async () => {
    const positional = await invoke("update_issue", ["GEEK", "42", "--title", "renamed"])
    const overridden = await invoke("update_issue", ["GEEK", "42", "--project", "OTHER"])

    expect(positional.input).toStrictEqual({ project: "GEEK", identifier: "42", title: "renamed" })
    expect(overridden.input).toStrictEqual({ project: "OTHER", identifier: "42" })
  })

  it("still rejects unknown flags", async () => {
    const error = await rejected(invoke("update_issue", ["GEEK", "42", "--nope", "x"]))

    expect(error).toBeInstanceOf(CliOptionParseError)
    expect(errorMessage(error)).toContain("nope")
  })
})
