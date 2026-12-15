import { describe, expect, it } from "vitest"

import { contentTypeFromFilename, DEFAULT_CONTENT_TYPE, resolveContentType } from "../../src/huly/storage.js"
import { sanitizeFailureCause, summarizeUnexpectedFailure } from "../../src/utils/stderr.js"

describe("content type inference", () => {
  it("maps known extensions case-insensitively", () => {
    expect(contentTypeFromFilename("photo.PNG")).toBe("image/png")
    expect(contentTypeFromFilename("report.pdf")).toBe("application/pdf")
    expect(contentTypeFromFilename("notes.md")).toBe("text/markdown")
    expect(contentTypeFromFilename("data.unknownextension")).toBe(DEFAULT_CONTENT_TYPE)
  })

  it("falls back to octet-stream when there is no usable extension", () => {
    expect(contentTypeFromFilename("Makefile")).toBe(DEFAULT_CONTENT_TYPE)
    expect(contentTypeFromFilename("archive.")).toBe(DEFAULT_CONTENT_TYPE)
    expect(contentTypeFromFilename(".env")).toBe(DEFAULT_CONTENT_TYPE)
    expect(contentTypeFromFilename("")).toBe(DEFAULT_CONTENT_TYPE)
  })

  it("keeps an explicit content type and only infers when it is absent or blank", () => {
    expect(resolveContentType("application/xml", "photo.png")).toBe("application/xml")
    expect(resolveContentType("  ", "photo.png")).toBe("image/png")
    expect(resolveContentType(undefined, "photo.png")).toBe("image/png")
  })
})

describe("unexpected failure summaries", () => {
  it("reports the error type and message", () => {
    expect(summarizeUnexpectedFailure(new TypeError("x is not a function"))).toBe("TypeError: x is not a function")
  })

  it("includes one level of cause, which is where schema and fetch details live", () => {
    const error = new Error("Schema validation failed", { cause: new Error("expected a string") })

    expect(summarizeUnexpectedFailure(error)).toBe("Error: Schema validation failed (Error: expected a string)")
  })

  it("falls back to the cause tag for tag-shaped issues", () => {
    const error = new Error("Schema validation failed", { cause: { _tag: "Composite" } })

    expect(summarizeUnexpectedFailure(error)).toBe("Error: Schema validation failed (Composite)")
  })

  it("redacts credential-shaped values", () => {
    const summary = summarizeUnexpectedFailure(
      new Error("request failed token=abc123 password: hunter2 Authorization=Bearer eyJhbGciOi.xyz")
    )

    expect(summary).toContain("token=<redacted>")
    expect(summary).toContain("password: <redacted>")
    expect(summary).toContain("Authorization=<redacted>")
    expect(summary).not.toContain("abc123")
    expect(summary).not.toContain("hunter2")
    expect(summary).not.toContain("eyJhbGciOi.xyz")
  })

  it("redacts a standalone bearer value", () => {
    expect(sanitizeFailureCause("call failed: Bearer eyJhbGciOi.xyz")).toBe("call failed: Bearer <redacted>")
  })

  it("truncates long summaries", () => {
    expect(summarizeUnexpectedFailure(new Error("x".repeat(500))).length).toBeLessThanOrEqual(200)
  })

  it("sanitizes standalone text", () => {
    expect(sanitizeFailureCause("api-key=secret-value")).toBe("api-key=<redacted>")
  })
})
