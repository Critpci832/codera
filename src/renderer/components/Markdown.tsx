import React, { useMemo } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
marked.setOptions({ gfm: true, breaks: false });
export function Markdown({ text, className = 'prose' }: { text?: string; className?: string }) {
  const html = useMemo(() => DOMPurify.sanitize(marked.parse(text || '', { async: false }) as string), [text]);
  return <div className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
