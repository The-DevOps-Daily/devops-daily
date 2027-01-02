import type { ReactNode } from 'react';
import { parseMarkdown, type LinkRel } from '@/lib/markdown';
import { splitAtFirstH2 } from '@/lib/split-intro';
import { MarkdownHtml } from '@/components/markdown-html';
import { CodeBlockWrapper } from '@/components/code-block-wrapper';
import { ChartBlockWrapper } from '@/components/post-chart-blocks';
import { TerminalBlockWrapper, TabsBlockWrapper } from '@/components/post-interactive-blocks';
import { DiagramBlockWrapper } from '@/components/post-diagram-blocks';
import { GithubEmbedWrapper } from '@/components/post-github-embed';
import { HeadingWrapper } from '@/components/heading-with-anchor';

interface MarkdownContentProps {
  content: string;
  className?: string;
  /** How outside links get rel="sponsored", see LinkRel. */
  links?: LinkRel;
  /** Shown before the first <h2>; left out when the HTML cannot be split there safely. */
  afterIntro?: ReactNode;
}

export function MarkdownContent({
  content,
  className,
  links = 'default',
  afterIntro,
}: MarkdownContentProps) {
  const html = parseMarkdown(content, links);
  const parts = afterIntro ? splitAtFirstH2(html) : null;
  return (
    <HeadingWrapper>
      <CodeBlockWrapper>
        <ChartBlockWrapper>
          <TerminalBlockWrapper>
            <TabsBlockWrapper>
              <DiagramBlockWrapper>
                <GithubEmbedWrapper>
                  {parts ? (
                    <>
                      <MarkdownHtml html={parts[0]} className={className} />
                      {afterIntro}
                      <MarkdownHtml html={parts[1]} className={className} />
                    </>
                  ) : (
                    <MarkdownHtml html={html} className={className} />
                  )}
                </GithubEmbedWrapper>
              </DiagramBlockWrapper>
            </TabsBlockWrapper>
          </TerminalBlockWrapper>
        </ChartBlockWrapper>
      </CodeBlockWrapper>
    </HeadingWrapper>
  );
}
