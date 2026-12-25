// Blok menu company di sidebar. Yang boleh baca/tulis dijaga RLS di database (company.sql).
const COMPANY_NAME = "Nightfall Co."; // ganti nama company di sini

(() => {
  const byId = (id) => document.getElementById(id);
  const group = byId("company-group");
  const refresh = byId("btn-company-refresh");
  byId("company-label").textContent = COMPANY_NAME;

  sb.auth.onAuthStateChange((event, session) => {
    if (!session) {
      group.classList.add("hidden");
      // jangan tinggalin peta di halaman setelah logout
      byId("company-map-img").removeAttribute("src");
      byId("company-map-img").classList.add("hidden");
      return;
    }
    // jangan await di dalam callback
    setTimeout(async () => {
      const { data } = await sb.from("profiles").select("role, is_company").eq("id", session.user.id).maybeSingle();
      group.classList.toggle("hidden", !(data?.is_company || data?.role === "admin"));
    }, 0);
  });

  byId("nav-company-drugs").addEventListener("click", async () => {
    setActiveNav("nav-company-drugs");
    showSection("job-section");
    await selectJob({ id: "company", name: `Drugs · ${COMPANY_NAME}`, type: "grow", company: true });
  });

  byId("nav-company-weapons").addEventListener("click", () => openWeapons(true));

  // ambil inputan anggota lain tanpa nutup folder yang lagi dibuka
  refresh.addEventListener("click", async () => {
    refresh.disabled = true;
    await loadTransactions("company");
    refresh.disabled = false;
  });
})();

// Uang company: saldo = jual - beli (drugs & senjata company) + setor - tarik
// Setor/tarik ada di Uang Company, rekap & jejak aktivitas di Kelola Company (anggota diatur di Panel Admin). Semua yang punya akses bisa pakai.
let cashRows = [];

async function fetchAllRows(table) {
  const rows = [];
  while (true) {
    const { data, error } = await sb.from(table).select("*").order("id").range(rows.length, rows.length + 999);
    if (error) throw error;
    if (!data?.length) return rows;
    rows.push(...data);
  }
}

const sumRows = (rows, fn) => rows.reduce((s, r) => s + Number(fn(r) || 0), 0);
const byNewest = (a, b) => new Date(b.created_at) - new Date(a.created_at);
const errorCard = (error) => `<div class="card"><p class="text-red">Gagal memuat: ${escapeHtml(error.message)}</p></div>`;

// semua uang masuk (+) dan keluar (-): drugs, senjata, setor/tarik
function ledgerRows(drugs, weapons, cash) {
  const rows = [];
  const add = (group, at, label, value, note, by, cashId) => {
    if (Number(value)) rows.push({ group, created_at: at, label, value: Number(value), note, by, cashId });
  };
  drugs.forEach((t) => {
    if (t.tx_type !== "buy" && t.tx_type !== "sell") return;
    const { strain, cleanNote, toPerson } = parseRunMeta(t);
    const buy = t.tx_type === "buy";
    const label = buy ? "Beli Bibit" : toPerson ? "Jual Orang" : "Jual Drugs";
    const note = [strain, cleanNote].filter((x) => x && x !== "-").join(" · ");
    add("drugs", t.created_at, label, buy ? -t.amount : t.amount, note, t.by_name);
  });
  // jual pakai waktu penjualan terakhir (data lama yang belum punya: tanggal input)
  weapons.forEach((w) => {
    add("senjata", w.created_at, "Beli Senjata", -w.harga_beli, `${w.senjata} · ${w.bandar}`, w.by_name);
    add("senjata", w.sold_at || w.created_at, "Jual Senjata", w.harga_jual, `${w.senjata} · ${w.bandar}`, w.sold_by || w.by_name);
  });
  cash.forEach((c) => {
    const masuk = c.jenis === "setor";
    add("cash", c.created_at, masuk ? "Setor" : "Tarik", masuk ? c.amount : -c.amount, c.note, c.by_name, c.id);
  });
  return rows.sort(byNewest);
}

const LEDGER_PER_PAGE = 10;
let ledger = [];
let ledgerFilter = "semua";
let ledgerPage = 0;

