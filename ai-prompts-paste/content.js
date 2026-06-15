(() => {
  "use strict";

  const STORAGE_KEY = "prompts";
  // Sélecteur des champs de saisie « plats » (par opposition aux éditeurs contenteditable).
  const FIELD_SELECTOR = "textarea, input[type='text'], input[type='search'], input:not([type])";
  const GAP = 8;

  // État du panneau. `target` mémorise l'éditeur visé + la sélection AVANT que le panneau
  // ne prenne le focus : sans ça, au moment du clic sur un prompt le curseur serait dans le
  // panneau et non dans le chat.
  let panel = null;
  let target = null; // { el, kind: "field" | "editable", start, end, range }
  let prompts = [];
  let mode = "list"; // "list" | "form"
  let editingId = null;
  let pendingDeleteId = null;
  let anchor = { x: 0, y: 0 };

  document.addEventListener("contextmenu", onContextMenu, true);
  document.addEventListener("mousedown", onDocMouseDown, true);
  document.addEventListener("keydown", onKeyDown, true);
  chrome.storage.onChanged.addListener(onStorageChanged);

  function onContextMenu(event) {
    const found = findEditable(event.target);
    if (!found) return; // clic droit hors zone de saisie → menu natif normal
    event.preventDefault();
    target = captureSelection(found);
    anchor = { x: event.clientX, y: event.clientY };
    openPanel();
  }

  function onDocMouseDown(event) {
    if (!panel) return;
    if (panel.contains(event.target)) return;
    closePanel();
  }

  function onKeyDown(event) {
    if (panel && event.key === "Escape") {
      event.stopPropagation();
      closePanel();
    }
  }

  function onStorageChanged(changes, area) {
    if (area !== "local" || !changes[STORAGE_KEY]) return;
    prompts = changes[STORAGE_KEY].newValue || [];
    if (panel && mode === "list") render();
  }

  // --- Détection de l'éditeur visé -----------------------------------------

  function findEditable(node) {
    const el = node instanceof Element ? node : node && node.parentElement;
    if (!el) return null;
    const field = el.closest(FIELD_SELECTOR);
    if (field) return { el: field, kind: "field" };
    if (el.isContentEditable) {
      let root = el;
      while (root.parentElement && root.parentElement.isContentEditable) root = root.parentElement;
      return { el: root, kind: "editable" };
    }
    return null;
  }

  function captureSelection(found) {
    if (found.kind === "field") {
      const el = found.el;
      return { ...found, start: el.selectionStart, end: el.selectionEnd, range: null };
    }
    const sel = window.getSelection();
    let range = null;
    if (sel && sel.rangeCount && found.el.contains(sel.anchorNode)) range = sel.getRangeAt(0).cloneRange();
    return { ...found, start: null, end: null, range };
  }

  // --- Panneau --------------------------------------------------------------

  async function openPanel() {
    prompts = await loadPrompts();
    mode = "list";
    editingId = null;
    pendingDeleteId = null;
    if (!panel) panel = buildPanel();
    document.body.appendChild(panel);
    render();
    reposition();
  }

  function closePanel() {
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
    pendingDeleteId = null;
  }

  function buildPanel() {
    const el = document.createElement("div");
    el.className = "app-panel";
    el.setAttribute("data-app-prompts", "");
    // On empêche le site hôte de réagir aux clics dans le panneau.
    el.addEventListener("click", (e) => e.stopPropagation());
    el.addEventListener("contextmenu", (e) => e.stopPropagation());
    return el;
  }

  function reposition() {
    if (!panel) return;
    const width = panel.offsetWidth || 320;
    const height = panel.offsetHeight || 200;
    let left = anchor.x;
    let top = anchor.y;
    if (left + width > window.innerWidth - GAP) left = Math.max(GAP, window.innerWidth - width - GAP);
    if (top + height > window.innerHeight - GAP) top = Math.max(GAP, window.innerHeight - height - GAP);
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
  }

  // --- Rendu ----------------------------------------------------------------

  function render() {
    panel.textContent = "";
    panel.appendChild(mode === "form" ? buildForm() : buildList());
    reposition();
  }

  function buildList() {
    const frag = document.createDocumentFragment();
    const header = document.createElement("div");
    header.className = "app-header";
    const title = document.createElement("span");
    title.className = "app-title";
    title.textContent = "AI Prompts";
    const add = iconButton("＋", "Nouveau prompt", () => openForm(null));
    add.classList.add("app-add");
    header.appendChild(title);
    header.appendChild(add);
    frag.appendChild(header);

    const list = document.createElement("div");
    list.className = "app-list";
    if (!prompts.length) {
      const empty = document.createElement("div");
      empty.className = "app-empty";
      empty.textContent = "Aucun prompt — clique ＋ pour en créer un.";
      list.appendChild(empty);
    } else {
      prompts.forEach((p) => list.appendChild(buildRow(p)));
    }
    frag.appendChild(list);
    return frag;
  }

  function buildRow(prompt) {
    const row = document.createElement("div");
    row.className = "app-row";
    if (pendingDeleteId === prompt.id) {
      const label = document.createElement("span");
      label.className = "app-confirm-label";
      label.textContent = "Supprimer ?";
      const yes = iconButton("✓", "Confirmer", () => removePrompt(prompt.id));
      yes.classList.add("app-danger");
      const no = iconButton("✕", "Annuler", () => {
        pendingDeleteId = null;
        render();
      });
      row.appendChild(label);
      row.appendChild(yes);
      row.appendChild(no);
      return row;
    }
    const main = document.createElement("button");
    main.type = "button";
    main.className = "app-main";
    main.title = prompt.body;
    main.textContent = prompt.title;
    main.addEventListener("click", () => insertPrompt(prompt.body));
    const edit = iconButton("✎", "Éditer", () => openForm(prompt.id));
    const del = iconButton("🗑", "Supprimer", () => {
      pendingDeleteId = prompt.id;
      render();
    });
    row.appendChild(main);
    row.appendChild(edit);
    row.appendChild(del);
    return row;
  }

  function buildForm() {
    const editing = editingId ? prompts.find((p) => p.id === editingId) : null;
    const frag = document.createDocumentFragment();
    const header = document.createElement("div");
    header.className = "app-header";
    const title = document.createElement("span");
    title.className = "app-title";
    title.textContent = editing ? "Éditer le prompt" : "Nouveau prompt";
    const back = iconButton("←", "Retour", () => {
      mode = "list";
      render();
    });
    header.appendChild(title);
    header.appendChild(back);
    frag.appendChild(header);

    const titleInput = document.createElement("input");
    titleInput.className = "app-input";
    titleInput.type = "text";
    titleInput.placeholder = "Titre";
    titleInput.value = editing ? editing.title : "";

    const bodyInput = document.createElement("textarea");
    bodyInput.className = "app-textarea";
    bodyInput.placeholder = "Contenu du prompt à coller…";
    bodyInput.rows = 6;
    bodyInput.value = editing ? editing.body : "";

    const save = document.createElement("button");
    save.type = "button";
    save.className = "app-save";
    save.textContent = "Enregistrer";
    save.addEventListener("click", () => {
      const titleValue = titleInput.value.trim();
      const bodyValue = bodyInput.value;
      if (!titleValue || !bodyValue.trim()) return;
      submitForm(titleValue, bodyValue);
    });

    frag.appendChild(titleInput);
    frag.appendChild(bodyInput);
    frag.appendChild(save);
    // Focus différé pour ne pas perturber le placement du panneau.
    setTimeout(() => titleInput.focus(), 0);
    return frag;
  }

  function iconButton(label, tooltip, onClick) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "app-icon";
    btn.textContent = label;
    btn.title = tooltip;
    btn.addEventListener("click", onClick);
    return btn;
  }

  function openForm(id) {
    mode = "form";
    editingId = id;
    pendingDeleteId = null;
    render();
  }

  // --- CRUD -----------------------------------------------------------------

  async function submitForm(title, body) {
    if (editingId) {
      prompts = prompts.map((p) => (p.id === editingId ? { ...p, title, body } : p));
    } else {
      prompts = [...prompts, { id: crypto.randomUUID(), title, body }];
    }
    await savePrompts(prompts);
    mode = "list";
    editingId = null;
    render();
  }

  async function removePrompt(id) {
    prompts = prompts.filter((p) => p.id !== id);
    pendingDeleteId = null;
    await savePrompts(prompts);
    render();
  }

  function loadPrompts() {
    return chrome.storage.local.get(STORAGE_KEY).then((res) => res[STORAGE_KEY] || []);
  }

  function savePrompts(value) {
    return chrome.storage.local.set({ [STORAGE_KEY]: value });
  }

  // --- Insertion dans le chat ----------------------------------------------

  function insertPrompt(body) {
    if (!target || !target.el || !target.el.isConnected) return void closePanel();
    if (target.kind === "field") insertIntoField(body);
    else insertIntoEditable(body);
    closePanel();
  }

  // Champ contrôlé : on passe par le setter natif pour que React (ChatGPT legacy,
  // Perplexity) prenne la nouvelle valeur en compte, puis on dispatche `input`.
  function insertIntoField(text) {
    const el = target.el;
    const start = target.start ?? el.value.length;
    const end = target.end ?? el.value.length;
    const value = el.value.slice(0, start) + text + el.value.slice(end);
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    const pos = start + text.length;
    el.focus();
    el.setSelectionRange(pos, pos);
  }

  // Éditeur contenteditable (ProseMirror pour ChatGPT/Claude, Quill pour Gemini) :
  // on restaure la sélection sauvegardée puis on insère via `insertText`, qui passe par le
  // pipeline beforeinput/input que ces éditeurs savent traiter.
  function insertIntoEditable(text) {
    const el = target.el;
    el.focus();
    const sel = window.getSelection();
    if (target.range) {
      sel.removeAllRanges();
      sel.addRange(target.range);
    }
    const ok = document.execCommand("insertText", false, text);
    if (ok) return;
    // Fallback : insertion manuelle d'un noeud texte dans la range.
    const range = sel.rangeCount ? sel.getRangeAt(0) : null;
    if (!range) return;
    range.deleteContents();
    const node = document.createTextNode(text);
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
})();
