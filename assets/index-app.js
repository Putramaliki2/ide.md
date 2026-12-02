"use strict";

const TABS = [["all", "Semua"], ["lost", "Hilang"], ["found", "Temuan"], ["returned", "Sudah kembali"]];
const LABEL = { lost: "Hilang", found: "Temuan", returned: "Sudah kembali" };
const $ = (selector) => document.querySelector(selector);
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));
const fmt = (date) => new Date(`${date}T00:00:00`).toLocaleDateString("id-ID", {
  day: "numeric", month: "short", year: "numeric"
});
const state = (item) => item.status === "done" ? "returned" : item.type;

let user = null;
let isAdmin = false;
let items = [];
let ownItems = [];
let pendingClaimIds = new Set();
let filter = "all";
let claimId = null;
let photo = "";
let photoVersion = 0;
let photoProcessing = false;
let reportSaving = false;
let polling = null;

function updateReportSubmitButton() {
  $("#saveReport").disabled = photoProcessing || reportSaving;
}

function showError(selector, message) {
  $(selector).textContent = message || "";
}

function errorText(error) {
  return error?.message || String(error);
}

function mapItem(row) {
  return {
    id: row.id,
    userId: row.is_owner ? user?.id : null,
    type: row.type,
    name: row.name,
    category: row.category,
    location: row.location,
    date: row.date,
    description: row.description,
    contact: row.contact,
    status: row.status,
    reviewStatus: "verified",
    photo: row.photo,
    hasPendingClaim: Boolean(row.has_pending_claim),
    createdAt: row.created_at
  };
}

function mapOwnItem(row) {
  return {
    ...row,
    userId: user?.id,
    reviewStatus: row.review_status,
    createdAt: row.created_at
  };
}

function render() {
  const query = $("#q").value.trim().toLowerCase();
  const count = (tab) => items.filter((item) => tab === "all" || state(item) === tab).length;
  $("#tabs").innerHTML = TABS.map(([key, title]) =>
    `<button data-tab="${key}" aria-pressed="${key === filter}">${title} (${count(key)})</button>`
  ).join("");

  const rows = LostFoundDomain.filterReports(items, filter, query)
    .sort(LostFoundDomain.compareReportsNewestFirst);
  $("#list").innerHTML = rows.length
    ? rows.map(renderItem).join("")
    : `<li class="none">Belum ada laporan yang cocok.</li>`;
}

function renderItem(item) {
  const status = state(item);
  const claimLabel = item.type === "lost" ? "Saya menemukannya" : "Ini punya saya";
  const pending = pendingClaimIds.has(item.id) || item.hasPendingClaim;
  return `<li class="row ${status}">
    <div class="ph">${item.photo ? `<img src="${esc(item.photo)}" alt="Foto ${esc(item.name)}">` : "Tanpa foto"}</div>
    <div class="bd">
      <h3>${esc(item.name)}<span class="st">${LABEL[status]}</span></h3>
      <dl>
        <div><dt>Lokasi</dt><dd>${esc(item.location)}</dd></div>
        <div><dt>Tanggal</dt><dd>${fmt(item.date)}</dd></div>
        <div><dt>Jenis</dt><dd>${esc(item.category)}</dd></div>
      </dl>
      ${item.description ? `<p>${esc(item.description)}</p>` : ""}
      ${item.userId === user?.id && item.contact ? `<p class="ct">Kontak laporan: ${esc(item.contact)}</p>` : ""}
      ${status === "returned" ? `<p class="ct">Proses klaim telah disetujui admin.</p>` : ""}
    </div>
    <div class="ac">
      ${LostFoundDomain.canClaim(item, user) && !pending ? `<button class="main" data-act="claim" data-id="${esc(item.id)}">${claimLabel}</button>` : pending ? `<span class="muted">Klaim menunggu</span>` : !user && status !== "returned" ? `<a class="claim-login" href="login.html">Masuk untuk klaim</a>` : ""}
      ${LostFoundDomain.canDeleteReport(item, user) ? `<button class="del" data-act="del" data-id="${esc(item.id)}">Hapus</button>` : ""}
    </div>
  </li>`;
}

async function refreshItems() {
  try {
    const result = await LostFoundApi.request("/api/items");
    items = result.items.map(mapItem);
    ownItems = result.own_items.map(mapOwnItem);
    render();
  } catch (error) {
    $("#list").innerHTML = `<li class="none">Gagal memuat laporan. ${esc(errorText(error))}</li>`;
  }
}

function badge(status) {
  const labels = { pending: "Menunggu", verified: "Terverifikasi", rejected: "Ditolak", approved: "Disetujui" };
  return `<span class="status ${esc(status)}">${labels[status] || esc(status)}</span>`;
}

