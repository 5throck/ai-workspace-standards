#!/usr/bin/env python3
"""cagr_legs.py — trend-first CAGR leg segmentation (python mirror).

Mirrors ``app/web-next/lib/cagr-legs.ts`` exactly: the same four gates, the
same candidate-selection rule, the same returned field names. Same input must
yield the same numbers in both implementations (design
2026-12-13-cagr-leg-segmentation-design §6.2/§6.3, parity test T15).

Pure arithmetic only: no I/O, no randomness, no clock. No rounding — callers
round at their display layer (e.g. ``round(x, 1)`` in driver_tree.py).

The governing rule: a CAGR must not average across a direction change. Estimate
the overall trend first (Theil–Sen on the level series), then split at most ONE
break point, and only when

  ① both legs carry at least ``min_leg_points`` points,
  ② the two legs' own Theil–Sen slopes point in opposite directions,
  ③ the two-line OLS fit reduces the single-line SSE by >= ``min_sse_reduction``,
  ④ the second leg's level move is >= ``min_amplitude_ratio`` of the first's.

No break -> one leg, ``headline`` equals today's single CAGR. Break accepted ->
``headline`` is None and each leg's CAGR is reported with its own endpoints.
"""

from __future__ import annotations

import math
from typing import Any, Optional

# The value that decides whether a one-year dip becomes a "phase". At 3 a
# candidate needs 5 points before either leg holds 3 points, so 우리기술's
# 2021->2022 dip (2-point first leg) can never be promoted to a leg; at 2 the
# same series splits into -5.1% / +20.7% and the wobble becomes a reported
# decline (design §2.1, §3.3.2, §10 Q1). User-confirmed 3 on 2026-12-13.
DEFAULT_MIN_LEG_POINTS = 3
DEFAULT_MIN_SSE_REDUCTION = 0.60
DEFAULT_MIN_AMPLITUDE_RATIO = 0.30
DEFAULT_MAX_BREAKS = 1

_GRAIN_STEP = {"year": 1.0, "quarter": 0.25, "month": 1.0 / 12.0}


def parse_period(label: str) -> Optional[tuple[float, str]]:
    """§3.6 period value: year, year + (q-1)/4, year + (month-1)/12."""
    if len(label) == 4 and label.isdigit():
        return float(int(label)), "year"
    if len(label) == 7 and label[4] == "-" and label[5] == "Q" and label[6].isdigit():
        quarter = int(label[6])
        if 1 <= quarter <= 4:
            return float(int(label[:4])) + (quarter - 1) / 4.0, "quarter"
    if len(label) == 7 and label[4] == "-" and label[5:7].isdigit():
        month = int(label[5:7])
        if 1 <= month <= 12:
            return float(int(label[:4])) + (month - 1) / 12.0, "month"
    return None


def format_period(at: float, grain: str) -> str:
    year = math.floor(at + 1e-9)
    if grain == "year":
        return str(year)
    if grain == "quarter":
        return f"{year}-Q{round((at - year) * 4) + 1}"
    return f"{year}-{round((at - year) * 12) + 1:02d}"


def _median(values: list[float]) -> float:
    ordered = sorted(values)
    mid = len(ordered) // 2
    if len(ordered) % 2 == 1:
        return ordered[mid]
    return (ordered[mid - 1] + ordered[mid]) / 2.0


def _theil_sen_slope(values: list[float]) -> float:
    slopes = [
        (values[j] - values[i]) / (j - i)
        for i in range(len(values))
        for j in range(i + 1, len(values))
    ]
    return _median(slopes) if slopes else 0.0


def _ols_sse(values: list[float]) -> float:
    n = len(values)
    if n < 2:
        return 0.0
    x_mean = (n - 1) / 2.0
    y_mean = sum(values) / n
    sxy = sum((i - x_mean) * (values[i] - y_mean) for i in range(n))
    sxx = sum((i - x_mean) ** 2 for i in range(n))
    slope = 0.0 if sxx == 0 else sxy / sxx
    intercept = y_mean - slope * x_mean
    return sum((values[i] - (intercept + slope * i)) ** 2 for i in range(n))


def _direction(slope: float) -> str:
    return "up" if slope > 0 else "down" if slope < 0 else "flat"


def _sign(slope: float) -> int:
    return 1 if slope > 0 else -1 if slope < 0 else 0


