const money = value => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value);
const $ = selector => document.querySelector(selector);
const state = { events: [], sections: [], featuredIndex: 0, selected: null, user: null };
const artworks = ["lineup", "warm", "festival", "night", "jazz"];
const dateLabel = value => new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric" }).format(new Date(`${value}T12:00:00`));
let swipeStart = null;
let slideBusy = false;
const queuedSlideDirections = [];
let suppressFeatureClick = false;

function artwork(event, compact = false) {
  const image = compact
    ? event.card_image || event.banner_image || event.image
    : event.banner_image || event.image;
  if (image) return `<div class="event-photo"><img src="${escapeHTML(image)}" alt="Foto ${escapeHTML(event.name)}" width="${compact ? 720 : 1200}" height="${compact ? 405 : 375}" ${compact ? 'loading="lazy"' : 'fetchpriority="high"'}></div>`;
  const type = event.artwork || artworks[0];
  return `<div class="artwork ${type}" role="img" aria-label="Artwork bergaya ilustrasi untuk ${escapeHTML(event.name)}"><p class="artwork-date">${dateLabel(event.date)}</p><p class="artwork-title">${escapeHTML(event.name)}</p></div>`;
}
function previewArtwork(event) {
  const image = event.banner_image || event.image;
  return image
    ? `<img src="${escapeHTML(image)}" alt="" width="1200" height="375" loading="lazy">`
    : `<div class="artwork ${escapeHTML(event.artwork || artworks[0])}"></div>`;
}
function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
const navIconPaths = {
  admin: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
  orders: '<path d="M5 4h14v17l-7-4-7 4zM9 8h6M9 11h6"/>',
  profile: '<circle cx="12" cy="8" r="3.5"/><path d="M4.5 20c.6-3.5 3.5-5.5 7.5-5.5s6.9 2 7.5 5.5"/>'
};
function createNavLink(href, label, icon) {
  const link = document.createElement("a");
  link.href = href;
  link.innerHTML = `<svg class="line-icon nav-icon" viewBox="0 0 24 24" aria-hidden="true">${navIconPaths[icon]}</svg>${escapeHTML(label)}`;
  link.dataset.dynamicNav = "true";
  return link;
}
function eventMeta(event) {
  return `<dl class="event-meta"><div><svg class="meta-icon line-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5h16v15H4zM8 3.5v4M16 3.5v4M4 10h16"/></svg><div><dt>${dateLabel(event.date)}</dt><dd>Pukul ${escapeHTML(event.time)}</dd></div></div><div><svg class="meta-icon line-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.2"/></svg><div><dt>Venue</dt><dd>${escapeHTML(event.venue)}</dd></div></div></dl>`;
}
function carouselEvents() {
  return state.events.filter(event => event.active && event.stock > 0 && event.featured)
    .sort((a, b) => (a.featured_order || 1) - (b.featured_order || 1));
}
function card(event) {
  return `<a class="event-card" href="/event.html?id=${encodeURIComponent(event.id)}">${artwork(event, true)}<div class="event-card-copy"><h3>${escapeHTML(event.name)}</h3><p class="price">${event.stock ? money(event.price) : "Tiket habis"}</p><p class="event-fact"><svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5h16v15H4zM8 3.5v4M16 3.5v4M4 10h16"/></svg>${dateLabel(event.date)}</p><p class="event-fact event-location"><svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.2"/></svg>${escapeHTML(event.venue)}</p></div></a>`;
}
function showFeatured() {
  const events = carouselEvents();
  if (!events.length) {
    $("#featured").hidden = true;
    $("#feature-controls").hidden = true;
    $("#slide-prev").hidden = $("#slide-next").hidden = true;
    $("#featured-empty").hidden = false;
    return;
  }
  $("#featured-empty").hidden = true;
  state.featuredIndex %= events.length;
  const event = events[state.featuredIndex];
  const hasNeighbors = events.length > 1;
  $("#feature-far-prev").hidden = $("#feature-prev").hidden = $("#feature-next").hidden = $("#feature-far-next").hidden = !hasNeighbors;
  if (hasNeighbors) {
    $("#feature-far-prev").innerHTML = previewArtwork(events[(state.featuredIndex - 2 + events.length) % events.length]);
    $("#feature-prev").innerHTML = previewArtwork(events[(state.featuredIndex - 1 + events.length) % events.length]);
    $("#feature-next").innerHTML = previewArtwork(events[(state.featuredIndex + 1) % events.length]);
    $("#feature-far-next").innerHTML = previewArtwork(events[(state.featuredIndex + 2) % events.length]);
  }
  $("#featured").innerHTML = `<a class="feature-photo-link" href="/event.html?id=${encodeURIComponent(event.id)}" aria-label="Lihat detail event ${escapeHTML(event.name)}">${artwork(event)}</a>`;
  $("#featured").hidden = false;
  const controls = $("#feature-controls");
  if (controls.children.length !== events.length) {
    controls.innerHTML = events.map(() => '<button type="button" data-slide></button>').join("");
  }
  controls.querySelectorAll("[data-slide]").forEach((button, index) => {
    button.setAttribute("aria-label", `Tampilkan ${events[index].name}`);
    button.setAttribute("aria-current", String(index === state.featuredIndex));
    button.dataset.slide = String(index);
  });
  $("#feature-controls").hidden = events.length < 2;
  $("#slide-prev").hidden = $("#slide-next").hidden = events.length < 2;
}
async function goToFeatured(index, direction) {
  const events = carouselEvents();
  if (events.length < 2) return;
  if (slideBusy) {
    queuedSlideDirections.push(direction);
    return;
  }
  const target = (index + events.length) % events.length;
  if (target === state.featuredIndex) return;
  if (!Element.prototype.animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    state.featuredIndex = target;
    showFeatured();
    return;
  }
  slideBusy = true;
  const track = $(".featured-track");
  const stage = $(".featured-stage");
  const centerLeft = Number.parseFloat(getComputedStyle(stage).getPropertyValue("--center-left"));
  const centerWidth = Number.parseFloat(getComputedStyle(stage).getPropertyValue("--center-width"));
  const peekWidth = Number.parseFloat(getComputedStyle(stage).getPropertyValue("--peek-width"));
  const stepPercent = centerWidth + centerLeft - peekWidth;
  const steps = direction > 0
    ? (target - state.featuredIndex + events.length) % events.length
    : (state.featuredIndex - target + events.length) % events.length;
  const firstExtra = direction > 0 ? 3 : -3;
  const lastExtra = direction > 0 ? steps : -steps;
  for (let offset = firstExtra; direction > 0 ? offset <= lastExtra : offset >= lastExtra; offset += direction) {
    const panel = document.createElement("div");
    panel.className = "feature-peek";
    panel.dataset.temporaryPeek = "";
    panel.style.left = offset > 0
      ? `${100 - peekWidth + (offset - 1) * stepPercent}%`
      : `${peekWidth - centerWidth + (offset + 1) * stepPercent}%`;
    panel.innerHTML = previewArtwork(events[(state.featuredIndex + offset + events.length * 2) % events.length]);
    track.append(panel);
  }
  const incoming = direction > 0 ? $("#feature-next") : $("#feature-prev");
  const step = Math.abs($("#featured").getBoundingClientRect().left - incoming.getBoundingClientRect().left);
  const distance = -direction * step * steps;
  const animation = track.animate(
    [{ transform: "translateX(0)" }, { transform: `translateX(${distance}px)` }],
    { duration: Math.min(700, 420 + (steps - 1) * 80), easing: "cubic-bezier(.22,.61,.36,1)", fill: "forwards" }
  );
  try {
    await animation.finished;
  } finally {
    animation.cancel();
    track.querySelectorAll("[data-temporary-peek]").forEach(panel => panel.remove());
    state.featuredIndex = target;
    showFeatured();
    slideBusy = false;
    const queuedDirection = queuedSlideDirections.shift();
    if (queuedDirection) goToFeatured(state.featuredIndex + queuedDirection, queuedDirection);
  }
}
function renderEvents() {
  const term = $("#search").value.trim().toLocaleLowerCase("id");
  const category = $("#category").value;
  const activeEvents = state.events.filter(event => event.active && (!category || event.category === category) && `${event.name} ${event.artist} ${event.venue}`.toLocaleLowerCase("id").includes(term));
  const sections = state.sections.map(section => ({
    ...section,
    events: section.event_ids.map(id => activeEvents.find(event => event.id === id)).filter(Boolean)
  }));
  $("#event-section-list").innerHTML = sections.map(section => `<section class="home-event-section" aria-labelledby="home-section-${escapeHTML(section.id)}"><h2 id="home-section-${escapeHTML(section.id)}">${escapeHTML(section.name)}</h2>${section.events.length ? `<div class="event-grid">${section.events.map(card).join("")}</div>` : `<p class="section-empty">${activeEvents.length ? "Belum ada event yang dipilih untuk section ini." : "Tidak ada event yang cocok. Ubah kata kunci atau kategori."}</p>`}</section>`).join("");
  $("#event-state").hidden = sections.length > 0;
  $("#event-state").textContent = state.events.length ? "Belum ada section yang ditampilkan di beranda." : "Belum ada event yang tersedia.";
}
async function load() {
  $("#loading").hidden = false;
  $("#featured-skeleton").hidden = false;
  $("#event-section-list").setAttribute("aria-busy", "true");
  $("#home-event-skeleton").replaceChildren(...Array.from({ length: 4 }, () => {
    const card = document.createElement("div");
    card.className = "event-card skeleton event-card-skeleton";
    card.innerHTML = '<div class="skeleton-art"></div><div class="event-card-copy"><i></i><i></i><i></i><i></i></div>';
    return card;
  }));
  $("#error").hidden = true;
  try {
    const [eventsResponse, sectionsResponse] = await Promise.all([fetch("/api/events"), fetch("/api/home-sections")]);
    if (!eventsResponse.ok || !sectionsResponse.ok) throw new Error("home data fetch failed");
    [state.events, state.sections] = await Promise.all([eventsResponse.json(), sectionsResponse.json()]);
    state.user = await fetch("/api/auth/me").then(result => result.ok ? result.json() : null).catch(() => null);
    $("#loading").hidden = true;
    $("#featured-skeleton").hidden = true;
    $("#home-event-skeleton").replaceChildren();
    $("#event-section-list").setAttribute("aria-busy", "false");
    const account = $(".account-link");
    const accountLabel = account.querySelector(".account-label") || account;
    account.href = state.user?.role === "admin" ? "/admin/" : state.user ? "/profile.html" : "/login.html";
    accountLabel.textContent = state.user ? state.user.name : "Masuk";
    account.setAttribute("aria-label", state.user ? `Akun ${state.user.name}` : "Masuk atau daftar");
    const existingAvatar = account.querySelector(".account-avatar");
    if (existingAvatar) existingAvatar.remove();
    const accountIcon = account.querySelector(".account-icon");
    const userAvatar = state.user && (state.user.avatar || localStorage.getItem(`iboutix_avatar_${state.user.id}`) || "");
    if (userAvatar && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(userAvatar)) {
      const img = document.createElement("img");
      img.className = "account-avatar";
      img.src = userAvatar;
      img.width = 22;
      img.height = 22;
      img.alt = "";
      if (accountIcon) accountIcon.hidden = true;
      account.prepend(img);
    } else if (accountIcon) {
      accountIcon.hidden = false;
    }
    document.querySelectorAll("[data-dynamic-nav]").forEach(item => item.remove());
    const logoLink = $(".brand-wordmark");
    if (state.user?.role === "admin") {
      logoLink.href = "/admin/";
      logoLink.setAttribute("aria-label", "iBouTix, panel admin");
      $(".menu-panel a[href='/profile.html']")?.remove();
      $(".menu-panel a[href='/login.html']")?.remove();
    }
    if (state.user) {
      const ordersLink = createNavLink("/profile.html?panel=orders", "Pesanan saya", "orders");
      $(".top-nav")?.append(ordersLink.cloneNode(true));
      $(".menu-panel").append(ordersLink);
      const profileLink = createNavLink("/profile.html", "Profil akun", "profile");
      $(".menu-panel").append(profileLink);
    }
    const logo = $(".brand-wordmark img");
    logo.addEventListener("load", () => { logo.hidden = false; logo.nextElementSibling.hidden = true; });
    logo.addEventListener("error", () => { logo.hidden = true; logo.nextElementSibling.hidden = false; });
    if (logo.complete) {
      logo.hidden = !logo.naturalWidth;
      logo.nextElementSibling.hidden = Boolean(logo.naturalWidth);
    }
    showFeatured();
    renderEvents();
    const requestedEvent = new URLSearchParams(location.search).get("book");
    if (requestedEvent && state.user) openBooking(requestedEvent);
  } catch {
    $("#loading").hidden = true;
    $("#featured-skeleton").hidden = true;
    $("#home-event-skeleton").replaceChildren();
    $("#event-section-list").setAttribute("aria-busy", "false");
    $("#error").hidden = false;
  }
}
function openBooking(id) {
  const event = state.events.find(item => item.id === id);
  if (!event || event.stock < 1) return;
  if (!state.user) {
    location.href = `/login.html?next=${encodeURIComponent(`/?book=${encodeURIComponent(id)}`)}`;
    return;
  }
  state.selected = event;
  $("#booking-info").innerHTML = `<p><strong>${escapeHTML(event.name)}</strong><br>${dateLabel(event.date)} · ${escapeHTML(event.venue)}</p><p>Harga tiket: ${money(event.price)}</p>`;
  $("#quantity").max = String(event.stock);
  $("#quantity").value = "1";
  $("#booking-error").textContent = "";
  updateTotal();
  $("#booking-dialog").showModal();
}
function updateTotal() {
  const event = state.selected;
  const quantity = Math.max(1, Math.min(Number($("#quantity").value) || 1, event?.stock || 1));
  $("#quantity").value = String(quantity);
  $("#booking-total").textContent = `Total pesanan: ${money((event?.price || 0) * quantity)}`;
}
async function submitBooking(event) {
  event.preventDefault();
  const selected = state.selected;
  if (!selected) return;
  const submit = $("#booking-form").querySelector('[type="submit"]');
  if (submit.disabled) return;
  submit.disabled = true;
  let response;
  try {
    response = await fetch("/api/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ event_id: selected.id, quantity: Number($("#quantity").value) }) });
  } catch {
    $("#booking-error").textContent = "Server tidak merespons. Coba lagi.";
    submit.disabled = false;
    return;
  }
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    $("#booking-error").textContent = result.error || "Pesanan gagal disimpan. Coba lagi.";
    submit.disabled = false;
    return;
  }
  submit.disabled = false;
  $("#booking-dialog").close();
  $("#toast").textContent = "Pesanan tersimpan.";
  $("#toast").classList.add("show");
  window.setTimeout(() => $("#toast").classList.remove("show"), 2500);
  selected.stock = Math.max(0, selected.stock - Number($("#quantity").value));
  showFeatured();
  renderEvents();
}
$("#search").addEventListener("input", renderEvents);
$("#search-button").addEventListener("click", () => {
  renderEvents();
  $("#events").scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
});
$("#category").addEventListener("change", renderEvents);
$("#retry").addEventListener("click", load);
$("#event-section-list").addEventListener("click", event => { const button = event.target.closest("[data-book]"); if (button) openBooking(button.dataset.book); });
$("#feature-controls").addEventListener("click", event => {
  const button = event.target.closest("[data-slide]");
  if (!button) return;
  const target = Number(button.dataset.slide);
  goToFeatured(target, target >= state.featuredIndex ? 1 : -1);
});
$("#slide-prev").addEventListener("click", () => goToFeatured(state.featuredIndex - 1, -1));
$("#slide-next").addEventListener("click", () => goToFeatured(state.featuredIndex + 1, 1));
$("#featured").addEventListener("pointerdown", event => {
  suppressFeatureClick = false;
  if (event.pointerType === "mouse" && event.button !== 0) return;
  swipeStart = { x: event.clientX, y: event.clientY };
});
$("#featured").addEventListener("pointerup", event => {
  if (!swipeStart) return;
  const deltaX = event.clientX - swipeStart.x;
  const deltaY = event.clientY - swipeStart.y;
  swipeStart = null;
  if (Math.abs(deltaX) < 48 || Math.abs(deltaX) < Math.abs(deltaY) * 1.2) return;
  const direction = deltaX < 0 ? 1 : -1;
  goToFeatured(state.featuredIndex + direction, direction);
  suppressFeatureClick = true;
  event.preventDefault();
});
$("#featured").addEventListener("pointercancel", () => { swipeStart = null; });
$("#featured").addEventListener("click", event => {
  if (!suppressFeatureClick) return;
  event.preventDefault();
  event.stopPropagation();
  suppressFeatureClick = false;
}, true);
$(".menu-toggle").addEventListener("click", event => {
  const menu = $(".menu-panel");
  menu.hidden = !menu.hidden;
  event.currentTarget.setAttribute("aria-expanded", String(!menu.hidden));
});
$(".menu-panel").addEventListener("click", event => { if (event.target.closest("a")) { $(".menu-panel").hidden = true; $(".menu-toggle").setAttribute("aria-expanded", "false"); } });
document.addEventListener("click", event => {
  const menu = $(".menu-panel");
  if (!menu.hidden && !event.target.closest(".menu-panel") && !event.target.closest(".menu-toggle")) {
    menu.hidden = true;
    $(".menu-toggle").setAttribute("aria-expanded", "false");
  }
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !$(".menu-panel").hidden) {
    $(".menu-panel").hidden = true;
    $(".menu-toggle").setAttribute("aria-expanded", "false");
    $(".menu-toggle").focus();
  }
});
$("#minus").addEventListener("click", () => { $("#quantity").value = String(Math.max(1, Number($("#quantity").value) - 1)); updateTotal(); });
$("#plus").addEventListener("click", () => { $("#quantity").value = String(Math.min(state.selected.stock, Number($("#quantity").value) + 1)); updateTotal(); });
$("#quantity").addEventListener("input", updateTotal);
$("#booking-form").addEventListener("submit", submitBooking);
$(".dialog-close").addEventListener("click", () => $("#booking-dialog").close());
$("#booking-dialog").addEventListener("click", event => { if (event.target === event.currentTarget) event.currentTarget.close(); });
load();
