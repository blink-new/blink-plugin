import { ApiError, ToolRefusal } from './api.js'
import { needsPersonResult } from './person.js'
import { BadPath } from '../shared/api-path.js'

/** What a tool call answers. `structuredContent` is for a program; the text says the same to a model. */
export interface Answer { [key: string]: unknown; content: { type: 'text'; text: string }[]; structuredContent?: Record<string, unknown>; isError?: true }

/** A guide is a text already; everything else goes out as JSON. */
const asText = (value: unknown) => [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }]

export const answer = (result: unknown): Answer => ({ content: asText(result) })

/** The fields of Blink's error envelope that tell a program what to do next. */
const KEPT = ['code', 'hint', 'fix', 'docs', 'request_id', 'retryable', 'details', 'deployment_id'] as const

function errorFields(error: unknown): Record<string, unknown> {
  const message = error instanceof Error ? error.message : String(error)
  if (error instanceof ToolRefusal) return { message, code: error.code, hint: error.hint }
  if (error instanceof BadPath) return { message, code: error.code }
  if (!(error instanceof ApiError)) return { message }
  const body = error.body ?? {}
  // Our own text has the envelope in it as a second line, for the model; here each field stands by itself.
  return { message: message.split('\n')[0], status: error.status, ...Object.fromEntries(KEPT.filter((key) => body[key] !== undefined).map((key) => [key, body[key]])) }
}

/** A step for a person is an ordinary answer, so the agent shows the link and goes on when they are done. Everything else is an error with all it says. */
export function failure(error: unknown): Answer {
  const asked = needsPersonResult(error)
  if (asked) return { content: asText(asked), structuredContent: asked }
  const fields = errorFields(error)
  const text = error instanceof ToolRefusal ? `${error.message} ${error.hint}\n${JSON.stringify({ code: error.code })}` : String((error as Error)?.message ?? error)
  return { content: [{ type: 'text', text: `Error: ${text}` }], structuredContent: { error: fields }, isError: true }
}
