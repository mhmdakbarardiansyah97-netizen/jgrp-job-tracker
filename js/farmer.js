const FARM_CROPS = { wheat: ["Wheat", "#D4A017"], onion: ["Onion", "#B05AB8"], carrot: ["Carrot", "#F2762E"], potato: ["Potato", "#A47551"], corn: ["Corn", "#F2C318"] };
const FARM_PLACES = { flint: "Farm Flint", dillimore: "Farm Dillimore" };
const FARM_STATUS = { growing: ["Tumbuh", "st-wait"], ready: ["Siap Panen", "st-stock"], spoiled: ["Dicuri", "st-closed"], done: ["Sukses", "st-done"] };

let farmRows = [];
let farmSettings = { grow: 150, spoil: 60, harvester_rate: 80 };
let farmWeek = "now"; // "now" | "all" | timestamp hari Senin

const farmEl = (id) => document.getElementById(id);
const farmTime = (iso) => (iso ? formatTxDateTime(iso) : "-");
const farmIso = (value) => (value ? toIsoStrict(value) : null);
const farmInput = (iso) => (iso ? toLocalInput(iso) : "");

/* ---------- hitungan (sama kayak website Farmer lama) ---------- */
function farmCost(e) { return e.seeds * Number(e.seed_price); }
function farmGross(e) { return e.harvested ? Number(e.yield_qty || 0) * Number(e.sell_price || 0) : 0; }
function farmTool(e) { return e.harvested ? Number(e.harvester_hours) * Number(e.harvester_rate) : 0; }
function farmProfit(e) { return e.harvested ? farmGross(e) - farmCost(e) - farmTool(e) : -farmCost(e); }
function farmStatus(e, now = Date.now()) {
  if (e.harvested) return "done";
  if (e.spoil_at && now >= Date.parse(e.spoil_at)) return "spoiled";
  if (e.harvest_at && now >= Date.parse(e.harvest_at)) return "ready";
  return "growing";
}
// total cuma ngitung yang sudah dipanen atau dicuri
function farmTotals(rows) {
  const t = { seeds: 0, cost: 0, tool: 0, yield: 0, gross: 0, profit: 0 };
  rows.filter((e) => ["done", "spoiled"].includes(farmStatus(e))).forEach((e) => {
    t.seeds += e.seeds;
    t.cost += farmCost(e);
    t.tool += farmTool(e);
    t.gross += farmGross(e);
    t.profit += farmProfit(e);
    if (e.harvested) t.yield += Number(e.yield_qty || 0);
  });
  return t;
}
function farmStatCards(t) {
  const stat = (label, value, cls = "") => `<div class="stat-card"><div class="stat-label">${label}</div><div class="stat-value ${cls}">${value}</div></div>`;
  return (
    stat("Modal + Harvester", fmtExactMoney(t.cost + t.tool)) +
    stat("Pendapatan", fmtExactMoney(t.gross)) +
    stat("Profit", fmtExactMoney(t.profit), t.profit >= 0 ? "text-green" : "text-red") +
    stat("Hasil Panen", t.yield.toLocaleString("en-US"))
  );
}
async function farmDashboardData() {
  const { data, error } = await sb.from("farm_plantings").select("*");
  return { error, totals: farmTotals(data || []) };
}

/* ---------- minggu ---------- */
function farmMonday(time) {
  const d = new Date(time);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}
function farmWeekName(monday) {
  const thursday = new Date(monday);
  thursday.setDate(thursday.getDate() + 3);
  const days = Math.round((thursday - new Date(thursday.getFullYear(), 0, 1)) / 86400000);
  const end = new Date(monday);
  end.setDate(end.getDate() + 6);
  const f = (d) => new Date(d).toLocaleDateString("id-ID", { day: "numeric", month: "short" });
  return `Minggu ${Math.floor(days / 7) + 1} · ${thursday.getFullYear()} (${f(monday)} - ${f(end)})`;
}
function farmScope() {
  if (farmWeek === "all") return farmRows;
  const monday = farmWeek === "now" ? farmMonday(Date.now()) : farmWeek;
  return farmRows.filter((e) => farmMonday(e.planted_at) === monday);
}

/* ---------- load & tampil ---------- */
async function openFarm() {
  setActiveNav("nav-farm");
  showSection("farm-section");
  const { data } = await sb.from("farm_settings").select("*").maybeSingle();
  farmSettings = data || { grow: 150, spoil: 60, harvester_rate: 80 };
  await loadFarm();
}

async function loadFarm() {
  const { data, error } = await sb.from("farm_plantings").select("*").order("planted_at", { ascending: true });
  if (error) {
    farmEl("farm-list").innerHTML = `<div class="card"><p class="text-red">Gagal load: ${escapeHtml(error.message)}</p></div>`;
    return;
  }
  farmRows = data || [];
  renderFarm();
}

