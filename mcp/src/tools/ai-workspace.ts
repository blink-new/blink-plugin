import { z } from 'zod'
import { ToolRefusal } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { secretOf } from '../lib/local-file.js'
import { at } from '../shared/api-path.js'
import { everyoneInput, gateway, given, withQuery } from './ai-gateway.js'

// What an owner or admin sets for every AI call of the workspace: rules, labels, exports, apps. Changing any of it takes a key
// with the `admin` permission; without it Blink answers with the link for a person, which index.ts hands on.

const FOR_ADMINS = 'For an owner or admin whose key has the admin permission; without it the answer is a link for the user.'
const missing = (what: string, next: string) => new ToolRefusal('MISSING_INPUT', `${what} is missing.`, next)

// ── Rules ────────────────────────────────────────────────────────────────────

const rulesInput = z.strictObject({
  allowedModels: z.array(z.string()).optional().describe('Only these: ids, "openai/*" or "type:image". [] allows all'),
  blockedModels: z.array(z.string()).optional(),
  allowedProviders: z.array(z.string()).optional().describe('Only these. [] allows all'),
  blockedProviders: z.array(z.string()).optional(),
  zeroDataRetention: z.boolean().optional().describe('Only providers that keep no data'),
  noTraining: z.boolean().optional().describe('Only providers that don’t train on what is sent'),
  monthlyBudgetUsd: z.number().positive().nullable().optional().describe('Dollars a month for AI calls with any key of the workspace, all together. null: no budget. It does not stop the AI that an app\'s users use (blink_security_set, dailyAiCredits), nor phone calls, email or web data'),
  alertShares: z.array(z.number()).optional().describe('Email the owner at these percentages of the budget: [50, 80, 100]'),
  keepPrompts: z.boolean().optional().describe('Keep prompts and answers for 30 days, for owners and admins to read. false makes those kept until now unreadable, for good'),
  keepTags: z.boolean().optional(),
  ...confirmInput,
})
async function setRules(input: z.infer<typeof rulesInput>) {
  const body = given({
    allowed_models: input.allowedModels, blocked_models: input.blockedModels, allowed_providers: input.allowedProviders, blocked_providers: input.blockedProviders, zdr_only: input.zeroDataRetention,
    no_training_only: input.noTraining, monthly_budget_usd: input.monthlyBudgetUsd, alert_shares: input.alertShares, keep_content: input.keepPrompts, keep_tags: input.keepTags,
  })
  if (!Object.keys(body).length) throw missing('The rule to change', 'Pass at least one. What you leave out stays as it is.')
  if (body.keep_content === false) confirmed('This makes every prompt and answer kept until now unreadable, for good.', input)
  return gateway('/rules', { method: 'PATCH', body })
}

// ── Labels ───────────────────────────────────────────────────────────────────

const labelsInput = z.strictObject({
  action: z.enum(['get', 'set', 'delete']).optional().describe('Default get'),
  questions: z.array(z.strictObject({ name: z.string(), about: z.string().optional().describe('Help for the model that answers'), answers: z.array(z.string()).min(2) })).optional().describe('For set: all the questions, such as [{ "name": "Department", "answers": ["Sales", "Support"] }]'),
  share: z.number().positive().max(1).optional().describe('How many of the calls: 0.1 is 10%'),
  model: z.string().nullable().optional().describe('Which model answers. null: the usual one'),
  enabled: z.boolean().optional(),
  ...confirmInput,
})
async function labels(input: z.infer<typeof labelsInput>) {
  if (!input.action || input.action === 'get') return gateway('/labels')
  if (input.action === 'delete') {
    confirmed('This deletes the questions. Labels calls already have stay in their history.', input)
    return gateway('/labels', { method: 'DELETE' })
  }
  const body = given({ questions: input.questions, share: input.share, model: input.model, enabled: input.enabled })
  if (!Object.keys(body).length) throw missing('What to change', 'Pass questions, share, model or enabled.')
  const { data: now } = await gateway('/labels')
  return gateway('/labels', { method: 'PATCH', body: given({ ...body, version: now?.version }) })
}

// ── Exports ──────────────────────────────────────────────────────────────────

