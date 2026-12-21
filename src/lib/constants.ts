export const LEAD_STATUSES = [
  "new",
  "contacted",
  "qualified",
  "lost",
] as const;

export const LEAD_BUDGETS = [
  "Below ₹1 lakh",
  "₹1L – ₹5L",
  "₹5L – ₹10L",
  "Above ₹10 lakh",
] as const;

export const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;

export const LEAD_FIELD_LIMITS = {
  NAME_MIN: 2,
  NAME_MAX: 100,
  COMPANY_MIN: 2,
  COMPANY_MAX: 100,
  PHONE_LENGTH: 10,
  MESSAGE_MIN: 10,
  MESSAGE_MAX: 2000,
} as const;
