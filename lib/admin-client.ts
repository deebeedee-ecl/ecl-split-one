"use client";

import { ADMIN_CSRF_COOKIE, ADMIN_CSRF_HEADER } from "@/lib/admin-session-token";

function csrfToken() {
  if (typeof document === "undefined") return "";
  const item = document.cookie
    .split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith(`${ADMIN_CSRF_COOKIE}=`));
  if (!item) return "";

  try {
    return decodeURIComponent(item.slice(ADMIN_CSRF_COOKIE.length + 1));
  } catch {
    return "";
  }
}

export function adminFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);
  if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
    const token = csrfToken();
    if (token) headers.set(ADMIN_CSRF_HEADER, token);
  }

  return fetch(input, { ...init, headers, credentials: init.credentials ?? "same-origin" });
}
