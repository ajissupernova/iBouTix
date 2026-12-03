const $ = selector => document.querySelector(selector);
const safe = value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
const money = value => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value || 0);
const dateLabel = value => {
  if (!value) return "";
  const dt = new Date(`${value}T12:00:00`);
  return Number.isNaN(dt.getTime()) ? value : new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric" }).format(dt);
};

const AVATAR_PATTERN = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "image/webp"]);
const profileState = { user: null, avatar: "", orders: [], events: [] };

const INFO_CONTENT = {
  support: {
    eyebrow: "Dukungan Pengguna",
    title: "Pusat Bantuan iBouTix",
    html: "<p>iBouTix adalah platform informasi event dan pemesanan tiket.</p><ul><li><strong>Status pesanan:</strong> cek daftar pesanan melalui menu Pesanan Saya setelah masuk.</li><li><strong>Pembatalan / stok:</strong> konfirmasi pesanan mengurangi stok event secara otomatis.</li><li><strong>Keamanan akun:</strong> gunakan kata sandi minimal 8 karakter dan perbarui melalui menu Keamanan Akun.</li></ul>"
  },
  partner: {
    eyebrow: "Penyelenggara",
    title: "Info Penyelenggara Event",
    html: "<p>Pengelolaan daftar event, harga tiket, stok, dan laporan penjualan pada iBouTix dilakukan melalui <strong>Panel Admin</strong>.</p><p>Jika kamu login menggunakan akun admin, pintasan menuju Panel Admin akan muncul otomatis di halaman profil dan navigasi atas.</p>"
  },
  about: {
    eyebrow: "Tentang Kami",
    title: "Tentang iBouTix",
    html: "<p><strong>iBouTix</strong> adalah katalog konser, festival, pameran, dan pertunjukan dengan fitur pemesanan tiket, akun pengguna, serta panel admin.</p><p>Pesanan tercatat setelah dikonfirmasi. Pembayaran tiket belum tersedia.</p>"
  },
  terms: {
    eyebrow: "Pemesanan tiket",
    title: "Ketentuan pemesanan",
    html: "<ol><li>Konfirmasi menyimpan pesanan dan memperbarui stok event. Pembayaran tiket belum tersedia.</li><li>Sesi masuk disimpan di memori server selama proses server berjalan.</li><li>Jumlah tiket per pesanan dibatasi sesuai ketersediaan stok event saat itu.</li></ol>"
  },
  privacy: {
    eyebrow: "Penyimpanan lokal",
    title: "Penyimpanan data akun",
    html: "<p>Data akun (nama, email, data profil, foto profil, dan hash password) serta daftar pesanan disimpan secara lokal pada penyimpanan JSON server iBouTix.</p><p>Password pengguna di-hash sebelum disimpan dan tidak pernah dikirim kembali ke browser.</p>"
  },
  guide: {
    eyebrow: "Panduan Pemesanan",
    title: "Cara Membeli Tiket",
    html: "<ol><li>Masuk ke akun iBouTix melalui tombol <strong>Masuk</strong> atau buat akun baru lewat <strong>Daftar</strong>.</li><li>Pilih event di halaman utama atau buka detail event untuk melihat tempat dan jadwal.</li><li>Tentukan jumlah tiket, lalu konfirmasi pesanan. Pembayaran tiket belum tersedia.</li><li>Riwayat pesanan tersimpan di bagian <strong>Tiket &amp; Pesanan Saya</strong>.</li></ol>"
  }
};

async function request(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { ...(options.body ? { "Content-Type": "application/json" } : {}) } });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    const err = new Error("Belum masuk");
    err.status = 401;
    throw err;
  }
  if (!response.ok) throw new Error(data.error || "Permintaan gagal");
  return data;
}

