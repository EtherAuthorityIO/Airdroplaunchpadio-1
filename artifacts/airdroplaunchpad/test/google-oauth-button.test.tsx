import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { ClerkGoogleOAuthProvider, GoogleOAuthButton, GoogleOAuthCallbackPage, GoogleOAuthCompletePage } from "../src/components/google-oauth-button";
import { AuthApiError } from "../src/lib/app-auth";

const mocks = vi.hoisted(() => ({
  sso: vi.fn(),
  signOut: vi.fn(),
  exchangeGoogleIdentity: vi.fn(),
  handleNavigate: vi.fn(),
  setLocation: vi.fn(),
  clerkAuth: { isLoaded: true as boolean, isSignedIn: true as boolean },
}));

vi.mock("@clerk/react", () => ({
  HandleSSOCallback: (props: { navigateToApp: (...args: any[]) => void }) => {
    mocks.handleNavigate.mockImplementation(props.navigateToApp);
    return null;
  },
  useClerk: () => ({ session: null, signOut: mocks.signOut }),
  useAuth: () => mocks.clerkAuth,
  useSignIn: () => ({ signIn: { sso: mocks.sso } }),
}));

vi.mock("wouter", async () => {
  const actual = await vi.importActual<typeof import("wouter")>("wouter");
  return {
    ...actual,
    useLocation: () => ["/auth/google/callback", mocks.setLocation],
  };
});

vi.mock("@/lib/app-auth", async () => {
  const actual = await vi.importActual<typeof import("../src/lib/app-auth")>("../src/lib/app-auth");
  return {
    ...actual,
    exchangeGoogleIdentity: mocks.exchangeGoogleIdentity,
  };
});

beforeEach(() => {
  vi.useRealTimers();
  mocks.sso.mockReset();
  mocks.signOut.mockReset();
  mocks.exchangeGoogleIdentity.mockReset();
  mocks.handleNavigate.mockReset();
  mocks.setLocation.mockReset();
  mocks.clerkAuth = { isLoaded: true, isSignedIn: true };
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
    redirectUrl: "/auth/google/callback?mode=signin&panel=admin",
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
    redirectUrl: "/auth/google/callback?mode=signup&panel=user",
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

test("Google completion waits for Clerk to load before exchanging the identity", async () => {
  mocks.clerkAuth = { isLoaded: false, isSignedIn: false };
  const { rerender } = render(<GoogleOAuthCompletePage mode="signin" panel="project_desk" />);

  expect(mocks.exchangeGoogleIdentity).not.toHaveBeenCalled();
  mocks.clerkAuth = { isLoaded: true, isSignedIn: true };
  rerender(<GoogleOAuthCompletePage mode="signin" panel="project_desk" />);

  await waitFor(() => expect(mocks.exchangeGoogleIdentity).toHaveBeenCalledWith({ mode: "signin" }));
});

test("Google callback finalizes before navigating to the app's completion page", async () => {
  render(<ClerkGoogleOAuthProvider><GoogleOAuthCallbackPage mode="signin" panel="admin" /></ClerkGoogleOAuthProvider>);

  await act(async () => {
    mocks.handleNavigate({
      session: { currentTask: null },
      decorateUrl: (path: string) => path,
    });
  });

  expect(mocks.setLocation).toHaveBeenCalledWith("/auth/google/complete?mode=signin&panel=admin", { replace: true });
});

test.each(["user", "project_desk", "admin"] as const)(
  "a ready Clerk session resumes a stalled %s callback into app completion",
  async (panel) => {
    mocks.clerkAuth = { isLoaded: true, isSignedIn: true };
    vi.useFakeTimers();
    const { unmount } = render(
      <ClerkGoogleOAuthProvider>
        <GoogleOAuthCallbackPage mode="signin" panel={panel} />
      </ClerkGoogleOAuthProvider>,
    );

    try {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_200);
      });

      expect(mocks.setLocation).toHaveBeenCalledWith(
        `/auth/google/complete?mode=signin&panel=${panel}`,
        { replace: true },
      );
    } finally {
      unmount();
      vi.useRealTimers();
    }
  },
);

test("a callback that never finishes offers a panel-specific sign-in recovery path", async () => {
  mocks.clerkAuth = { isLoaded: false, isSignedIn: false };
  vi.useFakeTimers();
  const { unmount } = render(
    <ClerkGoogleOAuthProvider>
      <GoogleOAuthCallbackPage mode="signin" panel="project_desk" />
    </ClerkGoogleOAuthProvider>,
  );

  try {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });

    expect(screen.getByTestId("google-callback-error")).toHaveTextContent("Google sign-in did not finish");
    expect(screen.getByTestId("link-google-callback-retry")).toHaveAttribute(
      "href",
      "/sign-in?panel=project_desk",
    );
  } finally {
    unmount();
    vi.useRealTimers();
  }
});

test("a directly opened completion URL returns to the correct sign-in form", async () => {
  mocks.clerkAuth = { isLoaded: true, isSignedIn: false };
  render(<GoogleOAuthCompletePage mode="signin" panel="project_desk" />);

  await waitFor(() => expect(mocks.setLocation).toHaveBeenCalledWith("/sign-in?panel=project_desk", { replace: true }));
  expect(mocks.exchangeGoogleIdentity).not.toHaveBeenCalled();
});
