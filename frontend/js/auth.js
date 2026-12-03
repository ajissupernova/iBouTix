const form = document.querySelector("#login-form, #register-form");
const message = document.querySelector("#form-message");
document.querySelectorAll(".auth-visual-brand img").forEach(logo => {
  logo.addEventListener("load", () => { logo.hidden = false; logo.nextElementSibling.hidden = true; });
  logo.addEventListener("error", () => { logo.hidden = true; logo.nextElementSibling.hidden = false; });
  if (logo.complete) {
    logo.hidden = !logo.naturalWidth;
    logo.nextElementSibling.hidden = Boolean(logo.naturalWidth);
  }
});
document.querySelectorAll("[data-password]").forEach(button => button.addEventListener("click", () => {
  const input = document.getElementById(button.dataset.password);
  const visible = input.type === "password";
  input.type = visible ? "text" : "password";
  button.textContent = visible ? "Sembunyi" : "Lihat";
  button.setAttribute("aria-label", visible ? "Sembunyikan password" : "Tampilkan password");
}));

form?.addEventListener("submit", async event => {
  event.preventDefault();
  message.textContent = "";
  const registering = form.id === "register-form";
  const data = Object.fromEntries(new FormData(form));
  if (registering && data.password !== data.confirm_password) {
    message.textContent = "Konfirmasi password belum sama.";
    return;
  }
  const response = await fetch(registering ? "/api/auth/register" : "/api/auth/login", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data)
  }).catch(() => null);
  const result = await response?.json().catch(() => ({}));
  if (!response?.ok) {
    message.textContent = result?.error || "Server tidak merespons. Coba lagi.";
    return;
  }
  const next = new URLSearchParams(location.search).get("next");
  location.href = result.role === "admin" ? "/admin/" : (next?.startsWith("/") && !next.startsWith("//") ? next : "/");
});
