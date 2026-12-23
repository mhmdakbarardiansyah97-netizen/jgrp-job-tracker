// Tema per akun: disimpan di data akun Supabase, jadi ikut walau login di perangkat lain.
const THEMES = ["default", "burgundy", "glacier"];

function applyTheme(name) {
  const theme = THEMES.includes(name) ? name : "default";
  if (theme === "default") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  document.querySelectorAll("[data-pick-theme]").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.pickTheme === theme));
  });
  return theme;
}

async function pickTheme(name) {
  const msg = document.getElementById("theme-msg");
  const theme = applyTheme(name);
  msg.className = "muted";
  msg.textContent = "";
  const { error } = await sb.auth.updateUser({ data: { theme } });
  msg.className = error ? "text-red" : "muted";
  msg.textContent = error ? `Tema gagal disimpan: ${error.message}` : "";
}

document.querySelectorAll("[data-pick-theme]").forEach((btn) => {
  btn.addEventListener("click", () => pickTheme(btn.dataset.pickTheme));
});

sb.auth.onAuthStateChange((event, session) => {
  applyTheme(session?.user?.user_metadata?.theme);
  // ambil data akun terbaru (tema bisa diganti dari perangkat lain); jangan await di dalam callback
  if (session && (event === "INITIAL_SESSION" || event === "SIGNED_IN")) {
    setTimeout(async () => {
      const { data } = await sb.auth.getUser();
      if (data?.user) applyTheme(data.user.user_metadata?.theme);
    }, 0);
  }
});