function renderLedger() {
  const rows = ledger.filter((r) => ledgerFilter === "semua" || r.group === ledgerFilter);
  const pages = Math.max(1, Math.ceil(rows.length / LEDGER_PER_PAGE));
  ledgerPage = Math.min(Math.max(ledgerPage, 0), pages - 1);
  const shown = rows.slice(ledgerPage * LEDGER_PER_PAGE, (ledgerPage + 1) * LEDGER_PER_PAGE);

  const option = (value, text) => `<option value="${value}" ${ledgerFilter === value ? "selected" : ""}>${text}</option>`;
  const head = `<div class="cash-history-head"><h3>Riwayat keluar masuk</h3>
    <select id="cash-filter">${option("semua", "Semua")}${option("drugs", "Drugs")}${option("senjata", "Senjata")}${option("cash", "Setor / Tarik")}</select></div>`;
  const pager = pagerHtml(ledgerPage, pages);
  const list = document.getElementById("cash-list");
  if (!shown.length) {
    list.innerHTML = `<div class="card">${head}<p class="muted">Belum ada uang keluar masuk.</p></div>`;
    return;
  }
  list.innerHTML = `<div class="card">${head}<div class="table-wrap"><table>
    <thead><tr><th>Waktu</th><th>Jenis</th><th class="num">Masuk</th><th class="num">Keluar</th><th>Keterangan</th><th>By</th><th>Aksi</th></tr></thead>
    <tbody>${shown
      .map(
        (r) => `<tr>
          <td>${escapeHtml(formatTxDateTime(r.created_at))}</td>
          <td><span class="tx-type ${r.value > 0 ? "tx-harvest" : "tx-buy"}">${r.label}</span></td>
          <td class="num text-green">${r.value > 0 ? fmtExactMoney(r.value) : "-"}</td>
          <td class="num text-red">${r.value < 0 ? fmtExactMoney(-r.value) : "-"}</td>
          <td>${escapeHtml(r.note || "-")}</td>
          <td>${escapeHtml(r.by || "-")}</td>
          <td>${r.cashId ? `<button type="button" class="btn-danger-outline btn-sm" data-cash-delete="${escapeHtml(r.cashId)}">Hapus</button>` : ""}</td>
        </tr>`,
      )
      .join("")}</tbody>
  </table></div>${pager}</div>`;
}

async function loadCash() {
  const stats = document.getElementById("cash-stats");
  const list = document.getElementById("cash-list");
  let drugs, weapons, cash;
  try {
    [drugs, weapons, cash] = await Promise.all(
      ["company_transactions", "company_weapons", "company_cash"].map(fetchAllRows),
    );
  } catch (error) {
    stats.innerHTML = "";
    list.innerHTML = errorCard(error);
    return;
  }

  const fromDrugs = sumRows(drugs, (t) => (t.tx_type === "sell" ? t.amount : t.tx_type === "buy" ? -t.amount : 0));
  const fromWeapons = sumRows(weapons, (w) => Number(w.harga_jual) - Number(w.harga_beli));
  const manual = sumRows(cash, (c) => (c.jenis === "setor" ? c.amount : -c.amount));
  const saldo = Number((fromDrugs + fromWeapons + manual).toFixed(2));

  const stat = (label, value) =>
    `<div class="stat-card"><div class="stat-label">${label}</div><div class="stat-value ${value < 0 ? "text-red" : value > 0 ? "text-green" : ""}">${fmtExactMoney(value)}</div></div>`;
  // stok: folder yang sudah ditutup gak dihitung
  const drugStock = sumRows(buildFolders(drugs).filter((f) => !f.closed), (f) => Math.max(f.panen - f.jualQty, 0));
  const gunStock = sumRows(weapons, (w) => w.stock - w.sold - (w.dipakai || 0));
  const stock = (label, value) =>
    `<div class="stat-card"><div class="stat-label">${label}</div><div class="stat-value">${value.toLocaleString("en-US")}</div></div>`;
  stats.innerHTML =
    stat("Saldo", saldo) + stat("Dari Drugs", fromDrugs) + stat("Dari Senjata", fromWeapons) + stat("Setor - Tarik", manual) +
    stock("Sisa Stok Drugs", drugStock) + stock("Sisa Senjata", gunStock);
  cashRows = cash; // dipakai tombol Hapus
  ledger = ledgerRows(drugs, weapons, cash);
  renderLedger();
}

