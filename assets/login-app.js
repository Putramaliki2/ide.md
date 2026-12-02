"use strict";

const $ = (selector) => document.querySelector(selector);
let mode = new URLSearchParams(location.search).get("mode") === "signup" ? "signup" : "login";

function setError(message) {
  $("#error").textContent = message || "";
}

function updateMode() {
  const signup = mode === "signup";
  $("#title").textContent = signup ? "Buat akun" : "Masuk ke akun";
  $("#hint").textContent = signup
    ? "Daftar untuk membuat laporan dan mengajukan klaim barang."
    : "Masuk untuk membuat laporan dan mengajukan klaim barang.";
  $("#submit").textContent = signup ? "Daftar" : "Masuk";
  $("#toggle").textContent = signup ? "Sudah punya akun?" : "Buat akun";
  const password = $('[name="password"]');
  password.autocomplete = signup ? "new-password" : "current-password";
  password.minLength = signup ? 8 : 0;
}

$("#toggle").onclick = () => {
  mode = mode === "login" ? "signup" : "login";
  setError("");
  updateMode();
};

$("#authForm").onsubmit = async (event) => {
  event.preventDefault();
  if (!event.currentTarget.reportValidity()) return;

  const email = event.target.elements.email.value.trim();
  const password = event.target.elements.password.value;
  const endpoint = mode === "login" ? "/api/login" : "/api/register";
  $("#submit").disabled = true;
  $("#toggle").disabled = true;
  setError("");
  try {
    await LostFoundApi.request(endpoint, { method: "POST", body: { email, password } });
    location.replace("index.html");
  } catch (error) {
    setError(error.message || "Tidak dapat memproses akun.");
  } finally {
    $("#submit").disabled = false;
    $("#toggle").disabled = false;
  }
};

updateMode();
LostFoundApi.getMe().then((result) => {
  if (result.authenticated) location.replace("index.html");
}).catch((error) => setError(`Gagal memeriksa sesi: ${error.message}`));
