const $ = selector => document.querySelector(selector);
const safe = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const money = value => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value || 0);
const dateLabel = value => new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric" }).format(new Date(`${value}T12:00:00`));
let eventData, currentUser, submitting = false;

async function loadEvent() {
  const id = new URLSearchParams(location.search).get("id");
  if (!id) return showError("Tautan event tidak memiliki ID.");
  try {
    const response = await fetch(`/api/events/${encodeURIComponent(id)}`);
    if (!response.ok) throw new Error(response.status === 404 ? "Event tidak ditemukan atau sudah tidak aktif." : "Server gagal memuat detail event.");
    eventData = await response.json();
    currentUser = await fetch("/api/auth/me").then(result => result.ok ? result.json() : null).catch(() => null);
    if (currentUser?.role === "admin") {
      $(".brand-wordmark").href = "/admin/";
      $(".brand-wordmark").setAttribute("aria-label", "iBouTix, panel admin");
    }
    renderEvent();
    $("#event-loading").hidden = true;
    $("#event-skeleton").hidden = true;
    $("#event-content").hidden = false;
    document.title = `${eventData.name} | iBouTix`;
    if (currentUser) {
      const account = $(".account-link");
      account.href = currentUser.role === "admin" ? "/admin/" : "/profile.html";
      account.innerHTML = `<svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 20c.6-3.5 3.5-5.5 7.5-5.5s6.9 2 7.5 5.5"/></svg><span>${safe(currentUser.name)}</span>`;
      account.setAttribute("aria-label", `Profil ${currentUser.name}`);
    }
    $("#checkout-open").disabled = eventData.stock < 1;
    const logo = $(".brand-wordmark img");
    logo.addEventListener("load", () => { logo.hidden = false; logo.nextElementSibling.hidden = true; });
    logo.addEventListener("error", () => { logo.hidden = true; logo.nextElementSibling.hidden = false; });
    if (logo.complete) {
      logo.hidden = !logo.naturalWidth;
      logo.nextElementSibling.hidden = Boolean(logo.naturalWidth);
    }
    if (new URLSearchParams(location.search).has("book") && currentUser && eventData.stock > 0) showCheckout();
  } catch (error) {
    showError(error.message);
  }
}
function renderEvent() {
  const image = eventData.detail_image || eventData.banner_image || eventData.image || eventData.card_image;
  $("#event-artwork").innerHTML = image
    ? `<img class="detail-photo" src="${safe(image)}" alt="Foto ${safe(eventData.name)}" width="1200" height="525" fetchpriority="high">`
    : `<div class="artwork ${safe(eventData.artwork || "lineup")}" role="img" aria-label="Artwork bergaya ilustrasi untuk ${safe(eventData.name)}"><p class="artwork-date">${dateLabel(eventData.date)}</p><p class="artwork-title">${safe(eventData.name)}</p></div>`;
  $("#event-category").textContent = eventData.category;
  $("#event-name").textContent = eventData.name;
  $("#event-artist").textContent = eventData.artist;
  $("#event-date").textContent = `${dateLabel(eventData.date)}, pukul ${eventData.time}`;
  $("#event-venue").textContent = eventData.venue;
  $("#event-description").innerHTML = formatDescription(eventData.description || "");
  $(".description-section").hidden = !eventData.description?.trim();
  $("#ticket-price").textContent = money(eventData.price);
  $("#ticket-stock").textContent = eventData.stock > 0 ? `${eventData.stock} tiket tersedia` : "Tiket habis";
  $("#ticket-quantity").max = String(eventData.stock);
  updateTotal();
}
function showError(text) {
  $("#event-loading").hidden = true;
  $("#event-skeleton").hidden = true;
  $("#event-content").hidden = true;
  $("#event-error").hidden = false;
  $("#error-copy").textContent = text;
}
function updateTotal() {
  const input = $("#ticket-quantity");
  const max = Math.max(1, eventData?.stock || 1);
  const quantity = Math.max(1, Math.min(Number(input.value) || 1, max));
  input.value = String(quantity);
  $("#ticket-total").textContent = `Total pesanan: ${money(quantity * (eventData?.price || 0))}`;
}
function showCheckout() {
  if (!currentUser) {
    const next = `/event.html?id=${encodeURIComponent(eventData.id)}&book=1`;
    location.href = `/login.html?next=${encodeURIComponent(next)}`;
    return;
  }
  const quantity = Number($("#ticket-quantity").value);
   $("#checkout-summary").innerHTML = `<div class="detail-summary"><strong>${safe(eventData.name)}</strong>${dateLabel(eventData.date)} · ${safe(eventData.venue)}<br>${quantity} tiket × ${money(eventData.price)}<br>Total pesanan: <strong>${money(quantity * eventData.price)}</strong></div>`;
  $("#checkout-error").textContent = "";
  $("#checkout-dialog").showModal();
}
$("#quantity-minus").addEventListener("click", () => {
  $("#ticket-quantity").value = String(Math.max(1, Number($("#ticket-quantity").value) - 1));
  updateTotal();
});
$("#quantity-plus").addEventListener("click", () => {
  $("#ticket-quantity").value = String(Math.min(eventData.stock, Number($("#ticket-quantity").value) + 1));
  updateTotal();
});
$("#ticket-quantity").addEventListener("input", updateTotal);
$("#checkout-open").addEventListener("click", showCheckout);
$(".dialog-close").addEventListener("click", () => $("#checkout-dialog").close());
$("#checkout-dialog").addEventListener("click", event => { if (event.target === event.currentTarget) event.currentTarget.close(); });
$("#checkout-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (submitting) return;
  submitting = true;
  const button = event.currentTarget.querySelector('[type="submit"]');
  button.disabled = true;
  try {
    const response = await fetch("/api/orders", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event_id: eventData.id, quantity: Number($("#ticket-quantity").value) })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      $("#checkout-error").textContent = result.error || "Pesanan gagal disimpan.";
      if (response.status === 401) {
        $("#checkout-error").innerHTML = `${safe(result.error)}. <a href="/login.html">Masuk kembali</a>`;
      }
      return;
    }
    $("#checkout-dialog").close();
    $("#ticket-stock").textContent = `${Math.max(0, eventData.stock - result.quantity)} tiket tersedia`;
    eventData.stock = Math.max(0, eventData.stock - result.quantity);
    $("#ticket-quantity").max = String(eventData.stock);
    $("#checkout-open").disabled = eventData.stock < 1;
    $("#event-toast").textContent = `Pesanan ${result.id} tersimpan. Lihat pesanan di profil akun.`;
    $("#event-toast").classList.add("show");
    window.setTimeout(() => $("#event-toast").classList.remove("show"), 4000);
  } catch {
    $("#checkout-error").textContent = "Server tidak merespons. Coba lagi.";
  } finally {
    submitting = false;
    button.disabled = false;
  }
});
loadEvent();
