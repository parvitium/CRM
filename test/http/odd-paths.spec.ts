import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { ACCESS_EMAIL_HEADER, resetAccessTestHooks } from "../../src/auth/access";
import { CONTENT_SECURITY_POLICY } from "../../src/middleware/security";
import { EMAILS } from "../../src/ids";
import { seedSql, workerFetchWithEnv } from "../helpers";
import { TEST_ACCESS_AUD, TEST_ACCESS_TEAM } from "../auth/jwt";

const ACCESS_ENV = {
  AUTH_MODE: "access",
  CF_ACCESS_TEAM_DOMAIN: TEST_ACCESS_TEAM,
  CF_ACCESS_AUD: TEST_ACCESS_AUD,
};

/**
 * Paths that historically skipped Hono wildcard middleware (GHSA-h7mg-cq63-vhpq)
 * or that confuse routers (encoded slashes, empty segments).
 */
const ODD_ADMIN_GET_PATHS = [
  "/admin/%0A",
  "/admin/%0D",
  "/admin/%0a",
  "/admin/%0d",
  "/admin/%E2%80%A8",
  "/admin/%E2%80%A9",
  "/admin/%0A/customers",
  "/admin/%0D/customers",
  "/admin/%2F",
  "/admin/%2Fcustomers",
  "/admin//",
  "/admin//customers",
  "/api/admin/customers/%0A",
  "/api/admin/customers/%0D",
  "/api/admin/customers/%2F",
];

const ODD_PATHS = [
  ...ODD_ADMIN_GET_PATHS,
  "/admin%2Fcustomers",
  "/api/%0A",
  "/api/%0D",
  "/api/me/%0A",
  "/api/%2Fme",
  "/api//me",
];

function oddUrl(path: string): string {
  return `https://crm.test${path}`;
}

async function fetchOddPath(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }
  return workerFetchWithEnv(
    oddUrl(path),
    {
      ...init,
      headers,
      redirect: "manual",
    },
    ACCESS_ENV,
  );
}

function expectDeniedWithoutSession(res: Response, path: string): void {
  expect([401, 403], path).toContain(res.status);
  expect(res.headers.get("Set-Cookie")).toBeNull();
  expect(res.headers.get("Content-Security-Policy")).toBe(CONTENT_SECURITY_POLICY);
}

describe("odd-path middleware bypass", () => {
  beforeAll(async () => {
    await seedSql();
  });

  afterEach(() => {
    resetAccessTestHooks();
  });

  it("rejects GET odd paths without a Cloudflare Access JWT", async () => {
    for (const path of ODD_ADMIN_GET_PATHS) {
      const res = await fetchOddPath(path);
      expectDeniedWithoutSession(res, `GET ${path}`);
    }
  });

  it("rejects POST odd paths without a Cloudflare Access JWT", async () => {
    for (const path of ODD_PATHS) {
      const res = await fetchOddPath(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "bypass" }),
      });
      expectDeniedWithoutSession(res, `POST ${path}`);
    }
  });

  it("rejects a spoofed Access email header on odd paths", async () => {
    for (const path of ["/admin/%0A", "/admin/%0D", "/admin/%2F", "/admin//customers", "/api/admin/customers/%0A"]) {
      const res = await fetchOddPath(path, {
        headers: { [ACCESS_EMAIL_HEADER]: EMAILS.adam },
      });
      expectDeniedWithoutSession(res, `spoofed GET ${path}`);
    }
  });
});
