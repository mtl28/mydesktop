import { useMemo } from "react";
import katex from "katex";
import { marked } from "marked";
import "katex/dist/katex.min.css";

interface Props {
  content: string;
  onWikilink?: (title: string) => void;
}

export function MarkdownPreview({ content, onWikilink }: Props) {
  const html = useMemo(() => renderMarkdown(content), [content]);

  return (
    <div
      className="note-preview prose-note"
      onClick={(event) => {
        const target = event.target as HTMLElement;
        const link = target.closest("[data-wikilink]") as HTMLElement | null;
        if (link?.dataset.wikilink) {
          event.preventDefault();
          onWikilink?.(link.dataset.wikilink);
        }
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function renderMarkdown(source: string): string {
  const slots: string[] = [];
  const stash = (html: string) => {
    const token = `@@SLOT${slots.length}@@`;
    slots.push(html);
    return token;
  };

  let text = escapeHtml(source).replace(/```([\s\S]*?)```/g, (_, code: string) =>
    stash(`<pre class="note-code"><code>${code.replace(/^\w+\n/, "")}</code></pre>`),
  );

  text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_, expr: string) => stash(renderKatex(expr, true)));
  text = text.replace(/\\\[([\s\S]+?)\\\]/g, (_, expr: string) => stash(renderKatex(expr, true)));
  text = text.replace(/\\\((.+?)\\\)/g, (_, expr: string) => stash(renderKatex(expr, false)));
  text = text.replace(/(^|[^$])\$([^$\n]+?)\$/g, (_, prefix: string, expr: string) => `${prefix}${stash(renderKatex(expr, false))}`);
  text = text.replace(/\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]/g, (_, title: string, alias?: string) =>
    stash(`<button type="button" class="wikilink" data-wikilink="${title.trim()}">${(alias || title).trim()}</button>`),
  );

  const parsed = marked.parse(text, { async: false, gfm: true, breaks: true }) as string;
  return sanitizeHtml(parsed.replace(/@@SLOT(\d+)@@/g, (_, index: string) => slots[Number(index)] ?? ""));
}

function renderKatex(expr: string, displayMode: boolean): string {
  try {
    return katex.renderToString(expr.trim(), { displayMode, throwOnError: false, strict: "ignore" });
  } catch {
    return `<code>${escapeHtml(expr)}</code>`;
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function sanitizeHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<(iframe|object|embed|link|meta|form)[\s\S]*?>[\s\S]*?<\/\1>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s(href|src)\s*=\s*(['"])\s*javascript:[\s\S]*?\2/gi, "");
}
