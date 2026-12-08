import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("notFound");
  }),
  redirect: vi.fn((href: string) => {
    throw new Error(`redirect ${href}`);
  }),
}));

import { GroupClaim } from "@/app/generated/prisma/enums";
import { revalidatePath } from "next/cache";
import { AppBreadcrumbProvider } from "@/components/AppBreadcrumbContext";
import { hasHeading, renderMarkup, textOf } from "@/lib/testing/markup";
import { testPrisma } from "../support/db";
import { createAccessScenario, grantClaims } from "../support/fixtures";
import { formData } from "../support/form-data";
import { actAs } from "../support/session";
import { deleteGroupAndLeave, updateGroup } from "@/app/actions/groups";
import GroupSettingsPage from "@/app/app/[groupSlug]/settings/page";

function openSettings(groupSlug: string) {
  return GroupSettingsPage({ params: Promise.resolve({ groupSlug }) });
}

describe("Group settings", () => {
  it.each<[string, GroupClaim[]]>([
    ["no Claim", []],
    ["every Claim", Object.values(GroupClaim)],
  ])("is not found for a Member who isn't the Creator, holding %s", async (_label, claims) => {
    const { group, member } = await createAccessScenario();
    await grantClaims(member.id, group.id, claims);
    actAs(member.id);

    await expect(openSettings(group.slug)).rejects.toThrow("notFound");
  });

  it("shows the Creator the Group's name with renaming and deleting it", async () => {
    const { group, creator } = await createAccessScenario();
    actAs(creator.id);

    const html = renderMarkup(createElement(AppBreadcrumbProvider, null, await openSettings(group.slug)));

    expect(hasHeading(html, "Gruppinställningar")).toBe(true);
    expect(textOf(html)).toContain(group.name);
    expect(textOf(html)).toContain("Byt namn");
    expect(textOf(html)).toContain("Ta bort grupp");
  });

  it("is refreshed when the Group is renamed", async () => {
    const { group, creator } = await createAccessScenario();
    actAs(creator.id);

    await updateGroup(formData({ groupSlug: group.slug, name: "Nytt namn" }));

    expect(revalidatePath).toHaveBeenCalledWith(`/app/${group.slug}/settings`);
  });

  it("sends the Creator to /app after deleting the Group, as none of its pages are left", async () => {
    const { group, creator } = await createAccessScenario();
    actAs(creator.id);

    await expect(deleteGroupAndLeave(formData({ groupSlug: group.slug }))).rejects.toThrow("redirect /app");

    expect(await testPrisma.group.findUnique({ where: { id: group.id } })).toBeNull();
  });
});