function renderFarm() {
  const current = farmMonday(Date.now());
  const weeks = [...new Set(farmRows.map((e) => farmMonday(e.planted_at)))].filter((m) => m !== current).sort((a, b) => b - a);
  farmEl("farm-week").innerHTML =
    `<option value="now">Minggu ini · ${farmWeekName(current)}</option>` +
    weeks.map((m) => `<option value="${m}">${farmWeekName(m)}</option>`).join("") +
    `<option value="all">Semua minggu</option>`;
  farmEl("farm-week").value = String(farmWeek);

  const rows = farmScope();
  farmEl("farm-stats").innerHTML = farmStatCards(farmTotals(rows));
  farmEl("farm-list").innerHTML = rows.length
    ? `<div class="card farm-card"><div class="table-wrap"><table class="farm-table">
        <thead><tr><th>Tanaman</th><th>Waktu</th><th>Status</th><th class="num">Modal</th><th class="num">Harvester</th><th class="num">Hasil</th><th class="num">Profit</th><th class="num">Aksi</th></tr></thead>
        <tbody>${rows.map(farmRowHtml).join("")}</tbody>
      </table></div></div>`
    : `<div class="card"><p class="muted">Belum ada tanaman di sini.</p></div>`;
  renderFarmBreakdown(rows);
}

function farmRowHtml(e) {
  const now = Date.now();
  const status = farmStatus(e, now);
  const [name, color] = FARM_CROPS[e.crop] || [e.crop, "#888"];
  const [label, cls] = FARM_STATUS[status];
  const left = (iso) => {
    const m = Math.max(0, Math.round((Date.parse(iso) - now) / 60000));
    return m >= 60 ? `${Math.floor(m / 60)}j ${m % 60}m` : `${m}m`;
  };
  let note = "";
  if (status === "growing" && e.harvest_at) note = `Panen dalam ${left(e.harvest_at)}`;
  if (status === "ready" && e.spoil_at) note = `Dicuri dalam ${left(e.spoil_at)}`;
  const finished = status === "done" || status === "spoiled";
  const profit = farmProfit(e);
  return `
    <tr>
      <td style="box-shadow: inset 3px 0 0 ${color}">
        <strong>${escapeHtml(name)}</strong>
        <div class="folder-date">${escapeHtml(FARM_PLACES[e.farm] || "-")} · ${e.seeds} bibit</div>
      </td>
      <td class="farm-times">
        <div><span>Tanam</span>${farmTime(e.planted_at)}</div>
        <div><span>Panen</span>${farmTime(e.harvest_at)}</div>
        <div><span>Dicuri</span>${farmTime(e.spoil_at)}</div>
      </td>
      <td><span class="folder-status ${cls}">${label}</span><div class="folder-date">${note}</div></td>
      <td class="num">${fmtExactMoney(farmCost(e))}</td>
      <td class="num">${farmTool(e) ? fmtExactMoney(farmTool(e)) : "-"}</td>
      <td class="num">${e.harvested ? Number(e.yield_qty || 0).toLocaleString("en-US") : "-"}</td>
      <td class="num ${finished ? (profit >= 0 ? "text-green" : "text-red") : ""}">${finished ? fmtExactMoney(profit) : "-"}</td>
      <td>
        <div class="farm-actions">
          <button type="button" class="btn-primary btn-sm" data-farm="harvest" data-id="${e.id}">Panen</button>
          <button type="button" class="btn-secondary btn-sm" data-farm="edit" data-id="${e.id}">Edit</button>
          <button type="button" class="btn-danger-outline btn-sm" data-farm="delete" data-id="${e.id}">Hapus</button>
        </div>
      </td>
    </tr>
  `;
}

function renderFarmBreakdown(rows) {
  const table = (title, groups, key) => {
    const body = Object.entries(groups)
      .map(([id, name]) => {
        const t = farmTotals(rows.filter((e) => e[key] === id));
        if (!t.seeds) return "";
        return `<tr><td>${name}</td><td class="num">${t.seeds}</td><td class="num">${fmtExactMoney(t.cost + t.tool)}</td><td class="num">${t.yield}</td><td class="num">${fmtExactMoney(t.gross)}</td><td class="num ${t.profit >= 0 ? "text-green" : "text-red"}">${fmtExactMoney(t.profit)}</td></tr>`;
      })
      .join("");
    return `<div class="table-wrap"><table class="farm-sum"><thead><tr><th>${title}</th><th class="num">Bibit</th><th class="num">Modal</th><th class="num">Hasil</th><th class="num">Pendapatan</th><th class="num">Profit</th></tr></thead><tbody>${body || `<tr><td colspan="6" class="muted">Belum ada yang selesai.</td></tr>`}</tbody></table></div>`;
  };
  const crops = Object.fromEntries(Object.entries(FARM_CROPS).map(([k, v]) => [k, v[0]]));
  farmEl("farm-breakdown").innerHTML = table("Tanaman", crops, "crop") + table("Lokasi", FARM_PLACES, "farm");
}

