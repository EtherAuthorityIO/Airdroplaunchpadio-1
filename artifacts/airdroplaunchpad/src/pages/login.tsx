import { Redirect } from 'wouter';

type Panel = 'user' | 'project_desk' | 'admin';

export function signInDestination(search: string): string {
  const requested = new URLSearchParams(search).get('panel');
  const panel: Panel = requested === 'project_desk' || requested === 'admin' ? requested : 'user';
  return `/sign-in?panel=${panel}`;
}

/** Keep /login as the single entry into the app-owned email/password sign-in flow. */
export default function LoginPage() {
  return <Redirect to={signInDestination(window.location.search)} />;
}
