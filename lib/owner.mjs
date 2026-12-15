// No production account is privileged by default.
export const ownerEmail = process.env.CLUB_OWNER_EMAIL?.trim().toLowerCase() || null;
export const localOwnerEmail = 'owner@example.test';
