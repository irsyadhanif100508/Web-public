import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cfg = window.HAM_CONFIG || {};
const supabase = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
const deviceId = cfg.DEFAULT_DEVICE_ID || "ham-audio-01";
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const AUDIO_BUCKET = "audio-files";
const ONLINE_GRACE_MS = 150000;

const $ = (id) => document.getElementById(id);
let session = null;
let activeCategory = "";
let statusTimer = null;
let filesTimer = null;
let cachedFiles = [];
let progressState = { elapsed: 0, duration: 0, playing: false, paused: true, at: Date.now() };

function msg(id, text) {
  const el = $(id);
  if (el) el.textContent = text;
}

async function sendCommand(type, payload = {}) {
  const { error } = await supabase.from("device_commands").insert({
    device_id: deviceId,
    type,
    payload,
    status: "pending"
  });
  if (error) throw error;
}

async function loadStatus() {
  const { data, error } = await supabase
    .from("device_status")
    .select("*")
    .eq("device_id", deviceId)
    .maybeSingle();
  if (error) return;

  const isOnline = data?.online && data?.last_seen && Date.now() - new Date(data.last_seen).getTime() < ONLINE_GRACE_MS;
  const title = data?.title || "Bismillah";
  const path = data?.path || "/";
  $("onlinePill").textContent = isOnline ? "ONLINE" : "OFFLINE";
  $("modePill").textContent = data?.wifi_rssi ? `${data?.wifi_mode || "STA MODE"} ${data.wifi_rssi} dBm` : (data?.wifi_mode || "Mode -");
  $("sdPill").textContent = data?.sd_ok ? `SD OK ${formatBytes(data.sd_used)} / ${formatBytes(data.sd_total)}` : "SD tidak terbaca";
  $("trackTitle").textContent = title;
  $("trackPath").textContent = `MAKTABAH: ${path}`;
  $("miniTitle").textContent = title;
  $("miniSubtitle").textContent = path === "/" ? "Tilawah, Hadits & Kajian" : path;
  $("deviceTitle").textContent = deviceId;
  const elapsed = Number(data?.elapsed || 0);
  const duration = Number(data?.duration || 0);
  progressState = {
    elapsed,
    duration,
    playing: Boolean(data?.playing),
    paused: Boolean(data?.paused),
    at: Date.now()
  };
  renderProgress();
  if (data?.volume !== undefined) {
    $("volumeRange").value = data.volume;
    $("volumeLabel").textContent = `${Math.round((Number(data.volume) / 20) * 100)}%`;
  }
}

async function loadFiles() {
  const { data: categories } = await supabase
    .from("device_categories")
    .select("name")
    .eq("device_id", deviceId)
    .order("name");

  const names = ["Utama", ...(categories || []).map((c) => c.name)];
  $("categoryRow").innerHTML = names.map((name) => {
    const value = name === "Utama" ? "" : name;
    return `<button class="${value === activeCategory ? "active" : ""}" data-cat="${escapeHtml(value)}">${escapeHtml(name)}</button>`;
  }).join("");

  const query = supabase
    .from("device_files")
    .select("*")
    .eq("device_id", deviceId)
    .order("name");
  const { data: files } = activeCategory
    ? await query.eq("category", activeCategory)
    : await query.is("category", null);

  cachedFiles = files || [];
  renderFiles();
}

async function loadWifiScans() {
  const { data } = await supabase
    .from("wifi_scan_results")
    .select("ssid,rssi")
    .eq("device_id", deviceId)
    .order("rssi", { ascending: false });
  $("wifiList").innerHTML = `<option value="">Pilih hasil scan</option>` + (data || [])
    .map((w) => `<option value="${escapeHtml(w.ssid)}">${escapeHtml(w.ssid)} (${w.rssi} dBm)</option>`)
    .join("");
}

function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function formatBytes(value) {
  const size = Number(value || 0);
  if (!size) return "0 MB";
  return `${Math.round(size / 1024 / 1024)} MB`;
}

function formatTime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds || 0)));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function renderProgress() {
  let elapsed = progressState.elapsed;
  if (progressState.playing && !progressState.paused) {
    elapsed += Math.floor((Date.now() - progressState.at) / 1000);
  }
  if (progressState.duration > 0) elapsed = Math.min(elapsed, progressState.duration);
  $("posTime").textContent = formatTime(elapsed);
  $("durTime").textContent = formatTime(progressState.duration);
  $("progressFill").style.width = progressState.duration > 0
    ? `${Math.min(100, Math.round((elapsed / progressState.duration) * 100))}%`
    : "0";
}

function renderFiles() {
  const term = ($("searchInput")?.value || "").trim().toLowerCase();
  const files = term
    ? cachedFiles.filter((file) => `${file.name} ${file.path} ${file.category || ""}`.toLowerCase().includes(term))
    : cachedFiles;

  $("fileList").innerHTML = files.map((file, index) => `
    <div class="file-item">
      <span>${index + 1}</span>
      <div class="file-main">
        <strong>${escapeHtml(file.name)}</strong>
        <small>${escapeHtml(file.category || "Utama")} ${file.supported ? "" : "Format belum didukung"}</small>
      </div>
      <button class="file-play" data-play="${escapeHtml(file.path)}" ${file.supported ? "" : "disabled"}>${file.supported ? "Putar" : "Tidak bisa"}</button>
    </div>
  `).join("") || `<p class="empty-text">Belum ada tilawah atau kajian</p>`;
}