async function refreshDashboard() {
  if (!user) return;
  try {
    const result = await LostFoundApi.request("/api/claims");
    const myClaims = result.claims.filter((claim) => Boolean(claim.is_claimant));
    const receivedClaims = result.claims.filter((claim) => !claim.is_claimant);
    const ownIds = new Set(ownItems.map((item) => item.id));
    pendingClaimIds = new Set(myClaims.filter((claim) => claim.status === "pending").map((claim) => claim.item_id));
    $("#myReports").innerHTML = ownItems.length ? ownItems.map((item) =>
      `<li>${esc(item.name)} ${badge(item.reviewStatus)}${item.status === "done" ? badge("approved") : ""}
      ${item.reviewStatus === "pending" || item.reviewStatus === "rejected" ? `<button class="del" data-delete-report="${esc(item.id)}">Hapus</button>` : ""}</li>`
    ).join("") : `<li class="muted">Belum ada laporan.</li>`;
    $("#myClaims").innerHTML = myClaims.length ? myClaims.map((claim) =>
      `<li>${esc(claim.item_name)} ${badge(claim.status)}</li>`
    ).join("") : `<li class="muted">Belum ada pengajuan klaim.</li>`;
    const received = receivedClaims.filter((claim) => ownIds.has(claim.item_id)).map((claim) =>
      `<li>${esc(claim.item_name)} — ${esc(claim.name)} — ${esc(claim.contact)} ${badge(claim.status)}</li>`
    );
    $("#receivedClaims").innerHTML = received.length
      ? received.join("")
      : `<li class="muted">Belum ada klaim atas laporan Anda.</li>`;
    render();
  } catch (error) {
    showError("#eDashboard", `Gagal memuat dashboard: ${errorText(error)}`);
  }
}

async function refreshAll() {
  await refreshItems();
  await refreshDashboard();
}

async function syncAuth() {
  try {
    const session = await LostFoundApi.getMe();
    user = session.authenticated ? session.user : null;
    isAdmin = user?.role === "admin";
    $("#account").hidden = !user;
    $("#guestActions").hidden = Boolean(user);
    $("#guestReport").hidden = Boolean(user);
    $("#det").hidden = !user;
    $("#userDashboard").hidden = !user;
    $("#adminLink").hidden = !isAdmin;
    if (user) $("#accountEmail").textContent = user.email;
    if (!user) {
      ownItems = [];
      pendingClaimIds = new Set();
    }
    await refreshAll();
    if (user) polling = window.setInterval(refreshAll, 20000);
  } catch (error) {
    $("#list").innerHTML = `<li class="none">Gagal memeriksa sesi. ${esc(errorText(error))}</li>`;
  }
}

$("#tabs").onclick = (event) => {
  const button = event.target.closest("[data-tab]");
  if (button) {
    filter = button.dataset.tab;
    render();
  }
};
$("#q").oninput = render;

