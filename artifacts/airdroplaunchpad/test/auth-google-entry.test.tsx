import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { Router as WouterRouter } from "wouter";
import { LocalSignInForm } from "../src/components/auth-forms";

test("the app-owned sign-in form keeps email/password and adds Google sign-in", () => {
  render(
    <WouterRouter>
      <LocalSignInForm panel="user" />
    </WouterRouter>,
  );

  expect(screen.getByTestId("button-google-signin")).toHaveTextContent("Continue with Google");
  expect(screen.getByTestId("input-signin-email")).toBeVisible();
  expect(screen.getByTestId("input-signin-password")).toBeVisible();
  expect(screen.getByTestId("button-signin-submit")).toHaveTextContent("Sign in");
});
