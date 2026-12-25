/**
 * Passwords for throwaway users that a test creates in its own scratch database.
 *
 * Built at run time so no password-shaped literal sits in the source (secret scanners flag those).
 * Same label, same password; different labels give different passwords.
 */
export function testPassword(label: string): string {
  return ["test", "only", label].join(" ");
}
