const DEFAULT_JOBS = [
  { key: "drugs", name: "Drugs Dealer", type: "grow", multiplier: 1 },
  { key: "farmer", name: "Farmer", type: "general", multiplier: 1 },
];

const STRAINS = [
  "O.G Green",
  "Sour Diesel",
  "Blue Dream",
  "Purple Kush",
  "Flame Kush",
];

const FolderUIState = {
  openKeys: new Set(),
  editingId: null, // id transaksi yang lagi diedit
  activeSubForm: new Map(), // key -> 'harvest' | 'sell' | null
  initialized: false,
  filter: "aktif", // 'aktif' | 'habis' | 'semua'
};

function folderStatus(f) {
  if (f.closed) return { label: "Ditutup", cls: "st-closed" };
  if (f.panen <= 0 && f.jualQty <= 0 && !f.children?.some((c) => moveInfo(c))) return { label: "Belum Panen", cls: "st-wait" };
  if (f.panen - f.jualQty > 0) return { label: "Ada Stok", cls: "st-stock" };
  return { label: "Habis", cls: "st-done" };
}

function setFolderFilter(filter) {
  FolderUIState.filter = filter;
  renderFolders(buildFolders(AppState.transactions));
}

function fmtExactMoney(val) {
  const num = Number(val || 0);
  return (num < 0 ? "-$" : "$") + Math.abs(num).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

// Popup pengganti confirm() / prompt(). Hasil: null = batal, selain itu isi input / true
function uiDialog({ title, message = "", inputValue, okText = "OK", danger = false, generate }) {
  const dlg = document.createElement("dialog");
  dlg.className = "ui-dialog";
  dlg.innerHTML = `
    <form method="dialog">
      <h3></h3>
      <p class="muted"></p>
      ${inputValue !== undefined ? `<div class="ui-dialog-field"><input type="text" ${generate ? 'minlength="6" placeholder="Password baru"' : ""} required autocomplete="off" />${generate ? `<button type="button" class="btn-secondary" data-generate>Acak</button>` : ""}</div>` : ""}
      <div class="ui-dialog-actions">
        <button value="ok" class="${danger ? "btn-danger-solid" : "btn-primary"}"></button>
        <button value="cancel" class="btn-secondary" formnovalidate>Batal</button>
      </div>
    </form>
  `;
  dlg.querySelector("h3").textContent = title;
  dlg.querySelector("p").textContent = message;
  dlg.querySelector('button[value="ok"]').textContent = okText;
  const input = dlg.querySelector("input");
  if (input) input.value = inputValue;
  dlg.querySelector("[data-generate]")?.addEventListener("click", () => {
    input.value = generate();
  });

  document.body.appendChild(dlg);
  dlg.showModal();
  input?.select();

  return new Promise((resolve) => {
    dlg.addEventListener("close", () => {
      const ok = dlg.returnValue === "ok";
      dlg.remove();
      resolve(ok ? (input ? input.value : true) : null);
    });
  });
}

// modal yang kepake buat senjata yang dipakai sendiri
function weaponUsedValue(w) {
  return (Number(w.harga_beli) / w.stock) * Number(w.dipakai || 0);
}
// profit = uang masuk - uang keluar. Yang dipakai sendiri cuma ngurangin sisa stok.
function weaponProfit(w) {
  return Number(w.harga_jual) - Number(w.harga_beli);
}

function setActiveNav(navId) {
  document.querySelectorAll(".sidebar .nav-item").forEach((el) => {
    el.classList.remove("active");
  });
  const target = document.getElementById(navId);
  if (target && target.classList.contains("nav-item")) {
    target.classList.add("active");
  }
}

function showSection(sectionId) {
  const ids = ["dashboard-section", "job-section", "weapon-section", "farm-section", "profile-section", "recruit-section", "admin-section", "cash-section", "company-admin-section", "company-map-section", "company-npc-section", "access-section"];
  ids.forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle("hidden", id !== sectionId);
  });
}

function formatTxDateTime(isoStr) {
  if (!isoStr) return "-";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr);
  return d.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function nowLocalInputValue() {
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  return now.toISOString().slice(0, 16);
}

function toIsoStrict(rawVal) {
  if (!rawVal) return null;
  const d = new Date(rawVal);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// urutan isi folder dari yang paling lama; kalau jamnya sama persis: beli, panen, baru jual
function compareTx(a, b) {
  const rank = { buy: 0, harvest: 1, sell: 2 };
  return (
    new Date(a.created_at) - new Date(b.created_at) ||
    rank[a.tx_type] - rank[b.tx_type] ||
    String(a.id).localeCompare(String(b.id))
  );
}

// input jam cuma sampai menit: catatan baru ditaruh sesudah yang udah ada di menit yang sama
function orderedIso(rawVal, skipId) {
  const iso = toIsoStrict(rawVal);
  if (!iso) return null;
  const start = new Date(iso).getTime();
  const sameMinute = (AppState.transactions || [])
    .filter((t) => String(t.id) !== String(skipId))
    .map((t) => new Date(t.created_at).getTime())
    .filter((ms) => ms >= start && ms < start + 60000);
  return sameMinute.length ? new Date(Math.min(Math.max(...sameMinute) + 1, start + 59999)).toISOString() : iso;
}

// Company pakai tabel sendiri, tampilannya sama dengan Drugs Dealer
function txTable() {
  return AppState.activeJob?.company ? "company_transactions" : "transactions";
}

// beli bibit susulan yang digabung ke folder yang sudah ada
function isAddBuy(tx) {
  return tx.tx_type === "buy" && /\[ADD\]/i.test(String(tx.note || ""));
}

// pindah sisa antar folder: dua baris berpasangan dengan kode yang sama
function moveInfo(tx) {
  const m = String(tx.note || "").match(/\[PINDAH-(KELUAR|MASUK):(\d+)\]/i);
  return m ? { out: m[1].toUpperCase() === "KELUAR", code: m[2] } : null;
}
function txQty(t) {
  return (moveInfo(t)?.out ? -1 : 1) * Number(t.qty || 0);
}
function folderTitle(f) {
  return f.note || `${f.strain} #${f.batch}`;
}

function parseRunMeta(tx) {
  const note = String(tx.note || "");
  const runMatch = note.match(/\[RUN:([^\]]+)\]/i);
  const strainMatch =
    note.match(/\[(O\.G Green|Sour Diesel|Blue Dream|Purple Kush|Flame Kush)\]/i) ||
    note.match(/\[STRAIN:([^\]]+)\]/i);

  const runKey = runMatch
    ? runMatch[1].trim()
    : tx.tx_type === "buy"
      ? tx.created_at
      : "UNLINKED";

  const strain = strainMatch ? strainMatch[1].trim() : "Umum";
  const cleanNote = note
    .replace(/\[RUN:[^\]]+\]/gi, "")
    .replace(/\[CLOSED\]/gi, "")
    .replace(/\[Orang\]/gi, "")
    .replace(/\[ADD\]/gi, "")
    .replace(/\[PINDAH-(KELUAR|MASUK):\d+\]/gi, "")
    .replace(/\[STRAIN:[^\]]+\]/gi, "")
    .replace(/\[(O\.G Green|Sour Diesel|Blue Dream|Purple Kush|Flame Kush)\]/gi, "")
    .trim();

  return { runKey, strain, cleanNote, toPerson: /\[Orang\]/i.test(note), isAdd: isAddBuy(tx) };
}

