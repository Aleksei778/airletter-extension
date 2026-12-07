import React, { useCallback, useEffect, useState } from "react"

import { GMAIL_CONNECT_URL, siteLink } from "~src/lib/config"
import { t } from "~src/lib/i18n"
import { ExtensionError, send, type Account, type ErrorCode } from "~src/lib/messages"
import { ArrowIcon } from "~src/ui/icons"

type State = { kind: "loading" } | { kind: "signedOut" } | { kind: "error" } | { kind: "ready"; account: Account }

/** Sign-in state, plan and today's usage; used in the Gmail toolbar and the popup */
export function AccountCard() {
  const [state, setState] = useState<State>({ kind: "loading" })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ErrorCode>()

  const load = useCallback(async () => {
    try {
      const { signedIn, loginError } = await send({ type: "AUTH_STATUS" })
      if (!signedIn) {
        setError(loginError)
        setState({ kind: "signedOut" })
        return
      }
      setState({ kind: "ready", account: await send({ type: "ACCOUNT" }) })
      setError(undefined)
    } catch (e) {
      const code = e instanceof ExtensionError ? e.code : "unknown"
      setError(code === "unauthorized" ? undefined : code)
      setState({ kind: code === "unauthorized" ? "signedOut" : "error" })
    }
  }, [])

  useEffect(() => {
    load()
    window.addEventListener("focus", load)
    return () => window.removeEventListener("focus", load)
  }, [load])

  const run = (fn: () => Promise<unknown>) => async () => {
    setBusy(true)
    setError(undefined)
    try {
      await fn()
      await load()
    } catch (e) {
      setError(e instanceof ExtensionError ? e.code : "unknown")
    } finally {
      setBusy(false)
    }
  }

  if (state.kind === "loading") {
    return <span className="al-pulse" style={{ color: "#fff" }} />
  }

  const alert = error && (
    <p className="al-text" role="alert" style={{ marginTop: 12 }}>
      {t.errors[error]}
    </p>
  )

  if (state.kind === "error") {
    return (
      <div>
        {alert}
        <button className="al-btn" style={{ marginTop: 12 }} onClick={load}>
          {t.account.retry}
        </button>
      </div>
    )
  }

  if (state.kind === "signedOut") {
    return (
      <div>
        <p className="al-display">{t.account.signInTitle}</p>
        <p className="al-text" style={{ marginTop: 12 }}>
          {t.account.signInText}
        </p>
        {alert}
        <button className="al-btn" style={{ marginTop: 22 }} disabled={busy} onClick={run(() => send({ type: "LOGIN" }))}>
          {t.account.signIn} <ArrowIcon />
        </button>
      </div>
    )
  }

  const a = state.account
  const usage = a.dailyLimit ? Math.min(a.sentToday / a.dailyLimit, 1) : 0

  return (
    <div>
      <p className="al-title">{a.firstName || a.email}</p>
      <p className="al-small" style={{ marginTop: 4 }}>
        {a.email}
      </p>

      {!a.gmailConnected && (
        <a className="al-btn" style={{ marginTop: 16 }} href={GMAIL_CONNECT_URL} target="_blank" rel="noopener">
          {t.account.connectGmail} <ArrowIcon />
        </a>
      )}

      <hr className="al-divider" />

      <p className="al-small">{t.account.plan}</p>
      <p style={{ margin: "4px 0 0", fontSize: 15 }}>
        {a.plan ? t.account.plans[a.plan] : t.account.noPlan}
        {a.planEndsAt && (
          <span className="al-small">
            {" "}
            · {t.account.until} {new Date(a.planEndsAt).toLocaleDateString()}
          </span>
        )}
      </p>

      {a.plan && (
        <div style={{ marginTop: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between" }} className="al-small">
            <span>{t.account.today}</span>
            <span>
              {a.sentToday} {t.account.of} {a.dailyLimit}
            </span>
          </div>
          <div className="al-meter">
            <div style={{ width: `${usage * 100}%` }} />
          </div>
        </div>
      )}

      <div style={{ display: "flex", gap: 8, marginTop: 22 }}>
        <a className="al-btn" href={siteLink("/dashboard")} target="_blank" rel="noopener">
          {t.account.dashboard} <ArrowIcon />
        </a>
        {!a.plan && (
          <a className="al-btn al-btn-ghost" href={siteLink("/dashboard#upgrade")} target="_blank" rel="noopener">
            {t.account.pricing}
          </a>
        )}
      </div>
      <button className="al-link" style={{ marginTop: 16 }} disabled={busy} onClick={run(() => send({ type: "LOGOUT" }))}>
        {t.account.signOut}
      </button>
      {alert}
    </div>
  )
}