function showView(view) {
  const library = $("libraryView");
  const upload = $("uploadView");
  const device = $("deviceView");
  library.classList.toggle("hidden", view !== "library" && view !== "queue" && view !== "favorite");
  upload.classList.toggle("hidden", view !== "upload");
  device.classList.toggle("hidden", view !== "device");

  document.querySelectorAll(".nav-item").forEach((item) => {
    item.classList.toggle("active", item.dataset.view === view);
  });
}

function sanitizeFileName(name) {
  return String(name || "audio.mp3")
    .replace(/[\\/:*?"<>|]+/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 96) || "audio.mp3";
}

function isAllowedAudio(file) {
  const name = file.name.toLowerCase();
  return name.endsWith(".mp3") || name.endsWith(".wav");
}

async function showDashboard() {
  $("authCard").classList.add("hidden");
  $("dashboard").classList.remove("hidden");
  await loadStatus();
  await loadFiles();
  await loadWifiScans();
  showView("library");
  clearInterval(statusTimer);
  clearInterval(filesTimer);
  statusTimer = setInterval(loadStatus, 3000);
  filesTimer = setInterval(loadFiles, 30000);
}

$("loginBtn").onclick = async () => {
  const { error, data } = await supabase.auth.signInWithPassword({
    email: $("email").value,
    password: $("password").value
  });
  if (error) return msg("authMsg", error.message);
  session = data.session;
  showDashboard();
};

$("signupBtn").onclick = async () => {
  const { error } = await supabase.auth.signUp({
    email: $("email").value,
    password: $("password").value
  });
  msg("authMsg", error ? error.message : "Akun dibuat. Cek email jika konfirmasi aktif.");
};

$("logoutBtn").onclick = async () => {
  await supabase.auth.signOut();
  location.reload();
};

document.body.addEventListener("click", async (event) => {
  const target = event.target.closest("[data-cmd],[data-play],[data-cat],[data-view]");
  if (!target) return;
  const cmd = target.dataset.cmd;
  const play = target.dataset.play;
  const cat = target.dataset.cat;
  const view = target.dataset.view;
  if (cmd) await sendCommand(cmd);
  if (play) await sendCommand("play", { path: play });
  if (view) showView(view);
  if (cat !== undefined) {
    activeCategory = cat;
    showView("library");
    await loadFiles();
  }
});

$("volumeRange").onchange = async (event) => {
  $("volumeLabel").textContent = `${Math.round((Number(event.target.value) / 20) * 100)}%`;
  await sendCommand("vol", { value: Number(event.target.value) });
};

$("searchInput").oninput = renderFiles;

$("scanWifiBtn").onclick = async () => {
  await sendCommand("scan_wifi");
  msg("wifiMsg", "Perintah scan dikirim. Tunggu ESP32 mengirim hasil scan.");
  setTimeout(loadWifiScans, 6000);
};

$("wifiList").onchange = (event) => {
  $("wifiSsid").value = event.target.value;
};

$("saveWifiBtn").onclick = async () => {
  await sendCommand("save_wifi", {
    ssid: $("wifiSsid").value,
    password: $("wifiPass").value
  });
  msg("wifiMsg", "Perintah ganti Wi-Fi dikirim. Jika gagal, gunakan AP fallback.");
};

$("switchApBtn").onclick = async () => {
  await sendCommand("switch_ap");
  msg("wifiMsg", "Perintah pindah AP dikirim.");
};

$("restartBtn").onclick = async () => {
  await sendCommand("restart");
  msg("wifiMsg", "Perintah restart dikirim.");
};

$("uploadBtn").onclick = async () => {
  const file = $("uploadFile").files?.[0];
  const category = $("uploadCategory").value.trim() || null;
  if (!file) return msg("uploadMsg", "Pilih file dulu.");
  if (!isAllowedAudio(file)) return msg("uploadMsg", "Format harus MP3 atau WAV.");
  if (file.size > MAX_UPLOAD_BYTES) {
    $("uploadFile").value = "";
    return msg("uploadMsg", "File terlalu besar. Maksimal 20 MB.");
  }

  const safeName = sanitizeFileName(file.name);
  const storagePath = `${deviceId}/${Date.now()}-${safeName}`;
  msg("uploadMsg", "Mengupload ke Supabase Storage...");

  const { error: uploadError } = await supabase.storage
    .from(AUDIO_BUCKET)
    .upload(storagePath, file, {
      cacheControl: "3600",
      upsert: false,
      contentType: file.type || (safeName.endsWith(".wav") ? "audio/wav" : "audio/mpeg")
    });
  if (uploadError) return msg("uploadMsg", uploadError.message);

  const downloadPayload = {
    storage_bucket: AUDIO_BUCKET,
    storage_path: storagePath,
    name: safeName,
    category,
    size: file.size
  };

  await sendCommand("download_file", downloadPayload);
  const { error: downloadError } = await supabase.from("device_downloads").insert({
    device_id: deviceId,
    storage_bucket: AUDIO_BUCKET,
    storage_path: storagePath,
    name: safeName,
    category,
    size_bytes: file.size,
    status: "pending"
  });
  if (downloadError) return msg("uploadMsg", downloadError.message);

  const { error: fileError } = await supabase.from("device_files").upsert({
    device_id: deviceId,
    path: `/${category ? category + "/" : ""}${safeName}`,
    name: safeName,
    category,
    supported: true
  });
  if (fileError) return msg("uploadMsg", fileError.message);

  $("uploadFile").value = "";
  msg("uploadMsg", "Upload selesai. Perintah download dikirim ke ESP32.");
  await loadFiles();
};

const { data } = await supabase.auth.getSession();
session = data.session;
if (session) showDashboard();
setInterval(renderProgress, 1000);
