const WEAPON_TYPES = ["Desert Eagle", "Mp5", "AK47", "Combat Shotgun", "Tec 9", "Mac 10"];
let weaponRows = [];

let weaponCompany = false; // true = gudang senjata company
const weaponTable = () => (weaponCompany ? "company_weapons" : "weapons");

async function openWeapons(company) {
  weaponCompany = company === true; // dari tombol biasa isinya event, bukan true
  setActiveNav(weaponCompany ? "nav-company-weapons" : "nav-weapons");
  showSection("weapon-section");

  document.getElementById("weapon-title").textContent = weaponCompany ? `Senjata · ${COMPANY_NAME}` : "Senjata";
  document.getElementById("weapon-subtitle").textContent = weaponCompany
    ? "Gudang senjata bareng anggota company."
    : "Stok dan penjualan senjata per bandar.";
  document.getElementById("btn-weapon-refresh").classList.toggle("hidden", !weaponCompany);
  document.getElementById("weapon-search").value = "";
  document.getElementById("weapon-filter").value = "";
  // buang isi gudang sebelumnya
  weaponRows = [];
  document.getElementById("weapon-stats").innerHTML = "";
  document.getElementById("weapon-list").innerHTML = `<div class="card"><p class="muted">Memuat...</p></div>`;

  await loadWeapons();
}

async function loadWeapons() {
  const list = document.getElementById("weapon-list");
  const table = weaponTable();
  const { data, error } = await sb.from(table).select("*").order("created_at", { ascending: true });
  if (table !== weaponTable()) return; // keburu pindah menu
  if (error) {
    list.innerHTML = `<div class="card"><p class="text-red">Gagal load: ${escapeHtml(error.message)}</p></div>`;
    return;
  }
  weaponRows = data || [];

  const select = document.getElementById("weapon-filter");
  const current = select.value;
  const bandars = [...new Set(weaponRows.map((w) => w.bandar))].sort();
  select.innerHTML = `<option value="">Semua bandar</option>` +
    bandars.map((b) => `<option>${escapeHtml(b)}</option>`).join("");
  select.value = bandars.includes(current) ? current : "";
  renderWeapons();
}

function renderWeapons() {
  const keyword = document.getElementById("weapon-search").value.trim().toLowerCase();
  const bandar = document.getElementById("weapon-filter").value;
  const rows = weaponRows.filter(
    (w) =>
      (!bandar || w.bandar === bandar) &&
      `${w.senjata} ${w.bandar} ${w.note}`.toLowerCase().includes(keyword),
  );

  const sum = (fn) => rows.reduce((s, w) => s + fn(w), 0);
  const modal = sum((w) => Number(w.harga_beli));
  const jual = sum((w) => Number(w.harga_jual));
  const sisa = sum((w) => w.stock - w.sold - w.dipakai);
  const profit = sum(weaponProfit);
  const stat = (label, value, cls = "") =>
    `<div class="stat-card"><div class="stat-label">${label}</div><div class="stat-value ${cls}">${value}</div></div>`;
  document.getElementById("weapon-stats").innerHTML =
    stat("Modal", fmtExactMoney(modal)) +
    stat("Penjualan", fmtExactMoney(jual)) +
    stat("Profit", fmtExactMoney(profit), profit >= 0 ? "text-green" : "text-red") +
    stat("Sisa Senjata", sisa) +
    stat("Dipakai Sendiri", fmtExactMoney(sum(weaponUsedValue)));

  document.getElementById("weapon-list").innerHTML = rows.length
    ? rows
        .map((w) => {
          const p = weaponProfit(w);
          const left = w.stock - w.sold - w.dipakai;
          return `
            <div class="card weapon-row">
              <div class="weapon-name">
                <strong>${escapeHtml(w.senjata)}</strong>
                <div class="folder-date">${escapeHtml(w.bandar)} · ${escapeHtml(w.kondisi)}${weaponCompany ? ` · by ${escapeHtml(w.by_name || "-")}` : ""}</div>
                ${w.note ? `<div class="folder-date">${escapeHtml(w.note)}</div>` : ""}
              </div>
              <div>
                <div class="weapon-line"><span>Terjual ${w.sold}/${w.stock}${w.dipakai ? ` · Dipakai ${w.dipakai}` : ""}</span><span>${left ? `Sisa ${left}` : "Habis"}</span></div>
                <div class="weapon-bar"><span style="width:${(w.sold / w.stock) * 100}%"></span></div>
              </div>
              <div class="weapon-num"><span>Beli</span><b>${fmtExactMoney(w.harga_beli)}</b></div>
              <div class="weapon-num"><span>Jual</span><b>${fmtExactMoney(w.harga_jual)}</b></div>
              <div class="weapon-num"><span>Profit</span><b class="${p >= 0 ? "text-green" : "text-red"}">${fmtExactMoney(p)}</b></div>
              <div class="weapon-actions">
                <button type="button" class="btn-secondary btn-sm" data-edit="${escapeHtml(w.id)}">Edit</button>
                <button type="button" class="btn-danger-outline btn-sm" data-delete="${escapeHtml(w.id)}">Hapus</button>
              </div>
            </div>
          `;
        })
        .join("")
    : `<div class="card"><p class="muted">Belum ada data senjata.</p></div>`;
}

