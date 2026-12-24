// Checks shared by every route that creates or edits an account.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmail(value) {
  return EMAIL.test(String(value ?? "").trim());
}

export function isBlank(value) {
  return String(value ?? "").trim() === "";
}
