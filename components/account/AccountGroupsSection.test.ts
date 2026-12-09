import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";

import { AccountGroupsSection, type AccountGroup } from "./AccountGroupsSection";
import { hasLink, renderMarkup, textOf } from "@/lib/testing/markup";

// The dialogs and links post to server actions, which reach the database.
vi.mock("@/app/actions/groups", () => ({ createGroup: vi.fn(), leaveGroup: vi.fn(), setActiveGroup: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), unstable_rethrow: vi.fn() }));

const CREATOR_NOTE = "Som administratör kan du inte lämna gruppen";

function render(groups: AccountGroup[]): string {
  return renderMarkup(createElement(AccountGroupsSection, { groups }));
}

describe("AccountGroupsSection", () => {
  const html = render([
    { id: "1", name: "Kammarkören", slug: "kammarkoren", canLeave: true },
    { id: "2", name: "Egna kören", slug: "egna-koren", canLeave: false },
  ]);

  it("links each Group by name to its Home", () => {
    expect(hasLink(html, "/app/kammarkoren", "Kammarkören")).toBe(true);
    expect(hasLink(html, "/app/egna-koren", "Egna kören")).toBe(true);
  });

  it("offers leaving only the Groups the User didn't create, and points the Creator at Group settings", () => {
    const text = textOf(html);
    expect(text.split("Lämna grupp").length - 1).toBe(1);
    expect(text.split(CREATOR_NOTE).length - 1).toBe(1);
    expect(hasLink(html, "/app/egna-koren/settings", "Gruppinställningar")).toBe(true);
  });

  it("offers starting a Group, also with none", () => {
    expect(textOf(html)).toContain("Vill du starta en egen grupp?");
    expect(textOf(render([]))).toContain("Vill du starta en egen grupp?");
  });
});
