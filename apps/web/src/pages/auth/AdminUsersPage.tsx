import { Trans, useLingui } from "@lingui/react/macro";
import type { AdminUser } from "@rakazo/contracts";
import { Badge, Button, buttonVariants, Field, FieldLabel, Input } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { ErrorNotice } from "../../components/ErrorNotice";
import { PageLoading } from "../../components/PageLoading";
import { WindowChrome } from "../../components/WindowChrome";
import { useSpaceQueries } from "../../lib/query/query";
import { SpaceRpcProvider } from "../../lib/query/space-rpc";
import { errorDetails } from "../../lib/query/user-error";

export function AdminUsersPage() {
  return (
    <SpaceRpcProvider spaceId={null}>
      <AdminUsers />
    </SpaceRpcProvider>
  );
}

function AdminUsers() {
  const { t } = useLingui();
  const me = useQuery(useSpaceQueries().me.queryOptions());
  if (me.isPending) return <PageLoading />;
  if (me.isSuccess && !me.data.administration?.manageUsers) return <Navigate to="/app" replace />;
  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden bg-background text-foreground">
      <WindowChrome />
      <header className="flex items-center gap-3 border-b px-4 py-3">
        <Link
          to="/admin"
          className={buttonVariants({ variant: "ghost", size: "icon" })}
          aria-label={t`Back`}
        >
          <ChevronLeft className="rtl:rotate-180" />
        </Link>
        <h1 className="font-medium">
          <Trans>Users</Trans>
        </h1>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-4 px-4 py-6">
          {me.isError ? (
            <ErrorNotice error={errorDetails(me.error, t`Could not check admin access`)}>
              <Button variant="outline" size="sm" onClick={() => void me.refetch()}>
                <Trans>Retry</Trans>
              </Button>
            </ErrorNotice>
          ) : (
            <AdminUsersPanel />
          )}
        </div>
      </main>
    </div>
  );
}

function AdminUsersPanel() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [cursors, setCursors] = useState<string[]>([]);
  const [status, setStatus] = useState<"all" | "active" | "deactivated">("all");
  const users = useQuery(
    queries.adminUsers.list.queryOptions({
      input: { search, status, after: cursors.at(-1) },
      retry: false,
      gcTime: 0,
      refetchOnWindowFocus: true,
    }),
  );
  const next = users.data?.next;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setCursors([]);
            setSearch(draft.trim());
          }}
        >
          <Field>
            <FieldLabel htmlFor="admin-user-search">
              <Trans>Search users</Trans>
            </FieldLabel>
            <Input
              id="admin-user-search"
              type="search"
              value={draft}
              maxLength={254}
              onChange={(event) => setDraft(event.target.value)}
            />
          </Field>
          <Button type="submit" variant="secondary">
            <Trans>Search</Trans>
          </Button>
        </form>
        <select
          className="rounded-md border bg-background p-2 text-sm"
          aria-label={t`Account status`}
          value={status}
          onChange={(event) => {
            const value = event.target.value;
            if (value === "all" || value === "active" || value === "deactivated") {
              setCursors([]);
              setStatus(value);
            }
          }}
        >
          <option value="all">{t`All users`}</option>
          <option value="active">{t`Active`}</option>
          <option value="deactivated">{t`Deactivated`}</option>
        </select>
      </div>
      {users.isPending ? (
        <PageLoading />
      ) : users.isError ? (
        <ErrorNotice error={errorDetails(users.error, t`Could not load users`)}>
          <Button variant="outline" size="sm" onClick={() => void users.refetch()}>
            <Trans>Retry</Trans>
          </Button>
        </ErrorNotice>
      ) : users.data.users.length === 0 ? (
        <p className="text-body text-muted-foreground">
          <Trans>No users found</Trans>
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {users.data.users.map((user) => (
            <li key={user.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="truncate text-body font-medium">{user.name || user.email}</div>
                {user.name !== user.email ? (
                  <div className="truncate text-body-sm text-muted-foreground">{user.email}</div>
                ) : null}
              </div>
              <UserStatus user={user} />
            </li>
          ))}
        </ul>
      )}
      {cursors.length > 0 || next ? (
        <nav className="flex justify-end gap-2" aria-label={t`User pages`}>
          <Button
            variant="ghost"
            disabled={cursors.length === 0}
            onClick={() => setCursors((current) => current.slice(0, -1))}
          >
            <Trans>Previous</Trans>
          </Button>
          <Button
            variant="ghost"
            disabled={!next}
            onClick={() => {
              if (next) setCursors((current) => [...current, next]);
            }}
          >
            <Trans>Next</Trans>
          </Button>
        </nav>
      ) : null}
    </>
  );
}

function UserStatus({ user }: { user: AdminUser }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {user.deactivatedAt ? (
        <Badge variant="outline">
          <Trans>Deactivated</Trans>
        </Badge>
      ) : (
        <Badge variant="secondary">
          <Trans>Active</Trans>
        </Badge>
      )}
      {user.managedBy === "deployment" ? (
        <Badge variant="outline">
          <Trans>Protected admin</Trans>
        </Badge>
      ) : user.managedBy === "directory" ? (
        <Badge variant="outline">
          <Trans>Identity provider</Trans>
        </Badge>
      ) : null}
    </div>
  );
}
