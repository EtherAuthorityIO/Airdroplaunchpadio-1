import { useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { useSignIn, useSignUp } from '@clerk/react';
import { useAuth } from '@/lib/app-auth';

type PanelKey = 'user' | 'project_desk' | 'admin';
type GoogleOAuthButtonProps = {
  panel: PanelKey;
  flow: 'sign-in' | 'sign-up';
};

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

export default function GoogleOAuthButton({ panel, flow }: GoogleOAuthButtonProps) {
  const signInState = useSignIn();
  const signUpState = useSignUp();
  const { refreshSession } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  const startGoogleOAuth = async () => {
    if (pending) return;
    setError('');
    setPending(true);
    const redirectCallbackUrl = `${window.location.origin}${basePath}/sign-in/sso-callback?panel=${panel}`;
    const redirectUrl = `${window.location.origin}${basePath}/auth/continue?panel=${panel}`;
    try {
      const logoutResponse = await fetch(`${basePath}/api/auth/logout`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!logoutResponse.ok) throw new Error('Could not clear the previous app session.');
      await refreshSession();

      if (flow === 'sign-in') {
        const result = await signInState.signIn.sso({
          strategy: 'oauth_google',
          redirectCallbackUrl,
          redirectUrl,
        });
        if (result.error) throw result.error;
      } else {
        const result = await signUpState.signUp.sso({
          strategy: 'oauth_google',
          redirectCallbackUrl,
          redirectUrl,
        });
        if (result.error) throw result.error;
      }
    } catch {
      setPending(false);
      setError('Google sign-in could not start. Please try again or use email instead.');
    }
  };

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => void startGoogleOAuth()}
        disabled={pending}
        aria-busy={pending}
        data-testid={`button-google-oauth-${flow}`}
        className="inline-flex min-h-11 w-full items-center justify-center gap-3 rounded-lg border border-border bg-background px-4 text-sm font-semibold text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60"
      >
        {pending ? (
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <svg viewBox="0 0 48 48" className="h-4 w-4" aria-hidden="true">
            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" />
            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.92c-.58 2.96-2.26 5.47-4.76 7.16l7.73 6C44.4 38.04 46.98 31.9 46.98 24.55Z" />
            <path fill="#FBBC05" d="M10.54 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.76-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.91.94 7.59 2.56 10.78l7.98-6.19Z" />
            <path fill="#34A853" d="M24 48c6.48 0 11.94-2.13 15.92-5.82l-7.73-6c-2.14 1.44-4.88 2.3-8.19 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z" />
          </svg>
        )}
        {pending ? 'Connecting to Google…' : 'Continue with Google'}
      </button>
      {error && <p role="alert" className="text-center text-xs text-destructive">{error}</p>}
    </div>
  );
}
