"""Fill Nexora's private Render environment file without echoing credentials."""
from getpass import getpass
from pathlib import Path
from urllib.parse import urlsplit
import os
import re
import sys
import tempfile

ENV = Path(__file__).resolve().parents[2] / ".env.render.local"


def valid_database(value):
    try:
        url = urlsplit(value)
        return (url.scheme in ("postgres", "postgresql") and url.hostname
                and url.hostname.endswith(".neon.tech") and url.password
                and url.path.strip("/") and "sslmode=require" in url.query)
    except ValueError:
        return False


def configure(path):
    data = path.read_text()
    fields = [
        ("BREVO_API_KEY", "Fresh Brevo API key", lambda s: s.startswith("xkeysib-") and len(s) > 40),
        ("DATABASE_URL", "New Neon connection string", valid_database),
        ("ADMIN_EMAIL", "First administrator email", None),
        ("MAIL_FROM", "Verified Brevo sender email", None),
    ]
    for name, label, check in fields:
        pattern = re.compile("^" + name + "=([^\\n]*)$", re.M)
        matches = pattern.findall(data)
        if len(matches) != 1:
            raise SystemExit("Expected one entry for " + name)
        current = matches[0].strip()
        if current and not current.startswith(("YOUR_", "PASTE_", "GENERATE_", "REPLACE_")):
            continue
        while True:
            value = (getpass(label + " (hidden): ") if check else input(label + ": ")).strip()
            if not value:
                print("Skipped " + name)
                break
            if (not re.search(r"""[\s#'"]""", value)
                    and (check(value) if check else re.fullmatch(r"[^@]+@[^@]+[.][^@]+", value))):
                data = pattern.sub(lambda _: name + "=" + value, data)
                break
            print("Check the format of " + name + " and try again.")
    with tempfile.NamedTemporaryFile("w", dir=path.parent, delete=False) as out:
        out.write(data)
    os.replace(out.name, path)
    print("Saved .env.render.local. Complete any skipped fields before importing into Render.")


if __name__ == "__main__":
    if not sys.stdin.isatty():
        raise SystemExit("Run this command in a local terminal.")
    try:
        configure(ENV)
    except (EOFError, KeyboardInterrupt):
        raise SystemExit("Cancelled without saving.")