function buildRunNote(runKey, strain, noteRaw) {
  const parts = [];
  if (runKey) parts.push(`[RUN:${runKey}]`);
  if (strain) parts.push(`[${strain}]`);
  if (noteRaw) parts.push(noteRaw.trim());
  return parts.join(" ");
}

function buildFolders(txList) {
  const folders = new Map();

  const buys = (txList || [])
    .filter((t) => t.tx_type === "buy" && !isAddBuy(t))
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  for (const b of buys) {
    const { strain, cleanNote } = parseRunMeta(b);
    folders.set(b.created_at, {
      key: b.created_at,
      buyTx: b,
      closed: String(b.note || "").includes("[CLOSED]"),
      strain,
      note: cleanNote,
      bibit: Number(b.qty || 0),
      modal: Number(b.amount || 0),
      panen: 0,
      jualQty: 0,
      jualAmt: 0,
      children: [],
    });
  }

  for (const t of txList || []) {
    if (t.tx_type === "buy" && !isAddBuy(t)) continue;
    const { runKey, strain, cleanNote, toPerson } = parseRunMeta(t);
    let target = folders.get(runKey);

    if (!target) {
      if (!folders.has("UNLINKED")) {
        folders.set("UNLINKED", {
          key: "UNLINKED",
          buyTx: null,
          strain: "Tanpa Folder",
          note: "Transaksi lama / belum terikat pembelian",
          bibit: 0,
          modal: 0,
          panen: 0,
          jualQty: 0,
          jualAmt: 0,
          children: [],
        });
      }
      target = folders.get("UNLINKED");
    }

    const qty = txQty(t);
    const amt = Number(t.amount || 0);

    if (t.tx_type === "buy") {
      target.bibit += qty;
      target.modal += amt;
    }
    if (t.tx_type === "harvest") target.panen += qty;
    if (t.tx_type === "sell") {
      target.jualQty += qty;
      target.jualAmt += amt;
    }

    target.children.push({
      ...t,
      strain,
      cleanNote,
      toPerson,
    });
  }

  const list = Array.from(folders.values());

  // nomor batch per strain, dihitung dari pembelian paling lama
  const counter = {};
  list
    .filter((f) => f.buyTx)
    .reverse()
    .forEach((f) => {
      counter[f.strain] = (counter[f.strain] || 0) + 1;
      f.batch = counter[f.strain];
    });

  return list;
}

async function ensureDefaultJobs() {
  const { data: existing, error } = await sb
    .from("jobs")
    .select("*")
    .order("created_at", { ascending: true });

  if (error) {
    console.error("Gagal load jobs:", error.message);
    return [];
  }

  let jobs = existing || [];

  for (const def of DEFAULT_JOBS) {
    const found = jobs.find((j) => j.name.toLowerCase() === def.name.toLowerCase());
    if (!found && AppState.currentUser) {
      const { data: created, error: createErr } = await sb
        .from("jobs")
        .insert({
          user_id: AppState.currentUser.id,
          name: def.name,
          type: def.type,
          multiplier: def.multiplier,
        })
        .select()
        .single();

      if (!createErr && created) jobs.push(created);
    }
  }

  return jobs;
}

async function loadJobs() {
  AppState.jobs = await ensureDefaultJobs();
  await openDashboard();
}

async function openDashboard() {
  setActiveNav("nav-dashboard");
  showSection("dashboard-section");

  const statsEl = document.getElementById("dashboard-stats");
  if (!statsEl) return;

  const { data: allTx, error } = await sb
    .from("transactions")
    .select("job_id, tx_type, qty, amount, note, created_at");

  if (error) {
    statsEl.innerHTML = `<div class="stat-card"><div class="stat-label">Error</div><div class="stat-value text-red">${escapeHtml(error.message)}</div></div>`;
    return;
  }

  const txList = allTx || [];
  const drugsJob = AppState.jobs.find((j) => j.name.toLowerCase() === "drugs dealer");
  const drugsTx = drugsJob ? txList.filter((t) => t.job_id === drugsJob.id) : [];
  const total = (type, field) =>
    drugsTx.filter((t) => t.tx_type === type).reduce((s, t) => s + (field === "qty" ? txQty(t) : Number(t[field] || 0)), 0);

  const modal = total("buy", "amount");
  const income = total("sell", "amount");
  let stok = total("harvest", "qty") - total("sell", "qty");
  // sisa di folder yang sudah ditutup tidak dihitung sebagai stok
  buildFolders(drugsTx)
    .filter((f) => f.closed)
    .forEach((f) => { stok -= Math.max(f.panen - f.jualQty, 0); });

  // Senjata punya tabel sendiri, angkanya tidak digabung
  const { data: weapons, error: weaponError } = await sb
    .from("weapons")
    .select("stock, sold, dipakai, harga_beli, harga_jual");
  const sum = (fn) => (weapons || []).reduce((s, w) => s + fn(w), 0);

  const profitCell = (v) => `<td class="num ${v >= 0 ? "text-green" : "text-red"}">${fmtExactMoney(v)}</td>`;
  const row = (name, buy, sell, profit, extra) =>
    `<tr><td>${name}</td><td class="num">${fmtExactMoney(buy)}</td><td class="num">${fmtExactMoney(sell)}</td>${profitCell(profit)}<td class="num muted">${extra}</td></tr>`;
  const failRow = (name, msg) => `<tr><td>${name}</td><td colspan="4" class="muted">Belum bisa dimuat: ${escapeHtml(msg)}</td></tr>`;

  const rows = [row("Drugs Dealer", modal, income, income - modal, `Sisa stok ${stok.toLocaleString("en-US")}`)];

  if (weaponError) {
    rows.push(failRow("Senjata", weaponError.message));
  } else {
    const w = { buy: sum((x) => Number(x.harga_beli)), sell: sum((x) => Number(x.harga_jual)), profit: sum(weaponProfit) };
    rows.push(row("Senjata", w.buy, w.sell, w.profit, `Dipakai sendiri ${fmtExactMoney(sum(weaponUsedValue))}`));
  }

  if (typeof farmDashboardData === "function") {
    const farm = await farmDashboardData();
    if (farm.error) {
      rows.push(failRow("Farmer", farm.error.message));
    } else {
      const f = { buy: farm.totals.cost + farm.totals.tool, sell: farm.totals.gross, profit: farm.totals.profit };
      rows.push(row("Farmer", f.buy, f.sell, f.profit, `Hasil panen ${farm.totals.yield.toLocaleString("en-US")}`));
    }
  }

  statsEl.innerHTML = `
    <div class="card dash-card">
      <div class="table-wrap">
        <table class="dash-table">
          <thead><tr><th>Tracker</th><th class="num">Modal</th><th class="num">Pendapatan</th><th class="num">Profit</th><th class="num">Keterangan</th></tr></thead>
          <tbody>${rows.join("")}</tbody>
        </table>
      </div>
    </div>`;
}

