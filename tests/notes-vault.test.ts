import { describe, expect, it } from "vitest";
import { parseWikilinks } from "../src/shared/notes";
import { NotesVault } from "../src/worker/notes";
import { MemoryStore } from "../src/worker/store/memory";
import type { UserRecord } from "../src/shared/types";
import { callTool, createTestApp } from "./helpers";

const user: UserRecord = { id: "user-notes", email: "notes@example.com", displayName: "Notes" };

describe("academic notes vault", () => {
  it("parses wikilinks and gzip-compresses note content", async () => {
    expect(parseWikilinks("见 [[注意力机制推导]] 与 [[Transformer 精读|精读]]")).toEqual(["注意力机制推导", "Transformer 精读"]);

    const store = new MemoryStore();
    await store.ensureUser(user);
    const vault = new NotesVault(store);
    const body = `# 注意力机制推导\n\n$$\\mathrm{Attention}(Q,K,V)=\\mathrm{softmax}(QK^T/\\sqrt{d_k})V$$\n\n${"推导细节。".repeat(40)}\n参见 [[Transformer 精读]]。`;
    const note = await vault.saveNote(user, {
      title: "注意力机制推导",
      folder: "数学推导",
      tags: ["latex"],
      content: body,
    });
    expect(note.wikilinks).toContain("Transformer 精读");
    expect(note.originalBytes).toBeGreaterThan(note.compressedBytes);
    const loaded = await vault.getNote(user, note.id);
    expect(loaded.note.content).toContain("Attention");
    expect(loaded.note.contentGzip).toBeTruthy();
  });

  it("builds backlinks and filters by folder, tag, starred, and archive", async () => {
    const store = new MemoryStore();
    await store.ensureUser(user);
    const vault = new NotesVault(store);
    const target = await vault.saveNote(user, {
      title: "Transformer 精读",
      folder: "论文精读/LLM",
      tags: ["paper"],
      isStarred: true,
      content: "论文笔记",
    });
    await vault.saveNote(user, {
      title: "注意力机制推导",
      folder: "数学推导",
      tags: ["latex"],
      content: "公式见 [[Transformer 精读]]",
    });
    const archived = await vault.saveNote(user, {
      title: "过期笔记",
      folder: "数学推导",
      tags: ["old"],
      content: "不应默认出现",
    });
    await vault.updateNoteMeta(user, archived.id, { isArchived: true });

    const detail = await vault.getNote(user, target.id);
    expect(detail.backlinks.some((item) => item.title === "注意力机制推导")).toBe(true);

    const folderHits = await vault.listNotes(user, { folder: "论文精读" });
    expect(folderHits.map((item) => item.title)).toEqual(["Transformer 精读"]);

    const tagHits = await vault.listNotes(user, { tag: "latex" });
    expect(tagHits.map((item) => item.title)).toEqual(["注意力机制推导"]);

    const starred = await vault.listNotes(user, { starred: true });
    expect(starred.map((item) => item.title)).toEqual(["Transformer 精读"]);

    const active = await vault.listNotes(user, {});
    expect(active.some((item) => item.title === "过期笔记")).toBe(false);
    const withArchived = await vault.listNotes(user, { includeArchived: true, query: "过期" });
    expect(withArchived.some((item) => item.title === "过期笔记")).toBe(true);
  });

  it("exposes save_note, search_notes, and get_note over MCP", async () => {
    const { app } = await createTestApp();
    const saved = await callTool(app, "save_note", {
      title: "缩放点积注意力",
      content: "公式：$Attention(Q,K,V)$。参见 [[Transformer 精读]]。".repeat(8),
      folder: "数学推导",
      tags: ["attention"],
      citation_ref: "arXiv:1706.03762",
      source_platform: "Cursor",
      source_model: "gpt-4.1",
    });
    expect(saved.isError).toBe(false);
    const note = saved.data as { id: string; slug: string; compressedBytes: number; originalBytes: number };
    expect(note.originalBytes).toBeGreaterThan(0);

    const searched = await callTool(app, "search_notes", { query: "缩放点积", folder: "数学推导", tag: "attention" });
    expect((searched.data as { title: string }[]).some((item) => item.title === "缩放点积注意力")).toBe(true);

    const fetched = await callTool(app, "get_note", { slug: note.slug });
    const payload = fetched.data as { note: { content: string; citationRef: string }; backlinks: unknown[] };
    expect(payload.note.content).toContain("Attention");
    expect(payload.note.citationRef).toBe("arXiv:1706.03762");
    expect(Array.isArray(payload.backlinks)).toBe(true);
  });
});
