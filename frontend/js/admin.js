const $ = selector => document.querySelector(selector);
const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const formatMoney = value => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value || 0);
const dateText = value => value ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" }).format(new Date(`${value}T12:00:00`)) : "Belum diatur";
let events = [], orders = [], users = [], homeSections = [], editingHomeSectionId = "";
const imageSpecs = {
  banner: { field: "banner_image", width: 1200, height: 375, ratio: "3.2:1" },
  card: { field: "card_image", width: 720, height: 405, ratio: "16:9" },
  detail: { field: "detail_image", width: 1200, height: 525, ratio: "16:7" }
};

async function api(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Permintaan gagal (${response.status})`);
  return data;
}
function message(text) {
  const target = $("#admin-message");
  if (target) target.textContent = text || "";
}
async function ensureAdmin() {
  try {
    const user = await api("/api/auth/me");
    if (user.role !== "admin") { location.href = "/"; return false; }
    $("#admin-greeting") && ($("#admin-greeting").textContent = `Masuk sebagai ${user.name}`);
    document.querySelectorAll(".admin-brand img").forEach(img => {
      img.addEventListener("load", () => { img.hidden = false; img.nextElementSibling.hidden = true; });
      img.addEventListener("error", () => { img.hidden = true; img.nextElementSibling.hidden = false; });
      img.src = img.src;
      if (img.complete) {
        img.hidden = !img.naturalWidth;
        img.nextElementSibling.hidden = Boolean(img.naturalWidth);
      }
    });
    return true;
  } catch {
    location.href = `/login.html?next=${encodeURIComponent(location.pathname)}`;
    return false;
  }
}
function setupShell() {
  const sidebar = $(".admin-sidebar");
  const header = $(".admin-header");
  if (sidebar && header) {
    const mobile = window.matchMedia("(max-width: 760px)");
    const button = document.createElement("button");
    const scrim = document.createElement("button");
    scrim.className = "admin-scrim";
    scrim.type = "button";
    scrim.hidden = true;
    scrim.setAttribute("aria-label", "Tutup navigasi admin");
    sidebar.after(scrim);
    button.className = "mobile-admin-toggle";
    button.type = "button";
    button.textContent = "Menu";
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-label", "Buka navigasi admin");
    header.prepend(button);
    const setOpen = open => {
      sidebar.classList.toggle("open", open);
      sidebar.inert = mobile.matches && !open;
      scrim.hidden = !open;
      button.setAttribute("aria-expanded", String(open));
    };
    setOpen(false);
    button.addEventListener("click", () => setOpen(!sidebar.classList.contains("open")));
    scrim.addEventListener("click", () => { setOpen(false); button.focus(); });
    mobile.addEventListener("change", () => setOpen(false));
    sidebar.querySelectorAll("a").forEach(link => link.addEventListener("click", () => setOpen(false)));
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && sidebar.classList.contains("open")) {
        setOpen(false);
        button.focus();
      }
    });
  }
  document.querySelectorAll("[data-logout]").forEach(button => button.addEventListener("click", async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    location.replace("/");
  }));
}
function status(status) {
  const label = status === "confirmed" ? "Terkonfirmasi" : status === "cancelled" ? "Dibatalkan" : status;
  return `<span class="status-label ${escapeHTML(status)}">${escapeHTML(label)}</span>`;
}

async function dashboard() {
  message("Memuat ringkasan…");
  const data = await api("/api/admin/dashboard");
  message("");
  $("#metric-events").textContent = `${data.active_events} aktif`;
  $("#metric-orders").textContent = data.total_transactions;
  $("#metric-tickets").textContent = data.tickets_sold;
  $("#metric-revenue").textContent = formatMoney(data.simulated_revenue);
  $("#dashboard-empty").hidden = data.total_events > 0;
  $("#recent-orders").innerHTML = data.recent_transactions.length
    ? data.recent_transactions.slice().reverse().slice(0, 8).map(order => `<tr><td data-label="Order">${escapeHTML(order.id)}</td><td data-label="Event">${escapeHTML(order.event_name)}</td><td data-label="Jumlah">${order.quantity}</td><td data-label="Total pesanan">${formatMoney(order.total)}</td><td data-label="Status">${status(order.status)}</td></tr>`).join("")
    : `<tr><td colspan="5"><div class="dashboard-table-empty"><strong>Belum ada pesanan</strong><span>Pesanan yang dikonfirmasi akan muncul di sini.</span><a href="/admin/events.html">Periksa event &amp; tiket</a></div></td></tr>`;
}
function eventStock(event) {
  const sold = orders.filter(order => order.event_id === event.id && order.status === "confirmed").reduce((total, order) => total + order.quantity, 0);
  return `${Math.max(0, event.stock - sold)} / ${event.stock}`;
}
function imageEditor(slot) {
  return document.querySelector(`[data-image-slot="${slot}"]`);
}
function setImagePreview(slot, source) {
  const group = imageEditor(slot);
  const image = $(`#${slot}-preview`);
  group.dataset.source = source || "";
  group.dataset.cropDirty = source && source.length > 400 * 1024 ? "true" : "false";
  image.src = source || "";
  image.hidden = !source;
  $(`#${slot}-empty`).hidden = Boolean(source);
  group.querySelectorAll("[data-crop]").forEach(control => { control.value = control.dataset.crop === "zoom" ? "1" : "50"; });
  updateCropPreview(group);
}
function wrapDescription(marker) {
  const field = $("#event-description");
  const start = field.selectionStart;
  const end = field.selectionEnd;
  const selected = field.value.slice(start, end) || "teks";
  field.setRangeText(`${marker}${selected}${marker}`, start, end, "select");
  field.setSelectionRange(start + marker.length, start + marker.length + selected.length);
  field.focus();
}
function updateCropPreview(group) {
  const values = Object.fromEntries([...group.querySelectorAll("[data-crop]")].map(input => [input.dataset.crop, input.value]));
  const image = group.querySelector("img");
  image.style.objectPosition = `${values.x}% ${values.y}%`;
  image.style.transform = `scale(${values.zoom})`;
}
function readImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
async function cropImage(source, group, slot) {
  const image = new Image();
  image.src = source;
  await image.decode();
  const { width, height } = imageSpecs[slot];
  const ratio = width / height;
  const zoom = Number(group.querySelector('[data-crop="zoom"]').value);
  const x = Number(group.querySelector('[data-crop="x"]').value) / 100;
  const y = Number(group.querySelector('[data-crop="y"]').value) / 100;
  let cropWidth = image.naturalWidth;
  let cropHeight = cropWidth / ratio;
  if (cropHeight > image.naturalHeight) {
    cropHeight = image.naturalHeight;
    cropWidth = cropHeight * ratio;
  }
  cropWidth /= zoom;
  cropHeight /= zoom;
  const sx = (image.naturalWidth - cropWidth) * x;
  const sy = (image.naturalHeight - cropHeight) * y;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(cropWidth);
  canvas.height = Math.round(cropHeight);
  canvas.getContext("2d").drawImage(image, sx, sy, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
  const cropped = canvas.toDataURL("image/png");
  if (cropped.length > 13_980_000) throw new Error("Foto hasil crop melebihi 10 MB. Pilih foto yang lebih kecil.");
  return cropped;
}
function renderEvents() {
  const term = ($("#event-search")?.value || "").toLocaleLowerCase("id");
  const result = events.filter(event => `${event.name} ${event.artist}`.toLocaleLowerCase("id").includes(term));
  $("#event-rows").innerHTML = result.length ? result.map(event => `<tr><td data-label="Event"><strong>${escapeHTML(event.name)}</strong><br><span>${escapeHTML(event.artist)}</span></td><td data-label="Tanggal">${dateText(event.date)}</td><td data-label="Harga">${formatMoney(event.price)}</td><td data-label="Stok">${eventStock(event)}</td><td data-label="Status">${event.active ? "Aktif" : "Nonaktif"}</td><td data-label="Banner home">${event.featured ? `Banner #${event.featured_order}` : "Tidak ditampilkan"}</td><td data-label="Aksi"><div class="row-actions"><button class="row-action" type="button" data-edit="${escapeHTML(event.id)}">Ubah</button>${event.active ? `<button class="row-action danger" type="button" data-disable="${escapeHTML(event.id)}">Nonaktifkan</button>` : ""}</div></td></tr>`).join("") : `<tr><td colspan="7">Tidak ada event yang cocok dengan pencarian.</td></tr>`;
}
function editor(show) {
  $("#event-editor").hidden = !show;
  if (!show) {
    $("#event-form").reset();
    $("#event-id").value = "";
    $("#editor-title").textContent = "Event baru";
    for (const slot of Object.keys(imageSpecs)) {
      $(`#${slot}-image`).value = "";
      $(`#clear-${slot}`).checked = false;
      setImagePreview(slot, "");
      imageEditor(slot).querySelector("details").open = false;
    }
  }
}
function fillEditor(event) {
  const form = $("#event-form");
  $("#event-id").value = event.id;
  $("#editor-title").textContent = "Ubah event";
  for (const field of ["name", "artist", "category", "date", "time", "venue", "price", "stock", "description", "artwork", "featured_order"]) {
    form.elements[field].value = field === "featured_order" ? (event[field] || 1) : (event[field] ?? "");
  }
  form.elements.featured.checked = Boolean(event.featured);
  setImagePreview("banner", event.banner_image || event.image || "");
  setImagePreview("card", event.card_image || "");
  setImagePreview("detail", event.detail_image || event.banner_image || event.image || "");
  for (const slot of Object.keys(imageSpecs)) {
    $(`#${slot}-image`).value = "";
    $(`#clear-${slot}`).checked = false;
    imageEditor(slot).querySelector("details").open = false;
  }
  editor(true);
  $("#event-editor").scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
async function saveEvent(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const id = $("#event-id").value;
  const payload = Object.fromEntries(new FormData(form));
  payload.price = Number(payload.price);
  payload.stock = Number(payload.stock);
  payload.featured = form.elements.featured.checked;
  payload.featured_order = Number(payload.featured_order);
  payload.image = "";
  try {
    for (const slot of Object.keys(imageSpecs)) {
      const group = imageEditor(slot);
      const file = $(`#${slot}-image`).files[0];
      let source = group.dataset.source || "";
      if (file) {
        if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 10 * 1024 * 1024) {
          message("Pilih foto JPG, PNG, atau WebP berukuran maksimal 10 MB.");
          return;
        }
        source = await readImage(file);
      }
      payload[imageSpecs[slot].field] = $(`#clear-${slot}`).checked
        ? ""
        : source && (file || group.dataset.cropDirty === "true") ? await cropImage(source, group, slot) : source;
    }
  } catch (error) {
    message(error.message || "Foto gagal diproses. Pilih ulang file foto.");
    return;
  }
  try {
    await api(id ? `/api/admin/events/${encodeURIComponent(id)}` : "/api/admin/events", { method: id ? "PUT" : "POST", body: JSON.stringify(payload) });
    editor(false);
    message("Event berhasil disimpan.");
    await loadEvents();
  } catch (error) { message(error.message); }
}
async function loadEvents() {
  [events, orders] = await Promise.all([api("/api/admin/events"), api("/api/admin/transactions")]);
  renderEvents();
}
function renderHomeSectionEditor(preferredId) {
  const select = $("#home-section-select");
  const selectedId = preferredId || select.value || homeSections[0]?.id;
  $("#home-sections-loading").hidden = true;
  $("#home-sections-empty").hidden = homeSections.length > 0;
  $("#home-sections-editor").hidden = homeSections.length === 0;
  $("#home-section-order-list").innerHTML = homeSections.map((section, index) => `<li draggable="true" data-section-id="${escapeHTML(section.id)}"><button type="button" class="home-section-name-button" data-select-section="${escapeHTML(section.id)}">${escapeHTML(section.name)}${section.id === selectedId ? " (dipilih)" : ""}</button><span class="home-section-order-actions"><button type="button" data-move-section="up" data-section-id="${escapeHTML(section.id)}" aria-label="Naikkan ${escapeHTML(section.name)}" ${index === 0 ? "disabled" : ""}>Naik</button><button type="button" data-move-section="down" data-section-id="${escapeHTML(section.id)}" aria-label="Turunkan ${escapeHTML(section.name)}" ${index === homeSections.length - 1 ? "disabled" : ""}>Turun</button></span></li>`).join("");
  select.innerHTML = homeSections.map(section => `<option value="${escapeHTML(section.id)}">${escapeHTML(section.name)}</option>`).join("");
  if (!homeSections.length) {
    editingHomeSectionId = "";
    return;
  }
  select.value = homeSections.some(section => section.id === selectedId) ? selectedId : homeSections[0].id;
  editingHomeSectionId = select.value;
  const section = homeSections.find(item => item.id === select.value);
  $("#home-section-name").value = section.name;
  const activeEvents = events.filter(event => event.active);
  $("#home-event-options").innerHTML = activeEvents.length
    ? activeEvents.map(event => `<label><input type="checkbox" value="${escapeHTML(event.id)}" ${section.event_ids.includes(event.id) ? "checked" : ""}><span>${escapeHTML(event.name)}<small>${dateText(event.date)}</small></span></label>`).join("")
    : "<p>Belum ada event aktif. Tambahkan event terlebih dahulu.</p>";
}
function moveHomeSection(id, targetIndex) {
  const index = homeSections.findIndex(section => section.id === id);
  if (index < 0 || targetIndex < 0 || targetIndex >= homeSections.length) return;
  const selectedId = $("#home-section-select").value;
  const [section] = homeSections.splice(index, 1);
  homeSections.splice(targetIndex, 0, section);
  renderHomeSectionEditor(selectedId);
}
function readHomeSectionForm(sectionId = editingHomeSectionId || $("#home-section-select").value) {
  const section = homeSections.find(item => item.id === sectionId);
  if (!section) return;
  section.name = $("#home-section-name").value.trim();
   section.event_ids = [...$("#home-event-options").querySelectorAll("input:checked")].map(input => Number(input.value));
}
async function saveHomeSections() {
  readHomeSectionForm();
  if (homeSections.some(section => !section.name)) {
    message("Nama section harus diisi.");
    $("#home-section-name").focus();
    return;
  }
  try {
    homeSections = await api("/api/home-sections", { method: "PUT", body: JSON.stringify(homeSections) });
    renderHomeSectionEditor();
    message("Section beranda berhasil disimpan.");
  } catch (error) { message(error.message); }
}
async function loadHomeSections() {
  homeSections = await api("/api/home-sections");
  renderHomeSectionEditor();
}
async function eventActions(event) {
  const edit = event.target.closest("[data-edit]");
  const disable = event.target.closest("[data-disable]");
  if (edit) {
     const found = events.find(item => item.id === Number(edit.dataset.edit));
    if (found) fillEditor(found);
  }
  if (disable && confirm("Nonaktifkan event ini? Data transaksi tetap disimpan.")) {
    try {
      await api(`/api/admin/events/${encodeURIComponent(disable.dataset.disable)}`, { method: "DELETE" });
      message("Event dinonaktifkan. Riwayat transaksi tetap tersimpan.");
      await loadEvents();
    } catch (error) { message(error.message); }
  }
}
async function transactions() {
  [orders, users] = await Promise.all([api("/api/admin/transactions"), api("/api/admin/users")]);
  renderTransactions();
}
function renderTransactions() {
  const filter = $("#status-filter").value;
  const userMap = Object.fromEntries(users.map(user => [user.id, user.name]));
  const term = ($("#transaction-search").value || "").toLocaleLowerCase("id");
  const list = orders.filter(order => (!filter || order.status === filter) && `${order.id} ${order.event_name} ${userMap[order.user_id] || ""}`.toLocaleLowerCase("id").includes(term));
  $("#transaction-rows").innerHTML = list.length ? list.slice().reverse().map(order => `<tr><td data-label="Order">${escapeHTML(order.id)}</td><td data-label="Pemesan">${escapeHTML(userMap[order.user_id] || "Akun sebelumnya")}</td><td data-label="Event">${escapeHTML(order.event_name)}</td><td data-label="Jumlah">${order.quantity}</td><td data-label="Total pesanan">${formatMoney(order.total)}</td><td data-label="Tanggal">${new Date(order.created_at).toLocaleDateString("id-ID")}</td><td data-label="Status">${status(order.status)}</td><td data-label="Aksi">${order.status === "confirmed" ? `<button class="row-action danger" type="button" data-cancel="${escapeHTML(order.id)}">Batalkan</button>` : "Tidak ada aksi"}</td></tr>`).join("") : `<tr><td colspan="8">Belum ada transaksi untuk status ini.</td></tr>`;
}
async function cancelTransaction(event) {
  const button = event.target.closest("[data-cancel]");
  if (!button || !confirm("Batalkan pesanan ini? Stok yang tersedia akan bertambah kembali.")) return;
  try {
    await api(`/api/admin/transactions/${encodeURIComponent(button.dataset.cancel)}/cancel`, { method: "POST" });
    message("Transaksi dibatalkan. Stok tersedia sudah diperbarui.");
    await transactions();
  } catch (error) { message(error.message); }
}
async function loadUsers() {
  users = await api("/api/admin/users");
  renderUsers();
}
function renderUsers() {
  const term = ($("#user-search")?.value || "").toLocaleLowerCase("id");
  const result = users.filter(user => `${user.name} ${user.email}`.toLocaleLowerCase("id").includes(term));
  $("#user-rows").innerHTML = result.length ? result.map(user => `<tr><td data-label="Nama">${escapeHTML(user.name)}</td><td data-label="Email">${escapeHTML(user.email)}</td><td data-label="Role">${escapeHTML(user.role)}</td><td data-label="Transaksi">${user.transactions}</td></tr>`).join("") : `<tr><td colspan="4">Tidak ada pengguna yang cocok.</td></tr>`;
}
async function reports() {
  const [data, allEvents, allOrders] = await Promise.all([api("/api/admin/dashboard"), api("/api/admin/events"), api("/api/admin/transactions")]);
  $("#metric-tickets").textContent = data.tickets_sold;
  $("#metric-orders").textContent = data.confirmed_transactions;
  $("#metric-revenue").textContent = formatMoney(data.simulated_revenue);
  const totals = new Map();
  for (const order of allOrders.filter(item => item.status === "confirmed")) {
    const current = totals.get(order.event_id) || { tickets: 0, transactions: 0, revenue: 0 };
    current.tickets += order.quantity;
    current.transactions++;
    current.revenue += order.total;
    totals.set(order.event_id, current);
  }
  const activeEvents = allEvents.filter(event => totals.has(event.id));
  $("#report-rows").innerHTML = activeEvents.length ? activeEvents.map(event => {
    const total = totals.get(event.id);
    return `<tr><td data-label="Event">${escapeHTML(event.name)}</td><td data-label="Tiket terjual">${total.tickets}</td><td data-label="Transaksi aktif">${total.transactions}</td><td data-label="Nilai pesanan">${formatMoney(total.revenue)}</td></tr>`;
  }).join("") : `<tr><td colspan="4">Belum ada transaksi terkonfirmasi untuk dihitung.</td></tr>`;
}

document.addEventListener("DOMContentLoaded", async () => {
  setupShell();
  if (!await ensureAdmin()) return;
  try {
    const page = document.body.dataset.page;
    if (page === "dashboard") await dashboard();
    if (page === "events") {
      await loadEvents();
      await loadHomeSections();
      $("#home-section-select").addEventListener("change", () => {
        const nextId = $("#home-section-select").value;
        readHomeSectionForm(editingHomeSectionId);
        renderHomeSectionEditor(nextId);
      });
      $("#home-section-name").addEventListener("input", () => {
        const section = homeSections.find(item => item.id === $("#home-section-select").value);
        if (section) {
          section.name = $("#home-section-name").value;
          const option = $("#home-section-select").selectedOptions[0];
          if (option) option.textContent = section.name || "Nama belum diisi";
        }
      });
      $("#add-home-section").addEventListener("click", () => {
        readHomeSectionForm();
        const section = { id: `section-${crypto.randomUUID()}`, name: "Section baru", event_ids: [] };
        homeSections.push(section);
        renderHomeSectionEditor(section.id);
        $("#home-section-name").focus();
      });
      $("#delete-home-section").addEventListener("click", () => {
        const section = homeSections.find(item => item.id === $("#home-section-select").value);
        if (!section || !confirm(`Hapus section "${section.name}" dari beranda? Event tidak ikut dihapus.`)) return;
        homeSections = homeSections.filter(item => item.id !== section.id);
        renderHomeSectionEditor();
        message("Section dihapus dari daftar. Simpan perubahan untuk menerapkannya.");
      });
      $("#save-home-sections").addEventListener("click", saveHomeSections);
      const sectionOrder = $("#home-section-order-list");
      let draggedSectionId = "";
      sectionOrder.addEventListener("click", event => {
        const move = event.target.closest("[data-move-section]");
        if (move) {
          readHomeSectionForm();
          const index = homeSections.findIndex(section => section.id === move.dataset.sectionId);
          moveHomeSection(move.dataset.sectionId, index + (move.dataset.moveSection === "up" ? -1 : 1));
          return;
        }
        const selectSection = event.target.closest("[data-select-section]");
        if (selectSection) {
          readHomeSectionForm();
          $("#home-section-select").value = selectSection.dataset.selectSection;
          renderHomeSectionEditor();
        }
      });
      sectionOrder.addEventListener("dragstart", event => {
        const row = event.target.closest("[data-section-id]");
        if (!row) return;
        draggedSectionId = row.dataset.sectionId;
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", draggedSectionId);
      });
      sectionOrder.addEventListener("dragover", event => {
        if (event.target.closest("[data-section-id]")) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
        }
      });
      sectionOrder.addEventListener("drop", event => {
        const row = event.target.closest("[data-section-id]");
        if (!row) return;
        event.preventDefault();
        readHomeSectionForm();
        const draggedId = event.dataTransfer.getData("text/plain") || draggedSectionId;
        const targetIndex = homeSections.findIndex(section => section.id === row.dataset.sectionId);
        const draggedIndex = homeSections.findIndex(section => section.id === draggedId);
        if (draggedIndex < 0 || targetIndex < 0 || draggedIndex === targetIndex) return;
        const [section] = homeSections.splice(draggedIndex, 1);
        homeSections.splice(targetIndex, 0, section);
        renderHomeSectionEditor($("#home-section-select").value);
        draggedSectionId = "";
      });
      $("#new-event").addEventListener("click", () => editor(true));
      $("#cancel-edit").addEventListener("click", () => editor(false));
      $("#event-form").addEventListener("submit", saveEvent);
      document.querySelectorAll("[data-wrap]").forEach(button => button.addEventListener("click", () => wrapDescription(button.dataset.wrap)));
      for (const slot of Object.keys(imageSpecs)) {
        const group = imageEditor(slot);
        $(`#${slot}-image`).addEventListener("change", async event => {
          const file = event.target.files[0];
          if (!file) return;
          $(`#clear-${slot}`).checked = false;
          try {
            const source = await readImage(file);
            group.dataset.source = source;
            group.dataset.cropDirty = "true";
            $(`#${slot}-preview`).src = source;
            $(`#${slot}-preview`).hidden = false;
            $(`#${slot}-empty`).hidden = true;
            $(`#${slot}-status`).textContent = `${file.name}. Rasio ${imageSpecs[slot].ratio}; atur crop untuk melihat hasilnya.`;
            updateCropPreview(group);
          } catch {
            message("Foto gagal dibaca. Pilih ulang file foto.");
          }
        });
        group.querySelectorAll("[data-crop]").forEach(control => control.addEventListener("input", () => {
          group.dataset.cropDirty = "true";
          updateCropPreview(group);
        }));
      }
      $("#event-rows").addEventListener("click", eventActions);
      $("#event-search").addEventListener("input", renderEvents);
      if (new URLSearchParams(location.search).get("new") === "1") {
        editor(true);
        $("#event-editor").scrollIntoView({ block: "start" });
        $("#event-form").elements.name.focus();
      }
    }
    if (page === "transactions") {
      await transactions();
      $("#status-filter").addEventListener("change", renderTransactions);
      $("#transaction-search").addEventListener("input", renderTransactions);
      $("#transaction-rows").addEventListener("click", cancelTransaction);
    }
    if (page === "users") {
      await loadUsers();
      $("#user-search").addEventListener("input", renderUsers);
    }
    if (page === "reports") {
      await reports();
      $("#refresh-report").addEventListener("click", async () => {
        message("Laporan diperbarui dari transaksi tersimpan.");
        try { await reports(); } catch (error) { message(error.message); }
      });
    }
  } catch (error) { message(error.message || "Data gagal dimuat. Muat ulang halaman."); }
});
