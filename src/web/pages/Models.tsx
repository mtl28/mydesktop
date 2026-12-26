import { type FormEvent, useEffect, useState } from "react";
import { api } from "../api";

interface Preset {
  preset: string;
  label: string;
  baseUrl: string;
  defaultModel: string;
}

interface Provider {
  id: string;
  preset: string;
  displayName: string;
  baseUrl: string;
  modelId: string;
  apiKeyMasked: string;
  hasApiKey: boolean;
  isDemo: boolean;
}

const emptyForm = {
  id: "",
  preset: "openai",
  displayName: "OpenAI",
  baseUrl: "https://api.openai.com/v1",
  apiKey: "",
  modelId: "gpt-4.1-mini",
};

export function ModelsPage() {
  const [presets, setPresets] = useState<Preset[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function refresh() {
    const [presetRes, providerRes] = await Promise.all([
      api<{ presets: Preset[] }>("/api/providers/presets"),
      api<{ providers: Provider[] }>("/api/providers"),
    ]);
    setPresets(presetRes.presets);
    setProviders(providerRes.providers);
  }

  useEffect(() => {
    void refresh().catch((err) => setError(err instanceof Error ? err.message : "加载失败"));
  }, []);

  function applyPreset(preset: string) {
    const info = presets.find((item) => item.preset === preset);
    setForm({
      ...form,
      preset,
      displayName: info?.label ?? preset,
      baseUrl: info?.baseUrl ?? "",
      modelId: info?.defaultModel ?? "",
    });
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setMessage("");
    try {
      await api("/api/providers", {
        method: "POST",
        body: JSON.stringify({
          id: form.id || undefined,
          preset: form.preset,
          displayName: form.displayName,
          baseUrl: form.baseUrl,
          apiKey: form.apiKey,
          modelId: form.modelId,
        }),
      });
      setForm(emptyForm);
      setMessage("已保存。API Key 只会以掩码形式返回。");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 px-4 py-6">
      <div>
        <h1 className="text-2xl font-semibold">模型配置</h1>
        <p className="mt-2 text-sm text-muted">使用你自己的 API Key（BYOK）。保存后接口只返回掩码，不会把原始密钥送回浏览器。演示模型无需 Key，可直接试用对话工作台。</p>
      </div>
      {error ? <div className="text-sm text-red-600">{error}</div> : null}
      {message ? <div className="text-sm text-accent">{message}</div> : null}

      <section className="rounded-2xl border border-line bg-white p-5">
        <h2 className="mb-3 font-semibold">已配置模型</h2>
        <div className="space-y-2">
          {providers.map((provider) => (
            <div key={provider.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line px-3 py-3">
              <div>
                <div className="font-medium">{provider.displayName}</div>
                <div className="text-xs text-muted">
                  {provider.preset} · {provider.modelId}
                  {provider.isDemo ? " · 无需 API Key" : ` · ${provider.apiKeyMasked || "未配置 Key"}`}
                </div>
              </div>
              {!provider.isDemo ? (
                <div className="flex gap-2 text-sm">
                  <button
                    className="text-accent"
                    onClick={() =>
                      setForm({
                        id: provider.id,
                        preset: provider.preset,
                        displayName: provider.displayName,
                        baseUrl: provider.baseUrl,
                        apiKey: "",
                        modelId: provider.modelId,
                      })
                    }
                  >
                    编辑
                  </button>
                  <button
                    className="text-red-600"
                    onClick={() => {
                      void api(`/api/providers/${provider.id}`, { method: "DELETE" }).then(refresh);
                    }}
                  >
                    删除
                  </button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </section>

      <form onSubmit={onSubmit} className="space-y-3 rounded-2xl border border-line bg-white p-5">
        <h2 className="font-semibold">{form.id ? "更新模型" : "添加模型"}</h2>
        <div className="flex flex-wrap gap-2">
          {presets.map((preset) => (
            <button key={preset.preset} type="button" className={`rounded-full px-3 py-1 text-xs ${form.preset === preset.preset ? "bg-accent text-white" : "bg-paper text-muted"}`} onClick={() => applyPreset(preset.preset)}>
              {preset.label}
            </button>
          ))}
        </div>
        <input className="w-full rounded-lg border border-line px-3 py-2" placeholder="显示名称" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
        <input className="w-full rounded-lg border border-line px-3 py-2" placeholder="base_url" value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} />
        <input className="w-full rounded-lg border border-line px-3 py-2" placeholder="model_id" value={form.modelId} onChange={(e) => setForm({ ...form, modelId: e.target.value })} />
        <input className="w-full rounded-lg border border-line px-3 py-2" placeholder={form.id ? "API Key（留空则保持原密钥）" : "API Key"} value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} type="password" />
        <button className="rounded-lg bg-accent px-4 py-2 text-white">保存配置</button>
      </form>
    </div>
  );
}
