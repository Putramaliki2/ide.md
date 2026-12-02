(function (root) {
  "use strict";

  let csrfToken = "";

  async function request(path, options) {
    const settings = options || {};
    const method = String(settings.method || "GET").toUpperCase();
    const headers = { Accept: "application/json", ...(settings.headers || {}) };
    const request = { method, credentials: "same-origin", headers };

    if (settings.body !== undefined) {
      headers["Content-Type"] = "application/json";
      request.body = JSON.stringify(settings.body);
    }
    if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
      if (!csrfToken) await getMe();
      headers["X-CSRF-Token"] = csrfToken;
    }

    const response = await fetch(path, request);
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new Error("Server returned an invalid response.");
    }
    if (typeof payload.csrf_token === "string") csrfToken = payload.csrf_token;
    if ((response.status === 401 && path !== "/api/me" && path !== "/api/login" && path !== "/api/register")
      || (response.status === 403 && path.startsWith("/api/admin/"))) {
      root.dispatchEvent(new CustomEvent("lostfound:unauthorized"));
    }
    if (!response.ok) throw new Error(payload.error || `Request failed (${response.status}).`);
    return payload;
  }

  function getMe() {
    return request("/api/me");
  }

  root.LostFoundApi = { request, getMe };
})(window);
