import { type FormEvent, useEffect, useMemo, useState } from "react";
import { MarkdownPreview } from "../components/MarkdownPreview";
import { api, formatBytes } from "../api";

interface Note {
  id: string;
  slug: string;
  title: string;
  folder: string;
  tags: string[];
  isStarred: boolean;
  isArchived: boolean;
  visibility: "private" | "shared";
  sourcePlatform: string;
  sourceModel: string;
  citationRef: string;
  excerpt: string;
  content: string;
  originalBytes: number;
  compressedBytes: number;
  updatedAt: string;
}

interface Backlink {
  id: string;
  slug: string;
  title: string;
  folder: string;
}

const emptyDraft = {
  id: "",
  title: "",
  folder: "",
  tags: "",
  citationRef: "",
  sourcePlatform: "",
  sourceModel: "",
  content: "",
  visibility: "private" as "private" | "shared",
};

export function NotesVaultPage() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [folders, setFolders] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [backlinks, setBacklinks] = useState<Backlink[]>([]);
  const [folder, setFolder] = useState("");
  const [tag, setTag] = useState("");
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"active" | "starred" | "archived">("active");
  const [mode, setMode] = useState<"split" | "edit" | "preview">("split");
  const [draft, setDraft] = useState(emptyDraft);
  const [newFolder, setNewFolder] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const tags = useMemo(() => [...new Set(notes.flatMap((note) => note.tags))], [notes]);
  const selected = notes.find((note) => note.id === selectedId) ?? null;

  async function refresh() {
    const params = new URLSearchParams();
    if (folder) params.set("folder", folder);
    if (tag) params.set("tag", tag);
    if (query) params.set("q", query);
    if (view === "starred") params.set("starred", "true");
    if (view === "archived") params.set("include_archived", "true");
    const [noteRes, folderRes] = await Promise.all([
      api<{ notes: Note[] }>(`/api/notes?${params.toString()}`),
      api<{ folders: string[] }>("/api/notes/folders"),
    ]);
    const visible = view === "archived" ? noteRes.notes.filter((note) => note.isArchived) : noteRes.notes.filter((note) => !note.isArchived);
    setNotes(visible);
    setFolders(folderRes.folders);
    if (!selectedId && visible[0]) await openNote(visible[0].id);
  }

  async function openNote(id: string) {
    const data = await api<{ note: Note; backlinks: Backlink[] }>(`/api/notes/${id}`);
    setSelectedId(id);
    setBacklinks(data.backlinks);
    setDraft({
      id: data.note.id,
      title: data.note.title,
      folder: data.note.folder,
      tags: data.note.tags.join(", "),
      citationRef: data.note.citationRef,
      sourcePlatform: data.note.sourcePlatform,
      sourceModel: data.note.sourceModel,
      content: data.note.content,
      visibility: data.note.visibility,
    });
  }

  useEffect(() => {
    void refresh().catch((err) => setError(err instanceof Error ? err.message : "加载失败"));
  }, [folder, tag, query, view]);

  async function save(event?: FormEvent) {
    event?.preventDefault();
    setError("");
    const data = await api<{ note: Note }>("/api/notes", {
      method: "POST",
      body: JSON.stringify({
        id: draft.id || undefined,
        title: draft.title,
        folder: draft.folder,
        tags: draft.tags.split(",").map((item) => item.trim()).filter(Boolean),
        citationRef: draft.citationRef,
        sourcePlatform: draft.sourcePlatform,
        sourceModel: draft.sourceModel,
        visibility: draft.visibility,
        content: draft.content,
      }),
    });
    setNotice("笔记已保存并压缩存储");
    await refresh();
    await openNote(data.note.id);
  }

  async function createFolder(event: FormEvent) {
    event.preventDefault();
    if (!newFolder.trim()) return;
    await api("/api/notes/folders", { method: "POST", body: JSON.stringify({ path: newFolder.trim() }) });
    setNewFolder("");
    await refresh();
  }

  async function toggleStar() {
    if (!selected) return;
    await api(`/api/notes/${selected.id}`, { method: "PATCH", body: JSON.stringify({ isStarred: !selected.isStarred }) });
    await refresh();
    await openNote(selected.id);
  }

  async function toggleArchive() {
    if (!selected) return;
    await api(`/api/notes/${selected.id}`, { method: "PATCH", body: JSON.stringify({ isArchived: !selected.isArchived }) });
    setSelectedId("");
    setDraft(emptyDraft);
    await refresh();
  }

  async function exportNote() {
    if (!selected) return;
    const data = await api<{ filename: string; markdown: string }>(`/api/notes/${selected.id}/export`);
    const blob = new Blob([data.markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = data.filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function openWikilink(title: string) {
    const data = await api<{ note: Note | null }>(`/api/notes/resolve/${encodeURIComponent(title)}`);
    if (data.note) {
      setFolder("");
      setTag("");
      setQuery("");
      await openNote(data.note.id);
      return;
    }
    if (window.confirm(`笔记「${title}」还不存在，要创建吗？`)) {
      const created = await api<{ note: Note }>("/api/notes", {
        method: "POST",
        body: JSON.stringify({ title, folder: folder || draft.folder, content: `# ${title}\n` }),
      });
      await refresh();
      await openNote(created.note.id);
    }
  }

  return (
    <div className="mx-auto grid max-w-7xl gap-4 px-4 py-6 lg:grid-cols-[240px_240px_1fr]">
      <aside className="space-y-4">
        <section className="rounded-2xl border border-line bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold">文件夹</h2>
          <button className={sideClass(!folder)} onClick={() => setFolder("")}>
            全部笔记
          </button>
          {folders.map((item) => (
            <button key={item} className={sideClass(folder === item)} onClick={() => setFolder(item)}>
              {item}
            </button>
          ))}
          <form onSubmit={createFolder} className="mt-3 flex gap-2">
            <input className="w-full rounded-lg border border-line px-2 py-1 text-xs" placeholder="新建文件夹" value={newFolder} onChange={(e) => setNewFolder(e.target.value)} />
            <button className="rounded-lg border border-line px-2 text-xs">+</button>
          </form>
        </section>
        <section className="rounded-2xl border border-line bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold">标签</h2>
          <div className="flex flex-wrap gap-2">
            <button className={chipClass(!tag)} onClick={() => setTag("")}>
              全部
            </button>
            {tags.map((item) => (
              <button key={item} className={chipClass(tag === item)} onClick={() => setTag(item)}>
                {item}
              </button>
            ))}
          </div>
        </section>
        <section className="rounded-2xl border border-line bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold">视图</h2>
          <div className="flex flex-wrap gap-2">
            <button className={chipClass(view === "active")} onClick={() => setView("active")}>
              活跃
            </button>
            <button className={chipClass(view === "starred")} onClick={() => setView("starred")}>
              星标
            </button>
            <button className={chipClass(view === "archived")} onClick={() => setView("archived")}>
              已归档
            </button>
          </div>
        </section>
      </aside>

      <section className="rounded-2xl border border-line bg-white p-4">
        <input className="mb-3 w-full rounded-lg border border-line px-3 py-2 text-sm" placeholder="搜索笔记" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button
          className="mb-3 w-full rounded-lg bg-accent px-3 py-2 text-sm text-white"
          onClick={() => {
            setSelectedId("");
            setBacklinks([]);
            setDraft({ ...emptyDraft, folder });
          }}
        >
          新建笔记
        </button>
        <div className="space-y-2">
          {notes.map((note) => (
            <button key={note.id} className={`block w-full rounded-xl border px-3 py-2 text-left ${note.id === selectedId ? "border-accent bg-accent-soft" : "border-line"}`} onClick={() => void openNote(note.id)}>
              <div className="text-sm font-medium">
                {note.isStarred ? "★ " : ""}
                {note.title}
              </div>
              <div className="text-xs text-muted">{note.folder || "未分类"}</div>
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-line bg-white p-4">
        {error ? <div className="text-sm text-red-600">{error}</div> : null}
        {notice ? <div className="text-sm text-accent">{notice}</div> : null}
        <form onSubmit={(event) => void save(event)} className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <input className="min-w-48 flex-1 rounded-lg border border-line px-3 py-2" placeholder="标题" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} required />
            <input className="w-40 rounded-lg border border-line px-3 py-2" placeholder="文件夹" value={draft.folder} onChange={(e) => setDraft({ ...draft, folder: e.target.value })} />
            <select className="rounded-lg border border-line px-3 py-2 text-sm" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
              <option value="split">分栏</option>
              <option value="edit">编辑</option>
              <option value="preview">预览</option>
            </select>
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            <input className="rounded-lg border border-line px-3 py-2 text-sm" placeholder="标签，逗号分隔" value={draft.tags} onChange={(e) => setDraft({ ...draft, tags: e.target.value })} />
            <input className="rounded-lg border border-line px-3 py-2 text-sm" placeholder="引用：论文 / DOI / URL" value={draft.citationRef} onChange={(e) => setDraft({ ...draft, citationRef: e.target.value })} />
          </div>
          {selected ? (
            <div className="flex flex-wrap gap-2 text-xs text-muted">
              <span className="rounded-full bg-paper px-2 py-1">来源 {selected.sourcePlatform || "本地"} · {selected.sourceModel || "未标注模型"}</span>
              {selected.citationRef ? <span className="rounded-full bg-accent-soft px-2 py-1 text-accent">{selected.citationRef}</span> : null}
              <span>
                {formatBytes(selected.originalBytes)} → {formatBytes(selected.compressedBytes)}
              </span>
            </div>
          ) : null}
          <div className={`grid gap-3 ${mode === "split" ? "lg:grid-cols-2" : ""}`}>
            {mode !== "preview" ? (
              <textarea className="min-h-[420px] w-full rounded-xl border border-line px-3 py-2 font-mono text-sm" value={draft.content} onChange={(e) => setDraft({ ...draft, content: e.target.value })} />
            ) : null}
            {mode !== "edit" ? (
              <div className="min-h-[420px] min-w-0 overflow-auto rounded-xl border border-line bg-paper p-4">
                <MarkdownPreview content={draft.content} onWikilink={(title) => void openWikilink(title)} />
              </div>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="rounded-lg bg-accent px-4 py-2 text-white">保存</button>
            <button type="button" className="rounded-lg border border-line px-3 py-2 text-sm" onClick={() => void toggleStar()} disabled={!selected}>
              {selected?.isStarred ? "取消星标" : "星标"}
            </button>
            <button type="button" className="rounded-lg border border-line px-3 py-2 text-sm" onClick={() => void toggleArchive()} disabled={!selected}>
              {selected?.isArchived ? "取消归档" : "归档"}
            </button>
            <button type="button" className="rounded-lg border border-line px-3 py-2 text-sm" onClick={() => void exportNote()} disabled={!selected}>
              导出 .md
            </button>
          </div>
        </form>
        <div>
          <h3 className="mb-2 text-sm font-semibold">反向链接 (Backlinks)</h3>
          {backlinks.length ? (
            <div className="space-y-1">
              {backlinks.map((item) => (
                <button
                  key={item.id}
                  className="block text-sm text-accent"
                  onClick={() => {
                    setFolder("");
                    setTag("");
                    setQuery("");
                    void openNote(item.id);
                  }}
                >
                  {item.title}
                </button>
              ))}
            </div>
          ) : (
            <div className="text-sm text-muted">暂无反向链接</div>
          )}
        </div>
      </section>
    </div>
  );
}

function sideClass(active: boolean) {
  return `mb-1 block w-full rounded-lg px-3 py-2 text-left text-sm ${active ? "bg-accent text-white" : "hover:bg-paper"}`;
}

function chipClass(active: boolean) {
  return `rounded-full px-3 py-1 text-xs ${active ? "bg-accent text-white" : "bg-paper text-muted"}`;
}
