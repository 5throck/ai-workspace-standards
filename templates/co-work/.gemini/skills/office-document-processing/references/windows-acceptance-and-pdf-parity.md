# Windows acceptance and PDF parity

Scope: the last mile after the adapter has produced a DOCX/XLSX — exporting it
to PDF on a Windows host that has desktop Office, and proving the PDF carries
what the DOCX says. This is acceptance evidence, not a pipeline stage: the
adapter's OfficeCLI path stays the reproducible producer, and opening the file
in real Word/Excel stays the acceptance act itself (SKILL §4).

## 1. Word COM export (Windows only)

PowerShell, read-only open, fixed format id 17 = PDF:

```powershell
$w = New-Object -ComObject Word.Application
$w.Visible = $false
$doc = $w.Documents.Open($docxPath, $false, $true)   # ConfirmConversions, ReadOnly
$doc.SaveAs([ref]$pdfPath, [ref]17)
$pages = $doc.ComputeStatistics(2)                    # 2 = wdStatisticPages
$doc.Close($false)
$w.Quit()
```

Operational notes, all observed rather than assumed:

- `Open` can return `False` while another Word instance is mid-teardown. Wait
  and retry once before concluding the file is corrupt.
- Wrap the whole block in a timeout and always reach `Quit()`; a hung instance
  otherwise stalls a batch silently and holds the file lock.
- `ComputeStatistics(2)` is the cheap page-count oracle — capture it, because
  page count drift is the first sign that a layout change broke pagination.
- Excel has the same shape: `Workbook.ExportAsFixedFormat(0, $pdfPath)`.

This is a Windows local step only. It is not wrapped by the adapter, and it is
never the reproducible renderer — a PDF produced here is evidence of what the
receiving party will see, not of what the pipeline will always produce.

## 2. PDF parity check

A PDF that is one edit behind its DOCX is the classic silent delivery defect:
the source was fixed, the export was not re-run, and the reviewer reads the old
sentence. The check is cheap and should run on every delivery pair.

For each edit made after the last export, assert:

- the new string IS in the PDF text;
- the old string is NOT in the PDF text (catches a stale build);
- page count matches the DOCX's `ComputeStatistics(2)`.

Portable shape, no Python dependency:

```bash
pdftotext -layout out.pdf - | tr -d '\r' > out.txt
grep -Fq "수정 후 문구" out.txt && ! grep -Fq "수정 전 문구" out.txt
```

Two practical notes:

- Line wrapping differs between DOCX and PDF. Normalize whitespace before
  matching (`tr '\n' ' '` / collapse runs of spaces), and prefer short,
  distinctive fragments over whole sentences.
- Match on content that survives justification and hyphenation. A phrase that
  straddles a line break will not appear verbatim in the extracted text.

## 3. What the check proves, and what it does not

It proves the two artifacts agree on the strings you checked, and that the
export is not stale. It does not prove layout: pagination, table splits, image
placement and font substitution still need the human open. Treat a green parity
check as a precondition for acceptance, never as the acceptance itself.
