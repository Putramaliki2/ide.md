import { randomBytes } from "node:crypto";

const baseUrl = process.env.API_BASE_URL || "http://127.0.0.1:8080";
const allowRemote = process.env.API_TEST_ALLOW_REMOTE === "1";
if (process.env.API_TEST_DATABASE !== "lost_found_test") {
  throw new Error("Set API_TEST_DATABASE=lost_found_test to confirm an isolated test database.");
}
if (!allowRemote && !["127.0.0.1", "localhost", "::1"].includes(new URL(baseUrl).hostname)) {
  throw new Error("Remote test targets require API_TEST_ALLOW_REMOTE=1.");
}
const adminEmail = process.env.API_TEST_ADMIN_EMAIL;
const adminPassword = process.env.API_TEST_ADMIN_PASSWORD;
if (!adminEmail || !adminPassword) {
  throw new Error("Set test-only API_TEST_ADMIN_EMAIL and API_TEST_ADMIN_PASSWORD.");
}

class ApiClient {
  cookie = "";
  csrf = "";

  async request(path, { method = "GET", body, csrf = true } = {}) {
    if (csrf && !["GET", "HEAD"].includes(method) && !this.csrf) await this.request("/api/me");
    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.cookie) headers.Cookie = this.cookie;
    if (csrf && !["GET", "HEAD"].includes(method)) headers["X-CSRF-Token"] = this.csrf;
    const response = await fetch(new URL(path, baseUrl), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual"
    });
    const setCookie = response.headers.get("set-cookie");
    if (setCookie) this.cookie = setCookie.split(";", 1)[0];
    const payload = await response.json();
    if (typeof payload.csrf_token === "string") this.csrf = payload.csrf_token;
    return { status: response.status, payload };
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function expectStatus(client, path, status, options) {
  const result = await client.request(path, options);
  assert(result.status === status, `${options?.method || "GET"} ${path}: expected ${status}, got ${result.status} (${result.payload.error || "ok"})`);
  return result.payload;
}

async function register(client, email, password) {
  await expectStatus(client, "/api/me", 200);
  return expectStatus(client, "/api/register", 201, {
    method: "POST",
    body: { email, password }
  });
}

