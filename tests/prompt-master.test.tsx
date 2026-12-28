import { expect, test } from 'claude-code/testing'

const BAND = {
  plugin: 'prompt-master',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 20 }, view: {},
  },
} as const

const ROUGH = 'make me a todo app in react pls with dark mode'
const BETTER = 'Build a React to-do app with a dark mode toggle.'

function engine(on: any, box: { text: string }, sent: string[], reply: () => any = () => ({ isAnswered: true, text: BETTER, usage: {} })) {
  on('prompt.read', () => ({ value: { text: box.text, cursor: box.text.length } }))
  on('prompt.fill', (_: any, e: any) => { box.text = e.text; return { isFilled: true, text: box.text, cursor: 0 } })
  on('model.complete', () => ({ value: reply() }))
  on('prompt.submit', (_: any, e: any) => { sent.push(e.text); return { text: e.text } })
}

test('terminal: the rewrite is held for review, edited, then sent on confirm', async ($, on) => {
  const box = { text: ROUGH }
  const sent: string[] = []
  engine(on, box, sent)
  for (const surface of ['terminal', 'desktop'] as const) {
    box.text = ROUGH
    sent.length = 0
    const ui = await $.ui.mount({ ...BAND, surface } as any)
    await ui.press({ key: 'prompt-master' })
    expect(sent).toEqual([]) // nothing sent yet
    expect(box.text).toBe(ROUGH) // the box is untouched while reviewing
    await ui.input({ key: 'pm-edit', text: BETTER + ' Use TypeScript.', kind: 'change' })
    await ui.press({ key: 'pm-send' })
    expect(sent.at(-1)).toBe(BETTER + ' Use TypeScript.')
    expect(box.text).toBe('') // the box is cleared once sent
    await ui.unmount()
  }
})

test('terminal: cancel sends nothing and keeps the original in the box', async ($, on) => {
  const box = { text: ROUGH }
  const sent: string[] = []
  engine(on, box, sent)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' } as any)
  await ui.press({ key: 'prompt-master' })
  await ui.press({ key: 'pm-cancel' })
  expect(sent).toEqual([])
  expect(box.text).toBe(ROUGH)
  expect(await ui.find({ key: 'prompt-master' } as any)).toBeTruthy()
  await ui.unmount()
})

test('a failed rewrite sends nothing and offers Try again or Send original', async ($, on) => {
  const box = { text: ROUGH }
  const sent: string[] = []
  engine(on, box, sent, () => ({ isAnswered: false, reason: 'empty-reply' }))
  const ui = await $.ui.mount({ ...BAND, surface: 'mobile' } as any)
  await ui.press({ key: 'prompt-master' })
  expect(sent).toEqual([])
  expect(await ui.find({ key: 'pm-retry' } as any)).toBeTruthy()
  await ui.press({ key: 'pm-send-original' })
  expect(sent).toEqual([ROUGH])
  await ui.unmount()
})

test('app: an unreadable box arms the button, the next send is held, and confirm sends the rewrite', async ($, on) => {
  const box = { text: '' }
  const sent: string[] = []
  engine(on, box, sent)
  const ui = await $.ui.mount({ ...BAND, surface: 'mobile' } as any)
  await ui.press({ key: 'prompt-master' })
  expect(sent).toEqual([])
  const r = await $.prompt.submit({ text: ROUGH, origin: { kind: 'bridge' } } as any)
  expect(r).toEqual({ drop: 'Prompt Master is holding this for your review. Nothing was sent.' })
  expect(sent).toEqual([])
  await ui.press({ key: 'pm-send' })
  expect(sent).toEqual([BETTER])
  await ui.unmount()
})
