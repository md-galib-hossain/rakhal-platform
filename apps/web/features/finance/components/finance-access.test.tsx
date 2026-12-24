import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { navItems } from "@/components/layout/nav-items";
import { ChangePill } from "./finance-highlights";
import { FinanceAccess } from "./finance-access";

const session = vi.hoisted(() => ({ data: undefined as { permissions: string[] } | undefined, isLoading: false }));
vi.mock("@/lib/auth/use-session", () => ({ useSession: () => session }));
vi.mock("next-intl", () => ({ useLocale: () => "en", useTranslations: () => (key: string) => key }));

const page = () =>
  render(
    <FinanceAccess>
      <p>money</p>
    </FinanceAccess>,
  );

beforeEach(() => {
  session.data = undefined;
  session.isLoading = false;
});

describe("finance.read gating", () => {
  it("hides the nav entry behind finance.read", () => {
    expect(navItems.find((item) => item.href === "/finance")?.permission).toBe("finance.read");
  });

  it("shows the page only with the permission", () => {
    session.data = { permissions: ["finance.read"] };
    page();
    expect(screen.getByText("money")).toBeInTheDocument();
  });

  it("says so without it", () => {
    session.data = { permissions: ["cattle.read"] };
    page();
    expect(screen.queryByText("money")).not.toBeInTheDocument();
    expect(screen.getByText("title")).toBeInTheDocument();
  });

  it("shows neither while the session loads", () => {
    session.isLoading = true;
    page();
    expect(screen.queryByText("money")).not.toBeInTheDocument();
    expect(screen.queryByText("title")).not.toBeInTheDocument();
  });
});

describe("change colour", () => {
  it("is not green when expenses go up", () => {
    const { container } = render(<ChangePill changePct={12} higherIsBad />);
    expect(container.firstChild).toHaveClass("text-destructive");
  });

  it("stays green when revenue goes up", () => {
    const { container } = render(<ChangePill changePct={12} />);
    expect(container.firstChild).toHaveClass("text-success");
  });
});
