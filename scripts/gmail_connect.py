"""Sign in to a test Gmail account and save the token.

Run with python scripts/gmail_connect.py
Requires data/gmail_credentials.json 
Opens a browser to sign in, then saves data/gmail_token.json. Files in .gitignore.
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from google_auth_oauthlib.flow import InstalledAppFlow  # noqa: E402

from backend.gmail import CLIENT_FILE, SCOPES, TOKEN_FILE, status  # noqa: E402

if __name__ == "__main__":
    if not CLIENT_FILE.exists():
        sys.exit(f"Missing {CLIENT_FILE}. Download the OAuth client JSON from Google Cloud and save it there.")
    flow = InstalledAppFlow.from_client_secrets_file(str(CLIENT_FILE), SCOPES)
    creds = flow.run_local_server(port=0)
    TOKEN_FILE.write_text(creds.to_json())
    print(f"Connected: {status()['email']}")