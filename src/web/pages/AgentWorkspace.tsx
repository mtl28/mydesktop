import { type FormEvent, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, formatBytes } from "../api";

interface Skill {
  name: string;
  description: string;
  instructions: string;
}

interface Agent {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  visibility: "private" | "shared";
  isArchived: boolean;
  persona: string;
  skills: Skill[];
  handoffSummary: string;
  currentCommitId: string | null;
}

interface Memory {
  id: string;
  title: string;
  content: string;
  scope: "shared" | "private";
  tags: string[];
  isArchived: boolean;
  originalBytes: number;
  compressedBytes: number;
}

interface Knowledge {
  id: string;
  title: string;
  content: string;
  sourceType: string;
  fileName: string | null;
  isArchived: boolean;
  originalBytes: number;
  compressedBytes: number;
}

interface Commit {
  id: string;
  message: string;
  persona: string;
  skills: Skill[];
  originalBytes: number;
  compressedBytes: number;
  createdAt: string;
}

type Tab = "persona" | "history" | "knowledge" | "memory" | "summary";

export function AgentWorkspacePage() {
  const { slug = "" } = useParams();
  const [tab, setTab] = useState<Tab>("persona");
  const [agent, setAgent] = useState<Agent | null>(null);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [knowledge, setKnowledge] = useState<Knowledge[]>([]);
  const [commits, setCommits] = useState<Commit[]>([]);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [memoryScope, setMemoryScope] = useState<"shared" | "private">("shared");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [persona, setPersona] = useState("");
  const [skillsText, setSkillsText] = useState("[]");
  const [commitMessage, setCommitMessage] = useState("Update persona and skills");
  const [selectedCommit, setSelectedCommit] = useState<Commit | null>(null);
  const [memoryForm, setMemoryForm] = useState({ title: "", content: "", tags: "" });
  const [noteForm, setNoteForm] = useState({ title: "", content: "" });
  const [digest, setDigest] = useState("");

  async function refresh() {
    const data = await api<{ agent: Agent; memories: Memory[]; knowledge: Knowledge[]; commits: Commit[] }>(
      `/api/agents/${slug}?include_archived=${includeArchived}`,
    );
    setAgent(data.agent);
    setMemories(data.memories);
    setKnowledge(data.knowledge);
    setCommits(data.commits);
    setPersona(data.agent.persona);
    setSkillsText(JSON.stringify(data.agent.skills, null, 2));
    setDigest(data.agent.handoffSummary);
  }

  useEffect(() => {
    void refresh().catch((err) => setError(err instanceof Error ? err.message : "加载失败"));
  }, [slug, includeArchived]);

  const visibleMemories = useMemo(
    () => memories.filter((item) => item.scope === memoryScope && (includeArchived || !item.isArchived)),
    [memories, memoryScope, includeArchived],
  );

  async function savePersona(event: FormEvent) {
    event.preventDefault();
    if (!agent) return;
    setError("");
    try {
      const skills = JSON.parse(skillsText) as Skill[];
      await api("/api/agents", {
        method: "POST",
        body: JSON.stringify({
          slug: agent.slug,
          name: agent.name,
          description: agent.description,
          category: agent.category,
          tags: agent.tags,
          visibility: agent.visibility,
          persona,
          skills,
          message: commitMessage,
        }),
      });
      setMessage("已提交新版本");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    }
  }

  async function rollback(commitId: string) {
    await api(`/api/agents/${slug}/rollback`, { method: "POST", body: JSON.stringify({ commitId }) });
    setMessage("已回滚并生成新提交");
    await refresh();
  }

  async function addMemory(event: FormEvent) {
    event.preventDefault();
    await api(`/api/agents/${slug}/memories`, {
      method: "POST",
      body: JSON.stringify({
        title: memoryForm.title,
        content: memoryForm.content,
        scope: memoryScope,
        tags: memoryForm.tags.split(",").map((item) => item.trim()).filter(Boolean),
      }),
    });
    setMemoryForm({ title: "", content: "", tags: "" });
    await refresh();
  }

  async function addNote(event: FormEvent) {
    event.preventDefault();
    await api(`/api/agents/${slug}/knowledge`, {
      method: "POST",
      body: JSON.stringify(noteForm),
    });
    setNoteForm({ title: "", content: "" });
    await refresh();
  }

  async function uploadFile(file: File) {
    const form = new FormData();
    form.set("file", file);
    form.set("agent_slug", slug);
    if (file.type.startsWith("text/") || file.name.endsWith(".md") || file.name.endsWith(".csv") || file.name.endsWith(".txt")) {
      form.set("extracted_text", await file.text());
    }
    await api("/api/knowledge/upload", { method: "POST", body: form });
    await refresh();
  }

  async function archive(kind: "agent" | "memory" | "knowledge", id: string, archived: boolean) {
    await api("/api/archive", { method: "POST", body: JSON.stringify({ kind, id, archived }) });
    await refresh();
  }

  async function summarize() {
    const result = await api<{ summary: string }>(`/api/agents/${slug}/summarize`, { method: "POST" });
    setDigest(result.summary);
    await refresh();
  }

  async function exportAgent() {
    const data = await api(`/api/agents/${slug}/export`);
    await navigator.clipboard.writeText(JSON.stringify(data, null, 2));
    setMessage("已复制导出 JSON（不含私有记忆）");
  }

  if (!agent) return <div className="p-8 text-muted">{error || "加载中…"}</div>;

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to="/" className="text-sm text-accent">
            ← 返回工作台
          </Link>
          <h1 className="mt-2 text-2xl font-semibold">{agent.name}</h1>
          <p className="text-sm text-muted">
            {agent.slug} · {agent.category || "未分类"} · {agent.visibility === "shared" ? "共享" : "私有"}
            {agent.isArchived ? " · 已归档" : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="rounded-lg border border-line px-3 py-2 text-sm" onClick={() => void exportAgent()}>
            导出（排除私有记忆）
          </button>
          <button className="rounded-lg border border-line px-3 py-2 text-sm" onClick={() => void archive("agent", agent.id, !agent.isArchived)}>
            {agent.isArchived ? "取消归档" : "归档 Agent"}
          </button>
        </div>
      </div>

      {error ? <div className="text-sm text-red-600">{error}</div> : null}
      {message ? <div className="text-sm text-accent">{message}</div> : null}

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["persona", "Persona 与技能"],
            ["history", "版本历史"],
            ["knowledge", "知识库"],
            ["memory", "记忆"],
            ["summary", "交接摘要"],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            className={`rounded-full px-3 py-1.5 text-sm ${tab === id ? "bg-accent text-white" : "bg-white border border-line"}`}
            onClick={() => {
              setTab(id);
              setMessage("");
              setError("");
            }}
          >
            {label}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" checked={includeArchived} onChange={(e) => setIncludeArchived(e.target.checked)} />
          显示已归档
        </label>
      </div>

      {tab === "persona" ? (
        <form onSubmit={savePersona} className="space-y-3 rounded-2xl border border-line bg-white p-5">
          <textarea className="min-h-48 w-full rounded-lg border border-line px-3 py-2" value={persona} onChange={(e) => setPersona(e.target.value)} />
          <textarea className="min-h-40 w-full rounded-lg border border-line px-3 py-2 font-mono text-sm" value={skillsText} onChange={(e) => setSkillsText(e.target.value)} />
          <input className="w-full rounded-lg border border-line px-3 py-2" value={commitMessage} onChange={(e) => setCommitMessage(e.target.value)} />
          <button className="rounded-lg bg-accent px-4 py-2 text-white">提交新版本</button>
        </form>
      ) : null}

      {tab === "history" ? (
        <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
          <div className="space-y-2">
            {commits.map((commit) => (
              <button key={commit.id} className="block w-full rounded-xl border border-line bg-white p-3 text-left" onClick={() => setSelectedCommit(commit)}>
                <div className="text-sm font-medium">{commit.message}</div>
                <div className="text-xs text-muted">
                  {new Date(commit.createdAt).toLocaleString("zh-CN")} · {formatBytes(commit.originalBytes)} → {formatBytes(commit.compressedBytes)}
                </div>
              </button>
            ))}
          </div>
          <div className="rounded-2xl border border-line bg-white p-5">
            {selectedCommit ? (
              <>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="font-semibold">与当前版本对比</h2>
                  <button className="rounded-lg bg-accent px-3 py-1.5 text-sm text-white" onClick={() => void rollback(selectedCommit.id)}>
                    一键回滚
                  </button>
                </div>
                <DiffBlock title="Persona" before={selectedCommit.persona} after={agent.persona} />
                <DiffBlock title="Skills" before={JSON.stringify(selectedCommit.skills, null, 2)} after={JSON.stringify(agent.skills, null, 2)} />
              </>
            ) : (
              <div className="text-sm text-muted">选择一条提交查看差异并回滚。</div>
            )}
          </div>
        </div>
      ) : null}

      {tab === "knowledge" ? (
        <div className="space-y-4">
          <div className="rounded-2xl border border-line bg-white p-5">
            <h2 className="mb-3 font-semibold">上传文件</h2>
            <input
              type="file"
              accept=".pdf,.docx,.xlsx,.csv,.md,.txt,.markdown"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void uploadFile(file);
              }}
            />
            <p className="mt-2 text-xs text-muted">支持 PDF、DOCX、XLSX/CSV、Markdown、TXT。大文件写入 Storage，正文分块后可检索。</p>
          </div>
          <form onSubmit={addNote} className="rounded-2xl border border-line bg-white p-5">
            <h2 className="mb-3 font-semibold">添加笔记</h2>
            <input className="mb-2 w-full rounded-lg border border-line px-3 py-2" placeholder="标题" value={noteForm.title} onChange={(e) => setNoteForm({ ...noteForm, title: e.target.value })} />
            <textarea className="mb-2 min-h-28 w-full rounded-lg border border-line px-3 py-2" placeholder="正文" value={noteForm.content} onChange={(e) => setNoteForm({ ...noteForm, content: e.target.value })} />
            <button className="rounded-lg bg-accent px-4 py-2 text-white">保存笔记</button>
          </form>
          <div className="space-y-3">
            {knowledge.map((item) => (
              <article key={item.id} className="rounded-2xl border border-line bg-white p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-medium">{item.title}</div>
                    <div className="text-xs text-muted">
                      {item.sourceType} · 原文 {formatBytes(item.originalBytes)} · 压缩后 {formatBytes(item.compressedBytes)}
                    </div>
                  </div>
                  <button className="text-sm text-accent" onClick={() => void archive("knowledge", item.id, !item.isArchived)}>
                    {item.isArchived ? "取消归档" : "归档"}
                  </button>
                </div>
                <pre className="mt-3 max-h-48 overflow-auto whitespace-pre-wrap text-sm text-muted">{item.content}</pre>
              </article>
            ))}
          </div>
        </div>
      ) : null}

      {tab === "memory" ? (
        <div className="space-y-4">
          <div className="flex gap-2">
            <button className={`rounded-full px-3 py-1.5 text-sm ${memoryScope === "shared" ? "bg-accent text-white" : "border border-line bg-white"}`} onClick={() => setMemoryScope("shared")}>
              共享记忆
            </button>
            <button className={`rounded-full px-3 py-1.5 text-sm ${memoryScope === "private" ? "bg-accent text-white" : "border border-line bg-white"}`} onClick={() => setMemoryScope("private")}>
              私有记忆
            </button>
          </div>
          <form onSubmit={addMemory} className="rounded-2xl border border-line bg-white p-5">
            <input className="mb-2 w-full rounded-lg border border-line px-3 py-2" placeholder="标题" value={memoryForm.title} onChange={(e) => setMemoryForm({ ...memoryForm, title: e.target.value })} />
            <textarea className="mb-2 min-h-28 w-full rounded-lg border border-line px-3 py-2" placeholder="内容" value={memoryForm.content} onChange={(e) => setMemoryForm({ ...memoryForm, content: e.target.value })} />
            <input className="mb-2 w-full rounded-lg border border-line px-3 py-2" placeholder="标签，逗号分隔" value={memoryForm.tags} onChange={(e) => setMemoryForm({ ...memoryForm, tags: e.target.value })} />
            <button className="rounded-lg bg-accent px-4 py-2 text-white">写入{memoryScope === "shared" ? "共享" : "私有"}记忆</button>
          </form>
          {visibleMemories.map((memory) => (
            <article key={memory.id} className="rounded-2xl border border-line bg-white p-4">
              <div className="flex items-start justify-between">
                <div>
                  <div className="font-medium">{memory.title}</div>
                  <div className="text-xs text-muted">
                    {memory.scope === "shared" ? "共享" : "私有"} · {formatBytes(memory.originalBytes)} → {formatBytes(memory.compressedBytes)}
                  </div>
                </div>
                <button className="text-sm text-accent" onClick={() => void archive("memory", memory.id, !memory.isArchived)}>
                  {memory.isArchived ? "取消归档" : "归档"}
                </button>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm text-muted">{memory.content}</p>
            </article>
          ))}
        </div>
      ) : null}

      {tab === "summary" ? (
        <div className="rounded-2xl border border-line bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Handoff Summary</h2>
            <button className="rounded-lg bg-accent px-3 py-1.5 text-sm text-white" onClick={() => void summarize()}>
              重新汇总
            </button>
          </div>
          <pre className="whitespace-pre-wrap text-sm">{digest || "尚未生成交接摘要。"}</pre>
        </div>
      ) : null}
    </div>
  );
}

function DiffBlock({ title, before, after }: { title: string; before: string; after: string }) {
  const beforeLines = before.split("\n");
  const afterLines = after.split("\n");
  const max = Math.max(beforeLines.length, afterLines.length);
  return (
    <div className="mb-4">
      <div className="mb-2 text-sm font-medium">{title}</div>
      <div className="overflow-auto rounded-xl bg-paper p-3 font-mono text-xs">
        {Array.from({ length: max }).map((_, index) => {
          const left = beforeLines[index];
          const right = afterLines[index];
          if (left === right) return <div key={index}>{left}</div>;
          return (
            <div key={index}>
              {left !== undefined ? <div className="bg-red-50 text-red-700">- {left}</div> : null}
              {right !== undefined ? <div className="bg-emerald-50 text-emerald-700">+ {right}</div> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
