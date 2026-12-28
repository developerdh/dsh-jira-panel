export interface ScrollButtonVisibilityInput {
  readonly scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
  readonly threshold?: number;
}

export interface ScrollButtonVisibility {
  readonly showTop: boolean;
  readonly showBottom: boolean;
}

export function computeScrollButtonVisibility({
  scrollTop,
  scrollHeight,
  clientHeight,
  threshold = 120,
}: ScrollButtonVisibilityInput): ScrollButtonVisibility {
  if (scrollHeight - clientHeight <= threshold) {
    return { showTop: false, showBottom: false };
  }
  return {
    showTop: scrollTop > threshold,
    showBottom: scrollHeight - scrollTop - clientHeight > threshold,
  };
}
