import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '@/contexts/auth-context';
import { api } from '@/lib/api';
import { MALI_MARK_URL } from '@/components/mali-logo';
import { LoginForm } from '@/components/login-form';
import { FullPageLoading } from '@/components/feedback';

export function LoginPage() {
  const { user, loading } = useAuth();
  const [redirecting, setRedirecting] = useState(false);
  const [devUsers, setDevUsers] = useState<{ email: string; name: string }[]>([]);

  useEffect(() => {
    api.devLoginUsers().then(setDevUsers).catch(() => setDevUsers([]));
  }, []);

  if (loading) {
    return <FullPageLoading />;
  }

  if (user) {
    return <Navigate to="/" replace />;
  }

  function handleGoogleLogin() {
    if (redirecting) return;
    setRedirecting(true);
    window.setTimeout(() => {
      window.location.href = api.googleLoginUrl();
    }, 600);
  }

  return (
    <div className="login-shell relative flex h-svh max-h-svh flex-col items-center justify-center gap-6 overflow-hidden p-6 md:p-10">
      {redirecting && (
        <div
          className="login-progress-track"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Conectando con Google"
        >
          <div className="login-progress-fill" />
        </div>
      )}

      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
        <div className="login-ambient login-ambient-emerald" />
        <div className="login-ambient login-ambient-violet" />
        <div className="login-ambient login-ambient-blue" />
        <div className="login-grid-overlay" />
      </div>

      <div className="login-stage relative flex w-full max-w-sm flex-col gap-6">
        <Link
          to="/"
          className="login-fade-up login-stagger-1 flex items-center gap-3 self-center font-medium"
        >
          <img
            src={MALI_MARK_URL}
            alt=""
            className="login-logo-glow h-20 w-20 object-contain"
          />
          <div className="text-left leading-tight">
            <span className="block text-sm font-semibold tracking-wide">MALI ONE</span>
            <span className="block text-xs text-muted-foreground">
              Operaciones internas
            </span>
          </div>
        </Link>

        <div className="login-card-enter login-stagger-2">
          <LoginForm onGoogleLogin={handleGoogleLogin} redirecting={redirecting} />
        </div>

        {devUsers.length > 0 && (
          <form
            action="/api/auth/dev-login"
            method="get"
            className="flex items-center gap-2 rounded-lg border border-dashed bg-background/80 p-3 text-xs"
          >
            <label htmlFor="dev-login-email" className="shrink-0 font-medium">Local</label>
            <select
              id="dev-login-email"
              name="email"
              className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2"
            >
              {devUsers.map((u) => (
                <option key={u.email} value={u.email}>{u.email}</option>
              ))}
            </select>
            <button type="submit" className="h-8 shrink-0 rounded-md border px-3 font-medium hover:bg-muted">
              Entrar sin Google
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
