const $ = selector => document.querySelector(selector);
const state = { events: [] };
const money = value => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value);
const dateLabel = value => new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric" }).format(new Date(`${value}T12:00:00`));

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function card(event) {
  const image = event.card_image || event.banner_image || event.image;
  const artwork = image
    ? `<div class="event-photo"><img src="${escapeHTML(image)}" alt="Foto ${escapeHTML(event.name)}" width="720" height="405" loading="lazy"></div>`
    : `<div class="artwork ${escapeHTML(event.artwork || "lineup")}" role="img" aria-label="Artwork bergaya ilustrasi untuk ${escapeHTML(event.name)}"><p class="artwork-title">${escapeHTML(event.name)}</p></div>`;
  return `<a class="event-card" href="/event.html?id=${encodeURIComponent(event.id)}">${artwork}<div class="event-card-copy"><h2>${escapeHTML(event.name)}</h2><p class="price">${event.stock > 0 ? money(event.price) : "Tiket habis"}</p><p class="event-fact"><svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5h16v15H4zM8 3.5v4M16 3.5v4M4 10h16"/></svg>${dateLabel(event.date)}</p><p class="event-fact event-location"><svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.2"/></svg>${escapeHTML(event.venue)}</p></div></a>`;
}

function render() {
  const term = $("#search").value.trim().toLocaleLowerCase("id");
  const category = $("#category").value;
  const results = state.events.filter(event => (!category || event.category === category) && `${event.name} ${event.artist} ${event.venue}`.toLocaleLowerCase("id").includes(term));
  $("#event-grid").innerHTML = results.map(card).join("");
  $("#event-state").hidden = results.length > 0;
  $("#event-state").textContent = results.length ? "" : state.events.length
    ? "Event tidak ditemukan. Ubah kata kunci atau pilih kategori lain."
    : "Belum ada event aktif saat ini.";
}

async function load() {
  $("#loading").hidden = false;
  $("#error").hidden = true;
  try {
    const response = await fetch("/api/events");
    if (!response.ok) throw new Error("event fetch failed");
    state.events = await response.json();
    $("#loading").hidden = true;
    render();
  } catch {
    $("#loading").hidden = true;
    $("#error").hidden = false;
  }
}

$("#search").addEventListener("input", render);
$("#search-button").addEventListener("click", render);
$("#category").addEventListener("change", render);
$("#retry").addEventListener("click", load);
$(".menu-toggle").addEventListener("click", event => {
  const menu = $(".menu-panel");
  menu.hidden = !menu.hidden;
  event.currentTarget.setAttribute("aria-expanded", String(!menu.hidden));
});
$(".menu-panel").addEventListener("click", event => {
  if (event.target.closest("a")) {
    $(".menu-panel").hidden = true;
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
const logo = $(".brand-wordmark img");
logo.addEventListener("load", () => { logo.hidden = false; logo.nextElementSibling.hidden = true; });
logo.addEventListener("error", () => { logo.hidden = true; logo.nextElementSibling.hidden = false; });
if (logo.complete) {
  logo.hidden = !logo.naturalWidth;
  logo.nextElementSibling.hidden = Boolean(logo.naturalWidth);
}
load();
