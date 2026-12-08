"use server";

import { redirect } from "next/navigation";
import prisma from "@/lib/prisma";
import { requireUser } from "@/lib/auth/require-user";
import { isReservedGroupSlug, slugifyGroupName } from "@/lib/group-slug";
import { firstFreeSlug, slugsFrom } from "@/lib/slug";
import {
  changeMemberClaims,
  changeMemberRoles,
  listGroupAccess,
  removeMember,
  requireGroupAccess,
} from "@/lib/group-access";
import { getWritableGroupIdForSlug, runGroupMutation } from "@/lib/tenant-group";
import {
  clearActiveGroupSlugCookie,
  getActiveGroupSlugCookie,
  setActiveGroupSlugCookie,
} from "@/lib/active-group-cookie";
import { deleteGroupFiles } from "@/lib/pieces/file-store";
import * as coverImageStore from "@/lib/groups/cover-image-store";
import { sortGroupLinks } from "@/lib/groups/group-links";
import { homeChangedBy } from "@/lib/groups/home-changed";
import { endMembership } from "@/lib/groups/membership";
import { lockMembership } from "@/lib/groups/membership-lock";
import { groupCoverImagePath, groupPath } from "@/lib/groups/routes";
import {
  findGroupInvitations,
  inviteToGroup,
  resendInvitation,
  revokeInvitation,
  type InviteToGroupResult,
} from "@/lib/invitations/invitations";
import {
  inviteEmailSchema,
  parseGroupClaimsFromFormData,
  parseGroupDescriptionFromFormData,
  parseGroupNameFromFormData,
  parseInvitationIdFromFormData,
  parseMemberUserIdFromFormData,
  parseGroupCreationConfirmedFromFormData,
  parseGroupSlugFromFormData,
} from "@/lib/schemas/groups";
import { parseCoverImageStoragePathFromFormData, parseCoverImageUploadFromFormData } from "@/lib/schemas/cover-image";
import {
  revalidateAppAndMyGroupsRoutes,
  revalidateAppAndMyGroupsWithGroupRoute,
  revalidateGroupHomeRoute,
  revalidateGroupMembersRoutes,
} from "@/lib/revalidate/group-routes";

/** The viewer's Groups by name, with what they may do in each. */
export async function getGroups() {
  const groups = await listGroupAccess();
  return groups.map((access) => ({
    ...access.group,
    canViewMembers: access.can("viewMembers"),
    canManageGroup: access.can("manageGroup"),
    canLeave: access.can("leaveGroup"),
  }));
}

export async function setActiveGroup(groupSlug: string) {
  const slug = groupSlug.trim();
  if (!slug) {
    throw new Error("Ogiltig grupp");
  }

  await getWritableGroupIdForSlug(slug);
  await setActiveGroupSlugCookie(slug);
}

export async function createGroup(formData: FormData) {
  const user = await requireUser();
  const trimmed = parseGroupNameFromFormData(formData);
  if (!parseGroupCreationConfirmedFromFormData(formData)) {
    throw new Error("Bekräfta att du skapar en ny grupp och blir dess administratör");
  }
  const base = slugifyGroupName(trimmed);
  if (isReservedGroupSlug(base)) {
    throw new Error("Det namnet ger en förbjuden adress. Välj ett annat gruppnamn.");
  }

  const slug = await prisma.$transaction(async (tx) => {
    const clashes = await tx.group.findMany({
      where: slugsFrom(base),
      select: { slug: true },
    });
    const taken = new Set(clashes.map((group) => group.slug));
    const free = firstFreeSlug(base, (candidate) => isReservedGroupSlug(candidate) || taken.has(candidate));

    const group = await tx.group.create({
      data: {
        name: trimmed,
        slug: free,
        createdById: user.id,
        updatedById: user.id,
      },
    });
    await tx.usersToGroups.create({
      data: {
        userId: user.id,
        groupId: group.id,
      },
    });
    return free;
  });

  revalidateAppAndMyGroupsWithGroupRoute(slug);
}

export async function updateGroup(formData: FormData) {
  const groupSlug = parseGroupSlugFromFormData(formData);
  const name = parseGroupNameFromFormData(formData);

  await runGroupMutation(
    groupSlug,
    async ({ access }) =>
      access.require("manageGroup", {
        lacksManageGroup: "Du har inte behörighet att redigera den här gruppen",
      }),
    async ({ userId, groupId }) => {
      await prisma.group.update({
        where: { id: groupId },
        data: {
          name,
          updatedById: userId,
        },
      });
      revalidateAppAndMyGroupsWithGroupRoute(groupSlug);
    },
  );
}