function initLogo() {
  const image = $(".brand-wordmark img");
  if (!image) return;
  image.addEventListener("load", () => { image.hidden = false; image.nextElementSibling.hidden = true; });
  image.addEventListener("error", () => { image.hidden = true; image.nextElementSibling.hidden = false; });
  if (image.complete) {
    image.hidden = !image.naturalWidth;
    image.nextElementSibling.hidden = Boolean(image.naturalWidth);
  }
}

function initialsOf(name) {
  const parts = String(name || "IB").trim().split(/\s+/).filter(Boolean);
  return (parts.slice(0, 2).map(part => part[0]).join("") || "IB").toUpperCase();
}

function localAvatarKey(id) {
  return `iboutix_avatar_${id}`;
}

function validAvatarData(value) {
  return typeof value === "string" && AVATAR_PATTERN.test(value);
}

function renderTopbarAccount(user, avatar) {
  const account = $(".account-link");
  if (!account) return;
  document.querySelectorAll("[data-orders-nav]").forEach(link => link.remove());
  if (user) {
    const ordersLink = document.createElement("a");
    ordersLink.href = "/profile.html?panel=orders";
    ordersLink.innerHTML = '<svg class="line-icon nav-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v17l-7-4-7 4zM9 8h6M9 11h6"/></svg>Pesanan saya';
    ordersLink.dataset.ordersNav = "true";
    $(".top-nav")?.append(ordersLink);
  }
  const label = account.querySelector(".account-label") || account;
  account.href = user ? "/profile.html" : "/login.html?next=%2Fprofile.html";
  label.textContent = user ? user.name : "Masuk";
  account.setAttribute("aria-label", user ? `Akun ${user.name}` : "Masuk atau daftar");
  const existing = account.querySelector(".account-avatar");
  if (existing) existing.remove();
  const icon = account.querySelector(".account-icon");
  if (user && validAvatarData(avatar)) {
    const img = document.createElement("img");
    img.className = "account-avatar";
    img.src = avatar;
    img.width = 22;
    img.height = 22;
    img.alt = "";
    if (icon) icon.hidden = true;
    account.prepend(img);
  } else if (icon) {
    icon.hidden = false;
  }
}

function renderAvatar(avatarData, name) {
  const clean = validAvatarData(avatarData) ? avatarData : "";
  profileState.avatar = clean;
  const initials = initialsOf(name);
  const targets = [
    { el: $("#user-avatar"), size: 56 },
    { el: $("#profile-avatar-preview"), size: 72 }
  ];
  targets.forEach(({ el, size }) => {
    if (!el) return;
    if (clean) {
      el.innerHTML = `<img class="avatar-img" src="${clean}" width="${size}" height="${size}" alt="Foto profil ${safe(name)}">`;
    } else {
      el.textContent = initials;
    }
  });
  const removeBtn = $("#remove-avatar");
  if (removeBtn) removeBtn.disabled = !clean;
  renderTopbarAccount(profileState.user, clean);
}

function renderSummaryAndStatus(orders, events, unavailable = false) {
  if (unavailable) {
    ["#stat-upcoming", "#stat-tickets", "#stat-orders", "#stat-cancelled"].forEach(selector => { $(selector).textContent = "—"; });
    $("#event-empty-state").hidden = true;
    $("#event-active-state").hidden = true;
    $("#event-status-error").hidden = false;
    return;
  }
  $("#event-status-error").hidden = true;
  const eventMap = new Map((events || []).map(ev => [ev.id, ev]));
  const today = new Date().toISOString().slice(0, 10);
  const confirmed = orders.filter(order => order.status !== "cancelled");
  const cancelled = orders.filter(order => order.status === "cancelled");
  const activeTickets = confirmed.reduce((sum, order) => sum + (Number(order.quantity) || 0), 0);
  const upcomingIds = new Set();
  confirmed.forEach(order => {
    const ev = eventMap.get(order.event_id);
    if (!ev || !ev.date || ev.date >= today) {
      upcomingIds.add(order.event_id || order.id);
    }
  });

  $("#stat-upcoming").textContent = String(upcomingIds.size);
  $("#stat-tickets").textContent = String(activeTickets);
  $("#stat-orders").textContent = String(orders.length);
  $("#stat-cancelled").textContent = String(cancelled.length);

  if (confirmed.length === 0) {
    $("#event-empty-state").hidden = false;
    $("#event-active-state").hidden = true;
  } else {
    const latest = confirmed[confirmed.length - 1];
    const ev = eventMap.get(latest.event_id);
    $("#event-empty-state").hidden = true;
    $("#event-active-state").hidden = false;
    $("#latest-event-name").textContent = latest.event_name;
    const when = ev?.date ? `${dateLabel(ev.date)} · ` : "";
    const place = ev?.venue ? `${ev.venue} · ` : "";
    $("#latest-event-meta").textContent = `${when}${place}${latest.quantity} tiket (${money(latest.total)})`;
    $("#latest-event-link").href = latest.event_id ? `/event.html?id=${encodeURIComponent(latest.event_id)}` : "/#events";
  }
}

