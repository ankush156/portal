"""Pure configuration tests; does not connect to either database."""
from database.staging import validate_staging_environment

ref="fynwzureleqfnxpllzby"
base={"PORTAL_STAGING_PROJECT_REF":ref,"APPLY_COMPANION_MIGRATION":"1",
      "DATABASE_URL":f"postgresql://postgres.{ref}:fixture@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres",
      "SUPABASE_URL":f"https://{ref}.supabase.co","SUPABASE_ANON_KEY":"fixture"}
assert validate_staging_environment(base)
assert validate_staging_environment({}) is False
assert validate_staging_environment({**base,"DATABASE_URL":f"postgresql://postgres:fixture@db.{ref}.supabase.co:5432/postgres"})
for changes in [{"DATABASE_URL":"postgresql://postgres:fixture@db.gvlpyzbvkyuyvnxmtynl.supabase.co:5432/postgres"},
                {"DATABASE_URL":base["DATABASE_URL"]+"?host=db.gvlpyzbvkyuyvnxmtynl.supabase.co"},
                {"SUPABASE_URL":"https://gvlpyzbvkyuyvnxmtynl.supabase.co"},
                {"PORTAL_STAGING_PROJECT_REF":""},{"SUPABASE_ANON_KEY":"REPLACE_WITH_KEY"},{"SKIP_DB_INIT":"1"}]:
    try:validate_staging_environment({**base,**changes})
    except RuntimeError:pass
    else:raise AssertionError(changes)
print("PASS: staging-only connection and auth guard fail closed before database initialization.")
