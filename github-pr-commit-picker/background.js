"use strict";

const PR_URL_RE = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/;

chrome.runtime.onInstalled.addListener(setupMenus);
chrome.runtime.onStartup.addListener(setupMenus);

function setupMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "ghcp-view-diff",
      title: "VOIR DIFF",
      contexts: ["page", "selection", "link", "image"],
      documentUrlPatterns: ["https://github.com/*/*/pull/*"],
    });
    chrome.contextMenus.create({
      id: "ghcp-copy-diff",
      title: "COPY DIFF",
      contexts: ["page", "selection", "link", "image"],
      documentUrlPatterns: ["https://github.com/*/*/pull/*"],
    });
  });
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const diffUrl = toDiffUrl(info.pageUrl);
  if (!diffUrl) return;
  if (info.menuItemId === "ghcp-view-diff") return void chrome.tabs.create({ url: diffUrl });
  if (info.menuItemId === "ghcp-copy-diff" && tab?.id != null) copyDiff(tab.id, diffUrl);
});

// Le fetch est injecté dans l'onglet via scripting.executeScript (cookies same-origin →
// repos privés OK, et marche même si le content script n'est pas préchargé), puis le texte
// est copié depuis un offscreen document : navigator.clipboard côté page échoue dès que
// l'onglet perd le focus, l'offscreen n'a pas cette contrainte.
async function copyDiff(tabId, url) {
  notify(tabId, "Copie de la diff…");
  try {
    const [out] = await chrome.scripting.executeScript({
      target: { tabId },
      func: fetchDiffInPage,
      args: [url],
    });
    const text = out && out.result;
    if (typeof text !== "string") return notify(tabId, "Impossible de récupérer la diff", true);
    await copyViaOffscreen(text);
    notify(tabId, "Diff copiée ✓");
  } catch {
    notify(tabId, "Impossible de copier la diff", true);
  }
}

function fetchDiffInPage(url) {
  return fetch(url, { credentials: "include", headers: { Accept: "text/plain" } })
    .then((res) => (res.ok ? res.text() : null))
    .catch(() => null);
}

function notify(tabId, message, isError) {
  chrome.tabs.sendMessage(tabId, { type: "ghcp-toast", message, isError: Boolean(isError) }).catch(() => {});
}

let creatingOffscreen = null;
async function copyViaOffscreen(text) {
  await ensureOffscreen();
  await chrome.runtime.sendMessage({ target: "offscreen", type: "copy", text });
}

async function ensureOffscreen() {
  const has = await chrome.offscreen.hasDocument();
  if (has) return;
  if (!creatingOffscreen)
    creatingOffscreen = chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["CLIPBOARD"],
      justification: "Copier la diff d'une PR dans le presse-papier.",
    });
  await creatingOffscreen;
  creatingOffscreen = null;
}

function toDiffUrl(pageUrl) {
  const match = (pageUrl || "").match(PR_URL_RE);
  if (!match) return null;
  return `https://github.com/${match[1]}/${match[2]}/pull/${match[3]}.diff`;
}
