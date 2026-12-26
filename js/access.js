// Hak Akses: menu mana yang muncul, dan halaman centang-centangnya (Boss).
// Ini cuma ngatur tampilan. Yang jaga datanya aturan database (roles_access.sql).
(() => {
  const byId = (id) => document.getElementById(id);
  const ROLES = ["member", "associate", "company", "recruiter"];
  const MENUS = [
    ["npc", "Lokasi NPC"],
    ["company", "Menu company (uang, drugs, senjata, jejak)"],
    ["recruit", "Buat Akun"],
  ];
  const HEAD = { member: "Member", associate: "Associate", company: "Nightfall", recruiter: "Recruiter" };
  let mine = null;

  function apply() {
    const boss = mine?.role === "admin";
    byId("associate-group").classList.toggle("hidden", !mine?.npc);
    byId("company-group").classList.toggle("hidden", !mine?.company);
    byId("recruit-group").classList.toggle("hidden", !mine?.recruit);
    byId("boss-group").classList.toggle("hidden", !boss);
    byId("nav-access").classList.toggle("hidden", !boss);
    showBadge();
  }

  function showBadge() {
    if (!mine) return;
    byId("user-badge").textContent = roleNames(mine).map(roleLabel).join(", ");
  }

  async function refresh() {
    const { data, error } = await sb.rpc("my_access");
    if (error) console.error("Gagal cek akses:", error.message);
    mine = data || null;
    apply();
  }

  async function loadTable() {
    const box = byId("access-table");
    const { data, error } = await sb.from("role_access").select("*");
    if (error) {
      box.innerHTML = `<p class="text-red">Gagal memuat: ${escapeHtml(error.message)}</p>`;
      return;
    }
    const on = new Set((data || []).filter((r) => r.allowed).map((r) => `${r.role}|${r.menu}`));
    box.innerHTML = `<div class="table-wrap"><table class="access-table">
      <thead><tr><th>Menu</th>${ROLES.map((r) => `<th>${HEAD[r]}</th>`).join("")}</tr></thead>
      <tbody>
        <tr><td>Tracker pribadi dan Chat</td>${ROLES.map(() => `<td><input type="checkbox" checked disabled /></td>`).join("")}</tr>
        ${MENUS.map(([menu, label]) => `<tr><td>${label}</td>${ROLES.map((role) =>
          `<td><input type="checkbox" data-role="${role}" data-menu="${menu}" aria-label="${label} untuk ${HEAD[role]}" ${on.has(`${role}|${menu}`) ? "checked" : ""} /></td>`).join("")}</tr>`).join("")}
      </tbody></table></div>`;
  }

  byId("access-table").addEventListener("change", async (e) => {
    const box = e.target;
    const { role, menu } = box.dataset;
    const msg = byId("access-msg");
    // Member = semua akun, jadi tanya dulu
    if (role === "member" && box.checked) {
      const ok = await uiDialog({ title: "Buka buat semua akun?", message: "Kolom Member artinya SEMUA akun dapet menu ini.", okText: "Buka" });
      if (!ok) { box.checked = false; return; }
    }
    box.disabled = true;
    const { data, error } = await sb.from("role_access").update({ allowed: box.checked }).eq("role", role).eq("menu", menu).select();
    box.disabled = false;
    if (error || !data?.length) {
      box.checked = !box.checked;
      msg.className = "text-red";
      msg.textContent = "Gagal simpan: " + (error?.message || "database menolak.");
      return;
    }
    msg.className = "text-green";
    msg.textContent = "Tersimpan. Akun lain perlu refresh halaman.";
    await refresh();
  });

  byId("nav-access").addEventListener("click", async () => {
    setActiveNav("nav-access");
    showSection("access-section");
    byId("access-msg").textContent = "";
    await loadTable();
  });

  byId("btn-user-menu").addEventListener("click", showBadge);

  sb.auth.onAuthStateChange((event, session) => {
    if (!session) {
      mine = null;
      apply();
      byId("access-table").innerHTML = "";
      return;
    }
    // jangan await di dalam callback
    setTimeout(refresh, 0);
  });
})();
