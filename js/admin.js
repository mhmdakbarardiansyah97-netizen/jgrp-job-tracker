const ADMIN_EDGE_FUNCTION = "create-user";
const EDGE_REQUEST_TIMEOUT_MS = 15000;
let adminUsers = [];
let adminCreators = new Map(); // user_id -> pembuatnya
let adminCreatorsError = false;
const ADMIN_PER_PAGE = 10;
let adminPage = 0;

// nomor halaman: awal, akhir, dan sekitar halaman sekarang (dipakai juga di company.js)
function pagerHtml(page, pages) {
  if (pages < 2) return "";
  const nums = [...Array(pages).keys()].filter((i) => i === 0 || i === pages - 1 || Math.abs(i - page) <= 1);
  return `<div class="cash-pager">${nums
    .map((i, n) => `${n && i - nums[n - 1] > 1 ? '<span class="muted">…</span>' : ""}<button type="button" class="${i === page ? "btn-primary" : "btn-secondary"} btn-sm" data-page="${i}">${i + 1}</button>`)
    .join("")}</div>`;
}

function generateRandomPassword(length = 10) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#";
  let out = "";
  for (let i = 0; i < length; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function getSupabaseProjectUrl() {
  if (typeof SUPABASE_URL === "string" && SUPABASE_URL.trim()) {
    return SUPABASE_URL.trim().replace(/\/+$/, "");
  }
  if (sb?.supabaseUrl) {
    return String(sb.supabaseUrl).trim().replace(/\/+$/, "");
  }
  return "";
}

function getSupabaseAnonKey() {
  if (typeof SUPABASE_ANON_KEY === "string" && SUPABASE_ANON_KEY.trim()) {
    return SUPABASE_ANON_KEY.trim();
  }
  return "";
}

async function getValidAccessToken() {
  const { data: sessionData, error } = await sb.auth.getSession();
  if (!error && sessionData?.session?.access_token) {
    return sessionData.session.access_token;
  }

  const { data: refreshed } = await sb.auth.refreshSession();
  return refreshed?.session?.access_token || "";
}

async function invokeCreateUserEdge(payload) {
  const accessToken = await getValidAccessToken();
  if (!accessToken) {
    throw new Error("Session login habis. Logout lalu login ulang.");
  }

  const baseUrl = getSupabaseProjectUrl();
  const anonKey = getSupabaseAnonKey();
  if (!baseUrl) {
    throw new Error("SUPABASE_URL kosong di config.js.");
  }

  const endpoint = `${baseUrl}/functions/v1/${ADMIN_EDGE_FUNCTION}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EDGE_REQUEST_TIMEOUT_MS);

  try {
    const headers = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    };
    if (anonKey) {
      headers.apikey = anonKey;
    }

    const res = await fetch(endpoint, {
      method: "POST",
      mode: "cors",
      signal: controller.signal,
      headers,
      body: JSON.stringify(payload),
    });

    const rawText = await res.text();
    let parsed = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch (_) {}

    if (!res.ok) {
      const detail =
        parsed?.error ||
        parsed?.message ||
        parsed?.msg ||
        rawText ||
        `HTTP ${res.status}`;
      throw new Error(`${detail} (HTTP ${res.status})`);
    }

    if (parsed?.error) {
      throw new Error(parsed.error);
    }

    return parsed || { ok: true };
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error(
        `Timeout (${EDGE_REQUEST_TIMEOUT_MS / 1000}s) saat memanggil ${ADMIN_EDGE_FUNCTION}.`,
      );
    }
    const msg = String(err?.message || err);
    if (/failed to fetch|networkerror|load failed/i.test(msg)) {
      throw new Error(
        "Gagal terhubung ke Edge Function (CORS/Shields/DNS). Cek Logs & Settings create-user.",
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function openAdminPanel() {
  if (AppState.currentProfile?.role !== "admin") {
    alert("Akses khusus admin.");
    return;
  }

  AppState.activeSection = "admin-section";
  setActiveNav("btn-admin-panel");
  showSection("admin-section");
  document.getElementById("admin-user-data")?.classList.add("hidden");
  await loadAdminUsers();
}

async function loadAdminUsers() {
  const tbody = document.getElementById("admin-users-tbody");
  if (!tbody) return;

  const { data, error } = await sb
    .from("profiles")
    .select("id, username, role, is_recruiter, is_company, is_associate, created_at")
    .order("created_at", { ascending: false });

  if (error) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-red">Gagal load akun: ${escapeHtml(error.message)}</td></tr>`;
    return;
  }

  adminUsers = data || [];
  const creators = await sb.from("account_creators").select("user_id, by_id, by_name");
  adminCreatorsError = !!creators.error;
  adminCreators = new Map((creators.data || []).map((c) => [c.user_id, c]));
  fillCreatorFilter();
  renderAdminUsers();
}

