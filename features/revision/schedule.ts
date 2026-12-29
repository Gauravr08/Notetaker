import { createEmptyCard, fsrs, Rating, type Card } from "ts-fsrs";
const scheduler = fsrs({ request_retention: 0.9, enable_fuzz: false });
const ratings = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
} as const;
export type Grade = keyof typeof ratings;
export function schedule(
  previous: string | undefined,
  grade: Grade,
  now: Date,
) {
  const old: Card = previous ? JSON.parse(previous) : createEmptyCard(now);
  if (previous) {
    old.due = new Date(old.due);
    if (old.last_review) old.last_review = new Date(old.last_review);
  }
  return scheduler.next(old, now, ratings[grade]).card;
}
