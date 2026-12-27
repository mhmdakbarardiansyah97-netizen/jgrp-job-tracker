// Lokasi NPC: 20 titik, maksimal 5 pin per jam. Batas dan jamnya dijaga database (company_npc.sql).
(() => {
  const NPC_MAX = 5;
  const NPC_VARIANTS = 3;
  const SHORT = { "O.G Green": "OG", "Sour Diesel": "Sour", "Blue Dream": "Blue", "Purple Kush": "Purple", "Flame Kush": "Flame" };
  const COLOR = { "O.G Green": "#22c55e", "Sour Diesel": "#eab308", "Blue Dream": "#3b82f6", "Purple Kush": "#a855f7", "Flame Kush": "#f97316" };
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
  const shortList = (pin) => (pin.variants || []).map((v) => SHORT[v] || v);
  const chips = (pin) =>
    shortList(pin).length
      ? `<span class="npc-tags">${(pin.variants || []).map((v) => `<em style="--c: ${COLOR[v] || "#9ca3af"}">${escapeHtml(SHORT[v] || v)}</em>`).join("")}</span>`
      : `<small>varian belum dipilih</small>`;

  function renderStatus() {
    const left = 3600 - (Math.floor(serverNow() / 1000) % 3600);
    const time = `${String(Math.floor(left / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}`;
    const dots = Array.from({ length: NPC_MAX }, (_, i) => `<i class="${i < pins.size ? "on" : ""}"></i>`).join("");
    byId("npc-status").innerHTML = `<div class="npc-count"><span class="npc-dots">${dots}</span><b>${pins.size} / ${NPC_MAX}</b></div>
      <span class="muted">reset dalam <b class="npc-time">${time}</b></span>`;
  }

  // 5 kotak di atas peta: yang udah ketemu jam ini, urut dari yang di-pin duluan
  function renderActive() {
    const found = [...pins.values()].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    byId("npc-active").innerHTML = Array.from({ length: NPC_MAX }, (_, i) => {
      const pin = found[i];
      const spot = pin && spots.find((s) => s.id === Number(pin.spot_id));
      if (!spot) return `<div class="npc-slot empty">Belum ketemu</div>`;
      return `<button type="button" class="npc-slot" data-spot="${spot.id}" title="Klik buat ubah varian atau hapus">
        <span class="npc-num">${spot.id}</span>
        <span class="npc-text"><b>${escapeHtml(spot.name)}</b>${chips(pin)}<small>${escapeHtml(pin.by_name || "-")} · ${clock(pin.created_at)}</small></span>
      </button>`;
    }).join("");
  }

  function render() {
    renderStatus();
    renderActive();
    map.classList.toggle("full", pins.size >= NPC_MAX);
    map.querySelectorAll(".npc-pin").forEach((el) => el.remove());
    spots.forEach((s) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `npc-pin${pins.has(s.id) ? " on" : ""}${s.x > 80 ? " left" : ""}`;
      btn.style.left = `${s.x}%`;
      btn.style.top = `${s.y}%`;
      btn.dataset.spot = s.id;
      const found = pins.get(s.id);
      // muncul waktu kursor di atas titik
      btn.dataset.name = found && shortList(found).length ? `${s.name} (${shortList(found).join(", ")})` : s.name;
      btn.setAttribute("aria-label", s.name);
      btn.textContent = s.id;
      map.appendChild(btn);
    });
    byId("npc-list").innerHTML = spots
      .map((s) => {
        const pin = pins.get(s.id);
        const info = pin ? `${chips(pin)}<small>${escapeHtml(pin.by_name || "-")} · ${clock(pin.created_at)}</small>` : "";
        const rename = isAdmin() ? `<button type="button" class="npc-rename" data-rename="${s.id}" title="Ubah nama" aria-label="Ubah nama">✎</button>` : "";
        return `<div class="npc-row${pin ? " on" : ""}"><button type="button" class="npc-item" data-spot="${s.id}"><span class="npc-num">${s.id}</span><span class="npc-text"><b>${escapeHtml(s.name)}</b>${info}</span></button>${rename}</div>`;
      })
      .join("");
  }

  const PER_PAGE = 10;
  let histPage = 0;
  let boardRequest = 0;

  // minggu ISO (Senin-Minggu, 1-53) dalam jam WIB; monday = waktu Senin 00.00 sebagai UTC
  const DAY = 86400000;
  function mondayOf(ms) {
    const d = new Date(ms + 7 * 3600000);
    d.setUTCHours(0, 0, 0, 0);
    return d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY;
  }
  function weekName(monday) {
    const thursday = new Date(monday + 3 * DAY);
    const year = thursday.getUTCFullYear();
    const week = Math.floor((thursday - Date.UTC(year, 0, 1)) / DAY / 7) + 1;
    const f = (ms) => new Date(ms).toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
    return `Minggu ${week} · ${year} (${f(monday)} - ${f(monday + 6 * DAY)})`;
  }

  // pilihan: hari ini, minggu ini, minggu-minggu lama sejak pin pertama, semua
  function fillPeriods(firstPin) {
    const select = byId("npc-period");
    const chosen = select.value;
    const current = mondayOf(serverNow());
    const past = [];
    if (firstPin) {
      for (let m = current - 7 * DAY; m >= mondayOf(new Date(firstPin).getTime()); m -= 7 * DAY) past.push(m);
    }
    const option = (value, text) => `<option value="${value}">${text}</option>`;
    select.innerHTML =
      option("day", "Hari ini") +
      option("week", `${weekName(current)} · sekarang`) +
      past.map((m) => option(new Date(m).toISOString().slice(0, 10), weekName(m))).join("") +
      option("all", "Semua");
    select.value = chosen;
    if (select.selectedIndex < 0) select.value = "week";
  }

  // Top Scout + riwayat: dimuat waktu halaman dibuka dan habis ada perubahan
  async function loadBoard() {
    const current = ++boardRequest;
    const from = histPage * PER_PAGE;
    const first = await sb.from("company_npc_pins").select("created_at").order("created_at").limit(1);
    if (current !== boardRequest) return;
    fillPeriods(first.data?.[0]?.created_at);
    const [top, hist] = await Promise.all([
      sb.rpc("npc_top", { period: byId("npc-period").value }),
      sb.from("company_npc_pins").select("*", { count: "exact" }).order("created_at", { ascending: false }).range(from, from + PER_PAGE - 1),
    ]);
    if (current !== boardRequest) return;
    const bad = (error) => `<p class="text-red">Gagal memuat: ${escapeHtml(error.message)}</p>`;
    const medals = ["🥇", "🥈", "🥉"];
    byId("npc-top").innerHTML = top.error
      ? bad(top.error)
      : top.data?.length
        ? `<ol class="npc-rank">${top.data.map((r, i) => `<li><span>${medals[i] || i + 1}</span><b>${escapeHtml(r.by_name)}</b><em>${Number(r.total)} pin</em></li>`).join("")}</ol>`
        : `<p class="muted">Belum ada pin.</p>`;

    if (hist.error) return void (byId("npc-history").innerHTML = bad(hist.error));
    const when = (iso) => new Date(iso).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });
    const name = (id) => spots.find((s) => s.id === Number(id))?.name || `Lokasi ${id}`;
    byId("npc-history").innerHTML = hist.data?.length
      ? hist.data.map((p) => `<div class="npc-log"><small>${when(p.created_at)} · ${escapeHtml(p.by_name || "-")}</small><span>${escapeHtml(name(p.spot_id))}</span>${chips(p)}</div>`).join("") +
        pagerHtml(histPage, Math.ceil((hist.count || 0) / PER_PAGE))
      : `<p class="muted">Belum ada riwayat.</p>`;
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

  // jendela pilih varian; hasilnya array varian, "hapus", atau null kalau batal
  function pickVariants(spot, pin) {
    const dlg = document.createElement("dialog");
    dlg.className = "ui-dialog npc-dialog";
    const chosen = pin?.variants || [];
    dlg.innerHTML = `
      <div class="npc-dlg-head">
        <span class="npc-num">${spot.id}</span>
        <div><h3></h3><p class="muted">Bibit NPC ini (opsional, maks. ${NPC_VARIANTS})</p></div>
      </div>
      <div class="npc-opts">${STRAINS.map((v) => `<label class="npc-opt" style="--c: ${COLOR[v]}"><input type="checkbox" value="${v}" ${chosen.includes(v) ? "checked" : ""} /><i></i><span>${v}</span><b>✓</b></label>`).join("")}</div>
      <button type="button" class="btn-primary npc-save" data-do="save"></button>
      <div class="npc-dlg-foot">
        ${pin ? `<button type="button" class="npc-link danger" data-do="remove">Hapus pin</button>` : ""}
        <button type="button" class="npc-link" data-do="cancel">Batal</button>
      </div>
    `;
    dlg.querySelector("h3").textContent = spot.name;
    const boxes = [...dlg.querySelectorAll("input")];
    const save = dlg.querySelector('[data-do="save"]');
    const picked = () => boxes.filter((b) => b.checked).map((b) => b.value);
    const sync = () => {
      const n = picked().length;
      boxes.forEach((b) => (b.disabled = !b.checked && n >= NPC_VARIANTS));
      save.textContent = "Simpan";
    };
    dlg.addEventListener("change", sync);
    sync();
    document.body.appendChild(dlg);
    dlg.showModal();

    return new Promise((resolve) => {
      let result = null;
      dlg.addEventListener("click", (e) => {
        const action = e.target.closest("button[data-do]")?.dataset.do;
        if (!action) return;
        if (action === "save") result = picked();
        if (action === "remove") result = "hapus";
        dlg.close();
      });
      dlg.addEventListener("close", () => {
        dlg.remove();
        resolve(result);
      });
    });
  }

  async function toggle(id) {
    if (busy) return;
    const spot = spots.find((s) => s.id === id);
    const pin = pins.get(id);
    if (!spot) return;
    if (!pin && pins.size >= NPC_MAX) return fail(`Jam ini udah ${NPC_MAX} NPC. Hapus salah satu pin merah dulu.`);
    const hour = hourOf(serverNow());
    busy = true;
    const choice = await pickVariants(spot, pin);
    if (choice === null) {
      busy = false;
      return;
    }
    if (hourOf(serverNow()) !== hour) {
      await load();
      busy = false;
      return fail("Jamnya udah ganti, pin lagi ya.");
    }
    // .select() biar ketahuan kalau database diam-diam menolak
    const table = () => sb.from("company_npc_pins");
    const { data, error } =
      choice === "hapus"
        ? await table().delete().eq("id", pin.id).select()
        : pin
          ? await table().update({ variants: choice }).eq("id", pin.id).select()
          : await table().insert({ spot_id: id, variants: choice }).select();
    await load();
    loadBoard();
    busy = false;
    if (error?.code === "23505") fail("Titik ini barusan di-pin orang lain.");
    else if (error) fail("Gagal: " + error.message);
    else if (!data?.length) fail("Pin-nya udah gak ada.");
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
      load().then(loadBoard);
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
    histPage = 0;
    await load();
    loadBoard();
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
  byId("npc-period").addEventListener("change", loadBoard);
  byId("npc-history").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-page]");
    if (!btn) return;
    histPage = Number(btn.dataset.page);
    loadBoard();
  });
  map.addEventListener("click", onClick);
  byId("npc-list").addEventListener("click", onClick);
  byId("npc-active").addEventListener("click", onClick);

  // arahin kursor ke daftar: titiknya nyala di peta
  const highlight = (e, on) => {
    const id = e.target.closest("[data-spot]")?.dataset.spot;
    if (id) map.querySelector(`[data-spot="${id}"]`)?.classList.toggle("hl", on);
  };
  ["npc-list", "npc-active"].forEach((el) => {
    byId(el).addEventListener("mouseover", (e) => highlight(e, true));
    byId(el).addEventListener("mouseout", (e) => highlight(e, false));
  });

  sb.auth.onAuthStateChange((event, session) => {
    if (session) return;
    stop();
    img.removeAttribute("src");
    map.classList.add("hidden");
    byId("npc-list").innerHTML = "";
    byId("npc-active").innerHTML = "";
    byId("npc-top").innerHTML = "";
    byId("npc-history").innerHTML = "";
  });
})();