// nama pembuat yang sekarang (ikut kalau diganti nama); kalau akunnya udah dihapus, pakai nama lama
function creatorName(userId) {
  const c = adminCreators.get(userId);
  if (!c) return "";
  return adminUsers.find((u) => u.id === c.by_id)?.username || c.by_name;
}

function fillCreatorFilter() {
  const select = document.getElementById("admin-creator-filter");
  if (!select) return;
  const chosen = select.value;
  const names = [...new Set([...adminCreators.keys()].map(creatorName))].sort((a, b) => a.localeCompare(b));
  select.innerHTML =
    `<option value="">Semua pembuat</option>` +
    names.map((n) => `<option value="by:${escapeHtml(n)}">oleh ${escapeHtml(n)}</option>`).join("") +
    `<option value="none">Tidak tercatat</option>`;
  select.value = chosen;
  if (select.selectedIndex < 0) select.value = "";
}

function renderAdminUsers() {
  const tbody = document.getElementById("admin-users-tbody");
  if (!tbody) return;

  const keyword = (document.getElementById("admin-search")?.value || "").trim().toLowerCase();
  const roleFilter = document.getElementById("admin-role-filter")?.value || "";
  const creatorFilter = document.getElementById("admin-creator-filter")?.value || "";
  const byCreator = (u) =>
    !creatorFilter || (creatorFilter === "none" ? !creatorName(u.id) : `by:${creatorName(u.id)}` === creatorFilter);
  const users = adminUsers.filter((u) => byCreator(u) &&
    String(u.username || "").toLowerCase().includes(keyword) && (!roleFilter || (roleFilter === "user" ? roleNames(u).length === 1 : roleNames(u).includes(roleFilter))),
  );

  const pages = Math.max(1, Math.ceil(users.length / ADMIN_PER_PAGE));
  adminPage = Math.min(adminPage, pages - 1);
  const pager = document.getElementById("admin-pager");
  if (pager) pager.innerHTML = pagerHtml(adminPage, pages);

  if (!users.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="muted">Akun tidak ditemukan.</td></tr>`;
    return;
  }

  tbody.innerHTML = users
    .slice(adminPage * ADMIN_PER_PAGE, (adminPage + 1) * ADMIN_PER_PAGE)
    .map((u) => {
      const cleanUser = String(u.username || "")
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, "");
      const email = `${cleanUser}@jgrp.local`;
      const created = u.created_at ? formatTxDateTime(u.created_at) : "-";
      const isSelf = u.id === AppState.currentProfile?.id;
      const actions = isSelf
        ? `<span class="muted">Akun kamu</span>`
        : `<button type="button" class="btn-secondary btn-sm" data-manage="${escapeHtml(u.id)}">Atur</button>`;
      return `
        <tr>
          <td>${escapeHtml(u.username || "-")}</td>
          <td>${escapeHtml(email)}</td>
          <td>${roleNames(u).map((r) => `<span class="role-chip role-${r}">${roleLabel(r)}</span>`).join(" ")}</td>
          <td class="text-green">Aktif</td>
          <td>${escapeHtml(created)}<small class="made-by">${adminCreatorsError ? "pembuat gagal dimuat" : creatorName(u.id) ? `oleh <b>${escapeHtml(creatorName(u.id))}</b>` : "pembuat tidak tercatat"}</small></td>
          <td>${actions}</td>
        </tr>
      `;
    })
    .join("");
}

async function downloadBackup(e) {
  const btn = e.currentTarget;
  const msg = document.getElementById("backup-msg");
  btn.disabled = true;
  msg.className = "muted";
  msg.textContent = "Menyiapkan backup...";

  try {
    const { data } = await invokeCreateUserEdge({ action: "backup" });
    if (!data) throw new Error("Data kosong. Edge Function sudah di-deploy ulang?");

    const now = new Date();
    const backup = { app: "jgrp-tracker", version: 1, exportedAt: now.toISOString(), data };
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
    link.download = `jgrp-backup-${toLocalInput(now.toISOString()).replace("T", "_").replace(":", "")}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);

    const total = Object.values(data).reduce((s, rows) => s + rows.length, 0);
    msg.className = "text-green";
    msg.textContent = `Backup diexport: ${data.profiles.length} akun, ${total} baris data.`;
  } catch (err) {
    console.error("[admin-backup]", err);
    msg.className = "text-red";
    msg.textContent = `Gagal: ${err?.message || err}`;
  } finally {
    btn.disabled = false;
  }
}

