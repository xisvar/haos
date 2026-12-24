// Travel time bands, in the order the need grid lists them. The same keys as the engine.
export const BANDS: [string, string][] = [
  ["under30", "Under 30 minutes"],
  ["30to60", "30 to 60 minutes"],
  ["60to90", "60 to 90 minutes"],
  ["90to120", "90 to 120 minutes"],
  ["over120", "Over 120 minutes"],
  ["outside", "Outside Lagos and the Ogun border towns"],
];
export const SHORT_BANDS: Record<string, string> = {
  under30: "Under 30 min", "30to60": "30 to 60 min", "60to90": "60 to 90 min", "90to120": "90 to 120 min",
  over120: "Over 120 min", outside: "Outside Lagos",
};
export const LEVELS: [string, string][] = [["lower", "Lower need"], ["some", "Some need"], ["high", "High need"]];
// The default HAOS v3 grid. Only for previews: the frozen policy decides the real numbers.
export const DEFAULT_GRID: Record<string, Record<string, number>> = {
  under30: { lower: 1, some: 1, high: 2 }, "30to60": { lower: 1, some: 2, high: 3 }, "60to90": { lower: 2, some: 2, high: 3 },
  "90to120": { lower: 2, some: 3, high: 4 }, over120: { lower: 3, some: 3, high: 4 }, outside: { lower: 3, some: 4, high: 5 },
};
