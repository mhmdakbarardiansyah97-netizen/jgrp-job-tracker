// Menu "Buat Akun" buat role recruiter. Hak aslinya dicek lagi di Edge Function.
(() => {
  const byId = (id) => document.getElementById(id);
  const nav = byId("nav-recruit");
  const form = byId("recruit-form");
  const msg = byId("recruit-msg");
  const copy = byId("btn-recruit-copy");

  const say = (text, cls, canCopy = false) => {
    msg.className = cls;
    msg.textContent = text;
    copy.classList.toggle("hidden", !canCopy);
  };

  sb.auth.onAuthStateChange((event, session) => {
    if (!session) {
      nav.classList.add("hidden");
      say("", "muted");
      return;
    }
    // jangan await di dalam callback
    setTimeout(async () => {
      const { data } = await sb.from("profiles").select("is_recruiter").eq("id", session.user.id).maybeSingle();
      nav.classList.toggle("hidden", !data?.is_recruiter);
    }, 0);
  });

  nav.addEventListener("click", () => {
    setActiveNav("nav-recruit");
    showSection("recruit-section");
    say("", "muted");
  });

  byId("btn-recruit-gen").addEventListener("click", () => {
    byId("recruit-password").value = generateRandomPassword(10);
  });

  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(msg.textContent);
      copy.textContent = "Tersalin";
      setTimeout(() => { copy.textContent = "Copy"; }, 1500);
    } catch (_) {}
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const username = byId("recruit-username").value.trim();
    const password = byId("recruit-password").value;
    if (!username || password.length < 6) return say("Username wajib diisi, password minimal 6 karakter.", "text-red");

    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    say("Membuat akun...", "muted");
    try {
      await invokeCreateUserEdge({ username, password, role: "user" });
      say(`Username: ${username} | Password: ${password}`, "text-green", true);
      form.reset();
    } catch (err) {
      say(`Gagal: ${err?.message || err}`, "text-red");
    } finally {
      submit.disabled = false;
    }
  });
})();