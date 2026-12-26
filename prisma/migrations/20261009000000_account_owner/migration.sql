-- The owner of the site: one account that may write its content. Written by hand to be expand-only.
--
-- One new column with a constant default (no table rewrite), a partial unique index and one policy made stricter. The
-- code live before the deploy never reads or writes the column, and every account it creates satisfies the policy.

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "is_owner" BOOLEAN NOT NULL DEFAULT false;

-- One owner at most, whoever writes: the index only holds the rows where the flag is true.
CREATE UNIQUE INDEX "users_single_owner_key" ON "users"("is_owner") WHERE "is_owner";

-- ----------------------------------------------------------------------------
-- Grants and policy
--
-- No grant here, on purpose. auth_user already reads the whole table (SELECT), so it can say who the owner is; its
-- INSERT is per column and does not name is_owner, and it has no UPDATE at all. Only the owner role (DIRECT_URL,
-- `pnpm accounts:make-owner`) can set the flag. app_user still has nothing on this table.
--
-- The insert policy repeats it behind the missing grant, like it does for approval: a new account is pending and is
-- not the owner. ALTER POLICY replaces it in one step, so sign-up never stops working.
-- ----------------------------------------------------------------------------
ALTER POLICY users_insert ON "users" WITH CHECK (approval = 'pending' AND is_owner = false);
