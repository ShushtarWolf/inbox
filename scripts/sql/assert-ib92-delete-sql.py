#!/usr/bin/env python3
"""Guardrail for ib92-rabiei-delete-typo-coach.sql: exact coach id only, no other coach ids deleted."""
from __future__ import annotations

import re
import sys
from pathlib import Path

ALLOWED_COACH_ID = 'cmt8imjtz0002pa348up83zbj'
PROTECT_IDS = ('cmtbd0lej003srt30q2bqnkwy', 'cmvt9v8ov008ht734wbz8id46')
BANNED_DML = re.compile(r"\b(DROP|TRUNCATE|ALTER|CREATE|GRANT)\b", re.IGNORECASE)


def main() -> int:
  path = Path(sys.argv[1] if len(sys.argv) > 1 else 'scripts/sql/ib92-rabiei-delete-typo-coach.sql')
  text = path.read_text(encoding='utf-8')
  if BANNED_DML.search(text):
    print(f'::error::{path} contains forbidden DDL')
    return 1
  if 'DELETE FROM "Coach"' not in text:
    print('::error::missing Coach DELETE')
    return 1
  if ALLOWED_COACH_ID not in text:
    print('::error::missing allowed coach id')
    return 1
  for other in re.findall(r'cmt[a-z0-9]{20,}', text):
    if other not in {ALLOWED_COACH_ID, *PROTECT_IDS}:
      print(f'::error::unexpected cuid in delete script: {other}')
      return 1
  if 'BEGIN;' not in text or 'COMMIT;' not in text:
    print('::error::must use BEGIN/COMMIT transaction')
    return 1
  print(f'OK {path}')
  return 0


if __name__ == '__main__':
  raise SystemExit(main())