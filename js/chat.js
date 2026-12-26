// Chat semua akun. Reset jam 06.00 WIB dan hak hapus dijaga database (chat.sql).
(() => {
  const root = document.createElement("div");
  root.id = "chat-root";
  root.className = "hidden";
  root.innerHTML = `
    <div id="chat-panel" class="hidden">
      <div class="chat-head">
        <div><b>Chat</b><small>Kosong tiap jam 06.00 WIB</small></div>
        <button type="button" id="chat-clear" class="hidden">Bersihkan</button>
        <button type="button" id="chat-close" aria-label="Tutup">✕</button>
      </div>
      <div id="chat-list"></div>
      <p id="chat-error"></p>
      <form id="chat-form">
        <input id="chat-input" maxlength="300" autocomplete="off" placeholder="Tulis pesan..." />
        <button type="submit" class="btn-primary">Kirim</button>
      </form>
    </div>
    <button type="button" id="chat-toggle" class="btn-primary">💬 Chat <span id="chat-badge" class="hidden"></span></button>
  `;
  document.body.appendChild(root);

  const byId = (id) => root.querySelector(`#${id}`);
  const panel = byId("chat-panel");
  const list = byId("chat-list");
  const input = byId("chat-input");
  const badge = byId("chat-badge");
  let userId = null;
  let messages = [];
  let signature = "";
  let timer = null;
  let loading = false;
  let epoch = 0; // naik tiap ganti akun / kirim / bersihin, biar jawaban lama diabaikan

  const isOpen = () => !panel.classList.contains("hidden");
  const fail = (text) => { byId("chat-error").textContent = text; };
  const seenKey = () => `jgrp-chat-seen-${userId}`;
  const lastSeen = () => {
    try { return Number(localStorage.getItem(seenKey()) || 0); } catch (_) { return 0; }
  };

  function updateBadge() {
    const newest = messages.length ? messages[messages.length - 1].id : 0;
    if (isOpen()) {
      try { localStorage.setItem(seenKey(), String(newest)); } catch (_) {}
    }
    const seen = lastSeen();
    const unread = isOpen() ? 0 : messages.filter((m) => m.id > seen && m.user_id !== userId).length;
    badge.textContent = unread > 99 ? "99+" : String(unread);
    badge.classList.toggle("hidden", !unread);
  }

  // textContent, bukan innerHTML: isi pesan gak bisa jadi kode
  function render(toBottom) {
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
    const el = (tag, cls, text) => {
      const node = document.createElement(tag);
      node.className = cls;
      node.textContent = text;
      return node;
    };
    list.replaceChildren(
      ...(messages.length
        ? messages.map((m) => {
            const item = el("div", `chat-msg${m.user_id === userId ? " mine" : ""}`, "");
            const time = new Date(m.created_at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });
            item.append(el("small", "", `${m.by_name || "-"} · ${time}`), el("span", "", m.body));
            return item;
          })
        : [el("p", "chat-empty", "Belum ada obrolan.")]),
    );
    if (toBottom || nearBottom) list.scrollTop = list.scrollHeight;
  }

  async function load(toBottom = false) {
    if (!userId || loading) return;
    loading = true;
    const mine = epoch;
    try {
      // cek dulu pesan terakhir + jumlahnya; isi lengkap cuma diambil kalau berubah
      const head = await sb.from("chat_messages").select("id", { count: "exact" }).order("id", { ascending: false }).limit(1);
      if (mine !== epoch) return;
      if (head.error) return fail("Gagal memuat chat: " + head.error.message);
      const next = `${head.data?.[0]?.id || 0}:${head.count || 0}`;
      if (next !== signature) {
        const { data, error } = await sb.from("chat_messages").select("*").order("id", { ascending: false }).limit(100);
        if (mine !== epoch) return;
        if (error) return fail("Gagal memuat chat: " + error.message);
        messages = (data || []).slice().reverse();
        signature = next;
        render(toBottom);
        updateBadge();
      } else if (toBottom) {
        list.scrollTop = list.scrollHeight;
      }
    } finally {
      loading = false;
    }
  }

  // dibuka: cek tiap 4 detik. ditutup: tiap 30 detik buat angka belum dibaca
  function schedule() {
    clearTimeout(timer);
    if (!userId) return;
    timer = setTimeout(async () => {
      if (!document.hidden) await load();
      schedule();
    }, isOpen() ? 4000 : 30000);
  }

  function reset() {
    epoch += 1;
    loading = false;
    signature = "";
  }

  async function open() {
    panel.classList.remove("hidden");
    byId("chat-clear").classList.toggle("hidden", AppState.currentProfile?.role !== "admin");
    fail("");
    render(true);
    updateBadge();
    input.focus();
    await load(true);
    schedule();
  }

  function close() {
    panel.classList.add("hidden");
    schedule();
  }

  byId("chat-toggle").addEventListener("click", () => (isOpen() ? close() : open()));
  byId("chat-close").addEventListener("click", close);

  byId("chat-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = input.value.trim();
    const button = e.target.querySelector('[type="submit"]');
    if (!body || button.disabled) return;
    button.disabled = true;
    fail("");
    const { error } = await sb.from("chat_messages").insert({ body });
    button.disabled = false;
    if (error) return fail("Gagal kirim: " + error.message);
    input.value = "";
    reset();
    await load(true);
  });

  byId("chat-clear").addEventListener("click", async () => {
    const ok = await uiDialog({ title: "Bersihkan chat?", message: "Semua pesan hilang buat semua orang.", okText: "Bersihkan", danger: true });
    if (!ok) return;
    const { error } = await sb.from("chat_messages").delete().gt("id", 0);
    if (error) return fail("Gagal: " + error.message);
    reset();
    await load(true);
  });

  sb.auth.onAuthStateChange((event, session) => {
    const id = session?.user?.id || null;
    if (id === userId) return;
    userId = id;
    reset();
    messages = [];
    input.value = "";
    list.replaceChildren();
    badge.classList.add("hidden");
    panel.classList.add("hidden");
    root.classList.toggle("hidden", !id);
    clearTimeout(timer);
    // jangan await di dalam callback
    if (id) setTimeout(async () => { await load(); schedule(); }, 0);
  });
})();
