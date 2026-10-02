export const CHAMBER_IDS = [
  "signal",
  "state",
  "ingress",
  "egress",
  "store",
] as const;

export type ChamberId = (typeof CHAMBER_IDS)[number];

export type Point = { x: number; y: number };

export type ChamberCopy = {
  id: ChamberId;
  key: string;
  name: string;
  place: string;
  means: string;
};

export const CHAMBERS: ChamberCopy[] = [
  {
    id: "signal",
    key: "1",
    name: "Signal",
    place: "above the shoulders",
    means: "what the caller actually sees",
  },
  {
    id: "state",
    key: "2",
    name: "State",
    place: "the chest",
    means: "the live decision",
  },
  {
    id: "ingress",
    key: "3",
    name: "Ingress",
    place: "your right hand",
    means: "what comes in",
  },
  {
    id: "egress",
    key: "4",
    name: "Egress",
    place: "your left hand",
    means: "what goes out",
  },
  {
    id: "store",
    key: "5",
    name: "Store",
    place: "the hips",
    means: "what is remembered",
  },
];

export type RubricItem = {
  id: string;
  label: string;
  pattern: RegExp;
};

export type Prompt = {
  id: string;
  kicker: string;
  title: string;
  ask: string;
  placement: string;
  rubric: RubricItem[];
};

export type Utterance = {
  id: string;
  promptId: string;
  chamber: ChamberId;
  text: string;
  at: number;
};
