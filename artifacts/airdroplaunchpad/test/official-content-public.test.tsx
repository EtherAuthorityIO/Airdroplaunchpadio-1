import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { PublicOfficialAccounts } from "../src/components/official-social-accounts";
import PublicFaqSection from "../src/components/public-faq-section";

const mocks = vi.hoisted(() => ({
  accounts: vi.fn(),
  faqs: vi.fn(),
}));

vi.mock("@workspace/api-client-react", () => ({
  getGetPublicOfficialSocialAccountsQueryKey: () => ["official-social-public"],
  useGetPublicOfficialSocialAccounts: mocks.accounts,
  getListPublicFaqsQueryKey: () => ["faqs-public"],
  useListPublicFaqs: mocks.faqs,
}));

beforeEach(() => {
  mocks.accounts.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() });
  mocks.faqs.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() });
});

test("official-account trust heading remains present while public accounts load", () => {
  mocks.accounts.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch: vi.fn() });
  render(<PublicOfficialAccounts />);
  expect(screen.getByRole("heading", { name: "Only Trust Our Official Accounts" })).toBeInTheDocument();
  expect(screen.getByRole("status", { name: "Loading official accounts" })).toBeInTheDocument();
});

test("public official accounts hide inactive records and use safe external links", () => {
  mocks.accounts.mockReturnValue({
    data: { items: [
      { id: "inactive", platform: "X", accountName: "Hidden", url: "https://x.com/hidden", iconKey: "x", iconUrl: null, active: false, sortOrder: 0 },
      { id: "active", platform: "X", accountName: "Launchpad", url: "https://x.com/launchpad", iconKey: "x", iconUrl: null, active: true, sortOrder: 1 },
    ] },
    isLoading: false, isError: false, refetch: vi.fn(),
  });
  render(<PublicOfficialAccounts />);
  expect(screen.queryByText("Hidden")).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Launchpad.*opens in a new tab/i })).toHaveAttribute("rel", "noopener noreferrer");
});

test("FAQ data loads only when opened and groups active content accessibly", async () => {
  mocks.faqs.mockReturnValue({
    data: { items: [
      { id: "active", question: "How do categories work?", answer: "They organize the answers.", category: "Campaigns", active: true, sortOrder: 0 },
      { id: "inactive", question: "Not published?", answer: "Hidden.", category: "Other", active: false, sortOrder: 1 },
    ] },
    isLoading: false, isError: false, refetch: vi.fn(),
  });
  render(<PublicFaqSection />);
  expect(screen.getByRole("heading", { name: "Frequently asked questions" })).toBeInTheDocument();
  expect(mocks.faqs).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId("button-toggle-faq"));
  expect(await screen.findByText("How do categories work?")).toBeInTheDocument();
  expect(screen.getByText("Campaigns")).toBeInTheDocument();
  expect(screen.getByText("How do categories work?").closest("summary")).toBeInTheDocument();
  expect(screen.queryByText("Not published?")).not.toBeInTheDocument();
  expect(mocks.faqs).toHaveBeenCalledTimes(1);
});
