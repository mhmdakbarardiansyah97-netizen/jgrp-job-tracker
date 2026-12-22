const SUPABASE_URL = "https://txjebrvtujxiuhbjddgm.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_sMz4AwqVBJeAzAVy5L6hDg_R09gC97l";

if (!window.supabase || typeof window.supabase.createClient !== "function") {
  throw new Error(
    "Supabase SDK belum termuat. Pastikan CDN @supabase/supabase-js@2 ada sebelum js/config.js"
  );
}

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});