def _gap_labels(parsed: list[dict[str, Any]], from_index: int, to_index: int, present: set[str]) -> list[str]:
    start, end = parsed[from_index], parsed[to_index]
    if start["grain"] != end["grain"]:
        return []
    step = _GRAIN_STEP[start["grain"]]
    gaps: list[str] = []
    at = start["at"] + step
    while at < end["at"] - 1e-9:
        label = format_period(at, start["grain"])
        if label not in present:
            gaps.append(label)
        at += step
    return gaps


def _build_leg(
    parsed: list[dict[str, Any]],
    from_index: int,
    to_index: int,
    slope: float,
    present: set[str],
) -> dict[str, Any]:
    start, end = parsed[from_index], parsed[to_index]
    periods = end["at"] - start["at"]
    computable = start["value"] > 0 and end["value"] > 0 and periods > 0
    cagr = (end["value"] / start["value"]) ** (1.0 / periods) - 1.0 if computable else None
    if computable:
        reason = None
    elif start["value"] <= 0 or end["value"] <= 0:
        reason = "non_positive_endpoint"
    else:
        reason = "non_positive_periods"
    return {
        "fromPeriod": start["period"],
        "toPeriod": end["period"],
        "fromValue": start["value"],
        "toValue": end["value"],
        "direction": _direction(slope),
        "points": to_index - from_index + 1,
        "periods": periods,
        "cagr": cagr,
        "reason": reason,
        "gapPeriods": _gap_labels(parsed, from_index, to_index, present),
    }