export async function deleteGroup(formData: FormData) {
  const groupSlug = parseGroupSlugFromFormData(formData);

  await runGroupMutation(
    groupSlug,
    async ({ access }) =>
      access.require("manageGroup", {
        lacksManageGroup: "Du har inte behörighet att ta bort den här gruppen",
      }),
    async ({ groupId }) => {
      await prisma.group.delete({
        where: { id: groupId },
      });
      await deleteGroupFiles(groupId);
      revalidateAppAndMyGroupsWithGroupRoute(groupSlug);
    },
  );
}

/**
 * Gruppinställningar's delete: {@link deleteGroup}, then off to the app hub,
 * which sends the Creator on as for any User whose Default group is gone.
 */
export async function deleteGroupAndLeave(formData: FormData) {
  await deleteGroup(formData);
  redirect("/app");
}

/** A Group link as Home lists it. */
export type GroupLink = { id: string; label: string; url: string };

/**
 * Home's own content for any Member: the Group description (`null` when the
 * Group has none), where to load its Cover image from (`null` without one),
 * its Group links in the order Home lists them, and whether the viewer may
 * change them, which decides Home's Edit mode.
 */
export async function getGroupHome(groupSlug: string): Promise<{
  description: string | null;
  coverImageHref: string | null;
  links: GroupLink[];
  canChange: boolean;
}> {
  const access = await requireGroupAccess(groupSlug);
  const group = await prisma.group.findUniqueOrThrow({
    where: { id: access.group.id },
    select: {
      description: true,
      ...coverImageStore.COVER_IMAGE_SELECT,
      groupLinks: { select: { id: true, label: true, url: true } },
    },
  });
  const coverImage = coverImageStore.toStoredCoverImage(group);
  return {
    description: group.description,
    links: sortGroupLinks(group.groupLinks),
    coverImageHref: coverImage ? groupCoverImagePath(groupSlug, coverImageStore.coverImageVersion(coverImage)) : null,
    canChange: access.can("manageGroupHome"),
  };
}

/**
 * Saves the Group description from Home's Edit mode; blank text clears it.
 * The last save wins.
 */
export async function setGroupDescription(formData: FormData) {
  const groupSlug = parseGroupSlugFromFormData(formData);
  const description = parseGroupDescriptionFromFormData(formData);

  await runGroupMutation(
    groupSlug,
    async ({ access }) => access.require("manageGroupHome"),
    async ({ userId, groupId }) => {
      await prisma.group.update({
        where: { id: groupId },
        data: { description, ...homeChangedBy(userId) },
      });
      revalidateGroupHomeRoute(groupSlug);
    },
  );
}

/** A signed upload link for a new Cover image, accepting only this type and size. */
export async function createGroupCoverImageUploadUrl(formData: FormData) {
  const groupSlug = parseGroupSlugFromFormData(formData);
  const image = parseCoverImageUploadFromFormData(formData);

  return runGroupMutation(
    groupSlug,
    async ({ access }) => access.require("manageGroupHome"),
    async ({ groupId }) => coverImageStore.signCoverImageUpload(groupId, image),
  );
}

/** Makes a finished upload the Group's Cover image, adding or replacing it. The last save wins. */
export async function setGroupCoverImage(formData: FormData) {
  const groupSlug = parseGroupSlugFromFormData(formData);
  const storagePath = parseCoverImageStoragePathFromFormData(formData);

  await runGroupMutation(
    groupSlug,
    async ({ access }) => access.require("manageGroupHome"),
    async ({ userId, groupId }) => {
      await coverImageStore.setCoverImage(groupId, storagePath, userId);
      revalidateGroupHomeRoute(groupSlug);
    },
  );
}

/** _Ta bort omslagsbild_: clears the Group's Cover image. */
export async function removeGroupCoverImage(formData: FormData) {
  const groupSlug = parseGroupSlugFromFormData(formData);

  await runGroupMutation(
    groupSlug,
    async ({ access }) => access.require("manageGroupHome"),
    async ({ userId, groupId }) => {
      await coverImageStore.removeCoverImage(groupId, userId);
      revalidateGroupHomeRoute(groupSlug);
    },
  );
}