// siapa input apa; nama "by" = orang yang pertama kali input
function recapHtml(drugs, weapons, cash) {
  const people = new Map();
  const person = (r) => {
    const key = r.user_id || r.by_name || "-";
    if (!people.has(key)) people.set(key, { name: r.by_name || "-", count: 0, buy: 0, sell: 0, setor: 0, tarik: 0, last: "" });
    const p = people.get(key);
    p.count += 1;
    if (!p.last || new Date(r.created_at) > new Date(p.last)) p.last = r.created_at;
    return p;
  };
  drugs.forEach((t) => {
    const p = person(t);
    if (t.tx_type === "buy") p.buy += Number(t.amount || 0);
    if (t.tx_type === "sell") p.sell += Number(t.amount || 0);
  });
  weapons.forEach((w) => {
    const p = person(w);
    p.buy += Number(w.harga_beli || 0);
    p.sell += Number(w.harga_jual || 0);
  });
  cash.forEach((c) => { person(c)[c.jenis] += Number(c.amount || 0); });

  if (!people.size) return `<p class="muted">Belum ada inputan.</p>`;
  const money = (v) => `<td class="num">${v ? fmtExactMoney(v) : "-"}</td>`;
  return `<div class="table-wrap"><table>
    <thead><tr><th>Nama</th><th class="num">Input</th><th class="num">Beli</th><th class="num">Jual</th><th class="num">Setor</th><th class="num">Tarik</th><th>Terakhir input</th></tr></thead>
    <tbody>${[...people.values()]
      .sort((a, b) => b.count - a.count)
      .map((p) => `<tr><td>${escapeHtml(p.name)}</td><td class="num">${p.count}</td>${money(p.buy)}${money(p.sell)}${money(p.setor)}${money(p.tarik)}<td>${escapeHtml(formatTxDateTime(p.last))}</td></tr>`)
      .join("")}</tbody>
  </table></div>`;
}

// Jejak aktivitas: diisi database (company_log.sql), di sini cuma ditampilin
const LOG_PER_PAGE = 10;
let logGroups = [];
let logPage = 0;

const plainNote = (row) => parseRunMeta(row).cleanNote.replace(/^-$/, "");

function rowLabel(source, row) {
  if (source === "company_weapons") {
    return `Senjata ${row.senjata} · ${row.bandar} · stok ${row.stock} · terjual ${row.sold} · beli ${fmtExactMoney(row.harga_beli)} · jual ${fmtExactMoney(row.harga_jual)}`;
  }
  if (source === "company_cash") {
    return `${row.jenis === "setor" ? "Setor" : "Tarik"} ${fmtExactMoney(row.amount)}${row.note ? ` · ${row.note}` : ""}`;
  }
  const { strain, toPerson } = parseRunMeta(row);
  const name = row.tx_type === "buy" ? (isAddBuy(row) ? "Tambah Bibit" : "Beli Bibit") : row.tx_type === "sell" ? (toPerson ? "Jual Orang" : "Jual") : "Panen";
  return `${name} ${strain} · qty ${row.qty}${Number(row.amount) ? ` · ${fmtExactMoney(row.amount)}` : ""}`;
}

const LOG_FIELDS = {
  company_transactions: { qty: "qty", amount: "harga", created_at: "tanggal" },
  company_weapons: { senjata: "senjata", bandar: "bandar", kondisi: "kondisi", stock: "stok", sold: "terjual", dipakai: "dipakai", harga_beli: "beli", harga_jual: "jual", note: "catatan", created_at: "tanggal" },
  company_cash: { jenis: "jenis", amount: "jumlah", note: "catatan", created_at: "tanggal" },
};

// "sebelum → sesudah" untuk tiap kolom yang berubah
function changeText(source, before, after) {
  const money = ["amount", "harga_beli", "harga_jual"];
  const show = (key, v) =>
    key === "created_at" ? formatTxDateTime(v) : money.includes(key) ? fmtExactMoney(v) : String(v ?? "") || "-";
  const changes = Object.entries(LOG_FIELDS[source])
    .filter(([key]) => String(before[key] ?? "") !== String(after[key] ?? ""))
    .map(([key, label]) => `${label} ${show(key, before[key])} → ${show(key, after[key])}`);
  if (source === "company_transactions") {
    const closed = (row) => String(row.note || "").includes("[CLOSED]");
    if (closed(before) !== closed(after)) changes.unshift(closed(after) ? "Tutup folder" : "Buka folder");
    if (plainNote(before) !== plainNote(after)) changes.push(`catatan ${plainNote(before) || "-"} → ${plainNote(after) || "-"}`);
  }
  return changes.join(", ") || "catatan diubah";
}

