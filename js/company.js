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
      return;
    }
    // jangan await di dalam callback
    setTimeout(async () => {
      const { data } = await sb.from("profiles").select("role").eq("id", session.user.id).maybeSingle();
      group.classList.toggle("hidden", !["company", "admin"].includes(data?.role));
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
// Setor/tarik dan anggota diatur di halaman Kelola Company, bisa dipakai semua yang punya akses.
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

function cashTableHtml(rows, canDelete) {
  if (!rows.length) return `<div class="card"><p class="muted">Belum ada setor atau tarik.</p></div>`;
  return `<div class="card"><div class="table-wrap"><table>
    <thead><tr><th>Waktu</th><th>Jenis</th><th class="num">Jumlah</th><th>Catatan</th><th>By</th>${canDelete ? "<th>Aksi</th>" : ""}</tr></thead>
    <tbody>${rows
      .map(
        (c) => `<tr>
          <td>${escapeHtml(formatTxDateTime(c.created_at))}</td>
          <td><span class="tx-type ${c.jenis === "setor" ? "tx-harvest" : "tx-buy"}">${c.jenis === "setor" ? "Setor" : "Tarik"}</span></td>
          <td class="num">${c.jenis === "setor" ? "" : "-"}${fmtExactMoney(c.amount)}</td>
          <td>${escapeHtml(c.note || "-")}</td>
          <td>${escapeHtml(c.by_name || "-")}</td>
          ${canDelete ? `<td><button type="button" class="btn-danger-outline btn-sm" data-cash-delete="${escapeHtml(c.id)}">Hapus</button></td>` : ""}
        </tr>`,
      )
      .join("")}</tbody>
  </table></div></div>`;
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
  stats.innerHTML =
    stat("Saldo", saldo) + stat("Dari Drugs", fromDrugs) + stat("Dari Senjata", fromWeapons) + stat("Setor - Tarik", manual);
  list.innerHTML = cashTableHtml(cash.sort(byNewest), false);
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

let companyAccounts = [];

function membersHtml() {
  return `<div class="table-wrap"><table>
    <thead><tr><th>Username</th><th>Status</th><th>Aksi</th></tr></thead>
    <tbody>${[...companyAccounts]
      .sort((a, b) => Number(b.role !== "user" && b.role !== "recruiter") - Number(a.role !== "user" && a.role !== "recruiter") || String(a.username).localeCompare(String(b.username)))
      .map((u) => {
        const member = u.role === "company";
        const status = u.role === "admin" ? "Admin (selalu bisa)" : member ? "Anggota" : "Bukan anggota";
        // anggota biasa gak bisa ubah akun sendiri, admin, atau recruiter
        const locked =
          u.role === "admin" ||
          u.id === AppState.currentUser?.id ||
          (u.role === "recruiter" && AppState.currentProfile?.role !== "admin");
        const action = locked
          ? "-"
          : `<button type="button" class="${member ? "btn-danger-outline" : "btn-secondary"} btn-sm" data-member="${escapeHtml(u.id)}">${member ? "Keluarkan" : "Masukkan"}</button>`;
        return `<tr><td>${escapeHtml(u.username || "-")}</td><td class="${member ? "text-green" : "muted"}">${status}</td><td>${action}</td></tr>`;
      })
      .join("")}</tbody>
  </table></div>`;
}

async function loadCompanyAdmin() {
  const members = document.getElementById("company-members");
  const cashBox = document.getElementById("company-cash-admin");
  const recap = document.getElementById("company-recap");

  const { data, error } = await sb.rpc("company_accounts");
  companyAccounts = data || [];
  members.innerHTML = error ? `<p class="text-red">Gagal memuat: ${escapeHtml(error.message)}</p>` : membersHtml();

  try {
    const [drugs, weapons, cash] = await Promise.all(
      ["company_transactions", "company_weapons", "company_cash"].map(fetchAllRows),
    );
    cashRows = cash.sort(byNewest);
    cashBox.innerHTML = cashTableHtml(cashRows, true);
    recap.innerHTML = recapHtml(drugs, weapons, cash);
  } catch (err) {
    cashBox.innerHTML = errorCard(err);
    recap.innerHTML = "";
  }
}

// masuk / keluar company = ganti role akunnya
async function toggleMember(e) {
  const btn = e.target.closest("button[data-member]");
  if (!btn) return;
  const user = companyAccounts.find((u) => u.id === btn.dataset.member);
  if (!user) return;

  const join = user.role !== "company";
  const ok = await uiDialog({
    title: join ? `Masukkan ${user.username} ke company?` : `Keluarkan ${user.username} dari company?`,
    message: join && user.role === "recruiter"
      ? "Akun ini recruiter. Kalau dimasukkan, hak recruiter-nya hilang."
      : join ? "Orangnya perlu refresh halaman." : "Inputan yang sudah ada tetap tersimpan.",
    okText: join ? "Masukkan" : "Keluarkan",
    danger: !join,
  });
  if (!ok) return;

  const { error } = await sb.rpc("company_set_member", { target: user.id, masuk: join });
  if (error) return alert("Gagal ubah anggota: " + error.message);
  await loadCompanyAdmin();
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

  byId("nav-company-admin").addEventListener("click", async () => {
    setActiveNav("nav-company-admin");
    showSection("company-admin-section");
    await loadCompanyAdmin();
  });
  byId("btn-company-admin-refresh").addEventListener("click", loadCompanyAdmin);
  byId("company-members").addEventListener("click", toggleMember);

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
    await loadCompanyAdmin();
  });

  byId("company-cash-admin").addEventListener("click", async (e) => {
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
    await loadCompanyAdmin();
  });
})();