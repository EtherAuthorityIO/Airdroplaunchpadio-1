import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { ClerkGoogleOAuthProvider, GoogleOAuthButton, GoogleOAuthCompletePage } from "../src/components/google-oauth-button";
import { AuthApiError } from "../src/lib/app-auth";

const mocks = vi.hoisted(() => ({
  sso: vi.fn(),
  signOut: vi.fn(),
  exchangeGoogleIdentity: vi.fn(),
}));

vi.mock("@clerk/react", () => ({
  HandleSSOCallback: () => null,
  useClerk: () => ({ session: null, signOut: mocks.signOut }),
  useSignIn: () => ({ signIn: { sso: mocks.sso } }),
}));

vi.mock("@/lib/app-auth", async () => {
  const actual = await vi.importActual<typeof import("../src/lib/app-auth")>("../src/lib/app-auth");
  return {
    ...actual,
    exchangeGoogleIdentity: mocks.exchangeGoogleIdentity,
  };
});

beforeEach(() => {
  mocks.sso.mockReset();
  mocks.signOut.mockReset();
  mocks.exchangeGoogleIdentity.mockReset();
  window.sessionStorage.clear();
});

test("sign-in starts Google OAuth and returns to the app callback", async () => {
  mocks.sso.mockResolvedValue({ error: null });
  render(
    <ClerkGoogleOAuthProvider>
      <GoogleOAuthButton mode="signin" panel="admin" />
    </ClerkGoogleOAuthProvider>,
  );

  fireEvent.click(screen.getByTestId("button-google-signin"));
  await waitFor(() => expect(mocks.sso).toHaveBeenCalledWith({
    strategy: "oauth_google",
    redirectCallbackUrl: "/auth/google/callback?mode=signin&panel=admin",
    redirectUrl: "/auth/google/complete?mode=signin&panel=admin",
  }));
});

test("sign-up starts the same verified Google flow with signup context", async () => {
  mocks.sso.mockResolvedValue({ error: null });
  render(
    <ClerkGoogleOAuthProvider>
      <GoogleOAuthButton mode="signup" panel="user" />
    </ClerkGoogleOAuthProvider>,
  );

  fireEvent.click(screen.getByTestId("button-google-signup"));
  await waitFor(() => expect(mocks.sso).toHaveBeenCalledWith({
    strategy: "oauth_google",
    redirectCallbackUrl: "/auth/google/callback?mode=signup&panel=user",
    redirectUrl: "/auth/google/complete?mode=signup&panel=user",
  }));
});

test("new Google users complete registration with country and optional referral ID", async () => {
  mocks.exchangeGoogleIdentity
    .mockRejectedValueOnce(new AuthApiError(404, "GOOGLE_ACCOUNT_NOT_REGISTERED", "No account matches."))
    .mockResolvedValueOnce({
      user: { id: "local_1", email: "new@gmail.com", role: "user", status: "active", projectDeskAccess: false },
      referralAttribution: "attached",
    });
  mocks.signOut.mockResolvedValue(undefined);

  render(<GoogleOAuthCompletePage mode="signup" panel="user" />);

  await waitFor(() => expect(screen.getByTestId("form-google-complete-registration")).toBeInTheDocument());
  expect(screen.getByTestId("button-google-complete-signup")).toBeDisabled();

  fireEvent.change(screen.getByTestId("select-google-signup-country"), { target: { value: "IN" } });
  fireEvent.change(screen.getByTestId("input-google-signup-referral"), { target: { value: "SPONSOR1" } });
  expect(screen.getByTestId("button-google-complete-signup")).toBeEnabled();

  fireEvent.click(screen.getByTestId("button-google-complete-signup"));
  await waitFor(() => expect(mocks.exchangeGoogleIdentity).toHaveBeenLastCalledWith({
    mode: "signup",
    countryCode: "IN",
    referralCode: "SPONSOR1",
    referralSource: "user_edited",
  }));
  await waitFor(() => expect(mocks.signOut).toHaveBeenCalledWith({ redirectUrl: "/auth/continue?panel=user" }));
});
