import { unzipSync, strFromU8 } from "fflate";

export async function extractTextFromFile(
  fileName: string,
  mimeType: string,
  bytes: Uint8Array,
): Promise<{ text: string; sourceType: string }> {
  const lower = fileName.toLowerCase();
  const mime = mimeType.toLowerCase();

  if (mime.startsWith("text/") || lower.endsWith(".md") || lower.endsWith(".txt") || lower.endsWith(".csv") || lower.endsWith(".markdown")) {
    return { text: new TextDecoder().decode(bytes), sourceType: sourceTypeFromName(lower) };
  }

  if (lower.endsWith(".docx") || mime.includes("wordprocessingml")) {
    return { text: extractDocx(bytes), sourceType: "docx" };
  }

  if (lower.endsWith(".xlsx") || mime.includes("spreadsheetml")) {
    return { text: extractXlsx(bytes), sourceType: "xlsx" };
  }

  if (lower.endsWith(".pdf") || mime === "application/pdf") {
    return { text: extractPdf(bytes), sourceType: "pdf" };
  }

  return { text: new TextDecoder().decode(bytes), sourceType: "file" };
}

export function sourceTypeFromName(fileName: string): string {
  if (fileName.endsWith(".md") || fileName.endsWith(".markdown")) return "markdown";
  if (fileName.endsWith(".csv")) return "csv";
  if (fileName.endsWith(".txt")) return "txt";
  if (fileName.endsWith(".pdf")) return "pdf";
  if (fileName.endsWith(".docx")) return "docx";
  if (fileName.endsWith(".xlsx")) return "xlsx";
  return "file";
}

function extractDocx(bytes: Uint8Array): string {
  const files = unzipSync(bytes);
  const xml = files["word/document.xml"];
  if (!xml) return "";
  return stripXml(strFromU8(xml));
}

function extractXlsx(bytes: Uint8Array): string {
  const files = unzipSync(bytes);
  const shared = files["xl/sharedStrings.xml"] ? parseSharedStrings(strFromU8(files["xl/sharedStrings.xml"])) : [];
  const sheets = Object.keys(files)
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
    .sort();
  const rows: string[] = [];
  for (const sheet of sheets) {
    rows.push(`# ${sheet}`);
    rows.push(extractSheet(strFromU8(files[sheet]), shared));
  }
  return rows.join("\n").trim();
}

function parseSharedStrings(xml: string): string[] {
  const values: string[] = [];
  const siRegex = /<si[\s\S]*?<\/si>/g;
  const matches = xml.match(siRegex) ?? [];
  for (const block of matches) {
    values.push(stripXml(block));
  }
  return values;
}

function extractSheet(xml: string, shared: string[]): string {
  const lines: string[] = [];
  const rowRegex = /<row[\s\S]*?<\/row>/g;
  const rows = xml.match(rowRegex) ?? [];
  for (const row of rows) {
    const cells: string[] = [];
    const cellRegex = /<c([^>]*)>([\s\S]*?)<\/c>/g;
    let match: RegExpExecArray | null;
    while ((match = cellRegex.exec(row))) {
      const attrs = match[1];
      const inner = match[2];
      const valueMatch = inner.match(/<v>([\s\S]*?)<\/v>/);
      const inlineMatch = inner.match(/<is>([\s\S]*?)<\/is>/);
      if (attrs.includes('t="s"') && valueMatch) {
        cells.push(shared[Number(valueMatch[1])] ?? "");
      } else if (inlineMatch) {
        cells.push(stripXml(inlineMatch[1]));
      } else if (valueMatch) {
        cells.push(valueMatch[1]);
      }
    }
    if (cells.length) lines.push(cells.join("\t"));
  }
  return lines.join("\n");
}

function extractPdf(bytes: Uint8Array): string {
  const raw = new TextDecoder("latin1").decode(bytes);
  const chunks: string[] = [];
  const tj = /\((?:\\.|[^\\)])*\)\s*Tj/g;
  let match: RegExpExecArray | null;
  while ((match = tj.exec(raw))) {
    chunks.push(unescapePdf(match[0].replace(/\s*Tj$/, "").slice(1, -1)));
  }
  const tjArray = /\[(.*?)\]\s*TJ/g;
  while ((match = tjArray.exec(raw))) {
    const parts = match[1].match(/\((?:\\.|[^\\)])*\)/g) ?? [];
    chunks.push(parts.map((part) => unescapePdf(part.slice(1, -1))).join(""));
  }
  const text = chunks.join(" ").replace(/\s+/g, " ").trim();
  if (text) return text;
  return "（未能从该 PDF 提取到文本。文件已保存，可通过对话补充笔记或粘贴正文。）";
}

function unescapePdf(value: string): string {
  return value
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\r")
    .replace(/\\t/g, "\t")
    .replace(/\\\(/g, "(")
    .replace(/\\\)/g, ")")
    .replace(/\\\\/g, "\\");
}

function stripXml(xml: string): string {
  return xml
    .replace(/<w:tab\/>/g, "\t")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
