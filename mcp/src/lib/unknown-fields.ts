import { z } from 'zod'

/**
 * A field a tool doesn't have is refused, never dropped: a call with `restoreID` instead of `restoreId` used to do something
 * else and say "done". Every input is a `z.strictObject`, nested ones too (unknown-fields.test.ts), and this is what one says.
 */
export function refuseUnknownFields(): void {
  z.config({
    customError: (issue) => {
      if (issue.code !== 'unrecognized_keys') return undefined
      const known = Object.keys((issue.inst as unknown as { shape?: object } | undefined)?.shape ?? {})
      const unknown = issue.keys.map((key) => `"${key}"`).join(' or ')
      // The SDK puts "at requests[0]" behind it, so the unknown field comes last.
      return known.length ? `Nothing was done. The fields are ${known.join(', ')}, and none is called ${unknown}` : `Nothing was done. It takes no fields, so none called ${unknown}`
    },
  })
}