async function openJobByName(jobName, navId) {
  const job = AppState.jobs.find((j) => j.name.toLowerCase() === jobName.toLowerCase());
  if (!job) return;
  setActiveNav(navId);
  showSection("job-section");
  await selectJob(job);
}

async function selectJob(job) {
  AppState.activeJob = job;

  FolderUIState.initialized = false;
  FolderUIState.openKeys.clear();
  FolderUIState.activeSubForm.clear();
  FolderUIState.filter = "aktif";
  FolderUIState.editingId = null;

  const isGrow = job.type === "grow";
  document.getElementById("active-job-title").textContent = job.name;
  document.getElementById("btn-company-refresh")?.classList.toggle("hidden", !job.company);
  // buang isi menu sebelumnya, biar tombol lama gak kepencet waktu masih memuat
  AppState.transactions = [];
  document.getElementById("folders-container").innerHTML = `<div class="card"><p class="muted">Memuat...</p></div>`;

  document.getElementById("active-job-subtitle").textContent = job.company
    ? "Data bareng anggota company. Tiap pembelian jadi satu folder."
    : isGrow
    ? "Tiap pembelian jadi satu folder."
    : "Input pengeluaran & pendapatan Farmer.";

  document.getElementById("btn-open-start-buy").classList.toggle("hidden", !isGrow);
  document.getElementById("btn-collapse-all")?.classList.toggle("hidden", !isGrow);
  document.getElementById("start-buy-card").classList.add("hidden");
  document.getElementById("folders-container").classList.toggle("hidden", !isGrow);
  document.getElementById("farmer-panel").classList.toggle("hidden", isGrow);

  const nowVal = nowLocalInputValue();
  ["buy-date", "expense-date", "income-date"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = nowVal;
  });

  await loadTransactions(job.id);
}

async function fetchCompanyTx() {
  // diambil per halaman, biar data lama gak kepotong batas 1000 baris
  const rows = [];
  while (true) {
    const { data, error } = await sb
      .from("company_transactions")
      .select("*")
      .order("created_at", { ascending: false })
      .order("id")
      .range(rows.length, rows.length + 999);
    if (error) return { error };
    if (!data?.length) return { data: rows };
    rows.push(...data);
  }
}

async function loadTransactions(jobId) {
  const { data, error } = jobId === "company"
    ? await fetchCompanyTx()
    : await sb
        .from("transactions")
        .select("*")
        .eq("job_id", jobId)
        .order("created_at", { ascending: false });

  // keburu pindah menu waktu masih memuat
  if (AppState.activeJob?.id !== jobId) return;

  if (error) {
    console.error("Gagal load transaksi:", error.message);
    document.getElementById("folders-container").innerHTML = `<div class="card"><p class="text-red">Gagal memuat: ${escapeHtml(error.message)}</p></div>`;
    return;
  }

  AppState.transactions = data || [];
  renderStats();

  if (AppState.activeJob?.type === "grow") {
    renderFolders(buildFolders(AppState.transactions));
  } else {
    renderFarmerTable();
  }
}

function renderStats() {
  const grid = document.getElementById("stats-grid");
  const job = AppState.activeJob;
  const tx = AppState.transactions;
  if (!job || !grid) return;

  if (job.type === "grow") {
    grid.classList.add("hidden");
    grid.innerHTML = "";
    return;
  }

  grid.classList.remove("hidden");
  const expense = tx.filter((t) => t.tx_type === "expense").reduce((s, t) => s + Number(t.amount || 0), 0);
  const income = tx.filter((t) => t.tx_type === "income").reduce((s, t) => s + Number(t.amount || 0), 0);
  const profit = income - expense;

  grid.innerHTML = `
    <div class="stat-card"><div class="stat-label">Pengeluaran</div><div class="stat-value">${fmtExactMoney(expense)}</div></div>
    <div class="stat-card"><div class="stat-label">Pendapatan</div><div class="stat-value">${fmtExactMoney(income)}</div></div>
    <div class="stat-card"><div class="stat-label">Profit Bersih</div><div class="stat-value ${profit >= 0 ? "text-green" : "text-red"}">${fmtExactMoney(profit)}</div></div>
  `;
}

// ringkasan detail di dalam folder
function folderDetailHtml(f, leftover, profit) {
  const average = f.jualQty ? f.jualAmt / f.jualQty : 0;
  const item = (label, value, cls = "") => `<div><span>${label}</span><b class="${cls}">${value}</b></div>`;
  return `
    <div class="folder-detail">
      ${item("Modal per bibit", f.bibit ? fmtExactMoney(f.modal / f.bibit) : "-")}
      ${item("Panen per bibit", f.bibit ? (f.panen / f.bibit).toLocaleString("en-US", { maximumFractionDigits: 2 }) : "-")}
      ${item("Harga jual rata-rata", average ? fmtExactMoney(average) : "-")}
      ${item("Perkiraan nilai sisa", average && leftover > 0 ? fmtExactMoney(average * leftover) : "-")}
      ${item("Balik modal", profit >= 0 ? "Sudah" : `Kurang ${fmtExactMoney(-profit)}`, profit >= 0 ? "text-green" : "text-red")}
      ${item("Margin", f.modal ? `${((profit / f.modal) * 100).toFixed(1)}%` : "-", profit >= 0 ? "text-green" : "text-red")}
    </div>
  `;
}

