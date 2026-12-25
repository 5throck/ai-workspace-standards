"""Run: python3 -m unittest discover -s python/tests"""

import sys
import types
import unittest
from pathlib import Path

try:
    import pandas  # noqa: F401
except ImportError:  # normalize.py imports pandas; the derived fields do not use it
    sys.modules["pandas"] = types.ModuleType("pandas")

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from normalize import compute_derived_fields  # noqa: E402


def fcf(operating_cf: float, investing_cf: float) -> float | None:
    year = {"operating_cf": operating_cf, "investing_cf": investing_cf}
    return compute_derived_fields(year, None)["free_cash_flow"]


class FreeCashFlowTest(unittest.TestCase):
    """DART cash-flow amounts are signed: an outflow is negative."""

    def test_an_investing_outflow_reduces_free_cash_flow(self) -> None:
        self.assertEqual(fcf(100.0, -30.0), 70.0)

    def test_a_net_investing_inflow_adds_to_free_cash_flow(self) -> None:
        self.assertEqual(fcf(100.0, 30.0), 130.0)


if __name__ == "__main__":
    unittest.main()
