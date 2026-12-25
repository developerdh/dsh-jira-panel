export interface RequestChannel {
  begin(): { seq: number; signal: AbortSignal };
  isCurrent(seq: number): boolean;
  abort(): void;
}

/**
 * Maintains monotonic requestSeq + AbortController per channel (list / detail)
 * so rapid workspace/session switches discard stale responses deterministically.
 */
export function createRequestChannel(): RequestChannel {
  let seq = 0;
  let controller: AbortController | null = null;

  return {
    begin(): { seq: number; signal: AbortSignal } {
      if (controller) {
        controller.abort();
      }
      seq++;
      controller = new AbortController();
      return { seq, signal: controller.signal };
    },
    isCurrent(candidateSeq: number): boolean {
      return candidateSeq === seq;
    },
    abort(): void {
      seq++;
      if (controller) {
        controller.abort();
        controller = null;
      }
    },
  };
}
