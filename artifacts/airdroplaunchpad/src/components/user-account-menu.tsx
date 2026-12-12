import { useState } from 'react';
import { useClerk, useUser } from '@/lib/app-auth';
import { getGetAccountProfileQueryKey, useGetAccountProfile } from '@workspace/api-client-react';
import { ChevronDown, CircleUserRound, LoaderCircle, LogOut } from 'lucide-react';
import { Link, useLocation } from 'wouter';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { emitGlobalActionError } from '@/lib/error-feedback';

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

export default function UserAccountMenu() {
  const { user } = useUser();
  const { signOut } = useClerk();
  const [location] = useLocation();
  const [signingOut, setSigningOut] = useState(false);
  const profile = useGetAccountProfile({
    query: {
      enabled: Boolean(user),
      queryKey: getGetAccountProfileQueryKey(),
      retry: false,
    },
  });
  if (!user) return null;

  const inUserPanel = location === '/panel/user' || location === '/panel/user/';
  const sectionHref = (id: string) => inUserPanel ? `#${id}` : `/panel/user#${id}`;
  const signOutUser = async () => {
    setSigningOut(true);
    try {
      await signOut({ redirectUrl: basePath || '/' });
    } catch (error) {
      setSigningOut(false);
      emitGlobalActionError(error);
    }
  };
  const telegramDisplay = profile.data?.telegramUsername ? `@${profile.data.telegramUsername}` : null;
  const displayName = telegramDisplay || user.fullName || user.firstName || user.primaryEmailAddress?.emailAddress || 'Your account';

  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <button type="button" aria-label="Open user account menu" className="inline-flex min-h-10 max-w-44 items-center gap-2 rounded-lg border border-border bg-card px-2 text-xs font-semibold text-foreground transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-3" data-testid="button-user-account-menu">
        <CircleUserRound className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <span className="hidden truncate sm:inline">{displayName}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-64" data-testid="menu-user-account">
      <DropdownMenuLabel className="font-normal">
        <p className="truncate text-xs font-bold text-foreground">{displayName}</p>
        {user.primaryEmailAddress?.emailAddress && <p className="mt-1 truncate text-[10px] font-normal text-muted-foreground">{user.primaryEmailAddress.emailAddress}</p>}
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuItem asChild><Link href="/panel/user" data-testid="menu-link-user-dashboard">User Dashboard</Link></DropdownMenuItem>
      <DropdownMenuItem asChild><Link href={sectionHref('user-account')} data-testid="menu-link-user-account">Account settings</Link></DropdownMenuItem>
      <DropdownMenuItem asChild><Link href={sectionHref('referral-dashboard')} data-testid="menu-link-user-referrals">Referral network</Link></DropdownMenuItem>
      <DropdownMenuItem asChild><Link href={sectionHref('panel-wallet-management')} data-testid="menu-link-user-wallets">Wallet management</Link></DropdownMenuItem>
      <DropdownMenuItem asChild><Link href={sectionHref('user-notifications')} data-testid="menu-link-user-notifications">Notifications</Link></DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem disabled={signingOut} onSelect={(event) => { event.preventDefault(); void signOutUser(); }} data-testid="menu-action-sign-out">
        {signingOut ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <LogOut className="h-4 w-4" aria-hidden="true" />}
        {signingOut ? 'Signing out…' : 'Sign out'}
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}
