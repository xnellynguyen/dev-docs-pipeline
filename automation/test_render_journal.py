from pathlib import Path
import tempfile
import unittest
from pypdf import PdfReader
from render_journal import render


class JournalRenderTests(unittest.TestCase):
    def test_contents_bookmarks_links_tables_and_code(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            source, destination = folder / "note.md", folder / "note.pdf"
            source.write_text("""# Example learning chapter

Document date: 2026-12-10

Code version: 1.0.0

Source: [abc1234](https://github.com/xnellynguyen/example/tree/abc1234)

## Table of contents

1. [Pricing](#pricing)
2. [Limitations](#limitations)

## Pricing

Use present value; do not confuse coupon and yield.

| Metric | Value |
|---|---|
| P&L | -$40.95 |

```python
price = sum(cashflow / (1 + yield_rate) ** time)
```

## Limitations

Hypothetical inputs. No live market data.
""", encoding="utf-8")
            render(source, destination)
            pdf = PdfReader(destination)
            text = "\n".join(p.extract_text() for p in pdf.pages)
            self.assertIn("Table of contents", text)
            self.assertIn("2026-12-10", text)
            self.assertIn("P&L", text)
            self.assertNotIn("P&L;", text)
            self.assertIn("-$40.95", text)
            self.assertEqual(len(pdf.outline), 2)
            self.assertTrue(any(p.get("/Annots") for p in pdf.pages))


if __name__ == "__main__":
    unittest.main()
