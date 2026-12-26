from xml.sax.saxutils import escape

def make_synopsis_pdf(report, path):
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, KeepTogether
    from reportlab.graphics.shapes import Drawing
    from reportlab.graphics.charts.barcharts import HorizontalBarChart
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    import os
    from pathlib import Path

    font_regular="Helvetica"
    font_bold="Helvetica-Bold"
    regular_path=os.getenv("SYNTRIX_FONT_PATH")
    bold_path=os.getenv("SYNTRIX_FONT_BOLD_PATH")
    if not regular_path:
        candidates=[
          "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
          "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
          r"C:\Windows\Fonts\arial.ttf"
        ]
        regular_path=next((x for x in candidates if Path(x).exists()),None)
    if regular_path and Path(regular_path).exists():
        try:
            pdfmetrics.registerFont(TTFont("SyntrixUnicode",regular_path))
            font_regular="SyntrixUnicode"
            if bold_path and Path(bold_path).exists():
                pdfmetrics.registerFont(TTFont("SyntrixUnicodeBold",bold_path))
                font_bold="SyntrixUnicodeBold"
            else:
                font_bold=font_regular
        except Exception:
            font_regular="Helvetica"
            font_bold="Helvetica-Bold"

    navy = colors.HexColor("#142B4C")
    blue = colors.HexColor("#" + report.get("template", {}).get("accent", "1E5C82"))
    pale = colors.HexColor("#EAF1F7")
    grey = colors.HexColor("#5E6B7C")
    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle(name="SynTitle", parent=styles["Title"], fontName=font_bold,
        fontSize=23, leading=28, textColor=navy, spaceAfter=8))
    styles.add(ParagraphStyle(name="SynH1", parent=styles["Heading1"], fontName="Helvetica-Bold",
        fontSize=14, leading=18, textColor=blue, spaceBefore=12, spaceAfter=7))
    styles.add(ParagraphStyle(name="SynBody", parent=styles["BodyText"], fontName=font_regular, fontSize=8.5, leading=12,
        textColor=colors.HexColor("#2B3648"), spaceAfter=4))
    styles.add(ParagraphStyle(name="SynSmall", parent=styles["BodyText"], fontName=font_regular, fontSize=7, leading=9, textColor=grey))
    styles.add(ParagraphStyle(name="SynCell", parent=styles["BodyText"], fontSize=7, leading=9))
    story = [
        Paragraph(escape(report["title"]), styles["SynTitle"]),
        Paragraph("Generated: " + escape(report["generated_at"]) + " | Sources: " + str(report["document_count"]), styles["SynSmall"]),
        Spacer(1, 6*mm), Paragraph("1. Executive overview", styles["SynH1"])
    ]
    story.extend(Paragraph("• " + escape(line), styles["SynBody"]) for line in report["executive_summary"])
    story.append(Paragraph("2. Source register", styles["SynH1"]))
    data = [[Paragraph("<b>Source</b>", styles["SynCell"]), Paragraph("<b>Category</b>", styles["SynCell"]),
             Paragraph("<b>Language hint</b>", styles["SynCell"]), Paragraph("<b>Status</b>", styles["SynCell"])]]
    data.extend([[Paragraph(escape(s["filename"]), styles["SynCell"]), Paragraph(escape(s["category"]), styles["SynCell"]),
                  Paragraph(escape(s["language_hint"]), styles["SynCell"]), Paragraph(escape(s["status"]), styles["SynCell"])]
                 for s in report["sources"]])
    table = Table(data, colWidths=[72*mm, 38*mm, 35*mm, 30*mm], repeatRows=1)
    table.setStyle(TableStyle([
        ("BACKGROUND", (0,0), (-1,0), navy), ("TEXTCOLOR", (0,0), (-1,0), colors.white),
        ("GRID", (0,0), (-1,-1), .35, colors.HexColor("#CBD5E1")), ("VALIGN", (0,0), (-1,-1), "TOP"),
        ("ROWBACKGROUNDS", (0,1), (-1,-1), [colors.white, pale]), ("LEFTPADDING", (0,0), (-1,-1), 5),
        ("RIGHTPADDING", (0,0), (-1,-1), 5), ("TOPPADDING", (0,0), (-1,-1), 5),
        ("BOTTOMPADDING", (0,0), (-1,-1), 5)
    ]))
    story.extend([table, Paragraph("3. Document category overview", styles["SynH1"])])
    if report["categories"]:
        drawing = Drawing(165*mm, max(22*mm, min(65*mm, 12*mm*len(report["categories"]))))
        chart = HorizontalBarChart()
        chart.x = 42
        chart.y = 8
        chart.height = drawing.height - 14
        chart.width = 430
        labels = list(report["categories"].keys())
        chart.data = [tuple(report["categories"][key] for key in labels)]
        chart.categoryAxis.categoryNames = labels
        chart.categoryAxis.labels.fontSize = 7
        chart.valueAxis.valueMin = 0
        chart.valueAxis.valueMax = max(report["categories"].values()) + 1
        chart.valueAxis.valueStep = 1
        chart.bars[0].fillColor = blue
        drawing.add(chart)
        story.append(drawing)
    story.append(Paragraph("4. Specialist checklist review", styles["SynH1"]))
    for specialist in report.get("specialist_analysis", {}).get("results", []):
        story.append(Paragraph(escape(specialist["specialist"]), styles["Heading3"]))
        for check in specialist["checks"]:
            story.append(Paragraph("• " + escape(check["item"]) + " — " + escape(check["status"]), styles["SynBody"]))
            for evidence in check["evidence"][:5]:
                story.append(Paragraph(escape(evidence["document"]) + " | " + escape(evidence["location"]) +
                    " | line " + str(evidence["line"]) + ": " + escape(evidence["text"]), styles["SynSmall"]))
    story.append(Paragraph("5. Template-specific analysis", styles["SynH1"]))
    for section in report.get("template_sections", []):
        story.append(Paragraph(escape(section["label"]), styles["Heading3"]))
        if section["evidence"]:
            for evidence in section["evidence"][:40]:
                story.append(Paragraph(escape(evidence["document"]) + " | " + escape(evidence["location"]) +
                    " | line " + str(evidence["line"]) + ": " + escape(evidence["text"]), styles["SynSmall"]))
        elif section["status"] == "not_found":
            story.append(Paragraph("Not found in uploaded documents.", styles["SynBody"]))
    story.append(Paragraph("6. Extracted financial figures", styles["SynH1"]))
    if report["financial_figures"]:
        data = [[Paragraph("<b>Value</b>", styles["SynCell"]), Paragraph("<b>Source</b>", styles["SynCell"]),
                 Paragraph("<b>Location</b>", styles["SynCell"])]]
        for item in report["financial_figures"]:
            for ref in item["references"]:
                data.append([Paragraph(escape(item["value"]), styles["SynCell"]),
                    Paragraph(escape(ref["document"]), styles["SynCell"]),
                    Paragraph(escape(ref["location"]) + " / line " + str(ref["line"]), styles["SynCell"])])
        table = Table(data, colWidths=[38*mm, 80*mm, 57*mm], repeatRows=1)
        table.setStyle(TableStyle([
            ("BACKGROUND", (0,0), (-1,0), navy), ("TEXTCOLOR", (0,0), (-1,0), colors.white),
            ("GRID", (0,0), (-1,-1), .35, colors.HexColor("#CBD5E1")), ("VALIGN", (0,0), (-1,-1), "TOP"),
            ("ROWBACKGROUNDS", (0,1), (-1,-1), [colors.white, pale]), ("LEFTPADDING", (0,0), (-1,-1), 5),
            ("TOPPADDING", (0,0), (-1,-1), 5), ("BOTTOMPADDING", (0,0), (-1,-1), 5)
        ]))
        story.append(table)
    else:
        story.append(Paragraph("Not found in uploaded documents.", styles["SynBody"]))
    reconciliation = report.get("financial_reconciliation", {})
    conflicts = reconciliation.get("potential_conflicts", [])
    story.append(Paragraph("7. Financial reconciliation review", styles["SynH1"]))
    story.append(Paragraph("Amount candidates: " + str(reconciliation.get("amount_candidate_count", 0)) +
        " | Potential review flags: " + str(len(conflicts)), styles["SynBody"]))
    for conflict in conflicts:
        story.append(Paragraph("<b>" + escape(conflict["label"]) + "</b> — " + escape(conflict["warning"]), styles["SynBody"]))
        for value in conflict["values"]:
            refs = "; ".join(ref["document"] + " (" + ref["location"] + ", line " + str(ref["line"]) + ")"
                for ref in value["references"])
            story.append(Paragraph(escape(value["value"]) + ": " + escape(refs), styles["SynSmall"]))
    if not conflicts:
        story.append(Paragraph("No heuristic same-label differing-value review flags were detected.", styles["SynBody"]))
    story.append(Paragraph("8. Timeline candidates", styles["SynH1"]))
    for item in report["timeline_candidates"]:
        story.append(Paragraph("<b>" + escape(item["date"]) + "</b>", styles["SynBody"]))
        for ref in item["references"]:
            story.append(Paragraph("• " + escape(ref["document"]) + " — " + escape(ref["location"]) +
                ", line " + str(ref["line"]) + ": " + escape(ref["text"]), styles["SynSmall"]))
    if not report["timeline_candidates"]:
        story.append(Paragraph("Not found in uploaded documents.", styles["SynBody"]))
    story.append(Paragraph("9. Evidence excerpts", styles["SynH1"]))
    for item in report["key_evidence"][:500]:
        story.append(KeepTogether([
            Paragraph("<b>" + escape(item["document"]) + " | " + escape(item["location"]) +
                " | line " + str(item["line"]) + "</b>", styles["SynSmall"]),
            Paragraph(escape(item["text"]), styles["SynBody"])
        ]))
    story.append(Paragraph("10. Scope and limitations", styles["SynH1"]))
    story.extend(Paragraph("• " + escape(line), styles["SynBody"]) for line in report["limitations"])
    def draw_page(canvas, doc):
        canvas.saveState()
        width, height = A4
        canvas.setStrokeColor(colors.HexColor("#CBD5E1"))
        canvas.line(18*mm, 15*mm, width-18*mm, 15*mm)
        canvas.setFont(font_regular, 7)
        canvas.setFillColor(grey)
        canvas.drawString(18*mm, 10*mm, "SYNTRIX | Evidence-linked synopsis | Verify against original sources")
        canvas.drawRightString(width-18*mm, 10*mm, "Page " + str(doc.page))
        canvas.restoreState()
    SimpleDocTemplate(str(path), pagesize=A4, rightMargin=18*mm, leftMargin=18*mm,
        topMargin=18*mm, bottomMargin=21*mm, title=report["title"], author="SYNTRIX"
    ).build(story, onFirstPage=draw_page, onLaterPages=draw_page)
