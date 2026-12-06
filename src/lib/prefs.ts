// Sender preferences remembered between compose windows (chrome.storage.local)

export const MIN_SEND_INTERVAL_SECONDS = 8
export const MAX_SEND_INTERVAL_SECONDS = 60

const PAUSE_KEY = "pref:pauseSeconds"

function validPause(seconds: number): boolean {
  return (
    Number.isInteger(seconds) &&
    seconds >= MIN_SEND_INTERVAL_SECONDS &&
    seconds <= MAX_SEND_INTERVAL_SECONDS
  )
}

export async function loadPause(): Promise<number> {
  const stored = (await chrome.storage.local.get(PAUSE_KEY))[PAUSE_KEY]
  return typeof stored === "number" && validPause(stored)
    ? stored
    : MIN_SEND_INTERVAL_SECONDS
}

export async function savePause(seconds: number) {
  if (validPause(seconds))
    await chrome.storage.local.set({ [PAUSE_KEY]: seconds })
}
