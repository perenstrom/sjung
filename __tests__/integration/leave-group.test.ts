import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((href: string) => {
    throw new Error(`redirect ${href}`);
  }),
}));
vi.mock("next/headers", () => import("../support/cookie-jar"));

import { ACTIVE_GROUP_COOKIE_NAME } from "@/lib/active-group-cookie";
import { cookieJar } from "../support/cookie-jar";
import { testPrisma } from "../support/db";
import {
  createAccessScenario,
  createGroup,
  createPiece,
  createRole,
  giveRoles,
  grantClaims,
} from "../support/fixtures";
import { formData } from "../support/form-data";
import { actAs } from "../support/session";
import { leaveGroup } from "@/app/actions/groups";

beforeEach(() => {
  cookieJar.clear();
});

async function isMember(userId: string, groupId: string) {
  return (await testPrisma.usersToGroups.count({ where: { userId, groupId } })) > 0;
}

describe("leaveGroup", () => {
  it("ends the Member's membership with their Claims and Roles, keeping what they added", async () => {
    const { group, member } = await createAccessScenario();
    await grantClaims(member.id, group.id, ["MANAGE_CONTENT"]);
    await giveRoles(member.id, [await createRole(group, "Stämledare")]);
    const piece = await createPiece({ groupId: group.id, createdById: member.id });
    actAs(member.id);

    await expect(leaveGroup(formData({ groupSlug: group.slug }))).rejects.toThrow("redirect /app");

    expect(await isMember(member.id, group.id)).toBe(false);
    expect(await testPrisma.groupMemberClaim.count({ where: { userId: member.id } })).toBe(0);
    expect(await testPrisma.groupMemberRole.count({ where: { userId: member.id } })).toBe(0);
    expect(await testPrisma.piece.findUnique({ where: { id: piece.id } })).not.toBeNull();
  });

  it("refuses the Creator, who can only delete the Group", async () => {
    const { group, creator } = await createAccessScenario();
    actAs(creator.id);

    await expect(leaveGroup(formData({ groupSlug: group.slug }))).rejects.toThrow(
      "Gruppens administratör kan inte lämna gruppen",
    );
    expect(await isMember(creator.id, group.id)).toBe(true);
  });

  it("refuses a User who isn't a Member", async () => {
    const { group, nonMember } = await createAccessScenario();
    actAs(nonMember.id);

    await expect(leaveGroup(formData({ groupSlug: group.slug }))).rejects.toThrow(
      "Ogiltig grupp eller saknad behörighet",
    );
  });

  it("sends the User to the Home of another of their Groups, which becomes their Default group", async () => {
    const { group, member } = await createAccessScenario();
    const other = await createGroup();
    await testPrisma.usersToGroups.create({ data: { userId: member.id, groupId: other.id } });
    cookieJar.set(ACTIVE_GROUP_COOKIE_NAME, group.slug);
    actAs(member.id);

    await expect(leaveGroup(formData({ groupSlug: group.slug }))).rejects.toThrow(`redirect /app/${other.slug}`);

    expect(cookieJar.get(ACTIVE_GROUP_COOKIE_NAME)).toBe(other.slug);
  });

  it("keeps the Default group when the User leaves another Group", async () => {
    const { group, member } = await createAccessScenario();
    const [first, second] = [await createGroup({ name: "A-kören" }), await createGroup({ name: "B-kören" })];
    for (const kept of [first, second]) {
      await testPrisma.usersToGroups.create({ data: { userId: member.id, groupId: kept.id } });
    }
    cookieJar.set(ACTIVE_GROUP_COOKIE_NAME, second.slug);
    actAs(member.id);

    await expect(leaveGroup(formData({ groupSlug: group.slug }))).rejects.toThrow(`redirect /app/${second.slug}`);

    expect(cookieJar.get(ACTIVE_GROUP_COOKIE_NAME)).toBe(second.slug);
  });

  it("sends a User left with no Group to /app, with no Default group", async () => {
    const { group, member } = await createAccessScenario();
    cookieJar.set(ACTIVE_GROUP_COOKIE_NAME, group.slug);
    actAs(member.id);

    await expect(leaveGroup(formData({ groupSlug: group.slug }))).rejects.toThrow(/^redirect \/app$/);

    expect(cookieJar.has(ACTIVE_GROUP_COOKIE_NAME)).toBe(false);
  });
});
