"""Run: python3 -m unittest discover -s python/tests"""

import sys
import types
import unittest
from pathlib import Path

try:
    import pandas  # noqa: F401
except ImportError:  # kpi.py imports pandas; the growth maths does not use it
    sys.modules["pandas"] = types.ModuleType("pandas")

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from kpi import calc_growth  # noqa: E402


def cagr(revenues: dict[str, float]) -> float | None:
    years = sorted(revenues)
    data = {year: {"revenue": value} for year, value in revenues.items()}
    last = years[-1]
    return calc_growth(data[last], years, data, last)["revenue_3yr_cagr"]["value"]


class RevenueCagrTest(unittest.TestCase):
    def test_consecutive_years_use_a_two_year_span(self) -> None:
        self.assertEqual(cagr({"2023": 100.0, "2024": 110.0, "2025": 121.0}), 10.0)

    def test_a_gap_year_widens_the_span(self) -> None:
        self.assertEqual(cagr({"2022": 100.0, "2024": 120.0, "2025": 133.1}), 10.0)

    def test_two_years_give_no_value(self) -> None:
        self.assertIsNone(cagr({"2024": 100.0, "2025": 110.0}))


if __name__ == "__main__":
    unittest.main()
