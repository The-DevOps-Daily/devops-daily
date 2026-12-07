'use client';

import { Share2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmbedCodeModal } from '@/components/embed';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface GameActionsProps {
  gameSlug: string;
  gameTitle: string;
}

/**
 * Action buttons for game pages: Embed and Share. Full screen lives in the
 * focus mode bar (sim-focus.tsx).
 */
export function GameActions({ gameSlug, gameTitle }: GameActionsProps) {
  const [copied, setCopied] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const shareTriggerRef = useRef<HTMLButtonElement>(null);

  const shareUrl = typeof window !== 'undefined'
    ? window.location.href
    : `https://devops-daily.com/games/${gameSlug}`;

  const handleShare = useCallback(async (method: 'copy' | 'twitter' | 'linkedin') => {
    const title = `Check out ${gameTitle} on DevOps Daily!`;

    switch (method) {
      case 'copy':
        try {
          await navigator.clipboard.writeText(shareUrl);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch (err) {
          console.error('Failed to copy:', err);
        }
        break;
      case 'twitter':
        window.open(
          `https://twitter.com/intent/tweet?text=${encodeURIComponent(title)}&url=${encodeURIComponent(shareUrl)}`,
          '_blank'
        );
        break;
      case 'linkedin':
        window.open(
          `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`,
          '_blank'
        );
        break;
    }
  }, [shareUrl, gameTitle]);

  return (
    <div className="flex items-center gap-2">
      {/* Embed Button */}
      <EmbedCodeModal gameSlug={gameSlug} gameTitle={gameTitle} />

      {/* Share Dropdown. Not modal: a modal menu changes inherited styles on
          <body>, so the whole page restyles on open and close. The overlay
          sits above the header, cookie banner and back-to-top button, so an
          outside click closes the menu without reaching the page, as before. */}
      <DropdownMenu modal={false} open={shareOpen} onOpenChange={setShareOpen}>
        <DropdownMenuTrigger asChild>
          <Button ref={shareTriggerRef} variant="outline" size="sm" className="gap-2">
            <Share2 size={16} />
            {copied ? 'Copied!' : 'Share'}
          </Button>
        </DropdownMenuTrigger>
        {shareOpen &&
          createPortal(<div aria-hidden="true" className="fixed inset-0 z-55" />, document.body)}
        <DropdownMenuContent
          align="end"
          className="z-56"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            shareTriggerRef.current?.focus();
          }}
        >
          <DropdownMenuItem onClick={() => handleShare('copy')}>
            Copy Link
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => handleShare('twitter')}>
            Share on Twitter
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => handleShare('linkedin')}>
            Share on LinkedIn
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
