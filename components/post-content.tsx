import { MarkdownContent } from '@/components/markdown-content';
import type { LinkRel } from '@/lib/markdown';

interface PostContentProps {
  content: string;
  links?: LinkRel;
}

export function PostContent({ content, links }: PostContentProps) {
  return <MarkdownContent content={content} links={links} />;
}
