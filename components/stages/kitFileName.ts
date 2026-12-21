/**
 * The part of a download's file name that names a kit, from the name a teacher gave it:
 * "Room 12 sticks" makes "room-12-sticks". Kit ids stay out of the names students see.
 */
export const kitFileSlug = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "kit";