async function importBackup(e) {
  const input = e.currentTarget;
  const file = input.files?.[0];
  if (!file) return;
  const btn = document.getElementById("btn-import");
  const msg = document.getElementById("backup-msg");
  btn.disabled = true;
  msg.className = "muted";
  msg.textContent = "Mengecek file backup...";

  try {
    let backup;
    try {
      backup = JSON.parse(await file.text());
    } catch {
      throw new Error("File rusak atau bukan JSON.");
    }
    if (backup?.app !== "jgrp-tracker" || !backup.data) throw new Error("Ini bukan file backup JGRP Tracker.");

    // cek dulu, belum ada yang ditulis
    const check = await invokeCreateUserEdge({ action: "restore", backup, dryRun: true });
    if (!check?.result) throw new Error("Edge Function belum di-deploy ulang.");
    const found = Object.values(check.result).reduce((s, r) => s + r.restored, 0);
    const skipped = Object.values(check.result).reduce((s, r) => s + r.skipped, 0);
    const skipText = skipped ? ` ${skipped} baris dilewati karena akunnya sudah dihapus.` : "";

    if (!found) {
      msg.className = "muted";
      msg.textContent = `Tidak ada data yang perlu dikembalikan.${skipText}`;
      return;
    }

    const detail = Object.entries(check.result)
      .filter(([, r]) => r.restored)
      .map(([table, r]) => `${table}: ${r.restored}`)
      .join(", ");
    const ok = await uiDialog({
      title: "Import Backup",
      message: `Ada ${found} baris yang hilang (${detail}). Data yang sengaja dihapus setelah backup juga ikut balik.${skipText} Lanjutkan?`,
      okText: "Import",
    });
    if (!ok) {
      msg.textContent = "Import dibatalkan.";
      return;
    }

    msg.textContent = "Mengimpor data...";
    await invokeCreateUserEdge({ action: "restore", backup, dryRun: false });
    msg.className = "text-green";
    msg.textContent = `Import selesai: ${found} baris dikembalikan.${skipText} Refresh halaman buat lihat hasilnya.`;
  } catch (err) {
    console.error("[admin-import]", err);
    msg.className = "text-red";
    msg.textContent = `Gagal: ${err?.message || err}`;
  } finally {
    btn.disabled = false;
    input.value = ""; // biar file yang sama bisa dipilih lagi
  }
}

