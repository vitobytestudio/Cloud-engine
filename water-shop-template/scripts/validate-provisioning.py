#!/usr/bin/env python3
"""Validate only non-secret Worker/D1 configuration; never reads dotenv or secret files."""
import argparse
import re
import sys
import tomllib
from pathlib import Path

SHOP_ID = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
WORKER_NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,57}[a-z0-9]$|^[a-z0-9]$")
D1_ID = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$")


def validate(config, template=False):
    errors = []
    name = config.get("name")
    shop_id = config.get("vars", {}).get("SHOP_ID")
    databases = config.get("d1_databases", [])
    if not isinstance(name, str) or not WORKER_NAME.fullmatch(name):
        errors.append("Worker name must be a lowercase Cloudflare-compatible name")
    if template and shop_id == "REPLACE_WITH_UNIQUE_SHOP_ID":
        pass
    elif not isinstance(shop_id, str) or not SHOP_ID.fullmatch(shop_id) or shop_id.startswith("REPLACE_"):
        errors.append("SHOP_ID must be a unique 8-64 character ASCII identifier")
    if not isinstance(databases, list) or len(databases) != 1:
        errors.append("Configure exactly one D1 binding named DB for a single-shop Worker")
    else:
        binding = databases[0]
        if binding.get("binding") != "DB":
            errors.append("The D1 binding must be named DB")
        if not binding.get("database_name"):
            errors.append("D1 database_name is required")
        database_id = binding.get("database_id", "")
        if template and database_id == "REPLACE_WITH_SHARED_SHARD_D1_DATABASE_ID":
            pass
        elif not isinstance(database_id, str) or not D1_ID.fullmatch(database_id) or database_id == "00000000-0000-0000-0000-000000000000":
            errors.append("D1 database_id must be the real UUID for the explicitly selected shard")
    if str(config.get("vars", {}).get("DEMO_MODE", "")).lower() == "true":
        errors.append("DEMO_MODE=true is permitted only for the dedicated public template preview")
    return errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("config", nargs="?", default="wrangler.toml")
    parser.add_argument("--template", action="store_true", help="allow only the template's documented placeholders")
    args = parser.parse_args()
    try:
        with Path(args.config).open("rb") as source:
            errors = validate(tomllib.load(source), template=args.template)
    except (OSError, tomllib.TOMLDecodeError) as error:
        print(f"Provisioning config could not be read: {error}", file=sys.stderr)
        return 2
    if errors:
        for error in errors:
            print(f"ERROR: {error}", file=sys.stderr)
        return 1
    print("Provisioning configuration passed. No Cloudflare secrets were read or displayed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
