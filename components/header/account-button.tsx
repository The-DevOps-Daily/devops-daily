'use client';

import { useEffect, useId, useRef, useState } from 'react';
import {
  ArrowRight,
  ChartNoAxesColumnIncreasing,
  ChevronDown,
  CloudCheck,
  LayoutDashboard,
  LogIn,
  LogOut,
  Settings,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  forgetAccount,
  lastSyncAt,
  learnUrl,
  signInUrl,
  signOutUrl,
  signUpUrl,
  STATUS_EVENT,
  type Account,
} from '@/lib/pro-sync/account';
import { useAccount } from '@/hooks/use-account';

/**
 * A link to sign in (or up) and come back to this page. The static HTML has
 * no page address, so the href gets it just before it is used.
 */
function AuthLink({
  up = false,
  className,
  onClick,
  children,
}: {
  up?: boolean;
  className: string;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  const point = (event: React.SyntheticEvent<HTMLAnchorElement>) => {
    event.currentTarget.href = up ? signUpUrl() : signInUrl();
  };
  return (
    <a
      href={learnUrl(up ? '/auth/sign-up' : '/auth/sign-in')}
      onMouseDown={point}
      onFocus={point}
      onClick={(event) => {
        point(event);
        onClick?.();
      }}
      className={className}
    >
      {children}
    </a>
  );
}

/** Initials in a circle; Pro accounts get a small "PRO" tag on it. */
export function Avatar({
  account,
  size = 'h-9 w-9',
  badge = true,
}: {
  account: Account | null;
  size?: string;
  badge?: boolean;
}) {
  return (
    <span className="relative inline-flex">
      <span
        className={cn(
          'flex items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-primary ring-1 ring-primary/30',
          size
        )}
      >
        {account?.initials ?? ''}
      </span>
      {badge && account?.pro && (
        <span className="absolute -bottom-2 -right-2.5 rounded-full border-2 border-background bg-primary px-1 text-[9px] font-bold uppercase leading-[13px] tracking-wide text-primary-foreground">
          Pro
        </span>
      )}
    </span>
  );
}

function ago(at: number | null, now: number): string | null {
  if (!at) return null;
  const minutes = Math.max(0, Math.floor((now - at) / 60_000));
  if (minutes < 1) return 'Synced just now';
  if (minutes < 60) return `Synced ${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Synced ${hours} h ago`;
  return `Synced ${Math.floor(hours / 24)} d ago`;
}

function useLastSync() {
  const [line, setLine] = useState(() => ago(lastSyncAt(), Date.now()));
  useEffect(() => {
    const update = () => setLine(ago(lastSyncAt(), Date.now()));
    window.addEventListener(STATUS_EVENT, update);
    return () => window.removeEventListener(STATUS_EVENT, update);
  }, []);
  return line;
}

function MenuLink({
  href,
  icon: Icon,
  children,
  muted = false,
  onClick,
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
  muted?: boolean;
  onClick?: (event: React.MouseEvent<HTMLAnchorElement>) => void;
}) {
  return (
    <a
      href={href}
      role="menuitem"
      onClick={onClick}
      className={cn(
        'flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none',
        muted ? 'text-muted-foreground' : 'text-foreground'
      )}
    >
      <Icon className="w-4 h-4 text-muted-foreground" />
      <span className="flex-1">{children}</span>
    </a>
  );
}

function AccountMenu({
  account,
  id,
  className,
}: {
  account: Account;
  id: string;
  className: string;
}) {
  const synced = useLastSync();
  return (
    <div
      id={id}
      role="menu"
      aria-label="Account"
      className={cn(
        'z-50 rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg',
        className
      )}
    >
      <div className="px-2.5 pb-2 pt-2.5">
        <div className="flex items-center gap-3">
          <Avatar account={account} size="h-10 w-10" badge={false} />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{account.firstName || 'Your account'}</p>
            <p className="truncate text-xs text-muted-foreground">
              {account.pro ? 'Signed in to DevOps Daily Pro' : 'Signed in to DevOps Daily'}
            </p>
          </div>
        </div>
        {account.pro ? (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-muted/60 px-2.5 py-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium">
              <span className="rounded-full bg-primary px-1.5 text-[10px] font-bold uppercase leading-4 text-primary-foreground">
                Pro
              </span>
              Pro plan
            </span>
            {account.sync && synced && (
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <CloudCheck className="w-3.5 h-3.5 text-correct-foreground" />
                {synced}
              </span>
            )}
          </div>
        ) : (
          <div className="mt-3 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2.5">
            <p className="flex items-center justify-between gap-2 text-xs font-medium">
              Free plan
              {account.sync && synced && (
                <span className="inline-flex items-center gap-1 font-normal text-muted-foreground">
                  <CloudCheck className="w-3.5 h-3.5 text-correct-foreground" />
                  {synced}
                </span>
              )}
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              {account.sync
                ? 'Your progress is saved to your account, up to 500 items. Pro adds real lab machines and more.'
                : 'Your progress stays in this browser. Pro saves it to your account and syncs it to your other devices.'}
            </p>
            <a
              href="/pro#pricing"
              role="menuitem"
              className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
            >
              Upgrade to Pro <ArrowRight className="w-3.5 h-3.5" />
            </a>
          </div>
        )}
      </div>
      <div className="my-1 h-px bg-border" />
      <MenuLink href={learnUrl('/dashboard')} icon={LayoutDashboard}>
        Dashboard
      </MenuLink>
      <MenuLink href={learnUrl('/history')} icon={ChartNoAxesColumnIncreasing}>
        My progress
      </MenuLink>
      <MenuLink href={learnUrl('/settings')} icon={Settings}>
        Settings
      </MenuLink>
      <div className="my-1 h-px bg-border" />
      <MenuLink
        href={learnUrl('/sign-out')}
        icon={LogOut}
        muted
        onClick={(event) => {
          event.preventDefault();
          const to = signOutUrl();
          forgetAccount();
          window.location.assign(to);
        }}
      >
        Sign out
      </MenuLink>
    </div>
  );
}

/**
 * "Sign in" for readers who are not signed in, the initials and account menu
 * for those who are. While the answer is on its way, an inline script in the
 * page head has already marked the page (html[data-signed-in], from the dd_s
 * cookie), so CSS shows a quiet avatar instead of a "Sign in" flash.
 */
export function AccountButton({ compact = false }: { compact?: boolean }) {
  const state = useAccount();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    const root = document.documentElement;
    if (state.status === 'in') root.dataset.signedIn = '';
    else if (state.status === 'out') delete root.dataset.signedIn;
  }, [state.status]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (state.status === 'in') {
    const { account } = state;
    return (
      <div ref={rootRef} className={cn(!compact && 'relative')}>
        <button
          ref={buttonRef}
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          aria-label={`Account menu${account.firstName ? ` for ${account.firstName}` : ''}`}
          className={cn(
            'flex items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-1.5 transition-colors hover:bg-muted',
            open && 'bg-muted'
          )}
        >
          <Avatar account={account} size={compact ? 'h-8 w-8' : 'h-9 w-9'} />
          {!compact && (
            <ChevronDown
              aria-hidden="true"
              className={cn('w-3.5 h-3.5 text-muted-foreground', account.pro && 'ml-1.5')}
            />
          )}
        </button>
        {open && (
          <AccountMenu
            account={account}
            id={menuId}
            className={
              compact
                ? 'absolute left-4 right-4 top-full mt-1 sm:left-auto sm:w-80'
                : 'absolute right-0 top-full mt-2 w-72'
            }
          />
        )}
      </div>
    );
  }

  const loading = state.status === 'loading';
  return (
    <>
      <AuthLink
        className={cn(
          'inline-flex items-center rounded-lg border border-border bg-background text-sm font-medium transition-colors hover:bg-muted',
          compact ? 'h-9 px-3' : 'h-10 gap-2 px-4',
          loading && 'account-out-hint'
        )}
      >
        {!compact && <LogIn className="w-4 h-4" />}
        Sign in
      </AuthLink>
      {loading && (
        <span
          aria-hidden="true"
          className={cn(
            'account-in-hint inline-block rounded-full bg-muted ring-1 ring-border',
            compact ? 'h-8 w-8' : 'h-9 w-9'
          )}
        />
      )}
    </>
  );
}

/** The Sign in box at the top of the phone menu, for readers who are not signed in. */
export function MobileSignIn({ onNavigate }: { onNavigate: () => void }) {
  const state = useAccount();
  if (state.status === 'in') return null;
  return (
    <div
      className={cn(
        'mb-8 rounded-2xl border border-border bg-muted/40 p-4',
        state.status === 'loading' && 'account-out-hint'
      )}
    >
      <AuthLink
        onClick={onNavigate}
        className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
      >
        <LogIn className="w-4 h-4" />
        Sign in
      </AuthLink>
      <p className="mt-2.5 text-center text-xs text-muted-foreground">
        New here?{' '}
        <AuthLink up onClick={onNavigate} className="font-medium text-primary hover:underline">
          Create a free account
        </AuthLink>
      </p>
    </div>
  );
}