function setGuestView() {
  $("#profile-hero-skeleton").hidden = true;
  $("#profile-loading-skeleton").hidden = true;
  $("#profile-layout").hidden = false;
  profileState.user = null;
  profileState.avatar = "";
  document.body.classList.remove("is-authenticated");
  $("#guest-hero").hidden = false;
  $("#user-hero").hidden = true;
  $("#account-menu-group").hidden = true;
  $("#account-workspace").hidden = true;
  $("#profile-cta-banner").href = "/#events";
  $("#profile-banner-text").textContent = "Jelajahi Event Pilihan Sekarang";
  renderTopbarAccount(null, "");
}

function setUserView(rawProfile, orders, events, ordersUnavailable = false) {
  $("#profile-hero-skeleton").hidden = true;
  $("#profile-loading-skeleton").hidden = true;
  $("#profile-layout").hidden = false;
  const profile = rawProfile;
  profileState.user = profile;
  profileState.orders = orders;
  profileState.events = events;

  const fallbackAvatar = profile.id ? localStorage.getItem(localAvatarKey(profile.id)) || "" : "";
  const avatar = validAvatarData(profile.avatar) ? profile.avatar : (validAvatarData(fallbackAvatar) ? fallbackAvatar : "");
  document.body.classList.add("is-authenticated");
  $("#guest-hero").hidden = true;
  $("#user-hero").hidden = false;
  $("#account-menu-group").hidden = false;
  $("#account-workspace").hidden = false;

  $("#user-display-name").textContent = profile.name;
  $("#user-display-email").textContent = profile.email;
  $("#user-role-tag").hidden = profile.role !== "admin";

  if (profile.role === "admin") {
    $("#profile-cta-banner").href = "/admin/";
    $("#profile-banner-text").textContent = "Kelola Event & Transaksi di Panel Admin";
  } else {
    $("#profile-cta-banner").href = "/#events";
    $("#profile-banner-text").textContent = "Jelajahi Event Pilihan Sekarang";
  }

  $("#name").value = profile.name || "";
  $("#email").value = profile.email || "";
  $("#profile-message").textContent = "";

  renderAvatar(avatar, profile.name);
  renderSummaryAndStatus(orders, events, ordersUnavailable);

  $("#orders-count-pill").textContent = orders.length ? `${orders.length} pesanan` : "Belum ada";
  $("#orders-message").hidden = orders.length > 0 && !ordersUnavailable;
  $("#orders-message").textContent = ordersUnavailable
    ? "Pesanan gagal dimuat. Coba muat ulang halaman."
    : orders.length ? "" : "Belum ada pesanan. Pilih event untuk mulai memesan.";
  $("#profile-orders").innerHTML = orders.slice().reverse().map(order => `<li><span><strong>${safe(order.event_name)}</strong><br>${safe(order.id)} · ${order.quantity} tiket</span><span>${money(order.total)} · ${safe(order.status)}</span></li>`).join("");
}