function renderFolders(folders) {
  const container = document.getElementById("folders-container");
  if (!folders.length) {
    container.innerHTML = `<div class="card"><p class="muted">Belum ada pembelian. Klik <strong>+ Pembelian</strong> buat mulai.</p></div>`;
    return;
  }

  const nowVal = nowLocalInputValue();

  const isDone = (f) => Boolean(f.buyTx) && f.closed; // masuk Selesai cuma kalau ditutup manual
  const groups = {
    aktif: folders.filter((f) => !isDone(f)),
    habis: folders.filter(isDone),
    semua: folders,
  };
  const current = FolderUIState.filter;
  const filterBar = `
    <div class="folder-filter">
      ${[["aktif", "Aktif"], ["habis", "Selesai"], ["semua", "Semua"]]
        .map(([key, label]) => `<button type="button" class="btn-secondary btn-sm ${current === key ? "active" : ""}" onclick="setFolderFilter('${key}')">${label} (${groups[key].length})</button>`)
        .join("")}
    </div>
  `;
  const emptyHtml = `<div class="card"><p class="muted">Gak ada folder di sini.</p></div>`;

  const foldersHtml = groups[current]
    .map((f) => {
      const isOpen = FolderUIState.openKeys.has(f.key);
      const activeSub = FolderUIState.activeSubForm.get(f.key) || null;
      const leftover = f.panen - f.jualQty;
      const sisa = f.closed ? -Math.max(leftover, 0) : leftover; // sisa folder yang ditutup = hangus
      const profit = f.jualAmt - f.modal;
      // harga rata-rata per unit dari penjualan NPC di folder ini
      const npc = f.children.filter((c) => c.tx_type === "sell" && !c.toPerson);
      const npcQty = npc.reduce((t, c) => t + Number(c.qty || 0), 0);
      const npcPrice = npcQty ? (npc.reduce((t, c) => t + Number(c.amount || 0), 0) / npcQty).toFixed(2) : "";
      const titleTime = f.buyTx ? formatTxDateTime(f.buyTx.created_at) : "Tanpa Folder";
      const encodedKey = encodeURIComponent(f.key);
      const status = f.buyTx ? folderStatus(f) : null;
      const title = !f.buyTx ? "Tanpa Folder" : f.note || `${f.strain} #${f.batch}`;
      const subtitle = f.buyTx
        ? `${titleTime}${f.note ? ` · ${f.strain} #${f.batch}` : ""}`
        : f.note;
      const isCompany = Boolean(AppState.activeJob?.company);
      const byBuyer = isCompany && f.buyTx ? ` · by ${f.buyTx.by_name || "-"}` : "";

      // stok berjalan, dihitung dari catatan paling lama
      let running = 0;
      const stockAfter = new Map();
      const oldestFirst = [...f.children].sort(compareTx);
      oldestFirst.forEach((c) => {
          const sign = c.tx_type === "harvest" ? 1 : c.tx_type === "sell" ? -1 : 0;
          running += sign * txQty(c);
          stockAfter.set(c.id, running);
        });

      // terbaru paling atas
      const childRows = [...oldestFirst]
        .reverse()
        .map((c) => {
          const isSell = c.tx_type === "sell";
          const isBuy = c.tx_type === "buy";
          const move = moveInfo(c);
          const kind = move ? (move.out ? "Pindah Keluar" : "Pindah Masuk")
            : isBuy ? "Beli Bibit" : isSell ? (c.toPerson ? "Jual Orang" : "Jual") : "Panen";
          return `
            <tr>
              <td>${escapeHtml(formatTxDateTime(c.created_at))}</td>
              <td><span class="tx-type ${isBuy ? "tx-buy" : isSell ? "tx-sell" : "tx-harvest"}">${kind}</span></td>
              <td class="num">${txQty(c)}</td>
              <td class="num">${(isSell || isBuy) && Number(c.qty) ? fmtExactMoney(c.amount / c.qty) : "-"}</td>
              <td class="num ${isBuy ? "text-red" : ""}">${isSell ? fmtExactMoney(c.amount) : isBuy ? `-${fmtExactMoney(c.amount)}` : "-"}</td>
              <td class="num">${stockAfter.get(c.id)}</td>
              <td>${escapeHtml(c.cleanNote || "-")}</td>
              ${isCompany ? `<td>${escapeHtml(c.by_name || "-")}</td>` : ""}
              <td>${move
                ? `<button type="button" class="btn-danger-outline" onclick="cancelMove('${move.code}')">Batal Pindah</button>`
                : `<button type="button" class="btn-secondary btn-edit" onclick="startEdit('${escapeHtml(c.id)}')">Edit</button> <button type="button" class="btn-danger-outline" onclick="deleteTx('${escapeHtml(c.id)}')">Hapus</button>`}</td>
            </tr>
          `;
        })
        .join("");

      // tujuan pindah: folder lain yang belum ditutup, bibitnya sama
      const targets = f.buyTx
        ? folders.filter((o) => o.buyTx && o.key !== f.key && !o.closed && o.strain.toLowerCase() === f.strain.toLowerCase())
        : [];

      const subFormHtml =
        activeSub === "pindah" && leftover > 0 && targets.length
          ? `
            <form class="compact-row sub-form" onsubmit="submitMove(event, decodeURIComponent('${encodedKey}'))">
              <label class="sub-field">Pindah ke<select name="target">${targets
                .map((o) => `<option value="${escapeHtml(encodeURIComponent(o.key))}">${escapeHtml(`${folderTitle(o)} (${formatTxDateTime(o.buyTx.created_at)})`)}</option>`)
                .join("")}</select></label>
              <label class="sub-field">Jumlah<input type="number" name="qty" required min="1" max="${leftover}" step="any" value="${leftover}" /></label>
              <button type="submit" class="btn-primary btn-sm">Pindahkan</button>
            </form>
          `
          : activeSub === "pindah"
          ? `<p class="muted sub-form">Belum ada folder ${escapeHtml(f.strain)} lain yang masih buka. Bikin dulu lewat + Pembelian.</p>`
          : activeSub === "buy"
          ? `
            <form class="compact-row sub-form" onsubmit="submitFolderChild(event, decodeURIComponent('${encodedKey}'), '${escapeHtml(f.strain)}', 'buy')">
              <input type="number" name="qty" required min="1" step="any" placeholder="Jumlah bibit" />
              <input type="number" name="amount" required min="0" step="0.01" placeholder="Modal ($0.00)" />
              <input type="datetime-local" name="date" required value="${nowVal}" />
              <input type="text" name="note" placeholder="Catatan beli" />
              <button type="submit" class="btn-primary btn-sm">Simpan Beli</button>
            </form>
          `
          : activeSub === "harvest"
          ? `
            <form class="compact-row sub-form" onsubmit="submitFolderChild(event, decodeURIComponent('${encodedKey}'), '${escapeHtml(f.strain)}', 'harvest')">
              <input type="number" name="qty" required min="1" step="any" placeholder="Hasil panen" />
              <input type="datetime-local" name="date" required value="${nowVal}" />
              <input type="text" name="note" placeholder="Catatan panen" />
              <button type="submit" class="btn-primary btn-sm">Simpan Panen</button>
            </form>
          `
          : activeSub === "orang"
            ? `
              <form class="compact-row sub-form" oninput="updateOrangTotal(this)" onsubmit="submitOrang(event, decodeURIComponent('${encodedKey}'), '${escapeHtml(f.strain)}')">
                <label class="sub-field">Jumlah<input type="number" name="qty" required min="1" max="${leftover}" step="any" value="${leftover}" /></label>
                <label class="sub-field">Harga per unit ($)<input type="number" name="price" required min="0" step="0.01" value="${npcPrice}" /></label>
                <label class="sub-field">Pembeli<input type="text" name="note" placeholder="Nama pembeli" /></label>
                <label class="sub-field">Waktu<input type="datetime-local" name="date" required value="${nowVal}" /></label>
                <div class="sub-field">Total<output>${npcPrice ? fmtExactMoney(leftover * npcPrice) : "-"}</output></div>
                <button type="submit" class="btn-primary btn-sm">Simpan</button>
              </form>
            `
          : activeSub === "sell"
            ? `
              <form class="compact-row sub-form" onsubmit="submitFolderChild(event, decodeURIComponent('${encodedKey}'), '${escapeHtml(f.strain)}', 'sell')">
                <input type="number" name="qty" required min="1" step="any" placeholder="Jumlah dijual" />
                <input type="number" name="amount" required min="0" step="0.01" placeholder="Hasil jual ($0.00)" />
                <input type="datetime-local" name="date" required value="${nowVal}" />
                <input type="text" name="note" placeholder="Catatan jual" />
                <button type="submit" class="btn-primary btn-sm">Simpan Jual</button>
              </form>
            `
            : "";

      return `
        <div class="card folder-card ${isDone(f) ? "folder-done" : ""}">
          <div class="folder-head" data-folder-key="${encodedKey}" onclick="toggleFolderFromEl(this)">
            <div class="folder-title-wrap">
              <div>
                <strong>${escapeHtml(title)}</strong>
                <div class="folder-date">${escapeHtml(subtitle + byBuyer)}</div>
              </div>
              ${status ? `<span class="folder-status ${status.cls}">${status.label}</span>` : ""}
            </div>
            <div class="folder-metrics">
              <div class="fm-item"><span>Bibit</span><b>${f.bibit}</b></div>
              <div class="fm-item"><span>Modal</span><b>${fmtExactMoney(f.modal)}</b></div>
              <div class="fm-item"><span>Panen</span><b>${f.panen}</b></div>
              <div class="fm-item"><span>Jual</span><b>${f.jualQty}</b><small>${fmtExactMoney(f.jualAmt)}</small></div>
              <div class="fm-item ${sisa > 0 ? "text-yellow" : sisa < 0 ? "text-red" : ""}"><span>Sisa</span><b>${sisa}</b></div>
              <div class="fm-item ${profit >= 0 ? "text-green" : "text-red"}"><span>Profit</span><b>${fmtExactMoney(profit)}</b></div>
              <span class="folder-chevron">${isOpen ? "▲" : "▼"}</span>
            </div>
          </div>

          <div class="folder-body ${isOpen ? "" : "hidden"}">
            <div class="folder-actions">
              ${f.key !== "UNLINKED" && !f.closed ? `
                <button type="button" class="btn-secondary btn-sm" data-folder-key="${encodedKey}" onclick="openFolderSubFormFromEl(this, 'buy')">+ Beli Bibit</button>
                <button type="button" class="btn-secondary btn-sm" data-folder-key="${encodedKey}" onclick="openFolderSubFormFromEl(this, 'harvest')">+ Panen</button>
                <button type="button" class="btn-secondary btn-sm" data-folder-key="${encodedKey}" onclick="openFolderSubFormFromEl(this, 'sell')">+ Jual</button>
                ${leftover > 0 ? `<button type="button" class="btn-secondary btn-sm" data-folder-key="${encodedKey}" onclick="openFolderSubFormFromEl(this, 'orang')">+ Jual ke Orang</button>` : ""}
              ` : ""}
              ${f.buyTx && leftover > 0 ? `<button type="button" class="btn-secondary btn-sm" data-folder-key="${encodedKey}" onclick="openFolderSubFormFromEl(this, 'pindah')">Pindah Sisa</button>` : ""}
              ${f.buyTx ? `<button type="button" class="btn-secondary btn-sm" onclick="startEdit('${escapeHtml(f.buyTx.id)}')">Edit Pembelian</button>` : ""}
              ${f.buyTx ? `<button type="button" class="btn-secondary btn-sm" data-folder-key="${encodedKey}" onclick="setFolderClosed(this, ${!f.closed})">${f.closed ? "Buka Lagi" : "Tutup Folder"}</button>` : ""}
              ${f.buyTx ? `<button type="button" class="btn-danger-outline btn-sm btn-delete-run" data-folder-key="${encodedKey}" onclick="deleteFolder(this)">Hapus Folder</button>` : `<button type="button" class="btn-danger-outline btn-sm btn-delete-run" data-folder-key="${encodedKey}" onclick="deleteFolder(this)">Hapus Semua</button>`}
            </div>

            ${subFormHtml}
            ${editFormHtml(f)}

            ${f.buyTx ? folderDetailHtml(f, leftover, profit) : ""}

            <div class="table-wrap" style="margin-top:10px;">
              <table class="folder-table ${isCompany ? "company-table" : ""}">
                <thead>
                  <tr>
                    <th>Waktu</th>
                    <th>Jenis</th>
                    <th class="num">Qty</th>
                    <th class="num">Harga/unit</th>
                    <th class="num">Hasil ($)</th>
                    <th class="num">Stok</th>
                    <th>Catatan</th>
                    ${isCompany ? "<th>By</th>" : ""}
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  ${childRows || `<tr><td colspan="${isCompany ? 9 : 8}" class="muted">Belum ada panen atau penjualan.</td></tr>`}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    })
    .join("");

  container.innerHTML = filterBar + (foldersHtml || emptyHtml);
}

// hapus folder sekalian semua catatan panen & jual di dalamnya
async function deleteFolder(el) {
  const key = decodeURIComponent(el.dataset.folderKey || "");
  if (AppState.activeJob?.company) await loadTransactions("company");
  const folder = buildFolders(AppState.transactions).find((f) => f.key === key);
  if (!folder) return;

  const ids = [folder.buyTx, ...folder.children].filter(Boolean).map((t) => t.id);
  const ok = await uiDialog({
    title: folder.buyTx ? "Hapus folder ini?" : "Hapus semua catatan tanpa folder?",
    message: `${folder.children.length} catatan panen/jual di dalamnya ikut terhapus permanen.`,
    okText: "Hapus",
    danger: true,
  });
  if (!ok) return;

  const { data, error } = await sb.from(txTable()).delete().in("id", ids).select();
  if (error || !data?.length) {
    alert("Gagal hapus folder: " + (error?.message || "database menolak hapus."));
    return;
  }

  FolderUIState.openKeys.delete(key);
  await loadTransactions(AppState.activeJob.id);
}

async function setFolderClosed(el, close) {
  const key = decodeURIComponent(el.dataset.folderKey || "");
  const folder = buildFolders(AppState.transactions).find((f) => f.key === key);
  if (!folder?.buyTx) return;

  const leftover = folder.panen - folder.jualQty;
  if (close) {
    const warning = leftover > 0 ? ` Sisa ${leftover} dihitung hangus (-${leftover}).` : "";
    if (!(await uiDialog({ title: "Tutup folder ini?", message: warning.trim(), okText: "Tutup Folder" }))) return;
  }

  const oldNote = String(folder.buyTx.note || "").replace(/\s*\[CLOSED\]/g, "");
  const { data, error } = await sb
    .from(txTable())
    .update({ note: close ? `${oldNote} [CLOSED]` : oldNote })
    .eq("id", folder.buyTx.id)
    .select();

  if (error || !data?.length) {
    alert("Gagal ubah folder: " + (error?.message || "database menolak update (cek policy UPDATE tabel transactions)."));
    return;
  }

  FolderUIState.openKeys.delete(key);
  FolderUIState.activeSubForm.delete(key);
  await loadTransactions(AppState.activeJob.id);
}

function toLocalInput(iso) {
  const d = new Date(iso);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

function editFormHtml(folder) {
  const id = String(FolderUIState.editingId);
  const tx = [folder.buyTx, ...folder.children].find((t) => t && String(t.id) === id);
  if (!tx) return "";

  const { cleanNote, isAdd } = parseRunMeta(tx);
  const isBuy = tx.tx_type === "buy" && !isAdd; // pembelian pertama (nama folder)
  const label = tx.tx_type === "buy" ? "pembelian" : tx.tx_type === "sell" ? "penjualan" : "panen";
  const money = tx.tx_type !== "harvest";

  return `
    <form class="compact-row sub-form" onsubmit="submitEdit(event, '${escapeHtml(tx.id)}')">
      <div class="edit-title">Edit ${label}</div>
      <input type="number" name="qty" required min="1" step="any" value="${Number(tx.qty || 0)}" title="${tx.tx_type === "buy" ? "Bibit" : "Qty"}" />
      ${money ? `<input type="number" name="amount" required min="0" step="0.01" value="${Number(tx.amount || 0)}" title="${tx.tx_type === "buy" ? "Modal" : "Hasil jual"} ($)" />` : ""}
      ${isBuy ? "" : `<input type="datetime-local" name="date" required value="${toLocalInput(tx.created_at)}" />`}
      <input type="text" name="note" value="${escapeHtml(cleanNote).replace(/"/g, "&quot;")}" placeholder="${isBuy ? "Nama folder" : "Catatan"}" />
      <button type="submit" class="btn-primary btn-sm">Simpan</button>
      <button type="button" class="btn-secondary btn-sm" onclick="startEdit(null)">Batal</button>
    </form>
  `;
}

function startEdit(id) {
  FolderUIState.editingId = id;
  FolderUIState.activeSubForm.clear();
  renderFolders(buildFolders(AppState.transactions));
}

async function submitEdit(event, id) {
  event.preventDefault();
  const tx = AppState.transactions.find((t) => String(t.id) === String(id));
  if (!tx) return;

  const fields = event.target.elements;
  // tag di dalam note (run, strain, closed) harus tetap ada
  const tags =
    String(tx.note || "").match(/\[(RUN:[^\]]+|STRAIN:[^\]]+|CLOSED|Orang|ADD|O\.G Green|Sour Diesel|Blue Dream|Purple Kush|Flame Kush)\]/gi) || [];
  const changes = {
    qty: Number(fields.namedItem("qty").value || 0),
    note: [...tags, fields.namedItem("note").value.trim()].filter(Boolean).join(" "),
  };

  const amount = fields.namedItem("amount");
  if (amount) changes.amount = Number(Number(amount.value || 0).toFixed(2));

  const date = fields.namedItem("date");
  if (date && date.value !== toLocalInput(tx.created_at)) changes.created_at = orderedIso(date.value, tx.id);

  const { data, error } = await sb.from(txTable()).update(changes).eq("id", tx.id).select();
  if (error || !data?.length) {
    alert("Gagal simpan: " + (error?.message || "database menolak update (cek policy UPDATE tabel transactions)."));
    return;
  }

  FolderUIState.editingId = null;
  await loadTransactions(AppState.activeJob.id);
}

function toggleFolder(key) {
  FolderUIState.initialized = true;
  if (FolderUIState.openKeys.has(key)) {
    FolderUIState.openKeys.delete(key);
    FolderUIState.activeSubForm.delete(key);
  } else {
    FolderUIState.openKeys.add(key);
  }
  renderFolders(buildFolders(AppState.transactions));
}

function toggleFolderFromEl(el) {
  const raw = el?.dataset?.folderKey;
  if (!raw) return;
  toggleFolder(decodeURIComponent(raw));
}

function openFolderSubFormFromEl(el, type) {
  const raw = el?.dataset?.folderKey;
  if (!raw) return;
  const key = decodeURIComponent(raw);
  FolderUIState.initialized = true;
  FolderUIState.openKeys.add(key);
  const curr = FolderUIState.activeSubForm.get(key);
  FolderUIState.activeSubForm.set(key, curr === type ? null : type);
  FolderUIState.editingId = null;
  renderFolders(buildFolders(AppState.transactions));
}

async function submitMove(event, sourceKey) {
  event.preventDefault();
  if (!AppState.activeJob || !AppState.currentUser) return;
  const form = event.target;
  const qty = Number(form.elements.qty.value || 0);
  const targetKey = decodeURIComponent(form.elements.target.value);
  const submit = form.querySelector('[type="submit"]');
  submit.disabled = true;

  // ambil data terbaru dulu, biar gak mindahin stok yang sudah dijual orang lain
  await loadTransactions(AppState.activeJob.id);
  const folders = buildFolders(AppState.transactions);
  const source = folders.find((f) => f.key === sourceKey);
  const target = folders.find((f) => f.key === targetKey);
  if (!source || !target || target.closed) return alert("Folder sudah berubah, coba ulang.");
  const leftover = source.panen - source.jualQty;
  if (!(qty > 0) || qty > leftover) return alert(`Sisa yang bisa dipindah cuma ${leftover}.`);

  const code = String(Date.now());
  const isCompany = Boolean(AppState.activeJob.company);
  const row = (folder, tag, text) => ({
    ...(isCompany ? {} : { job_id: AppState.activeJob.id, user_id: AppState.currentUser.id }),
    tx_type: "harvest",
    qty,
    amount: 0,
    created_at: new Date().toISOString(),
    note: buildRunNote(folder.key, folder.strain, `[PINDAH-${tag}:${code}] ${text}`),
  });
  // satu insert untuk dua baris: masuk dua-duanya atau gagal dua-duanya
  const { error } = await sb.from(txTable()).insert([
    row(source, "KELUAR", `ke ${folderTitle(target)}`),
    row(target, "MASUK", `dari ${folderTitle(source)}`),
  ]);
  if (error) {
    submit.disabled = false;
    return alert("Gagal pindah: " + error.message);
  }
  FolderUIState.activeSubForm.delete(sourceKey);
  await loadTransactions(AppState.activeJob.id);
}

async function cancelMove(code) {
  const ok = await uiDialog({ title: "Batalkan pindah sisa?", message: "Dua catatannya dihapus, stok balik ke folder asal.", okText: "Batalkan Pindah", danger: true });
  if (!ok) return;
  const ids = AppState.transactions.filter((t) => moveInfo(t)?.code === code).map((t) => t.id);
  const { error } = await sb.from(txTable()).delete().in("id", ids);
  if (error) return alert("Gagal batal: " + error.message);
  if (AppState.activeJob) await loadTransactions(AppState.activeJob.id);
}

function updateOrangTotal(form) {
  const qty = Number(form.elements.qty.value || 0);
  const price = Number(form.elements.price.value || 0);
  form.querySelector("output").textContent = qty && price ? fmtExactMoney(qty * price) : "-";
}

// jual eceran ke pemain lain: dicatat sebagai penjualan biasa + tag [Orang]
async function submitOrang(event, runKey, strain) {
  event.preventDefault();
  if (!AppState.activeJob || !AppState.currentUser) return;

  const form = event.target;
  const qty = Number(form.elements.qty.value || 0);
  const price = Number(form.elements.price.value || 0);
  const createdAt = orderedIso(form.elements.date.value);
  if (!createdAt) return alert("Waktu wajib diisi!");

  const ok = await insertTx({
    job_id: AppState.activeJob.id,
    user_id: AppState.currentUser.id,
    tx_type: "sell",
    qty,
    amount: Number((qty * price).toFixed(2)),
    created_at: createdAt,
    note: buildRunNote(runKey, strain, `[Orang] ${form.elements.note.value.trim()}`),
  });

  if (ok) {
    FolderUIState.initialized = true;
    FolderUIState.activeSubForm.set(runKey, null);
    FolderUIState.openKeys.add(runKey);
    renderFolders(buildFolders(AppState.transactions)); // biar formnya ketutup
  }
}

async function submitFolderChild(event, runKey, strain, txType) {
  event.preventDefault();
  if (!AppState.activeJob || !AppState.currentUser) return;

  const form = event.target;
  const qty = Number(form.elements.qty.value || 0);
  const amt = txType === "harvest" ? 0 : Number(Number(form.elements.amount.value || 0).toFixed(2));
  const createdAt = orderedIso(form.elements.date.value);
  const noteRaw = (form.elements.note?.value || "").trim();

  if (!createdAt) return alert("Waktu wajib diisi!");

  const ok = await insertTx({
    job_id: AppState.activeJob.id,
    user_id: AppState.currentUser.id,
    tx_type: txType,
    qty,
    amount: amt,
    created_at: createdAt,
    note: buildRunNote(runKey, strain, txType === "buy" ? `[ADD] ${noteRaw}` : noteRaw),
  });

  if (ok) {
    FolderUIState.initialized = true;
    FolderUIState.activeSubForm.set(runKey, null);
    FolderUIState.openKeys.add(runKey);
    renderFolders(buildFolders(AppState.transactions)); // biar formnya ketutup
  }
}

function renderFarmerTable() {
  const tbody = document.getElementById("farmer-tbody");
  tbody.innerHTML = "";

  AppState.transactions.forEach((t) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${escapeHtml(formatTxDateTime(t.created_at))}</td>
      <td>${t.tx_type === "income" ? "PENDAPATAN" : "PENGELUARAN"}</td>
      <td>${Number(t.qty || 0) > 0 ? Number(t.qty) : "-"}</td>
      <td>${fmtExactMoney(t.amount)}</td>
      <td>${escapeHtml(t.note || "-")}</td>
      <td><button type="button" class="btn-danger-outline" onclick="deleteTx('${escapeHtml(t.id)}')">Hapus</button></td>
    `;
    tbody.appendChild(tr);
  });
}

