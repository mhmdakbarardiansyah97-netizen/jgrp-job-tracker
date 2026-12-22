const JGRP_STRAINS = [
  { canonical: "O.G Green", patterns: [/\bo\.?\s*g\.?\s*green\b/i] },
  { canonical: "Sour Diesel", patterns: [/\bsour\s*diesel\b/i] },
  { canonical: "Blue Dream", patterns: [/\bblue\s*dream\b/i] },
  { canonical: "Purple Kush", patterns: [/\bpurple\s*kush\b/i] },
  { canonical: "Flame Kush", patterns: [/\bflame\s*kush\b/i] },
];

function detectStrain(text) {
  const src = String(text || "");
  for (const s of JGRP_STRAINS) {
    if (s.patterns.some((re) => re.test(src))) {
      return s.canonical;
    }
  }
  return null;
}

function parseMoneyValue(rawAmount) {
  const cleaned = String(rawAmount || "").replace(/,/g, "").trim();
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

function parseJgrpChatlog(rawText, job) {
  if (!job || !AppState.currentUser) return [];

  const lines = String(rawText || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const rows = [];
  const jobStrain = detectStrain(job.name);

  for (const line of lines) {
    // Contoh beli: "... purchased 50 Sour Diesel seeds ... for $3,847.44"
    const buyMatch = line.match(
      /purchased\s+(\d+(?:\.\d+)?)\s+(.+?)\s+for\s+\$([\d,]+(?:\.\d{1,2})?)/i
    );
    // Contoh jual: "BUYER: Sold 22 Sour Diesel buds to NPC for $1,562.02"
    const sellMatch = line.match(
      /sold\s+(\d+(?:\.\d+)?)\s+(.+?)\s+for\s+\$([\d,]+(?:\.\d{1,2})?)/i
    );

    if (buyMatch) {
      const amount = parseMoneyValue(buyMatch[3]);
      if (amount === null) continue;

      const itemLabel = buyMatch[2].replace(/\s+/g, " ").trim();
      const strain = detectStrain(itemLabel) || detectStrain(line) || jobStrain;
      const note = strain
        ? `[${strain}] Auto-parse beli (${itemLabel})`
        : `Auto-parse beli (${itemLabel})`;

      rows.push({
        job_id: job.id,
        user_id: AppState.currentUser.id,
        tx_type: job.type === "grow" ? "buy" : "expense",
        qty: Number(buyMatch[1]),
        amount,
        note,
      });
      continue;
    }

    if (sellMatch) {
      const amount = parseMoneyValue(sellMatch[3]);
      if (amount === null) continue;

      const itemLabel = sellMatch[2].replace(/\s+/g, " ").trim();
      const strain = detectStrain(itemLabel) || detectStrain(line) || jobStrain;
      const note = strain
        ? `[${strain}] Auto-parse jual (${itemLabel})`
        : `Auto-parse jual (${itemLabel})`;

      rows.push({
        job_id: job.id,
        user_id: AppState.currentUser.id,
        tx_type: job.type === "grow" ? "sell" : "income",
        qty: Number(sellMatch[1]),
        amount,
        note,
      });
    }
  }

  return rows;
}

function bindParserEvents() {
  const parseBtn = document.getElementById("btn-parse-log");
  if (!parseBtn) return;

  parseBtn.addEventListener("click", async () => {
    if (!AppState.activeJob || !AppState.currentUser) return;

    const inputEl = document.getElementById("chatlog-input");
    const rawText = inputEl.value.trim();
    if (!rawText) {
      alert("Paste chatlog JGRP dulu.");
      return;
    }

    const rows = parseJgrpChatlog(rawText, AppState.activeJob);
    if (rows.length === 0) {
      alert("Format chatlog tidak dikenali.");
      return;
    }

    parseBtn.disabled = true;
    try {
      const { error } = await sb.from("transactions").insert(rows);
      if (error) {
        alert("Gagal insert: " + error.message);
        return;
      }

      inputEl.value = "";
      await loadTransactions(AppState.activeJob.id);
      alert(`Berhasil memasukkan ${rows.length} transaksi!`);
    } finally {
      parseBtn.disabled = false;
    }
  });
}