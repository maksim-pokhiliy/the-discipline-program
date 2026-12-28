export type RunStop = "OUTAGE" | "REFUSED" | "LIMIT" | "TIME" | null;

export type ListResult = { done: number; failed: number; stoppedBy: RunStop };
