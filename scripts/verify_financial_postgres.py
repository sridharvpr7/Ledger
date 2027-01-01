"""Run financial migration tests in a newly initialized local PostgreSQL cluster.

Usage: python scripts/verify_financial_postgres.py PATH_TO_POSTGRES_BIN
No existing database connection settings are read.
"""
import concurrent.futures
import ctypes
import ctypes.util
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
BIN = Path(sys.argv[1]).resolve()
DLLS = os.add_dll_directory(str(BIN)) if os.name == "nt" else None
libpq_path = BIN / "libpq.dll" if os.name == "nt" else ctypes.util.find_library("pq")
if not libpq_path:
    raise RuntimeError("libpq was not found; install PostgreSQL client libraries")
lib = ctypes.CDLL(str(libpq_path))
for name, args, result in [
    ("PQconnectdb", [ctypes.c_char_p], ctypes.c_void_p),
    ("PQstatus", [ctypes.c_void_p], ctypes.c_int),
    ("PQerrorMessage", [ctypes.c_void_p], ctypes.c_char_p),
    ("PQexec", [ctypes.c_void_p, ctypes.c_char_p], ctypes.c_void_p),
    ("PQresultStatus", [ctypes.c_void_p], ctypes.c_int),
    ("PQresultErrorMessage", [ctypes.c_void_p], ctypes.c_char_p),
    ("PQntuples", [ctypes.c_void_p], ctypes.c_int),
    ("PQnfields", [ctypes.c_void_p], ctypes.c_int),
    ("PQgetvalue", [ctypes.c_void_p, ctypes.c_int, ctypes.c_int], ctypes.c_char_p),
    ("PQclear", [ctypes.c_void_p], None),
    ("PQfinish", [ctypes.c_void_p], None),
]:
    fn = getattr(lib, name)
    fn.argtypes, fn.restype = args, result

def query(sql):
    conn = lib.PQconnectdb(CONN.encode())
    if lib.PQstatus(conn) != 0:
        error = lib.PQerrorMessage(conn).decode()
        lib.PQfinish(conn)
        raise RuntimeError(error)
    try:
        result = lib.PQexec(conn, sql.encode())
        if not result:
            raise RuntimeError(lib.PQerrorMessage(conn).decode())
        try:
            if lib.PQresultStatus(result) not in (1, 2):
                raise RuntimeError(lib.PQresultErrorMessage(result).decode())
            return [[lib.PQgetvalue(result, i, j).decode()
                     for j in range(lib.PQnfields(result))]
                    for i in range(lib.PQntuples(result))]
        finally:
            lib.PQclear(result)
    finally:
        lib.PQfinish(conn)

