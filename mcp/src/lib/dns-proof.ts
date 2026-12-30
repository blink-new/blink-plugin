import { ApiError, appRequest } from './api.js'

/** Adds a domain. The refusal that asks for proof becomes an answer with the record to set. */
export async function addWithProof(path: string, body: object, domain: string, tool: string): Promise<unknown> {
  try {
    return await appRequest(path, { body })
  } catch (error) {
    const record = error instanceof ApiError && error.body?.requires_ownership_verification === true ? error.body.verification_record : undefined
    if (!record) throw error
    return { added: false, dns_record: record, next: `Add this record at the DNS provider of ${domain}, then call ${tool} again. DNS can take a few minutes.` }
  }
}
