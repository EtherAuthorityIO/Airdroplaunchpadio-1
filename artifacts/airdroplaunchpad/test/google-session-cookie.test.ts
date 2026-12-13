import { afterEach, expect, test, vi } from "vitest";
import { exchangeGoogleIdentity } from "../src/lib/app-auth";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("Google exchange uses the same-origin session cookie, not a browser bearer token", async () => {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(
    JSON.stringify({
      user: {
        id: "local_test_user",
        email: "member@example.test",
        role: "user",
        status: "active",
        projectDeskAccess: false,
      },
      referralAttribution: "none",
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  ));
  vi.stubGlobal("fetch", fetchMock);

  await exchangeGoogleIdentity({ mode: "signin" });

  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, request] = fetchMock.mock.calls[0] as [RequestInfo | URL, RequestInit];
  expect(String(url)).toContain("api/auth/google/exchange");
  expect(request.credentials).toBe("include");
  expect(new Headers(request.headers).get("Authorization")).toBeNull();
});
