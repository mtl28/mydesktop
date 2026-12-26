export function parseWikilinks(content: string): string[] {
  const links = new Set<string>();
  const regex = /\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content))) {
    const title = match[1]?.trim();
    if (title) links.add(title);
  }
  return [...links];
}

export function noteExcerpt(content: string, max = 280): string {
  return content
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\$\$[\s\S]*?\$\$/g, " ")
    .replace(/[#>*_`\[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export function folderAncestors(folder: string): string[] {
  const parts = folder
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.map((_, index) => parts.slice(0, index + 1).join("/"));
}

export function toObsidianMarkdown(note: {
  title: string;
  folder: string;
  tags: string[];
  sourcePlatform: string;
  sourceModel: string;
  citationRef: string;
  createdAt: string;
  content: string;
}): string {
  const frontmatter = [
    "---",
    `title: ${yamlEscape(note.title)}`,
    `folder: ${yamlEscape(note.folder)}`,
    `tags: [${note.tags.map((tag) => yamlEscape(tag)).join(", ")}]`,
    `source_platform: ${yamlEscape(note.sourcePlatform)}`,
    `source_model: ${yamlEscape(note.sourceModel)}`,
    `citation: ${yamlEscape(note.citationRef)}`,
    `date: ${note.createdAt}`,
    "---",
    "",
  ].join("\n");
  return `${frontmatter}${note.content.trim()}\n`;
}

function yamlEscape(value: string): string {
  if (!value) return '""';
  if (/[:#\[\]{},&*?|<>=!%@`]/.test(value) || value.includes(" ")) return JSON.stringify(value);
  return value;
}