function activatePanel(targetId) {
  document.querySelectorAll(".workspace-panel").forEach(panel => {
    panel.classList.toggle("is-active", panel.id === targetId);
  });
  document.querySelectorAll("[data-panel-target]").forEach(btn => {
    btn.setAttribute("aria-expanded", String(btn.dataset.panelTarget === targetId));
  });
  const target = document.getElementById(targetId);
  if (target) target.scrollIntoView({
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    block: "nearest"
  });
}

function openInfo(key) {
  const item = INFO_CONTENT[key];
  if (!item) return;
  $("#info-dialog-eyebrow").textContent = item.eyebrow;
  $("#info-dialog-title").textContent = item.title;
  $("#info-dialog-content").innerHTML = item.html;
  $("#info-dialog").showModal();
}

function cropImageToSquareDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("File gambar gagal dibaca."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("File bukan gambar yang valid."));
      img.onload = () => {
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        if (!side) { reject(new Error("Ukuran gambar tidak valid.")); return; }
        const sx = (img.naturalWidth - side) / 2;
        const sy = (img.naturalHeight - side) / 2;
        const canvas = document.createElement("canvas");
        canvas.width = 256;
        canvas.height = 256;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, sx, sy, side, side, 0, 0, 256, 256);
        let dataUrl = canvas.toDataURL("image/webp", 0.86);
        if (!dataUrl.startsWith("data:image/webp")) {
          dataUrl = canvas.toDataURL("image/jpeg", 0.86);
        }
        if (dataUrl.length > 350000) {
          dataUrl = canvas.toDataURL("image/jpeg", 0.72);
        }
        if (!validAvatarData(dataUrl) || dataUrl.length > 350000) {
          reject(new Error("Ukuran foto setelah dikompresi masih terlalu besar."));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

async function saveProfileData({ name, email, avatar, successText }) {
  const payload = { name, email };
  if (avatar !== undefined) payload.avatar = avatar;

  try {
    const updatedRaw = await request("/api/profile", { method: "PUT", body: JSON.stringify(payload) });
    const updated = updatedRaw;
    profileState.user = updated;
    if (updated.id && avatar !== undefined) {
      if (avatar) localStorage.setItem(localAvatarKey(updated.id), avatar);
      else localStorage.removeItem(localAvatarKey(updated.id));
    }
    const nextAvatar = avatar !== undefined ? avatar : (validAvatarData(updated.avatar) ? updated.avatar : profileState.avatar);
    $("#user-display-name").textContent = updated.name || name;
    $("#user-display-email").textContent = updated.email || email;
    renderAvatar(nextAvatar, updated.name || name);
    $("#profile-message").textContent = successText || "Profil berhasil disimpan.";
  } catch (error) {
    if (error.status === 401) {
      location.href = "/login.html?next=%2Fprofile.html";
      return;
    }
    if (error.message === "Format data tidak valid" && profileState.user?.id) {
      const uid = profileState.user.id;
      try {
        const baseUpdated = await request("/api/profile", { method: "PUT", body: JSON.stringify({ name, email }) });
        profileState.user = { ...profileState.user, ...baseUpdated };
      } catch {
        // Keep existing user reference if base update also failed
      }
      if (avatar !== undefined) {
        if (avatar) localStorage.setItem(localAvatarKey(uid), avatar);
        else localStorage.removeItem(localAvatarKey(uid));
      }
      profileState.user = { ...profileState.user, name, email };
      const nextAvatar = avatar !== undefined ? avatar : profileState.avatar;
      $("#user-display-name").textContent = name;
      $("#user-display-email").textContent = email;
      renderAvatar(nextAvatar, name);
      $("#profile-message").textContent = "Perubahan disimpan di browser (restart server Go agar tersimpan ke data/users.json).";
      return;
    }
    $("#profile-message").textContent = error.message;
  }
}

async function loadProfile() {
  initLogo();
  $("#hub-error").hidden = true;
  try {
    const profile = await request("/api/profile");
    if (profile.role === "admin") {
      location.replace("/admin/");
      return;
    }
    const [ordersResult, eventsResult] = await Promise.allSettled([
      request("/api/orders"),
      fetch("/api/events").then(r => (r.ok ? r.json() : []))
    ]);
    const ordersUnavailable = ordersResult.status === "rejected";
    const orders = ordersUnavailable || !Array.isArray(ordersResult.value) ? [] : ordersResult.value;
    const events = eventsResult.status === "fulfilled" && Array.isArray(eventsResult.value) ? eventsResult.value : [];
    setUserView(profile, orders, events, ordersUnavailable);
    if (new URLSearchParams(location.search).get("panel") === "orders") activatePanel("orders-panel");
  } catch (error) {
    if (error.status === 401) {
      setGuestView();
      return;
    }
    setGuestView();
    $("#hub-error").textContent = `Gagal memuat profil: ${error.message}`;
    $("#hub-error").hidden = false;
  }
}

document.querySelectorAll("[data-panel-target]").forEach(button => {
  button.addEventListener("click", () => activatePanel(button.dataset.panelTarget));
});

document.querySelectorAll("[data-info]").forEach(button => {
  button.addEventListener("click", () => openInfo(button.dataset.info));
});

$("#see-all-orders-btn").addEventListener("click", () => activatePanel("orders-panel"));
$(".dialog-close")?.addEventListener("click", () => $("#info-dialog").close());
$("#info-dialog")?.addEventListener("click", event => {
  if (event.target === event.currentTarget) event.currentTarget.close();
});

$("#hero-avatar-btn").addEventListener("click", () => {
  activatePanel("profile-panel");
  $("#avatar-input").click();
});

$("#choose-avatar").addEventListener("click", () => $("#avatar-input").click());

$("#avatar-input").addEventListener("change", async event => {
  const file = event.currentTarget.files?.[0];
  event.currentTarget.value = "";
  if (!file) return;
  if (!ALLOWED_MIME.has(file.type)) {
    $("#profile-message").textContent = "Pilih file gambar PNG, JPG, atau WebP.";
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    $("#profile-message").textContent = "Ukuran file maksimal 5 MB.";
    return;
  }
  $("#profile-message").textContent = "Memproses foto profil…";
  try {
    const dataUrl = await cropImageToSquareDataURL(file);
    const name = $("#name").value.trim() || profileState.user?.name || "";
    const email = $("#email").value.trim() || profileState.user?.email || "";
    await saveProfileData({ name, email, avatar: dataUrl, successText: "Foto profil berhasil diperbarui." });
  } catch (error) {
    $("#profile-message").textContent = error.message;
  }
});

$("#remove-avatar").addEventListener("click", async () => {
  const name = $("#name").value.trim() || profileState.user?.name || "";
  const email = $("#email").value.trim() || profileState.user?.email || "";
  await saveProfileData({ name, email, avatar: "", successText: "Foto profil dihapus." });
});

$("#profile-form").addEventListener("submit", async event => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.currentTarget));
  await saveProfileData({
    name: data.name,
    email: data.email,
    successText: "Profil berhasil disimpan."
  });
});

$("#password-form").addEventListener("submit", async event => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.currentTarget));
  if (data.password !== data.confirm_password) {
    $("#password-message").textContent = "Konfirmasi password belum sama.";
    return;
  }
  try {
    await request("/api/profile/password", { method: "PUT", body: JSON.stringify(data) });
    event.currentTarget.reset();
    $("#password-message").textContent = "Password berhasil diperbarui.";
  } catch (error) {
    if (error.status === 401) { location.href = "/login.html?next=%2Fprofile.html"; return; }
    $("#password-message").textContent = error.message;
  }
});

$("#logout").addEventListener("click", async () => {
  try {
    await request("/api/auth/logout", { method: "POST" });
    location.replace("/");
  } catch (error) {
    $("#hub-error").textContent = `Gagal keluar: ${error.message}`;
    $("#hub-error").hidden = false;
  }
});

loadProfile();