function logText(rows) {
  const { source, action, old_data: first, new_data: after } = rows[0];
  if (action === "ubah") {
    return rows.map((r) => `${rowLabel(source, r.old_data)}: ${changeText(source, r.old_data, r.new_data)}`).join("; ");
  }
  const isDrugs = source === "company_transactions";
  if (isDrugs && moveInfo(first)) return `${action === "hapus" ? "Batal pindah" : "Pindah"} sisa ${first.qty}`;
  const head = isDrugs && action === "hapus" && rows.find((r) => r.old_data.tx_type === "buy" && !isAddBuy(r.old_data));
  if (head) return `Folder drugs ${parseRunMeta(head.old_data).strain} (${rows.length} catatan, modal ${fmtExactMoney(head.old_data.amount)})`;
  return rows.map((r) => rowLabel(source, r.old_data)).join("; ");
}

function renderLog() {
  const box = document.getElementById("company-log");
  const person = document.getElementById("log-person").value;
  const action = document.getElementById("log-action").value;
  const groups = logGroups.filter(
    (g) => (!person || (g[0].by_name || "-") === person) && (!action || g[0].action === action),
  );
  const pages = Math.max(1, Math.ceil(groups.length / LOG_PER_PAGE));
  logPage = Math.min(logPage, pages - 1);
  if (!groups.length) {
    box.innerHTML = `<p class="muted">Belum ada aktivitas.</p>`;
    return;
  }
  const names = { tambah: ["Tambah", "text-green"], ubah: ["Ubah", "log-edit"], hapus: ["Hapus", "text-red"] };
  box.innerHTML = `<div class="table-wrap"><table class="log-table">
    <thead><tr><th>Waktu</th><th>Siapa</th><th>Aksi</th><th>Detail</th></tr></thead>
    <tbody>${groups
      .slice(logPage * LOG_PER_PAGE, (logPage + 1) * LOG_PER_PAGE)
      .map((rows) => {
        const [text, cls] = names[rows[0].action] || [rows[0].action, ""];
        // kalau yang diubah/dihapus itu inputan orang lain, kasih tau punya siapa
        const owners = [...new Set(rows.map((r) => r.old_data.by_name || "-"))].filter((n) => n !== rows[0].by_name);
        const owner = rows[0].action !== "tambah" && owners.length ? ` <span class="muted">(input ${escapeHtml(owners.join(", "))})</span>` : "";
        return `<tr>
          <td>${escapeHtml(formatTxDateTime(rows[0].deleted_at))}</td>
          <td>${escapeHtml(rows[0].by_name || "-")}</td>
          <td class="${cls}">${escapeHtml(text)}</td>
          <td>${escapeHtml(logText(rows))}${owner}</td>
        </tr>`;
      })
      .join("")}</tbody>
  </table></div>${pagerHtml(logPage, pages)}`;
}