async function deleteTx(id) {
  if (!(await uiDialog({ title: "Hapus data ini?", message: "Data yang dihapus gak bisa dikembalikan.", okText: "Hapus", danger: true }))) return;
  const { error } = await sb.from(txTable()).delete().eq("id", id);
  if (error) {
    alert("Gagal hapus transaksi: " + error.message);
    return;
  }
  if (AppState.activeJob) await loadTransactions(AppState.activeJob.id);
}

// daftar role satu akun; "user" kalau gak punya role tambahan
function roleNames(u) {
  const names = ["user"]; // semua akun punya akses user, role lain cuma tambahan
  if (u.role === "admin") names.push("admin");
  if (u.is_recruiter) names.push("recruiter");
  if (u.is_company) names.push("company");
  if (u.is_associate) names.push("associate");
  return names;
}

// nama yang ditampilin; kunci di database tetap yang lama
function roleLabel(key) {
  return { user: "member", admin: "boss", company: "nightfall" }[key] || key;
}

function openProfile() {
  setActiveNav(null);
  showSection("profile-section");
  document.getElementById("profile-username").textContent = AppState.currentProfile?.username || "-";
  const profileRole = document.getElementById("profile-role");
  profileRole.textContent = AppState.currentProfile?.role || "user";
  // role tambahan diambil terbaru dari database
  sb.from("profiles").select("role, is_recruiter, is_company, is_associate").eq("id", AppState.currentUser?.id).maybeSingle()
    .then(({ data }) => { if (data) profileRole.textContent = roleNames(data).map(roleLabel).join(", "); });
  document.getElementById("profile-msg").textContent = "";
}

