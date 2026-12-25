#!/usr/bin/env python3
"""
Shared theme (locale-aware report font resolution, sizes, colors) for the
co-newbiz document renderer (design v1.0 section 4-8; multilingual font map
design 2026-12-19-multilingual-coverage §11.4 / ADR-0236 decision 6).

Korean font handling is the known hard part per the design note — reportlab
does not ship a CJK font, so a real .ttf must be registered via pdfmetrics.
Resolution order for the default Korean chain (first hit wins):

  1. NEWBIZ_KR_FONT_DIR env var — explicit override directory
  2. python/report/fonts/ — repo-local drop-in for OFL fonts
     (Pretendard / Nanum)
  3. Windows system fonts — Malgun Gothic (ships with every Korean-capable
     Windows install; this system runs the on-prem server target)
  4. Linux nanum paths — /usr/share/fonts/truetype/nanum/

For a locale other than `ko`, `app/web-next/i18n/locales.json` is the SSOT:
its `typography.reportFont` names the family and regular/bold TTF files
(e.g. Japanese -> Noto Sans JP). Those files resolve from the report font
directories; a missing font raises a RuntimeError naming every tried path
and never silently falls back to the Korean family (Japanese must never
render as tofu). Locales that declare no `reportFont` yet keep the legacy
Korean chain so existing English output does not regress.

Registration names for reportlab are fixed (NewbizKR / NewbizKR-Bold)
independent of the resolved family, so style code never branches on which
font was found.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from pathlib import Path

# Deterministic reportlab font registration names.
KR_FONT_REGULAR = "NewbizKR"
KR_FONT_BOLD = "NewbizKR-Bold"

# Neutral navy accent for headings / table headers — color is never the only
# signal (accessibility rule from design section 4-10 applies to exports too).
ACCENT_HEX = "1F3864"
ACCENT_RGB = (0x1F / 255, 0x38 / 255, 0x64 / 255)
HEADER_FILL_HEX = "1F3864"
ROW_ALT_FILL_HEX = "F2F2F2"
GRID_HEX = "9CA3AF"

BODY_SIZE = 10.5
BODY_LEADING = 16
CELL_SIZE = 9.0
# Heading sizes for levels 1-6; deeper levels clamp to the last value.
HEADING_SIZES = [18.0, 15.0, 13.0, 11.5, 11.0, 11.0]


@dataclass(frozen=True)
class FontSpec:
    family: str        # docx font family name (e.g. "Malgun Gothic")
    regular_path: str
    bold_path: str
    source: str        # provenance, surfaced in the render summary


def _first_existing(paths: list[str]) -> str | None:
    for p in paths:
        if p and Path(p).is_file():
            return p
    return None


def _candidate_dirs() -> list[tuple[str, str]]:
    """(directory, source_label) search order."""
    dirs = []
    env_dir = os.environ.get("NEWBIZ_KR_FONT_DIR")
    if env_dir:
        dirs.append((env_dir, "env:NEWBIZ_KR_FONT_DIR"))
    repo_local = Path(__file__).parent / "fonts"
    dirs.append((str(repo_local), "repo:python/report/fonts"))
    return dirs


def _locale_registry_path() -> Path:
    return Path(__file__).resolve().parents[2] / "app" / "web-next" / "i18n" / "locales.json"


def load_locale_registry(registry_path: str | Path | None = None) -> dict:
    """Read the locale registry SSOT (app/web-next/i18n/locales.json)."""
    path = Path(registry_path) if registry_path is not None else _locale_registry_path()
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as exc:
        raise RuntimeError(
            f"Locale registry not found: {path}. It is the SSOT for report fonts "
            "(typography.reportFont)."
        ) from exc
    except (OSError, ValueError) as exc:
        raise RuntimeError(f"Locale registry could not be read: {path} ({exc})") from exc
    if not isinstance(data, dict) or not isinstance(data.get("locales"), list):
        raise RuntimeError(f"Locale registry has no 'locales' list: {path}")
    return data


def locale_report_font(locale: str, registry_path: str | Path | None = None) -> dict | None:
    """Return the registry typography.reportFont block for *locale* (or None)."""
    registry = load_locale_registry(registry_path)
    for entry in registry["locales"]:
        if isinstance(entry, dict) and entry.get("code") == locale:
            typography = entry.get("typography")
            if isinstance(typography, dict):
                report_font = typography.get("reportFont")
                if isinstance(report_font, dict):
                    return report_font
            return None
    raise RuntimeError(
        f"Locale '{locale}' is not registered in the locale registry "
        f"({registry_path or _locale_registry_path()}). Add a registry entry before "
        "rendering reports in this locale."
    )


def resolve_korean_font() -> FontSpec:
    """Find a Korean-capable TrueType font pair on this machine (legacy chain)."""
    tried: list[str] = []

    # 1-2. Drop-in directories: Pretendard first (OFL, design preference),
    #      then Nanum (OFL), then any malgun*.ttf copied in.
    for directory, source in _candidate_dirs():
        for family, regular_name, bold_name in [
            ("Pretendard", "Pretendard-Regular.ttf", "Pretendard-Bold.ttf"),
            ("NanumGothic", "NanumGothic.ttf", "NanumGothicBold.ttf"),
            ("Malgun Gothic", "malgun.ttf", "malgunbd.ttf"),
        ]:
            reg = _first_existing([str(Path(directory) / regular_name)])
            bold = _first_existing([str(Path(directory) / bold_name)])
            tried.extend([str(Path(directory) / regular_name), str(Path(directory) / bold_name)])
            if reg and bold:
                return FontSpec(family, reg, bold, source)

    # 3. Windows system fonts (Malgun Gothic).
    win_dir = os.environ.get("WINDIR", r"C:\Windows") + r"\Fonts"
    reg = _first_existing([str(Path(win_dir) / "malgun.ttf")])
    bold = _first_existing([str(Path(win_dir) / "malgunbd.ttf")])
    tried.extend([str(Path(win_dir) / "malgun.ttf"), str(Path(win_dir) / "malgunbd.ttf")])
    if reg and bold:
        return FontSpec("Malgun Gothic", reg, bold, "windows-system")

    # 4. Linux nanum.
    linux_dir = "/usr/share/fonts/truetype/nanum"
    reg = _first_existing([str(Path(linux_dir) / "NanumGothic.ttf")])
    bold = _first_existing([str(Path(linux_dir) / "NanumGothicBold.ttf")])
    tried.extend([str(Path(linux_dir) / "NanumGothic.ttf"), str(Path(linux_dir) / "NanumGothicBold.ttf")])
    if reg and bold:
        return FontSpec("NanumGothic", reg, bold, "linux-system")

    raise RuntimeError(
        "No Korean TrueType font found. Tried:\n  " + "\n  ".join(tried)
        + "\nSet NEWBIZ_KR_FONT_DIR to a directory containing a Korean .ttf pair "
        "(e.g. Pretendard-Regular.ttf + Pretendard-Bold.ttf), or drop an OFL font "
        "pair into python/report/fonts/."
    )


def resolve_report_font(locale: str = "ko", *, registry_path: str | Path | None = None) -> FontSpec:
    """Resolve the TrueType font pair for a report render locale.

    - `ko` (default) preserves the existing Korean resolution chain exactly.
    - Any locale declaring `typography.reportFont` in the locale registry
      resolves its named family + regular/bold TTF files from the report
      font directories; a missing file is a loud RuntimeError naming every
      tried path (never tofu, never a silent Korean fallback).
    - A registered locale without `reportFont` yet (currently `en`) keeps
      the legacy Korean-capable chain so existing output does not regress.
    """
    loc = (locale or "ko").strip() or "ko"
    if loc == "ko":
        return resolve_korean_font()

    report_font = locale_report_font(loc, registry_path)
    if report_font is None:
        return resolve_korean_font()

    family = report_font.get("family")
    regular_name = report_font.get("regular")
    bold_name = report_font.get("bold")
    if not all(isinstance(v, str) and v.strip() for v in (family, regular_name, bold_name)):
        raise RuntimeError(
            f"Locale '{loc}' typography.reportFont in the locale registry must declare "
            f"family, regular and bold file names (got {report_font!r})."
        )

    tried: list[str] = []
    for directory, source in _candidate_dirs():
        regular_path = str(Path(directory) / regular_name)
        bold_path = str(Path(directory) / bold_name)
        tried.extend([regular_path, bold_path])
        if Path(regular_path).is_file() and Path(bold_path).is_file():
            return FontSpec(family, regular_path, bold_path, f"registry:{loc}:{source}")

    hint = (
        f"Japanese reports never fall back to the Korean font."
        if loc == "ja"
        else "No silent fallback to another script's family is performed."
    )
    raise RuntimeError(
        f"No report font found for locale '{loc}' (family '{family}'). Tried:\n  "
        + "\n  ".join(tried)
        + f"\nPlace {regular_name} and {bold_name} into python/report/fonts/ "
        f"(license: {report_font.get('license', 'unspecified')}), or set "
        f"NEWBIZ_KR_FONT_DIR to a directory containing them. {hint}"
    )
