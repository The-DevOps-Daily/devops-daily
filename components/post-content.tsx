import type { ReactNode } from 'react';
import { MarkdownContent } from '@/components/markdown-content';
import type { LinkRel } from '@/lib/markdown';

interface PostContentProps {
  content: string;
  links?: LinkRel;
  /** Shown before the post's first <h2>. */
  afterIntro?: ReactNode;
}

export function PostContent({ content, links, afterIntro }: PostContentProps) {
  return <MarkdownContent content={content} links={links} afterIntro={afterIntro} />;
}
