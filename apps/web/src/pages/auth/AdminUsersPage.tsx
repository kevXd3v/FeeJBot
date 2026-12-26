import { Trans, useLingui } from "@lingui/react/macro";
import type { AdminUser } from "@rakazo/contracts";
import {
  Badge,
  Button,
  buttonVariants,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  FieldLabel,
  Input,
  SectionHeading,
} from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, Ellipsis, Plus } from "lucide-react";
import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { ErrorNotice } from "../../components/ErrorNotice";
import { PageLoading } from "../../components/PageLoading";
import { WindowChrome } from "../../components/WindowChrome";
import { useSpaceQueries } from "../../lib/query/query";
import { SpaceRpcProvider } from "../../lib/query/space-rpc";
import { errorDetails } from "../../lib/query/user-error";
import type { UserOperation } from "./admin-user-operation";
import { AdminUserOperationDialog } from "./admin-user-operation";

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
        <SectionHeading as="h2">
          <Trans>Users</Trans>
        </SectionHeading>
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
  const [operation, setOperation] = useState<UserOperation | null>(null);
  const users = useQuery(
    queries.adminUsers.list.queryOptions({
      input: { search, status: "all", after: cursors.at(-1) },
      refetchOnWindowFocus: true,
    }),
  );
  const next = users.data?.next;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <form
          className="flex items-end gap-2"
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
        {users.data?.passwordAuth ? (
          <Button onClick={() => setOperation({ kind: "create" })}>
            <Plus data-icon="inline-start" />
            <Trans>Add user</Trans>
          </Button>
        ) : null}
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
              <UserMenu
                user={user}
                passwordAuth={users.data.passwordAuth}
                onAction={setOperation}
              />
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
      {operation ? (
        <AdminUserOperationDialog operation={operation} onClose={() => setOperation(null)} />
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

function UserMenu({
  user,
  passwordAuth,
  onAction,
}: {
  user: AdminUser;
  passwordAuth: boolean;
  onAction: (operation: UserOperation) => void;
}) {
  const { t } = useLingui();
  const email = user.email;
  if (user.managedBy === "deployment" || user.managedBy === "directory") return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" />}
        aria-label={t`Manage ${email}`}
      >
        <Ellipsis />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {user.deactivatedAt ? (
          <>
            <DropdownMenuItem onClick={() => onAction({ kind: "reactivate", user })}>
              <Trans>Reactivate</Trans>
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onClick={() => onAction({ kind: "remove", user })}
            >
              <Trans>Delete permanently</Trans>
            </DropdownMenuItem>
          </>
        ) : (
          <>
            {user.managedBy === "application" && user.emailVerified && passwordAuth ? (
              <DropdownMenuItem onClick={() => onAction({ kind: "link", user })}>
                <Trans>Issue password link</Trans>
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onClick={() => onAction({ kind: "revoke", user })}>
              <Trans>Sign out all sessions</Trans>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onAction({ kind: "deactivate", user })}>
              <Trans>Deactivate</Trans>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
