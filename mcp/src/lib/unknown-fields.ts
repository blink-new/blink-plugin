import type { z } from 'zod'

interface Def { type: string; error?: (issue: { code?: string; keys?: string[] }) => string | undefined; shape?: Record<string, z.ZodType>; innerType?: z.ZodType; element?: z.ZodType; valueType?: z.ZodType; options?: z.ZodType[]; in?: z.ZodType; out?: z.ZodType }

/**
 * A field a tool doesn't have is refused, never dropped: a call with `restoreID` instead of `restoreId` used to do something
 * else and say "done". Every input is a `z.strictObject`, nested ones too (unknown-fields.test.ts), and this is what one says.
 * The words are on each schema: zod's settings for all of them reach only its own copy, and the SDK may check with another.
 */
export function refuseUnknownFields(schema: z.ZodType): void {
  const def = (schema as unknown as { _zod: { def: Def } })._zod.def
  if (def.type === 'object') {
    const known = Object.keys(def.shape ?? {})
    def.error = (issue) => {
      if (issue.code !== 'unrecognized_keys') return undefined
      const unknown = (issue.keys ?? []).join(' or ')
      // The SDK puts "at requests[0]" behind it, so the unknown field comes last.
      return known.length ? `Nothing was done. The fields are ${known.join(', ')}, and none is called ${unknown}` : `Nothing was done. It takes no fields, so none called ${unknown}`
    }
  }
  for (const one of [def.innerType, def.element, def.valueType, def.in, def.out, ...(def.options ?? []), ...Object.values(def.shape ?? {})]) if (one) refuseUnknownFields(one)
}