/* ---------- popup ---------- */
function farmDialog(title, fields, onSave, onReady) {
  const dlg = document.createElement("dialog");
  dlg.className = "ui-dialog weapon-dialog";
  dlg.innerHTML = `
    <form>
      <h3>${title}</h3>
      <div class="weapon-form">${fields}</div>
      <p class="text-red weapon-error"></p>
      <div class="ui-dialog-actions">
        <button type="submit" class="btn-primary">Simpan</button>
        <button type="button" class="btn-secondary" data-cancel>Batal</button>
      </div>
    </form>
  `;
  document.body.appendChild(dlg);
  const form = dlg.querySelector("form");
  dlg.addEventListener("close", () => dlg.remove());
  dlg.querySelector("[data-cancel]").addEventListener("click", () => dlg.close());
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    const message = await onSave(Object.fromEntries(new FormData(form)));
    submit.disabled = false;
    if (message) {
      dlg.querySelector(".weapon-error").textContent = message;
      return;
    }
    dlg.close();
    await loadFarm();
  });
  dlg.showModal();
  onReady?.(form, dlg);
}

const farmOptions = (map, selected) =>
  Object.entries(map).map(([k, v]) => `<option value="${k}" ${k === selected ? "selected" : ""}>${Array.isArray(v) ? v[0] : v}</option>`).join("");
const farmField = (label, attrs, wide) => `<label class="${wide ? "wide" : ""}">${label}<input ${attrs} /></label>`;

function openCropForm(row) {
  const e = row || { crop: "wheat", farm: "flint", seeds: 100, seed_price: "", planted_at: new Date().toISOString() };
  const fields =
    `<label>Tanaman<select name="crop">${farmOptions(FARM_CROPS, e.crop)}</select></label>` +
    `<label>Lokasi<select name="farm">${farmOptions(FARM_PLACES, e.farm)}</select></label>` +
    farmField("Jumlah bibit", `type="number" name="seeds" required min="1" step="1" value="${e.seeds}"`) +
    farmField("Harga per bibit ($)", `type="number" name="price" required min="0" step="any" value="${e.seed_price}"`) +
    farmField("Waktu tanam", `type="datetime-local" name="planted" required value="${farmInput(e.planted_at)}"`, true) +
    farmField("Waktu panen", `type="datetime-local" name="harvest" value="${farmInput(e.harvest_at)}"`) +
    farmField("Waktu dicuri", `type="datetime-local" name="spoil" value="${farmInput(e.spoil_at)}"`) +
    (e.harvested ? farmField("Sudah dipanen pada", `type="datetime-local" name="done" required value="${farmInput(e.harvested_at)}"`, true) : "");

  farmDialog(row ? "Edit Tanaman" : "Tanam Baru", fields, async (v) => {
    const payload = {
      crop: v.crop,
      farm: v.farm,
      seeds: Math.floor(Number(v.seeds)),
      seed_price: Number(v.price),
      planted_at: farmIso(v.planted),
      harvest_at: farmIso(v.harvest),
      spoil_at: farmIso(v.spoil),
    };
    if (v.done) payload.harvested_at = farmIso(v.done);
    const planted = Date.parse(payload.planted_at);
    const harvest = payload.harvest_at ? Date.parse(payload.harvest_at) : null;
    if (harvest && harvest < planted) return "Waktu panen gak boleh sebelum tanam.";
    if (payload.spoil_at && Date.parse(payload.spoil_at) < (harvest || planted)) return "Waktu dicuri harus setelah panen.";

    const query = row ? sb.from("farm_plantings").update(payload).eq("id", row.id) : sb.from("farm_plantings").insert(payload);
    const { error } = await query;
    if (error) return "Gagal simpan: " + error.message;
    farmWeek = farmMonday(payload.planted_at) === farmMonday(Date.now()) ? "now" : farmMonday(payload.planted_at);
  }, (form) => {
    if (row) return;
    // waktu panen & dicuri keisi otomatis dari pengaturan
    const fill = () => {
      const planted = Date.parse(form.elements.planted.value);
      if (Number.isNaN(planted)) return;
      const harvest = planted + farmSettings.grow * 60000;
      form.elements.harvest.value = farmSettings.grow > 0 ? farmInput(new Date(harvest).toISOString()) : "";
      form.elements.spoil.value = farmSettings.spoil > 0 ? farmInput(new Date(harvest + farmSettings.spoil * 60000).toISOString()) : "";
    };
    form.elements.planted.addEventListener("input", fill);
    fill();
  });
}