const exportsInput = z.strictObject({
  action: z.enum(['list', 'add', 'update', 'test', 'delete']).optional().describe('Default list. test sends one sample call'),
  id: z.string().optional().describe('For update, test and delete'),
  tool: z.enum(['langfuse', 'datadog', 'braintrust', 'posthog', 'axiom', 'grafana', 'honeycomb', 'otlp', 'webhook']).optional().describe('For add'),
  settings: z.record(z.string(), z.string()).optional().describe('langfuse public_key, base_url; datadog site, ml_app; braintrust project_id, base_url; posthog base_url; axiom dataset, base_url; grafana base_url, instance_id; honeycomb base_url; otlp endpoint; webhook url'),
  secretFile: z.string().optional().describe('Path of a file in the project with the tool’s key. Better than secret: it stays out of the conversation. Have the user keep it out of git and delete it afterwards'),
  secret: z.string().optional().describe('The tool’s key itself'),
  name: z.string().optional(), share: z.number().positive().max(1).optional().describe('How many of the calls: 0.1 is 10%'),
  keyIds: z.array(z.string()).optional().describe('Only calls of these API keys'), projectIds: z.array(z.string()).optional().describe('Only calls of these projects'),
  enabled: z.boolean().optional(),
  ...confirmInput,
})
async function exportsTool(input: z.infer<typeof exportsInput>) {
  if (!input.action || input.action === 'list') return gateway('/exports')
  const body = given({ settings: input.settings, secret: await secretOf(input.secret, input.secretFile), name: input.name, sample_rate: input.share, key_ids: input.keyIds, project_ids: input.projectIds, enabled: input.enabled })
  if (input.action === 'add') {
    if (!input.tool) throw missing('The tool', 'Pass tool, and the settings it takes.')
    const { data, signing_secret } = await gateway('/exports', { method: 'POST', body: { kind: input.tool, settings: {}, ...body } })
    return { data, ...(signing_secret && { signing_secret, next: 'The signing secret is shown this once: give it to the user to keep.' }) }
  }
  if (!input.id) throw missing('The id of the export', 'Pass id from the list.')
  if (input.action === 'test') return gateway('/exports/test', { method: 'POST', body: { id: input.id } })
  if (input.action === 'delete') {
    confirmed(`This deletes the export ${input.id} with its key. Calls that still wait for it are not sent.`, input)
    return gateway(at`/exports/${input.id}`, { method: 'DELETE' })
  }
  if (!Object.keys(body).length) throw missing('What to change', 'Pass a setting, secret, name, share, keyIds, projectIds or enabled.')
  return gateway(at`/exports/${input.id}`, { method: 'PATCH', body })
}

// ── Apps ─────────────────────────────────────────────────────────────────────

const appsInput = z.strictObject({
  action: z.enum(['list', 'limit', 'end']).optional().describe('Default list'),
  id: z.string().optional().describe('For limit and end'), limitUsd: z.number().positive().optional().describe('For limit: dollars a month'),
  ...everyoneInput, ...confirmInput,
})
async function apps(input: z.infer<typeof appsInput>) {
  if (!input.action || input.action === 'list') return gateway(withQuery('/apps', { everyone: input.everyone }))
  if (!input.id) throw missing('The id of the app', 'Pass id from the list.')
  if (input.action === 'limit') {
    if (!input.limitUsd) throw missing('The limit', 'Pass limitUsd, in dollars a month.')
    return gateway(at`/apps/${input.id}`, { method: 'PATCH', body: { limit_usd: input.limitUsd } })
  }
  confirmed(`This ends the access of the app ${input.id}. Its key stops working now, and it has to ask again to come back.`, input)
  return gateway(at`/apps/${input.id}`, { method: 'DELETE' })
}

export const aiWorkspaceTools = {
  blink_ai_rules: {
    description: 'What every AI call of the workspace is held to: allowed models and providers, the monthly budget, whether prompts are kept. Read it when a call is refused by a rule. everyone adds what the whole workspace spent this month.',
    inputSchema: z.strictObject(everyoneInput),
    execute: async ({ everyone }: { everyone?: boolean }) => gateway(withQuery('/rules', { everyone })),
  },
  blink_ai_rules_set: { description: `Change those rules, for everybody and at once. What you leave out stays. ${FOR_ADMINS}`, inputSchema: rulesInput, execute: setRules },
  blink_ai_labels: { description: `Questions a model answers about the workspace’s AI calls, to split spending by (blink_ai_spend with label:<name>). They cost AI credits. Changes: ${FOR_ADMINS}`, inputSchema: labelsInput, execute: labels },
  blink_ai_exports: { description: `Send each AI call’s model, tokens, cost and timing to the user’s own tool, never a prompt or an answer. ${FOR_ADMINS}`, inputSchema: exportsInput, execute: exportsTool },
  blink_ai_apps: { description: `Apps that may run AI at the user’s cost: what they spent, their monthly limit, ending their access. Letting one in is always a person’s step. Changes: ${FOR_ADMINS}`, inputSchema: appsInput, execute: apps },
}
