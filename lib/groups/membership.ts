import prisma from "@/lib/prisma";

/**
 * Ends one User's membership of one Group, both when a Member holding
 * `MANAGE_MEMBERS` removes them and when they leave on their own. Their Claims
 * and Roles go with the membership row; the Group content they added stays.
 */
export async function endMembership(userId: string, groupId: string): Promise<void> {
  await prisma.usersToGroups.delete({
    where: { userId_groupId: { userId, groupId } },
  });
}