$("#photo").onchange = (event) => {
  const version = ++photoVersion;
  photo = "";
  $("#prev").hidden = true;
  const file = event.target.files[0];
  if (!file) {
    photoProcessing = false;
    updateReportSubmitButton();
    return;
  }
  if (!file.type.startsWith("image/") || file.size > 5 * 1024 * 1024) {
    photoProcessing = false;
    updateReportSubmitButton();
    showError("#eReport", "Pilih file gambar berukuran maksimal 5 MB.");
    event.target.value = "";
    return;
  }
  showError("#eReport", "");
  photoProcessing = true;
  updateReportSubmitButton();
  const image = new Image();
  const objectUrl = URL.createObjectURL(file);
  const finish = () => {
    URL.revokeObjectURL(objectUrl);
    if (version === photoVersion) {
      photoProcessing = false;
      updateReportSubmitButton();
    }
  };
  image.onload = () => {
    if (version !== photoVersion) {
      URL.revokeObjectURL(objectUrl);
      return;
    }
    try {
      const ratio = Math.min(1, 360 / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = image.width * ratio;
      canvas.height = image.height * ratio;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Foto tidak dapat diproses di browser ini.");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      photo = canvas.toDataURL("image/jpeg", 0.7);
      $("#prev").src = photo;
      $("#prev").hidden = false;
    } catch (error) {
      showError("#eReport", errorText(error));
    } finally {
      finish();
    }
  };
  image.onerror = () => {
    if (version === photoVersion) showError("#eReport", "Foto tidak dapat dibaca.");
    finish();
  };
  image.src = objectUrl;
};

function resetForm() {
  photoVersion++;
  photoProcessing = false;
  const form = $("#fReport");
  form.reset();
  photo = "";
  $("#prev").hidden = true;
  form.date.value = LostFoundDomain.formatLocalDate(new Date());
  updateReportSubmitButton();
}

$("#fReport").onsubmit = async (event) => {
  event.preventDefault();
  if (photoProcessing) {
    showError("#eReport", "Tunggu sampai foto selesai diproses sebelum menyimpan laporan.");
    return;
  }
  const form = event.target;
  const value = (name) => form.elements[name].value.trim();
  const item = {
    type: form.elements.type.value,
    name: value("name"),
    category: form.elements.category.value,
    location: value("location"),
    date: form.elements.date.value,
    description: value("description"),
    contact: value("contact"),
    photo
  };
  const validationError = LostFoundDomain.validateReport(item);
  const reportErrors = {
    invalid_type: "Pilih jenis laporan yang valid.",
    name_required: "Nama barang harus diisi.",
    name_too_long: "Nama barang maksimal 80 karakter.",
    category_required: "Kategori harus diisi.",
    category_too_long: "Kategori maksimal 40 karakter.",
    location_required: "Lokasi harus diisi.",
    location_too_long: "Lokasi maksimal 100 karakter.",
    contact_required: "Kontak harus diisi.",
    contact_too_long: "Kontak maksimal 80 karakter.",
    invalid_date: "Tanggal harus diisi dengan tanggal yang valid.",
    description_too_long: "Ciri-ciri maksimal 300 karakter."
  };
  if (validationError) {
    showError("#eReport", reportErrors[validationError]);
    return;
  }
  reportSaving = true;
  updateReportSubmitButton();
  try {
    await LostFoundApi.request("/api/items", { method: "POST", body: item });
    resetForm();
    showError("#eReport", "Laporan terkirim dan menunggu verifikasi admin.");
    await refreshAll();
  } catch (error) {
    showError("#eReport", `Gagal menyimpan laporan: ${errorText(error)}`);
  } finally {
    reportSaving = false;
    updateReportSubmitButton();
  }
};

async function deleteReport(id, reportName) {
  if (!confirm(`Hapus laporan "${reportName}"?`)) return;
  try {
    await LostFoundApi.request(`/api/items/${encodeURIComponent(id)}`, { method: "DELETE" });
    await refreshAll();
  } catch (error) {
    showError("#eDashboard", `Gagal menghapus laporan: ${errorText(error)}`);
  }
}

$("#myReports").onclick = (event) => {
  const button = event.target.closest("[data-delete-report]");
  if (!button || !user) return;
  const report = ownItems.find((item) => item.id === button.dataset.deleteReport);
  if (report) deleteReport(report.id, report.name);
};

$("#list").onclick = async (event) => {
  const button = event.target.closest("[data-act]");
  if (!button) return;
  const item = items.find((entry) => entry.id === button.dataset.id);
  if (!item) return;
  if (button.dataset.act === "del") {
    if (LostFoundDomain.canDeleteReport(item, user)) await deleteReport(item.id, item.name);
    return;
  }
  if (!user) {
    location.href = "login.html";
    return;
  }
  if (!LostFoundDomain.canClaim(item, user)) {
    await refreshItems();
    return;
  }
  claimId = item.id;
  $("#hint").textContent = item.type === "lost"
    ? "Ajukan diri sebagai penemu. Admin akan meninjau klaim ini."
    : "Ajukan klaim sebagai pemilik. Admin akan meninjau klaim ini.";
  $("#fClaim").reset();
  $("#eClaim").textContent = "";
  $("#dClaim").showModal();
};

$("#cancel").onclick = () => $("#dClaim").close();
$("#fClaim").onsubmit = async (event) => {
  event.preventDefault();
  const name = event.target.elements.who.value.trim();
  const contact = event.target.elements.contact.value.trim();
  const validationError = LostFoundDomain.validateClaim({ name, contact });
  const claimErrors = {
    name_required: "Nama harus diisi.",
    name_too_long: "Nama maksimal 60 karakter.",
    contact_required: "Kontak harus diisi.",
    contact_too_long: "Kontak maksimal 80 karakter."
  };
  if (validationError) {
    showError("#eClaim", claimErrors[validationError]);
    return;
  }
  const item = items.find((entry) => entry.id === claimId);
  if (!LostFoundDomain.canClaim(item, user)) {
    showError("#eClaim", "Laporan ini sudah selesai atau bukan lagi tersedia untuk diklaim.");
    return;
  }
  $("#submitClaim").disabled = true;
  try {
    await LostFoundApi.request("/api/claims", {
      method: "POST",
      body: { item_id: claimId, name, contact }
    });
    $("#dClaim").close();
    showError("#eDashboard", "Pengajuan klaim terkirim dan menunggu keputusan admin.");
    await refreshAll();
  } catch (error) {
    showError("#eClaim", `Gagal mengirim klaim: ${errorText(error)}`);
    await refreshItems();
  } finally {
    $("#submitClaim").disabled = false;
  }
};

$("#logout").onclick = async () => {
  try {
    await LostFoundApi.request("/api/logout", { method: "POST", body: {} });
    location.reload();
  } catch (error) {
    alert(`Gagal keluar: ${errorText(error)}`);
  }
};

$("#dismissNotice").onclick = () => { $("#notice").hidden = true; };
window.addEventListener("pagehide", () => window.clearInterval(polling));
window.addEventListener("lostfound:unauthorized", () => {
  user = null;
  isAdmin = false;
  ownItems = [];
  pendingClaimIds = new Set();
  $("#account").hidden = true;
  $("#guestActions").hidden = false;
  $("#guestReport").hidden = false;
  $("#det").hidden = true;
  $("#userDashboard").hidden = true;
  $("#adminLink").hidden = true;
  syncAuth();
});
$("#det").open = window.innerWidth > 800;
$("#fReport").date.value = LostFoundDomain.formatLocalDate(new Date());
syncAuth();
