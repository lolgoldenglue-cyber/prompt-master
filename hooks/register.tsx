import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Pending, Status } from '../types'

const status = atom({ plugin: 'prompt-master', key: 'status' } as const, 'idle' as Status)
const message = atom({ plugin: 'prompt-master', key: 'message' } as const, '')
const pending = atom({ plugin: 'prompt-master', key: 'pending' } as const, null as Pending | null)

const SYSTEM = `You are Prompt Master, an expert prompt engineer. The user gives you a rough draft of a prompt they are about to send to an AI assistant. Rewrite it into a clearer, more effective prompt.

Rules:
- Keep the user's intent, facts, names, code, paths and constraints exactly. Never invent requirements, data or context they did not give.
- Make the goal explicit up front, then add useful structure: context, the specific task, constraints, and the desired output format, only where the draft implies them.
- Fix spelling and grammar, remove ambiguity and filler, and break compound asks into clear numbered steps when helpful.
- Keep it proportionate: a one-line ask becomes a sharp few lines, not an essay.
- Write in the user's voice (first person, addressed to the assistant), in the draft's language.
- Output ONLY the rewritten prompt. No preamble, no quotes, no commentary.`

/** Set when the mod itself sends a reviewed prompt, so the submit hook lets it through. */
let sending = false

async function rewrite($: EngineInterface, text: string): Promise<{ ok: true; text: string } | { ok: false; why: string }> {
  const r = await $.model.complete({
    model: 'sonnet',
    system: SYSTEM,
    prompt: `Rough draft:\n<draft>\n${text}\n</draft>\n\nRewrite it now.`,
    maxTokens: 2048,
    effort: 'low',
  })
  if (!r.isAnswered) return { ok: false, why: r.reason === 'api-error' ? `API error ${r.status ?? ''}`.trim() : r.reason }
  const out = r.text.trim().replace(/^<draft>\s*|\s*<\/draft>$/g, '')
  return out ? { ok: true, text: out } : { ok: false, why: 'empty reply' }
}

async function setRow($: EngineInterface, s: Status, msg: string): Promise<void> {
  await update($, status, () => s)
  await update($, message, () => msg)
}

/** Rewrites `text` and holds it for review. Never sends anything. */
async function holdForReview($: EngineInterface, text: string, fromBox: boolean): Promise<void> {
  await setRow($, 'working', 'Rewriting…')
  const r = await rewrite($, text)
  const p: Pending = { original: text, improved: r.ok ? r.text : null, edited: r.ok ? r.text : text, fromBox }
  await update($, pending, () => p)
  if (r.ok) await setRow($, 'review', 'Review the improved prompt. Nothing is sent until you choose.')
  else await setRow($, 'error', `Couldn't rewrite (${r.why}). Nothing was sent.`)
}

async function press($: EngineInterface): Promise<void> {
  const now = await read($, status)
  if (now === 'working' || now === 'review') return
  if (now === 'armed') return setRow($, 'idle', '')
  const { text } = await $.prompt.read()
  if (text.trim()) return holdForReview($, text, true)
  // The Claude app draws its own prompt box, which a mod can't read: arm instead,
  // and catch the next prompt sent before it reaches Claude.
  await setRow($, 'armed', 'Armed: send your rough prompt. It will be held here for review, not sent.')
}

async function send($: EngineInterface, text: string): Promise<void> {
  const p = await read($, pending)
  if (!text.trim()) return setRow($, 'review', 'The prompt is empty: type something or cancel.')
  if (p?.fromBox) await $.prompt.fill({ text: '', mode: 'replace' })
  await update($, pending, () => null)
  await setRow($, 'idle', '')
  sending = true
  try {
    await $.prompt.submit({ text })
  } finally {
    sending = false
  }
}

async function cancel($: EngineInterface): Promise<void> {
  const p = await read($, pending)
  await update($, pending, () => null)
  if (!p || p.fromBox) return setRow($, 'idle', '') // the box still holds the original
  const filled = await $.prompt.fill({ text: p.original, mode: 'replace' })
  await setRow($, 'idle', filled.isFilled ? 'Cancelled: your original is back in the prompt box.' : `Cancelled, nothing sent. Your original: ${p.original}`)
}