async function run() {
  const nonce = randomBytes(8).toString("hex");
  const password = `LostFound-${randomBytes(20).toString("hex")}`;
  const ownerEmail = `lf-owner-${nonce}@example.test`;
  const claimantEmail = `lf-claimant-${nonce}@example.test`;
  const owner = new ApiClient();
  const claimant = new ApiClient();
  const admin = new ApiClient();
  const reportIds = [];
  let failures = 0;
  let ownerId = "";
  let claimantId = "";
  const check = (name, action) => action().then(
    () => console.log(`PASS: ${name}`),
    (error) => {
      failures++;
      console.error(`FAIL: ${name} — ${error.message}`);
      throw error;
    }
  );

  try {
    await check("Unauthenticated admin access is denied", async () => {
      await expectStatus(new ApiClient(), "/api/admin/items", 401);
    });
    await check("Mutations require a CSRF token", async () => {
      await expectStatus(new ApiClient(), "/api/items", 403, {
        method: "POST", body: {}, csrf: false
      });
    });

    await check("Registration creates a user session", async () => {
      const result = await register(owner, ownerEmail, password);
      assert(result.user.role === "user", "New account was not assigned the user role.");
      ownerId = result.user.id;
    });
    await check("Claimant registration and non-admin authorization", async () => {
      const result = await register(claimant, claimantEmail, password);
      claimantId = result.user.id;
      await expectStatus(claimant, "/api/admin/items", 403);
    });

    const date = new Date().toISOString().slice(0, 10);
    const createReport = async (client, name) => {
      const report = await expectStatus(client, "/api/items", 201, {
        method: "POST",
        body: {
          type: "found", name, category: "Elektronik", location: "Test staging",
          date, description: "API integration test", contact: "test@example.test",
          user_id: "00000000-0000-4000-8000-000000000000",
          role: "admin", status: "done", review_status: "verified"
        }
      });
      reportIds.push(report.id);
      return report.id;
    };

    const approvedReportId = await createReport(owner, `Test approve ${nonce}`);
    await check("Report listing includes own pending item but hides it publicly", async () => {
      const result = await expectStatus(owner, "/api/items", 200);
      assert(result.own_items.some((item) => item.id === approvedReportId), "Own pending item is missing.");
      assert(!result.items.some((item) => item.id === approvedReportId), "Pending item was shown publicly.");
      assert(result.own_items.find((item) => item.id === approvedReportId)?.status === "open", "Client-controlled status was accepted.");
      assert(result.own_items.find((item) => item.id === approvedReportId)?.review_status === "pending", "Client-controlled review status was accepted.");
    });
    await check("A different user cannot delete another owner's report", async () => {
      await expectStatus(claimant, `/api/items/${approvedReportId}`, 403, { method: "DELETE" });
    });
    await check("Password login and logout work", async () => {
      await expectStatus(owner, "/api/logout", 200, { method: "POST", body: {} });
      let session = await expectStatus(owner, "/api/me", 200);
      assert(!session.authenticated, "Session remained authenticated after logout.");
      await expectStatus(owner, "/api/login", 200, {
        method: "POST", body: { email: ownerEmail, password }
      });
      session = await expectStatus(owner, "/api/me", 200);
      assert(session.authenticated, "Login did not restore the session.");
    });

    await expectStatus(admin, "/api/me", 200);
    await expectStatus(admin, "/api/login", 200, {
      method: "POST",
      body: { email: adminEmail, password: adminPassword }
    });
    const adminSession = await expectStatus(admin, "/api/me", 200);
    assert(adminSession.user.role === "admin", "Configured admin test account is not an administrator.");
    await check("Client-supplied user ID and role are ignored", async () => {
      const result = await expectStatus(admin, "/api/admin/items", 200);
      const report = result.items.find((item) => item.id === approvedReportId);
      assert(report?.user_id === ownerId, "Report owner was taken from client input.");
      const ownerSession = await expectStatus(owner, "/api/me", 200);
      assert(ownerSession.user.role === "user", "Client-supplied role changed account permissions.");
    });

    await check("Admin verifies report and public listing updates", async () => {
      await expectStatus(admin, "/api/admin/review-report", 200, {
        method: "POST",
        body: { report_id: approvedReportId, decision: "verified" }
      });
      const result = await expectStatus(claimant, "/api/items", 200);
      assert(result.items.some((item) => item.id === approvedReportId), "Verified report is missing from public listing.");
    });
    let approvedClaimId = "";
    await check("Claim submission and owner visibility work", async () => {
      const claim = await expectStatus(claimant, "/api/claims", 201, {
        method: "POST",
        body: {
          item_id: approvedReportId, name: "Test claimant", contact: "claim@example.test",
          claimant_id: ownerId, status: "approved"
        }
      });
      approvedClaimId = claim.id;
      const claims = await expectStatus(owner, "/api/claims", 200);
      assert(claims.claims.some((entry) => entry.id === approvedClaimId && !entry.is_claimant), "Owner cannot see the received claim.");
      assert(claims.claims.find((entry) => entry.id === approvedClaimId).contact === "claim@example.test", "Claim contact was not returned to the owner.");
      const adminClaims = await expectStatus(admin, "/api/admin/claims", 200);
      const savedClaim = adminClaims.claims.find((entry) => entry.id === approvedClaimId);
      assert(savedClaim?.claimant_id === claimantId && savedClaim.status === "pending", "Client-controlled claimant or status was accepted.");
    });
    await check("Admin approves claim transactionally", async () => {
      await expectStatus(admin, "/api/admin/review-claim", 200, {
        method: "POST",
        body: { claim_id: approvedClaimId, decision: "approved" }
      });
      const items = await expectStatus(owner, "/api/items", 200);
      assert(items.items.find((item) => item.id === approvedReportId)?.status === "done", "Approved claim did not finish its report.");
    });

    const rejectedClaimReportId = await createReport(owner, `Test reject claim ${nonce}`);
    await expectStatus(admin, "/api/admin/review-report", 200, {
      method: "POST", body: { report_id: rejectedClaimReportId, decision: "verified" }
    });
    const rejectedClaim = await expectStatus(claimant, "/api/claims", 201, {
      method: "POST",
      body: { item_id: rejectedClaimReportId, name: "Test claimant", contact: "reject@example.test" }
    });
    await check("Admin rejects claim without completing its report", async () => {
      await expectStatus(admin, "/api/admin/review-claim", 200, {
        method: "POST",
        body: { claim_id: rejectedClaim.id, decision: "rejected" }
      });
      const result = await expectStatus(owner, "/api/items", 200);
      assert(result.items.find((item) => item.id === rejectedClaimReportId)?.status === "open", "Rejected claim changed report status.");
    });

    const rejectedReportId = await createReport(owner, `Test reject report ${nonce}`);
    await check("Admin rejects report", async () => {
      await expectStatus(admin, "/api/admin/review-report", 200, {
        method: "POST", body: { report_id: rejectedReportId, decision: "rejected" }
      });
      const result = await expectStatus(admin, "/api/admin/items", 200);
      assert(result.items.find((item) => item.id === rejectedReportId)?.review_status === "rejected", "Report rejection was not persisted.");
    });
    await check("Owner can delete own report", async () => {
      await expectStatus(owner, `/api/items/${rejectedReportId}`, 200, { method: "DELETE" });
      reportIds.splice(reportIds.indexOf(rejectedReportId), 1);
    });
  } finally {
    for (const id of reportIds) {
      try {
        await owner.request(`/api/items/${id}`, { method: "DELETE" });
      } catch {
        failures++;
        console.error(`CLEANUP FAILED: report ${id}`);
      }
    }
  }

  if (failures > 0) process.exitCode = 1;
}

await run();