def cagr_legs(
    points: list[tuple[str, Optional[float]]],
    *,
    min_leg_points: int = DEFAULT_MIN_LEG_POINTS,
    min_sse_reduction: float = DEFAULT_MIN_SSE_REDUCTION,
    min_amplitude_ratio: float = DEFAULT_MIN_AMPLITUDE_RATIO,
    max_breaks: int = DEFAULT_MAX_BREAKS,
) -> dict[str, Any]:
    """Split a series trend-first, then compute a CAGR per leg (TS `cagrLegs` mirror).

    Parameters
    ----------
    points : list of (period label, value or None)
        Label: "YYYY" | "YYYY-Qn" | "YYYY-MM". Anything else -> ``unsupported_grain``.

    Returns
    -------
    dict
        {"status", "overallTrend", "headline", "legs", "candidates", "duplicatePeriods"}
    """
    if not isinstance(min_leg_points, int) or min_leg_points < 2:
        raise ValueError(f"cagr_legs: min_leg_points must be an integer >= 2 (got {min_leg_points})")
    # k>1 is designed (§3.3.3) but deliberately not enabled — refuse loudly.
    if max_breaks not in (0, 1):
        raise ValueError(f"cagr_legs: max_breaks > 1 is not implemented (design §3.3.3); got {max_breaks}")

    empty: dict[str, Any] = {
        "status": "insufficient_points",
        "overallTrend": None,
        "breakPeriod": None,
        "headline": None,
        "legs": [],
        "candidates": [],
        "duplicatePeriods": [],
    }

    # §3.1 normalization — drop nulls, keep the LAST value per duplicate label.
    values_by_label: dict[str, float] = {}
    duplicate_periods: list[str] = []
    for label, value in points:
        if value is None or not math.isfinite(value):
            continue
        if label in values_by_label and label not in duplicate_periods:
            duplicate_periods.append(label)
        values_by_label[label] = value

    parsed: list[dict[str, Any]] = []
    for label, value in values_by_label.items():
        parsed_at = parse_period(label)
        if parsed_at is None:
            return {**empty, "status": "unsupported_grain", "duplicatePeriods": duplicate_periods}
        parsed.append({"period": label, "value": value, "at": parsed_at[0], "grain": parsed_at[1]})
    parsed.sort(key=lambda p: (p["at"], p["period"]))

    if len(parsed) < 2:
        return {**empty, "duplicatePeriods": duplicate_periods}

    present = {p["period"] for p in parsed}
    values = [p["value"] for p in parsed]
    k = len(parsed)
    overall_slope = _theil_sen_slope(values)
    # slopePerPeriod is level units per INDEX STEP (design §3.2 fits x = 0..k-1), not per
    # calendar year: identical for a gap-free annual series, wider per step across a gap.
    overall_trend = {
        "method": "theil-sen",
        "slopePerPeriod": overall_slope,
        "direction": _direction(overall_slope),
    }

    # §3.3 — candidates need both legs >= min_leg_points points (A = 0..c, B = c..k-1).
    candidates: list[dict[str, Any]] = []
    sse_single = _ols_sse(values)
    if max_breaks >= 1:
        for c in range(min_leg_points - 1, k - min_leg_points + 1):
            leg_a = values[: c + 1]
            leg_b = values[c:]
            sse_piecewise = _ols_sse(leg_a) + _ols_sse(leg_b)
            sse_reduction = 0.0 if sse_single == 0 else (sse_single - sse_piecewise) / sse_single
            first_move = abs(values[c] - values[0])
            second_move = abs(values[c] - values[k - 1])
            if first_move == 0:
                amplitude_ratio = 0.0 if second_move == 0 else math.inf
            else:
                amplitude_ratio = second_move / first_move
            sign_a = _sign(_theil_sen_slope(leg_a))
            sign_b = _sign(_theil_sen_slope(leg_b))
            candidates.append(
                {
                    "atPeriod": parsed[c]["period"],
                    "sseReduction": sse_reduction,
                    "amplitudeRatio": amplitude_ratio,
                    "oppositeSigns": sign_a != 0 and sign_b != 0 and sign_a != sign_b,
                    "legPoints": [c + 1, k - c],
                    "accepted": False,
                    # The non-selected candidates are never gated (no fallback hunt), so
                    # "not_tested" — a fabricated "sse" would claim a gate that did not run.
                    "rejectedBy": "not_tested",  # overwritten for the selected candidate
                }
            )

    full_leg = _build_leg(parsed, 0, k - 1, overall_slope, present)
    if not candidates:
        return {
            "status": "single_trend",
            "overallTrend": overall_trend,
            "breakPeriod": None,
            "headline": full_leg["cagr"],
            "legs": [full_leg],
            "candidates": candidates,
            "duplicatePeriods": duplicate_periods,
        }

    # Only the largest-improvement candidate is tested; no fallback hunt (§3.3.1).
    selected = candidates[0]
    for candidate in candidates:
        if candidate["sseReduction"] > selected["sseReduction"]:
            selected = candidate
    selected["accepted"] = bool(
        selected["oppositeSigns"]
        and selected["sseReduction"] >= min_sse_reduction
        and selected["amplitudeRatio"] >= min_amplitude_ratio
    )
    if selected["accepted"]:
        selected["rejectedBy"] = None
    elif not selected["oppositeSigns"]:
        selected["rejectedBy"] = "sign"
    elif selected["sseReduction"] < min_sse_reduction:
        selected["rejectedBy"] = "sse"
    else:
        selected["rejectedBy"] = "amplitude"

    if not selected["accepted"]:
        return {
            "status": "single_trend",
            "overallTrend": overall_trend,
            "breakPeriod": None,
            "headline": full_leg["cagr"],
            "legs": [full_leg],
            "candidates": candidates,
            "duplicatePeriods": duplicate_periods,
        }

    break_index = candidates.index(selected) + min_leg_points - 1
    left_leg = _build_leg(parsed, 0, break_index, _theil_sen_slope(values[: break_index + 1]), present)
    right_leg = _build_leg(parsed, break_index, k - 1, _theil_sen_slope(values[break_index:]), present)
    return {
        "status": "one_break",
        # The break belongs to BOTH legs (leg 1 ends there, leg 2 starts there), so the
        # legs compose back to the whole-period change: (1+g1)^n1 * (1+g2)^n2 = v_end / v_start.
        "breakPeriod": selected["atPeriod"],
        "overallTrend": overall_trend,
        "headline": None,
        "legs": [left_leg, right_leg],
        "candidates": candidates,
        "duplicatePeriods": duplicate_periods,
    }


def main(argv: list[str]) -> int:
    """Smoke entry: read a JSON array of [period, value] pairs on stdin."""
    import json
    import sys

    raw = json.load(sys.stdin)
    print(json.dumps(cagr_legs([(str(p), v) for p, v in raw]), ensure_ascii=False))
    return 0


if __name__ == "__main__":
    import sys

    raise SystemExit(main(sys.argv[1:]))
