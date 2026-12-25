// Lokasi NPC: 20 titik, maksimal 5 pin per jam. Batas dan jamnya dijaga database (company_npc.sql).
(() => {
  const NPC_MAX = 5;
  const byId = (id) => document.getElementById(id);
  const section = byId("company-npc-section");
  const map = byId("npc-map");
  const img = byId("npc-img");
  let spots = [];
  let pins = new Map(); // spot_id -> pin
  let clockDiff = 0; // jam server dikurangi jam perangkat
  let shownHour = 0;
  let timer = null;
  let ticks = 0;
  let busy = false;
  let request = 0;

  const isAdmin = () => AppState.currentProfile?.role === "admin";
  const serverNow = () => Date.now() + clockDiff;
  const hourOf = (ms) => Math.floor(ms / 3600000);
  const clock = (iso) => new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
  const fail = (text) => { byId("npc-msg").textContent = text; };

  function renderStatus() {
    const left = 3600 - (Math.floor(serverNow() / 1000) % 3600);
    const time = `${String(Math.floor(left / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}`;
    byId("npc-status").innerHTML = `<b>${pins.size} / ${NPC_MAX}</b><span class="muted">reset dalam ${time}</span>`;
  }

  function render() {
    renderStatus();
    map.classList.toggle("full", pins.size >= NPC_MAX);
    map.querySelectorAll(".npc-pin").forEach((el) => el.remove());
    spots.forEach((s) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `npc-pin${pins.has(s.id) ? " on" : ""}`;
      btn.style.left = `${s.x}%`;
      btn.style.top = `${s.y}%`;
      btn.dataset.spot = s.id;
      btn.title = s.name;
      btn.textContent = s.id;
      map.appendChild(btn);
    });
    byId("npc-list").innerHTML = spots
      .map((s) => {
        const pin = pins.get(s.id);
        const info = pin ? `<small>${escapeHtml(pin.by_name || "-")} · ${clock(pin.created_at)}</small>` : "";
        const rename = isAdmin() ? `<button type="button" class="btn-secondary btn-sm npc-rename" data-rename="${s.id}">Ubah</button>` : "";
        return `<div class="npc-row"><button type="button" class="btn-secondary npc-item${pin ? " on" : ""}" data-spot="${s.id}"><span>${s.id}. ${escapeHtml(s.name)}</span>${info}</button>${rename}</div>`;
      })
      .join("");
  }

  async function load() {
    const mine = ++request;
    const [list, now] = await Promise.all([
      sb.from("company_npc_spots").select("*").order("id"),
      sb.rpc("company_npc_now"),
    ]);
    if (mine !== request) return; // ada muatan yang lebih baru
    const error = list.error || now.error;
    if (error) return fail("Gagal memuat: " + error.message);
    fail("");
    spots = (list.data || []).map((s) => ({ ...s, id: Number(s.id) }));
    clockDiff = new Date(now.data.now).getTime() - Date.now();
    shownHour = hourOf(serverNow());
    pins = new Map((now.data.pins || []).map((p) => [Number(p.spot_id), p]));
    render();
  }

  async function toggle(id) {
    if (busy) return;
    const pin = pins.get(id);
    if (!pin && pins.size >= NPC_MAX) return fail(`Jam ini udah ${NPC_MAX} NPC. Klik titik yang merah kalau mau batalin salah satu.`);
    busy = true;
    // .select() biar ketahuan kalau database diam-diam menolak hapus
    const { data, error } = pin
      ? await sb.from("company_npc_pins").delete().eq("id", pin.id).select()
      : await sb.from("company_npc_pins").insert({ spot_id: id }).select();
    await load();
    busy = false;
    // 23505 = titiknya barusan di-pin orang lain, cukup ditampilin
    if (error && error.code !== "23505") fail("Gagal: " + error.message);
    else if (!error && pin && !data?.length) fail("Pin-nya udah gak ada.");
  }

  async function rename(id) {
    const spot = spots.find((s) => s.id === id);
    if (!spot) return;
    const name = await uiDialog({ title: `Nama lokasi ${id}`, message: "Maksimal 40 huruf.", inputValue: spot.name, okText: "Simpan" });
    if (name === null || !name.trim() || name.trim() === spot.name) return;
    const { data, error } = await sb.from("company_npc_spots").update({ name: name.trim().slice(0, 40) }).eq("id", id).select();
    if (error || !data?.length) return fail("Gagal ganti nama: " + (error?.message || "database menolak."));
    await load();
  }

  function stop() {
    clearInterval(timer);
    timer = null;
  }

  function tick() {
    if (section.classList.contains("hidden")) return stop();
    ticks += 1;
    if (hourOf(serverNow()) !== shownHour) {
      // ganti jam: kosongin dulu, baru ambil lagi
      shownHour = hourOf(serverNow());
      pins = new Map();
      render();
      load();
    } else {
      renderStatus();
      if (ticks % 15 === 0 && !busy) load(); // ambil pin anggota lain
    }
  }

  byId("npc-title").textContent = `Lokasi NPC · ${COMPANY_NAME}`;

  byId("nav-company-npc").addEventListener("click", async () => {
    setActiveNav("nav-company-npc");
    showSection("company-npc-section");
    stop();
    await load();
    if (!img.getAttribute("src")) {
      const { data, error } = await sb.from("company_assets").select("data").eq("name", "peta_npc").maybeSingle();
      if (error || !data) return fail("Gagal memuat peta: " + (error?.message || "jalankan company_npc.sql dulu."));
      img.src = data.data;
    }
    map.classList.remove("hidden");
    stop();
    timer = setInterval(tick, 1000);
  });

  const onClick = (e) => {
    const edit = e.target.closest("[data-rename]");
    if (edit) return rename(Number(edit.dataset.rename));
    const btn = e.target.closest("[data-spot]");
    if (btn) toggle(Number(btn.dataset.spot));
  };
  map.addEventListener("click", onClick);
  byId("npc-list").addEventListener("click", onClick);

  sb.auth.onAuthStateChange((event, session) => {
    if (session) return;
    stop();
    img.removeAttribute("src");
    map.classList.add("hidden");
    byId("npc-list").innerHTML = "";
  });
})();
