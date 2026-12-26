import { useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { currentSession, loadConfig, type AppConfig } from "./api";
import { Layout } from "./components/Layout";
import { AgentWorkspacePage } from "./pages/AgentWorkspace";
import { ChatWorkbenchPage } from "./pages/ChatWorkbench";
import { DashboardPage } from "./pages/Dashboard";
import { LoginPage } from "./pages/Login";
import { McpConnectPage } from "./pages/McpConnect";
import { ModelsPage } from "./pages/Models";
import { NotesVaultPage } from "./pages/NotesVault";

export function App() {
  const [ready, setReady] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [config, setConfig] = useState<AppConfig | null>(null);

  useEffect(() => {
    void (async () => {
      const cfg = await loadConfig();
      setConfig(cfg);
      const session = await currentSession();
      setAuthed(Boolean(session) || cfg.demoMode);
      setReady(true);
    })();
  }, []);

  if (!ready || !config) {
    return <div className="grid min-h-screen place-items-center text-muted">正在加载 athelenena…</div>;
  }

  return (
    <Routes>
      <Route path="/login" element={authed ? <Navigate to="/" replace /> : <LoginPage onAuthed={() => setAuthed(true)} />} />
      <Route
        path="/"
        element={
          authed ? (
            <Layout demoMode={config.demoMode} onSignedOut={() => setAuthed(false)} />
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
        <Route path="mcp" element={<McpConnectPage publicOrigin={config.publicOrigin} />} />
      </Route>
    </Routes>
  );
}
