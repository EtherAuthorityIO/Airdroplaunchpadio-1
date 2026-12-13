import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { ClerkGoogleOAuthProvider, GoogleOAuthButton } from "../src/components/google-oauth-button";

const mocks = vi.hoisted(() => ({
  sso: vi.fn(),
}));

vi.mock("@clerk/react", () => ({
  HandleSSOCallback: () => null,
  useClerk: () => ({ signOut: vi.fn() }),
  useSignIn: () => ({ signIn: { sso: mocks.sso } }),
}));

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
