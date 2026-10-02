import { CHAMBER_IDS, type ChamberId, type Prompt, type RubricItem, type Utterance } from "./types.ts";

export function itemHit(text: string, item: RubricItem): boolean {
  return item.pattern.test(text);
}

export function hitsFor(text: string, rubric: RubricItem[]): string[] {
  return rubric.filter((item) => itemHit(text, item)).map((item) => item.id);
}

export type PromptScore = {
  promptId: string;
  title: string;
  hit: string[];
  missed: string[];
  byChamber: Record<ChamberId, number>;
  placed: number;
};

export function scorePrompt(prompt: Prompt, utterances: Utterance[]): PromptScore {
  const mine = utterances.filter((item) => item.promptId === prompt.id);
  const text = mine.map((item) => item.text).join("\n");
  const hit = hitsFor(text, prompt.rubric);
  const missed = prompt.rubric.filter((item) => !hit.includes(item.id)).map((item) => item.label);
  const byChamber = Object.fromEntries(CHAMBER_IDS.map((id) => [id, 0])) as Record<ChamberId, number>;
  for (const utterance of mine) byChamber[utterance.chamber] += 1;
  return {
    promptId: prompt.id,
    title: prompt.title,
    hit: prompt.rubric.filter((item) => hit.includes(item.id)).map((item) => item.label),
    missed,
    byChamber,
    placed: mine.length,
  };
}

export function coverage(scores: PromptScore[]): number {
  const total = scores.reduce((sum, score) => sum + score.hit.length + score.missed.length, 0);
  if (total === 0) return 0;
  const named = scores.reduce((sum, score) => sum + score.hit.length, 0);
  return named / total;
}
