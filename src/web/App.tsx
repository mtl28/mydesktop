import { useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { currentSession, loadConfig, resetConfigCache, type AppConfig } from "./api";
import { Layout } from "./components/Layout";
import { AgentWorkspacePage } from "./pages/AgentWorkspace";
import { ChatWorkbenchPage } from "./pages/ChatWorkbench";
import { DashboardPage } from "./pages/Dashboard";
import { LoginPage } from "./pages/Login";
import { McpConnectPage } from "./pages/McpConnect";
import { ModelsPage } from "./pages/Models";
import { NotesVaultPage } from "./pages/NotesVault";
import { StarMark } from "./components/StarMark";

export function App() {
  const [ready, setReady] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [bootError, setBootError] = useState("");
  const [bootKey, setBootKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const cfg = await loadConfig();
        if (cancelled) return;
        setConfig(cfg);
        if (cfg.demoMode) {
          // The private host already requires a signed-in viewer before this page loads.
          setAuthed(true);
        } else {
          const session = await currentSession();
          setAuthed(Boolean(session));
        }
        setBootError("");
      } catch (error) {
        if (cancelled) return;
        setConfig(null);
        setAuthed(false);
        setBootError(error instanceof Error ? error.message : "启动失败");
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bootKey]);

  if (!ready) {
    return (
      <div className="grid min-h-screen place-items-center text-muted">
        <div className="flex items-center gap-3">
          <StarMark size={48} />
          <span>$ 正在加载 athelenena…</span>
        </div>
      </div>
    );
  }

  if (bootError || !config) {
    return (
      <div className="grid min-h-screen place-items-center px-4">
        <div className="w-full max-w-md rounded-2xl border border-line bg-white p-8 shadow-sm">
          <div className="mb-3"><StarMark size={48} /></div>
          <div className="text-sm text-accent">athelenena</div>
          <h1 className="mt-1 text-2xl font-semibold">无法完成启动</h1>
          <p className="mt-2 text-sm text-muted">{bootError || "应用配置不可用。"}</p>
          <button
            className="mt-5 w-full rounded-lg bg-accent px-4 py-2.5 text-white"
            onClick={() => {
              resetConfigCache();
              setReady(false);
              setBootError("");
              setBootKey((value) => value + 1);
            }}
          >
            重试
          </button>
        </div>
      </div>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={authed ? <Navigate to="/" replace /> : <LoginPage onAuthed={() => setAuthed(true)} />} />
      <Route
        path="/"
        element={
          authed ? (
            <Layout demoMode={config.demoMode} onSignedOut={() => setAuthed(false)} />
          ) : config.demoMode ? (
            <SignedOutDemo />
          ) : (
            <Navigate to="/login" replace />
          )
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="chat" element={<ChatWorkbenchPage />} />
        <Route path="models" element={<ModelsPage />} />
        <Route path="notes" element={<NotesVaultPage />} />
        <Route path="agents/:slug" element={<AgentWorkspacePage />} />
        <Route path="mcp" element={<Navigate to="/connect" replace />} />
        <Route path="connect" element={<McpConnectPage publicOrigin={config.publicOrigin} />} />
      </Route>
    </Routes>
  );
}

function SignedOutDemo() {
  return (
    <div className="grid min-h-screen place-items-center px-4">
      <div className="w-full max-w-md rounded-2xl border border-line bg-white p-8 shadow-sm">
        <div className="mb-3"><StarMark size={48} /></div>
        <div className="text-sm text-accent">athelenena</div>
        <h1 className="mt-1 text-2xl font-semibold">需要登录</h1>
        <p className="mt-2 text-sm text-muted">登录后即可使用你自己的演示数据。每位登录用户的 Agent、笔记和对话互相隔离。</p>
      </div>
    </div>
  );
}
