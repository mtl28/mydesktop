import { NavLink, Outlet } from "react-router-dom";
import { signOut } from "../api";

export function Layout({ demoMode, onSignedOut }: { demoMode: boolean; onSignedOut: () => void }) {
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-line bg-white/85 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-md border border-accent bg-accent-soft text-sm font-semibold text-accent">AH</div>
            <div>
              <div className="text-base font-semibold">athelenena</div>
              <div className="text-xs text-muted">~/agents · 跨平台同步中枢</div>
            </div>
          </div>
          <nav className="flex items-center gap-2 text-sm">
            <NavLink to="/" end className={navClass}>
              工作台
            </NavLink>
            <NavLink to="/chat" className={navClass}>
              对话工作台
            </NavLink>
            <NavLink to="/models" className={navClass}>
              模型配置
            </NavLink>
            <NavLink to="/notes" className={navClass}>
              笔记库
            </NavLink>
            <NavLink to="/mcp" className={navClass}>
              MCP 连接
            </NavLink>
            {demoMode ? <span className="rounded-full bg-accent-soft px-2 py-1 text-xs text-accent">演示模式</span> : null}
            {demoMode ? null : (
              <button
                className="rounded-lg border border-line px-3 py-1.5 text-muted hover:bg-paper"
                onClick={() => {
                  void signOut().then(onSignedOut);
                }}
              >
                退出
              </button>
            )}
          </nav>
        </div>
      </header>
      <Outlet />
    </div>
  );
}

function navClass({ isActive }: { isActive: boolean }) {
  return `rounded-lg px-3 py-1.5 ${isActive ? "bg-accent text-white" : "text-muted hover:bg-paper"}`;
}