async function loadLog() {
  const box = document.getElementById("company-log");
  let rows;
  try {
    rows = await fetchAllRows("company_log");
  } catch (error) {
    box.innerHTML = `<p class="text-red">Gagal memuat: ${escapeHtml(error.message)}</p>`;
    return;
  }
  // satu aksi (misal hapus 1 folder = banyak baris) punya waktu yang sama, digabung jadi satu
  const groups = new Map();
  rows
    .map((r) => ({ ...r, action: r.action || "hapus" }))
    .sort((a, b) => new Date(b.deleted_at) - new Date(a.deleted_at))
    .forEach((r) => {
      const key = `${r.deleted_at}|${r.user_id}|${r.source}|${r.action}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    });
  logGroups = [...groups.values()];

  const select = document.getElementById("log-person");
  const chosen = select.value;
  const people = [...new Set(rows.map((r) => r.by_name || "-"))].sort();
  select.innerHTML = `<option value="">Semua orang</option>` + people.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join("");
  select.value = people.includes(chosen) ? chosen : "";
  logPage = 0;
  renderLog();
}

async function loadCompanyAdmin() {
  loadLog();
  const recap = document.getElementById("company-recap");
  try {
    const [drugs, weapons, cash] = await Promise.all(
      ["company_transactions", "company_weapons", "company_cash"].map(fetchAllRows),
    );
    recap.innerHTML = recapHtml(drugs, weapons, cash);
  } catch (err) {
    recap.innerHTML = errorCard(err);
  }
}

(() => {
  const byId = (id) => document.getElementById(id);
  byId("cash-title").textContent = `Uang · ${COMPANY_NAME}`;
  byId("company-admin-title").textContent = `Kelola · ${COMPANY_NAME}`;

  byId("nav-company-cash").addEventListener("click", async () => {
    setActiveNav("nav-company-cash");
    showSection("cash-section");
    await loadCash();
  });
  byId("btn-cash-refresh").addEventListener("click", loadCash);
  byId("cash-list").addEventListener("change", (e) => {
    if (e.target.id !== "cash-filter") return;
    ledgerFilter = e.target.value;
    ledgerPage = 0;
    renderLedger();
  });
  byId("cash-list").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-page]");
    if (!btn) return;
    ledgerPage = Number(btn.dataset.page);
    renderLedger();
  });

  byId("nav-company-admin").addEventListener("click", async () => {
    setActiveNav("nav-company-admin");
    showSection("company-admin-section");
    await loadCompanyAdmin();
  });
  byId("btn-company-admin-refresh").addEventListener("click", loadCompanyAdmin);
  ["log-person", "log-action"].forEach((id) =>
    byId(id).addEventListener("change", () => {
      logPage = 0;
      renderLog();
    }),
  );
  byId("company-log").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-page]");
    if (!btn) return;
    logPage = Number(btn.dataset.page);
    renderLog();
  });

  byId("cash-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    const amount = Number(Number(form.elements.amount.value || 0).toFixed(2));
    if (!(amount > 0)) return alert("Jumlah harus lebih dari 0.");

    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    const { error } = await sb
      .from("company_cash")
      .insert({ jenis: form.elements.jenis.value, amount, note: form.elements.note.value.trim() });
    submit.disabled = false;
    if (error) return alert("Gagal simpan: " + error.message);
    form.reset();
    ledgerPage = 0;
    await loadCash();
  });

  byId("cash-list").addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-cash-delete]");
    if (!btn) return;
    const row = cashRows.find((c) => String(c.id) === btn.dataset.cashDelete);
    if (!row) return;
    const ok = await uiDialog({
      title: "Hapus catatan ini?",
      message: `${row.jenis === "setor" ? "Setor" : "Tarik"} ${fmtExactMoney(row.amount)}. Saldo ikut berubah.`,
      okText: "Hapus",
      danger: true,
    });
    if (!ok) return;
    // .select() biar ketahuan kalau database diam-diam menolak
    const { data, error } = await sb.from("company_cash").delete().eq("id", row.id).select();
    if (error || !data?.length) return alert("Gagal hapus: " + (error?.message || "database menolak."));
    await loadCash();
  });
})();

// Peta: gambarnya disimpan di database (company_peta.sql), jadi cuma anggota yang bisa ambil
(() => {
  const byId = (id) => document.getElementById(id);
  const img = byId("company-map-img");
  const msg = byId("company-map-msg");
  byId("company-map-title").textContent = `Peta · ${COMPANY_NAME}`;

  byId("nav-company-map").addEventListener("click", async () => {
    setActiveNav("nav-company-map");
    showSection("company-map-section");
    byId("company-map-box").classList.remove("zoom");
    msg.textContent = img.getAttribute("src") ? "" : "Memuat...";

    const { data, error } = await sb.from("company_assets").select("data").eq("name", "peta").maybeSingle();
    if (error || !data) {
      img.removeAttribute("src");
      img.classList.add("hidden");
      msg.textContent = "Gagal memuat peta: " + (error?.message || "belum ada, jalankan company_peta.sql.");
      return;
    }
    img.src = data.data;
    img.classList.remove("hidden");
    msg.textContent = "";
  });

  img.addEventListener("click", () => byId("company-map-box").classList.toggle("zoom"));
})();