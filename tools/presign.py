#!/usr/bin/env python3
"""Mint 24 h presigned R2 download URLs for a batch, write status.json.

Reads the batch manifest (<batch-id>.json) written by ci-render.mjs,
presigns one GET URL per clip (expires in 86400 s) with boto3 against
the R2 S3-compatible endpoint, and writes status.json. The Web UI reads
status.json from R2 and shows the links. The links die after 24 h even
though the lifecycle sweep can lag up to about a day.

Usage:
    python3 tools/presign.py --bucket <bucket> --account <account-id> \
        --prefix clips/<batch-id> --manifest outputs/<batch-id>.json \
        --out outputs/status.json
Env: R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY (or AWS_ACCESS_KEY_ID /
AWS_SECRET_ACCESS_KEY).
"""
import argparse
import json
from datetime import datetime, timedelta, timezone

import boto3
from botocore.config import Config


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--bucket", required=True)
    ap.add_argument("--account", required=True)
    ap.add_argument("--prefix", required=True, help="e.g. clips/<batch-id>")
    ap.add_argument("--manifest", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--expires", type=int, default=86400)
    args = ap.parse_args()

    manifest = json.load(open(args.manifest))
    s3 = boto3.client(
        "s3",
        endpoint_url=f"https://{args.account}.r2.cloudflarestorage.com",
        region_name="auto",
        config=Config(signature_version="s3v4"),
    )
    now = datetime.now(timezone.utc)
    clips = []
    for clip in manifest["clips"]:
        key = f"{args.prefix}/{clip['file']}"
        url = s3.generate_presigned_url(
            "get_object",
            Params={"Bucket": args.bucket, "Key": key},
            ExpiresIn=args.expires,
        )
        clips.append({**clip, "download_url": url})
    txt_key = f"{args.prefix}/{manifest['batch_id']}.txt"
    manifest_url = s3.generate_presigned_url(
        "get_object",
        Params={"Bucket": args.bucket, "Key": txt_key},
        ExpiresIn=args.expires,
    )
    status = {
        "batch_id": manifest["batch_id"],
        "source": manifest.get("source"),
        "caption_style": manifest.get("caption_style"),
        "created_at": manifest.get("created_at"),
        "expires_at": (now + timedelta(seconds=args.expires)).isoformat(),
        "manifest_url": manifest_url,
        "clips": clips,
    }
    with open(args.out, "w") as fh:
        json.dump(status, fh, indent=2)
    print(f"status.json written: {len(clips)} presigned URLs, expire in {args.expires}s")


if __name__ == "__main__":
    main()
