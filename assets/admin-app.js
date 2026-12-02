"use strict";

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));
const labels = { pending: "Menunggu", verified: "Terverifikasi", rejected: "Ditolak", approved: "Disetujui" };
const badge = (status) => `<span class="status ${escapeHtml(status)}">${labels[status] || escapeHtml(status)}</span>`;
let reports = [];
let claims = [];
let polling = null;

function setMessage(text, error) {
  $("#message").textContent = text;
  $("#message").className = error ? "message error" : "message";
  $("#message").hidden = !text;
}

function render() {
  const byId = new Map(reports.map((report) => [report.id, report]));
  $("#pendingReports").textContent = reports.filter((report) => report.review_status === "pending").length;
  $("#pendingClaims").textContent = claims.filter((claim) => claim.status === "pending").length;
  $("#verifiedReports").textContent = reports.filter((report) => report.review_status === "verified").length;
  $("#reports").innerHTML = reports.length ? reports.map((report) => `<tr>
    <td>${escapeHtml(report.name)}<br><small>${escapeHtml(report.description || "Tanpa deskripsi")}</small></td>
    <td>${report.type === "lost" ? "Hilang" : "Temuan"}<br>${escapeHtml(report.category)}</td>
    <td>${escapeHtml(report.location)}<br>${escapeHtml(report.date)}</td>
    <td>${escapeHtml(report.contact)}</td>
    <td>${badge(report.review_status)}${report.status === "done" ? `<br>${badge("approved")}` : ""}</td>
    <td>${report.review_status !== "verified" ? `<button class="approve" data-report-action="verified" data-id="${escapeHtml(report.id)}">Verifikasi</button>` : ""}
      ${report.review_status !== "rejected" ? `<button class="reject" data-report-action="rejected" data-id="${escapeHtml(report.id)}">Tolak</button>` : ""}
      <button class="delete" data-report-action="delete" data-id="${escapeHtml(report.id)}">Hapus</button></td>
    </tr>`).join("") : `<tr><td colspan="6" class="empty">Belum ada laporan.</td></tr>`;
  $("#claims").innerHTML = claims.length ? claims.map((claim) => {
    const report = byId.get(claim.item_id);
    return `<tr>
      <td>${escapeHtml(claim.item_name || report?.name || "Laporan dihapus")}<br><small>${claim.item_type === "lost" ? "Hilang" : "Temuan"}</small></td>
      <td>${escapeHtml(claim.name)}</td><td>${escapeHtml(claim.contact)}</td><td>${badge(claim.status)}</td>
      <td>${claim.status === "pending" ? `<button class="approve" data-claim-action="approved" data-id="${escapeHtml(claim.id)}">Setujui</button><button class="reject" data-claim-action="rejected" data-id="${escapeHtml(claim.id)}">Tolak</button>` : ""}</td>
    </tr>`;
  }).join("") : `<tr><td colspan="5" class="empty">Belum ada pengajuan klaim.</td></tr>`;
}

async function loadData(showLoading) {
  if (showLoading) setMessage("Memuat data admin…");
  try {
    const [reportResult, claimResult] = await Promise.all([
      LostFoundApi.request("/api/admin/items"),
      LostFoundApi.request("/api/admin/claims")
    ]);
    reports = reportResult.items;
    claims = claimResult.claims;
    render();
    setMessage("");
  } catch (error) {
    setMessage(`Gagal memuat data: ${error.message}`, true);
  }
}

$("#reports").onclick = async (event) => {
  const button = event.target.closest("[data-report-action]");
  if (!button) return;
  const action = button.dataset.reportAction;
  const report = reports.find((entry) => entry.id === button.dataset.id);
  if (!report || (action === "delete" && !confirm(`Hapus laporan "${report.name}"?`))) return;
  button.disabled = true;
  try {
    if (action === "delete") {
      await LostFoundApi.request(`/api/items/${encodeURIComponent(report.id)}`, { method: "DELETE" });
    } else {
      await LostFoundApi.request("/api/admin/review-report", {
        method: "POST",
        body: { report_id: report.id, decision: action }
      });
    }
    await loadData(false);
  } catch (error) {
    setMessage(`Gagal mengelola laporan: ${error.message}`, true);
    button.disabled = false;
  }
};

$("#claims").onclick = async (event) => {
  const button = event.target.closest("[data-claim-action]");
  if (!button) return;
  button.disabled = true;
  try {
    await LostFoundApi.request("/api/admin/review-claim", {
      method: "POST",
      body: { claim_id: button.dataset.id, decision: button.dataset.claimAction }
    });
    await loadData(false);
  } catch (error) {
    setMessage(`Gagal memproses klaim: ${error.message}`, true);
    button.disabled = false;
  }
};

$("#logout").onclick = async () => {
  try {
    await LostFoundApi.request("/api/logout", { method: "POST", body: {} });
    location.replace("index.html");
  } catch (error) {
    setMessage(`Gagal keluar: ${error.message}`, true);
  }
};

async function start() {
  try {
    const session = await LostFoundApi.getMe();
    if (!session.authenticated) {
      setMessage("Silakan masuk menggunakan akun admin.", true);
      return;
    }
    if (session.user.role !== "admin") {
      setMessage("Akses ditolak. Akun ini bukan admin.", true);
      return;
    }
    $("#email").textContent = session.user.email;
    $("#dashboard").hidden = false;
    await loadData(true);
    polling = window.setInterval(() => loadData(false), 20000);
  } catch (error) {
    setMessage(`Gagal memeriksa akses: ${error.message}`, true);
  }
}

window.addEventListener("pagehide", () => window.clearInterval(polling));
window.addEventListener("lostfound:unauthorized", () => location.replace("login.html"));
start();
