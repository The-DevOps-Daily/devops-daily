'use client';

import { useSyncExternalStore } from 'react';
import { X } from 'lucide-react';
import { useAccount } from '@/hooks/use-account';
import { useEmbed } from '@/lib/games/embed-context';
import { learnUrl, signUpUrl } from '@/lib/pro-sync/account';
import {
  SAVE_PROMPT_EVENT,
  dismissSavePrompt,
  savePromptDismissed,
  savePromptVisible,
} from '@/lib/save-progress-prompt';
import { cn } from '@/lib/utils';

function subscribe(onChange: () => void) {
  window.addEventListener(SAVE_PROMPT_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(SAVE_PROMPT_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

function localStore() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const readDismissed = () => savePromptDismissed(localStore());

// The static HTML has no page address; point the link back here just before use.
const comeBack = (event: React.SyntheticEvent<HTMLAnchorElement>) => {
  event.currentTarget.href = signUpUrl();
};

/** One quiet line for signed-out visitors: progress stays in this browser unless they sign up. */
export function SaveProgressPrompt({ className }: { className?: string }) {
  const { embedded } = useEmbed();
  const account = useAccount();
  const dismissed = useSyncExternalStore(subscribe, readDismissed, () => false);
  if (!savePromptVisible({ embedded, account: account.status, dismissed })) return null;

  return (
    <div
      className={cn(
        'save-progress-prompt flex items-start gap-2 text-xs leading-relaxed text-muted-foreground',
        // Only while the account loads, as in the header: a stale dd_s cookie must not hide it for good.
        account.status === 'loading' && 'account-out-hint',
        className
      )}
    >
      <p className="min-w-0 flex-1">
        Your progress is saved in this browser.{' '}
        <a
          href={learnUrl('/auth/sign-up')}
          onMouseDown={comeBack}
          onFocus={comeBack}
          onClick={comeBack}
          className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
        >
          Create a free account
        </a>{' '}
        to keep it on every device.
      </p>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => {
          dismissSavePrompt(localStore(), document.documentElement);
          window.dispatchEvent(new Event(SAVE_PROMPT_EVENT));
        }}
        className="-m-1 shrink-0 rounded p-1 hover:bg-muted hover:text-foreground"
      >
        <X aria-hidden="true" className="size-3.5" />
      </button>
    </div>
  );
}
