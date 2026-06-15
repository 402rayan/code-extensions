(() => {
  "use strict";

  const COMMENT_SELECTOR =
    'textarea[name*="body" i], textarea[placeholder*="comment" i], textarea[aria-label*="comment" i], textarea.js-comment-field';
  const PR_PATH_RE = /^\/([^/]+)\/([^/]+)\/pull\/(\d+)/;
  const COMMIT_HREF_RE = /\/pull\/\d+\/commits\/([0-9a-f]{40})\b/;
  const SHA_TEXT_RE = /^[0-9a-f]{7,40}$/;

  let panel = null;
  let anchorEl = null;
  let cache = { key: null, promise: null };

  document.addEventListener("focusin", onFocusIn, true);
  document.addEventListener("mousedown", onDocMouseDown, true);
  window.addEventListener("scroll", reposition, true);
  window.addEventListener("resize", reposition, true);
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "ghcp-toast") toast(msg.message, msg.isError);
  });

  let toastTimer = null;
  function toast(message, isError) {
    let el = document.querySelector(".ghcp-toast");
    if (!el) {
      el = document.createElement("div");
      el.className = "ghcp-toast";
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.toggle("ghcp-toast-error", Boolean(isError));
    el.classList.add("ghcp-toast-show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("ghcp-toast-show"), 2000);
  }

  function onFocusIn(event) {
    const target = event.target;
    if (!(target instanceof HTMLTextAreaElement)) return hideIfOpen(target);
    if (!target.matches(COMMENT_SELECTOR)) return hideIfOpen(target);
    if (panel && panel.isConnected && anchorEl === target) return;
    const pr = parsePr();
    if (!pr) return;
    anchorEl = target;
    openPanel(pr);
  }

  function onDocMouseDown(event) {
    if (!panel) return;
    if (panel.contains(event.target)) return;
    if (event.target === anchorEl) return;
    closePanel();
  }

  function hideIfOpen(nextTarget) {
    if (panel && nextTarget !== anchorEl && !panel.contains(nextTarget)) closePanel();
  }

  function openPanel(pr) {
    if (!panel) panel = buildPanel();
    document.body.appendChild(panel);
    reposition();
    renderState("Chargement des commits…");
    loadCommits(pr).then(renderCommits).catch(() => renderState("Impossible de lire les commits."));
  }

  function closePanel() {
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
    anchorEl = null;
  }

  function reposition() {
    if (!panel || !anchorEl || !anchorEl.isConnected) return;
    const rect = anchorEl.getBoundingClientRect();
    const width = panel.offsetWidth || 360;
    const gap = 8;
    let left = rect.right + gap;
    if (left + width > window.innerWidth - gap) left = Math.max(gap, rect.left - width - gap);
    let top = rect.top;
    const maxTop = window.innerHeight - panel.offsetHeight - gap;
    if (top > maxTop) top = Math.max(gap, maxTop);
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
  }

  function loadCommits(pr) {
    const key = `${pr.owner}/${pr.repo}#${pr.number}`;
    if (cache.key === key) return cache.promise;
    const url = `/${pr.owner}/${pr.repo}/pull/${pr.number}/commits`;
    const promise = fetch(url, {
      credentials: "include",
      headers: { Accept: "text/html" },
    })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((html) => ({ commits: parseCommits(html), fetchedAt: new Date() }))
      .catch((err) => {
        if (cache.key === key) cache = { key: null, promise: null };
        throw err;
      });
    cache = { key, promise };
    return promise;
  }

  function parseCommits(html) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const fromData = parseFromEmbeddedData(doc);
    if (fromData.length) return fromData;
    return parseFromAnchors(doc);
  }

  // GitHub renders the commits tab via React; the full list (with messages) lives in the
  // embedded JSON, not in server-rendered anchors. We collect every {oid, shortMessage}.
  function parseFromEmbeddedData(doc) {
    const bySha = new Map();
    doc.querySelectorAll('script[type="application/json"][data-target$="embeddedData"]').forEach((script) => {
      let data;
      try {
        data = JSON.parse(script.textContent || "");
      } catch {
        return;
      }
      collectCommits(data, bySha);
    });
    return [...bySha.values()];
  }

  function collectCommits(node, bySha) {
    if (Array.isArray(node)) return node.forEach((item) => collectCommits(item, bySha));
    if (!node || typeof node !== "object") return;
    const sha = node.oid;
    if (typeof sha === "string" && typeof node.shortMessage === "string" && !bySha.has(sha)) {
      bySha.set(sha, {
        sha,
        shortSha: sha.slice(0, 7),
        message: node.shortMessage.trim(),
        url: new URL(node.url || `/${node.oid}`, location.origin).href,
      });
    }
    Object.values(node).forEach((value) => collectCommits(value, bySha));
  }

  // Fallback for the older server-rendered markup: dedupe commit links by sha.
  function parseFromAnchors(doc) {
    const bySha = new Map();
    doc.querySelectorAll("a[href]").forEach((a) => {
      const match = a.getAttribute("href").match(COMMIT_HREF_RE);
      if (!match) return;
      const sha = match[1];
      const text = (a.textContent || "").trim();
      const isShaText = SHA_TEXT_RE.test(text);
      const entry = bySha.get(sha);
      if (!entry) {
        bySha.set(sha, {
          sha,
          shortSha: sha.slice(0, 7),
          message: isShaText ? "" : text,
          url: new URL(a.getAttribute("href"), location.origin).href,
        });
        return;
      }
      if (!entry.message && !isShaText) entry.message = text;
    });
    return [...bySha.values()].map((c) => ({ ...c, message: c.message || c.shortSha }));
  }

  function renderCommits({ commits, fetchedAt }) {
    if (!panel) return;
    setFooter(fetchedAt);
    if (!commits.length) return renderState("Aucun commit trouvé.");
    const list = panel.querySelector(".ghcp-list");
    const count = panel.querySelector(".ghcp-count");
    count.textContent = String(commits.length);
    list.textContent = "";
    commits.forEach((commit) => list.appendChild(buildRow(commit)));
  }

  function setFooter(fetchedAt) {
    const footer = panel.querySelector(".ghcp-footer");
    if (!fetchedAt) return (footer.textContent = "");
    footer.textContent = `Dernier fetch : ${fetchedAt.toLocaleTimeString()}`;
  }

  function renderState(message) {
    if (!panel) return;
    const list = panel.querySelector(".ghcp-list");
    panel.querySelector(".ghcp-count").textContent = "";
    list.innerHTML = "";
    const state = document.createElement("div");
    state.className = "ghcp-state";
    state.textContent = message;
    list.appendChild(state);
  }

  function buildPanel() {
    const el = document.createElement("div");
    el.className = "ghcp-panel";
    el.setAttribute("data-ghcp", "");
    const header = document.createElement("div");
    header.className = "ghcp-header";
    const title = document.createElement("span");
    title.textContent = "Commits de la PR";
    const count = document.createElement("span");
    count.className = "ghcp-count";
    header.appendChild(title);
    header.appendChild(count);
    const list = document.createElement("div");
    list.className = "ghcp-list";
    const footer = document.createElement("div");
    footer.className = "ghcp-footer";
    el.appendChild(header);
    el.appendChild(list);
    el.appendChild(footer);
    return el;
  }

  function buildRow(commit) {
    const row = document.createElement("div");
    row.className = "ghcp-row";
    const main = document.createElement("button");
    main.type = "button";
    main.className = "ghcp-main";
    main.title = `Insérer : ${commit.shortSha} ${commit.message}`;
    const sha = document.createElement("span");
    sha.className = "ghcp-sha";
    sha.textContent = commit.shortSha;
    const msg = document.createElement("span");
    msg.className = "ghcp-msg";
    msg.textContent = commit.message;
    main.appendChild(sha);
    main.appendChild(msg);
    main.addEventListener("click", () => insertCommit(commit, msg));
    const view = document.createElement("a");
    view.className = "ghcp-view";
    view.href = commit.url;
    view.target = "_blank";
    view.rel = "noopener";
    view.textContent = "Voir";
    row.appendChild(main);
    row.appendChild(view);
    return row;
  }

  function insertCommit(commit, msgEl) {
    const markdown = `[${commit.message}](${commit.url})`;
    const inserted = insertIntoAnchor(markdown);
    if (!inserted) return void navigator.clipboard.writeText(markdown).then(() => flash(msgEl, "Copié ✓"));
    flash(msgEl, "Inséré ✓");
  }

  function flash(msgEl, label) {
    const original = msgEl.textContent;
    msgEl.classList.add("ghcp-copied");
    msgEl.textContent = label;
    setTimeout(() => {
      msgEl.textContent = original;
      msgEl.classList.remove("ghcp-copied");
    }, 1200);
  }

  // Insère du texte à la position du curseur dans l'input ciblé. Passe par le setter natif
  // pour que l'éditeur de GitHub (contrôlé) prenne bien la nouvelle valeur en compte.
  function insertIntoAnchor(text) {
    const ta = anchorEl;
    if (!(ta instanceof HTMLTextAreaElement) || !ta.isConnected) return false;
    const start = ta.selectionStart ?? ta.value.length;
    const end = ta.selectionEnd ?? ta.value.length;
    const value = ta.value.slice(0, start) + text + ta.value.slice(end);
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
    setter.call(ta, value);
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    const pos = start + text.length;
    ta.focus();
    ta.setSelectionRange(pos, pos);
    return true;
  }

  function parsePr() {
    const match = location.pathname.match(PR_PATH_RE);
    if (!match) return null;
    return { owner: match[1], repo: match[2], number: match[3] };
  }
})();
