"""Run: python3 -m unittest discover -s python/tests"""

import sys
import types
import unittest
from collections.abc import Iterator
from pathlib import Path
from typing import Any

try:
    import pandas  # noqa: F401
except ImportError:  # driver_tree.py imports pandas; the tree maths does not use it
    sys.modules["pandas"] = types.ModuleType("pandas")

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from driver_tree import attach_changes_and_weights, build_roic_tree  # noqa: E402


# ROIC moves from 10% to 15%: +5.0 pp, which is +50.0% in relative terms.
DATA = {
    "2024": {"revenue": 1000.0, "nopat": 100.0, "invested_capital": 1000.0},
    "2025": {"revenue": 1100.0, "nopat": 150.0, "invested_capital": 1000.0},
}


def walk(node: dict[str, Any]) -> Iterator[dict[str, Any]]:
    yield node
    for child in node.get("children", []):
        yield from walk(child)


class ChangeSemanticsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.root = build_roic_tree(DATA, ["2024", "2025"])["tree"]

    def test_the_roic_root_change_is_in_percentage_points(self) -> None:
        self.assertEqual(self.root["changes"], {"2025": 5.0})

    def test_every_node_change_matches_its_type(self) -> None:
        for node in walk(self.root):
            previous = node["values"].get("2024")
            current = node["values"].get("2025")
            if previous is None or current is None or previous == 0:
                continue
            if node["type"] == "ratio":
                expected = round(current - previous, 1)
            else:
                expected = round((current - previous) / abs(previous) * 100, 1)
            with self.subTest(node=node["id"]):
                self.assertEqual(node["changes"]["2025"], expected)

    def test_weights_still_use_the_relative_parent_change(self) -> None:
        nopat = self.root["children"][0]
        # NOPAT grew 50.0% and ROIC grew 50.0% in relative terms.
        self.assertEqual(nopat["weight"], 1.0)


def child_of(
    parent: tuple[float | None, float | None],
    child: tuple[float | None, float | None],
    child_type: str,
) -> dict[str, Any]:
    """Attach weights to a one-child tree and return the child."""
    node: dict[str, Any] = {
        "type": child_type,
        "values": {"2024": child[0], "2025": child[1]},
    }
    root: dict[str, Any] = {
        "type": "absolute",
        "values": {"2024": parent[0], "2025": parent[1]},
        "children": [node],
    }
    attach_changes_and_weights(root, ["2024", "2025"])
    return node


class WeightSemanticsTest(unittest.TestCase):
    """weight = child's relative % change / parent's relative % change."""

    def test_a_ratio_node_weight_uses_its_relative_change(self) -> None:
        # Margin 10% -> 12% is +20% relative, the same speed as NOPAT +20%.
        margin = child_of((100.0, 120.0), (10.0, 12.0), "ratio")
        self.assertEqual(margin["weight"], 1.0)
        self.assertEqual(margin["changes"], {"2025": 2.0})  # still pp

    def test_a_non_ratio_node_weight_is_unchanged(self) -> None:
        revenue = child_of((100.0, 120.0), (1000.0, 1100.0), "absolute")
        self.assertEqual(revenue["weight"], 0.5)

    def test_a_zero_or_missing_parent_change_gives_zero(self) -> None:
        for parent in ((100.0, 100.0), (None, 120.0), (0.0, 120.0)):
            with self.subTest(parent=parent):
                margin = child_of(parent, (10.0, 12.0), "ratio")
                self.assertEqual(margin["weight"], 0.0)


if __name__ == "__main__":
    unittest.main()
