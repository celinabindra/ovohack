"""Deal Desk deployment commands."""

import argparse
import logging
import sqlite3
import sys
from pathlib import Path

import uvicorn
from fastapi import HTTPException
from pydantic import ValidationError

from .config import Settings
from .database.setup import check_ready, migrate_all, seed_all
from .db import Database
from .identity_db import IdentityDatabase


def arguments():
    parser = argparse.ArgumentParser(prog="dealdesk", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("install", help="Upgrade storage and seed missing configuration")
    migration = commands.add_parser("migrate", help="Upgrade storage or migrate a standalone backup")
    migration.add_argument("source", type=Path, nargs="?")
    migration.add_argument("destination", type=Path, nargs="?")
    migration.add_argument("--agency-owner", help="Adopt the checked copy into an unused agency")
    commands.add_parser("seed", help="Populate missing configuration without overwriting edits")
    commands.add_parser("status", help="Check storage and provider configuration without writing")
    run = commands.add_parser("run", help="Start the API")
    run.add_argument("--host", default="127.0.0.1")
    run.add_argument("--port", default=8000, type=int)
    args = parser.parse_args()
    if args.command == "migrate" and (bool(args.source) != bool(args.destination)
                                      or (args.agency_owner and not args.source)):
        migration.error("Provide both source and destination for a backup migration")
    if args.command == "run" and not 1 <= args.port <= 65535:
        run.error("Choose a port from 1 through 65535")
    return args


def main():
    args = arguments()
    try:
        settings = Settings()
        logging.basicConfig(level=settings.dealdesk_log_level.upper())
        identities = IdentityDatabase(Database(settings))
        if args.command == "migrate" and args.source:
            from .database.migrate import adopt, migrate

            print(migrate(args.source, args.destination))
            if args.agency_owner:
                print("Upgraded agency", adopt(args.destination, args.agency_owner))
            return 0
        if args.command in ("install", "migrate"):
            migrate_all(identities)
            print("Schema up to date.")
            if args.command == "migrate":
                return 0
        if args.command in ("install", "seed"):
            if not identities.path.is_file():
                raise RuntimeError("Run dealdesk migrate before seeding.")
            seed_all(identities)
            print("Starter configuration ready.")
        if args.command == "run":
            check_ready(identities)
            uvicorn.run("backend.main:app", host=args.host, port=args.port,
                        log_level=settings.dealdesk_log_level, access_log=False)
            return 0
        count = check_ready(identities)
        print(f"Storage ready ({count} workspaces).")
        if args.command == "status":
            print("Google sign-up verification", "configured" if settings.google_client_id else "disabled")
            print("Gmail", "configured" if settings.google_client_id and settings.dealdesk_mail_key else "disabled")
        return 0
    except ValidationError as exc:
        for error in exc.errors(include_input=False):
            field = ".".join(map(str, error["loc"])) or exc.title
            print(field, error["msg"], file=sys.stderr)
    except HTTPException as exc:
        print(exc.detail, file=sys.stderr)
    except (RuntimeError, OSError, sqlite3.Error, ValueError) as exc:
        print(str(exc), file=sys.stderr)
    return 1