/**
 * The Group's Members with their individual Claims and their Roles, and whether
 * the viewer may remove each one or change their Claims or Roles.
 */
export async function listGroupMembers(groupSlug: string) {
  const access = await requireGroupAccess(groupSlug);
  access.require("viewMembers");

  const rows = await prisma.usersToGroups.findMany({
    where: { groupId: access.group.id },
    select: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
      claims: {
        select: { claim: true },
        orderBy: { claim: "asc" },
      },
      roles: { select: { roleId: true } },
      group: { select: { createdById: true } },
    },
    orderBy: {
      user: {
        name: "asc",
      },
    },
  });

  return rows.map((row) => ({
    ...row.user,
    // Shown as a badge on the Member; access itself is decided by `access`.
    isCreator: row.user.id === row.group.createdById,
    canRemove: access.can(removeMember(row.user.id)),
    canChangeClaims: access.can(changeMemberClaims(row.user.id)),
    canChangeRoles: access.can(changeMemberRoles(row.user.id)),
    /** Held individually; the Claims of the Member's Roles come from `listGroupRoles`. */
    claims: row.claims.map(({ claim }) => claim),
    roleIds: row.roles.map(({ roleId }) => roleId),
  }));
}

/** `useActionState` state for the members page's "Bjud in" form. */
export type InviteMemberState =
  { status: "sent"; email: string } | { status: "error"; error: string; values: { email: string } } | null;

/**
 * "Bjud in": creates an Invitation for the address, or re-sends the pending
 * one, and emails it. Nobody joins until they accept. The answer doesn't
 * reveal whether the address has a Sjung account.
 */
export async function inviteMemberToGroup(
  _prevState: InviteMemberState,
  formData: FormData,
): Promise<InviteMemberState> {
  const groupSlug = parseGroupSlugFromFormData(formData);

  return runGroupMutation(
    groupSlug,
    async ({ access }) => access.require("manageMembers"),
    async ({ userId, groupId }): Promise<InviteMemberState> => {
      const emailRaw = formData.get("email");
      const typed = typeof emailRaw === "string" ? emailRaw.trim() : "";
      const parsed = inviteEmailSchema.safeParse(typed);
      if (!parsed.success) {
        const error = parsed.error.issues[0]?.message ?? "Ange en giltig e-postadress";
        return { status: "error", error, values: { email: typed } };
      }
      const email = parsed.data;

      const result = await inviteToGroup({ groupId, email, invitedById: userId });
      // The page lists Invitations; even a failed first email leaves one there.
      revalidateGroupMembersRoutes(groupSlug);
      if (result.status === "sent") {
        return { status: "sent", email };
      }
      return { status: "error", error: inviteFailureMessage(result), values: { email } };
    },
  );
}

/** What to tell the inviter when an Invitation couldn't be sent. */
function inviteFailureMessage(result: Exclude<InviteToGroupResult, { status: "sent" }>): string {
  switch (result.status) {
    case "already-member":
      return "Användaren är redan medlem i gruppen";
    case "cooldown":
      return `Vänta ${result.retryAfterSeconds} sekunder innan du skickar inbjudan igen`;
    case "send-failed":
      return "Kunde inte skicka inbjudan, försök igen";
  }
}

/** The Group's pending and expired Invitations, for the members page. */
export async function listGroupInvitations(groupSlug: string) {
  const access = await requireGroupAccess(groupSlug);
  access.require("manageMembers");
  return findGroupInvitations(access.group.id);
}

const INVITATION_NOT_FOUND = "Inbjudan hittades inte";

/** "Ta bort" on a listed Invitation: deletes it, so its link stops working. */
export async function revokeGroupInvitation(formData: FormData) {
  const groupSlug = parseGroupSlugFromFormData(formData);
  const invitationId = parseInvitationIdFromFormData(formData);

  await runGroupMutation(
    groupSlug,
    async ({ access }) => access.require("manageMembers"),
    async ({ groupId }) => {
      if (!(await revokeInvitation(groupId, invitationId))) {
        throw new Error(INVITATION_NOT_FOUND);
      }
      revalidateGroupMembersRoutes(groupSlug);
    },
  );
}

export type ResendGroupInvitationResult = { ok: true; email: string } | { ok: false; error: string };