function openHarvestForm(row) {
  const rate = Number(row.harvester_rate) > 0 ? Number(row.harvester_rate) : Number(farmSettings.harvester_rate);
  const fields =
    farmField("Total bibit ditanam", `type="number" name="seeds" required min="1" step="1" value="${row.seeds}"`, true) +
    farmField("Hasil panen (unit)", `type="number" name="qty" required min="0" step="any" value="${row.yield_qty ?? ""}"`) +
    farmField("Harga jual per unit ($)", `type="number" name="price" required min="0" step="any" value="${row.sell_price ?? ""}"`) +
    farmField(`Sewa harvester (jam, ${fmtExactMoney(rate)}/jam)`, `type="number" name="hours" min="0" step="any" value="${Number(row.harvester_hours) || ""}"`, true) +
    `<div class="wide farm-preview"></div>` +
    (row.harvested ? `<button type="button" class="btn-secondary wide" data-undo>Batalkan panen</button>` : "");

  farmDialog("Input Panen", fields, async (v) => {
    const { error } = await sb.from("farm_plantings").update({
      seeds: Math.floor(Number(v.seeds)),
      harvested: true,
      harvested_at: row.harvested_at || new Date().toISOString(),
      yield_qty: Number(v.qty),
      sell_price: Number(v.price),
      harvester_hours: Number(v.hours || 0),
      harvester_rate: rate,
    }).eq("id", row.id);
    if (error) return "Gagal simpan: " + error.message;
  }, (form, dlg) => {
    const preview = () => {
      const f = form.elements;
      const gross = Number(f.qty.value) * Number(f.price.value);
      const profit = gross - Number(f.seeds.value) * Number(row.seed_price) - Number(f.hours.value) * rate;
      form.querySelector(".farm-preview").innerHTML = `Pendapatan ${fmtExactMoney(gross)} · Profit <b class="${profit >= 0 ? "text-green" : "text-red"}">${fmtExactMoney(profit)}</b>`;
    };
    form.addEventListener("input", preview);
    preview();
    form.querySelector("[data-undo]")?.addEventListener("click", async () => {
      const { error } = await sb.from("farm_plantings").update({ harvested: false, harvested_at: null, yield_qty: null, sell_price: null, harvester_hours: 0, harvester_rate: 0 }).eq("id", row.id);
      if (error) return (form.querySelector(".weapon-error").textContent = "Gagal: " + error.message);
      dlg.close();
      await loadFarm();
    });
  });
}

function openFarmSettings() {
  const fields =
    farmField("Panen setelah tanam (menit)", `type="number" name="grow" required min="0" step="1" value="${farmSettings.grow}"`) +
    farmField("Dicuri setelah panen (menit)", `type="number" name="spoil" required min="0" step="1" value="${farmSettings.spoil}"`) +
    farmField("Sewa harvester per jam ($)", `type="number" name="rate" required min="0" step="any" value="${farmSettings.harvester_rate}"`, true);
  farmDialog("Pengaturan Farmer", fields, async (v) => {
    const next = { grow: Number(v.grow), spoil: Number(v.spoil), harvester_rate: Number(v.rate) };
    const { error } = await sb.from("farm_settings").upsert({ user_id: AppState.currentUser.id, ...next });
    if (error) return "Gagal simpan: " + error.message;
    farmSettings = next;
  });
}

/* ---------- tombol ---------- */
farmEl("nav-farm").addEventListener("click", openFarm);
farmEl("btn-add-crop").addEventListener("click", () => openCropForm());
farmEl("btn-farm-settings").addEventListener("click", openFarmSettings);
farmEl("farm-week").addEventListener("change", (ev) => {
  const v = ev.target.value;
  farmWeek = v === "now" || v === "all" ? v : Number(v);
  renderFarm();
});
farmEl("farm-list").addEventListener("click", async (ev) => {
  const btn = ev.target.closest("button[data-farm]");
  if (!btn) return;
  const row = farmRows.find((e) => e.id === btn.dataset.id);
  if (!row) return;
  if (btn.dataset.farm === "harvest") return openHarvestForm(row);
  if (btn.dataset.farm === "edit") return openCropForm(row);

  const ok = await uiDialog({ title: "Hapus tanaman ini?", message: "Data gak bisa dikembalikan.", okText: "Hapus", danger: true });
  if (!ok) return;
  const { error } = await sb.from("farm_plantings").delete().eq("id", row.id);
  if (error) return alert("Gagal hapus: " + error.message);
  await loadFarm();
});
// hitung mundur diperbarui tiap 30 detik
setInterval(() => {
  if (!farmEl("farm-section").classList.contains("hidden") && !document.hidden) renderFarm();
}, 30000);