import { ZODIAC_BY_ID } from '../data/zodiacs';
import type { ElementId } from './types';

const SEASON_MARKERS: Array<{ month: number; day: number; zodiacId: string }> = [
  { month: 1, day: 20, zodiacId: 'aquarius' },
  { month: 2, day: 19, zodiacId: 'pisces' },
  { month: 3, day: 21, zodiacId: 'aries' },
  { month: 4, day: 20, zodiacId: 'taurus' },
  { month: 5, day: 21, zodiacId: 'gemini' },
  { month: 6, day: 21, zodiacId: 'cancer' },
  { month: 7, day: 23, zodiacId: 'leo' },
  { month: 8, day: 23, zodiacId: 'virgo' },
  { month: 9, day: 23, zodiacId: 'libra' },
  { month: 10, day: 23, zodiacId: 'scorpius' },
  { month: 11, day: 22, zodiacId: 'sagittarius' },
  { month: 12, day: 22, zodiacId: 'capricorn' },
];

export function seasonZodiacIdForDate(date: Date): string {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  let current = 'capricorn';
  for (const marker of SEASON_MARKERS) {
    if (month > marker.month || (month === marker.month && day >= marker.day)) {
      current = marker.zodiacId;
    }
  }
  // Early January still belongs to the previous marker cycle tail.
  if (month === 1 && day < 20) return 'capricorn';
  return current;
}

export function seasonElementForDate(date: Date): ElementId {
  return ZODIAC_BY_ID[seasonZodiacIdForDate(date)]?.element ?? 'fire';
}

const SYNODIC_DAYS = 29.53058867;
// Reference new moon: 2000-01-06 18:14 UTC
const NEW_MOON_REF = Date.UTC(2000, 0, 6, 18, 14);

export function moonPhaseAgeDays(date: Date): number {
  const ms = date.getTime() - NEW_MOON_REF;
  const days = ms / (24 * 60 * 60 * 1000);
  const age = days % SYNODIC_DAYS;
  return age < 0 ? age + SYNODIC_DAYS : age;
}

export function moonIllumination(date: Date): number {
  const age = moonPhaseAgeDays(date);
  return (1 - Math.cos((2 * Math.PI * age) / SYNODIC_DAYS)) / 2;
}

export function isFullMoonPhase(date: Date): boolean {
  return moonIllumination(date) >= 0.92;
}

export function moonPhaseLabel(date: Date): 'new' | 'waxing' | 'full' | 'waning' {
  const age = moonPhaseAgeDays(date);
  if (age < 1.8 || age > SYNODIC_DAYS - 1.8) return 'new';
  if (age < SYNODIC_DAYS / 2 - 1.8) return 'waxing';
  if (Math.abs(age - SYNODIC_DAYS / 2) <= 1.8) return 'full';
  return 'waning';
}
