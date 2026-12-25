"""Shape similarity of two monthly pageview series. Mirrors packages/core/src/score.ts."""

import math
from collections.abc import Sequence

# Months of overlap needed for full weight. Shorter overlaps are scaled down.
FULL_OVERLAP = 24

Series = Sequence[int | float | None]


def score(a: Series, b: Series) -> int:
    """0-100: Pearson correlation of log1p views over months where both have data, clipped at 0,
    weighted by min(1, k / 24) for k shared months. Fewer than 3 shared months, or a constant
    series, scores 0. Same operations in the same order as the TypeScript version."""
    n = min(len(a), len(b))

    # Pass 1: count shared months, sum the logs, detect constant series.
    k = 0
    sx = sy = 0.0
    x0 = y0 = 0.0
    x_varies = y_varies = False
    for i in range(n):
        x, y = a[i], b[i]
        if x is None or y is None:
            continue
        lx, ly = math.log1p(x), math.log1p(y)
        if k == 0:
            x0, y0 = lx, ly
        else:
            x_varies = x_varies or lx != x0
            y_varies = y_varies or ly != y0
        sx += lx
        sy += ly
        k += 1
    if k < 3 or not (x_varies and y_varies):
        return 0

    # Pass 2: Pearson from deviations around the mean.
    mx, my = sx / k, sy / k
    sxx = syy = sxy = 0.0
    for i in range(n):
        x, y = a[i], b[i]
        if x is None or y is None:
            continue
        dx = math.log1p(x) - mx
        dy = math.log1p(y) - my
        sxx += dx * dx
        syy += dy * dy
        sxy += dx * dy
    r = min(1.0, max(0.0, sxy / math.sqrt(sxx * syy)))
    w = min(1.0, k / FULL_OVERLAP)
    # floor(x + 0.5), not round(): Python rounds halves to even, JavaScript rounds them up.
    return math.floor(r * w * 100 + 0.5)
