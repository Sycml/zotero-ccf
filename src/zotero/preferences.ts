/* Preference pane script for Zotero 10 isolated scope */

function getPlugin(): any {
  try {
    return (Zotero as any)?.OpenAlexCCF || Zotero.getMainWindow()?.Zotero?.OpenAlexCCF;
  } catch {
    return null;
  }
}

function getEl<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

const OpenAlexCCFPrefs = {
  _showingBound: false,

  init(): void {
    const rootEl = getEl("openalex-ccf-prefpane-root");
    if (rootEl && !this._showingBound) {
      this._showingBound = true;
      rootEl.addEventListener("showing", () => {
        this.refreshStats();
      });
    }
    this.refreshStats();
    const apiKeyInput = getEl<HTMLInputElement>("openalex-ccf-api-key");
    if (apiKeyInput) {
      apiKeyInput.value = String(
        Zotero.Prefs.get("extensions.openalex-ccf.apiKey", true) || "",
      );
    }
  },

  onApiKeyInput(): void {
    const input = getEl<HTMLInputElement>("openalex-ccf-api-key");
    if (!input) return;
    Zotero.Prefs.set("extensions.openalex-ccf.apiKey", input.value.trim(), true);
  },

  toggleApiKeyVisibility(): void {
    const input = getEl<HTMLInputElement>("openalex-ccf-api-key");
    const btn = getEl<any>("openalex-ccf-toggle-key-btn");
    if (!input || !btn) return;
    if (input.type === "password") {
      input.type = "text";
      btn.label = "隐藏";
    } else {
      input.type = "password";
      btn.label = "显示";
    }
  },

  async testConnection(): Promise<void> {
    const statusEl = getEl("openalex-ccf-connection-status");
    const btn = getEl<any>("openalex-ccf-test-btn");
    const input = getEl<HTMLInputElement>("openalex-ccf-api-key");
    const plugin = getPlugin();
    if (!statusEl || !plugin) return;

    if (btn) btn.disabled = true;
    statusEl.textContent = "正在检查 OpenAlex 连接与今日配额...";
    statusEl.className = "openalex-ccf-status";

    try {
      const status = await plugin.testOpenAlexConnection(input?.value || "");
      const remaining =
        typeof status.dailyRemainingUsd === "number"
          ? `$${status.dailyRemainingUsd.toFixed(4)}`
          : "未知";
      const budget =
        typeof status.dailyBudgetUsd === "number"
          ? `$${status.dailyBudgetUsd.toFixed(2)}`
          : "未知";
      const rps = status.perSecondLimit ? `${status.perSecondLimit} req/s` : "-";
      const mode = status.authenticated ? "已使用 API Key" : "免 Key 模式";
      statusEl.textContent = `连接正常 (${mode}) · 今日剩余额度: ${remaining} / ${budget} · 限流: ${rps}`;
      statusEl.className = "openalex-ccf-status openalex-ccf-status-ok";
    } catch (err) {
      statusEl.textContent = `连接失败: ${
        err instanceof Error ? err.message : String(err)
      }`;
      statusEl.className = "openalex-ccf-status openalex-ccf-status-err";
    } finally {
      if (btn) btn.disabled = false;
    }
  },

  refreshStats(): void {
    const plugin = getPlugin();
    const catalogEl = getEl("openalex-ccf-catalog-stats");
    const cacheEl = getEl("openalex-ccf-cache-stats");
    if (!plugin) return;

    const stats = plugin.getStats();
    if (catalogEl) {
      catalogEl.textContent = `CCF 2026（第七版）· 共 ${stats.catalog.total} 项（期刊 ${stats.catalog.journals} · 会议 ${stats.catalog.conferences}）`;
    }
    if (cacheEl) {
      const c = stats.cache;
      cacheEl.textContent = `已缓存 ${c.total} 篇文献（CCF-A: ${c.rankA} · CCF-B: ${c.rankB} · CCF-C: ${c.rankC} · 非CCF: ${c.nonCcf}）`;
    }
  },

  async queryAllUncached(): Promise<void> {
    const plugin = getPlugin();
    const btn = getEl<any>("openalex-ccf-query-all-btn");
    const statusEl = getEl("openalex-ccf-cache-status");
    if (!plugin) return;

    if (btn) btn.disabled = true;
    if (statusEl) {
      statusEl.textContent = "正在一键查询当前文库未缓存文献...";
      statusEl.className = "openalex-ccf-status";
    }

    try {
      const res = await plugin.queryCurrentLibrary({ force: false });
      this.refreshStats();
      if (statusEl) {
        if (res?.busy) {
          statusEl.textContent = "已有查询任务正在运行，请稍候。";
        } else if (res?.cancelled) {
          statusEl.textContent = "已取消批量查询。";
        } else if (res && res.pending === 0) {
          statusEl.textContent = "当前文库所有文献均已有缓存结果。";
        } else {
          statusEl.textContent = `已完成 ${res?.pending ?? 0} 篇文献查询。`;
          statusEl.className = "openalex-ccf-status openalex-ccf-status-ok";
        }
      }
    } catch (err) {
      if (statusEl) {
        statusEl.textContent = `查询失败: ${
          err instanceof Error ? err.message : String(err)
        }`;
        statusEl.className = "openalex-ccf-status openalex-ccf-status-err";
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  },

  async clearAllCache(): Promise<void> {
    const plugin = getPlugin();
    if (!plugin) return;
    await plugin.clearAllCache();
    this.refreshStats();
    const statusEl = getEl("openalex-ccf-cache-status");
    if (statusEl) {
      statusEl.textContent = "已清空全部本地缓存。";
    }
  },
};

(window as any).OpenAlexCCFPrefs = OpenAlexCCFPrefs;
