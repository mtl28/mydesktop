import { type FormEvent, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, getAccessToken } from "../api";

interface Agent {
  id: string;
  slug: string;
  name: string;
}

interface Provider {
  id: string;
  displayName: string;
  modelId: string;
  isDemo: boolean;
}

interface Session {
  id: string;
  title: string;
  agentId: string | null;
  providerId: string;
  modelId: string;
  isArchived: boolean;
  originalBytes: number;
  compressedBytes: number;
}

interface Message {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  modelId: string | null;
}

export function ChatWorkbenchPage() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionId, setSessionId] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [agentSlug, setAgentSlug] = useState("");
  const [providerId, setProviderId] = useState("demo");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [noteDraft, setNoteDraft] = useState<{
    title: string;
    content: string;
    folder: string;
    tags: string;
    citationRef: string;
    sourceModel: string;
  } | null>(null);

  const current = useMemo(() => sessions.find((item) => item.id === sessionId) ?? null, [sessions, sessionId]);

  async function refreshLists() {
    const [agentRes, providerRes, sessionRes] = await Promise.all([
      api<{ agents: Agent[] }>("/api/agents"),
      api<{ providers: Provider[] }>("/api/providers"),
      api<{ sessions: Session[] }>(`/api/chat/sessions?include_archived=${includeArchived}`),
    ]);
    setAgents(agentRes.agents);
    setProviders(providerRes.providers);
    setSessions(sessionRes.sessions);
    if (!sessionId && sessionRes.sessions[0]) setSessionId(sessionRes.sessions[0].id);
  }

  async function loadSession(id: string) {
    const data = await api<{ session: Session; messages: Message[]; agent: Agent | null }>(`/api/chat/sessions/${id}`);
    setSessionId(id);
    setMessages(data.messages.filter((item) => item.role !== "system"));
    setProviderId(data.session.providerId);
    setAgentSlug(data.agent?.slug ?? "");
  }

  useEffect(() => {
    void refreshLists().catch((err) => setError(err instanceof Error ? err.message : "加载失败"));
  }, [includeArchived]);

  useEffect(() => {
    if (sessionId) void loadSession(sessionId).catch((err) => setError(err instanceof Error ? err.message : "加载对话失败"));
  }, [sessionId]);

  async function createSession() {
    const data = await api<{ session: Session }>("/api/chat/sessions", {
      method: "POST",
      body: JSON.stringify({ agentSlug: agentSlug || undefined, providerId }),
    });
    await refreshLists();
    setSessionId(data.session.id);
  }

  async function switchProvider(nextId: string) {
    setProviderId(nextId);
    if (!sessionId) return;
    await api(`/api/chat/sessions/${sessionId}`, { method: "PATCH", body: JSON.stringify({ providerId: nextId }) });
  }

  async function switchAgent(nextSlug: string) {
    setAgentSlug(nextSlug);
    if (!sessionId) return;
    await api(`/api/chat/sessions/${sessionId}`, { method: "PATCH", body: JSON.stringify({ agentSlug: nextSlug || null }) });
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");
    if (current?.isArchived) {
      setError("对话已归档，请先取消归档");
      setBusy(false);
      return;
    }
    try {
      let id = sessionId;
      if (!id) {
        const created = await api<{ session: Session }>("/api/chat/sessions", {
          method: "POST",
          body: JSON.stringify({ agentSlug: agentSlug || undefined, providerId }),
        });
        id = created.session.id;
        setSessionId(id);
      }
      const token = await getAccessToken();
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token && token !== "demo") headers.Authorization = `Bearer ${token}`;
      const response = await fetch(`/api/chat/sessions/${id}/messages`, {
        method: "POST",
        headers,
        body: JSON.stringify({ content: draft, providerId, stream: true }),
      });
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({}));
        throw new Error((data as { error?: string }).error || "发送失败");
      }
      setDraft("");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let assistant = "";
      const tempId = `stream-${Date.now()}`;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";
        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith("data:")) continue;
          const payload = JSON.parse(line.slice(5).trim()) as { type: string; text?: string; message?: Message; error?: string };
          if (payload.type === "user" && payload.message) {
            setMessages((prev) => [...prev, payload.message!]);
          }
          if (payload.type === "delta" && payload.text) {
            assistant += payload.text;
            setMessages((prev) => {
              const withoutTemp = prev.filter((item) => item.id !== tempId);
              return [...withoutTemp, { id: tempId, role: "assistant", content: assistant, modelId: providerId }];
            });
          }
          if (payload.type === "done" && payload.message) {
            setMessages((prev) => [...prev.filter((item) => item.id !== tempId), payload.message!]);
          }
          if (payload.type === "error") throw new Error(payload.error || "对话失败");
        }
      }
      await refreshLists();
    } catch (err) {
      setError(err instanceof Error ? err.message : "发送失败");
    } finally {
      setBusy(false);
    }
  }

  async function saveMemory(messageId: string, scope: "shared" | "private") {
    setNotice("");
    await api(`/api/chat/sessions/${sessionId}/memory`, {
      method: "POST",
      body: JSON.stringify({ messageId, scope }),
    });
    setNotice(scope === "private" ? "已写入私有记忆" : "已写入共享记忆");
  }

  async function updateHandoff() {
    setNotice("");
    await api(`/api/chat/sessions/${sessionId}/handoff`, { method: "POST" });
    setNotice("已根据对话更新交接摘要");
  }

  function openNoteCapture(message: Message) {
    const provider = providers.find((item) => item.id === providerId);
    setNoteDraft({
      title: message.content.replace(/\s+/g, " ").slice(0, 32) || "对话笔记",
      content: message.content,
      folder: "论文精读/LLM",
      tags: "chat, capture",
      citationRef: "",
      sourceModel: message.modelId || provider?.modelId || "demo-mock",
    });
  }

  async function saveCapturedNote(event: FormEvent) {
    event.preventDefault();
    if (!noteDraft) return;
    const agent = agents.find((item) => item.slug === agentSlug);
    await api("/api/notes", {
      method: "POST",
      body: JSON.stringify({
        title: noteDraft.title,
        content: noteDraft.content,
        folder: noteDraft.folder,
        tags: noteDraft.tags.split(",").map((item) => item.trim()).filter(Boolean),
        citationRef: noteDraft.citationRef,
        sourcePlatform: "athelenena",
        sourceModel: noteDraft.sourceModel,
        sourceAgentId: agent?.id ?? null,
      }),
    });
    setNoteDraft(null);
    setNotice("已记为笔记");
  }

  async function archiveCurrent() {
    if (!current) return;
    await api(`/api/chat/sessions/${current.id}/archive`, {
      method: "POST",
      body: JSON.stringify({ archived: !current.isArchived }),
    });
    setNotice(current.isArchived ? "已取消归档" : "已归档并压缩对话");
    await refreshLists();
  }

  return (
    <div className="mx-auto grid max-w-7xl gap-4 px-4 py-6 lg:grid-cols-[260px_1fr]">
      <aside className="space-y-3 rounded-2xl border border-line bg-white p-4">
        <button className="w-full rounded-lg bg-accent px-3 py-2 text-sm text-white" onClick={() => void createSession()}>
          新对话
        </button>
        <label className="flex items-center gap-2 text-xs text-muted">
          <input type="checkbox" checked={includeArchived} onChange={(e) => setIncludeArchived(e.target.checked)} />
          显示已归档
        </label>
        <div className="space-y-2">
          {sessions.map((session) => (
            <button
              key={session.id}
              className={`block w-full rounded-xl border px-3 py-2 text-left text-sm ${session.id === sessionId ? "border-accent bg-accent-soft" : "border-line"}`}
              onClick={() => setSessionId(session.id)}
            >
              <div className="font-medium">{session.title}</div>
              <div className="text-xs text-muted">{session.isArchived ? `已归档 · ${session.originalBytes} B → ${session.compressedBytes} B` : session.modelId}</div>
            </button>
          ))}
        </div>
      </aside>

      <section className="flex min-h-[70vh] flex-col rounded-2xl border border-line bg-white">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-4">
          <select className="rounded-lg border border-line px-3 py-2 text-sm" value={agentSlug} onChange={(e) => void switchAgent(e.target.value)}>
            <option value="">普通对话（不挂载 Agent）</option>
            {agents.map((agent) => (
              <option key={agent.slug} value={agent.slug}>
                {agent.name}
              </option>
            ))}
          </select>
          <select className="rounded-lg border border-line px-3 py-2 text-sm" value={providerId} onChange={(e) => void switchProvider(e.target.value)}>
            {providers.map((provider) => (
              <option key={provider.id} value={provider.id}>
                {provider.displayName} · {provider.modelId}
              </option>
            ))}
          </select>
          <Link to="/models" className="text-sm text-accent">
            模型配置
          </Link>
          <div className="ml-auto flex flex-wrap gap-2">
            <button className="rounded-lg border border-line px-3 py-1.5 text-sm" onClick={() => void updateHandoff()} disabled={!sessionId || !agentSlug}>
              更新交接摘要
            </button>
            <button className="rounded-lg border border-line px-3 py-1.5 text-sm" onClick={() => void archiveCurrent()} disabled={!sessionId}>
              {current?.isArchived ? "取消归档" : "归档并压缩"}
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-auto p-4">
          {messages.map((message) => (
            <article key={message.id} className={`max-w-3xl rounded-2xl px-4 py-3 text-sm ${message.role === "user" ? "ml-auto bg-accent text-white" : "bg-paper"}`}>
              <div className="mb-1 text-xs opacity-70">{message.role === "user" ? "你" : message.modelId || "助手"}</div>
              <div className="whitespace-pre-wrap">{message.content}</div>
              {message.role !== "system" && sessionId ? (
                <div className="mt-2 flex flex-wrap gap-2 text-xs">
                  {agentSlug ? (
                    <>
                      <button className={message.role === "user" ? "underline" : "text-accent"} onClick={() => void saveMemory(message.id, "shared")}>
                        存为共享记忆
                      </button>
                      <button className={message.role === "user" ? "underline" : "text-accent"} onClick={() => void saveMemory(message.id, "private")}>
                        存为私有记忆
                      </button>
                    </>
                  ) : null}
                  {message.role === "assistant" ? (
                    <button className="text-accent" onClick={() => openNoteCapture(message)}>
                      记为笔记
                    </button>
                  ) : null}
                </div>
              ) : null}
            </article>
          ))}
          {!messages.length ? <div className="text-sm text-muted">选择 Agent 与模型后开始对话。演示模型无需 API Key。</div> : null}
        </div>

        {error ? <div className="px-4 text-sm text-red-600">{error}</div> : null}
        {notice ? <div className="px-4 text-sm text-accent">{notice}</div> : null}

        {noteDraft ? (
          <div className="fixed inset-0 z-30 grid place-items-center bg-black/30 p-4">
            <form onSubmit={(event) => void saveCapturedNote(event)} className="w-full max-w-lg space-y-3 rounded-2xl bg-white p-5 shadow-lg">
              <h2 className="text-lg font-semibold">记为笔记</h2>
              <input className="w-full rounded-lg border border-line px-3 py-2" value={noteDraft.title} onChange={(e) => setNoteDraft({ ...noteDraft, title: e.target.value })} />
              <input className="w-full rounded-lg border border-line px-3 py-2" placeholder="文件夹" value={noteDraft.folder} onChange={(e) => setNoteDraft({ ...noteDraft, folder: e.target.value })} />
              <input className="w-full rounded-lg border border-line px-3 py-2" placeholder="标签" value={noteDraft.tags} onChange={(e) => setNoteDraft({ ...noteDraft, tags: e.target.value })} />
              <input className="w-full rounded-lg border border-line px-3 py-2" placeholder="引用：论文 / DOI / URL" value={noteDraft.citationRef} onChange={(e) => setNoteDraft({ ...noteDraft, citationRef: e.target.value })} />
              <textarea className="min-h-32 w-full rounded-lg border border-line px-3 py-2 text-sm" value={noteDraft.content} onChange={(e) => setNoteDraft({ ...noteDraft, content: e.target.value })} />
              <div className="flex justify-end gap-2">
                <button type="button" className="rounded-lg border border-line px-3 py-2 text-sm" onClick={() => setNoteDraft(null)}>
                  取消
                </button>
                <button className="rounded-lg bg-accent px-3 py-2 text-sm text-white">保存到笔记库</button>
              </div>
            </form>
          </div>
        ) : null}

        <form onSubmit={send} className="border-t border-line p-4">
          <textarea className="min-h-24 w-full rounded-xl border border-line px-3 py-2" placeholder="输入消息" value={draft} onChange={(e) => setDraft(e.target.value)} disabled={Boolean(current?.isArchived)} />
          <button disabled={busy || Boolean(current?.isArchived)} className="mt-2 rounded-lg bg-accent px-4 py-2 text-white disabled:opacity-60">
            {busy ? "生成中…" : "发送"}
          </button>
        </form>
      </section>
    </div>
  );
}
