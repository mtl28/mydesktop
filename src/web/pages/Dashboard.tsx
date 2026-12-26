import { type FormEvent, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, formatBytes } from "../api";

interface Agent {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  visibility: "private" | "shared";
  isArchived: boolean;
  updatedAt: string;
}

interface Stats {
  activeAgents: number;
  archivedAgents: number;
  memoryCount: number;
  knowledgeCount: number;
  compression: { originalBytes: number; compressedBytes: number; savedBytes: number; savedRatio: number };
}

interface Category {
  id: string;
  name: string;
}

export function DashboardPage() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [category, setCategory] = useState("");
  const [tag, setTag] = useState("");
  const [query, setQuery] = useState("");
  const [archived, setArchived] = useState(false);
  const [digest, setDigest] = useState("");
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: "", slug: "", category: "通用", description: "", persona: "" });

  const tags = useMemo(() => [...new Set(agents.flatMap((agent) => agent.tags))], [agents]);

  async function refresh() {
    const params = new URLSearchParams();
    if (category) params.set("category", category);
    if (tag) params.set("tag", tag);
    if (query) params.set("query", query);
    if (archived) params.set("include_archived", "true");
    const [agentRes, statsRes, categoryRes] = await Promise.all([
      api<{ agents: Agent[] }>(`/api/agents?${params.toString()}`),
      api<Stats>("/api/stats"),
      api<Category[]>("/api/categories"),
    ]);
    setAgents(archived ? agentRes.agents.filter((agent) => agent.isArchived) : agentRes.agents);
    setStats(statsRes);
    setCategories(categoryRes);
  }

  useEffect(() => {
    void refresh().catch((err) => setError(err instanceof Error ? err.message : "加载失败"));
  }, [category, tag, query, archived]);

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    setCreating(true);
    setError("");
    try {
      await api("/api/agents", {
        method: "POST",
        body: JSON.stringify({
          name: form.name,
          slug: form.slug || undefined,
          category: form.category,
          description: form.description,
          persona: form.persona,
          message: "Create agent from Web UI",
        }),
      });
      setForm({ name: "", slug: "", category: "通用", description: "", persona: "" });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "创建失败");
    } finally {
      setCreating(false);
    }
  }

  async function loadDigest() {
    const result = await api<{ digest: string }>("/api/digest", {
      method: "POST",
      body: JSON.stringify({ category }),
    });
    setDigest(result.digest);
  }

  return (
    <div className="mx-auto grid max-w-7xl gap-6 px-4 py-6 lg:grid-cols-[240px_1fr]">
      <aside className="space-y-4">
        <section className="rounded-2xl border border-line bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold">分类</h2>
          <button className={sideClass(!category)} onClick={() => setCategory("")}>
            全部
          </button>
          {categories.map((item) => (
            <button key={item.id} className={sideClass(category === item.name)} onClick={() => setCategory(item.name)}>
              {item.name}
            </button>
          ))}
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
          <h2 className="mb-3 text-sm font-semibold">状态</h2>
          <div className="flex gap-2">
            <button className={chipClass(!archived)} onClick={() => setArchived(false)}>
              活跃
            </button>
            <button className={chipClass(archived)} onClick={() => setArchived(true)}>
              已归档
            </button>
          </div>
        </section>
      </aside>

      <main className="space-y-6">
        {stats ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="活跃 Agent" value={String(stats.activeAgents)} />
            <StatCard label="已归档 Agent" value={String(stats.archivedAgents)} />
            <StatCard label="记忆 / 知识" value={`${stats.memoryCount} / ${stats.knowledgeCount}`} />
            <StatCard
              label="压缩节省"
              value={formatBytes(stats.compression.savedBytes)}
              hint={`${formatBytes(stats.compression.originalBytes)} → ${formatBytes(stats.compression.compressedBytes)}`}
            />
          </div>
        ) : null}

        <section className="rounded-2xl border border-line bg-white p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Agent 仓库</h2>
            <div className="flex gap-2">
              <input
                className="rounded-lg border border-line px-3 py-2 text-sm"
                placeholder="搜索名称或描述"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <button className="rounded-lg border border-line px-3 py-2 text-sm" onClick={() => void loadDigest()}>
                分类汇总
              </button>
            </div>
          </div>
          {error ? <div className="mb-3 text-sm text-red-600">{error}</div> : null}
          {digest ? <pre className="mb-4 whitespace-pre-wrap rounded-xl bg-paper p-4 text-sm">{digest}</pre> : null}
          <div className="grid gap-3 md:grid-cols-2">
            {agents.map((agent) => (
              <Link key={agent.id} to={`/agents/${agent.slug}`} className="rounded-xl border border-line p-4 hover:border-accent">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-medium">{agent.name}</div>
                    <div className="text-xs text-muted">{agent.slug}</div>
                  </div>
                  <span className="rounded-full bg-paper px-2 py-1 text-xs">{agent.visibility === "shared" ? "共享" : "私有"}</span>
                </div>
                <p className="mt-2 line-clamp-2 text-sm text-muted">{agent.description || "暂无描述"}</p>
                <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted">
                  <span>{agent.category || "未分类"}</span>
                  {agent.tags.map((item) => (
                    <span key={item} className="rounded-full bg-accent-soft px-2 py-0.5 text-accent">
                      {item}
                    </span>
                  ))}
                </div>
              </Link>
            ))}
            {!agents.length ? <div className="text-sm text-muted">还没有 Agent。先在下方创建一个，或通过 MCP `push_agent` 推送。</div> : null}
          </div>
        </section>

        <section className="rounded-2xl border border-line bg-white p-5">
          <h2 className="mb-4 text-lg font-semibold">新建 Agent</h2>
          <form onSubmit={onCreate} className="grid gap-3 md:grid-cols-2">
            <input className="rounded-lg border border-line px-3 py-2" placeholder="名称" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <input className="rounded-lg border border-line px-3 py-2" placeholder="slug（可选）" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} />
            <input className="rounded-lg border border-line px-3 py-2" placeholder="分类" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
            <input className="rounded-lg border border-line px-3 py-2 md:col-span-2" placeholder="描述" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            <textarea className="min-h-28 rounded-lg border border-line px-3 py-2 md:col-span-2" placeholder="Persona / 系统指令" value={form.persona} onChange={(e) => setForm({ ...form, persona: e.target.value })} />
            <button disabled={creating} className="rounded-lg bg-accent px-4 py-2 text-white md:col-span-2">
              {creating ? "创建中…" : "创建并提交初始版本"}
            </button>
          </form>
        </section>
      </main>
    </div>
  );
}

function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4">
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-1 text-2xl font-semibold">{value}</div>
      {hint ? <div className="mt-1 text-xs text-muted">{hint}</div> : null}
    </div>
  );
}

function sideClass(active: boolean) {
  return `mb-1 block w-full rounded-lg px-3 py-2 text-left text-sm ${active ? "bg-accent text-white" : "hover:bg-paper"}`;
}

function chipClass(active: boolean) {
  return `rounded-full px-3 py-1 text-xs ${active ? "bg-accent text-white" : "bg-paper text-muted"}`;
}
