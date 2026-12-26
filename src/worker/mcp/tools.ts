export const MCP_TOOLS = [
  {
    name: "list_agents",
    description: "列出当前用户的 Agent 仓库。默认排除已归档项；传入 include_archived=true 可包含归档。",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string", description: "按分类过滤" },
        tag: { type: "string", description: "按标签过滤" },
        query: { type: "string", description: "名称/描述关键词" },
        include_archived: { type: "boolean", description: "是否包含已归档 Agent" },
      },
    },
  },
  {
    name: "push_agent",
    description: "从源平台推送 Agent（类似 git push）。会保存与目标平台无关的规范快照：名称、描述、人设、skills、共享记忆、知识与来源元数据。不要传入密钥或凭据。",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string" },
        name: { type: "string" },
        description: { type: "string" },
        category: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
        visibility: { type: "string", enum: ["private", "shared"] },
        persona: { type: "string", description: "系统指令 / 人设" },
        skills: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              description: { type: "string" },
              instructions: { type: "string" },
            },
          },
        },
        source_platform: { type: "string", description: "来源平台，如 grok、claude、chatgpt、cursor" },
        source_model: { type: "string" },
        source_agent_id: { type: "string" },
        shared_memories: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              content: { type: "string" },
              tags: { type: "array", items: { type: "string" } },
              category: { type: "string" },
            },
          },
        },
        knowledge: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              content: { type: "string" },
              tags: { type: "array", items: { type: "string" } },
              category: { type: "string" },
              source_type: { type: "string" },
            },
          },
        },
        limits: { type: "array", items: { type: "string" }, description: "源平台无法导出的内容说明" },
        message: { type: "string", description: "提交说明" },
      },
      required: ["name"],
    },
  },
  {
    name: "pull_agent",
    description: "拉取 Agent。返回推送时保存的规范快照 canonical（不随目标平台改写），以及 target_model 对应的适配视图。",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string" },
        target_model: { type: "string", enum: ["claude", "gpt", "gemini", "cursor", "generic"] },
      },
      required: ["slug"],
    },
  },
  {
    name: "commit_memory",
    description: "写入一条记忆。scope=shared 随仓库同步；scope=private 仅本人可见，分享/导出/复刻时自动排除。",
    inputSchema: {
      type: "object",
      properties: {
        agent_slug: { type: "string" },
        title: { type: "string" },
        content: { type: "string" },
        scope: { type: "string", enum: ["shared", "private"] },
        tags: { type: "array", items: { type: "string" } },
        category: { type: "string" },
      },
      required: ["agent_slug", "title", "content"],
    },
  },
  {
    name: "search_knowledge",
    description: "检索知识库与记忆。默认使用 Postgres 全文检索（本地演示为关键词检索）；配置 embedding key 后可语义搜索。",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        agent_slug: { type: "string" },
        include_archived: { type: "boolean" },
        limit: { type: "number" },
      },
      required: ["query"],
    },
  },
  {
    name: "expand_detail",
    description: "按需展开完整原文。kind 为 memory | knowledge | commit | agent。",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["memory", "knowledge", "commit", "agent"] },
        id: { type: "string" },
      },
      required: ["kind", "id"],
    },
  },
  {
    name: "archive_item",
    description: "归档或取消归档 Agent / 记忆 / 知识条目。归档后默认召回会排除，但仍可通过 include_archived 检索。",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["agent", "memory", "knowledge"] },
        id: { type: "string" },
        archived: { type: "boolean", description: "true 归档，false 取消归档" },
      },
      required: ["kind", "id"],
    },
  },
  {
    name: "summarize_agent",
    description: "生成单 Agent 交接摘要，或某个分类下活跃 Agent 的汇总 digest。",
    inputSchema: {
      type: "object",
      properties: {
        agent_slug: { type: "string" },
        category: { type: "string" },
      },
    },
  },
  {
    name: "save_note",
    description: "把有价值的回答或推导保存到学术笔记库。支持文件夹、标签、引用、可见性，并自动 gzip 压缩正文。",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        content: { type: "string" },
        folder: { type: "string", description: "层级路径，如 论文精读/LLM 或 数学推导" },
        tags: { type: "array", items: { type: "string" } },
        citation_ref: { type: "string", description: "论文标题 / DOI / URL" },
        visibility: { type: "string", enum: ["private", "shared"] },
        source_platform: { type: "string" },
        source_model: { type: "string" },
        source_agent_id: { type: "string" },
        starred: { type: "boolean" },
      },
      required: ["title", "content"],
    },
  },
  {
    name: "search_notes",
    description: "按关键词、文件夹、标签、星标检索笔记。默认排除已归档笔记。",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        folder: { type: "string" },
        tag: { type: "string" },
        starred: { type: "boolean" },
        include_archived: { type: "boolean" },
      },
    },
  },
  {
    name: "get_note",
    description: "解压并返回笔记全文、元数据与反向链接。可用 id、slug 或标题定位。",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        slug: { type: "string" },
        title: { type: "string" },
      },
    },
  },
] as const;
