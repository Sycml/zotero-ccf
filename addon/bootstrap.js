/* global Zotero, Services */

var pluginAlive = false;

async function startup({ id, version, rootURI }) {
  pluginAlive = true;

  if (typeof Zotero === "undefined") {
    return;
  }

  if (Zotero.initializationPromise) {
    await Zotero.initializationPromise;
  }
  if (Zotero.uiReadyPromise) {
    await Zotero.uiReadyPromise;
  }
  if (!pluginAlive) {
    return;
  }

  const scriptURL = rootURI + "content/scripts/index.js";
  if (typeof Services.scriptloader.loadSubScriptWithOptions === "function") {
    Services.scriptloader.loadSubScriptWithOptions(scriptURL, {
      target: globalThis,
      ignoreCache: true,
      allowUnsafeURL: true,
    });
  } else {
    Services.scriptloader.loadSubScript(scriptURL);
  }

  if (Zotero.OpenAlexCCF && typeof Zotero.OpenAlexCCF.startup === "function") {
    await Zotero.OpenAlexCCF.startup({ id, version, rootURI });
  }
}

async function shutdown() {
  pluginAlive = false;
  if (typeof Zotero !== "undefined" && Zotero.OpenAlexCCF) {
    try {
      await Zotero.OpenAlexCCF.shutdown();
    } catch (err) {
      Zotero.logError(err);
    }
    delete Zotero.OpenAlexCCF;
  }
}

function install() {}

function uninstall() {}

function onMainWindowLoad({ window }) {
  if (
    pluginAlive &&
    typeof Zotero !== "undefined" &&
    Zotero.OpenAlexCCF &&
    typeof Zotero.OpenAlexCCF.onMainWindowLoad === "function"
  ) {
    Zotero.OpenAlexCCF.onMainWindowLoad(window);
  }
}

function onMainWindowUnload({ window }) {
  if (
    typeof Zotero !== "undefined" &&
    Zotero.OpenAlexCCF &&
    typeof Zotero.OpenAlexCCF.onMainWindowUnload === "function"
  ) {
    Zotero.OpenAlexCCF.onMainWindowUnload(window);
  }
}