/** "Skicka igen" on a listed Invitation, pending or expired: the same re-send as "Bjud in". */
export async function resendGroupInvitation(formData: FormData): Promise<ResendGroupInvitationResult> {
  const groupSlug = parseGroupSlugFromFormData(formData);
  const invitationId = parseInvitationIdFromFormData(formData);

  return runGroupMutation(
    groupSlug,
    async ({ access }) => access.require("manageMembers"),
    async ({ userId, groupId }): Promise<ResendGroupInvitationResult> => {
      const result = await resendInvitation({ groupId, invitationId, invitedById: userId });
      if (result.status === "not-found") {
        return { ok: false, error: INVITATION_NOT_FOUND };
      }
      if (result.status !== "sent") {
        return { ok: false, error: inviteFailureMessage(result) };
      }

      revalidateGroupMembersRoutes(groupSlug);
      return { ok: true, email: result.email };
    },
  );
}

export async function removeMemberFromGroup(formData: FormData) {
  const groupSlug = parseGroupSlugFromFormData(formData);
  const memberUserId = parseMemberUserIdFromFormData(formData);

  await runGroupMutation(
    groupSlug,
    async ({ access }) =>
      access.require(removeMember(memberUserId), {
        targetIsSelf: "Du kan inte ta bort dig själv från gruppen",
        targetIsCreator: "Gruppens administratör kan inte tas bort från gruppen",
      }),
    async ({ groupId }) => {
      await requireGroupMembership(memberUserId, groupId);

      const memberCount = await prisma.usersToGroups.count({
        where: { groupId },
      });
      if (memberCount <= 1) {
        throw new Error("Kan inte ta bort sista medlemmen i gruppen");
      }

      await endMembership(memberUserId, groupId);

      revalidateGroupMembersRoutes(groupSlug);
    },
  );
}

/**
 * "Lämna grupp" on Mitt konto: Leaving a Group. Lands the User on the Home of
 * their Default group, or of another of their Groups if they just left it,
 * and on the app hub when they have no Group left.
 */
export async function leaveGroup(formData: FormData) {
  const groupSlug = parseGroupSlugFromFormData(formData);

  await runGroupMutation(
    groupSlug,
    async ({ access }) => access.require("leaveGroup"),
    async ({ userId, groupId }) => {
      await endMembership(userId, groupId);
      revalidateGroupMembersRoutes(groupSlug);
      revalidateAppAndMyGroupsRoutes();
    },
  );

  const remaining = await listGroupAccess();
  if (remaining.length === 0) {
    await clearActiveGroupSlugCookie();
    redirect("/app");
  }
  const defaultSlug = await getActiveGroupSlugCookie();
  const next = remaining.find(({ group }) => group.slug === defaultSlug) ?? remaining[0];
  await setActiveGroupSlugCookie(next.group.slug);
  redirect(groupPath(next.group.slug));
}

/**
 * Sets a Member's complete Claim set in one transaction; concurrent saves resolve last-write-wins.
 * The caller must hold `MANAGE_MEMBER_AUTHORIZATION`, and may not target the Creator or themselves.
 */
export async function setMemberClaims(formData: FormData) {
  const groupSlug = parseGroupSlugFromFormData(formData);
  const memberUserId = parseMemberUserIdFromFormData(formData);
  const claims = parseGroupClaimsFromFormData(formData);

  await runGroupMutation(
    groupSlug,
    // Creator status implies every Claim and is never stored as a Claim row.
    async ({ access }) =>
      access.require(changeMemberClaims(memberUserId), {
        targetIsCreator: "Gruppens administratör har alltid alla behörigheter",
        targetIsSelf: "Du kan inte ändra dina egna behörigheter",
      }),
    async ({ groupId }) => {
      await prisma.$transaction(async (tx) => {
        await lockMembership(tx, memberUserId, groupId);
        await tx.groupMemberClaim.deleteMany({
          where: { userId: memberUserId, groupId },
        });
        await tx.groupMemberClaim.createMany({
          data: claims.map((claim) => ({ userId: memberUserId, groupId, claim })),
        });
      });

      revalidateGroupMembersRoutes(groupSlug);
    },
  );
}

async function requireGroupMembership(memberUserId: string, groupId: string) {
  const membership = await prisma.usersToGroups.findUnique({
    where: {
      userId_groupId: {
        userId: memberUserId,
        groupId,
      },
    },
    select: { userId: true },
  });
  if (!membership) {
    throw new Error("Medlemmen finns inte i gruppen");
  }
}