async function retry($: EngineInterface): Promise<void> {
  const p = await read($, pending)
  if (p) await holdForReview($, p.original, p.fromBox)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // A prompt held when the session ended is still there to review; a rewrite in flight is not.
    if ((await read($, status)) === 'working') await setRow($, (await read($, pending)) ? 'review' : 'idle', '')
    await $.command.register({
      name: 'prompt-master',
      description: 'Rewrite a rough prompt and hold it for your review before it is sent',
    })
    return next(e)
  })

  // /prompt-master <rough text> rewrites the text and holds it for review.
  // /prompt-master on its own rewrites the prompt box (terminal) or arms the next send (app).
  on('command.run', { command: 'prompt-master' }, async ($, e) => {
    const given = e.args.trim()
    if (given) {
      await holdForReview($, given, false)
      return { text: 'Rewritten and held for review in the Prompt Master row above the prompt box.' }
    }
    await press($)
    return { text: (await read($, message)) || 'Prompt Master is ready.' }
  })

  on('prompt.submit', async ($, e, next) => {
    // A reviewed prompt the mod sends on the person's word: pass it to Claude as theirs.
    if (sending && e.origin.kind === 'plugin' && e.origin.name === 'prompt-master') {
      const r = await next(e)
      return r.drop === undefined ? { text: r.text, context: r.context } : r
    }
    const fromPerson = e.origin.kind === 'composer' || e.origin.kind === 'bridge'
    const text = e.text.trim()
    if ((await read($, status)) === 'armed' && fromPerson && text && !text.startsWith('/')) {
      await holdForReview($, e.text, false)
      return { drop: 'Prompt Master is holding this for your review. Nothing was sent.' }
    }
    if (fromPerson && (await read($, status)) === 'error' && !(await read($, pending))) await setRow($, 'idle', '')
    return next(e)
  }).catch(($, e, next) => next(e)) // if the mod itself fails, never swallow the person's prompt

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const { Box, Button, Input, Text } = $.ui.resolve(e)
    const s = await read($, status)
    const msg = await read($, message)
    const p = await read($, pending)

    if (p && (s === 'review' || s === 'error')) {
      return (
        <Box flexDirection="column" gap={1}>
          <Text bold>✨ Prompt Master: review before sending</Text>
          {msg ? <Text dimColor>{msg}</Text> : null}
          <Text dimColor>Your original: {p.original}</Text>
          {p.improved !== null ? (
            <Input
              key="pm-edit"
              label="Improved"
              value={p.edited}
              rows={6}
              submitLabel="send"
              onInput={v => update($, pending, q => (q ? { ...q, edited: v } : q))}
              onSubmit={v => send($, v)}
            />
          ) : null}
          <Box flexDirection="row" gap={1} flexWrap="wrap" justifyContent="flex-end">
            <Button key="pm-cancel" label="Cancel" dimColor onPress={() => cancel($)} />
            <Button key="pm-send-original" label="Send original" onPress={() => send($, p.original)} />
            {p.improved !== null ? (
              <Button key="pm-send" label="Send improved" variant="primary" onPress={async () => send($, (await read($, pending))?.edited ?? '')} />
            ) : (
              <Button key="pm-retry" label="Try again" variant="primary" onPress={() => retry($)} />
            )}
          </Box>
        </Box>
      )
    }

    const label = s === 'working' ? '✨ Rewriting…' : s === 'armed' ? '✨ Armed (tap to cancel)' : '✨ Prompt Master'
    return (
      <Box flexDirection="row" gap={1} alignItems="center">
        {msg ? <Text dimColor>{msg}</Text> : null}
        <Box flexGrow={1} />
        <Button key="prompt-master" label={label} variant="primary" onPress={() => press($)} />
      </Box>
    )
  })
}
