import type { AgeBracket } from "./tiers";

export const POPULAR_NIGERIAN_STATES = [
  "Lagos",
  "FCT Abuja",
  "Rivers",
  "Oyo",
  "Ogun",
  "Kano",
  "Enugu",
  "Anambra",
  "Kaduna",
  "Edo",
  "Delta",
  "Akwa Ibom",
] as const;

export const NIGERIAN_STATES = [
  "Abia",
  "Adamawa",
  "Akwa Ibom",
  "Anambra",
  "Bauchi",
  "Bayelsa",
  "Benue",
  "Borno",
  "Cross River",
  "Delta",
  "Ebonyi",
  "Edo",
  "Ekiti",
  "Enugu",
  "FCT Abuja",
  "Gombe",
  "Imo",
  "Jigawa",
  "Kaduna",
  "Kano",
  "Katsina",
  "Kebbi",
  "Kogi",
  "Kwara",
  "Lagos",
  "Nasarawa",
  "Niger",
  "Ogun",
  "Ondo",
  "Osun",
  "Oyo",
  "Plateau",
  "Rivers",
  "Sokoto",
  "Taraba",
  "Yobe",
  "Zamfara",
] as const;

export const BIRTH_MONTHS = [
  { value: 1, short: "Jan", label: "January" },
  { value: 2, short: "Feb", label: "February" },
  { value: 3, short: "Mar", label: "March" },
  { value: 4, short: "Apr", label: "April" },
  { value: 5, short: "May", label: "May" },
  { value: 6, short: "Jun", label: "June" },
  { value: 7, short: "Jul", label: "July" },
  { value: 8, short: "Aug", label: "August" },
  { value: 9, short: "Sep", label: "September" },
  { value: 10, short: "Oct", label: "October" },
  { value: 11, short: "Nov", label: "November" },
  { value: 12, short: "Dec", label: "December" },
] as const;

export function getMonthShortLabel(month: number | null | undefined): string {
  return BIRTH_MONTHS.find((m) => m.value === month)?.short ?? "";
}

export const MIN_BIRTH_YEAR = 1920;
export const MIN_MEMBER_AGE_YEARS = 18;

/** Always call inside a request handler or component render — NEVER at Worker module scope! */
export function getMaxBirthYear(now: Date = new Date()): number {
  const year = now.getUTCFullYear();
  return Math.max(2000, year - MIN_MEMBER_AGE_YEARS);
}

/** Derive CAP age bracket cleanly from a member's birth year */
export function deriveAgeBracketFromBirthYear(birthYear: number, referenceYear = new Date().getFullYear()): AgeBracket {
  const age = referenceYear - birthYear;
  if (age >= 70) return "70+";
  if (age >= 60) return "60-69";
  return "51-59";
}

export function getTimeGreeting(date = new Date()): string {
  const h = date.getHours();
  if (h >= 5 && h < 12) return "Good morning";
  if (h >= 12 && h < 17) return "Good afternoon";
  return "Good evening";
}
