import { useEffect, useRef, useState } from "react";

interface TurnstileAPI {
  render(el: HTMLElement, opts: Record<string, unknown>): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileAPI;
  }
}

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let scriptPromise: Promise<TurnstileAPI> | null = null;

function loadTurnstile(): Promise<TurnstileAPI> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<TurnstileAPI>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_SRC}"]`);
    const script = existing ?? document.createElement("script");
    const done = () => {
      if (window.turnstile) resolve(window.turnstile);
      else { scriptPromise = null; reject(new Error("Turnstile failed to initialize.")); }
    };
    const fail = () => { scriptPromise = null; reject(new Error("Turnstile script failed to load.")); };
    script.addEventListener("load", done, { once: true });
    script.addEventListener("error", fail, { once: true });
    if (!existing) {
      script.src = SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
  });
  return scriptPromise;
}

/**
 * Cloudflare Turnstile verification widget.
 * Renders nothing when `siteKey` is unset (e.g. local demo mode or environments without Turnstile keys).
 */
export function TurnstileWidget({
  siteKey,
  action,
  resetKey = 0,
  onToken,
}: {
  siteKey: string | null;
  action?: string;
  resetKey?: number;
  onToken: (token: string | null) => void;
}) {
  const elRef = useRef<HTMLDivElement | null>(null);
  const widgetRef = useRef<string | null>(null);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;
  const [failed, setFailed] = useState(false);
  const [mountNonce, setMountNonce] = useState(0);
  const firstReset = useRef(true);

  useEffect(() => {
    if (!siteKey) return;
    let cancelled = false;
    let widgetId: string | null = null;
    setFailed(false);
    loadTurnstile()
      .then((api) => {
        if (cancelled || !elRef.current) return;
        elRef.current.innerHTML = "";
        widgetId = api.render(elRef.current, {
          sitekey: siteKey,
          action,
          theme: "light",
          callback: (token: string) => onTokenRef.current(token),
          "expired-callback": () => onTokenRef.current(null),
          "error-callback": () => {
            onTokenRef.current(null);
            setFailed(true);
          },
        });
        widgetRef.current = widgetId;
      })
      .catch(() => {
        if (!cancelled) {
          onTokenRef.current(null);
          setFailed(true);
        }
      });
    return () => {
      cancelled = true;
      onTokenRef.current(null);
      if (widgetId && window.turnstile) {
        try { window.turnstile.remove(widgetId); } catch { /* ignore */ }
      }
      if (widgetRef.current === widgetId) widgetRef.current = null;
    };
  }, [siteKey, action, mountNonce]);

  useEffect(() => {
    if (firstReset.current) { firstReset.current = false; return; }
    onTokenRef.current(null);
    if (widgetRef.current && window.turnstile) {
      try { window.turnstile.reset(widgetRef.current); } catch { setMountNonce((n) => n + 1); }
    }
  }, [resetKey]);

  if (!siteKey) return null;

  return (
    <div>
      <div ref={elRef} />
      {failed && (
        <p className="mt-1.5 text-[13px] text-coral">
          Human verification couldn&apos;t load.{" "}
          <button type="button" className="font-semibold underline" onClick={() => setMountNonce((n) => n + 1)}>
            Retry
          </button>
        </p>
      )}
    </div>
  );
}
