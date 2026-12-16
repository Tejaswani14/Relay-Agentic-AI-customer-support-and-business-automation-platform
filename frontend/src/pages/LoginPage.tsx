import { useState, type FormEvent } from "react";
import { ShieldCheck } from "lucide-react";
import { Navigate, useNavigate } from "react-router-dom";
import {
  Button,
  Card,
  CardBody,
  ErrorState,
  Notice,
  PasswordInput,
  StatusBadge,
  TextInput,
} from "../components/ui";
import { HttpApiError } from "../services/httpClient";
import { useSupportApp } from "../services/ServiceContext";

const DEV_DEMO_ACCOUNTS = import.meta.env.DEV
  ? [
      {
        label: "Shopper A (C001 · ORD-1042)",
        email: "shopper0001@example.com",
        password: "ShopNestDemo!2026",
      },
      {
        label: "Shopper B (C002 · ORD-2048)",
        email: "shopper0002@example.com",
        password: "ShopNestDemo!2026",
      },
      {
        label: "Support Staff (S001 · All queues)",
        email: "staff001@example.com",
        password: "ShopNestDemo!2026",
      },
      {
        label: "Knowledge Admin (A001)",
        email: "admin@example.com",
        password: "ShopNestDemo!2026",
      },
    ]
  : [];

export function LoginPage() {
  const { service, session, sessionReady, sessionError, signIn } = useSupportApp();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailError, setEmailError] = useState<string | undefined>(undefined);
  const [passwordError, setPasswordError] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string | undefined>(undefined);
  const [formErrorRequestId, setFormErrorRequestId] = useState<string | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);

  if (sessionReady && session) {
    const target =
      session.role === "admin"
        ? "/knowledge"
        : session.role === "staff"
          ? "/desk"
          : "/help";
    return <Navigate to={target} replace />;
  }

  const validate = (): boolean => {
    let ok = true;
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setEmailError("Please enter a valid email address.");
      ok = false;
    } else {
      setEmailError(undefined);
    }
    if (!password) {
      setPasswordError("Please enter your password.");
      ok = false;
    } else {
      setPasswordError(undefined);
    }
    return ok;
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setFormError(undefined);
    setFormErrorRequestId(undefined);
    if (!validate()) return;

    setSubmitting(true);
    try {
      const user = await signIn(email.trim(), password);
      const target =
        user.role === "admin"
          ? "/knowledge"
          : user.role === "staff"
            ? "/desk"
            : "/help";
      navigate(target, { replace: true });
    } catch (err) {
      if (err instanceof HttpApiError) {
        setFormError(err.message);
        setFormErrorRequestId(err.requestId);
      } else {
        setFormError(
          err instanceof Error ? err.message : "Unable to sign in. Please try again."
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--canvas)] px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-[14px] bg-[var(--action)] text-white shadow-[var(--shadow-panel)]">
            <ShieldCheck size={24} aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-[28px] leading-[36px] font-semibold tracking-tight text-[var(--ink)]">
            ShopNest Support
          </h1>
          <p className="mt-1 text-[15px] leading-[22px] text-[var(--muted)]">
            Sign in with your ShopNest account to track orders, view policy guidance, or reach support.
          </p>
          {import.meta.env.DEV && (
            <div className="mt-3">
              <StatusBadge tone={service.isPrototypeMode ? "waiting" : "brand"}>
                {service.isPrototypeMode ? "Mock prototype mode" : "Live API mode"}
              </StatusBadge>
            </div>
          )}
        </div>

        <Card>
          <CardBody className="p-6">
            <form onSubmit={(e) => void handleSubmit(e)} noValidate className="flex flex-col gap-4">
              {sessionError && !formError && (
                <Notice tone="waiting" title="Backend session check unavailable">
                  {sessionError} Make sure the local FastAPI server is running, then sign in again.
                </Notice>
              )}

              {formError && (
                <ErrorState
                  title="Sign-in unsuccessful"
                  message={
                    formErrorRequestId
                      ? `${formError} (Reference: ${formErrorRequestId})`
                      : formError
                  }
                />
              )}

              <TextInput
                label="Email address"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (emailError) setEmailError(undefined);
                }}
                error={emailError}
                placeholder="name@example.com"
                required
              />

              <PasswordInput
                label="Password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (passwordError) setPasswordError(undefined);
                }}
                error={passwordError}
                placeholder="Enter your password"
                required
              />

              <Button
                type="submit"
                variant="primary"
                fullWidth
                loading={submitting}
                loadingLabel="Signing in…"
              >
                Sign in
              </Button>
            </form>

            {import.meta.env.DEV && !service.isPrototypeMode && (
              <div className="mt-6 border-t border-[var(--line)] pt-5">
                <Notice tone="info" title="Local development credentials">
                  Sign in using an account seeded in SQLite. Locally generated demo credentials
                  are stored outside Git in{" "}
                  <code className="font-mono text-[12px]">var/.local_seed_credentials.json</code>.
                </Notice>
              </div>
            )}

            {import.meta.env.DEV && service.isPrototypeMode && DEV_DEMO_ACCOUNTS.length > 0 && (
              <div className="mt-6 border-t border-[var(--line)] pt-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[13px] leading-[18px] font-semibold text-[var(--ink)]">
                    Development demo accounts
                  </p>
                  <StatusBadge tone="waiting">Prototype</StatusBadge>
                </div>
                <p className="mt-1 text-[13px] leading-[18px] text-[var(--muted)]">
                  Select an account below to pre-fill sign-in details for local testing.
                </p>
                <div className="mt-3 flex flex-col gap-2">
                  {DEV_DEMO_ACCOUNTS.map((account) => (
                    <button
                      key={account.email}
                      type="button"
                      onClick={() => {
                        setEmail(account.email);
                        setPassword(account.password);
                        setEmailError(undefined);
                        setPasswordError(undefined);
                        setFormError(undefined);
                      }}
                      className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] px-3 py-2 text-left text-[13px] leading-[18px] hover:border-[var(--action)] hover:bg-[var(--tint)]/40"
                    >
                      <span className="font-semibold text-[var(--ink)]">{account.label}</span>
                      <span className="font-mono text-[12px] text-[var(--muted)]">
                        {account.email}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
