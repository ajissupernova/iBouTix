import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

const money = value => new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0
}).format(value);

const dateLabel = value => new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  year: "numeric"
}).format(new Date(`${value}T12:00:00`));

function EventCard({ event }) {
  const image = event.card_image || event.banner_image || event.image;
  return (
    <a className="event-card" href={`/event.html?id=${encodeURIComponent(event.id)}`}>
      {image ? (
        <div className="event-photo">
          <img src={image} alt={`Foto ${event.name}`} width="720" height="405" loading="lazy" />
        </div>
      ) : (
        <div className={`artwork ${event.artwork || "lineup"}`} role="img" aria-label={`Artwork bergaya ilustrasi untuk ${event.name}`}>
          <p className="artwork-title">{event.name}</p>
        </div>
      )}
      <div className="event-card-copy">
        <h2>{event.name}</h2>
        <p className="price">{event.stock > 0 ? money(event.price) : "Tiket habis"}</p>
        <p className="event-fact">{dateLabel(event.date)}</p>
        <p className="event-fact event-location">{event.venue}</p>
      </div>
    </a>
  );
}

function EventSkeleton() {
  return <div className="event-grid skeleton-grid" aria-hidden="true">{Array.from({ length: 8 }, (_, index) =>
    <div className="event-card skeleton event-card-skeleton" key={index}><div className="skeleton-art"></div><div className="event-card-copy"><i></i><i></i><i></i><i></i></div></div>
  )}</div>;
}

function EventList() {
  const [events, setEvents] = useState([]);
  const [status, setStatus] = useState("loading");
  const [term, setTerm] = useState("");
  const [category, setCategory] = useState("");

  async function load() {
    document.querySelector("#event-list-root").setAttribute("aria-busy", "true");
    setStatus("loading");
    try {
      const response = await fetch("/api/events");
      if (!response.ok) throw new Error("event fetch failed");
      setEvents(await response.json());
      setStatus("ready");
      document.querySelector("#event-list-root").setAttribute("aria-busy", "false");
    } catch {
      setStatus("error");
      document.querySelector("#event-list-root").setAttribute("aria-busy", "false");
    }
  }

  useEffect(() => {
    const search = document.querySelector("#search");
    const searchButton = document.querySelector("#search-button");
    const filter = document.querySelector("#category");
    const onSearch = () => setTerm(search.value.trim().toLocaleLowerCase("id"));
    const onFilter = () => setCategory(filter.value);
    const onSearchClick = () => document.querySelector("#events").scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
    });
    search.addEventListener("input", onSearch);
    search.addEventListener("search", onSearch);
    searchButton.addEventListener("click", onSearchClick);
    filter.addEventListener("change", onFilter);
    load();
    return () => {
      search.removeEventListener("input", onSearch);
      search.removeEventListener("search", onSearch);
      searchButton.removeEventListener("click", onSearchClick);
      filter.removeEventListener("change", onFilter);
    };
  }, []);

  if (status === "loading") return <><p className="sr-only" role="status">Memuat event…</p><EventSkeleton /></>;
  if (status === "error") return <p className="state-message error" role="alert">Event gagal dimuat. Periksa koneksi, lalu <button className="text-button" type="button" onClick={load}>coba lagi</button>.</p>;

  const results = events.filter(event =>
    (!category || event.category === category) &&
    `${event.name} ${event.artist} ${event.venue}`.toLocaleLowerCase("id").includes(term)
  );

  return results.length ? (
    <div className="event-grid">{results.map(event => <EventCard key={event.id} event={event} />)}</div>
  ) : (
    <p className="state-message" role="status">
      {events.length ? "Event tidak ditemukan. Ubah kata kunci atau pilih kategori lain." : "Belum ada event aktif saat ini."}
    </p>
  );
}

createRoot(document.querySelector("#event-list-root")).render(<EventList />);

const $ = selector => document.querySelector(selector);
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
