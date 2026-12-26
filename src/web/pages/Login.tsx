import { type FormEvent, useState } from "react";
import { signIn, signUp } from "../api";
import { StarMark } from "../components/StarMark";

export function LoginPage({ onAuthed }: { onAuthed: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (mode === "login") await signIn(email, password);
      else await signUp(email, password);
      onAuthed();
    } catch (err) {
      setError(err instanceof Error ? err.message : "登录失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen place-items-center px-4">
      <form onSubmit={onSubmit} className="w-full max-w-md rounded-2xl border border-line bg-white p-8 shadow-sm">
        <div className="mb-6">
          <div className="mb-3"><StarMark size={48} /></div>
          <div className="text-sm text-accent">athelenena</div>
          <h1 className="mt-1 text-2xl font-semibold">{mode === "login" ? "登录 Agent 仓库" : "创建账号"}</h1>
          <p className="mt-2 text-sm text-muted">使用 Supabase Auth 登录后，即可管理 Agent、记忆与知识库。</p>
        </div>
        <label className="mb-3 block text-sm">
          邮箱
          <input className="mt-1 w-full rounded-lg border border-line px-3 py-2" value={email} onChange={(e) => setEmail(e.target.value)} type="email" required />
        </label>
        <label className="mb-4 block text-sm">
          密码
          <input className="mt-1 w-full rounded-lg border border-line px-3 py-2" value={password} onChange={(e) => setPassword(e.target.value)} type="password" required minLength={6} />
        </label>
        {error ? <div className="mb-3 text-sm text-red-600">{error}</div> : null}
        <button disabled={busy} className="w-full rounded-lg bg-accent px-4 py-2.5 text-white disabled:opacity-60">
          {busy ? "处理中…" : mode === "login" ? "登录" : "注册"}
        </button>
        <button type="button" className="mt-3 w-full text-sm text-muted" onClick={() => setMode(mode === "login" ? "signup" : "login")}>
          {mode === "login" ? "没有账号？注册" : "已有账号？登录"}
        </button>
      </form>
    </div>
  );
}
