export type Status = 'idle' | 'armed' | 'working' | 'review' | 'error'

/** A prompt held back for review: nothing is sent until the person confirms. */
export type Pending = {
  original: string
  /** The rewrite, or null when the rewrite failed. */
  improved: string | null
  /** What the review field holds now (the rewrite, plus the person's edits). */
  edited: string
  /** True when the draft came from the prompt box (terminal), false when it was a held-back send (app). */
  fromBox: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'prompt-master': { status: Status; message: string; pending: Pending | null }
  }
}
