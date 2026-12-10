"""Render a code-based Markdown learning entry into a bookmarked PDF with contents."""
from pathlib import Path
import re
import sys
import textwrap
from html import escape
import reportlab
from reportlab.platypus import (BaseDocTemplate, Frame, PageTemplate, Paragraph, Spacer,
    Table, TableStyle, Preformatted)
from reportlab.platypus.tableofcontents import TableOfContents
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont


def render(source, destination):
    source, destination = Path(source), Path(destination)
    fontdir = Path(reportlab.__file__).parent / "fonts"
    for name, filename in [("Journal", "Vera.ttf"), ("Journal-Bold", "VeraBd.ttf"), ("Journal-Italic", "VeraIt.ttf")]:
        pdfmetrics.registerFont(TTFont(name, str(fontdir / filename)))
    pdfmetrics.registerFontFamily("Journal", normal="Journal", bold="Journal-Bold", italic="Journal-Italic", boldItalic="Journal-Bold")
    navy, teal = colors.HexColor("#153449"), colors.HexColor("#087d89")
    body = ParagraphStyle("body", fontName="Journal", fontSize=9.4, leading=13.3, spaceAfter=7)
    small = ParagraphStyle("small", parent=body, fontSize=8.2, leading=11)
    h1 = ParagraphStyle("h1", parent=body, fontName="Journal-Bold", fontSize=22, leading=27, textColor=navy, spaceAfter=15, keepWithNext=True)
    h2 = ParagraphStyle("h2", parent=body, fontName="Journal-Bold", fontSize=13, leading=17, textColor=teal, spaceBefore=12, spaceAfter=7, keepWithNext=True)
    h3 = ParagraphStyle("h3", parent=h2, fontSize=10.6, leading=14, spaceBefore=8)
    cell = ParagraphStyle("cell", parent=small, wordWrap="CJK")
    code = ParagraphStyle("code", fontName="Courier", fontSize=8, leading=10.8,
                          backColor=colors.HexColor("#edf5f7"), borderPadding=7, spaceAfter=9)
    toc = TableOfContents()
    toc.levelStyles = [ParagraphStyle("toc", parent=body, leftIndent=5, firstLineIndent=0,
                                      spaceBefore=3, rightIndent=20)]

    class JournalDoc(BaseDocTemplate):
        def afterFlowable(self, flowable):
            if isinstance(flowable, Paragraph) and hasattr(flowable, "chapter_key"):
                label = flowable.getPlainText()
                self.canv.bookmarkPage(flowable.chapter_key)
                self.canv.addOutlineEntry(label, flowable.chapter_key, 0)
                self.notify("TOCEntry", (0, label, self.page, flowable.chapter_key))

    def inline(text):
        text = escape(text)
        text = re.sub(r"\[([^\]]+)\]\((https?://[^ )]+)\)", r'<link href="\2" color="#087d89">\1</link>', text)
        text = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", text)
        text = re.sub(r"`([^`]+)`", r'<font name="Courier">\1</font>', text)
        return text

    text = source.read_text(encoding="utf-8")
    # Standardize typography without changing formulas or monetary values.
    text = text.translate(str.maketrans({"\u2014": " - ", "\u2013": "-", "\u2011": "-", "\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"', "\u2192": " -> ", "\u2212": "-"}))
    lines, story = text.splitlines(), []
    i, chapter = 0, 0
    while i < len(lines):
        line = lines[i].strip()
        if not line:
            i += 1
            continue
        if line.startswith("```"):
            block = []
            i += 1
            while i < len(lines) and not lines[i].startswith("```"):
                block.extend(textwrap.wrap(lines[i], width=100, replace_whitespace=False, drop_whitespace=False) or [""])
                i += 1
            story.append(Preformatted("\n".join(block), code))
        elif line.lower() == "## table of contents":
            story.extend([Paragraph("Table of contents", h2), toc, Spacer(1, 10)])
            i += 1
            while i < len(lines) and not lines[i].startswith("## "):
                i += 1
            continue
        elif line.startswith("# "):
            story.append(Paragraph(inline(line[2:]), h1))
        elif line.startswith("## "):
            chapter += 1
            heading = Paragraph(inline(line[3:]), h2)
            heading.chapter_key = f"chapter-{chapter}"
            story.append(heading)
        elif line.startswith("### "):
            story.append(Paragraph(inline(line[4:]), h3))
        elif line.startswith("|") and line.endswith("|"):
            rows = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                row = [v.strip() for v in lines[i].strip().strip("|").split("|")]
                if not all(re.fullmatch(r":?-+:?", v) for v in row):
                    rows.append(row)
                i += 1
            width = max(map(len, rows))
            for row in rows:
                row.extend([""] * (width - len(row)))
            data = [[Paragraph(inline(v), cell) for v in row] for row in rows]
            table = Table(data, colWidths=[516 / width] * width, repeatRows=1)
            table.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#dbeaf0")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f4f7f9")]),
                ("VALIGN", (0, 0), (-1, -1), "TOP"), ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5)]))
            story.extend([table, Spacer(1, 9)])
            continue
        elif re.match(r"^[-*] |^\d+\. ", line):
            story.append(Paragraph(inline(line), body))
        elif line in ("---", "***"):
            story.append(Spacer(1, 8))
        else:
            paragraph = [line]
            while i + 1 < len(lines) and lines[i + 1].strip() and not re.match(r"^(#|[-*] |\d+\. |```|\|)", lines[i + 1]):
                i += 1
                paragraph.append(lines[i].strip())
            story.append(Paragraph(inline(" ".join(paragraph)), body))
        i += 1

    def footer(c, doc):
        c.saveState()
        c.setFont("Journal", 8)
        c.setFillColor(colors.HexColor("#60717d"))
        c.drawString(48, 765, "LEARNING JOURNAL / CODE-BASED NOTES")
        c.drawString(48, 25, "See document provenance for source date, release, and exact commit")
        c.drawRightString(564, 25, str(doc.page))
        c.restoreState()

    destination.parent.mkdir(parents=True, exist_ok=True)
    doc = JournalDoc(str(destination), pagesize=(612, 792), title=next((l[2:] for l in lines if l.startswith("# ")), "Learning journal"),
                     leftMargin=48, rightMargin=48, topMargin=45, bottomMargin=45)
    doc.addPageTemplates(PageTemplate(id="journal", frames=Frame(48, 45, 516, 702, leftPadding=0,
        rightPadding=0, topPadding=0, bottomPadding=0), onPage=footer))
    doc.multiBuild(story)


if __name__ == "__main__":
    render(sys.argv[1], sys.argv[2])