function openWeaponForm(row) {
  const w = row || { bandar: "", senjata: WEAPON_TYPES[0], kondisi: "Fresh", stock: 1, sold: 0, dipakai: 0, harga_beli: "", harga_jual: "", note: "" };
  const attr = (v) => escapeHtml(String(v ?? "")).replace(/"/g, "&quot;");
  const types = WEAPON_TYPES.includes(w.senjata) ? WEAPON_TYPES : [w.senjata, ...WEAPON_TYPES];
  const option = (v, sel) => `<option ${v === sel ? "selected" : ""}>${escapeHtml(v)}</option>`;

  const dlg = document.createElement("dialog");
  dlg.className = "ui-dialog weapon-dialog";
  dlg.innerHTML = `
    <form>
      <h3>${row ? "Edit Senjata" : "Tambah Senjata"}</h3>
      <div class="weapon-form">
        <label>Senjata<select name="senjata">${types.map((t) => option(t, w.senjata)).join("")}</select></label>
        <label>Kondisi<select name="kondisi">${["Fresh", "Second"].map((t) => option(t, w.kondisi)).join("")}</select></label>
        <label class="wide">Bandar<input name="bandar" required list="bandar-list" value="${attr(w.bandar)}" autocomplete="off" /></label>
        <label>Stock<input type="number" name="stock" required min="1" step="1" value="${w.stock}" /></label>
        <label>Terjual<input type="number" name="sold" required min="0" step="1" value="${w.sold}" /></label>
        <label class="wide">Dipakai sendiri<input type="number" name="dipakai" required min="0" step="1" value="${w.dipakai}" /></label>
        <label>Total beli ($)<input type="number" name="harga_beli" required min="0" step="0.01" value="${w.harga_beli}" /></label>
        <label>Total jual ($)<input type="number" name="harga_jual" min="0" step="0.01" value="${w.harga_jual}" /></label>
        <label class="wide">Catatan<input name="note" value="${attr(w.note)}" /></label>
      </div>
      <datalist id="bandar-list">${[...new Set(weaponRows.map((r) => r.bandar))].map((b) => `<option value="${attr(b)}"></option>`).join("")}</datalist>
      <p class="text-red weapon-error"></p>
      <div class="ui-dialog-actions">
        <button type="submit" class="btn-primary">Simpan</button>
        <button type="button" class="btn-secondary" data-cancel>Batal</button>
      </div>
    </form>
  `;
  document.body.appendChild(dlg);
  dlg.addEventListener("close", () => dlg.remove());
  dlg.querySelector("[data-cancel]").addEventListener("click", () => dlg.close());

  dlg.querySelector("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const error = dlg.querySelector(".weapon-error");
    const v = Object.fromEntries(new FormData(e.target));
    const payload = {
      senjata: v.senjata,
      kondisi: v.kondisi,
      bandar: v.bandar.trim(),
      stock: Number(v.stock),
      sold: Number(v.sold),
      dipakai: Number(v.dipakai),
      harga_beli: Number(v.harga_beli),
      harga_jual: Number(v.harga_jual || 0),
      note: v.note.trim(),
    };
    if (!payload.bandar) return (error.textContent = "Bandar wajib diisi.");
    if (payload.sold + payload.dipakai > payload.stock) return (error.textContent = "Terjual + dipakai gak boleh lebih dari stock.");

    const submit = e.target.querySelector('button[type="submit"]');
    submit.disabled = true;
    const query = row
      ? sb.from(weaponTable()).update(payload).eq("id", row.id)
      : sb.from(weaponTable()).insert(payload);
    const { error: saveError } = await query;
    if (saveError) {
      submit.disabled = false;
      error.textContent = "Gagal simpan: " + saveError.message;
      return;
    }
    dlg.close();
    await loadWeapons();
  });

  dlg.showModal();
}

document.getElementById("nav-weapons").addEventListener("click", openWeapons);
document.getElementById("btn-add-weapon").addEventListener("click", () => openWeaponForm());
document.getElementById("btn-weapon-refresh").addEventListener("click", loadWeapons);
document.getElementById("weapon-search").addEventListener("input", renderWeapons);
document.getElementById("weapon-filter").addEventListener("change", renderWeapons);
document.getElementById("weapon-list").addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-edit], button[data-delete]");
  if (!btn) return;
  const row = weaponRows.find((w) => w.id === (btn.dataset.edit || btn.dataset.delete));
  if (!row) return;
  if (btn.dataset.edit) return openWeaponForm(row);

  const ok = await uiDialog({ title: `Hapus ${row.senjata}?`, message: `Bandar ${row.bandar}. Data gak bisa dikembalikan.`, okText: "Hapus", danger: true });
  if (!ok) return;
  const { error } = await sb.from(weaponTable()).delete().eq("id", row.id);
  if (error) return alert("Gagal hapus: " + error.message);
  await loadWeapons();
});