async function insertTx(payload) {
  // tabel company gak punya job_id; user_id & nama "by" diisi database
  const { job_id, user_id, ...shared } = payload;
  const row = AppState.activeJob?.company ? shared : payload;
  const { error } = await sb.from(txTable()).insert(row);
  if (error) {
    alert("Gagal simpan: " + error.message);
    return false;
  }
  await loadTransactions(AppState.activeJob.id);
  return true;
}

function bindTrackerEvents() {
  document.getElementById("nav-dashboard").addEventListener("click", openDashboard);
  document.getElementById("nav-drugs").addEventListener("click", () => openJobByName("Drugs Dealer", "nav-drugs"));
  document.getElementById("nav-farmer")?.addEventListener("click", () => openJobByName("Farmer", "nav-farmer"));
  document.getElementById("btn-user-profile").addEventListener("click", openProfile);

  document.getElementById("btn-collapse-all")?.addEventListener("click", () => {
    FolderUIState.initialized = true;
    FolderUIState.openKeys.clear();
    FolderUIState.activeSubForm.clear();
    renderFolders(buildFolders(AppState.transactions));
  });

  const startBuyCard = document.getElementById("start-buy-card");
  document.getElementById("btn-open-start-buy").addEventListener("click", () => {
    document.getElementById("buy-date").value = nowLocalInputValue();
    startBuyCard.classList.remove("hidden");
  });
  document.getElementById("btn-cancel-start-buy").addEventListener("click", () => {
    startBuyCard.classList.add("hidden");
  });

  document.getElementById("form-start-buy").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!AppState.activeJob || !AppState.currentUser) return;

    const picked = toIsoStrict(document.getElementById("buy-date").value);
    if (!picked) return alert("Waktu nanam / beli wajib diisi!");
    const stamp = new Date(picked);
    const now = new Date();
    stamp.setSeconds(now.getSeconds(), now.getMilliseconds());
    const plantedAt = stamp.toISOString();

    const strain = document.getElementById("buy-strain").value;
    const noteRaw = document.getElementById("buy-note").value.trim();

    FolderUIState.filter = "aktif";
    const ok = await insertTx({
      job_id: AppState.activeJob.id,
      user_id: AppState.currentUser.id,
      tx_type: "buy",
      qty: Number(document.getElementById("buy-qty").value || 0),
      amount: Number(Number(document.getElementById("buy-amount").value || 0).toFixed(2)),
      created_at: plantedAt,
      note: buildRunNote(plantedAt, strain, noteRaw),
    });

    if (ok) {
      FolderUIState.initialized = true;
      FolderUIState.openKeys.add(plantedAt);
      document.getElementById("buy-qty").value = "";
      document.getElementById("buy-amount").value = "";
      document.getElementById("buy-note").value = "";
      startBuyCard.classList.add("hidden");
    }
  });

  document.querySelectorAll("[data-farmer-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.farmerMode;
      document.querySelectorAll("[data-farmer-mode]").forEach((b) => b.classList.toggle("active", b === btn));
      document.getElementById("form-expense").classList.toggle("hidden", mode !== "expense");
      document.getElementById("form-income").classList.toggle("hidden", mode !== "income");
    });
  });

  document.getElementById("form-expense").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!AppState.activeJob || !AppState.currentUser) return;
    const createdAt = toIsoStrict(document.getElementById("expense-date").value);
    if (!createdAt) return alert("Hari & jam wajib diisi!");

    const ok = await insertTx({
      job_id: AppState.activeJob.id,
      user_id: AppState.currentUser.id,
      tx_type: "expense",
      qty: Number(document.getElementById("expense-qty").value || 0),
      amount: Number(Number(document.getElementById("expense-amount").value || 0).toFixed(2)),
      created_at: createdAt,
      note: document.getElementById("expense-note").value.trim(),
    });
    if (ok) {
      document.getElementById("expense-qty").value = "";
      document.getElementById("expense-amount").value = "";
      document.getElementById("expense-note").value = "";
    }
  });

  document.getElementById("form-income").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!AppState.activeJob || !AppState.currentUser) return;
    const createdAt = toIsoStrict(document.getElementById("income-date").value);
    if (!createdAt) return alert("Hari & jam wajib diisi!");

    const ok = await insertTx({
      job_id: AppState.activeJob.id,
      user_id: AppState.currentUser.id,
      tx_type: "income",
      qty: Number(document.getElementById("income-qty").value || 0),
      amount: Number(Number(document.getElementById("income-amount").value || 0).toFixed(2)),
      created_at: createdAt,
      note: document.getElementById("income-note").value.trim(),
    });
    if (ok) {
      document.getElementById("income-qty").value = "";
      document.getElementById("income-amount").value = "";
      document.getElementById("income-note").value = "";
    }
  });
}