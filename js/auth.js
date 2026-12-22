async function checkSession() {
  const { data, error } = await sb.auth.getSession();
  if (error) {
    console.error("Gagal cek session:", error.message);
    return;
  }

  if (data?.session?.user) {
    await handleAuthenticatedUser(data.session.user);
  }
}

async function handleAuthenticatedUser(user) {
  AppState.currentUser = user;

  const { data: profile, error: profileError } = await sb
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  if (profileError) {
    console.warn("Profil belum ditemukan, pakai fallback:", profileError.message);
  }

  if (profile && profile.is_active === false) {
    await sb.auth.signOut();
    AppState.currentUser = null;
    AppState.currentProfile = null;
    document.getElementById("login-error").textContent = "Akun dinonaktifkan oleh Admin.";
    document.getElementById("app-view").classList.add("hidden");
    document.getElementById("login-view").classList.remove("hidden");
    return;
  }

  const fallbackUsername = user.email ? user.email.split("@")[0] : "user";
  AppState.currentProfile = profile || {
    username: fallbackUsername,
    role: "user",
    is_active: true,
  };

  document.getElementById("login-error").textContent = "";
  document.getElementById("login-view").classList.add("hidden");
  document.getElementById("app-view").classList.remove("hidden");
  document.getElementById("user-badge").textContent = AppState.currentProfile.role;
  document.getElementById("user-name-label").textContent = AppState.currentProfile.username;

  const adminBtn = document.getElementById("btn-admin-panel");
  if (AppState.currentProfile.role === "admin") {
    adminBtn.classList.remove("hidden");
  } else {
    adminBtn.classList.add("hidden");
  }

  await loadJobs();
}

function bindAuthEvents() {
  const loginForm = document.getElementById("login-form");
  const logoutBtn = document.getElementById("btn-logout");
  const changePassForm = document.getElementById("change-password-form");

  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    const rawInput = document.getElementById("login-username").value.trim();
    const password = document.getElementById("login-password").value;
    const errEl = document.getElementById("login-error");
    const submitBtn = loginForm.querySelector('button[type="submit"]');

    const email = rawInput.includes("@") ? rawInput.toLowerCase() : toFakeEmail(rawInput);
    errEl.textContent = "";
    submitBtn.disabled = true;

    try {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error || !data?.user) {
        errEl.textContent = "Login gagal: Username atau password salah.";
        return;
      }

      await handleAuthenticatedUser(data.user);
    } finally {
      submitBtn.disabled = false;
    }
  });

  if (changePassForm) {
    changePassForm.addEventListener("submit", async (e) => {
      e.preventDefault();

      const newPass = document.getElementById("new-password-input").value;
      const confirmPass = document.getElementById("confirm-password-input").value;
      const msgEl = document.getElementById("profile-msg");

      if (newPass.length < 6) {
        msgEl.className = "text-red";
        msgEl.textContent = "Password minimal 6 karakter.";
        return;
      }

      if (newPass !== confirmPass) {
        msgEl.className = "text-red";
        msgEl.textContent = "Konfirmasi password tidak cocok.";
        return;
      }

      const { error } = await sb.auth.updateUser({ password: newPass });
      if (error) {
        msgEl.className = "text-red";
        msgEl.textContent = "Gagal ganti password: " + error.message;
        return;
      }

      changePassForm.reset();
      msgEl.className = "text-green";
      msgEl.textContent = "Password berhasil diubah!";
    });
  }

  logoutBtn.addEventListener("click", async () => {
    await sb.auth.signOut();
    AppState.currentUser = null;
    AppState.currentProfile = null;
    AppState.activeJob = null;
    location.reload();
  });
}