async function showUserData(user, btn) {
  const box = document.getElementById("admin-user-data");
  box.classList.remove("hidden");
  box.innerHTML = `<p class="muted">Memuat data...</p>`;
  btn.disabled = true;

  try {
    const data = await invokeCreateUserEdge({ action: "view_user", userId: user.id });
    const folders = buildFolders(
      (data.transactions || []).filter((t) => ["buy", "harvest", "sell"].includes(t.tx_type)),
    );

    const drugRows = folders
      .map((f) => {
        const profit = f.jualAmt - f.modal;
        const title = !f.buyTx ? "Tanpa Folder" : f.note || f.strain;
        return `<tr>
          <td>${escapeHtml(title)}</td>
          <td>${f.buyTx ? escapeHtml(formatTxDateTime(f.buyTx.created_at)) : "-"}</td>
          <td class="num">${f.bibit}</td>
          <td class="num">${f.panen}</td>
          <td class="num">${f.jualQty}</td>
          <td class="num">${fmtExactMoney(f.modal)}</td>
          <td class="num">${fmtExactMoney(f.jualAmt)}</td>
          <td class="num ${profit >= 0 ? "text-green" : "text-red"}">${fmtExactMoney(profit)}</td>
        </tr>`;
      })
      .join("");

    const weaponRowsHtml = (data.weapons || [])
      .map((w) => {
        const profit = weaponProfit(w);
        return `<tr>
          <td>${escapeHtml(w.senjata)}</td>
          <td>${escapeHtml(w.bandar)}</td>
          <td>${escapeHtml(w.kondisi)}</td>
          <td class="num">${w.sold}/${w.stock}</td>
          <td class="num">${w.dipakai || 0}</td>
          <td class="num">${fmtExactMoney(w.harga_beli)}</td>
          <td class="num">${fmtExactMoney(w.harga_jual)}</td>
          <td class="num ${profit >= 0 ? "text-green" : "text-red"}">${fmtExactMoney(profit)}</td>
        </tr>`;
      })
      .join("");

    const table = (heads, rows) =>
      rows
        ? `<div class="table-wrap"><table><thead><tr>${heads.map(([t, c]) => `<th class="${c || ""}">${t}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`
        : `<p class="muted">Belum ada data.</p>`;
    const n = "num";

    box.innerHTML = `
      <div class="folder-head">
        <h3>Data ${escapeHtml(user.username)}</h3>
        <button type="button" class="btn-secondary btn-sm" id="btn-close-user-data">Tutup</button>
      </div>
      <h4>Drugs Dealer</h4>
      ${table([["Folder"], ["Tanggal"], ["Bibit", n], ["Panen", n], ["Terjual", n], ["Modal", n], ["Jual", n], ["Profit", n]], drugRows)}
      <h4>Senjata</h4>
      ${data.weapons === null ? `<p class="muted">Tabel senjata belum bisa dibaca.</p>` : table([["Senjata"], ["Bandar"], ["Kondisi"], ["Terjual", n], ["Dipakai", n], ["Beli", n], ["Jual", n], ["Profit", n]], weaponRowsHtml)}
    `;
    box.querySelector("#btn-close-user-data").addEventListener("click", () => box.classList.add("hidden"));
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (err) {
    console.error("[admin-view-user]", err);
    box.innerHTML = `<p class="text-red">Gagal: ${escapeHtml(err?.message || String(err))}</p>`;
  } finally {
    btn.disabled = false;
  }
}

const ROLE_BOXES = [
  ["admin", "Boss (semua akses)"],
  ["is_recruiter", "Recruiter"],
  ["is_company", "Nightfall"],
  ["is_associate", "Associate"],
];

// satu jendela per akun: centang role + aksi akun
function openManageDialog(user, btn) {
  const dlg = document.createElement("dialog");
  dlg.className = "ui-dialog manage-dialog";
  const checked = (key) => (key === "admin" ? user.role === "admin" : user[key]) ? "checked" : "";
  dlg.innerHTML = `
    <h3></h3>
    <p class="muted">Role boleh lebih dari satu.</p>
    <div class="role-boxes"><label><input type="checkbox" checked disabled /> Member (semua akun punya)</label>${ROLE_BOXES.map(([key, label]) => `<label><input type="checkbox" data-role="${key}" ${checked(key)} /> ${label}</label>`).join("")}</div>
    <button type="button" class="btn-primary" data-do="roles">Simpan Role</button>
    <div class="manage-actions">
      <button type="button" class="btn-secondary" data-do="view_user">Lihat Data</button>
      <button type="button" class="btn-secondary" data-do="rename">Ganti Nama</button>
      <button type="button" class="btn-secondary" data-do="reset_password">Reset Password</button>
      <button type="button" class="btn-secondary text-red" data-do="delete">Hapus Akun</button>
    </div>
    <button type="button" class="btn-secondary" data-do="close">Tutup</button>
  `;
  dlg.querySelector("h3").textContent = `Atur ${user.username}`;
  document.body.appendChild(dlg);
  dlg.showModal();
  dlg.addEventListener("close", () => dlg.remove());

  dlg.addEventListener("click", async (e) => {
    const action = e.target.closest("button[data-do]")?.dataset.do;
    if (!action) return;
    const box = (key) => dlg.querySelector(`input[data-role="${key}"]`).checked;
    const roles = { role: box("admin") ? "admin" : "user", is_recruiter: box("is_recruiter"), is_company: box("is_company"), is_associate: box("is_associate") };
    dlg.close();
    if (action === "roles") await saveRoles(user, roles);
    else if (action !== "close") await runUserAction(action, user, btn);
  });
}

async function saveRoles(user, roles) {
  // jadiin atau copot admin itu besar efeknya, tanya dulu
  if ((roles.role === "admin") !== (user.role === "admin")) {
    const ok = await uiDialog({
      title: roles.role === "admin" ? `Jadikan ${user.username} admin?` : `Copot admin ${user.username}?`,
      message: roles.role === "admin" ? "Admin bisa hapus akun dan lihat semua data." : "Akses Panel Admin-nya hilang.",
      okText: "Ya",
      danger: true,
    });
    if (!ok) return;
  }
  const { data, error } = await sb.from("profiles").update(roles).eq("id", user.id).select();
  if (error || !data?.length) alert("Gagal ubah role: " + (error?.message || "database menolak."));
  else Object.assign(user, roles);
  renderAdminUsers();
}

async function handleUserAction(e) {
  const btn = e.target.closest("button[data-manage]");
  if (!btn) return;
  const user = adminUsers.find((u) => u.id === btn.dataset.manage);
  if (user) openManageDialog(user, btn);
}

async function runUserAction(action, user, btn) {
  const id = user.id;
  if (action === "view_user") return showUserData(user, btn);

  const payload = { action, userId: id };

  if (action === "rename") {
    const name = await uiDialog({
      title: `Ganti nama ${user.username}`,
      message: "Nama ini juga dipakai buat login. Kasih tau orangnya setelah diganti.",
      inputValue: user.username || "",
      okText: "Simpan",
    });
    if (name === null || name.trim() === user.username) return;
    if (!name.toLowerCase().replace(/[^a-z0-9._-]/g, "")) return alert("Username tidak valid.");
    payload.username = name.trim();
  }

  if (action === "delete") {
    const ok = await uiDialog({
      title: `Hapus akun ${user.username}?`,
      message: "Permanen, dan data milik akun ini bisa ikut terhapus.",
      okText: "Hapus",
      danger: true,
    });
    if (!ok) return;
  } else if (action === "reset_password") {
    const password = await uiDialog({
      title: `Reset password ${user.username}`,
      message: "Minimal 6 karakter. Catat sebelum disimpan.",
      inputValue: "",
      generate: () => generateRandomPassword(10),
      okText: "Simpan",
    });
    if (password === null) return;
    payload.password = password;
  }

  const resultBox = document.getElementById("admin-create-result");
  const resultMsg = document.getElementById("admin-create-msg");
  const show = (cls, text) => {
    resultBox?.classList.remove("hidden");
    if (resultMsg) {
      resultMsg.className = cls;
      resultMsg.textContent = text;
    }
  };

  btn.disabled = true;
  show("muted", "Memproses...");

  try {
    const result = await invokeCreateUserEdge(payload);
    if (action === "rename") {
      // Edge Function lama tidak kenal "rename" dan tidak balikin username
      if (!result?.username) throw new Error("Edge Function belum di-deploy ulang.");
      show("text-green", `Nama diganti. Sekarang login pakai: ${result.username}`);
      await loadAdminUsers();
    } else if (action === "delete") {
      show("text-green", `Akun ${user.username} dihapus.`);
      await loadAdminUsers();
    } else {
      show("text-green", `Password direset. Username: ${user.username} | Password: ${payload.password}`);
    }
  } catch (err) {
    console.error("[admin-user-action]", err);
    show("text-red", `Gagal: ${err?.message || err}`);
  } finally {
    btn.disabled = false;
  }
}

let adminEventsBound = false;

function bindAdminEvents() {
  if (adminEventsBound) return;
  adminEventsBound = true;

  document.getElementById("btn-admin-panel")?.addEventListener("click", (e) => {
    e.preventDefault();
    openAdminPanel();
  });

  document.getElementById("btn-back-jobs")?.addEventListener("click", (e) => {
    e.preventDefault();
    AppState.activeSection = "dashboard-section";
    openDashboard();
  });

  document.getElementById("btn-gen-pass")?.addEventListener("click", (e) => {
    e.preventDefault();
    const passInput = document.getElementById("new-user-password");
    if (passInput) passInput.value = generateRandomPassword(10);
  });

  document.getElementById("btn-copy-cred")?.addEventListener("click", async (e) => {
    e.preventDefault();
    const msg = document.getElementById("admin-create-msg")?.textContent || "";
    if (!msg) return;
    try {
      await navigator.clipboard.writeText(msg);
      alert("Credential berhasil di-copy.");
    } catch (_) {}
  });

  // cari / filter berubah: balik ke halaman 1
  const firstPage = () => {
    adminPage = 0;
    renderAdminUsers();
  };
  document.getElementById("admin-search")?.addEventListener("input", firstPage);
  document.getElementById("admin-pager")?.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-page]");
    if (!btn) return;
    adminPage = Number(btn.dataset.page);
    renderAdminUsers();
  });
  document.getElementById("btn-backup")?.addEventListener("click", downloadBackup);
  const importFile = document.getElementById("import-file");
  const importBtn = document.getElementById("btn-import");
  // onclick/onchange biar gak dobel kalau init dipanggil lagi
  if (importBtn) importBtn.onclick = () => importFile.click();
  if (importFile) importFile.onchange = importBackup;
  document.getElementById("admin-users-tbody")?.addEventListener("click", handleUserAction);
  document.getElementById("admin-role-filter")?.addEventListener("change", firstPage);
  document.getElementById("admin-creator-filter")?.addEventListener("change", firstPage);

  const form = document.getElementById("create-user-form");
  if (!form || form.dataset.bound === "1") return;
  form.dataset.bound = "1";

  const submitBtn = form.querySelector('button[type="submit"]');

  let isSubmitting = false;

  async function handleCreateUser(e) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === "function") {
        e.stopImmediatePropagation();
      }
    }

    if (isSubmitting) return;
    isSubmitting = true;

    const usernameInput = document.getElementById("new-user-username");
    const passwordInput = document.getElementById("new-user-password");
    const resultBox = document.getElementById("admin-create-result");
    const resultMsg = document.getElementById("admin-create-msg");

    const username = (usernameInput?.value || "").trim();
    const password = passwordInput?.value || "";
    const picked = (id) => Boolean(document.getElementById(id)?.checked);
    const roles = {
      role: picked("new-role-admin") ? "admin" : "user",
      is_recruiter: picked("new-role-recruiter"),
      is_company: picked("new-role-company"),
      is_associate: picked("new-role-associate"),
    };

    if (!username || password.length < 6) {
      resultBox?.classList.remove("hidden");
      if (resultMsg) {
        resultMsg.className = "text-red";
        resultMsg.textContent = "Gagal: Username wajib & password minimal 6 karakter.";
      }
      isSubmitting = false;
      return;
    }

    if (submitBtn) submitBtn.disabled = true;
    resultBox?.classList.remove("hidden");
    if (resultMsg) {
      resultMsg.className = "muted";
      resultMsg.textContent = "Membuat akun...";
    }

    try {
      const created = await invokeCreateUserEdge({ username, password, ...roles });
      const cleanUser = username.toLowerCase().replace(/[^a-z0-9._-]/g, "");
      const email = created?.email || `${cleanUser}@jgrp.local`;

      if (resultMsg) {
        resultMsg.className = "text-green";
        resultMsg.textContent = `Akun dibuat — Username: ${username} | Email: ${email} | Password: ${password} | Role: ${roleNames(roles).map(roleLabel).join(", ")}`;
      }

      if (usernameInput) usernameInput.value = "";
      if (passwordInput) passwordInput.value = "";
      form.querySelectorAll('input[type="checkbox"]:not(:disabled)').forEach((box) => (box.checked = false));
      await loadAdminUsers();

      // Pastikan tetap di Panel Admin (anti mental ke Dashboard)
      AppState.activeSection = "admin-section";
      setActiveNav("btn-admin-panel");
      showSection("admin-section");
    } catch (err) {
      console.error("[admin-create-user]", err);
      if (resultMsg) {
        resultMsg.className = "text-red";
        resultMsg.textContent = `Gagal: ${err?.message || err}`;
      }
      AppState.activeSection = "admin-section";
      setActiveNav("btn-admin-panel");
      showSection("admin-section");
    } finally {
      isSubmitting = false;
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  form.addEventListener("submit", handleCreateUser);
}