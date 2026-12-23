// Bar atas: jam WIB, menu profil, dan peringatan ganti password.
(() => {
  const byId = (id) => document.getElementById(id);
  const menu = byId("user-menu");
  const menuBtn = byId("btn-user-menu");

  /* jam WIB, ikut waktu Jakarta walau perangkatnya beda zona */
  const clock = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const tick = () => { byId("wib-time").textContent = clock.format(new Date()).replace(".", ":"); };
  tick();
  setInterval(tick, 1000);

  /* menu profil */
  const setOpen = (open) => {
    menu.classList.toggle("hidden", !open);
    menuBtn.setAttribute("aria-expanded", String(open));
  };
  menuBtn.addEventListener("click", () => setOpen(menu.classList.contains("hidden")));
  menu.addEventListener("click", (e) => { if (e.target.closest("button:not([data-pick-theme])")) setOpen(false); });
  document.addEventListener("click", (e) => { if (!e.target.closest(".user-area")) setOpen(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setOpen(false); });

  /* popup ganti password */
  const dialog = byId("password-dialog");
  const form = byId("change-password-form");
  const msg = byId("profile-msg");
  const openPassword = () => {
    form.reset();
    form.querySelectorAll('input[type="text"]').forEach((i) => { i.type = "password"; });
    msg.textContent = "";
    dialog.showModal();
  };
  byId("btn-change-password").addEventListener("click", openPassword);
  byId("btn-warn-password").addEventListener("click", openPassword);
  byId("btn-cancel-password").addEventListener("click", () => dialog.close());

  const say = (text, cls) => { msg.className = cls; msg.textContent = text; };
  // ditangkap di dialog duluan, biar handler lama di form gak ikut jalan
  dialog.addEventListener("submit", async (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    const current = byId("current-password-input").value;
    const next = byId("new-password-input").value;
    if (next !== byId("confirm-password-input").value) return say("Ulangi password barunya gak sama.", "text-red");

    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    say("Menyimpan...", "muted");
    try {
      // cek password lama pakai client terpisah, biar sesi login yang sekarang gak keganggu
      const { data } = await sb.auth.getUser();
      const checker = window.supabase.createClient(sb.supabaseUrl, sb.supabaseKey, {
        auth: { persistSession: false, autoRefreshToken: false, storageKey: "cek-password" },
      });
      const check = await checker.auth.signInWithPassword({ email: data.user.email, password: current });
      if (check.error) return say("Password lama salah.", "text-red");

      const { error } = await sb.auth.updateUser({ password: next, data: { must_change_password: false } });
      if (error) return say(`Gagal: ${error.message}`, "text-red");
      form.reset();
      say("Password berhasil diganti.", "text-green");
      setTimeout(() => dialog.close(), 1200);
    } catch (err) {
      say(`Gagal: ${err.message || err}`, "text-red");
    } finally {
      submit.disabled = false;
    }
  }, true);

  /* huruf avatar ngikut username */
  const nameLabel = byId("user-name-label");
  new MutationObserver(() => {
    byId("user-avatar").textContent = nameLabel.textContent.trim().charAt(0).toUpperCase() || "?";
  }).observe(nameLabel, { childList: true, characterData: true, subtree: true });

  /* peringatan: tanda dipasang Edge Function waktu akun dibuat / password di-reset admin */
  const showWarning = (user) => {
    byId("password-warning").classList.toggle("hidden", !user?.user_metadata?.must_change_password);
  };
  sb.auth.onAuthStateChange((event, session) => {
    showWarning(session?.user);
    if (session && (event === "INITIAL_SESSION" || event === "SIGNED_IN")) {
      setTimeout(async () => {
        const { data } = await sb.auth.getUser();
        if (data?.user) showWarning(data.user);
      }, 0);
    }
  });
})();