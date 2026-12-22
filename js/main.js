function initApp() {
  bindAuthEvents();
  bindTrackerEvents();
  bindAdminEvents();
  checkSession();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initApp);
} else {
  initApp();
}