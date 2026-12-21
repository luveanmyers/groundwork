"""Convert the article's simple Markdown into Wix Ricos rich content (CMS body field).

Supports: paragraphs, ## / ### headings, - bullets, | tables (first row = header),
**bold**, *italic*, [text](url) and [text](#anchor), nested inside each other.
"""
import json, re, sys

def inline(s):
    """Split a line into TEXT nodes, each carrying its decorations."""
    out, bold, ital = [], False, False
    i, buf = 0, ""
    def flush(link=None, text=None):
        nonlocal buf
        t = buf if text is None else text
        if not t:
            return
        dec = []
        if bold: dec.append({"type": "BOLD", "fontWeightValue": 700})
        if ital: dec.append({"type": "ITALIC", "italicData": True})
        if link:
            if link.startswith("#"):
                dec.append({"type": "LINK", "linkData": {"link": {"anchor": link[1:]}}})
            else:
                dec.append({"type": "LINK", "linkData": {"link": {"url": link, "target": "BLANK"}}})
        out.append({"type": "TEXT", "nodes": [], "textData": {"text": t, "decorations": dec}})
        if text is None:
            buf = ""
    while i < len(s):
        if s.startswith("**", i):
            flush(); bold = not bold; i += 2; continue
        if s[i] == "*":
            flush(); ital = not ital; i += 1; continue
        m = re.match(r"\[([^\]]+)\]\(([^)]+)\)", s[i:])
        if m:
            flush(); flush(link=m.group(2), text=m.group(1)); i += m.end(); continue
        buf += s[i]; i += 1
    flush()
    assert not bold and not ital, "unbalanced markup: " + s
    return out

def para(s):
    return {"type": "PARAGRAPH", "nodes": inline(s), "paragraphData": {}}

def convert(md):
    nodes, blocks = [], [b for b in md.strip().split("\n\n")]
    for b in blocks:
        lines = b.strip().split("\n")
        if lines[0].startswith("### "):
            nodes.append({"type": "HEADING", "nodes": inline(lines[0][4:]), "headingData": {"level": 3, "textStyle": {"textAlignment": "AUTO"}}})
        elif lines[0].startswith("## "):
            nodes.append({"type": "HEADING", "nodes": inline(lines[0][3:]), "headingData": {"level": 2, "textStyle": {"textAlignment": "AUTO"}}})
        elif lines[0].startswith("- "):
            nodes.append({"type": "BULLETED_LIST", "bulletedListData": {"indentation": 0}, "nodes": [
                {"type": "LIST_ITEM", "nodes": [para(l[2:])]} for l in lines]})
        elif lines[0].startswith("|"):
            rows = [[c.strip() for c in l.strip().strip("|").split("|")] for l in lines]
            cols = len(rows[0])
            def cell(t, head):
                style = {"verticalAlignment": "TOP"}
                p = para(("**" + t + "**") if head else t)
                return {"type": "TABLE_CELL", "tableCellData": {"cellStyle": style, "borderColors": {}}, "nodes": [p]}
            nodes.append({"type": "TABLE", "tableData": {"dimensions": {
                "colsWidthRatio": [30, 70], "colsMinWidth": [120] * cols, "rowsHeight": [47] * len(rows)},
                "rowHeader": True},
                "nodes": [{"type": "TABLE_ROW", "nodes": [cell(c, r == 0) for c in row]} for r, row in enumerate(rows)]})
        else:
            assert len(lines) == 1, "unexpected multi-line block: " + b[:60]
            nodes.append(para(lines[0]))
    return {"nodes": nodes}

if __name__ == "__main__":
    print(json.dumps(convert(open(sys.argv[1]).read()), ensure_ascii=False))