def run(name, *args):
    exe = BIN / (name + (".exe" if os.name == "nt" else ""))
    with tempfile.TemporaryFile() as output:
        result = subprocess.run([str(exe), *map(str, args)], stdout=output, stderr=subprocess.STDOUT,
                                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        if result.returncode:
            output.seek(0)
            raise RuntimeError(f"{name} failed: {output.read().decode(errors='replace')}")

def check(value, label):
    if not value:
        raise AssertionError(label)
    print("PASS", label, flush=True)

USER = "10000000-0000-0000-0000-000000000001"
A = "20000000-0000-0000-0000-000000000001"
B = "20000000-0000-0000-0000-000000000002"
BILL = "30000000-0000-0000-0000-000000000001"
LOAN = "40000000-0000-0000-0000-000000000001"

def tx(n, amount=10, kind="expense", destination=None):
    return dict(id=f"50000000-0000-0000-0000-{n:012d}", user_id=USER,
                type=kind, amount=amount, description="Test", wallet_id=A,
                to_wallet_id=destination, category_id=None,
                occurred_at="2026-01-01T00:00:00Z", is_recurring=False)

def literal(row):
    return "'" + json.dumps(row).replace("'", "''") + "'::jsonb"

def apply(row, delete=False, expected=None):
    return "select public.apply_ledger_transaction(" + literal(row) + "," + str(delete).lower() + "," + (literal(expected) if expected else "null") + ");"

def balance(wallet):
    return float(query(f"select balance from wallets where id='{wallet}'")[0][0])

FIXTURE = """
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable
  as 'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
create table wallets(id uuid primary key, user_id uuid not null, balance numeric(14,2) not null,
 name text default '', type text default 'cash', currency text default 'INR',
 color text default '', icon text default '', sort_order integer default 0);
create table notifications(id uuid primary key default gen_random_uuid(), user_id uuid not null,
 title text not null, body text not null, kind text not null, action_route text);
create table transactions(
 id uuid primary key, user_id uuid not null, type text not null check(type in ('income','expense','transfer')),
 amount numeric(14,2) not null check(amount > 0), description text not null,
 category_id uuid, wallet_id uuid not null references wallets(id), to_wallet_id uuid references wallets(id),
 occurred_at timestamptz not null, memo text, is_recurring boolean not null default false,
 recurring_interval text, receipt_url text, is_reversed boolean not null default false, reversed_at timestamptz
);
create table bills(id uuid primary key, user_id uuid not null, name text not null,
 amount numeric(14,2) not null, due_date date not null, status text not null,
 reminder_days_before integer not null, category_id uuid, wallet_id uuid, paid_at timestamptz);
create table loans(id uuid primary key, user_id uuid not null, name text not null,
 counterparty text not null, direction text not null, total_amount numeric(14,2) not null,
 remaining_amount numeric(14,2) not null, due_date date, wallet_id uuid);
create table loan_transactions(
 id uuid primary key, user_id uuid not null, loan_id uuid not null, wallet_id uuid,
 tx_type text not null, amount numeric(14,2) not null, principal_amount numeric(14,2) not null default 0,
 interest_amount numeric(14,2) not null default 0, remaining_balance numeric(14,2) not null,
 description text, occurred_at timestamptz not null default now());
create table goals(id uuid primary key, user_id uuid not null, name text not null,
 icon text not null, color text not null, target_amount numeric(14,2) not null,
 current_amount numeric(14,2) not null, target_date date);
create table user_mutual_fund_transactions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 scheme_code text not null, scheme_name text not null,
 tx_kind text not null check (tx_kind in ('purchase','sip','additional_purchase','redemption')),
 units numeric(16,4) not null check (units > 0), nav numeric(14,4) not null check (nav >= 0),
 fees numeric(14,2) not null default 0, total_amount numeric(14,2) not null,
 tx_date date not null, notes text, created_at timestamptz not null default now()
);
create table user_stock_transactions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 symbol text not null, company_name text not null,
 exchange text not null check (exchange in ('NSE','BSE')),
 tx_kind text not null check (tx_kind in ('buy','sell')),
 quantity numeric(16,4) not null check (quantity > 0), price numeric(14,2) not null check (price >= 0),
 fees numeric(14,2) not null default 0, total_amount numeric(14,2) not null,
 tx_date date not null, notes text, created_at timestamptz not null default now()
);
"""

def tests():
    query("create role anon; create role authenticated; create role service_role;")
    query(FIXTURE)
    query(f"insert into auth.users(id) values ('{USER}')")
    for migration in ("20261228083416_atomic_ledger_transactions.sql",
                      "20261231003000_phase1_preserve_transaction_reversal_history.sql",
                      "20261228083440_atomic_financial_payments.sql",
                      "20261228083455_financial_record_edits.sql",
                      "20261228083500_atomic_goal_contributions.sql",
                      "20261228083519_money_saving_challenges.sql",
                      "20261228083744_delete_saving_challenge.sql",
                      "20261231004500_phase1_protect_loan_history_mutations.sql",
                      "20261231005500_phase1_lock_loan_balance_and_history_deletion.sql",
                      "20261231005600_phase1_secure_financial_record_edits.sql",
                      "20261231083422_prod_phase1_investment_amount_guards.sql"):
        query((ROOT / "supabase/migrations" / migration).read_text(encoding="utf-8-sig"))
        print("APPLIED", migration, flush=True)
    query(f"""
      DO $investment_amount_checks$
      BEGIN
        BEGIN
          INSERT INTO public.user_mutual_fund_transactions
            (user_id, scheme_code, scheme_name, tx_kind, units, nav, fees, total_amount, tx_date)
          VALUES ('{USER}', 'TEST', 'Regression probe', 'purchase', 1, 1, -0.01, 1, '2026-12-31');
          RAISE EXCEPTION 'negative mutual-fund fees unexpectedly accepted';
        EXCEPTION WHEN check_violation THEN NULL;
        END;
        BEGIN
          INSERT INTO public.user_mutual_fund_transactions
            (user_id, scheme_code, scheme_name, tx_kind, units, nav, fees, total_amount, tx_date)
          VALUES ('{USER}', 'TEST', 'Regression probe', 'purchase', 1, 1, 0, -0.01, '2026-12-31');
          RAISE EXCEPTION 'negative mutual-fund total unexpectedly accepted';
        EXCEPTION WHEN check_violation THEN NULL;
        END;
        BEGIN
          INSERT INTO public.user_stock_transactions
            (user_id, symbol, company_name, exchange, tx_kind, quantity, price, fees, total_amount, tx_date)
          VALUES ('{USER}', 'TEST', 'Regression probe', 'NSE', 'buy', 1, 1, -0.01, 1, '2026-12-31');
          RAISE EXCEPTION 'negative stock fees unexpectedly accepted';
        EXCEPTION WHEN check_violation THEN NULL;
        END;
        BEGIN
          INSERT INTO public.user_stock_transactions
            (user_id, symbol, company_name, exchange, tx_kind, quantity, price, fees, total_amount, tx_date)
          VALUES ('{USER}', 'TEST', 'Regression probe', 'NSE', 'buy', 1, 1, 0, -0.01, '2026-12-31');
          RAISE EXCEPTION 'negative stock total unexpectedly accepted';
        EXCEPTION WHEN check_violation THEN NULL;
        END;
      END;
      $investment_amount_checks$;
      INSERT INTO public.user_mutual_fund_transactions
        (user_id, scheme_code, scheme_name, tx_kind, units, nav, fees, total_amount, tx_date)
      VALUES ('{USER}', 'TEST', 'Zero-value regression probe', 'purchase', 1, 0, 0, 0, '2026-12-31');
      INSERT INTO public.user_stock_transactions
        (user_id, symbol, company_name, exchange, tx_kind, quantity, price, fees, total_amount, tx_date)
      VALUES ('{USER}', 'TEST', 'Zero-value regression probe', 'NSE', 'buy', 1, 0, 0, 0, '2026-12-31');
    """)
    check(query("select count(*) from public.user_mutual_fund_transactions")[0][0] == "1"
          and query("select count(*) from public.user_stock_transactions")[0][0] == "1",
          "negative investment fees/totals rejected while zero-value records remain valid")
    acl = query("""select
      has_table_privilege('authenticated','public.loan_transactions','SELECT'),
      has_table_privilege('authenticated','public.loan_transactions','INSERT'),
      has_table_privilege('authenticated','public.loan_transactions','UPDATE'),
      has_table_privilege('authenticated','public.loan_transactions','DELETE'),
      has_table_privilege('authenticated','public.loans','UPDATE'),
      has_function_privilege('authenticated','public.edit_financial_record(text,jsonb,jsonb)','EXECUTE'),
      (select prosecdef from pg_proc where oid='public.edit_financial_record(text,jsonb,jsonb)'::regprocedure)""")[0]
    check(acl == ["t", "f", "f", "f", "f", "t", "t"],
          "authenticated users cannot mutate loan history or balances directly; secure edit RPC remains executable")
    history_loan = "40000000-0000-0000-0000-000000000099"
    history_row = "50000000-0000-0000-0000-000000000099"
    query(f"insert into loans values ('{history_loan}','{USER}','History guard','Person','owed_by_me',20,20,null,'{A}')")
    query(f"insert into loan_transactions(id,user_id,loan_id,tx_type,amount,remaining_balance) values ('{history_row}','{USER}','{history_loan}','interest',2,22)")
    try:
        query(f"delete from loans where id='{history_loan}'")
        raise AssertionError("loan with history unexpectedly deleted")
    except RuntimeError:
        pass
    check(query(f"select count(*) from loans where id='{history_loan}'")[0][0] == "1" and
          query(f"select count(*) from loan_transactions where id='{history_row}'")[0][0] == "1",
          "loan deletion cannot cascade away repayment or adjustment history")
    query(f"delete from loan_transactions where id='{history_row}'")
    query(f"delete from loans where id='{history_loan}'")
    query(f"insert into wallets values ('{A}','{USER}',100),('{B}','{USER}',20)")
    first, second = tx(1), tx(2)
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        list(pool.map(query, [apply(first), apply(second)]))
    check(balance(A) == 80, "concurrent wallet writes retain both changes")
    query(apply(first))
    check(balance(A) == 80, "retry after commit is a balance no-op")
    transfer = tx(3, 5, "transfer", B)
    query(apply(transfer))
    check((balance(A), balance(B)) == (75, 25), "transfer updates both wallets")
    invalid = tx(4, 7, "transfer", B)
    invalid["description"] = None
    try:
        query(apply(invalid))
        raise AssertionError("invalid transfer unexpectedly succeeded")
    except RuntimeError:
        pass
    check((balance(A), balance(B)) == (75, 25), "failed transfer rolls back both wallets")
    edited = dict(first, amount=12)
    query(apply(edited, expected=first))
    check(balance(A) == 73, "edit applies only the difference")
    for statement in (apply(dict(first, amount=13), expected=first), apply(first, True, first)):
        try:
            query(statement)
            raise AssertionError("stale change unexpectedly succeeded")
        except RuntimeError:
            pass
    check(balance(A) == 73, "stale edits and deletes are rejected")
    query(apply(edited, True, edited))
    query(apply(edited, True, edited))
    check(balance(A) == 85, "delete and delete retry restore balance once")
    check(query(f"select count(*) from transactions where id='{edited['id']}' and is_reversed and reversed_at is not null")[0][0] == "1",
          "transaction deletion preserves an immutable reversal-history row")
    query(f"insert into bills values ('{BILL}','{USER}','Bill',8,'2026-01-01','upcoming',1,null,'{A}',null)")
    query(f"insert into loans values ('{LOAN}','{USER}','Loan','Person','owed_by_me',50,50,null,'{A}')")
    bill_tx, loan_tx = tx(5, 8), tx(6, 10)
    for kind, record, payment in (("bill", BILL, bill_tx), ("loan", LOAN, loan_tx)):
        statement = f"select apply_financial_payment('{kind}','{record}',{literal(payment)});"
        query(statement)
        query(statement)
    check(balance(A) == 67, "bill and loan retries debit once")
    check(query(f"select status from bills where id='{BILL}'")[0][0] == "paid", "bill marked paid")
    check(float(query(f"select remaining_amount from loans where id='{LOAN}'")[0][0]) == 40, "loan remaining updated once")
    old_loan = json.loads(query(f"select to_jsonb(l) from loans l where id='{LOAN}'")[0][0])
    new_loan = dict(old_loan, total_amount=60, remaining_amount=50)
    edit = f"select set_config('request.jwt.claim.sub','{USER}',false); select edit_financial_record('loan',{literal(new_loan)},{literal(old_loan)});"
    query(edit)
    query(edit)
    check(float(query(f"select remaining_amount from loans where id='{LOAN}'")[0][0]) == 50,
          "loan edit preserves repaid principal and retry is a no-op")
    try:
        query(f"select delete_financial_record('loan',{literal(new_loan)});")
        raise AssertionError("paid loan deletion unexpectedly succeeded")
    except RuntimeError:
        pass
    check(True, "loan with repayments cannot be deleted")
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        list(pool.map(query, [apply(tx(7, 3, "transfer", B)), apply(tx(8, 2, "transfer", B))]))
    check((balance(A), balance(B)) == (62, 30), "concurrent transfers retain both effects")
    opposite = dict(tx(9, 2, "transfer", A), wallet_id=B)
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        list(pool.map(query, [apply(tx(10, 1, "transfer", B)), apply(opposite)]))
    check((balance(A), balance(B)) == (63, 29), "opposing transfers complete with consistent wallet locking")
    goal = "60000000-0000-0000-0000-000000000001"
    op = "70000000-0000-0000-0000-000000000001"
    query(f"insert into goals(id,user_id,name,icon,color,target_amount,current_amount) values ('{goal}','{USER}','Goal','target','green',100,0)")
    contribution = f"select apply_goal_contribution('{op}','{USER}','{goal}','{A}',5);"
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        list(pool.map(query, [contribution, contribution]))
    check(balance(A) == 58, "concurrent contribution retries debit once")
    check(float(query(f"select current_amount from goals where id='{goal}'")[0][0]) == 5,
          "goal contribution is applied once")
    challenge_tests()

def challenge_tests():
    cid = "80000000-0000-0000-0000-000000000001"
    wallet = "80000000-0000-0000-0000-000000000002"
    box = "80000000-0000-0000-0000-000000000003"
    op = "80000000-0000-0000-0000-000000000004"
    reverse = "80000000-0000-0000-0000-000000000005"
    def action(payload):
        return f"select apply_saving_challenge('{USER}',{literal(payload)});"
    c = dict(id=cid, walletId=wallet, name="Challenge", currency="INR", targetCents=1000,
             startDate="2026-01-01", description="", status="active",
             boxes=[dict(id=box, cents=1000)], contributions=[], milestones=[], version=1)
    query(action(dict(kind="create", challenge=c)))
    query(action(dict(kind="create", challenge=c)))
    save = dict(kind="save", id=cid, boxId=box, walletId=A, cents=1000, operationId=op, at="2026-01-02T00:00:00Z")
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        list(pool.map(query, [action(save), action(save)]))
    check((balance(A), balance(wallet)) == (48, 10), "challenge concurrent retry transfers once")
    check(query(f"select challenge_data->>'status' from goals where id='{cid}'")[0][0] == "completed",
          "challenge completion persisted")
    check(query(f"select count(*) from notifications where action_route='saving-challenges'")[0][0] == "5",
          "contribution and milestones notified once")
    undo = dict(kind="undo", id=cid, contributionId=op, operationId=reverse, at="2026-01-03T00:00:00Z")
    query(action(undo))
    query(action(undo))
    check((balance(A), balance(wallet)) == (58, 0), "challenge reversal and retry restore balances once")
    edit = dict(kind="edit", id=cid, version=3, name="Edited", targetCents=1200, startDate="2026-01-01",
                description="", boxes=[dict(id=box, cents=1200)])
    query(action(edit))
    check(query(f"select target_amount from goals where id='{cid}'")[0][0] == "12.00", "challenge edit persists")
    save.update(operationId="80000000-0000-0000-0000-000000000006")
    save.update(cents=1200)
    query(action(save))
    check((balance(A), balance(wallet)) == (46, 12), "edited pending box transfers updated amount")
    save.update(operationId="80000000-0000-0000-0000-000000000007")
    try:
        query(action(save))
        raise AssertionError("duplicate box unexpectedly saved")
    except RuntimeError:
        pass
    check((balance(A), balance(wallet)) == (46, 12), "duplicate box cannot debit again")
    check(query(f"select challenge_data ? 'completedAt' from goals where id='{cid}'")[0][0] == "t",
          "completion date persists")
    query(action(dict(kind="undo", id=cid, contributionId="80000000-0000-0000-0000-000000000006",
                      operationId="80000000-0000-0000-0000-000000000008", at=save["at"])))
    stale = dict(save, operationId="80000000-0000-0000-0000-000000000009", cents=999)
    try:
        query(action(stale))
        raise AssertionError("stale amount unexpectedly transferred")
    except RuntimeError:
        pass
    check((balance(A), balance(wallet)) == (58, 0), "stale confirmation leaves balances unchanged")
    query(f"update wallets set balance=5 where id='{B}'")
    insufficient = dict(save, walletId=B, operationId="80000000-0000-0000-0000-000000000010")
    result = json.loads(query(action(insufficient))[0][0])
    query(action(insufficient))
    check("Insufficient" in result.get("error", "") and (balance(B), balance(wallet)) == (5, 0),
          "insufficient balance leaves wallets unchanged")
    check(query("select count(*) from notifications where title='Insufficient wallet balance'")[0][0] == "1",
          "insufficient balance retry deduplicates notification")
    query(action(dict(save, operationId="80000000-0000-0000-0000-000000000011")))
    check((balance(A), balance(wallet)) == (46, 12), "funded challenge prepared for deletion")
    unrelated = tx(20, 1, "transfer", wallet)
    query(apply(unrelated))
    try:
        query(f"select delete_saving_challenge('{cid}','{USER}');")
        raise AssertionError("unrelated wallet transaction unexpectedly deleted")
    except RuntimeError:
        pass
    check((balance(A), balance(wallet)) == (45, 13), "unrelated transaction blocks deletion without balance changes")
    query(apply(unrelated, True, unrelated))
    # The reversed transaction is retained for audit, so remove this isolated
    # test fixture row explicitly before asserting challenge-wallet cleanup.
    query(f"delete from transactions where id='{unrelated['id']}'")
    query(f"select delete_saving_challenge('{cid}','{USER}');")
    query(f"select delete_saving_challenge('{cid}','{USER}');")
    check(balance(A) == 58, "deletion restores source balance once")
    check(query(f"select count(*) from wallets where id='{wallet}'")[0][0] == "0" and
          query(f"select count(*) from goals where id='{cid}'")[0][0] == "0" and
          query(f"select count(*) from transactions where financial_record_id='{cid}'")[0][0] == "0",
          "challenge, wallet and linked transactions deleted")

if __name__ == "__main__":
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    CONN = f"host=127.0.0.1 port={port} dbname=postgres user=expensa_test connect_timeout=5"
    with tempfile.TemporaryDirectory(prefix="expensa-pg-") as tmp:
        data = Path(tmp) / "data"
        run("initdb", "-D", data, "-U", "expensa_test", "--no-locale", "-E", "UTF8")
        server_log = Path(tmp) / "postgres.log"
        try:
            run("pg_ctl", "-D", data, "-l", server_log,
                "-o", f"-p {port} -h 127.0.0.1 -k {tmp}", "-w", "start")
        except RuntimeError as exc:
            details = server_log.read_text(encoding="utf-8", errors="replace") if server_log.exists() else "(server log not created)"
            raise RuntimeError(f"{exc}\\nPostgreSQL server log:\\n{details}") from exc
        try:
            print(query("select version()")[0][0], flush=True)
            tests()
        finally:
            run("pg_ctl", "-D", data, "-m", "fast", "-w", "stop")
