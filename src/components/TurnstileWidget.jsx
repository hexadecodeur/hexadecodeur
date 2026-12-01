import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react"

const SCRIPT_SRC =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
const TURNSTILE_ACTION = "contact"

let scriptPromise = null

function loadTurnstileScript() {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Turnstile requires a browser"))
  }
  if (window.turnstile) {
    return Promise.resolve(window.turnstile)
  }
  if (scriptPromise) return scriptPromise

  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src^="${SCRIPT_SRC.split("?")[0]}"]`)
    if (existing) {
      existing.addEventListener("load", () => resolve(window.turnstile))
      existing.addEventListener("error", () =>
        reject(new Error("Turnstile script failed"))
      )
      if (window.turnstile) resolve(window.turnstile)
      return
    }

    const script = document.createElement("script")
    script.src = SCRIPT_SRC
    script.async = true
    script.defer = true
    script.onload = () => resolve(window.turnstile)
    script.onerror = () => {
      scriptPromise = null
      reject(new Error("Turnstile script failed"))
    }
    document.head.appendChild(script)
  })

  return scriptPromise
}

/**
 * Cloudflare Turnstile (Managed) — StrictMode-safe: single script load,
 * widget removed on unmount, reset exposed via ref.
 */
const TurnstileWidget = forwardRef(function TurnstileWidget(
  { siteKey, onToken, onExpire, onError, theme = "dark", action = TURNSTILE_ACTION },
  ref
) {
  const containerRef = useRef(null)
  const widgetIdRef = useRef(null)
  const cancelledRef = useRef(false)

  useImperativeHandle(ref, () => ({
    reset() {
      if (widgetIdRef.current != null && window.turnstile) {
        window.turnstile.reset(widgetIdRef.current)
      }
      onToken?.("")
    },
  }))

  useEffect(() => {
    cancelledRef.current = false
    if (!siteKey || !containerRef.current) return undefined

    let mounted = true

    loadTurnstileScript()
      .then((turnstile) => {
        if (!mounted || cancelledRef.current || !containerRef.current) return
        if (widgetIdRef.current != null) return

        widgetIdRef.current = turnstile.render(containerRef.current, {
          sitekey: siteKey,
          theme,
          action,
          callback: (token) => {
            if (!cancelledRef.current) onToken?.(token)
          },
          "expired-callback": () => {
            onToken?.("")
            onExpire?.()
          },
          "error-callback": () => {
            onToken?.("")
            onError?.()
          },
        })
      })
      .catch(() => {
        if (!cancelledRef.current) onError?.()
      })

    return () => {
      mounted = false
      cancelledRef.current = true
      if (widgetIdRef.current != null && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current)
        } catch {
          // ignore
        }
      }
      widgetIdRef.current = null
    }
    // Intentionally mount once per siteKey; callbacks are stable enough via latest refs pattern avoided for simplicity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteKey, theme, action])

  if (!siteKey) {
    return (
      <p className="contact-turnstile-missing" role="alert">
        Vérification anti-robot indisponible.
      </p>
    )
  }

  return <div className="contact-turnstile" ref={containerRef} />
})

export default TurnstileWidget
