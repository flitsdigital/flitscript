import { ArrowLeft, Zap } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { supabase } from "../data/db";
import { Button, Input } from "../ui/kit";

export const Logo = ({ size = 40 }: { size?: number }) => (
  <span aria-hidden className="flex items-center justify-center bg-paper text-ground" style={{ width: size, height: size, borderRadius: size * 0.28 }}>
    <Zap size={size * 0.52} fill="currentColor" strokeWidth={1} />
  </span>
);

export const Card = ({ children }: { children: ReactNode }) => (
  <main className="scroll flex min-h-full items-center justify-center p-6">
    <div className="enter flex w-full max-w-[380px] flex-col gap-7 py-10">{children}</div>
  </main>
);

const { VITE_TERMS_URL: TERMS, VITE_PRIVACY_URL: PRIVACY } = import.meta.env;
const Outside = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className="text-soft underline decoration-line2 underline-offset-3 hover:text-ink">
    {children}
  </a>
);

function explain(error: { code?: string; status?: number; message: string }): string {
  if (error.code === "otp_expired") return "Deze code klopt niet of is verlopen.";
  if (error.status === 429 || error.code === "over_email_send_rate_limit") return "Je hebt net een code aangevraagd. Wacht een minuut en probeer het opnieuw.";
  if (error.code === "validation_failed" || error.code === "email_address_invalid") return "Dit e-mailadres klopt niet.";
  if (error.code === "signup_disabled") return "Nieuwe accounts zijn nu uitgeschakeld.";
  if (/fetch/i.test(error.message)) return "Geen verbinding. Controleer je internet.";
  return "Inloggen lukt nu niet. Probeer het zo opnieuw.";
}

export function Login() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function send(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim() });
    setBusy(false);
    if (error) return setError(explain(error));
    setSent(true);
    setWait(60);
    setCode("");
  }

  async function verify(token: string) {
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token, type: "email" });
    // On success the session listener takes over and this screen disappears.
    if (error) {
      setBusy(false);
      setError(explain(error));
      setCode("");
      requestAnimationFrame(() => codeRef.current?.focus());
    }
  }

  return (
    <Card>
      <div className="flex flex-col gap-5">
        <Logo />
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.02em]">{sent ? "Vul je code in" : "Inloggen bij Flitscript"}</h1>
          <p className="text-sm text-muted">
            {sent ? (
              <>
                We stuurden een code van 6 cijfers naar <span className="text-soft">{email.trim()}</span>.
              </>
            ) : (
              "Je krijgt een code per mail. Nog geen account? Dan maken we het meteen aan."
            )}
          </p>
        </div>
      </div>

      {sent ? (
        <div className="flex flex-col gap-4">
          <input
            ref={codeRef}
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            aria-label="Code van 6 cijfers"
            aria-invalid={!!error}
            placeholder="000000"
            maxLength={6}
            value={code}
            disabled={busy}
            onChange={(e) => {
              const next = e.target.value.replace(/\D/g, "").slice(0, 6);
              setCode(next);
              setError(null);
              if (next.length === 6) void verify(next);
            }}
            className="h-14 w-full rounded-xl border border-line2 bg-well pl-[0.5em] text-center text-2xl font-semibold tracking-[0.5em] transition-[border-color,box-shadow] duration-150 placeholder:text-press focus:border-accent focus:shadow-[0_0_0_3px_rgb(76_141_255/0.18)] focus:outline-none disabled:opacity-60 aria-invalid:border-bad"
          />
          {error && (
            <p role="alert" className="text-[13px] text-bad">
              {error}
            </p>
          )}
          <div className="flex justify-between">
            <Button
              variant="ghost"
              size="sm"
              className="-ml-3"
              onClick={() => {
                setSent(false);
                setError(null);
              }}
            >
              <ArrowLeft /> Ander adres
            </Button>
            <Button variant="ghost" size="sm" className="-mr-3" disabled={wait > 0 || busy} onClick={() => void send()}>
              {wait > 0 ? `Nieuwe code over ${wait} s` : "Stuur een nieuwe code"}
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => void send(e)} className="flex flex-col gap-3">
          <Input
            type="email"
            autoFocus
            required
            autoComplete="email"
            aria-label="E-mailadres"
            aria-invalid={!!error}
            placeholder="naam@bedrijf.nl"
            className="h-11 text-[15px]"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setError(null);
            }}
          />
          {error && (
            <p role="alert" className="text-[13px] text-bad">
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" size="lg" loading={busy} className="h-11">
            Stuur code
          </Button>
          {TERMS && PRIVACY && (
            <p className="text-center text-[13px] text-balance text-muted">
              Met een account ga je akkoord met de <Outside href={TERMS}>voorwaarden</Outside>. Lees ook de <Outside href={PRIVACY}>privacyverklaring</Outside>.
            </p>
          )}
        </form>
      )}
    </Card>
  );
}
