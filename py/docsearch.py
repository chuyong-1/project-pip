r"""Full-text search INSIDE the documents on your laptop (PDF, Word, PowerPoint, text files) for Pip.

    .venv\Scripts\python py\docsearch.py index            # build / update the index (only changed files are re-read)
    .venv\Scripts\python py\docsearch.py search "words"   # → JSON list of {path, name, snippet, score}

Read-only on your files. The index is a SQLite FTS5 database in data/docsearch.db (stays on this PC).
Text extraction runs in parallel worker processes; ranking uses SQLite's built-in BM25.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sqlite3
import sys
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path

HOME = Path.home()
PROJECT = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("ASSISTANT_DATA_DIR", PROJECT / "data"))
DB_PATH = DATA_DIR / "docsearch.db"

ROOTS = [HOME / "Desktop", HOME / "Documents", HOME / "Downloads", HOME / "OneDrive"]
SKIP_DIRS = {"node_modules", ".git", ".venv", "venv", "__pycache__", "appdata", ".wwebjs_auth", ".wwebjs_cache", "$recycle.bin"}
EXTENSIONS = {".pdf", ".docx", ".pptx", ".txt", ".md", ".csv"}
MAX_FILE_BYTES = 40 * 1024 * 1024  # skip anything bigger than 40 MB
MAX_CHARS = 300_000  # keep at most this much text per file
MAX_PDF_PAGES = 60


# ---- text extraction (runs in worker processes) ----

def extract(path_str: str) -> tuple[str, str | None, str | None]:
    """Returns (path, text, error)."""
    path = Path(path_str)
    ext = path.suffix.lower()
    try:
        if ext == ".pdf":
            from pypdf import PdfReader

            reader = PdfReader(path_str)
            parts = []
            for page in reader.pages[:MAX_PDF_PAGES]:
                parts.append(page.extract_text() or "")
                if sum(map(len, parts)) > MAX_CHARS:
                    break
            text = "\n".join(parts)
        elif ext == ".docx":
            import docx

            d = docx.Document(path_str)
            parts = [p.text for p in d.paragraphs]
            for table in d.tables:
                for row in table.rows:
                    parts.append(" | ".join(cell.text for cell in row.cells))
            text = "\n".join(parts)
        elif ext == ".pptx":
            from pptx import Presentation

            prs = Presentation(path_str)
            parts = []
            for slide in prs.slides:
                for shape in slide.shapes:
                    if shape.has_text_frame:
                        parts.append(shape.text_frame.text)
            text = "\n".join(parts)
        else:
            with open(path_str, "r", encoding="utf-8", errors="ignore") as f:
                text = f.read(MAX_CHARS)
        text = re.sub(r"[ \t]+", " ", text or "").strip()[:MAX_CHARS]
        return path_str, text, None
    except Exception as e:  # damaged / password-protected files are skipped, not fatal
        return path_str, None, f"{type(e).__name__}: {e}"[:200]


# ---- index ----

def connect() -> sqlite3.Connection:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(DB_PATH)
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("PRAGMA synchronous=NORMAL")
    con.execute("CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, mtime REAL, size INTEGER, ok INTEGER)")
    con.execute(
        "CREATE VIRTUAL TABLE IF NOT EXISTS docs USING fts5(path UNINDEXED, name, content, tokenize='porter unicode61 remove_diacritics 2')"
    )
    con.execute("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)")
    return con


def walk() -> dict[str, tuple[float, int]]:
    """Every candidate document under the roots → (mtime, size)."""
    found: dict[str, tuple[float, int]] = {}
    for root in ROOTS:
        if not root.exists():
            continue
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [d for d in dirnames if d.lower() not in SKIP_DIRS and not d.startswith(".")]
            if Path(dirpath).resolve() == PROJECT:  # never index Pip's own folder
                dirnames[:] = []
                continue
            for name in filenames:
                if Path(name).suffix.lower() not in EXTENSIONS or name.startswith("~$"):
                    continue
                full = os.path.join(dirpath, name)
                try:
                    st = os.stat(full)
                except OSError:
                    continue
                if st.st_size <= MAX_FILE_BYTES:
                    found[full] = (st.st_mtime, st.st_size)
    return found


def build_index(workers: int | None = None) -> dict:
    t0 = time.perf_counter()
    con = connect()
    known = {p: (m, s) for p, m, s in con.execute("SELECT path, mtime, size FROM files")}
    current = walk()
    removed = [p for p in known if p not in current]
    changed = [p for p, ms in current.items() if known.get(p) != ms]

    with con:
        for p in removed:
            con.execute("DELETE FROM files WHERE path = ?", (p,))
            con.execute("DELETE FROM docs WHERE path = ?", (p,))

    ok = failed = 0
    if changed:
        workers = workers or max(1, min(6, (os.cpu_count() or 2) - 1))
        with ProcessPoolExecutor(max_workers=workers) as pool:
            futures = [pool.submit(extract, p) for p in changed]
            batch = []
            for fut in as_completed(futures):
                path, text, err = fut.result()
                batch.append((path, text, err))
                if len(batch) >= 50:
                    ok, failed = _write(con, batch, current, ok, failed)
                    batch = []
            ok, failed = _write(con, batch, current, ok, failed)

    with con:
        con.execute("INSERT OR REPLACE INTO meta VALUES ('updated', ?)", (str(time.time()),))
    total = con.execute("SELECT COUNT(*) FROM files WHERE ok = 1").fetchone()[0]
    con.close()
    return {"indexed": total, "updated": ok, "failed": failed, "removed": len(removed), "seconds": round(time.perf_counter() - t0, 2)}


def _write(con, batch, current, ok, failed):
    with con:
        for path, text, err in batch:
            mtime, size = current[path]
            con.execute("DELETE FROM docs WHERE path = ?", (path,))
            if text:
                con.execute("INSERT INTO docs (path, name, content) VALUES (?, ?, ?)", (path, Path(path).name, text))
                ok += 1
            else:
                failed += bool(err)
            con.execute("INSERT OR REPLACE INTO files VALUES (?, ?, ?, ?)", (path, mtime, size, int(bool(text))))
    return ok, failed


# ---- search ----

def fts_query(text: str) -> str:
    """Plain words → an FTS5 query: every word must match (prefixes allowed), quoted so no special syntax leaks in."""
    words = re.findall(r"[\w]+", text.lower(), flags=re.UNICODE)
    words = [w for w in words if len(w) > 1 or w.isdigit()][:12]
    return " AND ".join(f'"{w}"*' for w in words)


def search(text: str, limit: int = 8) -> list[dict]:
    if not DB_PATH.exists():
        return []
    q = fts_query(text)
    if not q:
        return []
    con = connect()
    rows = con.execute(
        """SELECT path, name, snippet(docs, 2, '«', '»', ' … ', 14), bm25(docs, 0.0, 4.0, 1.0)
           FROM docs WHERE docs MATCH ? ORDER BY bm25(docs, 0.0, 4.0, 1.0) LIMIT ?""",
        (q, limit),
    ).fetchall()
    if not rows and " AND " in q:  # nothing has every word → best partial matches
        rows = con.execute(
            """SELECT path, name, snippet(docs, 2, '«', '»', ' … ', 14), bm25(docs, 0.0, 4.0, 1.0)
               FROM docs WHERE docs MATCH ? ORDER BY bm25(docs, 0.0, 4.0, 1.0) LIMIT ?""",
            (q.replace(" AND ", " OR "), limit),
        ).fetchall()
    con.close()
    return [{"path": p, "name": n, "snippet": re.sub(r"\s+", " ", s), "score": round(-b, 3)} for p, n, s, b in rows]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("index")
    s = sub.add_parser("search")
    s.add_argument("query")
    s.add_argument("--limit", type=int, default=8)
    sub.add_parser("status")
    t = sub.add_parser("text")  # the text of one file (e.g. a syllabus you sent Pip), read-only
    t.add_argument("path")
    args = parser.parse_args()
    if args.cmd == "index":
        out = build_index()
    elif args.cmd == "search":
        out = search(args.query, args.limit)
    elif args.cmd == "text":
        _, text, error = extract(args.path)
        out = {"text": text or "", "error": error}
    else:
        con = connect()
        updated = con.execute("SELECT value FROM meta WHERE key = 'updated'").fetchone()
        out = {"indexed": con.execute("SELECT COUNT(*) FROM files WHERE ok = 1").fetchone()[0], "updated": float(updated[0]) if updated else None}
        con.close()
    sys.stdout.buffer.write(json.dumps(out, ensure_ascii=False).encode("utf-8"))  # UTF-8 regardless of the Windows console code page


if __name__ == "__main__":
    main()
