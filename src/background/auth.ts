import { API_URL } from "~src/lib/config"
import { ExtensionError, type ErrorCode } from "~src/lib/messages"

// Access token lives in session storage: kept in memory, gone when the
// browser closes and not readable by content scripts. The refresh token must
// survive restarts, so it goes to local storage. Only this worker reads them.
const ACCESS_KEY = "access_token"
const REFRESH_KEY = "refresh_token"
const LOGIN_ERROR_KEY = "login_error"

type TokenPair = { access_jwt_token: string; refresh_jwt_token: string }

async function saveTokens(pair: TokenPair) {
  await chrome.storage.session.set({ [ACCESS_KEY]: pair.access_jwt_token })
  await chrome.storage.local.set({ [REFRESH_KEY]: pair.refresh_jwt_token })
}

async function clearTokens() {
  await chrome.storage.session.remove(ACCESS_KEY)
  await chrome.storage.local.remove(REFRESH_KEY)
}

export async function getAccessToken(): Promise<string | undefined> {
  return (await chrome.storage.session.get(ACCESS_KEY))[ACCESS_KEY] as string | undefined
}

async function getRefreshToken(): Promise<string | undefined> {
  return (await chrome.storage.local.get(REFRESH_KEY))[REFRESH_KEY] as string | undefined
}

export async function authStatus() {
  const signedIn = Boolean(await getRefreshToken())
  if (signedIn) return { signedIn }

  const stored = await chrome.storage.session.get(LOGIN_ERROR_KEY)
  const loginError = stored[LOGIN_ERROR_KEY] as ErrorCode | undefined
  return { signedIn, loginError }
}

let signingIn: Promise<void> | null = null

export function login(): Promise<void> {
  signingIn ??= (async () => {
    await chrome.storage.session.remove(LOGIN_ERROR_KEY)
    try {
      await signIn()
    } catch (e) {
      // The toolbar popup closes when Chrome opens the sign-in window.
      await chrome.storage.session.set({ [LOGIN_ERROR_KEY]: e instanceof ExtensionError ? e.code : "unknown" })
      throw e
    }
  })().finally(() => {
    signingIn = null
  })
  return signingIn
}

/** Signs in on the website, then exchanges the one-time callback code for tokens. */
async function signIn(): Promise<void> {
  const state = crypto.randomUUID()
  const url = `${API_URL}/auth/extension/start?${new URLSearchParams({ state, account_only: "1" })}`

  let redirect: string | undefined
  try {
    redirect = await chrome.identity.launchWebAuthFlow({ url, interactive: true })
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    console.warn("Airletter sign-in failed:", message)
    // Chrome says "The user did not approve access." when the window is
    // closed; anything else (e.g. "Authorization page could not be loaded."
    // on an HTTP error) means the site or API is unreachable or misconfigured
    const closed = /did not approve|closed/i.test(message)
    throw new ExtensionError(closed ? "access_denied" : "signin_failed", message)
  }
  if (!redirect) throw new ExtensionError("signin_failed", "No redirect from sign-in")

  const params = new URL(redirect).searchParams
  if (params.get("state") !== state) throw new ExtensionError("invalid_state", "State mismatch")

  const error = params.get("error")
  if (error) {
    const known: ErrorCode[] = [
      "missing_scopes", "access_denied", "invalid_state", "not_gmail", "google_account_mismatch", "google_account_taken"
    ]
    const code: ErrorCode = known.includes(error as ErrorCode) ? (error as ErrorCode) : "signin_failed"
    throw new ExtensionError(code, error)
  }

  const code = params.get("code")
  if (!code) throw new ExtensionError("signin_failed", "No login code in callback")
  const res = await fetch(`${API_URL}/auth/exchange`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code })
  })
  if (!res.ok) {
    throw new ExtensionError(res.status === 401 ? "invalid_state" : "signin_failed", `Code exchange failed: ${res.status}`)
  }
  const pair: TokenPair = await res.json()
  if (!pair.access_jwt_token || !pair.refresh_jwt_token) {
    throw new ExtensionError("signin_failed", "Login code exchange did not return both tokens")
  }

  await saveTokens(pair)
}

export async function logout(): Promise<void> {
  const refresh = await getRefreshToken()
  await clearTokens()
  await chrome.storage.session.remove(LOGIN_ERROR_KEY)
  if (refresh) {
    // best effort: revoke the refresh token on the server
    await fetch(`${API_URL}/auth/logout`, {
      method: "POST",
      headers: { Authorization: `Bearer ${refresh}` }
    }).catch(() => {})
  }
}

let refreshing: Promise<string | undefined> | null = null

/**
 * Gets a new access token. Concurrent callers share one request: the backend
 * rotates refresh tokens, so two parallel refreshes would sign the user out.
 */
export function refreshAccessToken(): Promise<string | undefined> {
  refreshing ??= (async () => {
    const refresh = await getRefreshToken()
    if (!refresh) return undefined

    const res = await fetch(`${API_URL}/auth/refresh`, {
      method: "POST",
      headers: { Authorization: `Bearer ${refresh}` }
    })
    if (res.status === 401) {
      await clearTokens()
      return undefined
    }
    if (!res.ok) throw new ExtensionError("network", `Refresh failed: ${res.status}`)

    const pair: TokenPair = await res.json()
    await saveTokens(pair)
    return pair.access_jwt_token
  })().finally(() => {
    refreshing = null
  })

  return refreshing
}
